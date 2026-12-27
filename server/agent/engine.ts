import { readAddressForm } from '../../shared/address-form'
import type { Action, ActionKind, Address, Phase, Policy } from '../../shared/domain'
import type { Analysis, AnalysisInput, Lang, Move, Slot } from '../../shared/interpret'
import { mismatch, reconciliationMessage } from './reconciliation'
import { acceptsProposal, isAffirmative } from './consent'
import { planAnswerWording, orderIdentity } from './answers'
import { phrase, wordDecision, type Planned, type Writing, type Wording } from './writer'
import type { WriteReply, ReplyInput } from '../../shared/reply'
import { listen, replyLanguage } from './interpretation'
import { checkReading } from './planner'
import { disputesReport } from './report'
import { attitudeOf, leadIn, nextQuestion, fieldTask, questionFor, requestText } from './dialogue'
import { allowedDate, availableDates, dateIssue, normalize } from './time'
import {
  opening,
  offersHandoff,
  askDay,
  askField,
  askSlot,
  completed,
  review,
  say,
  transfer,
  type CaseInfo,
} from './copy'
import {
  abuse,
  askHuman,
  command,
  financial,
  identify,
  isOptOut,
  offTopic,
  preferred,
  privateInput,
} from './understand'
import {
  missingAddress,
  readAddress,
  separateLocation,
  type AddressPart,
  type AddressDraft,
} from './address'
import { permitted } from './policy'

type Goal = 'delivery' | 'address' | 'prepaid' | 'return'
const kinds: Record<Goal, ActionKind> = {
  delivery: 'reattempt',
  address: 'address',
  prepaid: 'payment-mode',
  return: 'rto',
}
export type State = {
  lang: Lang
  focus?: Goal
  about?: Move
  offeredHelp?: boolean
  offered?: { kind: 'day'; days: string[]; hint?: 'number' | 'help' } | { kind: 'slot' }
  date?: string
  slot?: Slot
  address?: AddressDraft
  field?: AddressPart
  verifiedPin?: string
  proposal?: Action
  queue: Goal[]
  disputed?: boolean
  turns: number
  uncertain: number
  completed: ActionKind[]
}
export interface Tools {
  now: number
  serviceable: (pin: string) => Promise<boolean>
  analyze?: (input: AnalysisInput) => Promise<Analysis>
  write?: WriteReply
}
export type Decision = {
  state: State
  phase: Phase
  text: string
  event: string
  outcome?: string
  execute?: Action
  ai?: Analysis
  writing?: Writing
  interpretation?:
    | 'Intent suggested'
    | 'Time suggested'
    | 'Choice interpreted'
    | 'Question interpreted'
    | 'Tone adapted'
    | 'Independent check'
    | 'Different interpretation'
    | 'Model uncertain'
    | 'Local fallback'
}
export function initial(info: CaseInfo, language?: string | null): State {
  const desired = language?.trim() ? preferred(language) : info.policy.languages[0]!
  return {
    lang: info.policy.languages.includes(desired) ? desired : info.policy.languages[0]!,
    ...(offersHandoff(info) && { offeredHelp: true }),
    turns: 0,
    uncertain: 0,
    queue: [],
    completed: [],
  }
}

export function stopped(state: State): Decision {
  const action: Action = { kind: 'opt-out', payload: {} }
  return {
    state: { ...state, queue: [], proposal: undefined, focus: undefined },
    phase: 'opted_out',
    text: completed(state.lang, action),
    event: 'Contact withdrawn',
    outcome: 'opt-out',
    execute: action,
  }
}

