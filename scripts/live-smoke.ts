// Manual, synthetic-only end-to-end check. Never use a real customer key here.
import { strict as assert } from 'node:assert'
import { origin, portalOrigin, TmsClient } from '../server/tms/client'
import { fixture, standaloneReserve } from './sandbox-fixture'
import { allowedDate, businessDate, displayDate } from '../server/agent/time'
import type { Ndr, Shipment } from '../server/tms/types'

// Select where to issue the key and verify the write. The public judge
// request deliberately sends no origin hint.
const sandbox = process.argv.includes('--portal') ? portalOrigin : origin
const url = process.argv[2] ?? ''
if (!url || !(new URL(url).protocol === 'https:' || new URL(url).hostname === 'localhost'))
  throw new Error('Pass a live HTTPS origin')
const headers = {
  'Content-Type': 'application/json',
  'User-Agent': 'RescueOS independent smoke / 1.0',
}
async function json<T>(path: string, body: unknown) {
  const r = await fetch(path, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(65000),
    redirect: 'error',
  })
  if (!r.ok) throw new Error('Evaluator HTTP ' + r.status)
  return r.json() as Promise<T>
}
const createCase = (
  key: string,
  language: string,
  reason: Ndr['reason_code'] = 'CUSTOMER_NOT_REACHABLE',
) =>
  fixture({
    origin: sandbox,
    path: 'ndr',
    key,
    data: { reason_code: reason, language, customer_name: 'Test recipient' },
  })
