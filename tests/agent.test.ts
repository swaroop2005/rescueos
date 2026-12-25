import { it, expect, describe, vi } from 'vitest'
import { initial, decide, afterSuccess, type State } from '../server/agent/engine'
import { opening, type CaseInfo } from '../server/agent/copy'
import { policyFor } from '../server/agent/policy'
import { allowedDate, businessDate } from '../server/agent/time'
import { dueStep } from '../server/agent/silence'
import { isOptOut } from '../server/agent/understand'
import type { Action, Reason } from '../shared/domain'
import type { Lang } from '../shared/interpret'

const monday = Date.parse('2026-12-21T03:00Z')
const policy = policyFor('Pilot')
const info: CaseInfo = {
  reason: 'CUSTOMER_NOT_REACHABLE',
  brand: 'Pilot',
  city: 'Mumbai',
  awb: 'XX123456',
  remark: '',
  policy,
}
function setup(reason: Reason = info.reason, lang: Lang = 'en', overrides: Partial<CaseInfo> = {}) {
  const ctx = { ...info, reason, ...overrides }
  let state: State = initial(ctx, lang)
  const writes: Action[] = []
  const serviceable = vi.fn(async (pin: string) => pin !== '999999')
  return {
    get state() {
      return state
    },
    serviceable,
    writes,
    async send(text: string, now = monday) {
      let reply = await decide(ctx, state, text, { now, serviceable })
      state = reply.state
      if (reply.execute) {
        writes.push(reply.execute)
        reply = afterSuccess(state, reply.execute, now)
        state = reply.state
      }
      return reply
    },
  }
}
describe('controlled delivery', () => {
  it.each([
    [
      'English',
      'Please come over the day after tomorrow in the afternoon',
      'yes please',
      2,
      'afternoon',
    ],
    ['Hinglish', 'Sorry bhai, kal subah theek hai', 'Haan sahi hai', 1, 'morning'],
    ['Hindi', 'माफ़ कीजिए, फ़ोन बंद था। कल शाम को भेज दीजिए।', 'हाँ, सही है', 1, 'evening'],
    ['Tamil', 'நாளை மறுநாள் காலை வாருங்கள்', 'ஆம், சரி', 2, 'morning'],
    ['calendar', '2026-12-23 evening', 'ok', 2, 'evening'],
    ['ordinal', 'the 24th of December in the afternoon', 'yes', 3, 'afternoon'],
    ['weekday', 'how about Tuesday morning', 'confirm', 1, 'morning'],
  ] as const)('collects and confirms %s', async (_, first, ok, offset, slot) => {
    const c = setup()
    expect((await c.send(first)).phase).toBe('review')
    expect(c.writes).toHaveLength(0)
    await c.send(ok)
    expect(c.writes).toMatchObject([
      { kind: 'reattempt', payload: { date: businessDate(monday, offset), slot } },
    ])
  })
  it('keeps the date when a slot is corrected, even when a yes is present', async () => {
    const c = setup()
    await c.send('tomorrow morning')
    await c.send('yes but make it evening instead')
    expect(c.writes).toHaveLength(0)
    await c.send('confirm')
    expect(c.writes).toMatchObject([{ payload: { date: '2026-12-22', slot: 'evening' } }])
  })
  it('does not take a conditional request as a confirmed write', async () => {
    const c = setup()
    await c.send('yes')
    await c.send('tomorrow')
    await c.send('morning or afternoon')
    await c.send('yes')
    expect(c.writes).toHaveLength(0)
  })
  it('accepts only a supported window and asks again for Sundays', async () => {
    const c = setup()
    const saturday = Date.parse('2026-12-26T03:00Z')
    const result = await c.send('tomorrow morning', saturday)
    expect(result.text).toMatch(/Sunday/)
    expect(c.state.date).toBeUndefined()
    await c.send('Monday instead', saturday)
    await c.send('yes', saturday)
    expect(c.writes).toMatchObject([{ payload: { date: '2026-12-28', slot: 'morning' } }])
  })
  it('never silently substitutes a day after midnight', async () => {
    const c = setup()
    const almostMidnight = Date.parse('2026-12-21T18:29:59Z')
    await c.send('today evening', almostMidnight)
    const d = await c.send('yes', almostMidnight + 2000)
    expect(d.event).toBe('Previous date expired')
    expect(c.writes).toHaveLength(0)
  })
  it('rejects dates outside the supported range and impossible calendar dates', () => {
    for (const invalid of ['2026-12-20', '2026-12-25', '2026-02-30', '2026-99-99', '24 December'])
      expect(allowedDate(invalid, monday)).toBe(false)
    expect(allowedDate('2026-12-24', monday)).toBe(true)
  })
  it('avoids promising an exact hour', async () => {
    const c = setup()
    expect((await c.send('tomorrow at 8pm')).text).toMatch(/time window/)
    expect(c.state.proposal).toBeUndefined()
  })
  it('respects changing a return into a delivery', async () => {
    const c = setup('CUSTOMER_REFUSED')
    await c.send('Please return this.')
    await c.send('Actually do not return it, deliver tomorrow afternoon')
    expect(c.state.proposal?.kind).toBe('reattempt')
    await c.send('yes')
    expect(c.writes).toMatchObject([{ kind: 'reattempt' }])
  })
  it('does not return a disputed parcel without consent', async () => {
    const c = setup('CUSTOMER_REFUSED')
    expect((await c.send('I never placed this order')).event).toBe('Order disputed')
    await c.send('no')
    expect(c.writes).toHaveLength(0)
  })
  it('ignores the initial reason when the customer asks to pay', async () => {
    const c = setup()
    await c.send('Can you send me a UPI payment link?')
    expect(c.writes).toHaveLength(0)
    const result = await c.send('yes')
    expect(result.text).toContain('pending')
    expect(c.writes).toEqual([{ kind: 'payment-mode', payload: { mode: 'prepaid' } }])
  })
  it('handles multiple goals with separate approvals', async () => {
    const c = setup('COD_NOT_READY')
    await c.send('I want prepaid and tomorrow evening delivery')
    const d = await c.send('yes')
    expect(d.state.proposal?.kind).toBe('reattempt')
    await c.send('yes')
    expect(c.writes.map((w) => w.kind)).toEqual(['payment-mode', 'reattempt'])
  })
})
describe('address safety', () => {
  it('requires all fields and checks the correct PIN', async () => {
    const c = setup('ADDRESS_ISSUE')
    await c.send('Address is wrong. Flat 28, Lake View Road, pincode 999999')
    expect(c.state.proposal).toBeUndefined()
    await c.send('400021')
    expect(c.state.field).toBe('landmark')
    await c.send('city library')
    await c.send('Yes, correct')
    expect(c.serviceable.mock.calls).toEqual([['999999'], ['400021']])
    expect(c.writes).toEqual([
      {
        kind: 'address',
        payload: {
          line1: 'Flat 28, Lake View Road',
          city: 'Mumbai',
          landmark: 'city library',
          pincode: '400021',
        },
      },
    ])
  })
  it('requires missing house number and permits edits', async () => {
    const c = setup('ADDRESS_ISSUE')
    await c.send('Address: Hill Road, near Town Hall, 400021')
    expect(c.state.field).toBe('house')
    await c.send('D-90')
    expect(c.state.proposal?.kind).toBe('address')
    await c.send('landmark: community centre')
    await c.send('yes')
    expect(c.writes).toMatchObject([
      { payload: { line1: 'D-90, Hill Road', landmark: 'community centre' } },
    ])
  })
  it('handles labelled multiline form fields', async () => {
    const c = setup('ADDRESS_ISSUE')
    await c.send('Address: 72, Pond Street\nLandmark: Library\nCity: Chennai\nPincode: 600020')
    expect(c.state.proposal).toMatchObject({
      payload: {
        line1: '72, Pond Street',
        landmark: 'Library',
        city: 'Chennai',
        pincode: '600020',
      },
    })
  })
})
describe('safe outcomes', () => {
  it.each([
    'STOP',
    'unsubscribe please',
    'बंद करें',
    'செய்திகள் வேண்டாம்',
    'stop messaging me',
    'message mat karo',
    'do not contact me',
  ])('opts out %s', (value) => expect(isOptOut(value)).toBe(true))
  it.each([
    'My phone was switched off',
    'stop wasting my time',
    'बस स्टॉप के पास',
    'फ़ोन बंद था',
    'stop by tomorrow',
    'bus stop',
  ])('keeps incidental uses of stop separate · %s', (value) => expect(isOptOut(value)).toBe(false))
  it.each(['get me a refund', 'discount do', 'free delivery?', 'தள்ளுபடி வேண்டும்', 'छूट चाहिए'])(
    'refuses concessions without a write · %s',
    async (text) => {
      const c = setup()
      await c.send('tomorrow evening')
      expect((await c.send(text)).outcome).toBe('no_promise')
      await c.send('yes')
      expect(c.writes).toHaveLength(0)
    },
  )
  it('respects brand restrictions even when asked directly', async () => {
    const c = setup('COD_NOT_READY', 'en', { policy: { ...policy, allowed: ['address'] } })
    expect((await c.send('Can I pay online?')).phase).toBe('human')
    expect(c.writes).toHaveLength(0)
  })
  it('identifies itself and keeps the full shipment ID out of the opening', () => {
    const message = opening(info, 'en')
    expect(message).toContain('AI')
    expect(message).not.toContain(info.awb)
  })
  it('allows one reminder then handover and skips customers who responded or opted out', () => {
    const x = {
      owner: false,
      phase: 'waiting' as const,
      replied: false,
      suppressed: false,
      opened: 0,
      policy,
    }
    expect(dueStep(x, 30 * 60000)).toBe('reminder')
    expect(dueStep({ ...x, reminded: 30 * 60000 }, 45 * 60000)).toBeNull()
    expect(dueStep({ ...x, reminded: 30 * 60000 }, 60 * 60000)).toBe('handover')
    for (const field of ['owner', 'suppressed', 'replied'])
      expect(dueStep({ ...x, [field]: true }, 60 * 60000)).toBeNull()
  })
})

