import { formatAddressForm } from '../shared/address-form'
import { langs } from '../shared/language'
import { describe, it, expect } from 'vitest'
import { initial, decide, type State } from '../server/agent/engine'
import { defaultPolicy } from '../server/agent/policy'
import { isOptOut, command, modelInput } from '../server/agent/understand'
import { normalize } from '../server/agent/time'
import { safeOperatorText } from '../server/db/ops'
import type { Reason } from '../shared/domain'

function chat(reason: Reason = 'CUSTOMER_NOT_REACHABLE') {
  const info = {
    reason,
    city: 'Chennai',
    brand: 'Pilot',
    awb: 'TRIAL-1',
    remark: '',
    policy: defaultPolicy,
  }
  let s: State = initial(info)
  const send = async (text: string) => {
    const d = await decide(info, s, text, {
      now: Date.parse('2026-12-21T10:00:00+05:30'),
      serviceable: async (pin) => pin !== '999999',
    })
    s = d.state
    return d
  }
  return { send }
}
describe('changes and negation', () => {
  it.each([
    'I will not be home tomorrow morning',
    'I am away tomorrow morning',
    "tomorrow morning won't work for me",
    "can't do tomorrow morning",
    'I am not free tomorrow morning',
    'kal subah ghar pe nahi hu',
    'kal shaam ko mat aana',
    'कल सुबह घर पर नहीं हूँ',
    'நாளை காலை வீட்டில் இருக்க மாட்டேன்',
    'நாளை காலை வர வேண்டாம்',
    'Maybe tomorrow morning, let me check',
    'I could do tomorrow morning if the price changes',
    'what happens if I am out tomorrow morning?',
  ])('never asks for confirmation of unavailable or conditional time · %s', async (text) => {
    const c = chat()
    const d = await c.send(text)
    expect(d.state.proposal).toBeUndefined()
    expect((await c.send('yes')).execute).toBeUndefined()
  })
  it.each([
    'I will be away tomorrow morning, try Wednesday evening instead',
    'Not tomorrow, please come Wednesday evening',
    'कल नहीं, परसों शाम को आना',
    'kal nahi parso shaam ko aa jao',
    'நாளை வேண்டாம், மறுநாள் மாலை வாருங்கள்',
    'I was away yesterday. The day after tomorrow evening works for me.',
    'Tomorrow morning would be hard. Can you make it Wednesday evening?',
  ])('preserves a clearly corrected window · %s', async (text) => {
    const d = await chat().send(text)
    expect(d.state.proposal).toMatchObject({
      kind: 'reattempt',
      payload: { date: '2026-12-23', slot: 'evening' },
    })
  })
  it.each([
    'I did not place it, but my brother ordered it. Bring it tomorrow morning.',
    'I did not order this but my sister did. Tomorrow morning please.',
    'maine order nahi kiya, bhai ne kiya hai. kal subah bhej do',
    'मैंने ऑर्डर नहीं किया, भाई ने किया था। कल सुबह भेज दो',
    'நான் ஆர்டர் செய்யவில்லை, என் சகோதரர் செய்தார். நாளை காலை வாருங்கள்',
  ])('respects a family order and a later positive request · %s', async (text) => {
    const d = await chat('CUSTOMER_REFUSED').send(text)
    expect(d.state.proposal).toMatchObject({
      kind: 'reattempt',
      payload: { date: '2026-12-22', slot: 'morning' },
    })
  })
  it.each([
    'My address is correct, try tomorrow evening',
    'Same address please, tomorrow evening',
    'Address change nahi karna, kal shaam aana',
    'पता सही है, कल शाम को आना',
    'முகவரி சரி, நாளை மாலை வாருங்கள்',
  ])('does not ask for a correction to an affirmed address · %s', async (text) => {
    const d = await chat('ADDRESS_ISSUE').send(text)
    expect(d.state.proposal?.kind).toBe('reattempt')
    expect(d.state.queue).toEqual([])
  })
  it.each(['Actually I want to pay cash', 'I will keep COD', 'Use cash instead'])(
    'withdraws a prepaid proposal · %s',
    async (text) => {
      const c = chat('COD_NOT_READY')
      await c.send('send me a payment link')
      const d = await c.send(text)
      expect(d.state.proposal).toBeUndefined()
      const after = await c.send('Yes')
      expect(after.execute).toBeUndefined()
      expect(after.state.proposal?.kind).not.toBe('payment-mode')
    },
  )
})
describe('no contact and no promises', () => {
  it.each([
    'STOP!!',
    'stop ✋',
    'STOP, no more',
    'STOP. I do not want anything',
    'Stop all WhatsApp messages',
    'UNSUBSCRIBE NOW',
    'msg mat bhejna please',
    'मुझे मैसेज मत भेजिए',
    'எனக்கு செய்தி அனுப்ப வேண்டாம்',
  ])('clear withdrawal · %s', (text) => expect(isOptOut(text)).toBe(true))
  it.each([
    'Stop by tomorrow',
    'Stop the return please',
    'please stop the driver',
    'I don’t want to unsubscribe',
    'Will STOP cancel my shipment?',
    'Near Main Bus Stop, Chennai',
    'stop the parcel',
  ])('does not infer withdrawal · %s', (text) => expect(isOptOut(text)).toBe(false))
  it.each([
    'I will give you a 15% discount',
    'get 5 percent off',
    'pay me at wallet.example.invalid',
    'you get it for free',
    'Give me your OTP',
    'പണം refund',
    'फ्री डिलीवरी होगी',
    'ओटीपी बताएं',
    'உங்கள் OTP அனுப்புங்கள்',
  ])('also applies to human messages · %s', (text) => expect(safeOperatorText(text)).toBe(false))
  it.each([
    'if yes',
    'alright but hold on',
    'please wait',
    'yes only after 6 pm',
    'OK?',
    'yes, no',
    'yes 😕',
    'not sure',
    'ok if you can',
    'कृपया',
    'thanks',
    'கரெக்டா?',
  ])('no action on questionable assent · %s', (text) =>
    expect(command(normalize(text)).yes).toBe(false),
  )
})
describe('address editing and data boundaries', () => {
  it.each(langs)('round-trips place names as data in %s', async (lang) => {
    const c = chat('ADDRESS_ISSUE')
    const fields = {
      line1: '9, Evening Road',
      landmark: 'New City Library',
      city: 'Chennai',
      pincode: '600020',
    }
    const d = await c.send(formatAddressForm(fields, lang))
    expect(d.state.proposal).toEqual({ kind: 'address', payload: fields })
    expect(d.state.queue).toEqual([])
    expect(d.ai).toBeUndefined()
  })
  it.each([
    'OTP 123456',
    'My card is 0000 0000 0000 0000',
    'my UPI ID is me@bank',
    'this is my phone 0000000000',
    'पिन कोड ६०००२०',
    'name: invented',
  ])('blocks direct identifiers · %s', (text) =>
    expect(modelInput(text, 'en', 'delivery')).toBeNull(),
  )
  it.each(['My phone is 0000000000', '1234567890', 'OTP 123456', 'card: 0000 0000 0000 0000'])(
    'does not save credentials or phones as an address · %s',
    async (text) => {
      const c = chat('ADDRESS_ISSUE')
      const d = await c.send(text)
      expect(d.state.address?.line1).toBeUndefined()
      expect(d.state.address?.pincode).toBeUndefined()
      expect(d.state.proposal).toBeUndefined()
    },
  )
  it('preserves an English form verbatim without interpreting day or slot words inside place names', async () => {
    const d = await chat('ADDRESS_ISSUE').send(
      'Address: 4, Morning Lane\nLandmark: Sunday Square\nCity: Chennai\nPincode: 600020',
    )
    expect(d.state.proposal).toMatchObject({
      kind: 'address',
      payload: { line1: '4, Morning Lane', landmark: 'Sunday Square' },
    })
    expect(d.state.queue).toEqual([])
  })
})

