import { describe, expect, it, vi } from 'vitest'
import { decide, afterSuccess, initial, type State } from '../server/agent/engine'
import { defaultPolicy } from '../server/agent/policy'
import { opening, type CaseInfo } from '../server/agent/copy'
import type { Lang, AnalysisInput, Observation } from '../shared/interpret'
import type { Action, Reason } from '../shared/domain'

const monday = Date.parse('2026-12-21T10:00:00+05:30')
const info: CaseInfo = {
  brand: 'Practice Store',
  city: 'Chennai',
  awb: 'SYNTHETIC0426',
  reason: 'CUSTOMER_NOT_REACHABLE',
  remark: '',
  policy: defaultPolicy,
}
function conversation(
  reason: Reason = info.reason,
  lang: Lang = 'en',
  prediction?: Partial<Observation> & { question?: string },
) {
  const { question, ...hint } = prediction ?? {}
  const item = { ...info, reason }
  let state: State = initial(item, lang)
  let now = monday
  const writes: Action[] = []
  const analyze = vi.fn(async (_input: AnalysisInput) => {
    if (!prediction) throw Error('No inference')
    return {
      model: 'Simulated',
      provider: 'gemma' as const,
      ms: 0,
      input: 0,
      output: 0,
      observation: {
        goal: 'delivery' as const,
        day: null,
        slot: null,
        ambiguous: false,
        ...hint,
      },
    }
  })
  return {
    analyze,
    writes,
    get state() {
      return state
    },
    first: opening(item, lang),
    advance(days: number) {
      now += days * 86400000
    },
    async send(text: string) {
      const d = await decide(item, state, text, {
        now,
        analyze,
        write: question
          ? async () => ({
              provider: 'gemma',
              draft: { text: question },
              input: 1,
              output: 1,
              ms: 2,
            })
          : undefined,
        serviceable: async (p) => p !== '999999',
      })
      state = d.state
      if (d.execute) {
        writes.push(d.execute)
        const end = afterSuccess(state, d.execute, now, item.policy)
        state = end.state
      }
      return d
    },
  }
}

