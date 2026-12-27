import type { Ndr, Shipment } from '../server/tms/types'
import { origin, type TmsOrigin } from '../server/tms/client'
import type { ActionKind } from '../shared/domain'

export function failed(awb: string, phone = 'demo-' + awb): Ndr {
  return {
    awb,
    ndr_id: 'NDR' + awb,
    brand: 'Wakefit',
    customer: { name: 'Test recipient', phone, preferred_language: 'en' },
    address: { city: 'Mumbai', line1: 'Invented place', pincode: '400001' },
    payment_mode: 'COD',
    cod_amount: 955,
    attempt_no: 2,
    attempted_at: new Date(Date.now() - 300000).toISOString(),
    reason_code: 'CUSTOMER_NOT_REACHABLE',
    courier_remark: 'Phone switched off, no answer at door',
    status: 'open',
  }
}

export function transport(sandbox: TmsOrigin = origin) {
  const calls: { path: string; method: string; key?: string | null }[] = []
  const shipments = new Map<string, Shipment>()
  const writes = new Set<string>()
  const events = new Map<string, Ndr>()
  let beforeWrite: (() => Promise<void>) | undefined
  let afterWrite: (() => Promise<void>) | undefined
  const send: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    if (url.origin !== sandbox) throw new Error('Tests cannot call outside the transport mock')
    const path = url.pathname.slice(4)
    const headers = new Headers(init?.headers)
    const key = headers.get('Idempotency-Key')
    const method = init?.method ?? 'GET'
    calls.push({ path, method, key })
    if (path === 'sandbox/ndr' && method === 'POST' && key) {
      const input = JSON.parse(String(init?.body))
      const event = failed('TEST-' + crypto.randomUUID(), 'repeated-0000000000')
      event.reason_code = input.reason_code
      event.customer.preferred_language = input.language
      event.courier_remark = 'Test fixture'
      events.set(event.awb, event)
      return Response.json(event, { status: 201 })
    }
    if (path === 'ndr') {
      const awb = url.searchParams.get('awb')
      const data = awb ? [events.get(awb)].filter(Boolean) : []
      return Response.json({ data, page: 1, per_page: 50, next_page: null, total: data.length })
    }
    if (path.startsWith('pincodes/'))
      return Response.json({
        pincode: path.split('/')[1],
        valid: true,
        serviceable: !path.endsWith('/999999'),
      })
    const [area, awb, action] = path.split('/')
    if (area !== 'shipments' || !awb) return Response.json({}, { status: 404 })
    const ship: Shipment = shipments.get(awb) ?? {
      awb,
      status: 'NDR',
      payment_mode: 'COD',
      opted_out: false,
      timeline: [],
      next_attempt: null,
      address: {},
    }
    if (method === 'POST' && action && key && !writes.has(key)) {
      await beforeWrite?.()
      writes.add(key)
      const body = JSON.parse(String(init?.body))
      const event = {
        reattempt: 'REATTEMPT_SCHEDULED',
        address: 'ADDRESS_UPDATED',
        rto: 'RTO_CONFIRMED',
        'opt-out': 'CUSTOMER_OPTED_OUT',
        'payment-mode': 'PAYMENT_LINK_SENT',
      }[action as ActionKind]
      if (action === 'reattempt') {
        ship.status = event
        ship.next_attempt = body
      }
      if (action === 'address') ship.address = body
      if (action === 'payment-mode') ship.payment_mode = 'PREPAID_PENDING'
      if (action === 'rto') ship.status = event
      if (action === 'opt-out') ship.opted_out = true
      ship.timeline.push({ at: new Date().toISOString(), event, detail: '' })
      shipments.set(awb, ship)
      await afterWrite?.()
    }
    return Response.json(ship)
  }
  return {
    send,
    shipments,
    events,
    calls,
    writes,
    before(f: typeof beforeWrite) {
      beforeWrite = f
    },
    after(f: typeof afterWrite) {
      afterWrite = f
    },
  }
}
