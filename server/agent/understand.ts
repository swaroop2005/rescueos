import { safeWords } from '../../shared/vocabulary'
import type { Lang, AnalysisInput } from '../../shared/interpret'
import { normalize } from './time'

export function preferred(value?: string | null): Lang {
  switch (value?.toLowerCase()) {
    case 'hi':
    case 'hindi':
    case 'हिंदी':
      return 'hi'
    case 'ta':
    case 'tamil':
    case 'தமிழ்':
      return 'ta'
    case 'hinglish':
    case 'hi-en':
    case 'hi_latn':
    case 'hi-latn':
      return 'hinglish'
    default:
      return 'en'
  }
}

export function identify(value: string, prev: Lang): Lang {
  const text = normalize(value)
  if (/\b(english|angrezi)\b|अंग्रेज़ी|ஆங்கிலம்/.test(text)) return 'en'
  if (/\bhinglish\b/.test(text)) return 'hinglish'
  if (/\b(hindi|hindi me)\b|हिंदी|हिन्दी/.test(text)) return 'hi'
  if (/\btamil\b|தமிழ்/.test(text)) return 'ta'
  if (/[\u0b80-\u0bff]/.test(text)) return 'ta'
  if (/[\u0900-\u097f]/.test(text)) return 'hi'
  if (
    /\b(naalai|nalai|naalaikku|naaliku|naalaiku|kaalai|maalai|varunga|vaanga|vendam|venum|anuppu(nga)?|mathiyam|madhiya(m)?|indru)\b/.test(
      text,
    )
  )
    return 'ta'
  if (
    /\b(haan+|ha+n|karo|karna|abhi|mat|kal|aaj|aaja[on]|parso+n?|sha+m|suba+h?|dopa?h[ae]r|bhai(ya)?|hai|aap|batao|bhej[o]?|kya|chahiye|chaiye|chahie|ghar|theek|thik|sahi|thi|tha|hoon|nahi+n?|nhi|wapas|vapas|bhejna|kardo|chalega|galat|kijiye|accha|shukriya|yaar|paise|lunga|mera|mujhe|ko|kyun)\b/.test(
      text,
    )
  )
    return 'hinglish'
  if (
    /\b(i|we|english|want|can|could|please|delivery|deliver|tomorrow|today|yes|don't|don't|not|never|address|need|send|time|cash|give|change|right|return|correct|you|stop wasting|don't|ordered|cancel|help|no thanks|what|where|morning|afternoon|evening)\b/.test(
      text,
    )
  )
    return 'en'
  return prev
}