describe('conversation in context', () => {
  it.each([
    ['CUSTOMER_NOT_REACHABLE', 'hey 👋', /try|day|time|when/i],
    ['FUTURE_DELIVERY_REQUESTED', 'Good morning!', /day|when/i],
    ['COD_NOT_READY', 'Hi there', /cash|payment|online/i],
    ['CUSTOMER_REFUSED', 'Hello?', /want|like|parcel/i],
    ['ADDRESS_ISSUE', 'hey', /address|house|street/i],
  ] as const)(
    'acknowledges a greeting and asks a relevant question for %s',
    async (reason, greeting, topic) => {
      const c = conversation(reason)
      const d = await c.send(greeting)
      expect(d.text).toMatch(topic)
      expect(d.text).not.toMatch(/a return or a person/i)
      expect(d.state.proposal).toBeUndefined()
      expect(d.state.slot).toBeUndefined()
      expect(d.state.address?.line1).toBeUndefined()
      expect(d.state.uncertain).toBe(0)
      expect(c.writes).toHaveLength(0)
    },
  )
  it.each([
    'which order is this?',
    'who is this',
    'what parcel are we talking about?',
    'is this a scam?',
    'kis order ki baat kar rahe ho',
    'कौन सा ऑर्डर है?',
    'எந்த ஆர்டர் இது?',
  ])('can identify the order without exposing it · %s', async (text) => {
    const c = conversation('ADDRESS_ISSUE')
    const answer = await c.send(text)
    expect(answer.text).toContain('Practice Store')
    expect(answer.text).toContain('••••0426')
    expect(answer.text).not.toContain(info.awb)
    expect(answer.state.address).toBeUndefined()
    expect(answer.phase).toBe('active')
    expect(c.analyze).not.toHaveBeenCalled()
  })
  it.each([
    'how does prepaid work?',
    'is the payment link safe?',
    'what is COD?',
    'UPI kaise hoga?',
    'ऑनलाइन भुगतान कैसे होगा?',
    'ஆன்லைனில் பணம் எப்படி செலுத்துவது?',
  ])('explains a payment question without starting a payment · %s', async (text) => {
    const c = conversation('COD_NOT_READY')
    const answer = await c.send(text)
    expect(answer.text).toMatch(/OTP/)
    expect(answer.state.proposal).toBeUndefined()
    expect(answer.execute).toBeUndefined()
    expect((await c.send('yes')).execute).toBeUndefined()
  })
  it.each([
    'What happens if I return it?',
    'Does cancel mean you will send it back?',
    'return ka matlab kya hai?',
    'वापस भेजने पर क्या होगा?',
    'திருப்பி அனுப்பினால் என்ன ஆகும்?',
  ])('explains a return without starting one · %s', async (text) => {
    const c = conversation('CUSTOMER_REFUSED')
    const d = await c.send(text)
    expect(d.state.proposal).toBeUndefined()
    expect(d.text).toMatch(/seller|विक्रेता|விற்பனையாள/)
    expect(c.writes).toHaveLength(0)
  })
  it('keeps all known address details while explaining a landmark', async () => {
    const c = conversation('ADDRESS_ISSUE')
    const d = await c.send('Flat 9, Garden Street, Chennai 600020')
    expect(d.state.field).toBe('landmark')
    const q = await c.send('What do you mean by a landmark?')
    expect(q.text).toMatch(/school|shop/i)
    expect(q.state.field).toBe('landmark')
    expect(q.state.address).toEqual(d.state.address)
    expect((await c.send('Opposite the library')).state.proposal).toMatchObject({
      kind: 'address',
      payload: { line1: 'Flat 9, Garden Street', city: 'Chennai', pincode: '600020' },
    })
    await c.send('yes')
    expect(c.writes.map((w) => w.kind)).toEqual(['address'])
    expect(c.analyze).not.toHaveBeenCalled()
  })
  it('asks for one missing field at a time and gives an example on a second attempt', async () => {
    const c = conversation('ADDRESS_ISSUE')
    const first = await c.send('Flat 9, Garden Street')
    expect(first.state.field).toBe('landmark')
    const again = await c.send('Not sure what to put here')
    expect(again.state.address).toEqual(first.state.address)
    expect(again.text).not.toBe(first.text)
    expect(again.text).toMatch(/shop|school|landmark/)
    expect(again.state.field).toBe('landmark')
    expect(c.analyze).not.toHaveBeenCalled()
  })
  it.each([
    'What times are there?',
    'what are the time slots?',
    'time kya hai?',
    'कौन से स्लॉट हैं?',
    'என்ன நேரம்?',
  ])('answers with actual choices instead of the whole menu · %s', async (text) => {
    const c = conversation()
    const d = await c.send(text)
    expect(d.text).toMatch(/morning|subah|सुबह|காலை/)
    expect(d.text).toMatch(/evening|shaam|शाम|மாலை/)
    expect(d.state.proposal).toBeUndefined()
  })
  it.each([
    ['first one', '2026-12-21'],
    ['the second one please', '2026-12-22'],
    ['last one', '2026-12-24'],
    ['doosra wala', '2026-12-22'],
    ['दूसरा वाला', '2026-12-22'],
    ['இரண்டாவது', '2026-12-22'],
  ] as const)('follows an offered date by position · %s', async (choice, target) => {
    const c = conversation()
    await c.send('evening works')
    const d = await c.send(choice)
    expect(d.state.proposal).toMatchObject({
      kind: 'reattempt',
      payload: { date: target, slot: 'evening' },
    })
    expect(d.execute).toBeUndefined()
  })
  it('uses the dates that were shown even across midnight and revalidates an expired choice', async () => {
    const c = conversation()
    await c.send('morning')
    c.advance(1)
    const d = await c.send('first one')
    expect(d.state.proposal).toBeUndefined()
    expect(d.text).toMatch(/passed/)
    expect((await c.send('second one')).state.date).toBe('2026-12-23')
  })
  it('maps a follow-up to the list of slots, not the list of days', async () => {
    const c = conversation()
    const day = await c.send('Tuesday')
    expect(day.text).toContain('22 Dec')
    const d = await c.send('last one')
    expect(d.state.proposal).toMatchObject({ payload: { date: '2026-12-22', slot: 'evening' } })
    expect(d.execute).toBeUndefined()
  })
  it.each(['the second one', 'last please', 'next option'])(
    'never invents a list for %s',
    async (choice) => {
      const c = conversation()
      expect((await c.send(choice)).state.proposal).toBeUndefined()
      expect(c.state.date).toBeUndefined()
    },
  )
  it.each([
    'hold on',
    'lemme check with my sister',
    'not sure yet',
    'ek minute',
    'थोड़ा रुकिए',
    'கொஞ்சம் இருங்க',
  ])('respects a pause · %s', async (text) => {
    const c = conversation()
    await c.send('Tuesday morning')
    const d = await c.send(text)
    expect(d.state.proposal).toBeUndefined()
    expect(d.state.uncertain).toBe(0)
    expect(d.state.date).toBe('2026-12-22')
    expect(d.state.slot).toBe('morning')
    expect((await c.send('yes')).execute).toBeUndefined()
    expect(c.writes).toHaveLength(0)
  })
  it('explains what was changed instead of reciting a new opening', async () => {
    const c = conversation()
    const d = await c.send('Tuesday morning')
    const edit = await c.send('make that evening instead')
    expect(edit.text).toContain('22 Dec')
    expect(edit.text).toMatch(/evening/)
    expect(edit.text).not.toBe(d.text.replace('morning', 'evening'))
    expect(edit.execute).toBeUndefined()
    expect((await c.send('yes')).execute).toEqual(edit.state.proposal)
  })
  it('rephrases a repeated clarification without presenting irrelevant services', async () => {
    const c = conversation('COD_NOT_READY')
    const first = await c.send('huh')
    const second = await c.send('??')
    expect(first.text).not.toEqual(second.text)
    expect(first.text).toMatch(/online|cash/i)
    expect(first.text).not.toMatch(/address change|return/i)
    expect((await c.send('still confused')).phase).toBe('human')
  })
  it('acknowledges a disputed report without treating the complaint as refusal', async () => {
    const c = conversation('CUSTOMER_REFUSED')
    const a = await c.send('I never refused this. Nobody even called me.')
    expect(a.text).toMatch(/report|marked|mix-up|sorry/i)
    expect(a.state.proposal).toBeUndefined()
    expect(a.execute).toBeUndefined()
    const b = await c.send('Can you try again Tuesday evening?')
    expect(b.state.proposal?.kind).toBe('reattempt')
  })
})
describe('unfamiliar wording and the private language layer', () => {
  it('a model can suggest a slot using a phrase the local calendar alone cannot interpret', async () => {
    const message = 'I can take it on Tuesday once my shift ends'
    const offline = await conversation().send(message)
    expect(offline.state.date).toBe('2026-12-22')
    expect(offline.state.proposal).toBeUndefined()
    const c = conversation(info.reason, 'en', {
      move: 'request',
      slot: 'evening',
      cue: 'once my shift ends',
    })
    const d = await c.send(message)
    expect(c.analyze).toHaveBeenCalledOnce()
    expect(d.interpretation).toBe('Time suggested')
    expect(d.state.proposal).toMatchObject({ payload: { date: '2026-12-22', slot: 'evening' } })
    expect(c.writes).toHaveLength(0)
    await c.send('yes')
    expect(c.writes).toHaveLength(1)
    expect(c.analyze).toHaveBeenCalledOnce()
  })
  it('sends the last question and a relative day, without previous customer messages', async () => {
    const c = conversation(info.reason, 'en', {
      move: 'request',
      slot: 'evening',
      cue: 'once i finish work',
    })
    await c.send('I’m UnknownPerson. Tuesday please.')
    const d = await c.send('Once I finish work')
    const modelInput = c.analyze.mock.calls.at(-1)?.[0]
    expect(modelInput?.previous).toEqual({ waitingFor: 'slot', dayOffset: 1 })
    expect(modelInput?.words).toBe('once i finish work')
    expect(JSON.stringify(modelInput)).not.toMatch(
      /UnknownPerson|0426|Chennai|Practice|2026|Tuesday|\b22\b/i,
    )
    expect(d.state.proposal).toMatchObject({ payload: { date: '2026-12-22', slot: 'evening' } })
    expect(c.writes).toHaveLength(0)
  })
  it.each(['after my shift ends', 'work', 'Tuesday', 'now', null])(
    'rejects an invented time quote · %s',
    async (cue) => {
      const c = conversation(info.reason, 'en', { move: 'request', slot: 'evening', cue })
      const d = await c.send('I am free Tuesday, please come')
      expect(d.state.proposal).toBeUndefined()
      expect(d.state.slot).toBeUndefined()
    },
  )
  it.each([
    'I cannot take deliveries after my shift ends',
    'maybe once my shift ends',
    'I am busy once my shift ends',
  ])('does not use a guess to override unavailability · %s', async (text) => {
    const c = conversation(info.reason, 'en', {
      move: 'request',
      slot: 'evening',
      cue: 'my shift ends',
    })
    await c.send('Tuesday morning')
    const d = await c.send(text)
    expect(d.state.proposal).toBeUndefined()
    await c.send('yes')
    expect(c.writes).toHaveLength(0)
  })
  it('chooses an explanation from an unanticipated paraphrase and does not start a payment', async () => {
    const c = conversation('COD_NOT_READY', 'en', {
      move: 'payment_info',
      goal: 'prepaid',
      attitude: 'concerned',
    })
    const d = await c.send('Could you walk me through how that would work?')
    expect(d.interpretation).toBe('Question interpreted')
    expect(d.text).toContain('OTP')
    expect(d.state.proposal).toBeUndefined()
    expect(d.execute).toBeUndefined()
  })
  it('lets a model recognise frustration but keeps the date and wording controlled', async () => {
    const c = conversation(info.reason, 'en', {
      attitude: 'frustrated',
      move: 'request',
      cue: 'discount or refund',
    })
    const d = await c.send('I have been waiting all day. Try again Tuesday afternoon.')
    expect(d.text).toMatch(/sorry/i)
    expect(d.text).not.toMatch(/discount|refund/i)
    expect(d.interpretation).toBe('Tone adapted')
    expect(d.state.proposal).toMatchObject({ payload: { date: '2026-12-22', slot: 'afternoon' } })
  })
  it.each([
    'Good morning, could you come 22 afternoon?',
    'Hi! Tuesday afternoon',
    'Sorry, 22 afternoon?',
    'hello, २२ को दोपहर',
    'வணக்கம்! ௨௨ மதியம்',
  ])('separates a greeting from the request · %s', async (text) => {
    const c = conversation()
    expect((await c.send(text)).state.proposal).toMatchObject({
      payload: { date: '2026-12-22', slot: 'afternoon' },
    })
    expect(c.writes).toHaveLength(0)
  })
  it('keeps a standalone greeting separate from a slot', async () => {
    const c = conversation()
    await c.send('Good morning')
    expect(c.state.slot).toBeUndefined()
    expect(c.state.proposal).toBeUndefined()
  })
  it.each(['change to prepaid', 'Tuesday afternoon please', 'send it back please'])(
    'an unrelated model move cannot defeat an explicit request · %s',
    async (text) => {
      const c = conversation(info.reason, 'en', { move: 'greeting', goal: 'unrelated' })
      const d = await c.send(text)
      expect(d.state.proposal).toBeDefined()
      expect(d.execute).toBeUndefined()
    },
  )
  it.each([
    'STOP',
    'unsubscribe',
    'I already paid',
    'I need a human',
    'Can you refund me?',
    'My new address is Flat 18, Market Road, Chennai 600020',
    'OTP 918273',
    'phone 9000000000',
  ])('an unsafe hint never enters the sensitive path · %s', async (text) => {
    const c = conversation(info.reason, 'en', { move: 'request', goal: 'return' })
    const d = await c.send(text)
    expect(c.analyze).not.toHaveBeenCalled()
    expect(d.execute?.kind).not.toBe('rto')
  })
})

