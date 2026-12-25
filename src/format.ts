import type { ActionKind, Phase, Reason } from '../shared/domain'
import type { Lang } from '../shared/interpret'

const zone = 'Asia/Kolkata'
export const languages: Record<Lang, string> = {
  en: 'English',
  hi: 'Hindi',
  hinglish: 'Hinglish',
  ta: 'Tamil',
}
export const nativeNames: Record<Lang, string> = {
  en: 'English',
  hi: 'हिंदी',
  hinglish: 'Hinglish',
  ta: 'தமிழ்',
}
export const palette: Record<Reason, string> = {
  CUSTOMER_NOT_REACHABLE: '#0d9c88',
  ADDRESS_ISSUE: '#627ae2',
  FUTURE_DELIVERY_REQUESTED: '#ee9d3d',
  CUSTOMER_REFUSED: '#ea7278',
  COD_NOT_READY: '#a17add',
}
export const phaseNames: Record<Phase, string> = {
  waiting: 'Awaiting reply',
  human: 'Needs agent',
  syncing: 'Verifying',
  active: 'In progress',
  review: 'Confirming',
  resolved: 'Resolved',
  closed: 'Closed',
  opted_out: 'Opted out',
}
export const outcomeNames: Record<ActionKind | string, string> = {
  'opt-out': 'Opted out',
  address: 'Address updated',
  'payment-mode': 'Prepaid requested',
  rto: 'Return confirmed',
  reattempt: 'Reattempt scheduled',
  close_politely: 'Closed politely',
  operator: 'Closed by operator',
  suppressed: 'Contact suppressed',
}
export const count = (v: number) => v.toLocaleString('en-IN')
export const money = (value: number) =>
  '₹' + value.toLocaleString('en-IN', { maximumFractionDigits: 2 })
export function duration(v: number | null) {
  if (v == null) return '—'
  if (v < 60) return Math.max(1, Math.round(v)) + 's'
  const min = Math.floor(v / 60)
  const hrs = Math.floor(min / 60)
  if (!hrs) return min + 'm'
  return hrs + 'h' + (min % 60 ? ' ' + (min % 60) + 'm' : '')
}
export function ago(value: string | undefined) {
  if (!value) return 'Not synced yet'
  const secs = (Date.now() - Date.parse(value)) / 1000
  if (secs < 60) return 'Just now'
  if (secs < 3600) return Math.floor(secs / 60) + 'm ago'
  if (secs < 86400) return Math.floor(secs / 3600) + 'h ago'
  return Math.floor(secs / 86400) + 'd ago'
}
const clock = new Intl.DateTimeFormat('en-IN', {
  timeZone: zone,
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
})
const day = new Intl.DateTimeFormat('en-GB', { timeZone: zone, day: 'numeric', month: 'short' })
export const time = (v: string) => clock.format(new Date(v)).toUpperCase()
export const dayLabel = (v: string) => day.format(new Date(v))
export const stamp = (v: string) => dayLabel(v) + ' · ' + time(v)
export const humanize = (s: string) =>
  s
    .toLowerCase()
    .replaceAll('_', ' ')
    .replace(/^./, (l) => l.toUpperCase())
export const initials = (name: string) =>
  name
    .split(' ')
    .map((v) => v.charAt(0))
    .join('')
    .slice(0, 2)
    .toUpperCase()
