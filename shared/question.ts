import type { Lang } from './language'

// One non-transactional sentence can be generated. The vocabulary is much
// smaller than the input vocabulary. No names, numbers, links, specific times,
// assertions, payment language, approval verbs or requests for private data.
const words = (s: string) => new Set(s.normalize('NFKC').split(/\s+/u))
const lexicon = {
  en: words(
    'what which when day date time window slot and of do you your would work works suits suit best better be a good for convenient prefer preferred like the to try delivery again is available are we could next another attempt most possible ideal more fit well',
  ),
  hinglish: words(
    'aap aapke aapko aapki liye kaunsa kaun kaunsi kis sa si din date aur time samay slot theek thik rahega rahegi hai hain rahe suitable delivery dobara kab karen karein kare aana aayein chahiye chahenge best prefer karenge kya sahi hoga hogi behtar convenient better humein',
  ),
  hi: words(
    'आप आपके आपको आपकी के लिए कौन कौनसा कौनसी किस सा सी दिन तारीख और समय स्लॉट ठीक रहेगा रहेगी है हैं सुविधाजनक डिलीवरी दोबारा फिर से कब करें आएँ आना चाहिए चाहेंगे बेहतर क्या सही होगा होगी सबसे पर पसंद उचित',
  ),
  ta: words(
    'எந்த எப்போது என்ன நாள் நாளில் தேதி தேதியில் நாளும் நேரம் நேரத்தில் நேரமும் மற்றும் உங்களுக்கு வசதியாக வசதி வசதியான இருக்கும் இருக்கிறது சரியாக சரி டெலிவரி மீண்டும் வர வரலாம் வேண்டும் வருவது பார்சலை வழங்க பொருத்தமாக உங்களுக்குப் விரும்புகிறீர்கள்',
  ),
}
const target = {
  en: [
    /^(?:what|which|when)\b/u,
    /\b(?:when|date|day)\b/u,
    /\b(?:time|window|slot|when)\b/u,
    /\b(?:you|your)\b/u,
  ],
  hinglish: [
    /\b(?:kab|kaun|kaunsa|kaunsi|kis|kya)\b/u,
    /\b(?:kab|din|date)\b/u,
    /\b(?:kab|time|slot|samay)\b/u,
  ],
  hi: [/कौन|किस|कब|क्या/u, /दिन|तारीख|कब/u, /समय|स्लॉट|कब/u],
  ta: [/எந்த|என்ன|எப்போது/u, /நாள்|நாள|தேதி|எப்போது/u, /நேர|எப்போது/u],
}
export function availabilityQuestion(value: string | null | undefined, language: Lang) {
  if (!value || value.length > 110 || !/^[\p{L}\p{M} ]+\?$/u.test(value)) return
  const line = value.normalize('NFKC').slice(0, -1).trim().replace(/ +/gu, ' ')
  const normalized = line.toLowerCase()
  const parts = normalized.split(' ')
  if (parts.length < 3 || parts.length > 18 || !parts.every((w) => lexicon[language].has(w))) return
  if (!target[language].every((test) => test.test(normalized))) return
  if (/(\S+) \1(?: |$)/u.test(normalized)) return
  return line[0]!.toUpperCase() + line.slice(1) + '?'
}