type Turn = { messages: { text: string }[] }
// All cases use fictional data. Sandbox-created shipments can share a phone
// within a tenant, so run STOP last, then check the response to another turn.
async function otherOutcomes(base: string) {
  const key = await fixture({
    origin: sandbox,
    path: 'tenants',
    data: { name: 'RescueOS multilingual smoke' },
  })
  const tms = new TmsClient(key, { origin: sandbox, reserve: standaloneReserve() })
  async function open(language: string, reason: Ndr['reason_code'], script: RegExp) {
    const awb = await createCase(key, language, reason)
    const r = await json<Turn & { conversation_id: string }>(base, { awb, tms_api_key: key })
    assert(script.test(r.messages[0]?.text ?? ''), 'Wrong opening script')
    const send = async (text: string) => {
      const out = await json<Turn>(base + '/' + r.conversation_id + '/messages', { text })
      return out.messages.map((m) => m.text).join(' ')
    }
    const read = () => tms.shipment(awb)
    // The public demo must never expose an evaluator's message history.
    const desk = await fetch(new URL('/api/desk/cases/' + r.conversation_id, base), {
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    })
    assert(desk.status === 404, 'Evaluator visible on demo desk')
    await desk.body?.cancel()
    return { send, read }
  }
  const verify = (s: Shipment, event: string, count = 1) =>
    assert(s.timeline.filter((e) => e.event === event).length === count, 'Unexpected TMS timeline')
  const addr = await open('ta', 'ADDRESS_ISSUE', /[\u0b80-\u0bff]/)
  const blocked = await addr.send(
    'முகவரி தவறு. Flat 62, Demo Road, Test school அருகில், பின்கோடு 999999',
  )
  assert(blocked.includes('சேவை இல்லை'), 'Expected serviceability rejection')
  const review = await addr.send('மன்னிக்கவும், 600020')
  assert(review.includes('600020') && review.includes('Test school'), 'Incomplete update')
  verify(await addr.read(), 'ADDRESS_UPDATED', 0)
  await addr.send('ஆம், சரி')
  const updated = await addr.read()
  verify(updated, 'ADDRESS_UPDATED')
  assert(
    updated.address.pincode === '600020' && updated.address.landmark === 'Test school',
    'Wrong address',
  )
  console.log(
    'PASS · Tamil address correction, unserviceable PIN rejected, replacement checked and verified',
  )
  const pay = await open('hi', 'COD_NOT_READY', /[\u0900-\u097f]/)
  await pay.send('ऑनलाइन भुगतान चाहिए')
  verify(await pay.read(), 'PAYMENT_LINK_SENT', 0)
  const result = await pay.send('हाँ, सही है')
  assert(result.includes('बाकी') && !result.includes('तारीख'), 'Payment disposition')
  const pending = await pay.read()
  verify(pending, 'PAYMENT_LINK_SENT')
  assert(pending.payment_mode === 'PREPAID_PENDING', 'Payment must be pending')
  console.log('PASS · Hindi prepaid switch, pending payment, no extra delivery request')
  const back = await open('en', 'CUSTOMER_REFUSED', /refusal|order/i)
  await back.send("I didn't order this. Please send it back.")
  verify(await back.read(), 'RTO_CONFIRMED', 0)
  await back.send('Yes, correct')
  verify(await back.read(), 'RTO_CONFIRMED')
  console.log('PASS · English refusal, explicit consent and one confirmed return')
  const stop = await open('en', 'CUSTOMER_NOT_REACHABLE', /reach|attempt/i)
  const opt = await stop.send('STOP')
  assert(
    opt.includes('opted out') &&
      !(await stop.send('Try again tomorrow')) &&
      !(await stop.send('STOP')),
    'Opt out failed',
  )
  const last = await stop.read()
  assert(last.opted_out, 'Contact not withdrawn')
  verify(last, 'CUSTOMER_OPTED_OUT')
  console.log(
    'PASS · opt-out synced once, subsequent silence and eval isolation from the public desk',
  )
}
async function main() {
  console.log('Synthetic shipments from', sandbox)
  const root = await fetch(url, { headers, signal: AbortSignal.timeout(10000) })
  assert(root.ok && root.headers.get('Content-Type')?.includes('text/html'), 'UI unavailable')
  const api_key = await fixture({
    origin: sandbox,
    path: 'tenants',
    data: { name: 'RescueOS external smoke' },
  })
  const awb = await createCase(api_key, 'hinglish')
  const base = new URL('/api/eval/conversations', url).href
  const start = () => json<Turn & { conversation_id: string }>(base, { awb, tms_api_key: api_key })
  const first = await start()
  assert(first.conversation_id && first.messages[0]?.text, 'Missing conversation')
  assert((await start()).conversation_id === first.conversation_id, 'Duplicate start')
  const reply = (text: string) =>
    json<Turn>(base + '/' + first.conversation_id + '/messages', { text })
  const now = Date.now()
  const day = allowedDate(businessDate(now, 1), now) ? 1 : 2
  const date = businessDate(now, day)
  // A real but unavailable day and an impossible date need different answers.
  // Retain the time through both, then accept just the number of an offered day.
  const late = await reply(`${businessDate(now, 4)} afternoon?`)
  assert(late.messages[0]?.text.includes('latest day'), 'Expected scheduling horizon')
  const impossible = await reply('32nd December?')
  assert(impossible.messages[0]?.text.includes('calendar'), 'Expected calendar correction')
  const bare = await reply(String(Number(date.slice(-2))))
  assert(
    bare.messages[0]?.text.includes(displayDate(date, 'en') + ' · afternoon (IST)'),
    'Lost previous time',
  )
  const short = await reply(`${Number(date.slice(-2))} afternoon?`)
  const review = short.messages[0]?.text
  assert(
    review?.includes(displayDate(date, 'en')) && review.includes('afternoon'),
    'Short date review',
  )
  const early = await reply(day === 1 ? 'Kal subah aa jao' : 'Parso subah aa jao')
  assert(early.messages[0]?.text.includes('subah'), 'First proposal')
  const correction = await reply('Nahi, shaam ko')
  assert(correction.messages[0]?.text.includes('shaam'), 'Correction')
  const reserve = standaloneReserve()
  const tms = new TmsClient(api_key, { origin: sandbox, reserve })
  assert(!(await tms.shipment(awb)).next_attempt, 'Premature write')
  const accepted = await reply('Haan sahi hai')
  assert(accepted.messages[0]?.text.includes('shaam'), 'Missing confirmation')
  await reply('Haan sahi hai')
  const shipment = await tms.shipment(awb)
  assert(
    shipment.next_attempt?.slot === 'evening' && shipment.next_attempt.date === date,
    'Wrong booking',
  )
  assert(
    shipment.timeline.filter((e) => e.event === 'REATTEMPT_SCHEDULED').length === 1,
    'Duplicate booking',
  )
  console.log(
    'PASS · public app, both eval routes, repeated start, short date, correction, consent and one verified booking',
  )

  const second = await createCase(api_key, 'en')
  let dropped = false,
    writes = 0
  const lossy = new TmsClient(api_key, {
    origin: sandbox,
    reserve,
    send: async (path, init) => {
      const response = await fetch(path, init)
      if (init?.method === 'POST' && response.ok) {
        writes++
        if (!dropped) {
          dropped = true
          await response.body?.cancel()
          throw new Error('deliberately lost a successful response')
        }
      }
      return response
    },
  })
  const receipt = await lossy.apply(
    second,
    { kind: 'reattempt', payload: { date, slot: 'afternoon', note: 'Synthetic recovery check' } },
    crypto.randomUUID(),
  )
  assert(
    dropped && writes === 1 && receipt.count === 1,
    'Injected loss was not recovered exactly once',
  )
  console.log(
    'PASS · real sandbox with a deliberately discarded successful response in the TMS client',
  )
  if (process.argv.includes('--all')) await otherOutcomes(base)
}
main().catch((e) => {
  // Error text from arbitrary upstream services can include real data.
  console.error(
    e instanceof Error &&
      /^((Evaluator|Sandbox (tenants|ndr)) HTTP \d{3}|[A-Za-z ,.-]{1,80})$/.test(e.message)
      ? e.message
      : 'External check failed',
  )
  process.exitCode = 1
})
