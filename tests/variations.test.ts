import { describe, expect, it, afterAll } from 'vitest'
import { afterSuccess, decide, initial, type State } from '../server/agent/engine'
import { defaultPolicy } from '../server/agent/policy'
import { opening, type CaseInfo } from '../server/agent/copy'
import { command, isOptOut } from '../server/agent/understand'
import { normalize } from '../server/agent/time'
import type { Lang } from '../shared/interpret'
import type { Action, Reason } from '../shared/domain'

import { configured, hosted, inference } from '../evaluation/hosted'
// Run offline by default. Hosted mode still uses a synthetic TMS and a fixed Monday.
const withModel = process.env.RESCUE_AI_TEST === '1'
if (withModel && !configured) throw new Error('Configure your own deployment for hosted tests')
afterAll(() => {
  if (withModel) {
    console.log('Masked variations', inference)
    expect(inference.calls).toBeGreaterThan(0)
  }
})
const monday = Date.parse('2026-12-21T11:00:00+05:30')
function driver(reason: Reason = 'CUSTOMER_NOT_REACHABLE', language: Lang = 'en') {
  const info: CaseInfo = {
    reason,
    brand: 'Example',
    city: 'Mumbai',
    awb: 'TEST-A123',
    remark: '',
    policy: defaultPolicy,
  }
  let state: State = initial(info, language)
  const writes: Action[] = []
  let phase: string = 'waiting'
  const send = async (text: string) => {
    const d = await decide(info, state, text, {
      now: monday,
      analyze: withModel ? hosted : undefined,
      serviceable: async (pin) => pin !== '999999',
    })
    phase = d.phase
    state = d.state
    if (d.execute) {
      writes.push(d.execute)
      const done = afterSuccess(state, d.execute, monday)
      state = done.state
      phase = done.phase
    }
    return d
  }
  return {
    send,
    writes,
    get phase() {
      return phase
    },
    get state() {
      return state
    },
    info,
  }
}

describe('rephrased delivery requests', () => {
  it.each([
    ['tuesday afternoon', 'yes, that works for me', 1, 'afternoon'],
    ['Can you drop it off day after tomorrow in the evening?', 'Sure, go ahead', 2, 'evening'],
    ['kal dopahar mein aa jana', 'haan pakka', 1, 'afternoon'],
    ['parso subah bhejna', 'haan ji kar dijiye', 2, 'morning'],
    ['kal shaam ko ana', 'haan bhai kar do', 1, 'evening'],
    ['tmrw morning please', 'ok pls confirm', 1, 'morning'],
    ['नमस्ते, परसों दोपहर को भेजिए', 'जी हाँ, कर दीजिए', 2, 'afternoon'],
    ['कल शाम पार्सल दे देना', 'हाँ ठीक है कर दो', 1, 'evening'],
    ['நாளைக்கு மதியம் கொண்டு வாருங்கள்', 'ஆம், உறுதி செய்கிறேன்', 1, 'afternoon'],
    ['மறுநாள் காலை வர முடியுமா?', 'சரி செய்யுங்கள்', 2, 'morning'],
    ['naalai marunaal maalai varunga', 'aama seri', 2, 'evening'],
    ['22/12/2026 afternoon', 'yes, book it', 1, 'afternoon'],
    ['22nd evening suits me', 'yes', 1, 'evening'],
    ['after two days in the morning', 'confirm it', 2, 'morning'],
    ['आज शाम भेज दीजिए', 'बिलकुल सही है', 0, 'evening'],
    ['In 3 days around noon', 'yes please do', 3, 'afternoon'],
  ] as const)('confirms %s', async (first, confirm, offset, slot) => {
    const c = driver()
    await c.send(first)
    expect(c.writes).toHaveLength(0)
    expect(c.state.proposal).toMatchObject({
      kind: 'reattempt',
      payload: { date: '2026-12-' + (21 + offset), slot },
    })
    await c.send(confirm)
    expect(c.writes).toHaveLength(1)
  })
  it.each([
    ['tomorrow morning', 'not morning, evening', '2026-12-22', 'evening'],
    ['tomorrow morning', 'tomorrow is bad. Wednesday instead', '2026-12-23', 'morning'],
    ['kal subah', 'subah nahi, shaam', '2026-12-22', 'evening'],
    ['कल शाम', 'नहीं, परसों सुबह ठीक है', '2026-12-23', 'morning'],
    ['நாளை காலை', 'காலை வேண்டாம், மாலை', '2026-12-22', 'evening'],
    ['tomorrow morning', 'sorry, day after instead', '2026-12-23', 'morning'],
    ['tomorrow evening', 'go for the afternoon instead', '2026-12-22', 'afternoon'],
    ['tomorrow morning', 'wait I meant Wednesday afternoon', '2026-12-23', 'afternoon'],
    ['today afternoon', 'no, make it tomorrow', '2026-12-22', 'afternoon'],
  ] as const)('changes %s → %s', async (a, b, date, slot) => {
    const c = driver()
    await c.send(a)
    await c.send(b)
    expect(c.writes).toHaveLength(0)
    expect(c.state.proposal).toMatchObject({ kind: 'reattempt', payload: { date, slot } })
  })
  it.each([
    'not tomorrow',
    'tomorrow or wednesday',
    'I cannot take it tomorrow',
    'tomorrow won’t work',
    'no thanks',
    'only at 9:45',
    'Friday morning',
    'not before 8pm',
    'next month',
    "I'm not available in the morning",
    'do not come tomorrow morning',
    'thanks',
    'are you sure?',
    'yes?',
    'stop, I need to check',
    'tomorrow morning or evening',
    'tomorrow not possible',
    'tomorrow doesn’t suit',
    'मुझे कल नहीं चाहिए',
    'காலையில் வராதீர்கள்',
  ])('guards stale approval · %s', async (text) => {
    const c = driver()
    await c.send('tomorrow morning')
    const correction = await c.send(text)
    expect(c.writes).toHaveLength(0)
    expect(correction.state.proposal?.kind).not.toBe('reattempt')
    await c.send('yes')
    expect(c.writes.find((w) => w.kind === 'reattempt')).toBeUndefined()
  })
})

