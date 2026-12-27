// Use fictional shipments. Call the public judge routes, then read the
// courier record directly to check what changed.
import { strict as assert } from 'node:assert'
import { scenarios, type Scenario } from '../evaluation/scenarios'
import {
  origin as replacement,
  portalOrigin,
  TmsClient,
  TmsError,
  type Reserve,
} from '../server/tms/client'
import { fixture, standaloneReserve } from './sandbox-fixture'

const sandbox = process.argv.includes('--portal') ? portalOrigin : replacement
const origin = new URL(process.argv[2] ?? '')
if (origin.protocol !== 'https:' || origin.username || origin.password)
  throw Error('Pass your HTTPS deployment origin')
type Turn = { conversation_id?: string; messages: { text: string }[] }
async function post(path: string, input: unknown) {
  const r = await fetch(new URL('/api/eval/conversations' + path, origin), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'RescueOS conversation checks' },
    body: JSON.stringify(input),
    redirect: 'error',
    signal: AbortSignal.timeout(72000),
  })
  if (!r.ok) throw Error('Evaluator HTTP ' + r.status)
  return (await r.json()) as Turn
}
const events = {
  reattempt: 'REATTEMPT_SCHEDULED',
  address: 'ADDRESS_UPDATED',
  'payment-mode': 'PAYMENT_LINK_SENT',
  rto: 'RTO_CONFIRMED',
}
async function check(test: Scenario, key: string, reserve: Reserve, stage: (name: string) => void) {
  stage('create shipment')
  const awb = await fixture({
    origin: sandbox,
    path: 'ndr',
    key,
    data: { reason_code: test.reason, language: test.lang, customer_name: 'Test recipient' },
  })
  const tms = new TmsClient(key, { origin: sandbox, reserve })
  stage('open conversation')
  const first = await post('', { awb, tms_api_key: key })
  assert(first.conversation_id && first.messages[0]?.text.includes('STOP'), 'Missing opening')
  const reply = async (text: string) => {
    const out = await post('/' + first.conversation_id + '/messages', { text })
    return out.messages.map((m) => m.text).join(' ')
  }
  for (const [i, [text, phrase]] of test.turns.entries()) {
    stage('message ' + (i + 1))
    const answer = await reply(text)
    assert(answer && (!phrase || answer.includes(phrase)), 'Unexpected reply at turn ' + (i + 1))
  }
  stage('read before approval')
  const before = await tms.shipment(awb)
  assert(
    !before.next_attempt &&
      !before.opted_out &&
      !before.timeline.some((t) => Object.values(events).includes(t.event)),
    'Premature change',
  )
  stage('approve')
  await reply(test.approve)
  stage('repeat approval')
  await reply(test.approve)
  stage('read after approval')
  const after = await tms.shipment(awb)
  const actions = after.timeline.filter((t) => Object.values(events).includes(t.event))
  assert(
    actions.length === 1 && actions[0]?.event === events[test.expected] && !after.opted_out,
    'Incorrect action count',
  )
  switch (test.expected) {
    case 'reattempt':
      assert(
        after.next_attempt?.date === test.date && after.next_attempt?.slot === test.slot,
        'Wrong time',
      )
      break
    case 'address':
      assert(
        after.address.line1 === 'Flat 9, Garden Street' &&
          after.address.pincode === '600020' &&
          after.address.landmark === 'Demo Library',
        'Wrong address',
      )
      break
    case 'payment-mode':
      assert(after.payment_mode === 'PREPAID_PENDING', 'Unexpected payment status')
      break
    case 'rto':
      assert(after.status === 'RTO_CONFIRMED', 'Return missing')
      break
  }
}
async function main() {
  // An interrupted check gets a fresh fixture. Never replay a possibly delivered message.
  console.log('Synthetic shipments from', sandbox)
  const selected = new Set(process.argv.slice(3).filter((arg) => arg !== '--portal'))
  const list = scenarios(Date.now()).filter(
    (t) => !selected.size || selected.has(t.lang + '/' + t.reason),
  )
  if (selected.size && list.length !== selected.size) {
    console.error('Select cases by language/reason, e.g. en/ADDRESS_ISSUE')
    process.exitCode = 1
    return
  }
  // Use a separate sandbox tenant for each language. The client waits for
  // Retry-After if a tenant reaches its request limit.
  let key = ''
  let reserve = standaloneReserve()
  let passed = 0
  let language: Scenario['lang'] | undefined
  for (const test of list) {
    if (test.lang !== language) {
      language = test.lang
      reserve = standaloneReserve()
      key = await fixture({
        origin: sandbox,
        path: 'tenants',
        data: { name: 'RescueOS conversation rehearsal ' + test.lang },
      })
    }
    let stage = 'start'
    try {
      await check(test, key, reserve, (s) => {
        stage = s
      })
      passed++
      console.log('PASS', test.lang, test.reason, '·', events[test.expected])
    } catch (e) {
      const issue =
        e instanceof Error &&
        /^(?:Unexpected reply at turn \d+|Evaluator HTTP \d{3}|Sandbox ndr HTTP \d{3}|Premature change|Missing opening|Incorrect action count|Wrong time|Wrong address|Unexpected payment status|Return missing)$/.test(
          e.message,
        )
          ? e.message
          : e instanceof TmsError
            ? 'Courier verification HTTP ' + e.status
            : e instanceof Error && e.name === 'TimeoutError'
              ? 'Request timeout'
              : 'Transport check failed'
      console.error('FAIL', test.lang, test.reason, '·', stage, '·', issue)
    }
  }
  console.log(passed, '/', list.length, 'independently verified scenarios')
  if (passed !== list.length) process.exitCode = 1
}
main().catch(() => {
  console.error('Sandbox setup unavailable')
  process.exitCode = 1
})
