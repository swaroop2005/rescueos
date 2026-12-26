import type { Lang } from '../shared/interpret'
import type { Reason } from '../shared/domain'
import { availableDates, displayDate } from '../server/agent/time'
import { slotName } from '../server/agent/copy'

// Written for a separate conversation rehearsal. These are fictional customer
// turns. The app has no dependency on this module or on expected outcomes.
interface Lines {
  hello: string
  identify: string
  afterLunch: string
  second: string
  evening: string
  wait: string
  day: (n: string) => string
  morning: string
  landmarkQuestion: string
  payQuestion: string
  link: string
  returnQuestion: string
  returnParcel: string
  yes: string
}
const lines: Record<Lang, Lines> = {
  en: {
    hello: 'hey 👋',
    identify: 'Sorry, which order is this?',
    afterLunch: 'Afternoon would work for me',
    second: 'the second one please',
    evening: 'actually can you make it evening instead?',
    wait: 'lemme check with my sister',
    day: (n) => `${n} please`,
    morning: 'mrng pls',
    landmarkQuestion: 'What counts as a landmark?',
    payQuestion: 'Is that payment link safe?',
    link: 'ok, send me a UPI link please',
    returnQuestion: 'What happens if I return it?',
    returnParcel: 'I don’t need it anymore, send it back please',
    yes: 'yes, go ahead',
  },
  hinglish: {
    hello: 'namaste',
    identify: 'kis order ki baat kar rahe ho?',
    afterLunch: 'dopahar chalega',
    second: 'doosra wala',
    evening: 'nahi bhai, shaam ko',
    wait: 'ek minute',
    day: (n) => `${n} ko`,
    morning: 'subah aana pls',
    landmarkQuestion: 'landmark ka matlab kya hai?',
    payQuestion: 'UPI kaise hoga?',
    link: 'haan UPI link bhej do',
    returnQuestion: 'return ka matlab kya hai?',
    returnParcel: 'nahi chahiye bhai, wapas bhej do',
    yes: 'haan ji kar do',
  },
  hi: {
    hello: 'नमस्ते',
    identify: 'कौन सा ऑर्डर है?',
    afterLunch: 'दोपहर ठीक है',
    second: 'दूसरा वाला',
    evening: 'नहीं, शाम को भेजिए',
    wait: 'थोड़ा रुकिए',
    day: (n) => `${n} को`,
    morning: 'सुबह आ जाइए',
    landmarkQuestion: 'लैंडमार्क का मतलब क्या है?',
    payQuestion: 'ऑनलाइन भुगतान कैसे होगा?',
    link: 'मुझे पेमेंट लिंक भेज दीजिए',
    returnQuestion: 'वापस भेजने पर क्या होगा?',
    returnParcel: 'पार्सल नहीं चाहिए, वापस भेज दीजिए',
    yes: 'जी हाँ, कर दीजिए',
  },
  ta: {
    hello: 'வணக்கம்',
    identify: 'எந்த ஆர்டர் இது?',
    afterLunch: 'மதியம் வர முடியுமா?',
    second: 'இரண்டாவது',
    evening: 'மாலை வர முடியுமா?',
    wait: 'கொஞ்சம் இருங்க',
    day: (n) => `${n} அன்று`,
    morning: 'காலை வாருங்கள்',
    landmarkQuestion: 'அடையாளம் என்றால் என்ன?',
    payQuestion: 'ஆன்லைனில் பணம் எப்படி செலுத்துவது?',
    link: 'பணம் செலுத்த லிங்க் அனுப்புங்கள்',
    returnQuestion: 'திருப்பி அனுப்பினால் என்ன ஆகும்?',
    returnParcel: 'பார்சல் வேண்டாம், திருப்பி அனுப்பவும்',
    yes: 'ஆம் சரி',
  },
}
const nativeDay = (date: string, lang: Lang) =>
  String(Number(date.slice(-2))).replace(/\d/g, (x) =>
    lang === 'ta'
      ? String.fromCharCode(0xbe6 + Number(x))
      : lang === 'hi'
        ? String.fromCharCode(0x966 + Number(x))
        : x,
  )
type Prompt = [message: string, includes?: string, review?: boolean]
export interface Scenario {
  lang: Lang
  reason: Reason
  turns: Prompt[]
  approve: string
  expected: 'address' | 'payment-mode' | 'rto' | 'reattempt'
  date?: string
  slot?: 'morning' | 'evening'
}
export function scenarios(now: number): Scenario[] {
  const days = availableDates(now)
  const secondDay = days[1]!
  const lastDay = days.at(-1)!
  const cases: Scenario[] = []
  for (const lang of Object.keys(lines) as Lang[]) {
    const line = lines[lang]
    const common = { lang, approve: line.yes }
    cases.push(
      {
        ...common,
        reason: 'CUSTOMER_NOT_REACHABLE',
        expected: 'reattempt',
        date: secondDay,
        slot: 'evening',
        turns: [
          [line.hello],
          [line.identify, '••••'],
          [line.afterLunch, displayDate(secondDay, lang)],
          [line.second, slotName(lang, 'afternoon'), true],
          [line.evening, slotName(lang, 'evening'), true],
        ],
      },
      {
        ...common,
        reason: 'FUTURE_DELIVERY_REQUESTED',
        expected: 'reattempt',
        date: lastDay,
        slot: 'morning',
        turns: [
          [line.day(nativeDay(lastDay, lang)), slotName(lang, 'evening')],
          [line.wait],
          [line.morning, displayDate(lastDay, lang), true],
        ],
      },
      {
        ...common,
        reason: 'ADDRESS_ISSUE',
        expected: 'address',
        turns: [
          ['Flat 9, Garden Street, Chennai 999999'],
          ['600020'],
          [line.landmarkQuestion],
          ['Near Demo Library', '600020', true],
        ],
      },
      {
        ...common,
        reason: 'COD_NOT_READY',
        expected: 'payment-mode',
        turns: [
          [line.payQuestion, 'OTP'],
          [line.link, 'OTP', true],
        ],
      },
      {
        ...common,
        reason: 'CUSTOMER_REFUSED',
        expected: 'rto',
        turns: [[line.returnQuestion], [line.returnParcel, undefined, true]],
      },
    )
  }
  return cases
}
