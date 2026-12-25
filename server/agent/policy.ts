import { z } from 'zod'
import { langs } from '../../shared/interpret'
import type { Policy, ActionKind } from '../../shared/domain'

export const policySchema = z
  .object({
    tone: z.enum(['friendly', 'concise', 'formal']),
    languages: z.array(z.enum(langs)).min(1).max(4),
    allowed: z.array(z.enum(['reattempt', 'payment-mode', 'address', 'rto'])).max(4),
    remindAfter: z.number().int().min(5).max(720),
    escalateAfter: z.number().int().min(10).max(1440),
  })
  .strict()
  .refine(
    (p) =>
      p.escalateAfter > p.remindAfter &&
      new Set(p.languages).size === p.languages.length &&
      new Set(p.allowed).size === p.allowed.length,
  )
export const defaultPolicy: Policy = {
  tone: 'friendly',
  languages: [...langs],
  allowed: ['reattempt', 'address', 'payment-mode', 'rto'],
  remindAfter: 30,
  escalateAfter: 60,
}
// Demonstration tones only. No brand may override safety or opt-out.
export const brands = [
  'The Souled Store',
  'Bombay Shaving Co',
  'boAt',
  'Lenskart Lite',
  'Sugar Cosmetics',
  'Snitch',
  'Wakefit',
  'Bewakoof',
  'Plum',
  'Mamaearth',
].sort()
export function policyFor(brand: string, config?: unknown): Policy {
  if (config) return policySchema.parse(config)
  const tone = brand === 'Lenskart Lite' ? 'formal' : brand === 'boAt' ? 'concise' : 'friendly'
  return { ...defaultPolicy, tone }
}
export function permitted(policy: Policy, kind: ActionKind) {
  return kind === 'opt-out' || policy.allowed.includes(kind)
}
