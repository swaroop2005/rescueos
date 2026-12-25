import type { Lang, Slot } from './interpret'
export type ActionKind = 'reattempt' | 'address' | 'payment-mode' | 'rto' | 'opt-out'
export type Address = { line1: string; city: string; landmark: string; pincode: string }
export type Booking = { date: string; slot: Slot; note: string }
export type Action =
  | { kind: 'reattempt'; payload: Booking }
  | { kind: 'address'; payload: Address }
  | { kind: 'payment-mode'; payload: { mode: 'prepaid' } }
  | { kind: 'rto'; payload: { reason: string } }
  | { kind: 'opt-out'; payload: Record<string, never> }
export type Phase =
  'waiting' | 'active' | 'review' | 'syncing' | 'human' | 'resolved' | 'closed' | 'opted_out'
export const reasons = {
  CUSTOMER_NOT_REACHABLE: 'Unreachable',
  ADDRESS_ISSUE: 'Address issue',
  FUTURE_DELIVERY_REQUESTED: 'Delivery deferred',
  CUSTOMER_REFUSED: 'Refused',
  COD_NOT_READY: 'Cash unavailable',
} as const
export type Reason = keyof typeof reasons
export type Policy = {
  tone: 'friendly' | 'formal' | 'concise'
  languages: Lang[]
  allowed: Exclude<ActionKind, 'opt-out'>[]
  remindAfter: number
  escalateAfter: number
}
