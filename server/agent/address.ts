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
      .replace(/\b\d+(?:st|nd|rd|th)\s+main\b/gi, ' ')
      .replace(
        /\b(?:street|road|rd|sector|floor|avenue|main|phase|block|lane|gali|ward|cross)\s*(?:no\.?)?\s*[-:#]?\s*\d+[a-z]?\b/gi,
        ' ',
      )
      .replace(
        /\b\d+(?:th|st|nd|rd)?\s*(?:floor|cross|main(?!\s+(?:street|road|st|rd)\b)|street|lane|road|avenue|phase|sector|block)\b/gi,
        ' ',
      )
      .replace(/(?:सेक्टर|गली|सड़क|தெரு)\s*(?:नं\.?|नंबर|எண்)?\s*[-:#]?\s*\d+/gu, ' '),
  )
const zip =
  /(?:\b(?:pin(?:\s*code)?|postal\s*code|zip(?:\s*code)?)\b|पिन\s*कोड|पिन|பின்கோடு|பின் கோடு)\s*(?:no\.?|number)?\s*(?:is|hai|है|to|should be)?[ :#=-]*(\d[\d -]{2,9}\d)(?!\d)/iu
const simpleZip = /(?<![\d/])(?<!\d-)\b(\d{3}[ -]?\d{2,4})\b(?![-/])/gu
const marker =
  /(?:^|[,\s])(?:land\s*mark|near(?:by)?|next to|opp(?:osite)?\.?|beside|behind|by|close to|in front of|across from|लैंडमार्क|पास में|அடையாளம்|அருகே)(?:\s+(?:is|the|hai|change to|should be))?[,:=\s-]+(.+)$/iu
const post =
  /(?:^|[,;]\s*)([^,;]+?)\s+(?:opposite|ke\s+paas|ke\s+pas|ke\s+samne|के पास|के सामने|के बगल में|அருகில்|பக்கத்தில்|எதிரில்)(?:$|[,;])/iu
const emptyInfo =
  /^(unknown|none|na|not sure|no|n\/a|pata nahi|idk|missing|dont know|don't know|wrong|not available|yes|no landmark)$/iu
const stripStart = (v: string) =>
  clean(
    v
      .replace(
        /^.*(?:wrong (?:address|house number|flat number)|address (?:is )?(?:wrong|incorrect)|address galat hai|पता गलत है|முகவரி தவறு|missing tha|is missing|was missing)[.,!।:\s]*/iu,
        '',
      )
      .replace(
        /^.*?(?:(?:full|new|correct(?:ed)?|delivery|my|actual)\s+)*(?:address|location|पता|முகவரி)\s*(?:is\b|to\b|hai\b|है|line ?1)?\s*[:=,.-]?\s*/iu,
        '',
      )
      .replace(
        /^(?:it(?:'s| is)|actually|sorry|please (?:use|update to|deliver (?:to|at))|use|send to|deliver (?:at|to)|change (?:it )?to|yes|no|नहीं|இல்லை)[,:\s]+/iu,
        '',
      ),
  )

// A customer may include several requests in a sentence. Only the address
// clause belongs on the shipping label. Ask if a field is missing.
const clause = /[,;.!।]\s*|\s+(?:and|also|aur|और|மற்றும்|மேலும்)\s+|(?<=\d{6})\s+/giu
const courtesy =
  /^(?:(?:and|also|aur|please|kindly|और|कृपया|தயவுசெய்து) )*(?:i(?:'ll| will| want to| would like to)? )?/iu
const otherGoals = [
  /^(?:switch (?:me )?to |make it |change to )?prepaid\b/i,
  /^(?:(?:let me |can i )?pay (?:online|by|via|with|using)|(?:online|upi) (?:payment|kar|pay))\b/i,
  /^send (?:me )?(?:a |the )?(?:payment|upi) link\b/i,
  /^(?:deliver(?:y)? (?:on|it|again|today|tomorrow|in the|after|before|please)|re-?(?:schedule|attempt)|try (?:again|on|tomorrow|today)|come (?:back|today|tomorrow|again))\b/i,
  /^(?:today|tomorrow|kal|parso|aaj) (?:morning|afternoon|evening|subah|shaam|sham|dopahar|ko)\b/i,
  /^(?:(?:कल|आज|परसों) (?:सुबह|दोपहर|शाम)|ऑनलाइन (?:भुगतान|पेमेंट))/u,
  /^(?:(?:நாளை|இன்று) (?:காலை|மாலை|மதியம்)|ஆன்லைனில் (?:பணம்|செலுத்த))/u,
]
function partition(text: string) {
  const requested = (clauseText: string) =>
    otherGoals.some((pattern) => pattern.test(clauseText.replace(courtesy, '')))
  // An instruction can precede the address ("Tomorrow evening, my
  // address is …") or follow it. Never pass the location on as a goal.
  let prefix = ''
  if (requested(text)) {
    const first = text.matchAll(clause).next().value?.[0]
    if (first) {
      const end = text.indexOf(first)
      prefix = text.slice(0, end)
      text = text.slice(end + first.length)
    }
  }
  for (const boundary of text.matchAll(clause)) {
    const suffix = text.slice(boundary.index + boundary[0].length)
    if (requested(suffix))
      return { label: text.slice(0, boundary.index), request: [prefix, suffix].join(' ').trim() }
  }
  return { label: text, request: prefix }
}

// Treat strong location evidence as field data. For example, "Sun Street"
// is not a date and "UPI Centre" is not consent to switch payment modes.
// A request without physical address details stays in the usual intent path.
export function separateLocation(text: string, expecting?: AddressPart) {
  const parts = partition(text)
  const location =
    /\b(?:street|road|rd|avenue|lane|market|cross|building|society|apartment|colony|nagar|sector|gali|tower|plaza|gate|near|beside|opposite|landmark|block|pincode)\b|मार्ग|नगर|सड़क|के पास|காலனி|தெரு|அருகில்/iu.test(
      parts.label,
    )
  const numbered =
    /\b(?:flat|door|house|plot|room|shop|unit|address|apt|पता|முகவரி)\s*(?:is|to|no\.?|number|#|:)?\s*[\p{L}]{0,2}[-/ ]?\d|\b\d{6}\b/iu.test(
      parts.label,
    )
  if (
    !numbered &&
    !(
      location &&
      (expecting || hasNumber(parts.label) || marker.test(parts.label) || post.test(parts.label))
    )
  )
    return
  return parts
}

// City comes from explicit address text or the shipment, never a PIN guess.
// An unlabelled changed city must have a clear boundary. This keeps "Delhi
// Public School" and "Mumbai Road" intact within other cities.
const region =
  /^(?:andhra pradesh|arunachal pradesh|assam|bihar|chhattisgarh|goa|gujarat|haryana|himachal pradesh|jharkhand|karnataka|kerala|madhya pradesh|maharashtra|manipur|meghalaya|mizoram|nagaland|odisha|punjab|rajasthan|sikkim|tamil nadu|telangana|tripura|uttar pradesh|uttarakhand|west bengal)$/i
function splitLocality(text: string, current: string | undefined, hasPin: boolean) {
  text = text
    .replace(/^(?:change|update|correct) (?:the )?city to /iu, 'city: ')
    .replace(/\s+and(?: the)?$/iu, '')
  const field = text.match(
    /(?:^|[,\s])(?:city|town|शहर|நகரம்)(?:\s+(?:is|hai|है)\s+|\s*[:=-]\s*)([^,;]+)|,\s*(?:city|शहर|நகரம்) ([^,;]+)/iu,
  )
  if (field && (field[1] || (field[2] && knownCity.test(clean(field[2])))))
    return {
      city: clean(field[1] ?? field[2]!).slice(0, 64),
      rest: clean(text.replace(field[0], '')),
    }
  const isCity = (s: string) => knownCity.test(s) || s.toLowerCase() === current?.toLowerCase()
  const parts = text.split(',').map(clean).filter(Boolean)
  if (hasPin && parts.length > 2 && region.test(parts.at(-1)!)) parts.pop()
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i]!
    if (isCity(part)) {
      parts.splice(i, 1)
      return { city: part, rest: parts.join(', ') }
    }
    if (!hasPin) continue
    const offset = part.match(marker)?.index
    for (const boundary of offset ? [offset, part.length] : [part.length]) {
      const before = clean(part.slice(0, boundary))
      const words = before.split(/\s+/)
      for (const n of [3, 2, 1]) {
        if (words.length < n) continue
        const candidate = words.slice(-n).join(' ')
        if (!isCity(candidate)) continue
        const prefix = clean(before.slice(0, -candidate.length))
        if (/^(?:near|beside|behind|by|opp|opposite|next to|landmark)$/i.test(prefix)) continue
        parts[i] = clean([prefix, part.slice(boundary)].join(' '))
        return { city: candidate, rest: parts.filter(Boolean).join(', ') }
      }
    }
  }
  // "…, near School, Town 123456". A distinct last field follows
  // a complete landmark. Exclude numeric or directional continuations.
  if (
    hasPin &&
    parts.length >= 3 &&
    marker.test(parts.at(-2)!) &&
    /^[\p{L}\p{M} ]{3,48}$/u.test(parts.at(-1)!) &&
    !/\b(?:gate|entrance|side|road|street|opposite|near|tower|block)\b/i.test(parts.at(-1)!)
  ) {
    return { city: parts.pop()!, rest: parts.join(', ') }
  }
  return { city: undefined, rest: text }
}

const editHouse =
  /^(?:not [\w/-]+,\s*)?(?:(?:please )?(?:change|update|correct) (?:the )?)?(?:my )?(?:flat|house|door|plot|apt|room|unit|building|shop|मकान|घर|வீட்டு)(?: (?:number|no\.?|num|नंबर|संख्या|எண்))?\s*(?:is|to|:|=)?\s*([a-z]{0,3}[-/]?\d{1,5}[a-z0-9/-]*)$/iu
const currentHouse =
  /^((?:(?:flat|house|plot|door|apt|shop|unit|room|no|number|h\.?no|building|villa|मकान|घर|வீட்டு)\.?\s*)*(?:number|no\.?|num|नंबर|नं|எண்)?\s*[:#-]?\s*)(?:[a-z]{1,3}[-/ ]?)?\d+[a-z0-9/-]*/iu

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
  let text = partition(
    digits(raw.normalize('NFKC'))
      .replace(/[\n;]+/g, ', ')
      .replace(/\s+/g, ' ')
      .trim(),
  ).label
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
      [
        clean(text.slice(0, pin.index)),
        clean(
          text
            .slice(pin.index + pin[0].length)
            .replace(/^(?:\s+(?:hai|है|is correct|தான்|instead))?[.!।\s]*$/iu, ''),
        ),
      ]
        .filter(Boolean)
        .join(', '),
    )
  } else if (expect === 'pincode' && /^\s*\d+\s*$/.test(text)) {
    invalidPin = true
    a.pincode = undefined
    text = ''
  }
  text = stripStart(text)
    .replace(/^(?:use|please use) (?=[\da-z/-]+(?: instead)?$)/iu, '')
    .replace(/\s+instead(?: of .+)?$/iu, '')
  const { city, rest } = splitLocality(text, a.city, Boolean(pin))
  if (city) a.city = city
  text = rest
  const near = text.match(marker) ?? text.match(post)
  if (near) {
    a.landmark = clean(near[1]!).slice(0, 120)
    text = clean(text.slice(0, near.index))
  }
  const discard =
    /^(?:sorry|oops|माफ़ कीजिए|माफ कीजिए|क्षमा|மன்னிக்கவும்|actually|change|it is|no|yes|new|pin|correct|house number|okay|landmark|galat hai|not correct|use this|that's right|thanks?)$/iu
  if (text && !discard.test(text) && !emptyInfo.test(text)) {
    const correction = text.match(editHouse)
    if (house.test(text) || correction) {
      const number = correction?.[1] ?? text
      if (a.line1 && !hasHouse(a.line1))
        a.line1 = (house.test(text) ? text : number) + ', ' + a.line1
      else if (a.line1 && currentHouse.test(a.line1))
        a.line1 = a.line1.replace(currentHouse, (_, label: string) => label + number)
      else if (a.line1) {
        // There is a number but its role is unclear. Ask for the line
        // again instead of silently ignoring a requested correction.
        delete a.line1
        a.house = number
      } else a.house = house.test(text) ? text : number
    } else if (
      expect === 'landmark' &&
      !near &&
      !city &&
      !pin &&
      !/^(?:house|flat|plot|building|door|shop|apt|unit|h\.?no\.?)\s*[\d#]/i.test(text)
    ) {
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
