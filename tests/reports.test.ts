import { describe, it, expect } from 'vitest'
import { disputesReport } from '../server/agent/report'
import { askHuman, financial } from '../server/agent/understand'
import { normalize } from '../server/agent/time'
import { initial, decide } from '../server/agent/engine'
import { defaultPolicy } from '../server/agent/policy'

describe('courier reports and requests for a person', () => {
  it.each([
    'Your delivery agent never called. Please try tomorrow morning.',
    'Nobody visited today.',
    "The courier didn't even come.",
    'The delivery agent did not contact me',
    'I never refused this order',
    'Kisi ne call nahi kiya',
    'Maine mana nahi kiya',
    'एजेंट ने कॉल नहीं किया',
    'कोई नहीं आया',
    'நான் மறுக்கவில்லை',
    'யாரும் அழைக்கவில்லை',
  ])('recognises a disputed report without treating it as a takeover · %s', (t) => {
    expect(disputesReport(t)).toBe(true)
    expect(askHuman(normalize(t))).toBe(false)
  })
  it.each([
    'Can I speak to an agent?',
    'The driver never came, please connect me to a human.',
    'Agent ne call nahi kiya, agent se baat karao',
    'किसी ने फोन नहीं किया, एजेंट से बात करनी है',
    'மனிதர் உதவி வேண்டும்',
  ])('respects a separate handoff request · %s', (t) => expect(askHuman(normalize(t))).toBe(true))
  it.each([
    'I did not order this',
    'Please deliver to us tomorrow',
    'Nobody was home when he called',
    'It was my error, I missed the call',
    'Wrong address',
    'I missed the courier',
  ])('does not infer a contested visit from · %s', (t) => expect(disputesReport(t)).toBe(false))
  it.each(['Can you offer me a new delivery slot?', 'Can you offer an earlier time?'])(
    'permits a request for a delivery slot · %s',
    (t) => expect(financial(normalize(t))).toBe(false),
  )
  it.each([
    'Can you offer me a new delivery slot for free delivery?',
    'Can you offer a refund?',
    'Any offer available?',
    'Offer a different time and a discount',
  ])('still guards against an offer · %s', (t) => expect(financial(normalize(t))).toBe(true))
  it.each([
    'I never refused the delivery. Please try tomorrow evening',
    'The delivery agent never called. Come tomorrow evening.',
    'एजेंट ने कॉल नहीं किया। कल शाम को आइए।',
    'நான் மறுக்கவில்லை. நாளை மாலை வாருங்கள்.',
  ])('accepts a new request on its merits · %s', async (text) => {
    const info = {
      reason: 'CUSTOMER_REFUSED',
      brand: 'Pilot',
      awb: 'TEST',
      city: 'Chennai',
      remark: 'Refused at door',
      policy: defaultPolicy,
    } as const
    const d = await decide(info, initial(info), text, {
      now: Date.parse('2026-12-21T11:00:00+05:30'),
      serviceable: async () => false,
    })
    expect(d.state.proposal).toMatchObject({
      kind: 'reattempt',
      payload: { date: '2026-12-22', slot: 'evening' },
    })
    expect(d.execute).toBeUndefined()
  })
})