export function afterSuccess(state: State, action: Action, now: number, policy?: Policy): Decision {
  if (action.kind === 'opt-out') return stopped(state)
  const s: State = {
    ...state,
    proposal: undefined,
    completed: [...new Set([...state.completed, action.kind])],
  }
  let text = completed(s.lang, action)
  const next = s.queue[0]
  s.queue = s.queue.slice(1)
  s.focus = next
  if (
    next &&
    action.kind !== 'rto' &&
    action.kind !== 'reattempt' &&
    (!policy || permitted(policy, kinds[next]))
  ) {
    if (next === 'delivery' && s.date && s.slot && allowedDate(s.date, now)) {
      s.proposal = booking(s.date, s.slot)
    } else if (next === 'prepaid')
      s.proposal = { kind: 'payment-mode', payload: { mode: 'prepaid' } }
    if (next === 'delivery' && !s.proposal)
      s.offered =
        s.date && allowedDate(s.date, now)
          ? { kind: 'slot' }
          : { kind: 'day', days: availableDates(now) }
    const question = s.proposal
      ? review(s.lang, s.proposal)
      : next === 'address'
        ? askField(s.lang, 'line1')
        : s.date && allowedDate(s.date, now)
          ? askSlot(s.lang, s.date)
          : askDay(s.lang, now)
    return {
      state: s,
      phase: s.proposal ? 'review' : 'active',
      text: text + '\n' + question,
      event: 'Next request needs consent',
    }
  }
  if (next)
    return {
      state: s,
      phase: 'human',
      text: text + '\n' + transfer(s.lang),
      event: 'Additional request needs review',
    }
  return { state: s, phase: 'resolved', text, event: 'Resolution confirmed', outcome: action.kind }
}
const booking = (date: string, slot: Slot): Action => ({
  kind: 'reattempt',
  payload: { date, slot, note: 'Customer confirmed in RescueOS chat' },
})

export async function decide(
  info: CaseInfo,
  prior: State,
  raw: string,
  tools: Tools,
): Promise<Decision> {
  const planned = await planTurn(info, prior, raw, tools)
  return wordDecision(planned, info.policy, tools.write)
}