describe('AI boundaries', () => {
  const model = async () => ({
    provider: 'gemma' as const,
    model: 'stub',
    input: 1,
    output: 1,
    ms: 1,
    observation: { goal: 'delivery' as const, day: 1, slot: 'evening' as const, ambiguous: false },
  })
  it.each(['morning please', 'tomorrow please', 'please reschedule'])(
    'never infers missing calendar fields from the model · %s',
    async (text) => {
      const result = await decide(info, initial(info), text, {
        now: monday,
        serviceable: async () => true,
        analyze: model,
      })
      expect(result.state.proposal).toBeUndefined()
      expect(result.phase).toBe('active')
    },
  )
  it('uses an unambiguous model interpretation to move a vague request forward', async () => {
    const result = await decide(info, initial(info), 'I am back from travelling now', {
      now: monday,
      serviceable: async () => true,
      analyze: model,
    })
    expect(result.event).toBe('Date needed')
    expect(result.state.focus).toBe('delivery')
    expect(result.execute).toBeUndefined()
  })
  it('does not invent a delivery after a payment request', async () => {
    const result = await decide(info, initial(info), 'link bhej do please for UPI', {
      now: monday,
      serviceable: async () => true,
      analyze: model,
    })
    expect(result.state.proposal?.kind).toBe('payment-mode')
    expect(result.state.queue).toEqual([])
  })
  it('hands over an outstanding goal when policy no longer permits it', () => {
    const decision = afterSuccess(
      { ...initial(info), queue: ['delivery'], date: businessDate(monday, 1), slot: 'evening' },
      { kind: 'payment-mode', payload: { mode: 'prepaid' } },
      monday,
      { ...policy, allowed: ['payment-mode'] },
    )
    expect(decision.phase).toBe('human')
    expect(decision.state.proposal).toBeUndefined()
  })
})
