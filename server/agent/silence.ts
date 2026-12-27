import type { Phase, Policy } from '../../shared/domain'

export function nextDeadline(opened: number, reminded: number | undefined, policy: Policy) {
  return reminded === undefined
    ? opened + policy.remindAfter * 60000
    : Math.max(opened + policy.escalateAfter * 60000, reminded + 60000)
}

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
  if (now < nextDeadline(input.opened, input.reminded, input.policy)) return null
  return input.reminded === undefined ? 'reminder' : 'handover'
}
