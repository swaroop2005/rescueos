import type { Analysis, AnalysisInput, Lang, Move, Observation } from '../../shared/interpret'
import { slots } from '../../shared/interpret'
import type { State, Tools } from './engine'
import { allowedDate, businessDate, dayMs, readTime } from './time'
import { fallbackMove, previousQuestion, positivePreference, quoted } from './dialogue'
import { modelInput } from './understand'

export type Reading = { ai?: Analysis; words?: string; unavailable?: boolean }

// The previous question and a safe rendering of this utterance are the
// only external input. No business decision is made at this boundary.
export async function listen(
  text: string,
  request: string,
  language: Lang,
  context: AnalysisInput['context'],
  prior: State,
  tools: Tools,
): Promise<Reading> {
  if (!tools.analyze || prior.field || context === 'address') return {}
  // Numeric messages normally stay local. Project only an unambiguous date
  // onto an offset. Never remove arbitrary numbers and join the leftover words.
  const clock = readTime(request, tools.now, true)
  const input = modelInput(
    clock.calendar?.words ?? text,
    language,
    clock.calendar ? 'delivery' : context,
  )
  if (!input) return {}
  if (clock.calendar) input.dayOffset = clock.calendar.dayOffset
  else if (
    clock.date.value &&
    allowedDate(clock.date.value, tools.now) &&
    !clock.held &&
    !clock.date.conflict
  )
    input.dayOffset = (Date.parse(clock.date.value) - Date.parse(businessDate(tools.now))) / dayMs
  const previous = previousQuestion(prior, tools.now)
  if (previous) input.previous = previous
  try {
    const ai = await tools.analyze(input)
    return { ai, words: input.words }
  } catch {
    // Recover without retaining a provider error or retrying through the public app.
    return { unavailable: true }
  }
}

type Speech = Exclude<Move, 'request'>
type Signals = {
  instruction: boolean
  schedule: boolean
  privateAddress: boolean
  direct: boolean
}
// The model can disambiguate short code-switched replies.
// Explicit choices and unambiguous scripts take precedence. Changing the
// response language is never permission to bypass the brand policy.
export function replyLanguage(text: string, detected: Lang, hint: Observation | undefined) {
  if (
    !hint?.detected ||
    hint.ambiguous ||
    hint.detected === detected ||
    /[\u0900-\u097f\u0b80-\u0bff]|\b(?:english|angrezi|hindi|hinglish|tamil)\b/u.test(text)
  )
    return detected
  if (
    detected === 'en' &&
    hint.detected === 'hinglish' &&
    /\b(?:se|pe|par|pehle|aur|kuch|ek|baat|kar|raha|rahi|bhi|ye|yeh|aap|karo|ka|hai|hoon|abhi|samay|achha|ho|thoda|sahi|mera|meri|mujhe|ko)\b/u.test(
      text,
    )
  )
    return 'hinglish'
  if (
    detected === 'en' &&
    hint.detected === 'ta' &&
    /\b(?:vandha|varum|venum|veetukku|sollunga|illai|mattum|mudinja|eppadi|neram|vela|irukku)\b/u.test(
      text,
    )
  )
    return 'ta'
  return detected
}