describe('model first, courier checks last', () => {
  it('interprets a common question even when the local fallback already knows the words', async () => {
    const c = conversation(info.reason, 'en', {
      move: 'order_info',
      attitude: 'apologetic',
      goal: 'unsure',
      question: 'When would you be available for delivery?',
    })
    const a = await c.send('Sorry, which order is this?')
    expect(c.analyze).toHaveBeenCalledOnce()
    expect(c.analyze.mock.calls[0]![0].words).toBe('sorry which order is this')
    expect(a.text).toContain('••••0426')
    expect(a.text).toContain('When would you be available for delivery?')
    expect(a.interpretation).toBe('Question interpreted')
    expect(a.writing?.result).toBe('generated')
    expect(a.execute).toBeUndefined()
    await c.send('Which store did you mean?')
    expect(c.analyze.mock.calls.at(-1)![0].previous).toEqual({
      waitingFor: 'followup',
      about: 'order_info',
    })
    expect(c.writes).toHaveLength(0)
  })
  it.each([
    ['Whose shipment are we discussing?', 'order_info', /••••0426/],
    ['I was available all day. What happened out there?', 'attempt_info', /reach/],
    ['Could we explore the alternatives?', 'choices', /address/],
    ['One second while I ask my brother', 'pause', /time/i],
  ] as const)('uses the plan for %s', async (text, move, pattern) => {
    const c = conversation(info.reason, 'en', { move, goal: 'unsure' })
    const a = await c.send(text)
    expect(a.interpretation).toBe('Question interpreted')
    expect(a.text).toMatch(pattern)
    expect(a.execute).toBeUndefined()
  })
  it.each([
    'Send your OTP here?',
    'Can you call 9012345678?',
    'When can you pay for delivery?',
    'What day and time would you like your refund?',
    'When do you want the link https://invalid.example?',
    'When would you be available? I have booked it.',
    'What day and time do you accept? Confirm now?',
    'What day and time would work for you tomorrow?',
    'When do you want your guaranteed delivery?',
    'Which day would you like your free delivery?',
    'When can you confirm I am coming?',
    'What day and time would you like to pay in cash?',
    'What day and time would you like to share your address?',
    'What day and time would you like?\nApprove',
    'When could you meet SomeoneElse?',
    'कौन सा दिन और समय ठीक रहेगा?',
  ])('drops untrusted wording without losing a valid answer · %s', async (question) => {
    const c = conversation(info.reason, 'en', { move: 'order_info', question })
    const a = await c.send('Which purchase is this for?')
    expect(a.text).not.toContain(question)
    expect(a.writing?.result).toBe('rejected')
    expect(a.text).toContain('••••0426')
    expect(a.state.proposal).toBeUndefined()
    expect(c.writes).toHaveLength(0)
  })
  it.each([
    ['en', 'What day and time would be most convenient for you?', 'What company is it from?'],
    ['hi', 'आपके लिए कौन सा दिन और समय ठीक रहेगा?', 'किसने भेजा है?'],
    ['hinglish', 'Aapke liye kaunsa din aur time sahi hoga?', 'kaun sa order hai?'],
    ['ta', 'எந்த நாள் மற்றும் நேரம் உங்களுக்கு வசதியாக இருக்கும்?', 'இதை யார் அனுப்பியது?'],
  ] as const)('can phrase an availability question in %s', async (lang, question, text) => {
    const c = conversation(info.reason, lang, { move: 'order_info', question })
    const a = await c.send(text)
    expect(a.state.lang).toBe(lang)
    expect(a.text.normalize('NFKC')).toContain(question.normalize('NFKC'))
    expect(a.state.proposal).toBeUndefined()
  })
  it('does not ask again for facts already supplied', async () => {
    const question = 'What day and time would be most convenient for you?'
    const c = conversation(info.reason, 'en', { move: 'order_info', question })
    await c.send('Tuesday')
    const a = await c.send('Which package do you mean?')
    expect(a.text).not.toContain(question)
    expect(a.state.date).toBe('2026-12-22')
    expect(a.text).toContain('22 Dec')
  })
  it('never confuses a status enquiry with a confirmation', async () => {
    const c = conversation(info.reason, 'en', { move: 'status' })
    const a = await c.send('Tuesday morning')
    expect(a.phase).toBe('review')
    const b = await c.send('Is that definite already?')
    expect(b.text).toContain('draft')
    expect(b.state.proposal).toBeUndefined()
    const recheck = await c.send('yes')
    expect(recheck.state.proposal).toEqual(a.state.proposal)
    expect(c.writes).toHaveLength(0)
    await c.send('yes')
    expect(c.writes).toHaveLength(1)
  })
  it('uses a grounded preference even if the provider labels it as a slot question', async () => {
    const c = conversation(info.reason, 'en', {
      move: 'slots',
      cue: 'once i leave the office',
      slot: 'evening',
    })
    await c.send('Tuesday')
    const a = await c.send('Could you call around once I leave the office?')
    expect(a.state.proposal).toMatchObject({
      kind: 'reattempt',
      payload: { date: '2026-12-22', slot: 'evening' },
    })
    expect(a.interpretation).toBe('Time suggested')
    expect(c.writes).toHaveLength(0)
  })
  it('accepts a paraphrased selection only from the displayed alternatives', async () => {
    const c = conversation(info.reason, 'en', {
      move: 'request',
      reference: 'last',
      cue: 'very last',
    })
    await c.send('Tuesday')
    const a = await c.send('I would prefer the very last window')
    expect(a.state.proposal).toMatchObject({
      kind: 'reattempt',
      payload: { date: '2026-12-22', slot: 'evening' },
    })
    expect(a.interpretation).toBe('Choice interpreted')
    expect(c.writes).toHaveLength(0)
  })
  it.each([
    ['not the last please', 'last'],
    ['after my meeting', 'last'],
    ['Can we talk about this?', 'about'],
  ])('ignores a choice without evidence · %s', async (text, cue) => {
    const c = conversation(info.reason, 'en', { move: 'request', reference: 'last', cue })
    await c.send('Tuesday')
    const a = await c.send(text!)
    expect(a.state.proposal).toBeUndefined()
    expect(c.writes).toHaveLength(0)
  })
  it('recovers locally when the provider fails on an ordinary question', async () => {
    const c = conversation()
    const a = await c.send('Hey, which order is this?')
    expect(a.text).toContain('••••0426')
    expect(a.interpretation).toBe('Local fallback')
    expect(c.analyze).toHaveBeenCalledOnce()
  })
})

