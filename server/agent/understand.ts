import { disputesReport } from './report'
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
  // Labels in the address form are metadata, not a request to switch languages.
  if (/^address: .+landmark: .+city: .+pincode: /.test(text)) return prev
  if (/\b(english|angrezi)\b|अंग्रेज़ी|ஆங்கிலம்/.test(text)) return 'en'
  if (/\bhinglish\b/.test(text)) return 'hinglish'
  if (/\b(hindi|hindi me)\b|हिंदी|हिन्दी/.test(text)) return 'hi'
  if (/\btamil\b|தமிழ்/.test(text)) return 'ta'
  if (/[\u0b80-\u0bff]/.test(text)) return 'ta'
  if (/[\u0900-\u097f]/.test(text)) return 'hi'
  if (
    /\b(naalai|nalai|naalaikku|naaliku|vanakkam|enna|eppo|irunga|nandri|konjam|mudinju|epdi|entha|naalaiku|kaalai|maalai|varunga|vaanga|vendam|venum|anuppu(nga)?|mathiyam|madhiya(m)?|indru)\b/.test(
      text,
    )
  )
    return 'ta'
  if (
    /\b(haan+|ha+n|karo|karna|abhi|mat|kal|aaj|aaja[on]|parso+n?|sha+m|suba+h?|dopa?h[ae]r|bhai(ya)?|hai|aap|batao|bhej[o]?|kya|chahiye|chaiye|chahie|ghar|theek|thik|sahi|thi|tha|hoon|nahi+n?|nhi|wapas|vapas|bhejna|kardo|chalega|galat|kijiye|accha|shukriya|yaar|paise|lunga|mera|mujhe|ko|kyun|kaunsa|kaise|hoga|doosra|dusra|baad|khatam|kaam|waala|wala|namaste|aana)\b/.test(
      text,
    )
  )
    return 'hinglish'
  if (
    /\b(i|we|english|want|can|could|please|delivery|deliver|tomorrow|today|yes|don't|not|never|address|need|send|time|after|before|work|hi there|cash|give|change|right|return|correct|you|stop wasting|ordered|cancel|help|no thanks|what|where|morning|afternoon|evening)\b/.test(
      text,
    )
  )
    return 'en'
  return prev
}

// A contact number, payment handle or credential is never an address field.
// Reuse this before persistence as well as before model input.
export function privateInput(value: string) {
  const t = normalize(value)
  return /@|(?:^|[^\d])(?:\+?91[ -]?)?(?:\d[ -]?){9,18}\d(?!\d)|\b(?:otp|cvv|passcode|password|upi id|security code|verification code|one time (?:password|code))\b|ओटीपी|पासवर्ड|ஓடிபி|கடவுச்சொல்/u.test(
    t,
  )
}

