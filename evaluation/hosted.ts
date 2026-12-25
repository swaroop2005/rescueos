import { cost } from '../server/db/conversations'
import { analysisResult, type AnalysisInput } from '../shared/interpret'

// Hosted mode still uses a simulated transport system and never sends raw chats.
// Set both variables only for a deployment that you own.
export const endpoint = process.env.RESCUE_ORIGIN
const key = process.env.RESCUE_ADMIN_KEY
export const configured = Boolean(endpoint && key && new URL(endpoint).protocol === 'https:')
export const inference = { calls: 0, errors: 0, gemma: 0, qwen: 0, estimated: 0, duration: 0 }
export async function hosted(input: AnalysisInput) {
  if (!endpoint || !key || new URL(endpoint).protocol !== 'https:')
    throw new Error('Missing deployment')
  try {
    const r = await fetch(new URL('/api/admin/interpret', endpoint), {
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
    if (!r.ok) throw new Error('Interpretation unavailable')
    const result = analysisResult.parse(await r.json())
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