describe('customer control in all four languages', () => {
  it.each([
    ['en', 'I need to pay online', 'yes', 'payment-mode'],
    ['hinglish', 'Cash nahi hai, payment link bhej dena', 'Haan theek hai', 'payment-mode'],
    ['hi', 'क्या आप पेमेंट लिंक भेज सकते हैं?', 'जी हाँ', 'payment-mode'],
    ['ta', 'ஆன்லைனில் பணம் செலுத்த விரும்புகிறேன்', 'ஆம் சரி', 'payment-mode'],
    ['en', 'Please send it back to the shop', 'yes', 'rto'],
    ['hinglish', 'Mujhe nahi chahiye, wapas karo', 'haan', 'rto'],
    ['hi', 'पार्सल नहीं चाहिए वापस भेजो', 'हाँ', 'rto'],
    ['ta', 'பார்சல் வேண்டாம், திருப்பி அனுப்பவும்', 'ஆம்', 'rto'],
  ] as const)(
    'changes the goal independently of the reason · %s %s',
    async (l, text, yes, kind) => {
      const c = driver('ADDRESS_ISSUE', l)
      const d = await c.send(text)
      expect(d.state.lang).toBe(l)
      expect(c.state.proposal?.kind).toBe(kind)
      expect(c.writes).toHaveLength(0)
      await c.send(yes)
      expect(c.writes.map((w) => w.kind)).toEqual([kind])
      expect(c.phase).toBe('resolved')
    },
  )
  it.each([
    'I did not refuse this order, I want it tomorrow evening',
    "don't cancel it, bring it tomorrow evening",
    'नहीं, वापस मत भेजो, कल शाम भेज देना',
    'இதை ரத்து செய்யாதீர்கள், நாளை மாலை வாருங்கள்',
    'cancel nahi karna, kal shaam aa jana',
  ])('withdraws a return request · %s', async (text) => {
    const c = driver('CUSTOMER_REFUSED')
    await c.send('return to sender')
    await c.send(text)
    expect(c.state.proposal?.kind).toBe('reattempt')
  })
  it.each([
    "don't want to pay online, tomorrow morning please",
    "I don't want prepaid, I'll pay cash tomorrow morning",
    'online nahi karna, kal subah aana',
    'ऑनलाइन नहीं, कल सुबह नकद दूँगा',
    'ஆன்லைன் வேண்டாம், நாளை காலை வாருங்கள்',
  ])('rejecting online payment does not return the parcel · %s', async (text) => {
    const c = driver('COD_NOT_READY')
    const d = await c.send(text)
    expect(d.state.proposal?.kind).toBe('reattempt')
  })
  it.each([
    'I never ordered anything from this seller',
    'maine order nahi kiya',
    'मैंने ऑर्डर नहीं किया',
    'நான் ஆர்டர் செய்யவில்லை',
  ])('makes a disputed order explicit and offers a return once · %s', async (text) => {
    const c = driver('CUSTOMER_REFUSED')
    const d = await c.send(text)
    expect(d.event).toBe('Order disputed')
    expect(c.writes).toHaveLength(0)
    expect(d.state.proposal?.kind).toBe('rto')
    await c.send('Yes')
    expect(c.writes.map((w) => w.kind)).toEqual(['rto'])
  })
  it.each([
    'Stop all messages please',
    'please stop contacting me',
    'Do not send me any more messages',
    'ab mujhe message mat karna',
    'मुझे और मैसेज नहीं चाहिए',
    'தயவு செய்து செய்திகளை அனுப்ப வேண்டாம்',
    'இனி மெசேஜ் அனுப்பாதீங்க',
    'stop.',
  ])('understands opt-out · %s', (t) => expect(isOptOut(t)).toBe(true))
  it.each([
    'bus stop ke samne',
    'I did not tell you to stop messaging me',
    'do not stop the delivery',
    'Where is my nearest bus stop?',
    'stop the parcel, not my messages',
    'mobile band tha',
  ])('avoids incidental opt-out · %s', (t) => expect(isOptOut(t)).toBe(false))
  it.each([
    'yes, but only if there is a discount',
    'no please',
    'okay, let me check',
    'maybe',
    'please do not',
    'yes change to Thursday',
    'हाँ लेकिन बुधवार',
    'இல்லை',
    'yes yes no',
    'not correct',
  ])('rejects conditional consent · %s', (t) => expect(command(normalize(t)).yes).toBe(false))
})
describe('separate delivery and payment goals', () => {
  it.each([
    ['hi', 'ऑनलाइन भुगतान चाहिए', 'हाँ, सही है'],
    ['hi', 'लिंक भेज दो', 'हाँ'],
    ['hinglish', 'Payment link bhej do', 'haan theek hai'],
    ['hinglish', 'UPI link chahiye', 'haan'],
    ['en', 'Yes I want to pay online', 'yes'],
    ['en', 'Please send me a payment link', 'yes'],
    ['ta', 'ஆன்லைனில் செலுத்த வேண்டும்', 'ஆம்'],
    ['ta', 'யுபிஐ லிங்க் அனுப்புங்கள்', 'சரி'],
  ] as const)('closes a single request in %s · %s', async (l, text, yes) => {
    const c = driver('COD_NOT_READY', l)
    await c.send(text)
    expect(c.state.proposal?.kind).toBe('payment-mode')
    expect(c.state.queue).toEqual([])
    await c.send(yes)
    expect(c.phase).toBe('resolved')
    expect(c.writes.map((w) => w.kind)).toEqual(['payment-mode'])
  })
  it.each([
    'Switch to prepaid and reschedule',
    'I need a payment link and another delivery attempt',
    'ऑनलाइन भुगतान और दोबारा डिलीवरी चाहिए',
    'UPI aur dobara aana',
  ])('preserves an independent redelivery request · %s', async (text) => {
    const c = driver('COD_NOT_READY')
    await c.send(text)
    expect(c.state.queue).toEqual(['delivery'])
    await c.send('yes')
    expect(c.phase).toBe('active')
    expect(c.writes.map((w) => w.kind)).toEqual(['payment-mode'])
    await c.send('tomorrow morning')
    await c.send('yes')
    expect(c.writes.map((w) => w.kind)).toEqual(['payment-mode', 'reattempt'])
    expect(c.phase).toBe('resolved')
  })
})
describe('address corrections across turns', () => {
  it('uses locally captured fields, blocks an invalid PIN and accepts just the replacement', async () => {
    const c = driver('ADDRESS_ISSUE')
    await c.send('Flat 5A, Lake Road, near City Library, Bengaluru 999999')
    expect(c.state.field).toBe('pincode')
    await c.send('sorry, the pin is 560001')
    expect(c.state.proposal).toMatchObject({
      kind: 'address',
      payload: {
        line1: 'Flat 5A, Lake Road',
        landmark: 'City Library',
        city: 'Bengaluru',
        pincode: '560001',
      },
    })
  })
  it('accepts an edited structured form and keeps the selected conversation language', async () => {
    const c = driver('ADDRESS_ISSUE', 'ta')
    await c.send(
      'Address: Flat 8B, Garden Street\nLandmark: City Hospital\nCity: Chennai\nPincode: 600020',
    )
    expect(c.state.lang).toBe('ta')
    expect(c.state.proposal).toMatchObject({
      kind: 'address',
      payload: {
        line1: 'Flat 8B, Garden Street',
        landmark: 'City Hospital',
        city: 'Chennai',
        pincode: '600020',
      },
    })
  })
  it('does not treat a numbered street as a house', async () => {
    const c = driver('ADDRESS_ISSUE')
    await c.send('Sector 12, Rose Road, near school, Mumbai 400021')
    expect(c.state.field).toBe('house')
    await c.send('House 7B')
    expect(c.state.proposal).toMatchObject({
      kind: 'address',
      payload: { line1: 'House 7B, Sector 12, Rose Road' },
    })
  })
  it('clarifies a PIN when two distinct six digit numbers are present', async () => {
    const c = driver('ADDRESS_ISSUE')
    const d = await c.send('House 21, Example Lane, near Library, 400001 or 400021')
    expect(d.state.field).toBe('pincode')
    expect(d.state.proposal).toBeUndefined()
  })
  it('does not solicit a disabled automatic address action in the opening', () => {
    const c = driver('ADDRESS_ISSUE')
    expect(
      opening({ ...c.info, policy: { ...defaultPolicy, allowed: ['reattempt'] } }, 'en'),
    ).not.toMatch(/house|landmark|address details/i)
  })
})