export function isOptOut(value: string) {
  const t = normalize(value)
    .replace(/[.!,।?;:]+$/u, '')
    .trim()
  // A standalone command is decisive even if another sentence asks to
  // return the order. A quoted word, location or question is not a command.
  const clause =
    /^(?:(?:please|pls|kindly|plz) )?(?:stop|s\.t\.o\.p|unsubscribe|opt[- ]?(?:me )?out|நிறுத்தவும்|நிறுத்துங்கள்)(?: please| now| thanks?| thank you)?(?:\s*(?:🙏|✋|🛑|🚫)(?:\p{Emoji_Modifier})?)?$/u
  const separate = t.split(/[.!;।]+/u).some((sentence) => {
    const value = sentence.trim().replace(/^(?:no(?: thanks)?|please|okay|enough|बस)\s*,\s*/u, '')
    return clause.test(value) || /^stop,\s*(?:now|thanks?|please|thank you)$/u.test(value)
  })
  if (clause.test(t) || separate) return true
  if (
    /^(?:what (?:does|will|if)|how (?:can|do|could|would) i|where (?:do|can) i|if i (?:say|text|send))\b/u.test(
      t,
    ) &&
    /\b(?:stop|unsubscribe|opt[- ]?out)\b/u.test(t)
  )
    return false
  if (
    /^(?:(?:please|plz|kindly|pls) )?(?:stop|s t o p|end|quit|unsubscribe|opt[- ]?out|remove me|unsub)(?: now| please| pls| all| it)?$/i.test(
      t,
    )
  )
    return true
  if (
    /^(?:please\s+)?stop(?:\s*(?:✋|🛑|🚫)(?:\p{Emoji_Modifier})?|[.!,:; -]+(?:no more|i (?:do not|don't|dont) want (?:any|these|messages))| (?:all )?(?:whatsapp|sms) (?:messages|texts|alerts))/u.test(
      t,
    )
  )
    return true
  // A negated opt-out or a location such as "bus stop" must not silence a customer.
  if (
    /\b(?:do not|don't|dont|did not|didn't|never|not) (?:tell you to |ask(?:ed)? (?:you )?to |want to )?(?:stop|unsubscribe|opt[- ]?out)\b/.test(
      t,
    )
  )
    return false
  if (
    /\b(?:stop (?:all |these |the |any |all the )?(?:msgs?|messages?|calls?|texts?|notifications?|contact|reminders?)|(?:do not|don't|dont|never) (?:send|show)(?: me)?(?: any)?(?: more)? (?:messages?|texts?|notifications?|reminders?)|(?:messages?|msgs?|calls?|sms|contact) (?:mat |na )(?:karna|kijiye|bhejna))\b|(?:संदेश|मैसेज|मेसेज|कॉल).{0,15}(?:नहीं चाहिए|भेजना बंद|अभी रोक|न भेज|मत भेज)|(?:மெசேஜ்|செய்தி).{0,25}(?:அனுப்பாதீ|வர வேண்டாம்)/u.test(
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
  // "Can you offer a later slot?" is a schedule question. All explicit
  // mentions of a discount, waiver or refund still reach the guard.
  t = t.replace(
    /\boffer (?=(?:me )?(?:(?:a|an|another|new|different|alternative|later|earlier|delivery) ){0,4}(?:slot|time|date|day)\b)/g,
    '',
  )
  return /\b(?:discounts?|refunds?|refundable|cashback|cash back|free (?:delivery|shipping|gift|of cost)|(?:delivery|shipping) (?:free|charge waive)|offer|coupon|waive|money back|paisa wapas|paise wapas|chhoot|muft)\b|(?:%|percent|per cent)\s*(?:off|kam|cheaper|less)|\b(?:price cut|reduce (?:the )?price|voucher|promo code|shipping on us|on the house)\b|₹\s*\d+\s*off|छूट|रिफंड|रिफ़ंड|पैसे वापस|मुफ्त|मुफ़्त|फ़्री|फ्री|தள்ளுபடி|இலவச|பணத்தைத்? திரு|ரீஃபண்ட்/.test(
    t,
  )
}
export function askHuman(t: string) {
  if (
    /\b(?:(?:speak|talk|chat) (?:with|to) (?:a |some |another |the )?(?:person|human|team|staff|support)|someone i (?:can|could) (?:speak|talk) (?:to|with)|(?:get|find) me (?:a person|someone)|(?:get|request|need|want) (?:a )?call ?back|support se baat|team se baat)\b/u.test(
      t,
    )
  )
    return true
  if (disputesReport(t)) {
    t = t.replace(/\bagent(?= (?:never|did not|didn't|didnt|ne)\b)|एजेंट(?= ने )/gu, '')
  }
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
  // Accept a short, complete assent. A trailing condition or question requires a new turn.
  // Match disjoint tokens with explicit boundaries to avoid a nested, unbounded regex.
  const polite =
    /^(?:please|pls|plz|thanks?|thank you|kindly|ji|bhai(?:ya)?|sir|madam|जी|कृपया|धन्यवाद|நன்றி)$/u
  const affirm =
    /^(?:yes+|yep|yup|yeah|y|okay|ok+|okey|sure|i confirm|confirm(?:ed)?(?: it| the (?:booking|change|slot))?|correct|right|absolutely|go ahead(?: with (?:it|that))?|sounds good|(?:this|that|it) works(?: for me)?|works for me|do (?:it|that)|book (?:it|that)|proceed(?: with (?:it|that))?|looks (?:good|right)|done|fine|perfect|alright|please do|(?:it is|that s|yes that s|that is|it s) (?:right|correct|fine)|ha+n*|ji haan|bilkul|bilkul sahi|sahi(?: hai)?|theek(?: hai)?|thik(?: hai)?|karo|kar (?:do|de|dijiye|dena)|kar[do]+|krdo|chalega|pakka|हाँ|हां|हा|सही(?: है)?|ठीक(?: है)?|कर (?:दो|दें|दीजिए|दीजिये|दिया)|करें|पक्का|पुष्टि(?: करता हूँ| करती हूँ)?|बि(?:ल्कु|लकु)ल|ஆம்|ஆமாம்|சரி|சரிதான்|செய்யுங்கள்|சரியாக|உறுதி(?: செய்கிறேன்| செய்யுங்கள்)?|உறுதிப்படுத்துகிறேன்|ama|aama|seri|👍(?:🏻|🏼|🏽|🏾|🏿)?|✅)$/u
  const parts = c.split(' ')
  let yes = false
  if (c.length <= 96 && parts.length <= 16 && !t.includes('?')) {
    for (let i = 0; i < parts.length;) {
      let matched = false
      for (let j = Math.min(parts.length, i + 5); j > i; j--) {
        const chunk = parts.slice(i, j).join(' ')
        const positive = affirm.test(chunk)
        if (!positive && !polite.test(chunk)) continue
        if (positive) yes = true
        i = j
        matched = true
        break
      }
      if (!matched) {
        yes = false
        break
      }
    }
  }
  const no =
    /^(no|nope|nah|n|no thanks|change|edit|change it|wrong|not correct|cancel|go back|redo|nahi|nahin|nhi|galat|na|नहीं|नही|गलत|बदलें|திருத்து|இல்லை|தவறு|வேண்டாம்|illa)$/u.test(
      c,
    )
  return { yes, no }
}

export function interests(t: string) {
  const rejectedPayment =
    /\b(?:(?:no|do not want|don't want|dont want|not interested in) (?:a |the |any )?(?:payment |upi )?link|(?:link|payment link) (?:mat (?:bhejo|bhejna)|nahi chahiye)|(?:cannot|can't|will not|won't|unable to) (?:be able to )?(?:pay |do |use |switch to )?(?:online|prepaid|upi))\b|लिंक (?:मत भेज|नहीं चाहिए)|லிங்க் வேண்டாம்/u.test(
      t,
    ) ||
    /\b(?:(?:no|not|don't|dont|do not|cannot|can't|won't|dont want|don't want|do not want)(?: to)? (?:pay |switch to |go )?(?:online|prepaid|upi|by card)|(?:prepaid|upi|online)(?: payment)? (?:nahi|nhi|nahin|mat))\b|(?:ऑनलाइन|प्रीपेड|यूपीआई).{0,12}(?:नहीं|मत |नही)|(?:ஆன்லைன்|முன்பணம்|யுபிஐ).{0,14}(?:வேண்டாம்|முடியாது|இல்லை)/u.test(
      t,
    )
  const negativeReturn =
    /\b(?:no need to (?:cancel|return|refuse|reject)|(?:refused?|reject(?:ed)?) (?:it )?(?:by mistake|accidentally)|galti se (?:refuse|reject)|cancel (?:the )?return)\b|गलती से मना|தவறுதலாக மறுத்த/u.test(
      t,
    ) ||
    /\b(?:didn't|did not|didnt|never|don't|do not|dont|won't|no|not) (?:want to )?(?:cancel|return|send back|refuse|reject)|(?:cancel|return|wapas) (?:nahi|mat|nhi)|रद्द (?:मत|नहीं)|वापस (?:मत|नहीं)|ரத்து செய்யாத|திருப்பி அனுப்பாத/.test(
      t,
    )
  const disputed =
    /\b(?:did not|didn't|didnt|never|haven't|have not) (?:place|placed|order|ordered|buy)|\bnot (?:my|ordered)|\bwrong (?:person|number|order)|\border (?:hi )?(?:nahi|nhi|nahin) (?:kiya|kia)|ऑर्डर नहीं|आर्डर नहीं|मेरा नहीं|ஆர்டர் செய்யவில்லை|என்னுடையது இல்லை/.test(
      t,
    )
  const refuse =
    !negativeReturn &&
    !rejectedPayment &&
    /\b(?:cancel(?:led|lation)?|return(?: it)?|send (?:it )?back|take (?:it )?back|refuse|reject|rto|(?:no longer|do not|don't|dont|didn't|won't) (?:need|want|accept|take|receive)|not interested|no need|(?:nahi|nhi|nahin) (?:chahiye|chaiye|lena|lunga)|(?:chahiye|lena) nahi|wapas|vapas|vendam)\b|वापस ले|नहीं चाहिए|नही चाहिए|रद्द|திருப்பி அனுப்ப|ரத்து செய்ய|இனி வேண்டாம்|வேண்டாம்$/.test(
      t,
    )
  // "Send" and "want" can refer to the payment link itself. Queue a second
  // action only when there is independent evidence of an attempt.
  const reattempt =
    /\b(?:re[- ]?(?:deliver(?:y)?|schedule|attempt)|another (?:delivery )?attempt|deliver (?:it |this )?again|try (?:it )?again|come (?:over |back )?again|bring (?:the |my )?(?:order|parcel|it)|dobara (?:aana|aa|delivery)|phir (?:se )?(?:aana|delivery)|(?:and|then|aur) (?:please )?(?:come|deliver|bring|delivery|aana|aa jao))\b|दोबारा (?:आ|डिलीवरी|डिलिवरी)|फिर से (?:आ|डिलीवरी|डिलिवरी)|मुझे डिलीवरी|மீண்டும் (?:வர|வா|டெலிவரி)/u.test(
      t,
    )
  const sameAddress =
    /\b(?:same (?:delivery )?address|address (?:is )?(?:right|correct|okay|ok|unchanged|fine|sahi|theek)|(?:address|pata) (?:change )?(?:nahi|nhi|sahi|mat|theek)|(?:do not|don't|dont|no need to) change (?:the |my )?address)\b|पता (?:सही|ठीक|नहीं बदल)|முகவரி (?:சரி|மாற்ற வேண்டாம்)/u.test(
      t,
    )
  const family =
    /\b(?:brother|sister|family|son|daughter|mother|father|wife|husband|spouse|someone at home|roommate|bhai|behen|ghar (?:se|mein|me|pe))\b|भाई|बहन|घर में|परिवार|குடும்ப|சகோதர|அண்ண|தம்பி/u.test(
      t,
    )
  const wanted =
    reattempt ||
    sameAddress ||
    negativeReturn ||
    /\b(?:when (?:can|will|would)|how soon|what (?:time|slots?|dates?|days?)|still want|yes i want|i (?:do )?want (?:it|this|the (?:order|parcel))|yes deliver|please deliver|want delivery|haan chahiye|dobara|deliver again|redeliver|reschedule|reattempt|retry|send again|come again|try again|please come|bhej do|bhejo|aana|aa jao|bring it|collect it|chahiye|venum)\b|भेज|चाहिए|फिर से|दोबारा|फिर आ|வேண்டும்|வாருங்கள்|அனுப்புங்கள்|மீண்டும்/.test(
      t,
    )
  const cod =
    rejectedPayment ||
    /\b(?:keep (?:it )?cod|stick (?:with|to) (?:cash|cod)|cash (?:only|is ready|ready|now|on delivery|instead)|use cash|keep (?:it )?cash|pay (?:by |in |with )?cash|(?:no|not|don't|dont|cannot|can't) (?:want to )?(?:pay )?(?:online|prepaid|upi)|online nahi|cod hi)\b|नकद दूँ|रोख|ரொக்கமாக/.test(
      t,
    )
  const prepaid =
    !cod &&
    /\b(?:pre[- ]?paid|online|upi|pay (?:now|before|digitally|in advance)|payment link|pay link|gpay|phonepe|paytm|by card|digital payment|card payment|pay kar|send (?:me )?(?:a |the )?link)\b|ऑनलाइन|प्रीपेड|यूपीआई|लिंक|ஆன்லைன்|ஆன்லைனில்|லிங்க்|யுபிஐ|முன்பணம்/.test(
      t,
    )
  const address =
    !sameAddress &&
    /\b(?:ad+d?r?ess|addr|building|apartment|flat|house|plot|pincode|pin(?: code)?|landmark|land mark|location|ghar ka|gali|pata)\b|पता|पिनकोड|मकान|लैंडमार्क|पिन कोड|घर नंबर|முகவரி|பின்கோடு|வீட்டு எண்|அடையாளம்/.test(
      t,
    )
  return { negativeReturn, disputed, family, refuse, wanted, reattempt, cod, prepaid, address }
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
    privateInput(t) ||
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
