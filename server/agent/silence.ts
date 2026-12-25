import type { Phase, Policy } from '../../shared/domain'

export function dueStep(
  input: {
    phase: Phase
    opened: number
    reminded?: number
    replied: boolean
    suppressed: boolean
    owner: boolean
    policy: Policy
  },
  now: number,
) {
  if (input.phase !== 'waiting' || input.replied || input.suppressed || input.owner) return null
  if (input.reminded === undefined)
    return now >= input.opened + input.policy.remindAfter * 60000 ? 'reminder' : null
  return now >= Math.max(input.opened + input.policy.escalateAfter * 60000, input.reminded + 60000)
    ? 'handover'
    : null
}
