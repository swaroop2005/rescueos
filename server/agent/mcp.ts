import { analysisResult, type AnalysisInput } from '../../shared/interpret'

import { replyInput, writingResult, type ReplyInput } from '../../shared/reply'
import { checkDraft } from '../../shared/reply-guard'

export interface PrivateBinding {
  fetch(input: Request): Promise<Response>
}

// A small stateless Streamable HTTP client for our private service binding.
// The Worker never forwards a public request, header or credential to this service.
async function call(
  binding: PrivateBinding,
  name: 'interpret_delivery' | 'write_reply',
  input: AnalysisInput | ReplyInput,
) {
  const signal = AbortSignal.timeout(6500)
  let version = '2025-06-18'
  const send = async (method: string, id?: number, params?: unknown) => {
    const response = await binding.fetch(
      new Request('https://intelligence/mcp', {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          'MCP-Protocol-Version': version,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
      }),
    )
    if (!response.ok) throw new Error('MCP unavailable')
    if (id === undefined) {
      await response.body?.cancel()
      return
    }
    const json = (await response.json()) as {
      id: number
      error?: object
      result?: { protocolVersion?: string; isError?: boolean; content?: { text: string }[] }
    }
    if (json.result?.isError) throw new Error('Model unavailable')
    if (json.error || json.id !== id) throw new Error('MCP failure')
    return json.result
  }
  const init = await send('initialize', 1, {
    protocolVersion: version,
    capabilities: {},
    clientInfo: { name: 'rescueos', version: '1.0.0' },
  })
  if (!init?.protocolVersion) throw new Error('MCP handshake failed')
  version = init.protocolVersion
  await send('notifications/initialized')
  const result = await send('tools/call', 2, { name, arguments: input })
  return JSON.parse(result?.content?.[0]?.text ?? 'null') as unknown
}
export async function analyze(binding: PrivateBinding, input: AnalysisInput) {
  return analysisResult.parse(await call(binding, 'interpret_delivery', input))
}
export async function compose(binding: PrivateBinding, raw: ReplyInput) {
  const input = replyInput.parse(raw)
  const result = writingResult.parse(await call(binding, 'write_reply', input))
  return { ...result, draft: checkDraft(input, result.draft) }
}
