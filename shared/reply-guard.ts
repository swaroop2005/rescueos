import { draftText, type DraftText, type ReplyInput, type ReplyTask } from './reply'
import { allowed, containsOnly } from './reply-vocabulary'

const day =
  /\b(?:day|date|din|tareekh|tarikh|taarikh)\b|दिन|तारीख|तिथि|நாள்|நாளில்|நாள்ல|நாளுக்கு|தேதி/u
const time = /\b(?:time|slot|timing|window|waqt|vakt|samay)\b|समय|वक्त|टाइम|स्लॉट|நேர/u
const postal = /\b(?:postal code|pin code|pincode|postcode)\b|पिन ?कोड|डाक कोड|(?:அஞ்சல்|தபால்) குறியீ/u
const house =
  /\b(?:flat|apartment|door|home|house|ghar|makaan|makan)\b|घर|मकान|फ्लैट|फ़्लैट|வீட்|கதவு|பிளாட்|ஃப்ளாட்|ஃபிளாட்|குடியிருப்பு/u
const numbered = /\bnumber\b|नंबर|संख्या|எண்|நம்பர்|நம்பரு/u
const cash = /\b(?:cash|nakad)\b|नकद|कैश|பணமாக|ரொக்கமா|கேஷ்|காசுக்கு/u
const core: Record<ReplyTask, RegExp[]> = {
  availability: [],
  day: [day],
  day_for_slot: [day],
  time: [time],
  visit: [],
  change: [day, time, /change|badal|बदल|மாற்ற/u],
  options: [/option|choice|prefer|vikalp|pasand|विकल्प|पसंद|விருப்ப|தேர்வு|எது/u],
  pause: [/time|ready|aaram|samay|jab|समय|आराम|जब|நேர|நிதானமாக|அவசரம்|தயாரா/u],
  review_again: [/review|look|see|check|dekh|देख|समीक्षा|जाँच|பார்க்க|சரிபார்க்க/u],
  keep: [/parcel|order|package|पार्सल|ऑर्डर|सामान|பார்ச|ஆர்டர்/u],
  payment_choice: [
    cash,
    /link|लिंक|இணைப்|லிங்க்/u,
    /later|baad|बाद|பிறகு|பின்னர்|அப்புற/u,
    /\b(?:or|ya)\b|या |அல்லது|இல்ல/u,
  ],
  street: [house, numbered, /street|road|gali|सड़क|गली|தெரு|தெருப்|வீதி/u],
  house: [house, numbered],
  landmark: [/landmark|pehcha|nishaan|पहचान|लैंडमार्क|निशान|मशहूर (?:जगह|ठिकाना)|லேண்ட்மார்க்|அடையாள/u],
  city: [/city|town|shehar|sheher|shahar|शहर|नगर|நகர|ஊர்|ஊருக்கு/u],
  postal: [postal, /six|chhe|chhah|छह|ஆறு/u],
  check_address: [
    /address|pata|पता|पते|முகவரி|அட்ரஸ்/u,
    /right|correct|accurate|okay|work|theek|thik|sahi|सही|ठीक|சரி|கரெக்ட்/u,
  ],
  check_payment: [cash, /online|prepaid|ऑनलाइन|प्रीपेड|ஆன்லை/u],
  check_return: [
    /return|back|wapas|vaapas|lautana|वापस|लौटा|திருப்பி|திரும்ப/u,
    /seller|merchant|store|retailer|विक्रेता|सेलर|दुकान|விற்பனையாளர|கடைக்கு/u,
    /parcel|order|package|पार्सल|ऑर्डर|பார்ச/u,
  ],
}
// The placeholder is opaque. The application substitutes one freshly checked
// fact only after validation and never sends the replacement back to a model.
export function marker(task: ReplyTask) {
  return task === 'visit' ? '[VISIT]' : task === 'day_for_slot' ? '[SLOT]' : undefined
}
const mixed =
  /\b(?:aap\w*|aana|liye|kya|kab|kaun\w*|kon\w*|kis|h\w?ai|hain|rahega|rahegi|pasand|theek|chahenge|karein|sahi|dena|bata\w*|lijiye|aaram|kar|ko|ka|ki|ke|bhi|se|par|me|mein|pe|samay|din|chahiye|jagah|chalega|hoga)\b/u

