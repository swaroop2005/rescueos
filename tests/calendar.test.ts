import { describe, it, expect, vi } from 'vitest'
import { decide, initial, type State } from '../server/agent/engine'
import { defaultPolicy } from '../server/agent/policy'
import type { AnalysisInput, Observation } from '../shared/interpret'
import type { Reason } from '../shared/domain'
import { readTime } from '../server/agent/time'

const saturday = Date.parse('2026-12-26T10:00:00+05:30')
const info = {
  reason: 'CUSTOMER_NOT_REACHABLE' as Reason,
  brand: 'Pilot',
  remark: '',
  city: 'Chennai',
  awb: 'PRACTICE',
  policy: defaultPolicy,
}
function runChat(now = saturday, reason = info.reason, suggestion?: Partial<Observation>) {
  const ctx = { ...info, reason }
  let state: State = initial(ctx)
  const analyze = vi.fn(async (_input: AnalysisInput) => {
    if (!suggestion) throw new Error('Test provider offline')
    return {
      provider: 'gemma' as const,
      model: 'test',
      input: 1,
      output: 1,
      ms: 1,
      observation: {
        goal: 'delivery' as const,
        day: 3,
        slot: 'afternoon' as const,
        ambiguous: false,
        ...suggestion,
      },
    }
  })
  return {
    analyze,
    async say(raw: string) {
      const decision = await decide(ctx, state, raw, {
        now,
        serviceable: async () => true,
        analyze,
      })
      state = decision.state
      return decision
    },
  }
}
describe('choosing one of the offered days in a conversation', () => {
  it('resolves each offered number across a leap year at the IST date boundary', () => {
    const start = Date.parse('2027-12-30T18:30:00Z')
    for (let i = 0; i < 370; i++) {
      const now = start + i * 86400000
      for (let ahead = 0; ahead <= 3; ahead++) {
        const expected = new Date(now + 19800000 + ahead * 86400000)
        const result = readTime(`${expected.getUTCDate()} afternoon?`, now, true)
        expect(result.date.value).toBe(expected.toISOString().slice(0, 10))
        expect(result.calendar?.dayOffset).toBe(expected.getUTCDay() === 0 ? undefined : ahead)
      }
    }
  })
  it('handles the customer’s day corrections, distinguishes the errors and waits for approval', async () => {
    const c = runChat()
    const late = await c.say('thursday afternoon?')
    const impossible = await c.say('32nd December?')
    const later = await c.say('31st December?')
    for (const d of [late, impossible, later]) {
      expect(d.state.slot).toBe('afternoon')
      expect(d.state.date).toBeUndefined()
      expect(d.state.proposal).toBeUndefined()
      expect(d.execute).toBeUndefined()
    }
    expect(impossible.text).toMatch(/calendar|exist|real date/i)
    expect(later.text).toMatch(/29 Dec/)
    expect(later.text).toContain('afternoon')
    expect(impossible.text).toContain('day number')
    expect(later.text).toContain('human')
    expect(late.text).not.toEqual(later.text)
    expect(late.text).not.toBe(impossible.text)
    const d = await c.say('29 afternoon?')
    expect(d.state.proposal).toMatchObject({
      kind: 'reattempt',
      payload: { date: '2026-12-29', slot: 'afternoon' },
    })
    expect(d.phase).toBe('review')
    expect(d.execute).toBeUndefined()
    expect((await c.say('yes')).execute).toEqual(d.state.proposal)
  })
  it.each([
    '29 afternoon?',
    '29th afternoon?',
    '29, afternoon please',
    'I can take it on 29 in the afternoon.',
    'could you drop it off on 29 afternoon?',
    '29 afternoon works for me',
    '29 ka afternoon slot chalega?',
    '29 को दोपहर में आना',
    '29 அன்று மதியம் வர முடியுமா?',
    'Tuesday 29 afternoon',
    'afternoon on 29',
    'on 29 in the afternoon',
    '29 ko dopahar',
    '२९ को दोपहर',
    '௨௯ மதியம்',
    '29th December afternoon',
    'Dec 29 afternoon',
    'can you come on 29 afternoon?',
    '29 Dec 2026 afternoon?',
    '29/12 afternoon',
  ])('understands %s without a provider', async (text) => {
    const d = await runChat().say(text)
    expect(d.state.proposal).toMatchObject({
      kind: 'reattempt',
      payload: { date: '2026-12-29', slot: 'afternoon' },
    })
    expect(d.execute).toBeUndefined()
  })
  it.each(['29', '29?', '29th?', '29th', '29 please', '29 ko'])(
    'keeps the earlier time when the customer answers with %s',
    async (text) => {
      const c = runChat()
      await c.say('Thursday afternoon')
      const d = await c.say(text)
      expect(d.state.proposal).toMatchObject({ payload: { date: '2026-12-29', slot: 'afternoon' } })
      expect(d.execute).toBeUndefined()
    },
  )
  it.each(['COD_NOT_READY', 'CUSTOMER_REFUSED', 'FUTURE_DELIVERY_REQUESTED'] as const)(
    'accepts a clear request for another delivery after %s',
    async (reason) => {
      const c = runChat(saturday, reason)
      const d = await c.say('29 afternoon?')
      expect(d.state.proposal).toMatchObject({
        kind: 'reattempt',
        payload: { date: '2026-12-29', slot: 'afternoon' },
      })
      expect(d.execute).toBeUndefined()
    },
  )
  it.each(['COD_NOT_READY', 'CUSTOMER_REFUSED'] as const)(
    'a bare number alone is not an appointment during %s',
    async (reason) => {
      const d = await runChat(saturday, reason).say('29')
      expect(d.state.date).toBeUndefined()
      expect(d.state.proposal).toBeUndefined()
    },
  )
  it('replaces a draft instead of approving the old day', async () => {
    const c = runChat()
    await c.say('Monday morning')
    const d = await c.say('29 afternoon?')
    expect(d.execute).toBeUndefined()
    expect(d.state.proposal).toMatchObject({ payload: { date: '2026-12-29', slot: 'afternoon' } })
    expect((await c.say('yes')).execute).toEqual(d.state.proposal)
  })
  it.each([
    '27 afternoon?',
    '30 morning',
    '31 evening',
    '32 morning',
    '28 or 29 afternoon?',
    '29 morning or evening',
    'not 29 afternoon',
    '29 not afternoon',
    'No. 29 morning',
    '29 afternoon 600020',
    'Monday 29 afternoon',
    '28,29 afternoon',
    '29 afternoon road',
    '29 afternoon or after work',
    '29 morning after lunch',
    'not after lunch',
    'after lunch or before work',
    '29 after lunch नहीं',
    '29 after work nahi',
    '29 after lunch is impossible',
    '29 after lunch is bad',
    '29 after work if I get home',
    'maybe 29 afternoon',
    '29 afternoon if possible only after 4 pm',
  ])('never silently keeps a previous approval for %s', async (text) => {
    const c = runChat()
    await c.say('Monday morning')
    const d = await c.say(text)
    expect(d.execute).toBeUndefined()
    expect(d.state.proposal).toBeUndefined()
    expect((await c.say('yes')).execute).toBeUndefined()
  })
  it.each(['29 at 3 pm', 'on 29 by 10', '29 को 4 बजे', '29 4 மணி'])(
    'preserves only the day for an exact hour · %s',
    async (text) => {
      const c = runChat()
      const d = await c.say(text)
      expect(d.state.date).toBe('2026-12-29')
      expect(d.state.slot).toBeUndefined()
      expect(d.event).toBe('Slot needed')
      expect(c.analyze).not.toHaveBeenCalled()
    },
  )
  it('distinguishes Sunday from an impossible date', async () => {
    const d = await runChat().say('27 afternoon?')
    expect(d.text).toMatch(/Sunday/i)
    expect(d.state.slot).toBe('afternoon')
    expect(d.state.date).toBeUndefined()
  })
  it.each([
    ['2026-12-30', '1 afternoon', '2027-01-01'],
    ['2026-02-27', '2nd morning', '2026-03-02'],
    ['2026-02-27', '2 morning', '2026-03-02'],
    ['2028-02-28', '29 morning', '2028-02-29'],
    ['2027-04-30', '01 morning', '2027-05-01'],
  ])('resolves an offered day from %s', async (start, text, target) => {
    const c = runChat(Date.parse(start + 'T10:00:00+05:30'))
    expect((await c.say(text)).state.proposal).toMatchObject({ payload: { date: target } })
  })
  it.each(['29', '2', 'Flat 29, Lake Road', '29 Evening Street', '29, Sun Avenue', '600020'])(
    'does not turn address replies into dates · %s',
    async (text) => {
      const c = runChat(saturday, 'ADDRESS_ISSUE')
      const d = await c.say(text)
      expect(d.state.date).toBeUndefined()
      expect(d.execute).toBeUndefined()
      expect(c.analyze).not.toHaveBeenCalled()
    },
  )
  it.each([
    'Flat 29',
    'OTP 29',
    'AWB 29',
    'pincode 600020',
    'my phone is 9000000000',
    'at 3 pm',
    '29 at 3 pm',
    '29:30',
    '29 rupees',
    'address 29 afternoon',
    '29 morning road',
    'card 29',
    '29@upi',
    'No. 29',
    'No 29',
    'amount 29',
  ])('blocks unrelated numbers or exact hours · %s', async (text) => {
    const c = runChat()
    const d = await c.say(text)
    expect(d.state.proposal).toBeUndefined()
    expect(d.execute).toBeUndefined()
    expect(c.analyze).not.toHaveBeenCalled()
  })
})
describe('private interpretation of scheduling language', () => {
  it.each([
    'not after lunch',
    '29 after work or before lunch',
    '29 after work does not work',
    'I am away after work',
    'maybe 29 after lunch',
  ])('ignores an overconfident suggestion for %s', async (text) => {
    const c = runChat(saturday, info.reason, { slot: 'evening' })
    await c.say('Tuesday morning')
    const d = await c.say(text)
    expect(d.state.proposal).toBeUndefined()
    expect(d.execute).toBeUndefined()
    expect((await c.say('yes')).execute).toBeUndefined()
  })
  it('uses a safe relative day for a short date and keeps the customer’s words authoritative', async () => {
    const c = runChat(saturday, info.reason, { day: 1, slot: 'morning' })
    const d = await c.say('29 afternoon?')
    expect(c.analyze).toHaveBeenCalledWith({
      language: 'en',
      context: 'delivery',
      words: 'day afternoon',
      dayOffset: 3,
      provider: 'auto',
    })
    expect(d.interpretation).toBe('Different interpretation')
    expect(d.state.proposal).toMatchObject({ payload: { date: '2026-12-29', slot: 'afternoon' } })
    expect(d.execute).toBeUndefined()
    await c.say('yes')
    expect(c.analyze).toHaveBeenCalledOnce()
  })
  it.each(['29', '29?', '29th'])(
    'a day alone cannot invite a model to invent the missing slot · %s',
    async (text) => {
      const c = runChat(saturday, info.reason, { slot: 'evening' })
      const d = await c.say(text)
      expect(d.event).toBe('Slot needed')
      expect(d.state.proposal).toBeUndefined()
      expect(d.execute).toBeUndefined()
    },
  )
  it('uses a suggested slot for indirect phrasing, with an explicit review and no automatic approval', async () => {
    const c = runChat(saturday, info.reason, { slot: 'evening' })
    const d = await c.say('29 after work?')
    expect(d.interpretation).toBe('Time suggested')
    expect(d.state.proposal).toMatchObject({ payload: { date: '2026-12-29', slot: 'evening' } })
    expect(d.execute).toBeUndefined()
    expect(d.text).toMatch(/evening/)
    expect((await c.say('yes')).execute).toEqual(d.state.proposal)
  })
  it('an inconsistent hint cannot replace a known appointment or pick an unrequested day', async () => {
    const c = runChat(saturday, info.reason, { day: 0, slot: 'evening' })
    await c.say('Tuesday morning')
    const d = await c.say('after work, please')
    expect(d.state.date).toBe('2026-12-29')
    expect(d.state.proposal).toBeUndefined()
    expect(d.interpretation).toBe('Different interpretation')
    const dayMissing = await runChat(saturday, info.reason, { day: 2, slot: 'evening' }).say(
      'After work please',
    )
    expect(dayMissing.state.date).toBeUndefined()
    expect(dayMissing.state.proposal).toBeUndefined()
  })
  it('records a model disagreement when a correction replaces a suggested window', async () => {
    const c = runChat(saturday, info.reason, { slot: 'evening' })
    expect((await c.say('29 after work?')).interpretation).toBe('Time suggested')
    const update = await c.say('Actually, after lunch would be better.')
    expect(update.interpretation).toBe('Different interpretation')
    expect(update.state.proposal).toMatchObject({
      payload: { date: '2026-12-29', slot: 'afternoon' },
    })
    expect(update.execute).toBeUndefined()
  })
  it('asks instead of accepting a speculative time from an uncertain model', async () => {
    const c = runChat(saturday, info.reason, { ambiguous: true })
    await c.say('Tuesday morning')
    const d = await c.say('Actually, after work would be better')
    expect(d.state.date).toBe('2026-12-29')
    expect(d.state.slot).toBeUndefined()
    expect(d.state.proposal).toBeUndefined()
    expect(d.execute).toBeUndefined()
  })
  it('understands common lunch phrasing locally when the provider is offline', async () => {
    const c = runChat()
    await c.say('Tuesday morning')
    const d = await c.say('Actually, after lunch would be better.')
    expect(d.state.proposal).toMatchObject({ payload: { date: '2026-12-29', slot: 'afternoon' } })
    expect(d.execute).toBeUndefined()
  })
  it.each(['29 after work?', '29 before work?'])(
    'asks for the slot on provider failure · %s',
    async (text) => {
      const c = runChat()
      const d = await c.say(text)
      expect(d.state.date).toBe('2026-12-29')
      expect(d.state.proposal).toBeUndefined()
      expect(d.event).toBe('Slot needed')
      expect(d.execute).toBeUndefined()
    },
  )
})
