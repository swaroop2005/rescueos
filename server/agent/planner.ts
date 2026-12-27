import type { AnalysisInput, Attitude } from '../../shared/interpret'
import type { State, Decision } from './engine'
import type { separateLocation } from './address'
import { describesTime, position, supportedCue } from './dialogue'
import { interests } from './understand'
import { businessDate, mentionsWindow, readTime } from './time'
import { answerPlan, resolveReference, type Reading } from './interpretation'

// Check the model's suggestion against the chat. The planner can propose
// a change, but only the customer can approve it.
type Turn = {
  text: string
  request: string
  context: AnalysisInput['context']
  prior: State
  now: number
  form: boolean
  location: ReturnType<typeof separateLocation>
  yes: boolean
  no: boolean
  attitude: Attitude
  usesTone: boolean
}
function factsFor(
  reading: Reading,
  { text: t, request, context, prior, now, form, location, yes, no }: Turn,
) {
  const hint = reading.ai?.observation
  const evidence = reading.words
  const direct = interests(form ? 'address' : t)
  const label = location && !direct.refuse && !direct.disputed
  const intent = label ? { ...interests(location.request), address: true } : direct
  const scheduling =
    !form &&
    !label &&
    !intent.address &&
    !prior.field &&
    (context === 'delivery' ||
      intent.reattempt ||
      (context !== 'address' &&
        (mentionsWindow(t) || describesTime(t) || (hint?.goal === 'delivery' && !hint.ambiguous))))
  const time = readTime(form ? '' : label ? location.request : request, now, scheduling)
  const reference =
    scheduling &&
    !time.held &&
    !time.invalid &&
    !time.date.conflict &&
    !time.slot.conflict &&
    !time.date.denied &&
    !time.slot.denied &&
    !time.date.value &&
    !time.slot.value &&
    !time.exact &&
    !time.unsupported
      ? resolveReference(hint, evidence, t, prior)
      : undefined
  const explicitPosition = scheduling ? position(request, prior.offered) : undefined
  const picked = explicitPosition ?? reference
  if (picked?.day) time.date.value = picked.day
  if (picked?.slot) time.slot.value = picked.slot
  const timeSignal =
    !time.held &&
    Boolean(
      time.date.value ||
      time.implicit ||
      time.slot.value ||
      time.date.denied ||
      time.slot.denied ||
      time.date.conflict ||
      time.slot.conflict ||
      time.invalid ||
      time.unsupported ||
      time.exact,
    )
  const looksAddress =
    intent.address || /(?:\b\d{5,6}\b|\bnear\b|\b[a-z]-\d+|के पास|அருகில்)/iu.test(t)
  const shouldReadAddress =
    looksAddress ||
    (!timeSignal &&
      !intent.refuse &&
      !intent.prepaid &&
      !intent.disputed &&
      !intent.wanted &&
      context === 'address' &&
      !yes &&
      !no)
  const grounded = scheduling && !shouldReadAddress && !time.held && supportedCue(hint, evidence, t)
  return {
    intent,
    time,
    timeSignal,
    scheduling,
    reference,
    explicitPosition,
    picked,
    grounded,
    label,
    looksAddress,
    shouldReadAddress,
  }
}
// "Can I pay online?" can express a preference. "Is it safe to pay online?"
// only asks for information. Check the customer's own words in either case.
function proposesMethod(text: string) {
  const abstract =
    /\b(?:what|how|why|safe|secure|security|risk|explain|mean|if|would happen|kaise|matlab|agar)\b|अगर|कैसे|क्यों|सुरक्षित|எப்படி|என்ன|என்றால்|பாதுகாப்பு/u
  const personal =
    /\b(?:(?:can|could|shall|may|do) (?:i|we)|(?:i|we) (?:would like|want|prefer|can|will)|i'd (?:like|prefer)|instead|kar (?:sakt\w*|lu|loon)|karung[ai])\b|कर सक|करूँ|कर दूँ|लूँ|லாமா|விரும்புகிற|செய்கிறேன்/u
  return !abstract.test(text) && personal.test(text)
}

export function checkReading(reading: Reading, turn: Turn) {
  const { text: t, request, context, prior, now, form, yes, no, attitude, usesTone } = turn
  const hint = reading.ai?.observation
  const facts = factsFor(reading, turn)
  const {
    intent,
    time,
    timeSignal,
    scheduling,
    reference,
    explicitPosition,
    picked,
    grounded,
    shouldReadAddress,
  } = facts
  let interpretation: Decision['interpretation'] = reading.unavailable
    ? 'Local fallback'
    : undefined
  // The model can label both "Which slots?" and "Evening, please" as slots.
  // If the customer picked a time, keep it instead of showing the menu again.
  const preference = Boolean(
    picked ||
    grounded ||
    (time.implicit && hint?.move === 'slots' && hint.slot) ||
    (intent.prepaid && !intent.cod && !intent.refuse && !time.held && proposesMethod(request)),
  )
  const plan =
    form || yes || no || preference
      ? undefined
      : answerPlan(request, prior.field, hint, {
          privateAddress: Boolean(shouldReadAddress || context === 'address' || prior.field),
          instruction:
            intent.refuse ||
            intent.prepaid ||
            intent.wanted ||
            intent.cod ||
            intent.disputed ||
            intent.negativeReturn,
          schedule: timeSignal || Boolean(picked),
          direct: Boolean(
            time.slot.value ||
            time.date.value ||
            time.date.conflict ||
            time.slot.conflict ||
            time.invalid ||
            intent.disputed ||
            intent.reattempt ||
            intent.negativeReturn ||
            intent.cod ||
            picked ||
            /\b(?:send|book|switch|change|confirm|schedule|arrange|bhejo|chahiye)\b|भेजिए|कर दो|அனுப்புங்கள்/u.test(
              request,
            ),
          ),
        })
  // A question followed by a separate scheduling instruction can be
  // answered without losing the customer's day or asking for it twice.
  const combined =
    (plan?.move === 'order_info' || hint?.move === 'order_info') &&
    !shouldReadAddress &&
    timeSignal &&
    (time.date.value || time.slot.value) &&
    /[?？.!।]\s*\S/u.test(request) &&
    !intent.refuse &&
    !intent.prepaid

  // Cross-check the plan with locally extracted facts. An explicit choice wins.
  const explicit =
    timeSignal ||
    intent.prepaid ||
    intent.cod ||
    intent.refuse ||
    intent.wanted ||
    intent.disputed ||
    shouldReadAddress ||
    yes ||
    no
  const inferredTask =
    !explicit && hint && !hint.ambiguous && (!hint.move || hint.move === 'request')
      ? hint.goal
      : undefined

  const implicitTime =
    time.implicit || grounded || (scheduling && !shouldReadAddress && describesTime(t))
  const requestedDay = time.date.value ?? (implicitTime ? prior.date : undefined)
  const differentDay =
    requestedDay && hint?.day != null && businessDate(now, hint.day) !== requestedDay
  // Show the operator how the model helped. Keep the customer's choice
  // when the model suggests something different.
  if (hint) {
    const primary = intent.refuse
      ? 'return'
      : intent.prepaid
        ? 'prepaid'
        : intent.disputed && !intent.wanted && !intent.family
          ? 'dispute'
          : 'delivery'
    const disagrees =
      (hint.move && hint.move !== 'request') ||
      primary !== hint.goal ||
      differentDay ||
      (time.slot.value && hint.slot && time.slot.value !== hint.slot)
    interpretation =
      hint.ambiguous || hint.goal === 'unsure'
        ? 'Model uncertain'
        : !explicit
          ? 'Intent suggested'
          : disagrees
            ? 'Different interpretation'
            : 'Independent check'
  }
  if (
    interpretation === 'Independent check' &&
    usesTone &&
    hint?.attitude === attitude &&
    attitude !== 'neutral'
  )
    interpretation = 'Tone adapted'
  if (combined && hint?.move === 'order_info') interpretation = 'Question interpreted'
  if (reference && !explicitPosition) interpretation = 'Choice interpreted'

  // "After work" can suggest a new slot for review. If the time is unclear,
  // ask again so the old slot doesn't carry over.
  const revisitSlot = Boolean(
    implicitTime &&
    !time.slot.value &&
    !time.slot.denied &&
    !time.slot.conflict &&
    !time.exact &&
    !time.unsupported &&
    !time.invalid &&
    !time.date.conflict,
  )
  if (revisitSlot) {
    if (
      (time.implicit || grounded) &&
      hint?.goal === 'delivery' &&
      (!hint.move || hint.move === 'request' || hint.move === 'slots') &&
      !hint.ambiguous &&
      hint.slot &&
      !differentDay
    ) {
      time.slot.value = hint.slot
      interpretation = 'Time suggested'
    }
  }

  return {
    ...facts,
    plan,
    combined,
    explicit,
    inferredTask,
    implicitTime,
    revisitSlot,
    interpretation,
  }
}
