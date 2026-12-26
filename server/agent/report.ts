import { normalize } from './time'

// Keep the original courier statement intact. A customer challenging a call,
// visit or refusal is evidence for review, never proof of misconduct or an
// instruction to return a parcel. Order-ownership disputes are separate.
const challenges = [
  /\b(?:no one|nobody|no driver|no courier|no delivery (?:agent|person)) (?:(?:ever|even) )?(?:called|came|visited|contacted|rang|knocked|attempted)\b/,
  /\b(?:agent|driver|courier|rider|delivery (?:person|boy|partner)|they|you) (?:never|did not|didn't|didnt) (?:even )?(?:call(?:ed)?|c[oa]me|arrived?|show(?:ed)? up|contact(?:ed)?|r[ia]ng|knock(?:ed)?|attempt(?:ed)?|visit(?:ed)?)\b/,
  /\b(?:i|we) (?:never|did not|didn't|didnt) (?:even )?(?:refused?|reject(?:ed)?|declined?|ask(?:ed)? for (?:a )?(?:delay|later|reschedule))\b/,
  /\b(?:false|fake|wrong|incorrect) (?:ndr|delivery attempt|delivery report|refusal|status|remark)\b/,
  /\b(?:kisi|agent|courier|driver) ne (?:mujhe )?(?:call|phone|contact) (?:bhi )?(?:nahi|nhi|nahin) (?:kiya|kia)\b/,
  /\b(?:koi (?:bhi )?(?:aaya hi nahi|nahi aaya|nhi aaya)|maine (?:mana|refuse) (?:nahi|nhi) (?:kiya|kia))\b/,
  /(?:किसी|एजेंट|ड्राइवर) ने (?:मुझे )?(?:कॉल|फोन|फ़ोन) (?:भी )?नहीं (?:किया|की)|कोई (?:भी )?नहीं आया|मैंने मना नहीं किया/u,
  /யாரும் (?:அழைக்கவில்லை|வரவில்லை|போன் செய்யவில்லை)|நான் (?:மறுக்கவில்லை|நிராகரிக்கவில்லை)/u,
]
export const disputedLabel = 'Customer disputes courier report'
export function disputesReport(text: string) {
  const t = normalize(text)
  return challenges.some((pattern) => pattern.test(t))
}
