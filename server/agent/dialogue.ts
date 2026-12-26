import type { AnalysisInput, Attitude, Lang, Move, Observation, Slot } from '../../shared/interpret'
import type { State } from './engine'
import type { ReplyTask } from '../../shared/reply'
import { availableDates, businessDate, dayMs } from './time'
import { askField, askSlot, say, slotName, type CaseInfo } from './copy'

// The previous question is enough to understand many follow-ups. Never send
// messages, address fields, the courier remark, contact or tracking reference.
export function previousQuestion(prior: State, now: number): AnalysisInput['previous'] {
  const waitingFor = prior.proposal
    ? 'review'
    : (prior.offered?.kind ??
      (prior.about ? 'followup' : prior.uncertain ? 'clarification' : undefined))
  if (!waitingFor || prior.focus === 'address' || prior.field) return
  const day =
    prior.date && availableDates(now).includes(prior.date)
      ? (Date.parse(prior.date) - Date.parse(businessDate(now))) / dayMs
      : undefined
  return {
    waitingFor,
    ...(prior.about ? { about: prior.about } : {}),
    ...(day === undefined ? {} : { dayOffset: day }),
    ...(prior.slot ? { slot: prior.slot } : {}),
  }
}

const trim = (text: string) => text.replace(/^[\s!?.,।]+|[\s,!?।.…👋🙏]+$/gu, '').trim()
// Strip a salutation only for understanding the request. Consent and opt-out
// still inspect the original message, with every qualifier and question intact.
export function requestText(text: string) {
  const intro =
    /^(?:hi+|hey+|hello+|good (?:morning|afternoon|evening)|apologies|sorry|my bad|excuse me|namaste|vanakkam|नमस्ते|माफ़ कीजिए|வணக்கம்|மன்னிக்கவும்)(?: there| ji| bhaiya)?[\s,!.?।👋🙏]+/u
  if (/^(?:hi+|hey+|hello+) (?:there|ji|bhaiya)$/u.test(trim(text))) return text
  let body = text
  for (let n = 0; n < 2; n++) body = body.replace(intro, '')
  return body || text
}
const positionWords = [
  /^(?:first|1st|pehla|pehli|पहला|पहली|முதல்|முதலாவது)$/u,
  /^(?:second|2nd|doosra|dusra|doosri|dusri|दूसरा|दूसरी|இரண்டாவது)$/u,
  /^(?:third|3rd|teesra|तीसरा|तीसरी|மூன்றாவது)$/u,
  /^(?:fourth|4th|chautha|चौथा|चौथी|நான்காவது)$/u,
  /^(?:last|final|aakhri|akhri|आखिरी|अंतिम|கடைசி)$/u,
]
// Resolve an ordinal against the choices actually shown. The normal date
// validator still runs, so yesterday's first option cannot move to today.
export function position(text: string, offered: State['offered']) {
  if (!offered) return
  const word = trim(text)
    .replace(
      /^(?:(?:the|please|i prefer|let's do|go with|pick|choose|option|i'll take|haan) )+/u,
      '',
    )
    .replace(
      /(?: (?:one|option|date|day|slot|please|pls|thanks|works|for me|wala|wali|वाला|वाली|தேதி|சரி))+$/u,
      '',
    )
  const index = positionWords.findIndex((rx) => rx.test(word))
  if (index < 0) return
  const at = index === positionWords.length - 1 ? -1 : index
  if (offered.kind === 'day') return { day: offered.days.at(at) }
  const slots: Slot[] = ['morning', 'afternoon', 'evening']
  return { slot: slots.at(at) }
}

