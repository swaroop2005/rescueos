import { cost } from '../server/db/conversations'
import { analysisResult, type AnalysisInput, type Analysis } from '../shared/interpret'
import { replyInput, writingResult, type ReplyInput, type WritingResult } from '../shared/reply'
import { checkDraft } from '../shared/reply-guard'

// Hosted mode still uses a simulated transport system and never sends raw chats.
// Set both variables only for a deployment that you own.
export const endpoint = process.env.RESCUE_ORIGIN
const key = process.env.RESCUE_ADMIN_KEY
export const configured = Boolean(endpoint && key && new URL(endpoint).protocol === 'https:')
export const inference = { calls: 0, errors: 0, gemma: 0, qwen: 0, estimated: 0, duration: 0 }
async function request<T extends Analysis | WritingResult>(
  method: 'interpret' | 'compose',
  input: AnalysisInput | ReplyInput,
  parse: (raw: unknown) => T,
) {
  if (!endpoint || !key || new URL(endpoint).protocol !== 'https:')
    throw new Error('Missing deployment')
  try {
    const r = await fetch(new URL('/api/admin/' + method, endpoint), {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        'User-Agent': 'RescueOS Pilot Evaluation',
      },
      redirect: 'error',
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(13000),
    })
    if (!r.ok) throw new Error('Provider unavailable')
    const result = parse(await r.json())
    inference.calls++
    inference[result.provider]++
    inference.estimated += cost(result)
    inference.duration += result.ms
    return result
  } catch {
    inference.errors++
    throw new Error('Model call unavailable')
  }
}

export const hosted = (input: AnalysisInput) =>
  request('interpret', input, (raw) => analysisResult.parse(raw))
export async function hostWriter(raw: ReplyInput) {
  const input = replyInput.parse(raw)
  const result = await request('compose', input, (value) => writingResult.parse(value))
  return { ...result, draft: checkDraft(input, result.draft) }
}