describe('address text is separate from the requested delivery window', () => {
  it.each([
    'Flat 18, Sham Building, near State Bank, Mumbai 400001',
    'Door 4, Sunday Market Lane, near Evening School, Mumbai 400001',
    '12, Mon Street, Near Morning Cafe, Mumbai 400001',
    'Apartment 3, Sun Street, near Cash Point, Mumbai 400001',
    'Flat 42, Link Road, near UPI Centre, Mumbai 400001',
    '13/6, Garden Street, near Bus Stop, Chennai 600020',
  ])('never infers an extra action from %s', async (text) => {
    const d = await chat('ADDRESS_ISSUE').send(text)
    expect(d.state.proposal?.kind).toBe('address')
    expect(d.state.queue).toEqual([])
    expect(d.state.date).toBeUndefined()
    expect(d.state.slot).toBeUndefined()
    expect(d.ai).toBeUndefined()
    expect(d.state.lang).toBe('en')
  })
  it.each([
    'Tomorrow evening, my address is 22, Sun Street, near Morning Cafe, Mumbai 400001',
    'My address is 22, Sun Street, near Morning Cafe, Mumbai 400001. Please come tomorrow evening',
    'My address is 22, Sun Street, near Morning Cafe, Mumbai 400001 and deliver on Tuesday evening',
  ])('keeps the explicit request separate · %s', async (text) => {
    const d = await chat('ADDRESS_ISSUE').send(text)
    expect(d.state.proposal).toEqual({
      kind: 'address',
      payload: {
        line1: '22, Sun Street',
        landmark: 'Morning Cafe',
        city: 'Mumbai',
        pincode: '400001',
      },
    })
    expect(d.state.queue).toEqual(['delivery'])
    expect(d.state.date).toBe('2026-12-22')
    expect(d.state.slot).toBe('evening')
  })
  it('keeps context for a street named after a day', async () => {
    const c = chat('ADDRESS_ISSUE')
    await c.send('near Metro 400001')
    await c.send('House number 18')
    const d = await c.send('Sun Street')
    expect(d.state.proposal).toMatchObject({
      kind: 'address',
      payload: { line1: 'House number 18, Sun Street' },
    })
    expect(d.state.queue).toEqual([])
  })
})