// Recognise common non-transactional speech even without inference. The
// classifier below only routes questions. It cannot create an instruction.
export function fallbackMove(text: string, field?: State['field']): Move | undefined {
  const t = trim(text)
  if (
    /^(?:hi+|hey+|hello+|hiya|good (?:morning|afternoon|evening)|namaste|namaskar|vanakkam|नमस्ते|नमस्कार|வணக்கம்)(?: there| ji| bhai| bhaiya)?$/u.test(
      t,
    )
  )
    return 'greeting'
  if (
    /^(?:thank you|thanks|thx|ty|thank u|shukriya|धन्यवाद|शुक्रिया|நன்றி|nandri)(?: so much| a lot| ji| bhai)?$/u.test(
      t,
    )
  )
    return 'thanks'
  if (
    /^(?:wait|hold (?:on|up)|hang on|one (?:sec|moment|minute)|just a (?:sec|moment|minute)|not sure(?: yet)?|give me (?:a |one )?(?:minute|sec|moment)|ek min(?:ute)?|ruk(?:o|iye)|थोड़ा रुकिए|एक मिनट|கொஞ்சம் இருங்க|ஒரு நிமிடம்|konjam irunga)$|^(?:please )?(?:let me|lemme|i need to|i'll|i will) (?:check|ask|think|decide)\b[^,;.!?]*$/u.test(
      t,
    )
  )
    return 'pause'
  if (
    /^(?:who (?:is|are) (?:this|you)|is this (?:real|a scam|legit|genuine)|what(?:'s| is) this(?: about)?|(?:which|what|whose) (?:order|parcel|shipment|package)\b.*|kis (?:order|parcel)\b.*|kaunsa (?:order|parcel).*|कौन ?सा (?:ऑर्डर|पार्सल).*|किस (?:ऑर्डर|पार्सल).*|எந்த (?:ஆர்டர்|பார்சல்).*|யார் நீங்கள்)$/u.test(
      t,
    )
  )
    return 'order_info'
  if (
    /^(?:can you (?:repeat|say that again)|repeat|say that again|remind me|what did i (?:choose|pick|ask for)|what did we (?:choose|decide)|phir se batao|फिर से बताएं|மீண்டும் சொல்லுங்கள்)(?: please)?$/u.test(
      t,
    )
  )
    return 'repeat'
  if (
    /^(?:what (?:are )?(?:my |the )?(?:other )?options|what can (?:i|we) do|what else|what are the choices|kya options hai|क्या विकल्प हैं|என்ன வழிகள் உள்ளன)$/u.test(
      t,
    )
  )
    return 'choices'
  if (
    /^(?:what (?:days?|dates?)|which (?:dates?|days?)|when can you (?:come|deliver)|available dates|kab aa sakte|कौन (?:सी तारीख|से दिन)|எந்த (?:தேதி|நாள்))/u.test(
      t,
    ) &&
    !/\d/u.test(t)
  )
    return 'dates'
  if (
    /^(?:what (?:are |is |do you mean by )?(?:the |my )?(?:available )?(?:time|times|time slots?|slots?|time windows?)\b|which (?:slots?|times?)\b|time (?:kya|konsa)|kaun se slot|कौन से स्लॉट|कौन सा समय|क्या समय|என்ன நேரம்|எந்த நேரம்|enna neram)/u.test(
      t,
    ) &&
    !/\d/u.test(t)
  )
    return 'slots'
  const question =
    /\b(?:what|how|why|does|mean|means|safe|explain|kaise|matlab|kya hota|hoga)\b|क्या (?:हो|है)|कैसे|मतलब|क्यों|எப்படி|என்ன|எதற்கு|பாதுகாப்ப/u.test(
      t,
    )
  if (
    field &&
    /^(?:not sure what|what (?:should|do) i|i don't know|what goes here|samajh nahi|क्या लिख|என்ன எழுத)/u.test(
      t,
    )
  )
    return field === 'landmark' ? 'landmark_help' : 'address_help'
  if (!question || /[\d@/]/u.test(t)) return
  if (/\bland ?mark\b|पहचान|लैंडमार्क|அடையாள/u.test(t)) return 'landmark_help'
  if (
    /\b(?:address|pincode|pin code|street|address details|details do you need)\b|पिनकोड|முகவரி|அஞ்சல் குறியீடு/u.test(
      t,
    ) &&
    !/\b(?:deliver|schedule|book|send it|new address is)\b/u.test(t)
  )
    return 'address_help'
  if (
    /\b(?:cod|payment|prepaid|upi|paying|pay|cash|link)\b|ऑनलाइन|भुगतान|पेमेंट|பணம்|ஆன்லைன்|லிங்க்/u.test(
      t,
    ) &&
    !/\b(?:send|switch|deliver|want|change|request|now|instead|bhejo|bhej)\b|भेज|चाहिए|அனுப்ப|வேண்டும்/u.test(
      t,
    )
  )
    return 'payment_info'
  if (
    /\b(?:return|cancel|cancellation|rto|send it back)\b|वापस|रद्द|திருப்பி அனுப்ப|ரத்து/u.test(t) &&
    /^(?:what|how|does|why|explain|return ka|cancel ka)|क्या होगा|என்ன|எப்படி/u.test(t)
  )
    return 'return_info'
}

export function attitudeOf(text: string, hint?: Observation): Attitude {
  if (hint?.attitude && !hint.ambiguous && hint.attitude !== 'neutral') return hint.attitude
  if (/\b(?:sorry|apologies|my bad|maaf)\b|माफ़|माफ |மன்னிக்க/u.test(text)) return 'apologetic'
  if (
    /\b(?:frustrat\w*|annoy\w*|fed up|third time|again and again|baar baar)\b|बार बार|மறுபடியும் மறுபடியும்/u.test(
      text,
    )
  )
    return 'frustrated'
  return 'neutral'
}

// A flexible time phrase needs evidence in the allowed words. An arbitrary
// provider-generated phrase, a day alone or a negation is insufficient.
const timeEvidence =
  /\b(?:early|earliest|latest|late|soonest|shift|office|work|class(?:es)?|school|college|sunrise|sunset|dawn|tea|teatime|lunch(?:time|break)?|breakfast|dinner|gym|dark|kaam|duty|chhutti|chai|mudinju)\b|काम|ड्यूटी|चाय|लंच|स्कूल|வேலை|பள்ளி|சாப்பாடு/u
export function describesTime(text: string) {
  return (
    timeEvidence.test(text) &&
    /\b(?:when|after|before|once|as soon as|post|by|during|around|towards|off|finish|end|ends|ke baad|mudinju)\b|खत्म|के बाद|முடிந்து|பிறகு/u.test(
      text,
    )
  )
}
export function quoted(hint: Observation, words?: string) {
  return !!(words && hint.cue && ` ${words} `.includes(` ${hint.cue} `))
}
export function supportedCue(
  hint: Observation | undefined,
  words: string | undefined,
  text: string,
) {
  if (
    !hint?.cue ||
    !words ||
    !hint.slot ||
    hint.ambiguous ||
    hint.goal !== 'delivery' ||
    (hint.move !== 'request' && hint.move !== 'slots')
  )
    return false
  if (!quoted(hint, words) || !timeEvidence.test(hint.cue)) return false
  return positivePreference(text)
}
export function positivePreference(text: string) {
  if (
    /\b(?:not|no|maybe|can't|cannot|don't|won't|never|avoid|busy|away|or|instead of|unsure|nahi|nahin|mat|unavailable|anytime|unless|except|might|depends|if|impossible|bad|dont|wont|nhi|ya)\b|नहीं|नही|मत |வேண்டாம்|முடியாது|அல்லது/u.test(
      text,
    )
  )
    return false
  return true
}

export function leadIn(
  l: Lang,
  tone: CaseInfo['policy']['tone'],
  attitude: Attitude,
  disputed = false,
) {
  if (disputed)
    return say(
      l,
      'I’m sorry the delivery report doesn’t match what happened. ',
      'Sorry, courier ke note mein kuch aur likha hai. ',
      'माफ़ कीजिए, कूरियर की रिपोर्ट आपकी बात से मेल नहीं खाती। ',
      'மன்னிக்கவும், நீங்கள் சொல்வதும் டெலிவரி குறிப்பும் வேறுபடுகின்றன. ',
    )
  if (tone === 'concise') return ''
  if (attitude === 'frustrated')
    return say(
      l,
      'I’m sorry this has been frustrating. ',
      'Baar-baar pareshani hui, sorry. ',
      'परेशानी के लिए माफ़ कीजिए। ',
      'சிரமத்திற்கு மன்னிக்கவும். ',
    )
  if (attitude === 'apologetic')
    return say(
      l,
      tone === 'formal' ? 'That’s quite all right. ' : 'No worries. ',
      'Koi baat nahi. ',
      'कोई बात नहीं। ',
      'பரவாயில்லை. ',
    )
  if (attitude === 'concerned')
    return say(
      l,
      'I understand your concern. ',
      'Aapki baat samajh aayi. ',
      'आपकी चिंता समझ में आती है। ',
      'உங்கள் கவலை புரிகிறது. ',
    )
  return ''
}

// Pick a permitted question before asking a writer to phrase it.
export function nextQuestion(info: CaseInfo, s: State): ReplyTask | undefined {
  const goal =
    s.focus ??
    (info.reason === 'ADDRESS_ISSUE'
      ? 'address'
      : info.reason === 'COD_NOT_READY'
        ? 'prepaid'
        : info.reason === 'CUSTOMER_REFUSED'
          ? 'return'
          : 'delivery')
  const allowed = info.policy.allowed
  if (
    (goal === 'address' && !allowed.includes('address')) ||
    (goal === 'delivery' && !allowed.includes('reattempt')) ||
    (goal === 'prepaid' && (!allowed.includes('payment-mode') || !allowed.includes('reattempt'))) ||
    (goal === 'return' && (!allowed.includes('rto') || !allowed.includes('reattempt')))
  )
    return
  if (goal === 'address') return fieldTask(s.field ?? 'line1')
  if (goal === 'prepaid') return 'payment_choice'
  if (goal === 'return') return 'keep'
  if (s.date) return s.slot ? 'change' : 'time'
  return s.slot ? 'day_for_slot' : 'availability'
}
export function fieldTask(field: NonNullable<State['field']>): ReplyTask {
  return field === 'line1' ? 'street' : field === 'pincode' ? 'postal' : field
}

export function questionFor(info: CaseInfo, s: State, repeat = false, written?: string) {
  const l = s.lang
  const task = nextQuestion(info, s)
  if (!task)
    return say(
      l,
      'Would you like help from the delivery team?',
      'Delivery team se baat karenge?',
      'क्या आप डिलीवरी टीम से बात करना चाहेंगे?',
      'டெலிவரி குழுவுடன் பேச விரும்புகிறீர்களா?',
    )
  if (written) {
    if (task === 'time') return askSlot(l, s.date, repeat, written)
    if (task === 'day_for_slot' && s.slot) return written.replace('[SLOT]', slotName(l, s.slot))
    return written
  }
  if (s.focus === 'address' || (!s.focus && info.reason === 'ADDRESS_ISSUE'))
    return askField(l, s.field ?? 'line1', repeat)
  if (s.focus === 'prepaid' || (!s.focus && info.reason === 'COD_NOT_READY'))
    return repeat
      ? say(
          l,
          'You can say “pay online”, “cash later” or ask for a person.',
          '“Online payment”, “cash baad mein” ya “team se baat” likh sakte hain.',
          '“ऑनलाइन भुगतान”, “बाद में नकद” या “टीम से बात” लिख सकते हैं।',
          '“ஆன்லைன்”, “பிறகு பணம்” அல்லது “உதவியாளர்” என்று சொல்லலாம்.',
        )
      : say(
          l,
          'Would you prefer a payment link or another time to pay in cash?',
          'Payment link chahiye ya cash ke liye kisi aur time aayein?',
          'भुगतान का लिंक चाहिए या नकद देने के लिए किसी और समय आएँ?',
          'கட்டண இணைப்பு வேண்டுமா அல்லது பணமாகச் செலுத்த வேறு நேரத்தில் வரலாமா?',
        )
  if (s.focus === 'return' || (!s.focus && info.reason === 'CUSTOMER_REFUSED'))
    return repeat
      ? say(
          l,
          'You can say “try again”, “return it” or ask for a person.',
          '“Dobara aana”, “wapas bhejo” ya “team se baat” likh sakte hain.',
          '“फिर से आएँ”, “वापस भेजें” या “टीम से बात” लिख सकते हैं।',
          '“மீண்டும் வாருங்கள்”, “திருப்பி அனுப்புங்கள்” அல்லது “உதவியாளர்” என்று சொல்லலாம்.',
        )
      : say(
          l,
          'Would you still like the parcel?',
          'Parcel abhi bhi chahiye?',
          'क्या आपको अभी भी पार्सल चाहिए?',
          'பார்சல் இன்னும் வேண்டுமா?',
        )
  if (s.date && !s.slot) return askSlot(l, s.date, repeat)
  if (s.date && s.slot)
    return say(
      l,
      'Would you like to change the day or the time?',
      'Din badalna hai ya time?',
      'दिन बदलना है या समय?',
      'நாள் அல்லது நேரத்தை மாற்ற வேண்டுமா?',
    )
  if (s.slot)
    return say(
      l,
      `Which day works for the ${slotName(l, s.slot)} slot?`,
      `${slotName(l, s.slot)} ke liye kaunsa din theek hai?`,
      `${slotName(l, s.slot)} के लिए कौन सा दिन ठीक है?`,
      `${slotName(l, s.slot)} வர எந்த நாள் வசதி?`,
    )
  return repeat
    ? say(
        l,
        'Tell me a day and whether you’d prefer morning, afternoon or evening. You can also ask for a person.',
        'Din aur time likhein, jaise “kal shaam”, ya team se baat karein.',
        'दिन और समय लिखें, जैसे “कल शाम”, या टीम से बात करें।',
        '“நாளை காலை” என்று நாள், நேரம் சொல்லலாம் அல்லது உதவியாளரைக் கேட்கலாம்.',
      )
    : say(
        l,
        'What day and time would suit you for delivery?',
        'Delivery ke liye kaunsa din aur time theek hai?',
        'डिलीवरी के लिए कौन सा दिन और समय ठीक रहेगा?',
        'டெலிவரிக்கு எந்த நாள், எந்த நேரம் வசதி?',
      )
}