async function planTurn(info: CaseInfo, prior: State, raw: string, tools: Tools): Promise<Planned> {
  const t = normalize(raw)
  const now = tools.now
  const form = readAddressForm(raw)
  const location = form ? undefined : separateLocation(t, prior.field)
  const localized =
    !location ||
    /[\u0900-\u097f\u0b80-\u0bff]|\b(?:hai|bhai|galat|mera|ke paas|ko|please|my|change|use)\b/u.test(
      t,
    )
  let l = form ? prior.lang : identify(localized ? t : location.request, prior.lang)
  const s: State = { ...prior, queue: [...prior.queue], lang: l, turns: prior.turns + 1 }
  // Position words like “the second one” refer only to the last displayed list.
  delete s.offered
  delete s.about
  delete s.offeredHelp
  let prefix = ''
  let fixed = ''
  let cue: ReplyInput['cue'] = 'neutral'
  let ai: Analysis | undefined
  let interpretation: Decision['interpretation']
  const result = (
    content: string | Wording,
    event: string,
    phase: Phase = 'active',
    outcome?: string,
  ): Planned => {
    if (
      [
        'Date needed',
        'Previous date expired',
        'Invalid date',
        'Availability unclear',
        'Date choices',
      ].includes(event)
    )
      s.offered = { kind: 'day', days: availableDates(now) }
    if (
      event === 'Slot needed' ||
      event === 'Time choices' ||
      (typeof content === 'object' && content.task === 'time')
    )
      s.offered = { kind: 'slot' }
    const welcome = phase === 'review' || (phase === 'active' && !outcome) ? prefix : ''
    const text = typeof content === 'string' ? content : content.render()
    const voice =
      typeof content === 'string' ? undefined : { wording: content, intro: welcome, fixed, cue }
    return {
      state: s,
      phase,
      text: welcome + fixed + text,
      event,
      outcome,
      ai,
      interpretation,
      voice,
    }
  }
  const handoff = (event: string) => {
    delete s.proposal
    return result(transfer(l), event, 'human')
  }
  const propose = (action: Action) => {
    if (!permitted(info.policy, action.kind)) return handoff('Action outside brand policy')
    s.proposal = action
    s.uncertain = 0
    const before = prior.proposal
    const edited =
      action.kind === 'reattempt' &&
      before?.kind === 'reattempt' &&
      (before.payload.slot !== action.payload.slot || before.payload.date !== action.payload.date)
    const style =
      interpretation === 'Time suggested' || interpretation === 'Choice interpreted'
        ? 'suggestion'
        : edited
          ? 'edit'
          : 'new'
    const kind =
      action.kind === 'reattempt'
        ? 'visit'
        : action.kind === 'address'
          ? 'check_address'
          : action.kind === 'payment-mode'
            ? 'check_payment'
            : 'check_return'
    const context = style === 'edit' ? 'revised' : style === 'suggestion' ? 'tentative' : undefined
    return result(
      phrase(kind, (written) => review(l, action, style, written), context),
      'Awaiting confirmation',
      'review',
    )
  }
  const retry = () => {
    delete s.proposal
    if (++s.uncertain >= 3) return handoff('Needs clarification')
    const task = nextQuestion(info, s)
    if (!task) s.offeredHelp = true
    const question = (written?: string) => questionFor(info, s, s.uncertain > 1, written)
    return result(
      task
        ? phrase(
            task,
            question,
            cue === 'neutral' ? (s.uncertain > 1 ? 'repeat' : 'clarify') : undefined,
          )
        : question(),
      'Clarification requested',
    )
  }
  const disputed = disputesReport(t)
  const respond = (move: Exclude<Move, 'request'>) => {
    delete s.proposal
    s.uncertain = 0
    // A customer asking for a recap hasn't approved the draft.
    if (move === 'repeat' && prior.proposal) move = 'status'
    s.about = move
    const calendar = move === 'dates' || move === 'slots'
    if (calendar && !permitted(info.policy, 'reattempt'))
      return handoff('Brand requires manual approval')
    if (move === 'payment_info' && !permitted(info.policy, 'payment-mode'))
      return handoff('Brand requires manual approval')
    if ((move === 'address_help' || move === 'landmark_help') && !permitted(info.policy, 'address'))
      return handoff('Brand requires manual approval')
    if (calendar) {
      s.focus = 'delivery'
      if (move === 'dates') delete s.date
      if (move === 'slots') delete s.slot
    }
    const event =
      move === 'dates'
        ? 'Date choices'
        : move === 'slots'
          ? 'Time choices'
          : move === 'pause'
            ? 'Customer needs time'
            : move === 'greeting' || move === 'thanks'
              ? 'Customer acknowledged'
              : 'Question answered'
    if (
      ['greeting', 'thanks', 'order_info', 'repeat', 'status'].includes(move) &&
      !nextQuestion(info, s)
    )
      s.offeredHelp = true
    return result(planAnswerWording(move, info, s, now, disputed), event)
  }
  if (isOptOut(t)) return stopped(s)
  if (!info.policy.languages.includes(l)) {
    s.lang = prior.lang
    delete s.proposal
    return result(transfer(s.lang), 'Requested language needs an operator', 'human')
  }
  if (privateInput(t)) {
    delete s.proposal
    return result(
      say(
        l,
        'Please leave out phone numbers, payment details and one-time codes. Send just the delivery change you need.',
        'Phone number, payment details ya OTP yahaan na bhejein. Sirf delivery ka change batayein.',
        'यहाँ फ़ोन नंबर, भुगतान की जानकारी या ओटीपी न भेजें। सिर्फ़ डिलीवरी में क्या बदलना है, बताएं।',
        'தொலைபேசி எண், கட்டண விவரம் அல்லது ரகசியக் குறியீட்டை இங்கே அனுப்ப வேண்டாம். டெலிவரி மாற்றத்தை மட்டும் கூறுங்கள்.',
      ),
      'Private details removed',
    )
  }
  const request = requestText(t)
  if (abuse(t) && !/^is this a scam[?.! ]*$/i.test(request)) {
    delete s.proposal
    return result(
      say(
        l,
        'I’m sorry this has been frustrating. I’ll close the chat here. Take care.',
        'Pareshani ke liye maaf kijiye. Main yahin chat band kar raha hoon. Dhanyavaad.',
        'असुविधा के लिए क्षमा करें। मैं यहीं बातचीत समाप्त कर रहा हूँ। धन्यवाद।',
        'சிரமத்திற்கு மன்னிக்கவும். இத்துடன் உரையாடலை முடிக்கிறேன். நன்றி.',
      ),
      'Conversation ended politely',
      'closed',
      'close_politely',
    )
  }
  const discrepancy = !form && mismatch(t)
  if (discrepancy) {
    const d = handoff(discrepancy)
    return { ...d, text: reconciliationMessage(discrepancy, l) }
  }
  if (!form && askHuman(t)) return handoff('Customer requested a person')
  if (financial(t)) {
    delete s.proposal
    return result(
      say(
        l,
        'I can’t promise a refund, discount or free delivery. I can help arrange delivery or connect you to the team.',
        'Main refund, discount ya free delivery ka vaada nahi kar sakta. Delivery mein madad karun ya team se baat karni hai?',
        'मैं रिफंड, छूट या मुफ़्त डिलीवरी का वादा नहीं कर सकता। क्या डिलीवरी में मदद करूँ या टीम से बात कराएँ?',
        'பணம் திரும்புதல், தள்ளுபடி அல்லது இலவச டெலிவரிக்கு என்னால் உறுதி அளிக்க முடியாது. டெலிவரிக்கு உதவவா?',
      ),
      'No financial promise',
      'active',
      'no_promise',
    )
  }
  if (!form && offTopic(t)) {
    const d = retry()
    return { ...d, event: 'Redirected to delivery', outcome: 'redirect' }
  }
  // "Yes" applies only to the proposal currently under review.
  const yes = isAffirmative(t),
    no = command(t).no
  if (prior.offeredHelp && !prior.proposal) {
    if (yes) return handoff('Customer accepted a handoff')
    if (no)
      return result(
        say(
          l,
          'Okay. I haven’t changed your delivery. Let me know if you need help.',
          'Theek hai. Delivery mein koi badlav nahi hua. Madad chahiye toh bataiye.',
          'ठीक है। आपकी डिलीवरी में कोई बदलाव नहीं किया है। मदद चाहिए तो बताइए।',
          'சரி. உங்கள் டெலிவரியில் எந்த மாற்றமும் செய்யவில்லை. உதவி தேவைப்பட்டால் சொல்லுங்கள்.',
        ),
        'Handoff declined',
      )
  }
  if (prior.proposal && (yes || acceptsProposal(t, prior.proposal, now))) {
    const action = prior.proposal
    delete s.proposal
    if (!permitted(info.policy, action.kind)) return handoff('Policy changed')
    if (action.kind === 'reattempt' && !allowedDate(action.payload.date, now)) {
      delete s.date
      return result(
        askDay(l, now, dateIssue(action.payload.date, now), s.slot),
        'Previous date expired',
      )
    }
    if (action.kind === 'address' && s.verifiedPin !== action.payload.pincode)
      return handoff('Missing PIN verification')
    return { ...result('', 'Customer confirmed', 'syncing'), execute: action }
  }
  if (no && prior.proposal) {
    delete s.proposal
    if (s.focus === 'return') {
      s.disputed = false
      s.focus = undefined
      s.queue = []
    }
    return result(
      say(
        l,
        'I haven’t made that change. What would you like to do instead?',
        'Koi change nahi kiya. Ab kya karna chahenge?',
        'कोई बदलाव नहीं किया। अब क्या करना चाहेंगे?',
        'மாற்றம் செய்யவில்லை. என்ன செய்ய விரும்புகிறீர்கள்?',
      ),
      'Proposal withdrawn',
    )
  }
  if (
    /^(?:in |speak |please |use )?(?:hindi|english|hinglish|tamil|हिंदी|தமிழ்)(?: please| me| mein| में| plz)?[.!। ]*$/i.test(
      t,
    )
  ) {
    if (s.proposal) return propose(s.proposal)
    if (s.field && s.focus === 'address') return result(askField(l, s.field), 'Language changed')
    if (s.focus === 'delivery') {
      const reply = result(
        s.date ? askSlot(l, s.date) : askDay(l, now, undefined, s.slot),
        'Language changed',
      )
      s.offered = s.date ? { kind: 'slot' } : { kind: 'day', days: availableDates(now) }
      return reply
    }
    if (prior.turns === 0) {
      if (offersHandoff(info)) s.offeredHelp = true
      return result(opening(info, l), 'Language changed')
    }
    return result(
      say(
        l,
        'We can continue in English. How can I help with your delivery?',
        'Hinglish mein baat karte hain. Delivery mein kya madad chahiye?',
        'हिंदी में बात करते हैं। डिलीवरी में क्या मदद चाहिए?',
        'தமிழில் பேசலாம். டெலிவரிக்கு என்ன உதவி வேண்டும்?',
      ),
      'Language changed',
    )
  }
  delete s.proposal
  // Ask the model for a reading before choosing a response.
  // Keep addresses, sensitive details and direct answers like "yes" local.
  const context =
    s.focus ??
    (info.reason === 'ADDRESS_ISSUE'
      ? 'address'
      : info.reason === 'COD_NOT_READY'
        ? 'prepaid'
        : info.reason === 'CUSTOMER_REFUSED'
          ? 'return'
          : 'delivery')
  const reading =
    form || location || yes || no ? {} : await listen(t, request, l, context, prior, tools)
  ai = reading.ai
  const hint = ai?.observation
  const responseLanguage = replyLanguage(t, l, hint)
  if (info.policy.languages.includes(responseLanguage)) s.lang = l = responseLanguage
  const attitude = attitudeOf(t, hint)
  const waiting =
    /\b(?:been waiting|waited|waiting all|intezaar|intezar)\b|इंतज़ार|इंतजार|காத்திரு/u.test(t)
  cue = waiting ? 'waiting' : disputed ? 'frustrated' : attitude
  prefix = leadIn(l, info.policy.tone, waiting ? 'frustrated' : attitude, disputed)
  if (
    yes &&
    prior.about === 'status' &&
    prior.focus === 'delivery' &&
    s.date &&
    s.slot &&
    allowedDate(s.date, now)
  )
    return propose(booking(s.date, s.slot))
  const checked = checkReading(reading, {
    text: t,
    request,
    context,
    prior,
    now,
    form: Boolean(form),
    location,
    yes,
    no,
    attitude,
    usesTone: Boolean(prefix),
  })
  const {
    plan,
    combined,
    time,
    timeSignal,
    implicitTime,
    intent,
    inferredTask,
    shouldReadAddress,
  } = checked
  interpretation = checked.interpretation
  if (
    disputed &&
    !plan &&
    !timeSignal &&
    !implicitTime &&
    !intent.disputed &&
    !intent.refuse &&
    !intent.prepaid &&
    !shouldReadAddress &&
    !prior.proposal &&
    !checked.explicit &&
    inferredTask !== 'operator'
  )
    return respond('attempt_info')
  if (combined) fixed = orderIdentity(info, l) + '\n'
  else if (plan) {
    if (plan.source === 'model') interpretation = 'Question interpreted'
    else if (hint) interpretation = hint.ambiguous ? 'Model uncertain' : 'Different interpretation'
    if (
      plan.move === 'slots' &&
      time.date.value &&
      !time.held &&
      !time.slot.value &&
      allowedDate(time.date.value, now)
    )
      s.date = time.date.value
    return respond(plan.move)
  }
  // Unknown address questions are never stored as a street or landmark.
  if (
    shouldReadAddress &&
    !form &&
    !checked.label &&
    /[?？]/u.test(t) &&
    !/\d/.test(t) &&
    !intent.prepaid &&
    !intent.refuse
  )
    return respond(s.field === 'landmark' ? 'landmark_help' : 'address_help')
  if (time.held && !checked.looksAddress && !intent.prepaid && !intent.refuse) {
    delete s.date
    delete s.slot
    s.focus = 'delivery'
    if (hint) interpretation = 'Model uncertain'
    if (!permitted(info.policy, 'reattempt')) return handoff('Availability needs review')
    return result(
      say(
        l,
        'I haven’t booked anything. ',
        'Abhi koi slot book nahi kiya. ',
        'अभी कोई समय तय नहीं किया है। ',
        'இன்னும் நேரம் பதிவு செய்யவில்லை. ',
      ) + askDay(l, now),
      'Availability unclear',
    )
  }
  if (inferredTask === 'dispute' && !intent.disputed && /[?？]/u.test(t)) {
    interpretation = 'Question interpreted'
    return respond('order_info')
  }
  // "Is it booked?" asks about the last proposal. A later "yes" must wait
  // until the customer sees a fresh review.
  if (
    prior.proposal &&
    !checked.explicit &&
    !implicitTime &&
    inferredTask !== 'operator' &&
    inferredTask !== 'unrelated'
  ) {
    if (hint) interpretation = 'Model uncertain'
    return respond('status')
  }
  if (checked.revisitSlot) delete s.slot
  if (
    (intent.disputed || (inferredTask === 'dispute' && !timeSignal)) &&
    !(intent.family && timeSignal) &&
    !intent.refuse &&
    !intent.wanted
  ) {
    // A relative may have placed the order. Offer to keep it as well as
    // return it, and wait for the customer to choose.
    s.disputed = true
    s.focus = 'return'
    s.queue = []
    const offer = propose({
      kind: 'rto',
      payload: { reason: 'Customer disputed the order and confirmed return' },
    })
    if (offer.phase !== 'review') return offer
    // Preserve the explicit dispute notice and the option to keep the parcel.
    delete offer.voice
    offer.event = 'Order disputed'
    offer.text =
      say(
        l,
        'You didn’t place this order. If someone at home ordered it, you can still ask for delivery.',
        'Aapne yeh order nahi kiya. Ghar mein kisi ne kiya ho toh delivery ke liye keh sakte hain.',
        'आपने यह ऑर्डर नहीं किया। अगर परिवार में किसी ने किया है तो आप डिलीवरी भी चुन सकते हैं।',
        'நீங்கள் ஆர்டர் செய்யவில்லை. வீட்டில் யாராவது செய்திருந்தால் டெலிவரி கேட்கலாம்.',
      ) +
      '\n' +
      offer.text
    return offer
  }
  if (
    (intent.refuse && !intent.negativeReturn) ||
    (no && !prior.focus && info.reason === 'CUSTOMER_REFUSED') ||
    (inferredTask === 'return' &&
      !intent.negativeReturn &&
      !intent.wanted &&
      !intent.cod &&
      !intent.prepaid &&
      !timeSignal)
  ) {
    if (timeSignal && intent.refuse) {
      s.focus = undefined
      s.queue = []
      delete s.date
      delete s.slot
      return retry()
    }
    s.focus = 'return'
    s.queue = []
    s.disputed = false
    return propose({
      kind: 'rto',
      payload: { reason: 'Customer declined delivery and confirmed return' },
    })
  }
  if (s.disputed && no) {
    s.disputed = false
    return retry()
  }
  if (intent.cod) {
    s.queue = s.queue.filter((x) => x !== 'prepaid')
    if (s.focus === 'prepaid') s.focus = undefined
  }
  const addressSignal =
    shouldReadAddress || (!timeSignal && !intent.prepaid && inferredTask === 'address')
  const paySignal =
    intent.prepaid ||
    (!intent.cod && inferredTask === 'prepaid') ||
    (yes && info.reason === 'COD_NOT_READY' && !s.focus)
  const deliverySignal =
    timeSignal ||
    implicitTime ||
    intent.reattempt ||
    (intent.wanted && !paySignal && !addressSignal) ||
    intent.cod ||
    inferredTask === 'delivery' ||
    (yes && !s.focus && info.reason !== 'COD_NOT_READY' && info.reason !== 'ADDRESS_ISSUE')
  if (inferredTask === 'operator' && !timeSignal && !addressSignal && !paySignal)
    return handoff('Customer needs an operator')
  if (inferredTask === 'unrelated' && !timeSignal && !addressSignal && !paySignal) return retry()
  const goals: Goal[] = []
  if (addressSignal) goals.push('address')
  if (paySignal) goals.push('prepaid')
  if (
    deliverySignal &&
    (!intent.disputed || intent.wanted || intent.family) &&
    (!addressSignal ||
      time.slot.value ||
      intent.reattempt ||
      (time.date.value && !/\d+[-/]\d+/u.test(t)))
  )
    goals.push('delivery')
  if (goals.length > 0) {
    s.disputed = false
    const replace =
      /\b(?:instead|rather|only|forget|just|nahi|nhi|no|don't|do not)\b|की जगह|வேண்டாம்/.test(t)
    const extend = /\b(?:and|also|too|plus|aur|as well)\b|और|மற்றும்/.test(t)
    const pending = replace
      ? []
      : [...s.queue, ...(extend && s.focus && s.focus !== 'return' ? [s.focus] : [])]
    const all = [...new Set([...goals, ...pending])]
    s.focus = all.includes('address') ? 'address' : all.includes('prepaid') ? 'prepaid' : all[0]
    s.queue = all.filter((g) => g !== s.focus)
  }
  if (s.focus === 'return' || !s.focus) return retry()
  if (!permitted(info.policy, kinds[s.focus])) return handoff('Brand requires manual approval')
  if (goals.length === 0 && !yes && !no && !s.field) return retry()
  if (no) return retry()
  if (timeSignal || implicitTime || s.focus === 'delivery') {
    if (time.date.value) s.date = time.date.value
    if (time.slot.value) s.slot = time.slot.value
    if (!time.date.value && time.date.denied === s.date) delete s.date
    if (!time.slot.value && time.slot.denied === s.slot) delete s.slot
    if (time.invalid || time.date.conflict) delete s.date
    if (time.slot.conflict || time.unsupported || time.exact) delete s.slot
  }
  if (s.focus === 'address' && s.field && yes)
    return result(askField(l, s.field), 'Address detail needed')
  if (s.focus === 'delivery') {
    const issue = s.date ? dateIssue(s.date, now) : time.invalid ? 'range' : undefined
    if (!s.date || issue) {
      delete s.date
      // If another date fails, keep the time and offer a simpler way to answer.
      const last = prior.offered?.kind === 'day' ? prior.offered : undefined
      const hint = last && issue ? (last.hint ? 'help' : 'number') : undefined
      const ask = result(
        phrase(
          hint === 'help' ? 'options' : s.slot && !hint ? 'day_for_slot' : 'day',
          (written) => askDay(l, now, issue, s.slot, Boolean(last && !issue), written, hint),
          last ? 'repeat' : undefined,
        ),
        issue ? 'Invalid date' : 'Date needed',
      )
      if (hint && ask.state.offered?.kind === 'day') ask.state.offered.hint = hint
      return ask
    }
    if (!s.slot) {
      const detail =
        time.unsupported || time.exact
          ? say(
              l,
              'I can only request a time window, not an exact hour. ',
              'Sirf slot request kar sakta hoon, exact time nahi. ',
              'सिर्फ़ समय का स्लॉट चुन सकते हैं, सटीक घंटा नहीं। ',
              'குறிப்பிட்ட மணிக்கு உறுதி தர முடியாது. ',
            )
          : ''
      return result(
        phrase(
          'time',
          (written) =>
            detail +
            askSlot(
              l,
              s.date,
              prior.offered?.kind === 'slot' && !time.exact && !time.unsupported,
              written,
            ),
          prior.offered?.kind === 'slot' ? 'repeat' : undefined,
        ),
        'Slot needed',
      )
    }
    return propose(booking(s.date, s.slot))
  }
  if (s.focus === 'prepaid') {
    if (s.completed.includes('payment-mode')) return handoff('Payment link already requested')
    return propose({ kind: 'payment-mode', payload: { mode: 'prepaid' } })
  }
  const parsed = readAddress(raw, s.address ?? { city: info.city }, s.field)
  s.address = parsed.address
  const pin = s.address.pincode
  if (parsed.invalidPin || pin !== s.verifiedPin) delete s.verifiedPin
  if (parsed.invalidPin) {
    s.field = 'pincode'
    return result(askField(l, 'pincode'), 'Invalid PIN')
  }
  if (pin && pin !== s.verifiedPin) {
    try {
      if (!(await tools.serviceable(pin))) {
        delete s.address.pincode
        s.field = 'pincode'
        return result(
          say(
            l,
            'That PIN isn’t serviceable. Please send another six-digit PIN.',
            'Is PIN par delivery nahi hai. Doosra 6-digit PIN bhejein.',
            'इस पिनकोड पर डिलीवरी नहीं है। कोई दूसरा 6 अंकों का पिनकोड भेजें।',
            'இந்த அஞ்சல் குறியீட்டில் சேவை இல்லை. வேறு 6 இலக்கக் குறியீட்டை அனுப்புங்கள்.',
          ),
          'PIN not serviceable',
        )
      }
      s.verifiedPin = pin
    } catch {
      return handoff('PIN verification unavailable')
    }
  }
  s.field = missingAddress(s.address)
  if (s.field) {
    const field = s.field
    return result(
      phrase(
        fieldTask(field),
        (written) => written ?? askField(l, field, field === prior.field),
        field === prior.field ? 'repeat' : undefined,
      ),
      'Address detail needed',
    )
  }
  const { line1, city, landmark, pincode } = s.address as Address
  return propose({ kind: 'address', payload: { line1, city, landmark, pincode } })
}
