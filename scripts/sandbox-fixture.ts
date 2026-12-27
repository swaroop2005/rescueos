import { checkedOrigin, origin, retryAfter, type TmsOrigin } from '../server/tms/client'

// The live app coordinates reservations in PostgreSQL. A standalone verifier
// has no database. Preserve the sandbox's Retry-After deadline across reads
// and retries instead of immediately consuming the client's entire retry count.
export function standaloneReserve(clock = Date.now) {
  let until = 0
  let minute: number[] = []
  return async (pauseMs = 0) => {
    const now = clock()
    if (pauseMs > 0) until = Math.max(until, now + pauseMs)
    minute = minute.filter((at) => at > now - 60000)
    const wait = Math.max(0, until - now, minute.length >= 30 ? minute[0]! + 60000 - now : 0)
    if (!wait && !pauseMs) minute.push(now)
    return wait
  }
}

type Setup =
  | { path: 'tenants'; data: { name: string } }
  | {
      path: 'ndr'
      key: string
      data: { reason_code: string; language: string; customer_name: string }
    }

// The sandbox can return 500 before we have a shipment to test. Keep setup
// retries separate so an evaluator error or a bad business action fails CI.
export async function fixture(
  setup: Setup & { origin?: TmsOrigin },
  wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
) {
  const host = checkedOrigin(setup.origin ?? origin)
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'RescueOS independent smoke / 1.0',
    'Idempotency-Key': crypto.randomUUID(),
    ...(setup.path === 'ndr' ? { Authorization: 'Bearer ' + setup.key } : {}),
  }
  const body = JSON.stringify(setup.data)
  let budget = 62000
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(host + '/v1/sandbox/' + setup.path, {
      method: 'POST',
      headers,
      body,
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    })
    if (response.ok) {
      const result = await response.json().catch(() => null)
      const value = setup.path === 'tenants' ? result?.api_key : result?.awb
      if (typeof value !== 'string' || !value.trim()) throw new Error('Invalid sandbox fixture')
      return value
    }
    const status = response.status
    await response.body?.cancel()
    const pause =
      status === 429
        ? retryAfter(response.headers.get('Retry-After')) + 20
        : Math.ceil((200 + Math.random() * 100) * 2 ** attempt)
    if (attempt >= 3 || pause > budget || (status !== 429 && status < 500)) {
      throw new Error(`Sandbox ${setup.path} HTTP ${status}`)
    }
    budget -= pause
    console.warn(`Sandbox ${setup.path} HTTP ${status} · retrying setup`)
    await wait(pause)
  }
}
