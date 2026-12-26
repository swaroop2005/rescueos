import type { Lang, Slot } from '../../shared/interpret'

export const dayMs = 86400000
const ist = 19800000
export const businessDate = (now: number, offset = 0) =>
  new Date(now + ist + offset * dayMs).toISOString().slice(0, 10)
export type DateIssue = 'calendar' | 'sunday' | 'past' | 'late' | 'range'
export function dateIssue(date: string, now: number): DateIssue | undefined {
  const t = Date.parse(date)
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !Number.isFinite(t) ||
    !new Date(t).toISOString().startsWith(date)
  )
    return 'calendar'
  if (date < businessDate(now)) return 'past'
  if (date > businessDate(now, 3)) return 'late'
  if (new Date(t).getUTCDay() === 0) return 'sunday'
}
export function allowedDate(date: string, now: number) {
  return dateIssue(date, now) === undefined
}
export function availableDates(now: number) {
  return [0, 1, 2, 3].map((d) => businessDate(now, d)).filter((date) => allowedDate(date, now))
}
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
// Keep the recognised vocabulary identical in either word order. Digits in
// Devanagari and Tamil have already been normalised in normalize().
const monthIndex = new Map<string, number>()
;[
  'jan january जनवरी ஜனவரி',
  'feb february फरवरी फ़रवरी பிப்ரவரி',
  'mar march मार्च மார்ச்',
  'apr april अप्रैल ஏப்ரல்',
  'may मई மே',
  'jun june जून ஜூன்',
  'jul july जुलाई ஜூலை',
  'aug august अगस्त ஆகஸ்ட்',
  'sep sept september सितंबर सितम्बर செப்டம்பர்',
  'oct october अक्टूबर अक्तूबर அக்டோபர்',
  'nov november नवंबर नवम्बर நவम्बर நவம்பர்',
  'dec december दिसंबर दिसम्बर டிசம்பர்',
].forEach((values, i) =>
  values.split(' ').forEach((name) => monthIndex.set(name.normalize('NFKC'), i + 1)),
)
const monthNames = [...monthIndex.keys()].join('|')
const dateWithMonth = new RegExp(
  String.raw`(?<![\p{L}\p{M}\d])(?:(\d{1,2})(?:st|nd|rd|th)?\s*(?:of )?(${monthNames})|(${monthNames})\.?\s+(\d{1,2})(?:st|nd|rd|th)?)(?:,?\s+(\d{4}))?(?![\p{L}\p{M}\d])`,
  'gu',
)
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export function displayDate(date: string, language: Lang) {
  const d = new Date(date)
  if (!Number.isFinite(d.getTime())) return date
  if (language === 'hi' || language === 'ta') {
    return new Intl.DateTimeFormat(language === 'hi' ? 'hi-IN' : 'ta-IN', {
      timeZone: 'UTC',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(d)
  }
  return `${weekdays[d.getUTCDay()]}, ${d.getUTCDate()} ${months[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

export function normalize(value: string) {
  return value
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '')
    .replace(/[०-९]/gu, (ch) => String(ch.charCodeAt(0) - 0x966))
    .replace(/[௦-௯]/gu, (ch) => String(ch.charCodeAt(0) - 0xbe6))
    .replace(/[’‘]/g, "'")
    .replace(/\s+/gu, ' ')
    .trim()
}
const relative =
  /\b(day\s+after(?:\s+(?:tomorrow|tom+o?r+ow|tmrw|tom))?(?!\s+(?:that|next|delivery))|parso+n?|parson|parsu|narso|aaj|aj|today|this(?= (?:morning|afternoon|evening|noon)\b)|kal|tom+o+r*ow|tomm?or+o?w|tom+|tmr+w?|tmrw|tmro|tmrro|2moro|tomo|innaiku|iniku|naala?ikk?u|naalai marunaal|naalai|nalai|naalaiki|naaliki|naliku|indru|marunaal|(?:in|after) (?:one|two|three|four|five|[0-9]+) days?)\b|नरसों|परसों?|परसो|कल|आज|नरसो|நாளை\s*மறுநாள்|நாளைக்கு மிக அடுத்த நாள்|நாளைக்கு|நாளை|இன்று|இன்னைக்கு|மறுநாள்/giu
const dayNames = [
  /\b(sun(day)?|ravivaar|ravivar|itwar)\b|रविवार|ஞாயிறு/,
  /\b(mon(day)?|somvaar|somvar)\b|सोमवार|திங்கள்/,
  /\b(tue(s(day)?)?|mangalvaar|mangalvar)\b|मंगलवार|செவ்வாய்/,
  /\b(wed(nesday)?|budhwar|budhvar)\b|बुधवार|புதன்/,
  /\b(thu(rs(day)?)?|guruvaar|guruwar)\b|गुरुवार|बृहस्पतिवार|வியாழன்/,
  /\b(fri(day)?|shukravar|shukrawar)\b|शुक्रवार|வெள்ளி/,
  /\b(sat(urday)?|shanivar|shaniwar)\b|शनिवार|சனி/,
]
const timeWords =
  /\b(morn(?:ing|in)?|mrng|sub+a+h?|subha|savere|savera|kaalai|kalai|kaalaila|kalaile|kaalail[aey]|afternoon|aftn|aftrnoon|after\s?noon|noon|dopah?ar|dupah?ar|dopeh[ae]r|dopher|dupehar|dopaher|madhiya?m|mathiya?m|evening|eve|evng|sha+m|sa+m|saanjh|ma+lai|saayanthiram|sayangalam)\b|सुबह|सवेरे|दोपहर|शाम|காலை|மதியம்|பிற்பகல்|மாலை|சாயங்காலம்/giu
type Choice<T> = { value?: T; conflict?: boolean; denied?: T }
const alternative = /\b(or|ya|either|aur|and)\b|या |அல்லது|மற்றும்/i
function choose<T>(text: string, matches: { at: number; end: number; value: T }[]): Choice<T> {
  const possible: T[] = []
  let denied: T | undefined
  let previousEnd = 0
  for (const { at, end, value } of matches.sort((a, b) => a.at - b.at)) {
    const before = text.slice(previousEnd, at)
    const after = text.slice(end)
    previousEnd = end
    if (
      /(?:\b(?:not|can't|cannot|can not|won't|wont|unable to|never|don't|dont)(?: (?:be|take|come|deliver|receive|attempt|make|it|this|the|delivery|available|there|home|on|in|for|at|do|accept|try)){0,6})\s+$/i.test(
        before,
      ) ||
      /^\s*(?:is (?:bad|impossible|too late)|does(?:n't| not) (?:suit|work)|won't (?:suit|work)|can't (?:work|make it)|(?:में |को )?(?:नहीं|मत |नही)|(?:யில் |யை |ல் )?(?:வராத|முடியாது|வேண்டாம்))/.test(
        after,
      ) ||
      /(?:\bnot|\bdon'?t|\bno more|\binstead of|\bexcept|\bavoid)\s+(?:in the\s+|on\s+)?$/.test(
        before,
      ) ||
      /^\s*(?:(?:ko |mein |is |will |does )?(?:nahi|nahin|mat\b|not possible|won't|doesn't|unavailable|not available)|नहीं|मत |வேண்டாம்|முடியாது|illa\b)/i.test(
        after,
      )
    ) {
      denied = value
      continue
    }
    if (
      !alternative.test(before) &&
      /\b(?:instead|rather|actually|sorry|change|make it|but|no|i meant)\b|बल्कि|नहीं|பதிலாக/.test(
        before,
      )
    )
      possible.length = 0
    if (!possible.includes(value)) possible.push(value)
  }
  if (possible.length > 1) return { conflict: true, denied }
  return { value: possible[0], denied }
}
function relativeOffset(token: string) {
  if (/^(aaj|aj|today|this|आज|இன்று|இன்னைக்கு|innaiku|iniku|indru)$/.test(token)) return 0
  if (/^(day|par|पर|மறுநாள்|நாளை\s*மறுநாள்|naalai marunaal|marunaal)/.test(token)) return 2
  if (/^(narso|नरस)/.test(token)) return 3
  if (/^(?:in|after) /.test(token)) {
    const n = token.split(' ')[1]!
    return (
      ({ one: 1, two: 2, three: 3, four: 4, five: 5 } as Record<string, number>)[n] ??
      Math.min(366, Number(n))
    )
  }
  return 1
}
// Distinguish a stated absence from an offer. If there is a separate,
// positive alternative, parse only that clause. Never carry the negative
// window into a confirmation. Numeric dates and decimal times stay intact.
function availability(text: string) {
  const conditions =
    /\b(?:if(?! (?:possible|available|convenient)\b)|maybe|perhaps|might|possibly|not sure|let me (?:ask|check|think)|i need to check|probably|can't promise|only on condition|agar|shayad|dekhte hain)\b|शायद|अगर|पता नहीं|ஒருவேளை|தெரியவில்லை|நிச்சயமில்லை/u
  const absent =
    /\b(?:not possible|does not work|will not work|cannot make it|will not be (?:at )?home)\b|\b(?:i(?:'m| am| will be| was)|we(?:'re| are| will be| were)|will be|still|am|be) (?:away|busy|out(?: of town)?|travell?ing|at work|not (?:free|home|around|in|available))\b|\b(?:out of (?:town|station)|not (?:at home|free)|won't be (?:in|home|around)|ghar (?:pe|par|mein) (?:nahi|nhi|nahin)|bahar (?:hu|hoon|hun)|available nahi|busy (?:hu|hoon|hun))\b|घर (?:पे|पर|में) (?:नहीं|नही)|बाहर (?:हूँ|हूं|रहूँगा)|(?:வீட்டில்|ஊரில்) (?:இல்லை|இருக்க மாட்டேன்)|முடியாது/u
  const history =
    /\b(?:yesterday|last (?:week|night)|wasn't home|was unavailable|was busy|missed the delivery)\b|पिछले|நேற்று/u
  const parts = text.split(/(?:[!;।?]|\.(?!\d)|,(?!\d)|\b(?:but|however|lekin|magar)\b|लेकिन|ஆனால்)/u)
  const i = parts.findLastIndex(
    (part) => absent.test(part) || history.test(part) || conditions.test(part),
  )
  if (i < 0) return { candidate: text, held: false }
  const rest = parts
    .slice(i + 1)
    .join(' ')
    .trim()
  const revised =
    rest &&
    (rest.match(relative) ||
      rest.match(timeWords) ||
      dayNames.some((r) => r.test(rest)) ||
      /\d{1,4}[/.-]\d{1,2}/.test(rest))
  return revised ? { candidate: rest, held: false } : { candidate: text, held: true }
}
// A day-of-month is meaningful in a scheduling dialogue. Match it against the
// actual IST calendar, including a possible month/year change. A Sunday still
// needs to be recognised so the caller can explain why it is unavailable.
function calendarDay(number: string, now: number) {
  const dd = number.padStart(2, '0')
  const inWindow = [0, 1, 2, 3].map((n) => businessDate(now, n)).find((d) => d.endsWith('-' + dd))
  return inWindow ?? businessDate(now).slice(0, 8) + dd
}

// Only a compact reply about delivery qualifies as a bare day. Other numbers
// can be prices, house numbers, exact times or private identifiers.
const calendarWords = new Set(
  `on the for in please pls plz come can could you deliver delivery it make that try i am free
  prefer would be better instead how about change to actually yes no but or and not
  take drop off works work me slot is fine okay ok available we do at home only day
  ko karo aana bhej ya nahi hi ka mein chalega aao kar dena dijiye
  दिन को कृपया की में भेजो दो या तारीख आना आओ भेजिए ठीक है
  அன்று ஆம் தேதி வரவும் அல்லது வர முடியுமா வாங்க சரி
  after before office school breakfast lunch dinner ke baad se pehle
  after my off shift when once finish finishes done hours class classes end ends back get from
  late early by around sunset sunrise dark teatime tea time lunchtime post workday kaam duty khatam
  काम के बाद ड्यूटी खत्म चाय பள்ளி வேலை முடிந்து பிறகு`
    .trim()
    .split(/\s+/u),
)
const periodCue =
  /\b(?:before|after) (?:work|office|school|breakfast|lunch|dinner)\b|\b(?:lunch|office|school|dinner) (?:ke baad|se pehle)\b|(?:खाने|लंच|काम) के बाद|(?:மதிய உணவுக்கு|வேலை முடிந்த) பிறகு/u
export function mentionsWindow(text: string) {
  return Boolean(text.match(timeWords)) || periodCue.test(text)
}
const lunchCue = /\bafter lunch\b|\blunch ke baad\b|लंच के बाद|மதிய உணவுக்கு பிறகு/u
const indirectConflict =
  /\b(?:no|not|never|avoid|except|can't|cannot|don't|won't|unavailable|impossible|bad|busy|nahi|nahin|mat|or|ya)\b|या |नहीं|नही|मत |வேண்டாம்|முடியாது|அல்லது/u
const exactTime =
  /\b(?:at|before|after|between|around|by)\s+(?:[0-2]?\d(?::[0-5]\d)?\s*(?:am|pm|baje|o'clock)|(?:[01]?\d|2[0-3])(?::[0-5]\d)?)\b(?!\s*(?:days?|weeks?|minutes?|hours?|[/-]\d|(?:st|nd|rd|th)\b))|\b(?:[0-2]?\d(?::[0-5]\d)?\s*(?:am|pm|baje|o'clock)|(?:[01]\d|2[0-3]):[0-5]\d)\b|[0-9]{0,2}\s*(?:बजे|மணி)/gu
const calendarNumber = /\d{1,2}/gu
function compactCalendar(text: string) {
  if (/\bno\.?\s*\d/u.test(text)) return false
  const rest = text
    .replace(timeWords, ' ')
    .replace(periodCue, ' ')
    .replace(/\bi'?m\b/gu, 'i am')
  if (
    /[^\p{L}\p{M}\d\s,!?।.]/u.test(rest) ||
    /(?:\d[.]\d|[\p{L}\p{M}]\d|\d[\p{L}\p{M}]|\d{3})/u.test(rest)
  )
    return false
  const words = rest
    .replace(/\d+/gu, ' ')
    .split(/[\s,!?।.]+/u)
    .filter(Boolean)
  return words.length <= 12 && words.every((w) => calendarWords.has(w))
}

export function readTime(raw: string, now: number, scheduling = false) {
  const { candidate: text, held } = availability(raw)
  const today = businessDate(now)
  const year = Number(today.slice(0, 4))
  const dates: { at: number; end: number; value: string }[] = []
  const times: { at: number; end: number; value: Slot }[] = []
  const parseDate = (m: RegExpExecArray, d: string, mo: string, y?: string) => {
    const mm = mo.padStart(2, '0'),
      dd = d.padStart(2, '0')
    const yyyy = y
      ? y.length === 2
        ? '20' + y
        : y
      : year + (today.slice(5, 7) === '12' && mm === '01' ? 1 : 0)
    dates.push({ at: m.index, end: m.index + m[0].length, value: `${yyyy}-${mm}-${dd}` })
  }
  for (const m of text.matchAll(
    /\b(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[./-](\d{1,2})(?:[./-](\d{2,4}))?)\b/g,
  )) {
    if (m[1]) parseDate(m, m[3]!, m[2]!, m[1])
    else parseDate(m, m[4]!, m[5]!, m[6])
  }
  for (const m of text.matchAll(dateWithMonth)) {
    const mo = monthIndex.get((m[2] ?? m[3])!)
    if (mo) parseDate(m, (m[1] ?? m[4])!, String(mo), m[5])
  }
  // A bare ordinal is a date only in a calendar context. Skip ordinals in a
  // previously parsed month expression and street or floor numbers.
  for (const m of text.matchAll(
    /(?:^|\b)(\d{1,2})(?:st|nd|rd|th|\s*(?:तारीख|तारिख|ஆம் தேதி|ம் தேதி))(?=$|[,.\s!?।])/gu,
  )) {
    if (dates.some((d) => m.index >= d.at && m.index < d.end)) continue
    if (
      /^\s+(?:floor|main|cross|road|street|lane|block|phase|avenue)\b/.test(
        text.slice(m.index + m[0].length),
      )
    )
      continue
    dates.push({ at: m.index, end: m.index + m[0].length, value: calendarDay(m[1]!, now) })
  }
  for (const m of text.matchAll(relative))
    dates.push({
      at: m.index,
      end: m.index + m[0].length,
      value: businessDate(now, relativeOffset(m[0])),
    })
  const weekday = new Date(today).getUTCDay()
  for (const [n, rx] of dayNames.entries()) {
    const m = text.match(rx)
    if (m && m.index !== undefined) {
      const offset = (n - weekday + 7) % 7
      dates.push({
        at: m.index,
        end: m.index + m[0].length,
        value: businessDate(now, offset || (/next /.test(text) ? 7 : 0)),
      })
    }
  }
  for (const m of text.matchAll(timeWords)) {
    const value: Slot = /^(morn|mrng|sub|sav|k[a]+l|सुबह|सवेरे|காலை)/.test(m[0])
      ? 'morning'
      : /^(aft|noon|d[ou]|m[ae][dt]|दोपहर|மதியம்|பிற்பகல்)/.test(m[0])
        ? 'afternoon'
        : 'evening'
    times.push({ at: m.index, end: m.index + m[0].length, value })
  }
  // Keep the unmodified words for consent. Numeric shorthand is used only by
  // the decision engine, never to convert an uncertain message into a yes.
  const exact = Boolean(text.match(exactTime))
  let extraNumber = false
  const implicit = scheduling && !held && periodCue.test(text)
  if (scheduling && !held && /\d/u.test(text)) {
    // Mask known dates and exact times while preserving character offsets.
    // For “Monday 29” the day of the week and the number must agree.
    let rest = text.replace(exactTime, (m) => ' '.repeat(m.length))
    for (const d of dates) rest = rest.slice(0, d.at) + ' '.repeat(d.end - d.at) + rest.slice(d.end)
    if (/\d/u.test(rest)) {
      if (compactCalendar(rest)) {
        for (const m of rest.matchAll(calendarNumber)) {
          dates.push({ at: m.index, end: m.index + m[0].length, value: calendarDay(m[0], now) })
        }
      } else if (times.length || implicit || dates.length) {
        // A stray number may be a correction, a street number or an exact hour.
        // Do not apply the new slot to a stale day.
        extraNumber = true
      }
    }
  }
  const date = choose(text, dates),
    slot = choose(text, times)
  if (extraNumber || (scheduling && !date.value && date.denied && /\d/u.test(text))) {
    delete date.value
    date.conflict = true
  }
  if (scheduling && !slot.value && slot.denied && date.value) slot.conflict = true
  if (implicit) {
    // “After lunch” already has a clear local interpretation. Make it
    // visible to the disagreement check, even when the provider is offline.
    const lunch = lunchCue.test(text)
    if (
      indirectConflict.test(text) ||
      periodCue.test(text.replace(periodCue, ' ')) ||
      (lunch && slot.value && slot.value !== 'afternoon')
    ) {
      delete slot.value
      slot.conflict = true
    } else if (lunch && !slot.denied && !slot.conflict && !exact) slot.value = 'afternoon'
  }
  const invalid =
    /\b(yesterday|next (?:week|month)|next weekend|last (?:week|night)|week after|ag(le|la) hafte)\b|पिछले|अगले हफ्ते|நேற்று|அடுத்த வார/.test(
      text,
    )
  const unsupported = /\b(?:night|midnight|ra+th?|late night)\b|रात|இரவு/.test(text)
  // Leave every word outside a recognised calendar value intact. A separate
  // consent check can then reject qualifications, questions or a second goal.
  const withoutDates = () => {
    let cursor = 0,
      left = ''
    for (const span of [...dates, ...times].sort((a, b) => a.at - b.at)) {
      if (span.at >= cursor) left += text.slice(cursor, span.at) + ' '
      cursor = Math.max(cursor, span.end)
    }
    return left + text.slice(cursor)
  }
  // The only number allowed into a model request is a computed offset (0..3).
  // The source digits never leave the server. Additional numbers, qualifications
  // and location data fail closed. The generic vocabulary filter runs afterwards.
  let calendar: { words: string; dayOffset: number } | undefined
  const one = dates[0]
  if (
    scheduling &&
    one &&
    dates.length === 1 &&
    date.value &&
    /\d/u.test(text) &&
    allowedDate(date.value, now) &&
    !held &&
    !exact &&
    !unsupported &&
    !invalid
  ) {
    const rest = text.slice(0, one.at) + ' ' + text.slice(one.end)
    if (!/\d/u.test(rest) && compactCalendar(rest)) {
      const words = text.slice(0, one.at) + ' day ' + text.slice(one.end)
      const dayOffset = (Date.parse(date.value) - Date.parse(today)) / dayMs
      calendar = { words, dayOffset }
    }
  }
  return {
    date,
    slot,
    invalid,
    unsupported,
    exact,
    held,
    partial: text !== raw,
    withoutDates,
    calendar,
    implicit,
  }
}