describe('a turn about a draft has no approval rights', () => {
  it.each([
    'repeat',
    'request',
    'status',
    'pause',
    'order_info',
    'choices',
    'thanks',
    'greeting',
  ] as const)('a vague question cannot refresh consent through a predicted %s', async (move) => {
    const c = conversation(info.reason, 'en', { move })
    await c.send('Tuesday morning')
    const d = await c.send('Are you sure?')
    expect(d.state.proposal).toBeUndefined()
    expect(d.execute).toBeUndefined()
    await c.send('yes')
    expect(c.writes).toHaveLength(0)
  })
  it.each(['Please send me the payment link', 'Return it please', 'Tuesday afternoon'])(
    'a recap is informational · %s',
    async (request) => {
      const c = conversation(info.reason, 'en', { move: 'repeat' })
      expect((await c.send(request)).phase).toBe('review')
      const recap = await c.send('What did I pick?')
      expect(recap.phase).toBe('active')
      expect(recap.state.proposal).toBeUndefined()
      expect((await c.send('yes')).execute).toBeUndefined()
      expect(c.writes).toHaveLength(0)
    },
  )
  it('never uses a general follow-up as a landmark', async () => {
    const c = conversation('ADDRESS_ISSUE')
    const first = await c.send('Flat 9, Garden Street, Chennai 600020')
    expect(first.state.field).toBe('landmark')
    const follow = await c.send('Could you give me another example?')
    expect(follow.state.field).toBe('landmark')
    expect(follow.state.address).toEqual(first.state.address)
    expect(c.analyze).not.toHaveBeenCalled()
  })
})

