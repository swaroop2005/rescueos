import { analysisResult, type AnalysisInput } from '../../shared/interpret'

export interface PrivateBinding {
  fetch(input: Request): Promise<Response>
}

// A small stateless Streamable HTTP client for our private service binding.
// The Worker never forwards a public request, header or credential to this service.
export async function analyze(binding: PrivateBinding, input: AnalysisInput) {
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
    if (json.result?.isError) throw new Error('Model: ' + json.result.content?.[0]?.text)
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
  const result = await send('tools/call', 2, { name: 'interpret_delivery', arguments: input })
  return analysisResult.parse(JSON.parse(result?.content?.[0]?.text ?? 'null'))
}
