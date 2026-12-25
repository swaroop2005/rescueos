import type { Action } from '../../shared/domain'
import { command } from './understand'
import { readTime } from './time'

export function isAffirmative(text: string) {
  return (
    command(text).yes &&
    !/^(?:thank you|thanks?|please|ji|hai|karo|करें|ہے|yes no|no yes)[.!,।\s]*$/i.test(text)
  )
}

// These are complete restatements of the particular action under review.
// They have no authority on their own. A separate affirmative must precede
// the restatement, and every word in the reply must be accounted for.
const restatement = {
  'payment-mode': [
    /^send (?:me )?(?:(?:a|the) )?(?:(?:upi|payment) )?link$/,
    /^(?:change|switch|convert) (?:me |it )?to prepaid$/,
    /^(?:payment )?link bhej (?:do|dena|dijiye)$/,
    /^(?:पेमेंट )?लिंक भेज (?:दो|दें|दीजिए)$/u,
    /^(?:லிங்க்|இணைப்பை) அனுப்புங்கள்$/u,
  ],
  address: [
    /^(?:(?:my|the|this) )?(?:new |updated |corrected )?address(?: is (?:right|correct))?$/,
    /^(?:pata|address) (?:theek|sahi) hai$/,
    /^(?:पता|एड्रेस) सही है$/u,
    /^முகவரி சரி$/u,
  ],
  rto: [
    /^(?:cancel|return)$/,
    /^(?:cancel|return) kar (?:do|dena|dijiye)$/,
    /^(?:रद्द|वापस) कर (?:दो|दें|दीजिए)$/u,
    /^ரத்து செய்யுங்கள்$/u,
    /^(?:return|cancel) (?:it|this|(?:the |this |my )?(?:order|shipment|parcel|package))$/,
    /^(?:send|take) (?:it |the parcel )?back$/,
    /^(?:wapas|vapas) bhej (?:do|dena|dijiye)$/,
    /^वापस भेज (?:दो|दें|दीजिए)$/u,
    /^திருப்பி அனுப்புங்கள்$/u,
  ],
}

export function acceptsProposal(text: string, proposal: Action, now: number) {
  if (text.length > 120 || /[?？]/u.test(text)) return false
  if (proposal.kind === 'opt-out') return false
  if (proposal.kind === 'reattempt') {
    const t = readTime(text, now)
    const { date, slot } = t
    if (
      t.held ||
      t.partial ||
      t.invalid ||
      t.unsupported ||
      t.exact ||
      date.denied ||
      slot.denied ||
      date.conflict ||
      slot.conflict
    )
      return false
    if (!date.value && !slot.value) return false
    if (date.value && date.value !== proposal.payload.date) return false
    if (slot.value && slot.value !== proposal.payload.slot) return false
    const remaining = t
      .withoutDates()
      .replace(/\b(?:for|on|in the|ko|mein)\b|(?:^|\s)को(?=\s|$)/gu, ' ')
    return isAffirmative(remaining.trim())
  }

  const words = text
    .replace(/[.!।,]+/gu, ' ')
    .trim()
    .replace(/\s+/gu, ' ')
    .replace(/ (?:please|pls|thanks|जी|நன்றி)$/u, '')
    .split(' ')
  for (let split = 1; split <= Math.min(words.length - 1, 6); split++) {
    const instruction = words.slice(split).join(' ')
    if (
      restatement[proposal.kind].some((r) => r.test(instruction)) &&
      isAffirmative(words.slice(0, split).join(' '))
    )
      return true
  }
  return false
}
