import type { Action, Reason } from '../../shared/domain'
import type { Lang } from '../../shared/language'
import type { Evidence, Ndr, Page, Shipment } from './types'

// The desk and brand tests use the replacement. Only a judge conversation
// can select the other address published by the competition.
export const origin = 'https://em6eedf3kv.ap-south-1.awsapprunner.com'
export const portalOrigin = 'https://d2fx6o52qv8n2b.cloudfront.net'
export type TmsOrigin = typeof origin | typeof portalOrigin

export function checkedOrigin(value: string): TmsOrigin {
  if (value !== origin && value !== portalOrigin) throw new TmsError('INVALID_SANDBOX', 400)
  return value
}

export const awbPattern = /^[A-Za-z0-9_-]{3,64}$/
export class TmsError extends Error {
  constructor(
    public code: string,
    public status: number,
    public retryMs = 0,
  ) {
    super(code)
  }
  get transient() {
    return this.status === 429 || this.status >= 500 || this.status === 408
  }
}
export type Reserve = (pauseMs?: number) => Promise<number>
type Dependency = {
  origin?: TmsOrigin
  reserve: Reserve
  send?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  waitBudget?: number
}
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
const backoff = (i: number) => Math.floor((180 + Math.random() * 150) * 2 ** i)
export function retryAfter(value: string | null) {
  if (!value) return 60000
  const n = Number(value)
  const ms = Number.isFinite(n) ? n * 1000 : Date.parse(value) - Date.now()
  return Number.isFinite(ms) ? Math.min(3600000, Math.max(50, Math.ceil(ms))) : 60000
}

export function proof(shipment: Shipment, action: Action): Evidence | null {
  let event: string,
    match = false
  switch (action.kind) {
    case 'reattempt':
      event = 'REATTEMPT_SCHEDULED'
      match =
        shipment.status === event &&
        shipment.next_attempt?.date === action.payload.date &&
        shipment.next_attempt.slot === action.payload.slot
      break
    case 'address':
      event = 'ADDRESS_UPDATED'
      match = Object.entries(action.payload).every(
        ([key, value]) =>
          String(shipment.address[key as keyof Shipment['address']] ?? '').trim() === value.trim(),
      )
      break
    case 'payment-mode':
      event = 'PAYMENT_LINK_SENT'
      match = ['PREPAID_PENDING', 'PREPAID'].includes(shipment.payment_mode)
      break
    case 'rto':
      event = 'RTO_CONFIRMED'
      match = shipment.status === event
      break
    case 'opt-out':
      event = 'CUSTOMER_OPTED_OUT'
      match = shipment.opted_out
      break
  }
  const events = shipment.timeline.filter((item) => item.event === event)
  const entry = events.at(-1)
  if (!match || !entry) return null
  return {
    event,
    at: entry.at,
    count: events.length,
    status: shipment.status,
    paymentMode: shipment.payment_mode,
  }
}

export class TmsClient {
  private readonly base: TmsOrigin
  private delay: (ms: number) => Promise<void>
  private remaining: number
  constructor(
    private key: string,
    private deps: Dependency,
  ) {
    this.base = checkedOrigin(deps.origin === undefined ? origin : deps.origin)
    this.delay = deps.sleep ?? sleep
    this.remaining = deps.waitBudget ?? 62000
  }
  private async reserve() {
    for (let i = 0; i < 4; i++) {
      const ms = await this.deps.reserve()
      if (ms === 0) return
      if (ms > this.remaining) throw new TmsError('RATE_LIMIT', 429, ms)
      this.remaining -= ms
      await this.delay(ms + 20)
    }
    throw new TmsError('RATE_LIMIT', 429, 60000)
  }
  private async request<T>(
    path: string,
    write?: { id: string; body: object; guard?: () => Promise<void> },
  ): Promise<T> {
    await this.reserve()
    await write?.guard?.()
    let response: Response
    try {
      response = await (this.deps.send ?? fetch)(this.base + '/v1/' + path, {
        method: write ? 'POST' : 'GET',
        signal: AbortSignal.timeout(5000),
        redirect: 'manual',
        headers: {
          Authorization: 'Bearer ' + this.key,
          Accept: 'application/json',
          'User-Agent': 'RescueOS/1.0',
          ...(write ? { 'Idempotency-Key': write.id, 'Content-Type': 'application/json' } : {}),
        },
        body: write ? JSON.stringify(write.body) : undefined,
      })
    } catch {
      throw new TmsError('CONNECTION_LOST', 503)
    }
    if (response.status === 429) {
      const ms = retryAfter(response.headers.get('Retry-After'))
      await response.body?.cancel()
      await this.deps.reserve(ms)
      throw new TmsError('RATE_LIMIT', 429, ms)
    }
    const data = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null
    if (!response.ok) {
      const code = data?.error?.code
      if (response.status === 401 && code === 'UNAUTHORIZED')
        throw new TmsError('TMS_UNAUTHORIZED', 401)
      // Keep only recognised error codes. No upstream bodies, headers or URLs in logs.
      const safe = [
        'SUNDAY',
        'NOT_SERVICEABLE',
        'INVALID_DATE',
        'INVALID_SLOT',
        'INVALID_PINCODE',
        'DATE_OUT_OF_RANGE',
      ]
      throw new TmsError(
        typeof code === 'string' && safe.includes(code) ? code : 'TMS_' + response.status,
        response.status,
      )
    }
    if (!data) throw new TmsError('EMPTY_RESPONSE', 502)
    return data as T
  }

