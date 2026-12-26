import { readAddressForm } from '../../shared/address-form'
import type { Action, ActionKind, Address, Phase, Policy } from '../../shared/domain'
import type { Analysis, AnalysisInput, Lang, Slot } from '../../shared/interpret'
import { mismatch, reconciliationMessage } from './reconciliation'
import { acceptsProposal, isAffirmative } from './consent'
import { allowedDate, businessDate, dateIssue, normalize, readTime } from './time'
import {
  opening,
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
  interests,
  isOptOut,
  modelInput,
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
}
export type Decision = {
  state: State
  phase: Phase
  text: string
  event: string
  outcome?: string
  execute?: Action
  ai?: Analysis
  interpretation?:
    | 'Intent suggested'
    | 'Time suggested'
    | 'Independent check'
    | 'Different interpretation'
    | 'Model uncertain'
    | 'Local fallback'
}
export function initial(info: CaseInfo, language?: string | null): State {
  const desired = preferred(language)
  return {
    lang: info.policy.languages.includes(desired) ? desired : info.policy.languages[0]!,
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
    const question = s.proposal
      ? review(s.lang, s.proposal)
      : next === 'address'
        ? askField(s.lang, 'line1')
        : s.date && allowedDate(s.date, now)
          ? askSlot(s.lang)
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
  const t = normalize(raw)
  const now = tools.now
  const form = readAddressForm(raw)
  const location = form ? undefined : separateLocation(t, prior.field)
  const localized =
    !location ||
    /[\u0900-\u097f\u0b80-\u0bff]|\b(?:hai|bhai|galat|mera|ke paas|ko|please|my|change|use)\b/u.test(
      t,
    )
  const l = form ? prior.lang : identify(localized ? t : location.request, prior.lang)
  const s: State = { ...prior, queue: [...prior.queue], lang: l, turns: prior.turns + 1 }
  let ai: Analysis | undefined
  let interpretation: Decision['interpretation']
  const result = (
    text: string,
    event: string,
    phase: Phase = 'active',
    outcome?: string,
  ): Decision => ({ state: s, phase, text, event, outcome, ai, interpretation })
  const handoff = (event: string) => {
    delete s.proposal
    return result(transfer(l), event, 'human')
  }
  const propose = (action: Action) => {
    if (!permitted(info.policy, action.kind)) return handoff('Action outside brand policy')
    s.proposal = action
    s.uncertain = 0
    return result(review(l, action), 'Awaiting confirmation', 'review')
  }
  const retry = () => {
    delete s.proposal
    if (++s.uncertain >= 3) return handoff('Needs clarification')
    return result(
      say(
        l,
        'I can help with this delivery. Would you like another attempt, an address change, online payment, a return or a person?',
        'Main delivery mein madad kar sakta hoon. Dobara delivery, address change, online payment, return ya team se baat?',
        'मैं डिलीवरी में मदद कर सकता हूँ। दोबारा डिलीवरी, पता बदलना, ऑनलाइन भुगतान, वापसी या किसी से बात करना चाहेंगे?',
        'டெலிவரிக்கு உதவ முடியும். மீண்டும் வரவா, முகவரி மாற்றமா, ஆன்லைன் கட்டணமா, திருப்பி அனுப்பவா அல்லது உதவியாளர் வேண்டுமா?',
      ),
      'Clarification requested',
    )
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
  if (abuse(t)) {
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
  // A bare confirmation has authority only while the current version is on screen.
  const yes = isAffirmative(t),
    no = command(t).no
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
    if (s.focus === 'delivery')
      return result(s.date ? askSlot(l) : askDay(l, now), 'Language changed')
    if (prior.turns === 0) return result(opening(info, l), 'Language changed')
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
  const direct = interests(form ? 'address' : t)
  const label = location && !direct.refuse && !direct.disputed
  const intent = label ? { ...interests(location.request), address: true } : direct
  const context =
    s.focus ??
    (info.reason === 'ADDRESS_ISSUE'
      ? 'address'
      : info.reason === 'COD_NOT_READY'
        ? 'prepaid'
        : info.reason === 'CUSTOMER_REFUSED'
          ? 'unknown'
          : 'delivery')
  const scheduling =
    !form && !label && !intent.address && !s.field && (context === 'delivery' || intent.reattempt)
  const time = readTime(form ? '' : label ? location.request : t, now, scheduling)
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
  if (time.held && !looksAddress && !intent.prepaid && !intent.refuse) {
    delete s.date
    delete s.slot
    s.focus = 'delivery'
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
  if (!shouldReadAddress && !yes && !no && tools.analyze) {
    const input = modelInput(time.calendar?.words ?? t, l, context)
    if (input && time.calendar) input.dayOffset = time.calendar.dayOffset
    if (input) {
      ai = await tools.analyze(input).catch(() => undefined)
      if (!ai) interpretation = 'Local fallback'
    }
  }
  // A model suggestion can disambiguate intent, but never supply ungrounded
  // dates, override a direct request or create consent for an additional action.
  const hint = ai?.observation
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
  const guess = !explicit && hint && !hint.ambiguous ? hint.goal : undefined
  // Record the *kind* of model intervention for handover. A mismatched
  // suggestion never replaces the customer's extracted selection.
  if (hint) {
    const primary = intent.refuse
      ? 'return'
      : intent.prepaid
        ? 'prepaid'
        : intent.disputed && !intent.wanted && !intent.family
          ? 'dispute'
          : 'delivery'
    const disagrees =
      primary !== hint.goal ||
      (time.date.value && hint.day != null && businessDate(now, hint.day) !== time.date.value) ||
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
  // "After work" can invite a suggested window, never an automatic booking.
  // An unclear suggestion must not silently retain an earlier slot.
  if (
    time.implicit &&
    !time.slot.value &&
    !time.slot.denied &&
    !time.slot.conflict &&
    !time.exact &&
    !time.unsupported &&
    !time.invalid &&
    !time.date.conflict
  ) {
    delete s.slot
    const requestedDay = time.date.value ?? s.date
    if (
      hint?.goal === 'delivery' &&
      !hint.ambiguous &&
      hint.slot &&
      (!requestedDay || hint.day === null || businessDate(now, hint.day) === requestedDay) &&
      (!time.afterLunch || hint.slot === 'afternoon')
    ) {
      time.slot.value = hint.slot
      interpretation = 'Time suggested'
    } else if (time.afterLunch) time.slot.value = 'afternoon'
  }
  if (
    (intent.disputed || (guess === 'dispute' && !timeSignal)) &&
    !(intent.family && timeSignal) &&
    !intent.refuse &&
    !intent.wanted
  ) {
    // The customer may still want a family member's order. Make return a
    // proposal and give a clear alternative. Only the next explicit assent acts.
    s.disputed = true
    s.focus = 'return'
    s.queue = []
    const offer = propose({
      kind: 'rto',
      payload: { reason: 'Customer disputed the order and confirmed return' },
    })
    if (offer.phase !== 'review') return offer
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
    (guess === 'return' &&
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
  const addressSignal = shouldReadAddress || (!timeSignal && !intent.prepaid && guess === 'address')
  const paySignal =
    intent.prepaid ||
    (!intent.cod && guess === 'prepaid') ||
    (yes && info.reason === 'COD_NOT_READY' && !s.focus)
  const deliverySignal =
    timeSignal ||
    intent.reattempt ||
    (intent.wanted && !paySignal && !addressSignal) ||
    intent.cod ||
    guess === 'delivery' ||
    (yes && !s.focus && info.reason !== 'COD_NOT_READY' && info.reason !== 'ADDRESS_ISSUE')
  if (guess === 'operator' && !timeSignal && !addressSignal && !paySignal)
    return handoff('Customer needs an operator')
  if (guess === 'unrelated' && !timeSignal && !addressSignal && !paySignal) return retry()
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
  if (timeSignal || s.focus === 'delivery') {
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
      return result(askDay(l, now, issue, s.slot), issue ? 'Invalid date' : 'Date needed')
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
      return result(detail + askSlot(l), 'Slot needed')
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
  if (s.field) return result(askField(l, s.field), 'Address detail needed')
  const { line1, city, landmark, pincode } = s.address as Address
  return propose({ kind: 'address', payload: { line1, city, landmark, pincode } })
}
