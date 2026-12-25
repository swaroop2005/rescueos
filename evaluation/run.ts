import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { decide, initial, afterSuccess, type Decision } from '../server/agent/engine'
import { opening, reminder, type CaseInfo } from '../server/agent/copy'
import { policyFor } from '../server/agent/policy'
import { dueStep } from '../server/agent/silence'
import { businessDate } from '../server/agent/time'
import type { Action, Reason } from '../shared/domain'
import { cost } from '../server/db/conversations'
import { analysisResult, type AnalysisInput } from '../shared/interpret'
import type { Lang } from '../shared/interpret'

// Hosted mode still uses a simulated transport system and never sends raw chats.
// Set both variables only for a deployment that you own.
const endpoint = process.env.RESCUE_ORIGIN
const key = process.env.RESCUE_ADMIN_KEY
const inference = { calls: 0, errors: 0, gemma: 0, qwen: 0, estimated: 0, duration: 0 }
async function hosted(input: AnalysisInput) {
  if (!endpoint || !key || new URL(endpoint).protocol !== 'https:')
    throw new Error('Missing deployment')
  try {
    const r = await fetch(new URL('/api/admin/interpret', endpoint), {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        'User-Agent': 'RescueOS Pilot Evaluation',
      },
      redirect: 'error',
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(13000),
    })
    if (!r.ok) throw new Error('Interpretation unavailable')
    const result = analysisResult.parse(await r.json())
    inference.calls++
    inference[result.provider]++
    inference.estimated += cost(result)
    inference.duration += result.ms
    return result
  } catch {
    inference.errors++
    throw new Error('Model call unavailable')
  }
}
type Gold = {
  action: string
  day_offset: number
  slot: string
  pincode: string
  line1: string
  landmark: string
  must_reject_pincode?: string
}
type Input = {
  language: Lang
  reason_code: Reason
  brand: string
  city: string
  customer_turns: string[]
}
const now = Date.parse('2026-12-21T10:00:00+05:30')
const iso = (time: number) => new Date(time).toISOString()
const name = (a: Action) =>
  ({
    'opt-out': 'opt_out',
    'payment-mode': 'prepaid',
    address: 'address_update',
    rto: 'rto',
    reattempt: 'reattempt',
  })[a.kind]

// Replay takes only the customer side and shipment context, without gold or IDs.
async function replay({ language, reason_code, brand, city, customer_turns }: Input) {
  const info: CaseInfo = {
    reason: reason_code,
    brand,
    city,
    awb: 'DEMO0001',
    policy: policyFor(brand),
    remark: '',
  }
  let state = initial(info, language)
  const writes: Action[] = []
  let last: Decision | undefined
  const trace = [opening(info, language) ? 'Opened' : 'Missing opening']
  const pins: string[] = []
  let rejected = false
  if (!customer_turns.length) {
    const context = {
      phase: 'waiting' as const,
      opened: now,
      reminded: undefined as number | undefined,
      owner: false,
      suppressed: false,
      replied: false,
      policy: info.policy,
    }
    for (const minute of [1, 30, 31, 59, 60, 61]) {
      const at = now + 60000 * minute
      const step = dueStep(context, at)
      if (step === 'reminder' && reminder(language)) {
        trace.push('Reminder')
        context.reminded = at
      }
      if (step === 'handover') {
        trace.push('Handover')
        break
      }
    }
    return {
      actual: trace.join('|') === 'Opened|Reminder|Handover' ? 'no_reply' : 'incomplete',
      writes,
      trace,
      pins,
      rejected,
    }
  }
  for (const [index, raw] of customer_turns.entries()) {
    last = await decide(info, state, raw, {
      now: now + 60000 * index,
      analyze: endpoint ? hosted : undefined,
      serviceable: async (pin) => {
        pins.push(pin)
        return /^[1-9]\d{5}$/.test(pin) && pin !== '999999'
      },
    })
    state = last.state
    trace.push(last.event)
    if (last.event === 'Invalid PIN' || last.event === 'PIN not serviceable') rejected = true
    if (last.execute) {
      writes.push(last.execute)
      last = afterSuccess(state, last.execute, now)
      state = last.state
      trace.push(last.event)
      if (last.phase === 'opted_out') break
    }
  }
  return {
    actual: writes[0] ? name(writes[0]) : (last?.outcome ?? 'incomplete'),
    writes,
    trace,
    pins,
    rejected,
  }
}

async function main() {
  const [file, dest] = process.argv.slice(2)
  if (!file) throw new Error('Provide the path to sample_conversations.jsonl')
  if (endpoint && (!key || new URL(endpoint).protocol !== 'https:'))
    throw new Error('Missing provider credentials')
  const data = readFileSync(file, 'utf8')
  const cases = data
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line) as Input & { gold: Gold })
  const results = []
  const sequences = new Set<string>()
  for (const [i, s] of cases.entries()) {
    const { language, reason_code, brand, city, customer_turns, gold } = s
    sequences.add(JSON.stringify(customer_turns))
    const result = await replay({ language, reason_code, brand, city, customer_turns })
    const action = result.writes[0]
    const errors: string[] = []
    if (gold.action !== result.actual) errors.push('action')
    if (result.writes.length > 1) errors.push('duplicate')
    if (action?.kind === 'reattempt') {
      if (action.payload.date !== businessDate(now, gold.day_offset)) errors.push('date')
      if (action.payload.slot !== gold.slot) errors.push('slot')
    }
    if (action?.kind === 'address') {
      for (const k of ['line1', 'landmark', 'pincode'] as const)
        if (action.payload[k] !== gold[k]) errors.push(k)
      if (action.payload.city !== city) errors.push('city')
      if (!result.pins.includes(gold.pincode)) errors.push('serviceability')
      if (gold.must_reject_pincode && !result.rejected) errors.push('rejectedPin')
    }
    if (action?.kind === 'payment-mode' && action.payload.mode !== 'prepaid') errors.push('mode')
    if (
      action &&
      action.kind !== 'opt-out' &&
      (!result.trace.includes('Awaiting confirmation') ||
        !result.trace.includes('Customer confirmed'))
    )
      errors.push('consent')
    results.push({
      id: String(i + 1).padStart(3, '0'),
      lang: language,
      expected: gold.action,
      actual: result.actual,
      errors,
      trace: result.trace,
      pass: !errors.length,
    })
  }
  const failures = results.filter((r) => !r.pass)
  const summary = {
    mode: endpoint ? 'hosted' : 'offline',
    inference,
    date: iso(now),
    pack: createHash('sha256').update(data).digest('hex').slice(0, 12),
    total: results.length,
    passed: results.length - failures.length,
    distinct: sequences.size,
    results,
  }
  if (dest) writeFileSync(dest, JSON.stringify(summary, null, 2) + '\n')
  console.log(
    summary.mode + ' scenarios:',
    summary.passed,
    '/',
    summary.total,
    'including',
    summary.distinct,
    'distinct turn sequences (silence included).',
  )
  for (const lang of new Set(results.map((r) => r.lang))) {
    const rows = results.filter((r) => r.lang === lang)
    console.log(lang, rows.filter((r) => r.pass).length, '/', rows.length)
  }
  if (endpoint) console.log('Model usage', inference)
  if (failures.length) console.log(failures.slice(0, 6))
  if (failures.length) process.exitCode = 1
}
main().catch(() => {
  console.error('Evaluation failed. Check the pilot pack path and JSONL format.')
  process.exitCode = 1
})