describe('flag a mismatch before any payment or return', () => {
  it.each([
    'I have already paid online. Why do I need cash?',
    'Payment has already been taken from my account.',
    'Payment was deducted twice',
    'I paid by UPI, the money is debited.',
    'I’ve paid already, please deliver tomorrow',
    'Maine pehle hi online payment kar diya hai',
    'मैं पहले ही भुगतान कर चुका हूँ',
    'पैसे कट गए हैं',
    'நான் ஏற்கனவே பணம் செலுத்திவிட்டேன்',
    'I already got the parcel yesterday',
    'This order was already delivered',
    'It was delivered this morning',
    'Parcel mil gaya hai',
    'मुझे पार्सल मिल गया',
    'பார்சல் வந்துவிட்டது',
    'I got the wrong item, I need to return it',
    'I received a damaged parcel',
    'You have the wrong number',
    'यह गलत नंबर है',
    'தவறான எண்',
    'I cannot share my address in chat',
    'I am not comfortable sharing my address',
  ])('hands a customer claim to the desk · %s', async (text) => {
    const c = chat('COD_NOT_READY')
    await c.send('I want to switch to prepaid')
    const d = await c.send(text)
    expect(d.phase).toBe('human')
    expect(d.state.proposal).toBeUndefined()
    expect(d.execute).toBeUndefined()
    expect(d.ai).toBeUndefined()
  })
  it.each([
    'Can I pay by UPI?',
    'I have not paid yet, I want to pay online',
    'I can pay online, please share a link',
    'Send me a payment link',
    'I already got your message. Please send me the payment link',
    'Payment link mujhe nahi mila, please send a link',
    'ऑनलाइन भुगतान करना है',
    'நான் ஆன்லைனில் பணம் செலுத்த வேண்டும்',
  ])('continues a legitimate request · %s', async (text) => {
    const d = await chat('COD_NOT_READY').send(text)
    expect(d.state.proposal?.kind).toBe('payment-mode')
  })
  it.each([
    'I do not want a payment link, cash is ready. Tomorrow morning please',
    'No online payment, I will pay in cash. Tomorrow morning',
    'I will not be able to pay online. Come tomorrow morning',
    'I cannot do prepaid. Deliver tomorrow morning',
    'I do not want to switch to prepaid. Try tomorrow morning.',
    'link mat bhejo, kal subah aao',
    'No need to cancel it, please come back tomorrow morning',
    'Do not cancel the order. Come tomorrow morning',
    'I refused by mistake, I want delivery tomorrow morning',
    'Galti se refuse ho gaya. Kal subah aa jaana',
    'I never got my parcel. Please come tomorrow morning',
    "I haven't received the shipment. Try tomorrow morning",
  ])('changes the goal to delivery without queuing the rejected action · %s', async (text) => {
    const d = await chat('CUSTOMER_REFUSED').send(text)
    expect(d.state.proposal).toMatchObject({
      kind: 'reattempt',
      payload: { date: '2026-12-22', slot: 'morning' },
    })
    expect(d.state.queue).toEqual([])
  })
})