function clean(text: string) {
  return text.normalize('NFKC').trim().replace(/ +/gu, ' ').replace(/[’]/g, "'")
}
function plain(text: string) {
  return text
    .toLowerCase()
    .replace(/[,!.।?]/gu, ' ')
    .replace(/ +/gu, ' ')
    .trim()
}
function ackFor(ack: string, input: ReplyInput) {
  const s = clean(ack)
  const words = plain(s)
  if (!/^[\p{L}\p{M} ',]+[.!।]?$/u.test(s) || !containsOnly(words, input.language, 'ack')) return
  if (words.split(' ').length > 15 || /(?:^| )(\S+) \1(?: |$)/u.test(words)) return
  const meaning: Partial<Record<ReplyInput['cue'], RegExp>> = {
    waiting: /sorry|apologi|maaf|mafi|खेद|माफ|क्षमा|மன்னி|வருந்து/u,
    frustrated: /sorry|apologi|maaf|mafi|खेद|माफ|क्षमा|மன்னி|வருந்து/u,
    concerned: /understand|concern|samajh|समझ|चिंता|புரிகிறது/u,
    revised:
      /understand|got it|thanks|thank|sure|okay|theek|thik|shukriya|समझ|ठीक|धन्यवाद|சரி|நன்றி/u,
    apologetic: /no worries|no problem|all right|okay|koi baat|कोई बात|பரவாயில்லை/u,
  }
  if (!meaning[input.cue]?.test(words)) return
  return /[.!।]$/u.test(s) ? s : s + (input.language === 'hi' ? '।' : '.')
}

export function checkDraft(input: ReplyInput, value: unknown): DraftText | null {
  const parsed = draftText.safeParse(value)
  if (!parsed.success) return null
  const { task, language } = input
  const text = clean(parsed.data.text)
  const anchor = marker(task)
  if (anchor) {
    const parts = text.split(anchor)
    if (parts.length !== 2 || /[\p{L}\p{M}]$/u.test(parts[0]!) || /^[\p{L}\p{M}]/u.test(parts[1]!))
      return null
  }
  const bare = anchor ? text.replace(anchor, ' ') : text
  if (!(task === 'pause' ? /^[\p{L}\p{M} ,'-]+[.!।]$/u : /^[\p{L}\p{M} ,'-]+\?$/u).test(bare))
    return null
  const words = plain(bare.replace(/-/gu, ' '))
  const parts = words.split(' ')
  if (parts.length < 2 || parts.length > 23 || /(?:^| )(\S+) \1(?: |$)/u.test(words)) return null
  if (language === 'hinglish' && !mixed.test(words)) return null
  // A declarative pause may invite a future reply. It cannot promise a visit.
  if (
    task === 'pause' &&
    /\b(?:attempt|delivery|deliver|i|we|reschedule|main|hum)\b|डिलीवरी|डिलिवरी|प्रयास|डिलीवर|டெலிவரி|விநியோக|வருவ/u.test(
      words,
    )
  )
    return null
  if (/\b(?:i|we) (?:will|shall)|\b(?:i|we) (?:can|could) (?:deliver|book|schedule)/u.test(words))
    return null
  if (
    task === 'availability' &&
    !(day.test(words) && time.test(words)) &&
    !/^when\b.*\bavailable\b/u.test(words)
  )
    return null
  // Asking to switch *back* to COD, send money, or pay the agent would
  // reverse the locally approved request even if every word looked harmless.
  if (task === 'check_payment' || task === 'payment_choice') {
    if (
      /\b(?:tell|give|provide|share|bhej|bata\w*|naam)\b|भेज|बता|பெயர்|அனுப்ப|பகிர|சொல்ல/u.test(words)
    )
      return null
    if (
      /\b(?:me|my|us|our|i|we|mera|hum|main|humein|humko|mujhe)\b|हमें|मुझे|मैं|எனக்கு|எங்களுக்கு/u.test(
        words,
      )
    )
      return null
    if (
      task === 'check_payment' &&
      !(
        /(?:online|prepaid).*instead of (?:using |paying |paying in |paying with )?cash|(?:from )?cash (?:to|for) (?:paying )?(?:online|prepaid)/u.test(
          words,
        ) ||
        /(?:cash|nakad).*(?:jagah|badle|baj(?:aay|aye?)|se).*(?:online|prepaid)|(?:नकद|कैश).*(?:की जगह|की बजाय|के बजाय|से).*(?:ऑनलाइन|प्रीपेड)|(?:பண|ரொக்க|கேஷ்|காசு).*பதில.*ஆன்லை/u.test(
          words,
        )
      )
    )
      return null
  }
  if (
    task === 'check_return' &&
    /(?:\b(?:to|from|for) (?:me|us)|\bfrom (?:the )?(?:store|seller|merchant)|\b(?:mera|mujhe|humein)\b|मुझे|हमें|எனக்கு|எங்களுக்கு)/u.test(
      words,
    )
  )
    return null
  if (!containsOnly(words, language, allowed[task]) || !core[task].every((p) => p.test(words)))
    return null
  if (
    task !== 'pause' &&
    language === 'en' &&
    !/^(?:which|what|when|where|how|do|does|is|are|would|could|can|may|should|shall|will)\b/u.test(
      words,
    )
  )
    return null
  if (
    task === 'visit' &&
    !/(?:suit|work|good|convenient|suitable|okay|fine|comfortable|about|schedule|arrange|prefer|book|fit|plan|theek|thik|rahega|sahi|kya|चाह|क्या|ठीक|सही|सुविधा|வேண்டுமா|வசதி|சரி|லாமா|இருக்குமா)/u.test(
      words,
    )
  )
    return null
  const ack = parsed.data.ack ? ackFor(parsed.data.ack, input) : undefined
  if (parsed.data.ack && !ack) return null
  return ack ? { text, ack } : { text }
}
