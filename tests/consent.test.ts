import { describe, expect, it, vi } from 'vitest'
import type { Action } from '../shared/domain'
import { decide, initial } from '../server/agent/engine'
import { defaultPolicy } from '../server/agent/policy'

const info = {
  reason: 'CUSTOMER_NOT_REACHABLE',
  city: 'Chennai',
  brand: 'Test',
  awb: 'EXAMPLE',
  remark: '',
  policy: defaultPolicy,
} as const
const delivery = {
  kind: 'reattempt',
  payload: { date: '2026-12-22', slot: 'evening', note: 'Confirmed in chat' },
} as const
const payment = { kind: 'payment-mode', payload: { mode: 'prepaid' } } as const
const address = {
  kind: 'address',
  payload: {
    line1: 'Unit 4, Fiction Road',
    city: 'Chennai',
    pincode: '600020',
    landmark: 'Demo Library',
  },
} as const
const back = { kind: 'rto', payload: { reason: 'Customer declined' } } as const
const now = Date.parse('2026-12-21T10:00:00+05:30')
const confirm = (proposal: Action, text: string, at = now) => {
  const analyze = vi.fn(async () => {
    throw new Error('Model offline')
  })
  const state = {
    ...initial(info),
    proposal,
    verifiedPin: address.payload.pincode,
    ...(proposal.kind === 'reattempt'
      ? { date: proposal.payload.date, slot: proposal.payload.slot }
      : {}),
    turns: 1,
  }
  return decide(info, state, text, { now: at, serviceable: async () => true, analyze }).then(
    (d) => ({ d, analyze }),
  )
}

describe('confirmation using a restatement of the current proposal', () => {
  it.each([
    [delivery, 'Yes tomorrow evening'],
    [delivery, 'Okay, book it for tomorrow evening.'],
    [delivery, 'Confirm 22 December evening'],
    [delivery, 'Haan, kal shaam ko'],
    [delivery, 'हाँ कल शाम को'],
    [delivery, 'சரி நாளை மாலை'],
    [payment, 'Yes, send the payment link'],
    [payment, 'yes switch me to prepaid please'],
    [payment, 'Haan link bhej do'],
    [payment, 'हाँ लिंक भेज दें'],
    [payment, 'ஆம் லிங்க் அனுப்புங்கள்'],
    [address, 'I confirm the new address'],
    [address, 'Yes, the address is correct'],
    [address, 'हाँ, पता सही है'],
    [address, 'ஆம் முகவரி சரி'],
    [back, 'Yes, please return the parcel'],
    [back, 'yes cancel it'],
    [back, 'yes cancel'],
    [back, 'haan cancel kar do'],
    [back, 'हाँ, रद्द कर दें'],
    [back, 'ஆம், ரத்து செய்யுங்கள்'],
    [back, 'haan, wapas bhej do'],
    [back, 'हाँ, वापस भेज दो'],
    [back, 'ஆம், திருப்பி அனுப்புங்கள்'],
  ] as const)('confirms only a matching %o with %s', async (action, text) => {
    const { d, analyze } = await confirm(action, text)
    expect(d.execute).toEqual(action)
    expect(analyze).not.toHaveBeenCalled()
  })

  it.each([
    [delivery, 'Yes, tomorrow morning'],
    [delivery, 'Yes, today evening'],
    [delivery, 'Yes, evening, but only if you call first'],
    [delivery, 'yes tomorrow evening?'],
    [delivery, 'yes, I am not available tomorrow evening'],
    [delivery, 'Yes, not tomorrow evening'],
    [delivery, 'Yes tomorrow or day after in the evening'],
    [delivery, 'Yes, tonight at 8pm'],
    [delivery, 'Tomorrow evening'],
    [delivery, 'हाँ कल सुबह'],
    [delivery, 'சரி நாளை காலை'],
    [delivery, 'Yes cancel it'],
    [delivery, 'Yes send the payment link'],
    [payment, 'Yes tomorrow evening'],
    [payment, 'Yes do not send the payment link'],
    [payment, 'Haan link mat bhejo'],
    [address, 'Yes the address is incorrect'],
    [address, 'Confirm the address, except the PIN'],
    [address, 'हाँ, पता सही नहीं है'],
    [back, 'Yes, please do not return the parcel'],
    [back, 'Yes, cancel the return'],
    [back, 'Yes, return it if you cannot deliver on time'],
    [back, 'हाँ वापस मत भेजो'],
    [back, 'ஆம், திருப்பி அனுப்பாதீர்கள்'],
  ] as const)('does not act on an altered or qualified %o with %s', async (action, text) => {
    expect((await confirm(action, text)).d.execute).toBeUndefined()
  })
  it('resolves relative words again on the day of assent', async () => {
    const { d } = await confirm(delivery, 'yes tomorrow evening', now + 86400000)
    expect(d.execute).toBeUndefined()
    expect(d.state.proposal).toMatchObject({
      kind: 'reattempt',
      payload: { date: '2026-12-23', slot: 'evening' },
    })
  })
})
