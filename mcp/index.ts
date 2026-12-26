import { safeWords } from '../shared/vocabulary'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import { analysisInput } from '../shared/interpret'
import { replyInput } from '../shared/reply'
import { interpret, compose, type ModelEnv } from './models'

export default {
  async fetch(request: Request, env: ModelEnv) {
    const url = new URL(request.url)
    if (url.pathname !== '/mcp' || request.method !== 'POST')
      return new Response(null, { status: 405 })
    const server = new McpServer({ name: 'rescueos-intelligence', version: '1.0.0' })
    server.registerTool(
      'interpret_delivery',
      {
        description:
          'Infer a delivery goal from approved vocabulary. No shipment access or write capabilities.',
        inputSchema: analysisInput.shape,
      },
      async (input) => {
        try {
          if (safeWords(input.words) !== input.words) throw new Error('unsafe vocabulary')
          const result = await interpret(env, input)
          return { content: [{ type: 'text', text: JSON.stringify(result) }] }
        } catch (e) {
          const category =
            e instanceof Error
              ? /^(provider returned [0-9]+|missing provider)$/.test(e.message)
                ? e.message
                : e.name
              : 'Unknown'
          return { isError: true, content: [{ type: 'text', text: category }] }
        }
      },
    )
    server.registerTool(
      'write_reply',
      {
        description:
          'Write the next customer-facing sentence for a validated task. Enum values only.',
        inputSchema: replyInput,
      },
      async (input) => {
        try {
          const result = await compose(env, input)
          return { content: [{ type: 'text', text: JSON.stringify(result) }] }
        } catch {
          return { isError: true, content: [{ type: 'text', text: 'Writing unavailable' }] }
        }
      },
    )
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    })
    await server.connect(transport)
    return transport.handleRequest(request)
  },
}