  private async read<T>(path: string): Promise<T> {
    for (let i = 0; ; i++) {
      try {
        return await this.request<T>(path)
      } catch (err) {
        if (!(err instanceof TmsError) || !err.transient || i >= 3 || err.retryMs > this.remaining)
          throw err
        if (!err.retryMs) await this.delay(backoff(i))
      }
    }
  }
  async createTrial(reason: Reason, language: Lang): Promise<Ndr> {
    const write = {
      id: crypto.randomUUID(),
      body: { reason_code: reason, language, customer_name: 'Test Customer' },
    }
    // Only the returned shipment can be attached to a test. The fixture API
    // can allocate a new AWB on retry, even when the request ID stays the same.
    for (let attempt = 0; ; attempt++) {
      let event: Ndr
      try {
        event = await this.request<Ndr>('sandbox/ndr', write)
      } catch (err) {
        if (
          !(err instanceof TmsError) ||
          !err.transient ||
          attempt >= 3 ||
          err.retryMs > this.remaining
        )
          throw err
        if (!err.retryMs) await this.delay(backoff(attempt))
        continue
      }
      if (
        typeof event.awb !== 'string' ||
        !awbPattern.test(event.awb) ||
        !event.ndr_id ||
        event.status === 'closed' ||
        event.reason_code !== reason ||
        !event.customer ||
        !event.address?.city ||
        !Number.isFinite(Date.parse(event.attempted_at))
      ) {
        throw new TmsError('INVALID_TRIAL', 502)
      }
      return event
    }
  }

  async page(page = 1, perPage = 50) {
    if (!Number.isInteger(page) || page < 1 || perPage < 1 || perPage > 50)
      throw new TmsError('INVALID_PAGE', 400)
    return this.read<Page>(`ndr?status=open&page=${page}&per_page=${perPage}`)
  }
  async *pages(start = 1) {
    let page: number | null = start
    while (page !== null) {
      const batch: Page = await this.page(page)
      yield batch
      if (batch.next_page !== null && batch.next_page <= page) throw new TmsError('BAD_CURSOR', 502)
      page = batch.next_page
    }
  }
  async find(awb: string): Promise<Ndr> {
    if (!awbPattern.test(awb)) throw new TmsError('INVALID_AWB', 400)
    const data = await this.read<Page>('ndr?awb=' + encodeURIComponent(awb))
    const event = data.data
      .filter((row) => row.awb === awb)
      .sort(
        (a, b) =>
          Date.parse(b.attempted_at) - Date.parse(a.attempted_at) || b.attempt_no - a.attempt_no,
      )[0]
    if (!event) throw new TmsError('NDR_NOT_FOUND', 404)
    return event
  }
  async serviceable(pin: string) {
    if (!/^[1-9][0-9]{5}$/.test(pin)) return false
    const data = await this.read<{ pincode: string; valid: boolean; serviceable: boolean }>(
      'pincodes/' + pin,
    )
    if (
      data.pincode !== pin ||
      typeof data.valid !== 'boolean' ||
      typeof data.serviceable !== 'boolean'
    )
      throw new TmsError('PIN_UNVERIFIED', 502)
    return data.valid && data.serviceable
  }
  async shipment(awb: string) {
    if (!awbPattern.test(awb)) throw new TmsError('INVALID_AWB', 400)
    const status = await this.read<Shipment>('shipments/' + awb)
    if (status.awb !== awb || !Array.isArray(status.timeline))
      throw new TmsError('SHIPMENT_UNVERIFIED', 502)
    return status
  }
  // The courier may have saved a booking even if its reply never arrived.
  // Read it back first. Reuse the same operation ID even after a restart.
  async apply(
    awb: string,
    action: Action,
    id: string,
    options: { recovering?: boolean; beforeSend?: () => Promise<void> } = {},
  ): Promise<Evidence> {
    if (!awbPattern.test(awb) || !id) throw new TmsError('INVALID_ACTION', 400)
    const verify = async () => {
      const shipment = await this.shipment(awb)
      const found = proof(shipment, action)
      if (!found && action.kind !== 'opt-out' && (shipment.status !== 'NDR' || shipment.opted_out))
        throw new TmsError('CONFLICT', 409)
      return found
    }
    // Someone else may have closed the shipment since we opened the chat.
    // Leave their change alone and keep it out of our recovery count.
    // STOP still applies to a closed order.
    if (options.recovering || action.kind !== 'opt-out') {
      const done = await verify()
      if (done) {
        if (options.recovering) return done
        throw new TmsError('ALREADY_APPLIED', 409)
      }
    }
    for (let i = 0; i < 3; i++) {
      let accepted = false
      try {
        await this.request('shipments/' + awb + '/' + action.kind, {
          id,
          body: action.payload,
          guard: options.beforeSend,
        })
        accepted = true
      } catch (err) {
        if (!(err instanceof TmsError) || !err.transient || err.retryMs > this.remaining) throw err
        if (err.status === 429) continue
        await this.delay(backoff(i))
      }
      const result = await verify()
      if (result) return result
      if (accepted) throw new TmsError('VERIFY_PENDING', 503)
    }
    throw new TmsError('VERIFY_PENDING', 503)
  }
}
