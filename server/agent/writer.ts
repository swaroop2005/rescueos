import {
  replyInput,
  writingResult,
  type ReplyInput,
  type ReplyTask,
  type WriteReply,
  type WritingResult,
} from '../../shared/reply'
import { checkDraft } from '../../shared/reply-guard'
import type { Policy } from '../../shared/domain'
import type { Decision } from './engine'
import { GEMMA, QWEN } from '../../shared/interpret'

// A local closure owns the facts and layout. It is never serialized. Passing
// no sentence renders the complete, safe reply even with no model service.
export type Wording = {
  task: ReplyTask
  render: (sentence?: string) => string
  cue?: ReplyInput['cue']
}
export function phrase(task: ReplyTask, render: Wording['render'], cue?: Wording['cue']): Wording {
  return { task, render, cue }
}
export type Planned = Decision & {
  voice?: {
    wording: Wording
    intro: string
    // A factual prefix (e.g. the order identity) cannot be replaced by prose.
    fixed: string
    cue: ReplyInput['cue']
  }
}
type Meter = Pick<WritingResult, 'input' | 'output' | 'ms' | 'provider'> & { model: string }
export type Writing = {
  task: ReplyTask
  result: 'generated' | 'reused' | 'rejected' | 'unavailable'
  usage?: Meter
  provider?: Meter['provider']
}
const deadline = 4400
async function withinBudget(write: WriteReply, input: ReplyInput) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      write(input),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(Error('Writing timeout')), deadline)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export async function wordDecision(
  planned: Planned,
  policy: Policy,
  write?: WriteReply,
): Promise<Decision> {
  const { voice, ...decision } = planned
  // An approval, opt-out or takeover must never wait on reply generation.
  if (
    !write ||
    !voice ||
    decision.execute ||
    decision.outcome ||
    !['active', 'review'].includes(decision.phase) ||
    !policy.languages.includes(decision.state.lang)
  )
    return decision
  const { wording, intro, fixed, cue } = voice
  const { task } = wording
  try {
    const input = replyInput.parse({
      task,
      cue: wording.cue ?? cue,
      language: decision.state.lang,
      tone: policy.tone,
    })
    const response = await withinBudget(write, Object.freeze(input))
    const result = writingResult.parse({
      draft: response.draft,
      provider: response.provider,
      input: response.input,
      output: response.output,
      ms: response.ms,
    })
    const { provider, input: tokens, output, ms } = result
    const usage = response.cached
      ? undefined
      : { provider, model: provider === 'gemma' ? GEMMA : QWEN, input: tokens, output, ms }
    const checked = checkDraft(input, result.draft)
    if (!checked) return { ...decision, writing: { task, result: 'rejected', provider, usage } }
    const lead = checked.ack ? checked.ack + ' ' : intro
    const text = lead + fixed + wording.render(checked.text)
    return {
      ...decision,
      text,
      writing: { task, result: response.cached ? 'reused' : 'generated', provider, usage },
    }
  } catch {
    return { ...decision, writing: { task, result: 'unavailable' } }
  }
}

// Reuse only service-validated, generic prose. No filled-in sentence, customer
// input, profile, recipient, key or approval is stored here. Each warm isolate
// has its own small cache. Never share an in-flight request across Workers.
export function reusableWriter(now = Date.now) {
  const cache = new Map<string, { value: WritingResult; until: number }>()
  let cooldown = 0
  let failures = 0
  return (write: WriteReply): WriteReply =>
    async (raw) => {
      const input = replyInput.parse(raw)
      const key = JSON.stringify(input)
      const hit = cache.get(key)
      if (hit && now() < hit.until) return { ...hit.value, cached: true }
      if (now() < cooldown) throw Error('Writer cooling down')
      try {
        const result = writingResult.parse(await write(input))
        failures = 0
        cooldown = 0
        const draft = checkDraft(input, result.draft)
        if (draft) {
          if (cache.size >= 192) cache.delete(cache.keys().next().value!)
          cache.set(key, { value: { ...result, draft }, until: now() + 10 * 60 * 1000 })
        }
        return { ...result, draft }
      } catch {
        // One timeout should not disable unrelated chats. During a sustained
        // outage pause new attempts, while still serving validated cache hits.
        if (++failures >= 2) cooldown = now() + 15000
        throw Error('Writer unavailable')
      }
    }
}