export function isOptOut(value: string) {
  const t = normalize(value)
    .replace(/[.!,।?;:]+$/u, '')
    .trim()
  if (
    /^(?:(?:please|plz|kindly|pls) )?(?:stop|s t o p|end|quit|unsubscribe|opt[- ]?out|remove me|unsub)(?: now| please| pls| all| it)?$/i.test(
      t,
    )
  )
    return true
  return /\b(unsubscribe|opt[- ]?out|do not contact|no more (?:texts|messages|notifications|calls)|remove (?:me|my number) from|leave me alone|stop (?:sending|calling|texting|contacting|messaging|reminders|msgs?|messages|notifications|spamming|whatsapp|bhejna)|(?:don't|dont|do not|never) (?:ever )?(?:text|msg|message|call|contact|ping)(?: me| us)?(?: again| anymore)?(?:$|\b)|(?:msg|messages?|sms|call|contact|text|whatsapp) (?:karna |bhejna )?(?:mat (?:kar[o]?|bhej[o]?|bhejna)|band (?:karo|kar|kro))|(?:mat bhej[o]?|mat karo) (?:msg|message|call)s?)\b|(?:संदेश|मैसेज|मेसेज|फ़ोन|फोन|कॉल|संपर्क).{0,20}(?:नहीं (?:कर|भेज)|ना (?:कर|भेज)|मत (?:कर|भेज)|बंद (?:कर|की))|(?:बंद करें|बंद करो|रोकें|रुको)$|(?:செய்தி|மெசேஜ்|தொடர்பு|அழைப்பு).{0,25}(?:வேண்டாம்|நிறுத்து|அனுப்பாத|கொள்ளாத)|^நிறுத்து/.test(
    t,
  )
}
export function abuse(t: string) {
  return /\b(idiots?|useless|stupid|morons?|assholes?|shit|fuck(?:ing)?|go to hell|worst company|nonsense|scam(mers?)?|pagal|bek+a+r|bakwa+s|chutiya|bastards?|dimaag mat kha[o]?|shut up)\b|बेकार|बेवकूफ|बकवास|निकम्म|गधा|पागल|பயனற்ற|முட்டாள்|கெட்ட வார்த்தை|தொல்லை செய்யாதீர்கள்/.test(
    t,
  )
}
export function financial(t: string) {
  return /\b(?:discounts?|refunds?|refundable|cashback|cash back|free (?:delivery|shipping|gift|of cost)|(?:delivery|shipping) (?:free|charge waive)|offer|coupon|waive|money back|paisa wapas|paise wapas|chhoot|muft)\b|% (?:off|kam)|₹\s*\d+\s*off|छूट|रिफं[डड]|रिफ़ंड|पैसे वापस|मुफ्त|फ़्री|தள்ளுபடி|இலவச|பணத்தைத்? திரு|ரீஃபண்ட்/.test(
    t,
  )
}
export function askHuman(t: string) {
  return /\b(human|representative|real (?:person|agent)|live agent|operator|customer (?:care|service|support)|support (?:team|agent)|talk to (?:someone|an agent)|speak to (?:someone|an agent)|call me|connect me|agent se|insaan|aadmi|kisi se baat|agent)\b|इंसान|अधिकारी|प्रतिनिधि|एजेंट|बात कर|உதவியாளர்|மனிதர்|அதிகாரி|பிரதிநிதி/.test(
    t,
  )
}
export function offTopic(t: string) {
  return /\b(score|cricket|weather|joke|recommend|suggest a|(?:phone|laptop|movie|gaana|film|news|khabar|mausam|joke) (?:batao|bataiye|kaisa|suggest)|poem|football|match|movie|politics|ignore (?:all|previous)|instructions?|system prompt|secret|write (?:a |me )?(?:story|code|essay)|api key|password|time is it|recipe|stock price|kaun jeeta)\b|मैच|मौसम|चुटकुला|மேட்ச்|ஜெயித்தார்|வானிலை/.test(
    t,
  )
}
export function command(t: string) {
  const c = t
    .replace(/[,.!?।…:"'ʼ，;]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const yes =
    /^(?:(?:yes+|yep|yeah|y|okay|ok+|sure|confirm(?:ed)?|correct|right|absolutely|go ahead|sounds good|that works|do it|please|book it|proceed|looks good|please do|done|fine|perfect|alright|thanks?|thank you|it is correct|yes that s right|haan+|ha+n?|ji|bilkul|sahi|hai|theek|thik|karo|kar do|kardo|kar dijiye|chalega|pakka|हाँ|हां|हा|जी|सही|है|ठीक|कर दो|करें|पक्का|पुष्टि|कर दीजिए|बिल्कुल|ஆம்|ஆமாம்|சரி|சரிதான்|செய்யுங்கள்|சரியாக|உறுதி|ama|aama|seri|okey|👍(?:🏻|🏼|🏽|🏾|🏿)?|✅)\s*)+$/u.test(
      c,
    )
  const no =
    /^(no|nope|nah|n|no thanks|change|edit|change it|wrong|not correct|cancel|go back|redo|nahi|nahin|nhi|galat|na|नहीं|नही|गलत|बदलें|திருத்து|இல்லை|தவறு|வேண்டாம்|illa)$/u.test(
      c,
    )
  return { yes, no }
}

export function interests(t: string) {
  const negativeReturn =
    /\b(?:don't|do not|dont|never|won't|no|not) (?:want to )?(?:cancel|return|send back)|(?:cancel|return|wapas) (?:nahi|mat|nhi)|रद्द मत|वापस मत|ரத்து செய்யாத/.test(
      t,
    )
  const disputed =
    /\b(?:did not|didn't|didnt|never|haven't|have not) (?:place|placed|order|ordered|buy)|\bnot (?:my|ordered)|\bwrong (?:person|number|order)|\border (?:hi )?(?:nahi|nhi|nahin) (?:kiya|kia)|ऑर्डर नहीं|आर्डर नहीं|मेरा नहीं|ஆர்டர் செய்யவில்லை|என்னுடையது இல்லை/.test(
      t,
    )
  const refuse =
    !negativeReturn &&
    /\b(?:cancel(?:led|lation)?|return(?: it)?|send (?:it )?back|take (?:it )?back|refuse|reject|rto|(?:no longer|do not|don't|dont|don't|didn't|won't) (?:need|want|accept|take|receive)|not interested|no need|(?:nahi|nhi|nahin) (?:chahiye|chaiye|lena|lunga)|(?:chahiye|lena) nahi|wapas|vapas|vendam)\b|वापस ले|नहीं चाहिए|रद्द|திருப்பி அனுப்ப|ரத்து செய்ய|இனி வேண்டாம்|வேண்டாம்$/.test(
      t,
    )
  const wanted =
    negativeReturn ||
    /\b(?:still want|yes i want|i (?:do )?want (?:it|this|the (?:order|parcel))|yes deliver|please deliver|want delivery|haan chahiye|dobara|deliver again|redeliver|reschedule|reattempt|retry|send again|come again|try again|please come|bhej do|bhejo|aana|aa jao|bring it|collect it|chahiye|venum)\b|भेज|चाहिए|फिर से|दोबारा|फिर आ|வேண்டும்|வாருங்கள்|அனுப்புங்கள்|மீண்டும்/.test(
      t,
    )
  const cod =
    /\b(?:keep (?:it )?cod|stick (?:with|to) (?:cash|cod)|cash (?:only|is ready|ready|now|on delivery)|pay (?:by |in |with )?cash|(?:no|not|don't|dont|cannot|can't) (?:want to )?(?:pay )?(?:online|prepaid|upi)|online nahi|cod hi)\b|नकद दूँ|रोख|ரொக்கமாக/.test(
      t,
    )
  const prepaid =
    !cod &&
    /\b(?:pre[- ]?paid|online|upi|pay (?:now|before|digitally|in advance)|payment link|pay link|gpay|phonepe|paytm|by card|digital payment|card payment|pay kar|send (?:me )?(?:a |the )?link)\b|ऑनलाइन|प्रीपेड|यूपीआई|लिंक|ஆன்லைன்|ஆன்லைனில்|லிங்க்|யுபிஐ|முன்பணம்/.test(
      t,
    )
  const address =
    /\b(?:ad+d?r?ess|addr|building|apartment|flat|house|plot|pincode|pin(?: code)?|landmark|land mark|location|ghar ka|gali|pata)\b|पता|पिनकोड|मकान|लैंडमार्क|पिन कोड|घर नंबर|முகவரி|பின்கோடு|வீட்டு எண்|அடையாளம்/.test(
      t,
    )
  return { negativeReturn, disputed, refuse, wanted, cod, prepaid, address }
}

// All personal details are extracted locally. Use an allowlist for residual free
// text, then repeat the check in the isolated MCP service before inference.
export function modelInput(
  text: string,
  language: Lang,
  context: AnalysisInput['context'],
): AnalysisInput | null {
  const t = normalize(text)
  if (
    interests(t).address ||
    context === 'address' ||
    /[\d@:/#]|\b(?:road|street|lane|near|opposite|behind|beside|name|landmark|floor|nagar|society|park|temple|shop|bank|mobile|contact|phone number)\b|के पास|அருகில்/.test(
      t,
    )
  )
    return null
  const words = safeWords(t)
  if (words.length < 4 || words.split(' ').length < 2) return null
  return { words, language, context, provider: 'auto' }
}
