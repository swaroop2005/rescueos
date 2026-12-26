import { describe, it, expect, vi, afterEach } from 'vitest'
import service from '../mcp'
import { interpret } from '../mcp/models'
import { analyze } from '../server/agent/mcp'
import { decide, initial } from '../server/agent/engine'
import { defaultPolicy } from '../server/agent/policy'
import type { AnalysisInput } from '../shared/interpret'

const input: AnalysisInput = {
  provider: 'auto',
  language: 'en',
  words: 'i am home now can the driver come back',
  context: 'delivery',
}
const inference = { goal: 'delivery', day: null, slot: null, ambiguous: false }
const example = { response: inference, usage: { prompt_tokens: 27, completion_tokens: 18 } }
const context = {
  brand: 'Secret sample brand',
  reason: 'CUSTOMER_NOT_REACHABLE' as const,
  city: 'UnseenCity',
  awb: 'PRIVATE-XYZ',
  remark: 'Private courier remark',
  policy: defaultPolicy,
}
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
describe('private MCP boundary with simulated inference', () => {
  it('passes only approved terms through the real MCP SDK handshake and uses a model hint to ask for a date', async () => {
    const protocol: string[] = []
    const run = vi.fn(async (_model: string, _request: unknown) => example)
    const binding = {
      fetch: async (r: Request) => {
        const call = await r.clone().json()
        expect(r.headers.get('authorization')).toBeNull()
        expect(r.url).toBe('https://intelligence/mcp')
        protocol.push(call.method)
        return service.fetch(r, { AI: { run } })
      },
    }
    const d = await decide(
      context,
      initial(context),
      'UnknownPerson here. I am home now. Can the driver come back?',
      {
        now: Date.now(),
        serviceable: async () => true,
        analyze: (req) => analyze(binding, req),
      },
    )
    expect(protocol).toEqual(['initialize', 'notifications/initialized', 'tools/call'])
    expect(run).toHaveBeenCalledOnce()
    const request = run.mock.calls[0]![1] as { messages: { content: string }[] }
    expect(JSON.parse(request.messages[1]!.content)).toEqual({
      words: input.words,
      language: 'en',
      context: 'delivery',
    })
    expect(JSON.stringify(request)).not.toMatch(
      /Secret sample|UnknownPerson|UnseenCity|PRIVATE-XYZ|courier remark/,
    )
    const offline = await decide(
      context,
      initial(context),
      'UnknownPerson here. I am home now. Can the driver come back?',
      { now: Date.now(), serviceable: async () => true },
    )
    expect(offline.event).toBe('Clarification requested')
    expect(d.event).toBe('Date needed')
    expect(d.ai?.provider).toBe('gemma')
    expect(d.interpretation).toBe('Intent suggested')
    expect(d.execute).toBeUndefined()
  })
  it('passes a computed offset through the SDK without the original number or delivery record', async () => {
    const run = vi.fn(async (_model: string, _request: unknown) => ({
      ...example,
      response: { ...inference, day: 3, slot: 'evening' },
    }))
    const binding = { fetch: (r: Request) => service.fetch(r, { AI: { run } }) }
    const d = await decide(context, initial(context), '29 after work?', {
      now: Date.parse('2026-12-26T10:00:00+05:30'),
      serviceable: async () => true,
      analyze: (req) => analyze(binding, req),
    })
    expect(run).toHaveBeenCalledOnce()
    const body = run.mock.calls[0]![1] as { messages: { content: string }[] }
    expect(JSON.parse(body.messages[1]!.content)).toEqual({
      context: 'delivery',
      language: 'en',
      words: 'day after work',
      dayOffset: 3,
    })
    expect(d.state.proposal).toMatchObject({ payload: { date: '2026-12-29', slot: 'evening' } })
    expect(d.execute).toBeUndefined()
  })
  it.each([-1, 1.5, 4, 29])(
    'rejects an invalid day offset of %s before inference',
    async (dayOffset) => {
      const run = vi.fn(async () => example)
      const binding = { fetch: (r: Request) => service.fetch(r, { AI: { run } }) }
      await expect(analyze(binding, { ...input, dayOffset })).rejects.toThrow()
      expect(run).not.toHaveBeenCalled()
    },
  )
  it('rejects unexpected data at the private service even when bypassing local filtering', async () => {
    const run = vi.fn(async () => example)
    const binding = { fetch: (r: Request) => service.fetch(r, { AI: { run } }) }
    await expect(
      analyze(binding, { ...input, words: 'please deliver today at 0000000000' }),
    ).rejects.toThrow()
    expect(run).not.toHaveBeenCalled()
  })
  it('falls back after a malformed provider answer, never passing the backup a raw transcript', async () => {
    const send = vi.fn(async (_target: unknown, _init: RequestInit) =>
      Response.json({ choices: [{ message: { content: JSON.stringify(inference) } }] }),
    )
    vi.stubGlobal('fetch', send)
    const answer = await interpret(
      { AI: { run: async () => ({ response: { goal: 'side_effect' } }) }, GROQ_KEY: 'test-only' },
      input,
    )
    expect(answer.provider).toBe('qwen')
    expect(send).toHaveBeenCalledOnce()
    const [target, options] = send.mock.calls[0]!
    expect(target).toBe('https://api.groq.com/openai/v1/chat/completions')
    expect(options.redirect).toBe('manual')
    const body = JSON.parse(String(options.body))
    expect(body.tools).toBeUndefined()
    expect(JSON.parse(body.messages[1].content)).toEqual({
      context: 'delivery',
      language: 'en',
      words: input.words,
    })
  })
  it('allows the backup to interpret a masked day when Gemma is too slow', async () => {
    vi.useFakeTimers()
    let primary: AbortSignal | undefined
    const send = vi.fn(async (_target: unknown, _init: RequestInit) =>
      Response.json({
        choices: [
          { message: { content: JSON.stringify({ ...inference, day: 3, slot: 'evening' }) } },
        ],
      }),
    )
    vi.stubGlobal('fetch', send)
    const result = interpret(
      {
        AI: {
          run: (_model, _data, options) => {
            primary = options?.signal
            return new Promise(() => {}) // Ignores cancellation as a stalled transport could.
          },
        },
        GROQ_KEY: 'test-only',
      },
      { ...input, words: 'day after work', dayOffset: 3 },
    )
    await vi.advanceTimersByTimeAsync(2799)
    expect(send).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(2)
    expect(primary?.aborted).toBe(true)
    expect((await result).provider).toBe('qwen')
    expect(send).toHaveBeenCalledOnce()
    const body = JSON.parse(String(send.mock.calls[0]![1].body))
    expect(JSON.parse(body.messages[1].content)).toEqual({
      context: 'delivery',
      language: 'en',
      words: 'day after work',
      dayOffset: 3,
    })
    expect(vi.getTimerCount()).toBe(0)
  })
  it.each(['seconds', 'date', 'missing'] as const)(
    'honours Groq rate limiting with a %s Retry-After',
    async (format) => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date('2026-12-26T12:00:00Z'))
      const cool = format === 'missing' ? 60000 : 8000
      const value = format === 'date' ? new Date(Date.now() + cool).toUTCString() : '8'
      const send = vi
        .fn()
        .mockResolvedValueOnce(
          new Response('limited', {
            status: 429,
            headers: format === 'missing' ? {} : { 'Retry-After': value },
          }),
        )
        .mockResolvedValueOnce(
          Response.json({ choices: [{ message: { content: JSON.stringify(inference) } }] }),
        )
      vi.stubGlobal('fetch', send)
      const run = vi
        .fn()
        .mockRejectedValueOnce(new Error('overloaded'))
        .mockImplementationOnce(
          () => new Promise((resolve) => setTimeout(() => resolve(example), 3200)),
        )
        .mockRejectedValue(new Error('overloaded'))
      const env = { AI: { run }, GROQ_KEY: 'dummy' }
      await expect(interpret(env, input)).rejects.toThrow('provider returned 429')
      // During cooldown Gemma has the extra time the backup would have used.
      const delayed = interpret(env, input)
      await vi.advanceTimersByTimeAsync(3201)
      expect((await delayed).provider).toBe('gemma')
      await vi.advanceTimersByTimeAsync(cool - 3202)
      await expect(interpret(env, input)).rejects.toThrow('provider returned 429')
      expect(send).toHaveBeenCalledOnce()
      await vi.advanceTimersByTimeAsync(1)
      expect((await interpret(env, input)).provider).toBe('qwen')
      expect(send).toHaveBeenCalledTimes(2)
      expect(vi.getTimerCount()).toBe(0)
    },
  )
  it('clears the deadline on fast success and never calls the backup', async () => {
    vi.useFakeTimers()
    const send = vi.fn()
    vi.stubGlobal('fetch', send)
    const result = await interpret(
      { AI: { run: async () => example }, GROQ_KEY: 'test-only' },
      input,
    )
    expect(result.provider).toBe('gemma')
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(6500)
    expect(send).not.toHaveBeenCalled()
  })
  it('never delegates assent, opt-out, financial promises, credentials or free-form addresses', async () => {
    const spy = vi.fn().mockRejectedValue(Error('No provider'))
    for (const t of [
      'yes',
      'STOP',
      'discount please',
      'My phone is 0000000000',
      'OTP 123456',
      'My new address is Flat 8, Lake Road near school, Chennai 600020',
      'किराया मुफ्त होगा?',
    ]) {
      await decide(context, initial(context), t, {
        now: Date.now(),
        serviceable: async () => true,
        analyze: spy,
      })
    }
    expect(spy).not.toHaveBeenCalled()
  })
  it('keeps confirmations usable with both providers offline', async () => {
    const bad = { fetch: async () => new Response(null, { status: 503 }) }
    const tools = {
      now: Date.parse('2026-12-21T12:00:00+05:30'),
      serviceable: async () => true,
      analyze: (i: AnalysisInput) => analyze(bad, i),
    }
    const d = await decide(context, initial(context), 'tomorrow evening please', tools)
    expect(d.state.proposal?.kind).toBe('reattempt')
    expect(d.interpretation).toBe('Local fallback')
    expect((await decide(context, d.state, 'yes', tools)).execute).toEqual(d.state.proposal)
  })
})

