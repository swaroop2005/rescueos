import { readAddressForm } from '../../shared/address-form'
import type { Address } from '../../shared/domain'

export type AddressPart = 'line1' | 'landmark' | 'pincode' | 'city' | 'house'
export type AddressDraft = Partial<Address> & { house?: string }
const clean = (s: string) =>
  s
    .trim()
    .replace(/^[,;.\s:।-]+|[,;.\s:।-]+$/gu, '')
    .trim()
const digits = (s: string) =>
  s
    .replace(/[०-९]/gu, (ch) => String(ch.charCodeAt(0) - 0x966))
    .replace(/[௦-௯]/gu, (ch) => String(ch.charCodeAt(0) - 0xbe6))
const knownCity =
  /^(?:(?:new |navi )?delhi|(?:navi )?mumbai|bangalore|bengaluru|chennai|coimbatore|jaipur|lucknow|pune|hyderabad|kolkata|gurgaon|gurugram|noida|patna|ahmedabad|indore|surat|kochi|mysuru|nagpur|chandigarh|भुवनेश्वर|दिल्ली|मुंबई|चेन्नई|पुणे|சென்னை|கோவை)$/iu
const house =
  /^(?:(?:house|door|plot|flat|shop|h|apt|room|villa|building|unit|मकान|घर|வீட்டு)\s*(?:number|no\.?|num|नंबर|संख्या|எண்)?\s*[:#-]?\s*)?(?:[a-z]{1,3}[-/ ]?)?#?\d{1,5}(?:[a-z]|[-/][a-z0-9]+)*\s*$/iu
const hasNumber = (v: string) => /(?:[0-9]|[०-९]|[௦-௯])/.test(v)
// Street, sector and floor numbers alone are not a house identifier.
const hasHouse = (text: string) =>
  hasNumber(
    text
      .replace(
        /\b(?:street|road|rd|sector|floor|avenue|main|phase|block|lane|gali|ward|cross)\s*(?:no\.?)?\s*[-:#]?\s*\d+[a-z]?\b/gi,
        ' ',
      )
      .replace(
        /\b\d+(?:th|st|nd|rd)?\s*(?:floor|cross|main|street|lane|road|avenue|phase|sector|block)\b/gi,
        ' ',
      )
      .replace(/(?:सेक्टर|गली|सड़क|தெரு)\s*(?:नं\.?|नंबर|எண்)?\s*[-:#]?\s*\d+/gu, ' '),
  )
const zip =
  /(?:\b(?:pin(?:\s*code)?|postal\s*code|zip(?:\s*code)?)\b|पिन\s*कोड|पिन|பின்கோடு|பின் கோடு)\s*(?:no\.?|number)?\s*(?:is|hai|है)?[ :#=-]*(\d[\d -]{2,9}\d)(?!\d)/iu
const simpleZip = /(?<![\d/-])\b(\d{3}[ -]?\d{2,4})\b(?![-/])/gu
const marker =
  /(?:^|[,\s])(?:land\s*mark|near(?:by)?|next to|opp(?:osite)?\.?|beside|behind|close to|in front of|across from|लैंडमार्क|पास में|அடையாளம்|அருகே)(?:\s+(?:is|the|hai))?[,:=\s-]+(.+)$/iu
const post =
  /(?:^|[,;]\s*)([^,;]+?)\s+(?:ke\s+paas|ke\s+pas|ke\s+samne|के पास|के सामने|के बगल में|அருகில்|பக்கத்தில்|எதிரில்)(?:$|[,;])/iu
const emptyInfo =
  /^(unknown|none|na|not sure|no|n\/a|pata nahi|idk|missing|dont know|don't know|wrong|not available|yes|no landmark)$/iu
const stripStart = (v: string) =>
  clean(
    v
      .replace(
        /^.*(?:wrong address|address (?:is )?(?:wrong|incorrect)|address galat hai|पता गलत है|முகவரி தவறு|missing tha|is missing|was missing)[.,!।:\s]*/iu,
        '',
      )
      .replace(
        /^.*?(?:(?:full|new|correct(?:ed)?|delivery|my|actual)\s+)*(?:address|location|पता|முகவரி)\s*(?:is\b|to\b|hai\b|है|line ?1)?\s*[:=,.-]?\s*/iu,
        '',
      )
      .replace(
        /^(?:it(?:'s| is)|actually|sorry|please (?:use|update to)|use|send to|deliver (?:at|to)|change (?:it )?to|yes|no)[,:\s]+/iu,
        '',
      ),
  )

// A customer may include several requests in a sentence. Only the address
// clause belongs on the shipping label. Keep the original sentence for the
// other goals. If a field is missing after segmentation, ask for it.
const clause = /[,;.!।]\s*|\s+(?:and|also|aur|और|மற்றும்|மேலும்)\s+|(?<=\d{6})\s+/giu
const courtesy =
  /^(?:(?:and|also|aur|please|kindly|और|कृपया|தயவுசெய்து) )*(?:i(?:'ll| will| want to| would like to)? )?/iu
const otherGoals = [
  /^(?:switch (?:me )?to |make it |change to )?prepaid\b/i,
  /^(?:(?:let me |can i )?pay (?:online|by|via|with|using)|(?:online|upi) (?:payment|kar|pay))\b/i,
  /^send (?:me )?(?:a |the )?(?:payment|upi) link\b/i,
  /^(?:deliver(?:y)? (?:on|it|again|today|tomorrow|in the|after|before|please)|re-?(?:schedule|attempt)|come (?:back|today|tomorrow|again))\b/i,
  /^(?:today|tomorrow|kal|parso|aaj) (?:morning|afternoon|evening|subah|shaam|sham|dopahar|ko)\b/i,
  /^(?:(?:कल|आज|परसों) (?:सुबह|दोपहर|शाम)|ऑनलाइन (?:भुगतान|पेमेंट))/u,
  /^(?:(?:நாளை|இன்று) (?:காலை|மாலை|மதியம்)|ஆன்லைனில் (?:பணம்|செலுத்த))/u,
]
function addressClause(text: string) {
  for (const boundary of text.matchAll(clause)) {
    const suffix = text.slice(boundary.index + boundary[0].length).replace(courtesy, '')
    if (otherGoals.some((pattern) => pattern.test(suffix))) return text.slice(0, boundary.index)
  }
  return text
}

export function missingAddress(a: AddressDraft): AddressPart | undefined {
  if (!a.line1 || !/\p{L}{2}/u.test(a.line1.replace(/[\p{M}]/gu, '')) || house.test(a.line1))
    return 'line1'
  if (!hasHouse(a.line1)) return 'house'
  if (!a.landmark || a.landmark.length < 2 || emptyInfo.test(a.landmark)) return 'landmark'
  if (!a.city || a.city.length < 2 || emptyInfo.test(a.city)) return 'city'
  if (!a.pincode || !/^[1-9]\d{5}$/.test(a.pincode)) return 'pincode'
}

// Extract fields before language interpretation. Standalone corrections patch
// only the requested field. Never infer a landmark or house number from a PIN.
export function readAddress(raw: string, existing: AddressDraft, expect?: AddressPart) {
  const form = readAddressForm(raw)
  if (form) {
    const pincode = digits(form.pincode)
    const invalidPin = !/^[1-9]\d{5}$/.test(pincode)
    const address: AddressDraft = { ...form, pincode: invalidPin ? undefined : pincode }
    return { address, invalidPin }
  }
  const a = { ...existing }
  let text = addressClause(
    digits(raw.normalize('NFKC'))
      .replace(/[\n;]+/g, ', ')
      .replace(/\s+/g, ' ')
      .trim(),
  )
  let invalidPin = false
  const supplied = [...text.matchAll(simpleZip)]
    .map((m) => m[1]!.replace(/\D/g, ''))
    .filter((n) => n.length === 6)
  if (new Set(supplied).size > 1) {
    // Keep the existing draft and the other fields but force a single PIN.
    a.pincode = undefined
    invalidPin = true
    text = clean(
      text
        .replace(zip, '')
        .replace(simpleZip, '')
        .replace(/(?:\s+|,)(?:or|ya|या|அல்லது)\s*$/iu, ''),
    )
  }
  const pin = text.match(zip) ?? [...text.matchAll(simpleZip)].at(-1)
  if (pin && pin.index !== undefined) {
    const v = pin[1]!.replace(/\D/g, '')
    invalidPin ||= !/^[1-9]\d{5}$/.test(v)
    a.pincode = invalidPin ? undefined : v
    text = clean(
      text.slice(0, pin.index) +
        text
          .slice(pin.index + pin[0].length)
          .replace(/^(?:\s+(?:hai|है|is correct|தான்|instead))?[.!।\s]*$/iu, ''),
    )
  } else if (expect === 'pincode' && /^\s*\d+\s*$/.test(text)) {
    invalidPin = true
    a.pincode = undefined
    text = ''
  }
  text = stripStart(text)
  const city = text.match(
    /(?:^|[,\s])(?:city|town|शहर|நகரம்)(?:\s+(?:is|hai|है)\s+|\s*[:=-]\s*)([^,;]+)/iu,
  )
  if (city) {
    a.city = clean(city[1]!).slice(0, 64)
    text = clean(text.replace(city[0], ''))
  } else {
    const fragments = text.split(',').map(clean)
    const cityIndex = fragments.findIndex(
      (v, i) =>
        (i > 0 || fragments.length === 1) &&
        (knownCity.test(v) || v.toLowerCase() === a.city?.toLowerCase()),
    )
    if (cityIndex !== -1) {
      a.city = fragments[cityIndex]!
      fragments.splice(cityIndex, 1)
      text = clean(fragments.join(', '))
    }
  }
  const near = text.match(marker) ?? text.match(post)
  if (near) {
    a.landmark = clean(near[1]!).slice(0, 120)
    text = clean(text.slice(0, near.index))
  }
  const discard =
    /^(?:sorry|oops|माफ़ कीजिए|माफ कीजिए|क्षमा|மன்னிக்கவும்|actually|change|it is|no|yes|new|pin|correct|house number|okay|landmark|galat hai|not correct|use this|that's right|thanks?)$/iu
  if (text && !discard.test(text) && !emptyInfo.test(text)) {
    if (house.test(text)) {
      if (a.line1 && !hasHouse(a.line1)) a.line1 = text + ', ' + a.line1
      else if (a.line1)
        a.line1 = a.line1.replace(
          /^(?:(?:flat|house|plot|door|apt|shop|unit|number|no)\.?\s*)*(?:[a-z]{1,3}[-/ ]?)?#?\d+[a-z0-9/-]*/i,
          text,
        )
      else a.house = text
    } else if (expect === 'landmark' && !near && !city && !hasNumber(text) && !pin) {
      a.landmark = clean(text).slice(0, 120)
    } else if (expect === 'city' && !near && !city && !hasNumber(text) && !pin) {
      a.city = clean(text).slice(0, 64)
    } else if (
      hasNumber(text) ||
      (expect === 'line1' && !pin && !near && !city) ||
      (!a.line1 &&
        (/\b(road|rd|street|lane|colony|nagar|sector|avenue|block|main|cross|apartment|tower|gali|society)\b|मार्ग|नगर|सड़क|காலனி|தெரு/iu.test(
          text,
        ) ||
          Boolean(near)))
    ) {
      a.line1 = clean((a.house && !hasHouse(text) ? a.house + ', ' : '') + text).slice(0, 180)
      delete a.house
    }
  }
  return { address: a, invalidPin }
}