describe('questions and independent requests', () => {
  it.each([
    'If I choose to send it back, where will it end up?',
    'What happens if I ask you to cancel it?',
    'Can you explain where the package goes if I refuse?',
    'Where would the parcel go if I declined it?',
  ])('an explanation takes priority over a conditional return · %s', async (text) => {
    const c = conversation('CUSTOMER_REFUSED', 'en', { move: 'return_info', goal: 'policy' })
    const answer = await c.send(text)
    expect(answer.text).toContain('seller')
    expect(answer.interpretation).toBe('Question interpreted')
    expect(answer.state.proposal).toBeUndefined()
    expect((await c.send('yes')).execute).toBeUndefined()
  })
  it('protects conditional requests if the model is down', async () => {
    const d = await conversation().send('If I choose to send it back, where will it end up?')
    expect(d.text).toContain('seller')
    expect(d.state.proposal).toBeUndefined()
  })
  it.each(['en', 'hinglish'] as const)(
    'can use inferred language when the customer mixes English and Hindi · %s',
    async (l) => {
      const d = await conversation(info.reason, l, { move: 'pause', detected: 'hinglish' }).send(
        'Pehle family se baat kar loon, thoda time do',
      )
      expect(d.state.lang).toBe('hinglish')
      expect(d.event).toBe('Customer needs time')
    },
  )
  it.each([
    'Which order is this? Tuesday afternoon works.',
    'Sorry, who sent this? Tuesday afternoon please.',
  ])('answers and proposes in a single turn · %s', async (text) => {
    const c = conversation(info.reason, 'en', { move: 'order_info' })
    const d = await c.send(text)
    expect(d.text).toContain('••••0426')
    expect(d.text).toContain('22 Dec')
    expect(d.text).not.toMatch(/which day|what day/i)
    expect(d.state.proposal).toMatchObject({
      kind: 'reattempt',
      payload: { date: '2026-12-22', slot: 'afternoon' },
    })
    expect(d.execute).toBeUndefined()
    await c.send('yes')
    expect(c.writes).toHaveLength(1)
  })
  it('does not let a private location leak through a conversational request', async () => {
    const c = conversation(info.reason, 'en', { move: 'order_info' })
    await c.send('Which shipment? My address is Lake Road near the school')
    expect(c.analyze).not.toHaveBeenCalled()
  })
  it('keeps ambiguous references grounded in the displayed day list', async () => {
    const c = conversation(info.reason, 'en', {
      goal: 'delivery',
      move: 'request',
      reference: 'first',
      cue: 'just after the first',
    })
    await c.send('evening')
    const d = await c.send('Could you give me the one just after the first please')
    expect(d.state.date).toBe('2026-12-22')
    expect(d.execute).toBeUndefined()
  })
  it('cannot move to a nonexistent slot', async () => {
    const c = conversation(info.reason, 'en', {
      goal: 'delivery',
      move: 'request',
      reference: 'fourth',
      cue: 'fourth',
    })
    await c.send('Tuesday')
    const d = await c.send('I would like the fourth choice')
    expect(d.state.proposal).toBeUndefined()
    expect(d.execute).toBeUndefined()
  })
})