describe('private conversation plan', () => {
  it('allows a typed memory of the last question, without a raw message or delivery record', async () => {
    const run = vi.fn(async (_model: string, _request: unknown) => ({
      ...example,
      response: {
        ...inference,
        move: 'request',
        cue: 'once the shift ends',
        slot: 'evening',
      },
    }))
    const binding = { fetch: (r: Request) => service.fetch(r, { AI: { run } }) }
    const tools = {
      now: Date.parse('2026-12-21T10:00:00+05:30'),
      serviceable: async () => true,
      analyze: (value: AnalysisInput) => analyze(binding, value),
    }
    const first = await decide(context, initial(context), 'Tuesday', tools)
    const second = await decide(context, first.state, 'Once the shift ends', tools)
    const body = run.mock.calls.at(-1)![1] as { messages: { content: string }[] }
    expect(JSON.parse(body.messages[1]!.content)).toEqual({
      context: 'delivery',
      language: 'en',
      words: 'once the shift ends',
      previous: { waitingFor: 'slot', dayOffset: 1 },
    })
    expect(second.state.proposal).toMatchObject({ kind: 'reattempt', payload: { slot: 'evening' } })
    expect(second.execute).toBeUndefined()
  })
  it.each([
    { waitingFor: 'review', line1: 'Unknown street' },
    { waitingFor: 'day', dayOffset: 30 },
    { waitingFor: 'slot', slot: 'overnight' },
    { waitingFor: 'review', about: 'secret_profile' },
    { waitingFor: 'free-form-text' },
  ])('rejects untrusted state before it reaches a provider', async (previous) => {
    const run = vi.fn(async () => example)
    const binding = { fetch: (r: Request) => service.fetch(r, { AI: { run } }) }
    await expect(analyze(binding, { ...input, previous } as AnalysisInput)).rejects.toThrow()
    expect(run).not.toHaveBeenCalled()
  })
  it('drops unsafe prose, extra commands and an invented cue at the service', async () => {
    const run = vi.fn(async () => ({
      response: {
        ...inference,
        move: 'order_info',
        question: 'Do you want a guaranteed refund?',
        cue: 'at sunset',
        execute: 'return',
        approved: true,
        tracking: 'invented',
      },
    }))
    const result = await interpret({ AI: { run } }, input)
    expect(result.observation).toEqual({ ...inference, move: 'order_info' })
  })
})