const information = new Set<Move>([
  'order_info',
  'status',
  'payment_info',
  'return_info',
  'attempt_info',
  'address_help',
  'landmark_help',
])
// Select a response plan from model semantics first. A local reading backs
// up an unavailable or conflicted model and protects direct instructions.
// No path here can approve, cancel or send a write.
export function answerPlan(
  request: string,
  field: State['field'],
  hint: Observation | undefined,
  signals: Signals,
): { move: Speech; source: 'model' | 'local' } | undefined {
  const predicted = hint && !hint.ambiguous && hint.move !== 'request' ? hint.move : undefined
  const local = () => fallbackMove(request, field)
  const question =
    /[?？]|\b(?:what|which|whose|why|how|does|mean|explain|kaise|kya|kis|kaun)\b|क्या|कैसे|किस|कौन|என்ன|எப்படி|யார்|எந்த/u.test(
      request,
    )
  // Hypothetical actions belong to an explanation. A model can recognise
  // the question even if the customer quotes a command inside it.
  const conditional =
    /\b(?:if|suppose|assuming|whether|agar)\b|अगर|यदि|என்றால்|செய்தால்|அனுப்பினால்/u.test(request)
  const consequence =
    /\b(?:what|where|why|how|whether|happen|happens|mean|kya|kaise)\b|क्या|कहाँ|कैसे|என்ன|எப்படி|எங்கே/u.test(
      request,
    )
  if (predicted && !signals.privateAddress) {
    if (predicted === 'status' && question && !signals.instruction)
      return { move: predicted, source: 'model' }
    if (
      question &&
      !signals.schedule &&
      information.has(predicted) &&
      (conditional || (consequence && hint?.goal === 'policy'))
    )
      return { move: predicted, source: 'model' }
    // The model can turn a soft keyword match ("online", "return") into an
    // explanation. A directed action, explicit slot or denial remains binding.
    if (!signals.instruction && !signals.schedule && !signals.direct) {
      return { move: predicted, source: 'model' }
    }
    if (
      !signals.direct &&
      question &&
      (information.has(predicted) || predicted === 'dates' || predicted === 'slots')
    )
      return { move: predicted, source: 'model' }
    if (predicted === local()) return { move: predicted, source: 'model' }
  }
  if (conditional && (consequence || question) && !signals.schedule && !signals.privateAddress) {
    if (
      /\b(?:return|cancel|send (?:it )?back|decline|refuse|wapas)\b|वापस|रद्द|திருப்பி|ரத்து/u.test(
        request,
      )
    )
      return { move: 'return_info', source: 'local' }
    if (/\b(?:cash|link|prepaid|pay|online|payment)\b|भुगतान|ऑनलाइन|பணம்|ஆன்லைன்/u.test(request))
      return { move: 'payment_info', source: 'local' }
  }
  const backup = local()
  if (backup && backup !== 'request') return { move: backup, source: 'local' }
}

// "Pick the one at the very end" needs both an actual list and evidence
// from this turn. A guessed day/slot from the model has no such authority.
const choiceWords =
  /\b(?:first|second|third|fourth|middle|last|final|end|early|earliest|latest|late|sooner|soonest|earlier|later|pehla|pehli|dusra|doosra|akhri|aakhri|teesra|jaldi|aage|peeche)\b|पहला|पहली|दूसर|तीसर|आखिरी|अंतिम|जल्दी|முதல்|இரண்டா|மூன்றா|கடைசி|சீக்கிர/u
export function resolveReference(
  hint: Observation | undefined,
  words: string | undefined,
  text: string,
  prior: State,
) {
  if (
    !hint?.reference ||
    hint.ambiguous ||
    !['request', 'dates', 'slots'].includes(hint.move ?? '') ||
    hint.goal !== 'delivery' ||
    !hint.cue ||
    !quoted(hint, words) ||
    !choiceWords.test(hint.cue) ||
    !positivePreference(text)
  )
    return
  const ref = hint.reference
  if (ref === 'earlier' || ref === 'later') {
    if (prior.proposal?.kind !== 'reattempt' || !prior.slot || !prior.date) return
    const slot = slots[slots.indexOf(prior.slot) + (ref === 'earlier' ? -1 : 1)]
    if (slot && (!hint.slot || hint.slot === slot)) return { slot }
    return
  }
  if (!prior.offered) return
  const size = prior.offered.kind === 'day' ? prior.offered.days.length : slots.length
  const offsets = { first: 0, second: 1, third: 2, fourth: 3, last: size - 1 }
  const base = offsets[ref]
  // A provider can quote the anchor ("first") or compute the destination
  // ("second"). Resolve one step relative to the displayed list just once.
  const relative =
    /\b(?:just|immediately|right) (before|after) (?:the )?(first|second|third|fourth|last)\b/u.exec(
      text,
    )
  const anchor = relative?.[2] as keyof typeof offsets | undefined
  const index = anchor ? offsets[anchor] + (relative?.[1] === 'after' ? 1 : -1) : base
  if (index < 0 || index >= size) return
  if (prior.offered.kind === 'day') {
    const day = prior.offered.days.at(index)
    if (day) return { day }
  } else {
    const slot = slots.at(index)
    if (slot && (!hint.slot || hint.slot === slot)) return { slot }
  }
}