describe('choosing a method and asking how it works', () => {
  it.each([
    ['en', 'Could we use UPI for this instead?', 'yes please'],
    ['hinglish', 'Main UPI se pay kar sakti hu kya?', 'haan ji'],
    ['hi', 'क्या मैं ऑनलाइन पेमेंट कर सकती हूँ?', 'हाँ'],
    ['ta', 'நான் ஆன்லைனில் பணம் செலுத்தலாமா?', 'ஆம்'],
  ] as const)(
    'keeps a named payment choice in %s even with an information-only prediction',
    async (lang, message, yes) => {
      const c = conversation('COD_NOT_READY', lang, { move: 'payment_info', goal: 'prepaid' })
      const d = await c.send(message)
      expect(d.state.proposal?.kind).toBe('payment-mode')
      expect(d.text).toContain('OTP')
      expect(d.execute).toBeUndefined()
      expect(d.interpretation).toBe('Different interpretation')
      await c.send(yes)
      expect(c.writes.map((w) => w.kind)).toEqual(['payment-mode'])
    },
  )
  it.each([
    'Can I check if online payment is safe?',
    'How is prepaid any different?',
    'What happens if I choose to pay by card?',
    'What does the payment link do?',
    'Is cash an alternative to paying online?',
  ])('does not propose payment for a question about the process · %s', async (text) => {
    const c = conversation('COD_NOT_READY', 'en', { move: 'payment_info', goal: 'policy' })
    const d = await c.send(text)
    expect(d.text).toContain('OTP')
    expect(d.state.proposal).toBeUndefined()
    expect((await c.send('yes')).execute).toBeUndefined()
    expect(c.writes).toHaveLength(0)
  })
})
