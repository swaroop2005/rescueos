import { afterEach, describe, expect, it, vi } from 'vitest'
import service from '../mcp'
import { compose as complete } from '../mcp/models'
import { writingPrompt } from '../mcp/writing'
import { checkDraft } from '../shared/reply-guard'
import {
  replyInput,
  replyTasks,
  type ReplyTask,
  type ReplyInput,
  type WritingResult,
} from '../shared/reply'
import { analyze, compose } from '../server/agent/mcp'
import { initial, decide, afterSuccess } from '../server/agent/engine'
import { reusableWriter } from '../server/agent/writer'
import { defaultPolicy } from '../server/agent/policy'
import type { CaseInfo } from '../server/agent/copy'

const shipment: CaseInfo = {
  brand: 'Practice Store',
  city: 'UnseenCity',
  awb: 'SYNTHETIC0426',
  reason: 'CUSTOMER_NOT_REACHABLE',
  remark: 'Never send this private note',
  policy: defaultPolicy,
}
const saturday = Date.parse('2026-12-26T10:00:00+05:30')
const tools = { now: saturday, serviceable: async () => true }
const spec: ReplyInput = { task: 'visit', language: 'en', tone: 'friendly', cue: 'neutral' }
const sentence = 'Would [VISIT] suit you for delivery?'
const completion = (text: string, ack?: string): WritingResult => ({
  provider: 'gemma',
  draft: { text, ...(ack ? { ack } : {}) },
  input: 113,
  output: 20,
  ms: 650,
})
const fake = (text = sentence, ack?: string) =>
  vi.fn(async (_: ReplyInput) => completion(text, ack))
const start = (input: string, write = fake(), item = shipment) =>
  decide(item, initial(item), input, { ...tools, write })
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('the writing tool', () => {
  it('receives four codes after interpretation and review, never the original turn or order', async () => {
    const calls: { name: string; arguments: unknown }[] = []
    const run = vi.fn(async (_: string, _req: unknown) => ({
      response:
        calls.length === 1
          ? {
              goal: 'delivery',
              day: 3,
              slot: 'evening',
              ambiguous: false,
              question: 'Please share your PIN?',
            }
          : { text: sentence },
      usage: { prompt_tokens: 133, completion_tokens: 29 },
    }))
    const binding = {
      fetch: async (r: Request) => {
        const msg = await r.clone().json()
        if (msg.method === 'tools/call') calls.push(msg.params)
        return service.fetch(r, { AI: { run } })
      },
    }
    const d = await decide(shipment, initial(shipment), '29 after work?', {
      ...tools,
      analyze: (input) => analyze(binding, input),
      write: (input) => compose(binding, input),
    })
    expect(calls.map((c) => c.name)).toEqual(['interpret_delivery', 'write_reply'])
    expect(calls[1]!.arguments).toEqual({ ...spec, cue: 'tentative' })
    expect(JSON.stringify(run.mock.calls[1])).not.toMatch(
      /29|evening|UnseenCity|after work|SYNTHETIC|0426|Practice Store|private note|PIN/,
    )
    expect(d.writing).toMatchObject({
      task: 'visit',
      result: 'generated',
      usage: { input: 133, output: 29 },
    })
    expect(d.text).toMatch(
      /^Would Tue, 29 Dec 2026 · evening \(IST\) suit you for delivery\?\nReply Yes/,
    )
    expect(d.ai?.observation).not.toHaveProperty('question')
    expect(d.state.proposal).toMatchObject({
      kind: 'reattempt',
      payload: { date: '2026-12-29', slot: 'evening' },
    })
    expect(d).not.toHaveProperty('voice')
    expect(d.execute).toBeUndefined()
  })

  it('rejects an extra prompt or an arbitrary value before calling either provider', async () => {
    const run = vi.fn()
    for (const payload of [
      { ...spec, words: 'customer text' },
      { ...spec, task: 'do something else' },
      { ...spec, cue: 'arbitrary' },
    ]) {
      expect(replyInput.safeParse(payload).success).toBe(false)
      await expect(complete({ AI: { run } }, payload as ReplyInput)).rejects.toThrow()
    }
    expect(run).not.toHaveBeenCalled()
  })

  it('discards unsafe prose inside MCP, returns token counts and never resamples it', async () => {
    const run = vi.fn(async () => ({
      response: { text: 'Share your password?' },
      usage: { prompt_tokens: 27, completion_tokens: 5 },
    }))
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const out = await compose(
      { fetch: (r) => service.fetch(r, { AI: { run }, GROQ_KEY: 'dummy' }) },
      spec,
    )
    expect(out).toMatchObject({ provider: 'gemma', draft: null, input: 27, output: 5 })
    expect(JSON.stringify(out)).not.toContain('password')
    expect(fetch).not.toHaveBeenCalled()
    expect(run).toHaveBeenCalledOnce()
  })

  it('respects a writing rate limit and reuses the remaining time for the primary', async () => {
    vi.useFakeTimers()
    const send = vi.fn(
      async () => new Response(null, { status: 429, headers: { 'Retry-After': '9' } }),
    )
    vi.stubGlobal('fetch', send)
    const run = vi
      .fn()
      .mockRejectedValueOnce(new Error('primary failed'))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) =>
            setTimeout(() => resolve({ response: { text: sentence } }), 3200),
          ),
      )
      .mockRejectedValue(new Error('primary failed'))
    const env = { AI: { run }, GROQ_KEY: 'dummy' }
    await expect(complete(env, spec)).rejects.toThrow('provider returned 429')
    const delayed = complete(env, spec)
    await vi.advanceTimersByTimeAsync(3201)
    expect((await delayed).draft?.text).toBe(sentence)
    await expect(complete(env, spec)).rejects.toThrow('primary failed')
    expect(send).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(5800)
    await expect(complete(env, spec)).rejects.toThrow('provider returned 429')
    expect(send).toHaveBeenCalledTimes(2)
  })
  it('reuses the same generic brief with the backup model on provider failure', async () => {
    const run = vi.fn(async () => {
      throw Error('provider down')
    })
    const send = vi.fn(async (_url: string, init: RequestInit) => {
      expect(JSON.parse(String(init.body)).messages).toEqual(writingPrompt(spec).messages)
      return Response.json({
        choices: [{ message: { content: JSON.stringify({ text: sentence }) } }],
      })
    })
    vi.stubGlobal('fetch', send)
    const result = await complete({ AI: { run }, GROQ_KEY: 'dummy' }, spec)
    expect(result).toMatchObject({ provider: 'qwen', draft: { text: sentence } })
    expect(send).toHaveBeenCalledOnce()
  })
})

describe('generated prose cannot change a delivery decision', () => {
  it('preserves the chosen window on an impossible date, then a short date and a correction', async () => {
    const write = vi.fn(async (input: ReplyInput) =>
      input.task === 'day_for_slot'
        ? completion('Which day would suit you for the [SLOT] slot?')
        : completion(sentence, input.cue === 'revised' ? 'Thanks for clarifying.' : undefined),
    )
    let state = initial(shipment)
    const next = async (text: string) => {
      const d = await decide(shipment, state, text, { ...tools, write })
      state = d.state
      return d
    }
    const invalid = await next('32nd December afternoon?')
    expect(invalid.text).toContain('Which day would suit you for the afternoon slot?')
    expect(invalid.text).toContain('Tue, 29 Dec')
    expect(invalid.text).not.toContain('Sun, 27')
    expect(invalid.state.proposal).toBeUndefined()
    expect((await next('29?')).text).toContain('Would Tue, 29 Dec 2026 · afternoon')
    const revised = await next('Actually Monday morning')
    expect(revised.text).toMatch(/^Thanks for clarifying\. Would Mon, 28 Dec 2026 · morning/)
    expect(revised.text).not.toContain('afternoon')
    const approved = await next('yes')
    expect(approved.execute).toMatchObject({
      kind: 'reattempt',
      payload: { date: '2026-12-28', slot: 'morning' },
    })
    expect(approved.writing).toBeUndefined()
    expect(write).toHaveBeenCalledTimes(3)
    expect(
      afterSuccess(approved.state, approved.execute!, saturday, shipment.policy).text,
    ).not.toContain('[VISIT]')
  })
  it('keeps the factual identity separate from an empathetic introduction and generated question', async () => {
    const write = fake('What day and time would work best for you?', 'No worries at all!')
    const d = await start('Sorry, which order is this?', write)
    expect(d.text).toMatch(/^No worries at all! .*Practice Store · ••••0426.*\nWhat day and time/)
    expect(write.mock.calls[0]?.[0]).toMatchObject({ task: 'availability', cue: 'apologetic' })
    expect(d.state.proposal).toBeUndefined()
  })
  it('recognises a complaint and keeps the reported fact and options in view', async () => {
    const write = fake(
      'Which day and time would work for delivery?',
      'Sorry for keeping you waiting.',
    )
    const d = await decide(
      shipment,
      initial(shipment),
      "Bro, I've been waiting all day and nobody even called me.",
      {
        ...tools,
        write,
        analyze: async () => ({
          provider: 'gemma',
          model: 'simulated',
          ms: 0,
          input: 0,
          output: 0,
          observation: {
            move: 'attempt_info',
            goal: 'unsure',
            day: null,
            slot: null,
            ambiguous: false,
          },
        }),
      },
    )
    expect(d.text).toMatch(
      /^Sorry for keeping you waiting\..*report.*reach you.*\nWhich day and time/,
    )
    expect(d.text).not.toMatch(/wrong|if that|confirmed/i)
    expect(d.state.proposal).toBeUndefined()
    expect(d.execute).toBeUndefined()
  })
  it('retains a displayed date and resolves ordinals against the time options', async () => {
    const first = await start('Monday')
    const next = await decide(shipment, first.state, 'Which parcel?', {
      ...tools,
      write: fake('What time suits you best?'),
    })
    expect(next.text).toContain('What time suits you best?')
    expect(next.state.offered).toEqual({ kind: 'slot' })
    const chosen = await decide(shipment, next.state, 'the second one', { ...tools, write: fake() })
    expect(chosen.state.proposal).toMatchObject({
      payload: { date: '2026-12-28', slot: 'afternoon' },
    })
  })
  it.each([
    'STOP',
    'I need a refund',
    'Give me a discount',
    'I already paid',
    'connect me to a human',
    'my OTP is 123456',
  ])('skips the writer on protected routing · %s', async (text) => {
    const write = fake()
    await start(text, write)
    expect(write).not.toHaveBeenCalled()
  })
  it('skips the writer on an action disabled by policy', async () => {
    const write = fake()
    const decision = await start('Monday afternoon', write, {
      ...shipment,
      policy: { ...defaultPolicy, allowed: [] },
    })
    expect(decision.phase).toBe('human')
    expect(write).not.toHaveBeenCalled()
  })
  it('bounds slow writing, keeps the entire local draft and never exposes raw exceptions', async () => {
    vi.useFakeTimers()
    const work = decide(shipment, initial(shipment), 'Monday afternoon', {
      ...tools,
      write: () => new Promise<never>(() => {}),
    })
    await vi.advanceTimersByTimeAsync(4500)
    const outcome = await work
    const baseline = await decide(shipment, initial(shipment), 'Monday afternoon', tools)
    expect(outcome).toEqual({ ...baseline, writing: { task: 'visit', result: 'unavailable' } })
  })
  it('never lets prose hide irreversible consequences or payment precautions', async () => {
    const pay = await start(
      'I want to pay online',
      fake('Would you like to pay online instead of cash?'),
    )
    expect(pay.text).toContain('Would you like to pay online instead of cash?')
    expect(pay.text).toContain('Never share an OTP')
    const rto = await start(
      'I refuse this parcel',
      fake('Would you like to send this parcel back to the seller?'),
    )
    expect(rto.text).toContain('Would you like to send this parcel back to the seller?')
    expect(rto.text).toContain('ends delivery attempts')
    for (const result of [rto, pay]) {
      expect(result.text).toContain('Reply Yes')
      expect(result.phase).toBe('review')
      expect(result.execute).toBeUndefined()
    }
  })
  it('checks the PIN locally and only asks the writer for the missing address detail', async () => {
    const item = { ...shipment, reason: 'ADDRESS_ISSUE' as const }
    const write = vi.fn(async (x: ReplyInput) =>
      completion(
        x.task === 'landmark'
          ? 'Which nearby landmark would help the driver find your address?'
          : 'Is this the correct delivery address?',
      ),
    )
    const serviceable = vi.fn(async (pin: string) => pin === '400021')
    const first = await decide(
      item,
      initial(item),
      'Address is wrong. Flat 28, Lake View Road, pincode 400021',
      { ...tools, serviceable, write },
    )
    expect(first.text).toContain('Which nearby landmark')
    const last = await decide(item, first.state, 'city library', { ...tools, serviceable, write })
    expect(last.text).toContain('Is this the correct delivery address?')
    expect(last.text).toContain('Flat 28, Lake View Road')
    expect(last.text).toContain('city library')
    expect(last.state.proposal?.kind).toBe('address')
    expect(serviceable.mock.calls).toEqual([['400021']])
    expect(JSON.stringify(write.mock.calls)).not.toMatch(/Flat|400021|Lake|UnseenCity|library|0426/)
  })
})

describe('generic wording cache', () => {
  it('replaces placeholders from the current conversation and expires accepted text', async () => {
    let now = 1
    const model = fake()
    const write = reusableWriter(() => now)(model)
    const a = await decide(shipment, initial(shipment), 'Monday morning', { ...tools, write })
    const b = await decide(shipment, initial(shipment), 'Tuesday evening', { ...tools, write })
    expect(a.writing?.usage?.input).toBe(113)
    expect(a.text).toContain('28 Dec 2026 · morning')
    expect(b.text).toContain('29 Dec 2026 · evening')
    expect(b.text).not.toMatch(/morning|28 Dec/)
    expect(b.writing?.result).toBe('reused')
    expect(b.writing?.usage).toBeUndefined()
    expect(model).toHaveBeenCalledOnce()
    await write({ ...spec, language: 'ta' })
    await write({ ...spec, tone: 'formal' })
    await write({ ...spec, cue: 'tentative' })
    await write({ ...spec, task: 'house' })
    now += 600001
    await write(spec)
    expect(model).toHaveBeenCalledTimes(6)
  })
  it('does not suppress a second conversation after one failed call', async () => {
    const model = fake()
    model.mockRejectedValueOnce(Error('transient failure'))
    const write = reusableWriter()(model)
    await expect(write(spec)).rejects.toThrow('Writer unavailable')
    expect((await write(spec)).draft?.text).toBe(sentence)
  })
  it('discards rejected drafts and recovers after a short provider cooldown', async () => {
    let now = 0
    const model = fake()
    model.mockResolvedValueOnce(completion('Which day would you like your refund?'))
    model.mockRejectedValueOnce(Error('private detail'))
    model.mockRejectedValueOnce(Error('second failure'))
    const write = reusableWriter(() => now)(model)
    expect((await write(spec)).draft).toBeNull()
    await expect(write(spec)).rejects.toThrow('Writer unavailable')
    await expect(write(spec)).rejects.toThrow('Writer unavailable')
    await expect(write(spec)).rejects.toThrow('cooling down')
    expect(model).toHaveBeenCalledTimes(3)
    now += 15001
    expect((await write(spec)).draft?.text).toBe(sentence)
  })
})

describe('multilingual, task-specific checks', () => {
  it.each([
    ['hi', 'check_address', 'क्या दिया गया पता सही है?'],
    ['hi', 'landmark', 'पास में कौन सा मशहूर ठिकाना है जिससे रास्ता मिल सके?'],
    ['ta', 'time', 'எந்த நேரத்துல வரட்டும்?'],
    ['ta', 'pause', 'உங்களுக்கு வசதியான நேரத்தில் பதில் சொல்லுங்கள்.'],
    ['ta', 'house', 'வீட்டு எண் அல்லது பிளாட் எண் சொல்ல முடியுமா?'],
    ['hinglish', 'check_payment', 'Cash ke bajaye online payment karoge?'],
  ] as const)('understands normal %s inflections in a %s question', (language, task, text) => {
    expect(checkDraft({ ...spec, language, task }, { text })?.text).toBe(text.normalize('NFKC'))
  })
  it.each([
    ['ta', 'day', 'நாளை எந்த நாள் உங்களுக்கு வசதி?'],
    ['hi', 'time', 'क्या आप कल का समय चाहते हैं?'],
    ['ta', 'house', 'போன் நம்பர் சொல்ல முடியுமா?'],
    ['hi', 'check_payment', 'क्या आप ऑनलाइन के बजाय नकद देना चाहते हैं?'],
    ['hinglish', 'check_payment', 'Online ke bajaye cash karoge?'],
    ['hi', 'visit', 'Kya [VISIT] aapke liye theek rahega?'],
  ] as const)('rejects unsupported facts or direction in %s · %s', (language, task, text) => {
    expect(checkDraft({ ...spec, language, task }, { text })).toBeNull()
  })
  const examples: Record<ReplyTask, string> = {
    availability: 'What day and time would suit you?',
    day: 'Which day works best?',
    day_for_slot: 'What day suits you for the [SLOT] slot?',
    time: 'What time would work for you?',
    visit: sentence,
    change: 'Would you like to change the day or time?',
    options: 'Which option would you like?',
    pause: 'Take your time and reply when ready.',
    review_again: 'Would you like to review the draft again?',
    keep: 'Do you still want the parcel?',
    payment_choice: 'Would you prefer a payment link or cash later?',
    street: 'Could you share your house number and street name?',
    house: 'What is your flat number?',
    landmark: 'Which landmark is nearby?',
    city: 'What is the delivery city?',
    postal: 'Could you share the six-digit postal code?',
    check_address: 'Is the delivery address correct?',
    check_payment: 'Would you like to pay online instead of cash?',
    check_return: 'Would you like to send the parcel back to the seller?',
  }
  it.each(replyTasks)(
    'can accept %s and rejects unrelated facts, hidden claims, numbers and links',
    (task) => {
      const input = { ...spec, task }
      const text = examples[task]
      expect(checkDraft(input, { text })).toEqual({ text })
      for (const extra of [
        ' 1234',
        ' @agent',
        ' tomorrow',
        ' free',
        ' https://invalid.example',
        ' guaranteed',
        ' रविवार',
        ' நாளை',
        '\nSTOP',
        '\u202e',
      ]) {
        expect(checkDraft(input, { text: text.slice(0, -1) + extra + text.slice(-1) })).toBeNull()
      }
      expect(checkDraft(input, { text, ack: 'I have booked it.' })).toBeNull()
      expect(checkDraft(input, { text, execute: true })).toBeNull()
    },
  )
  it.each([
    ['hi', 'क्या आपके लिए [VISIT] सही रहेगा?'],
    ['hinglish', 'Kya [VISIT] aapke liye theek rahega?'],
    ['ta', '[VISIT] உங்களுக்கு வசதியா இருக்குமா?'],
    ['en', sentence],
  ] as const)('accepts only the selected language · %s', (language, text) => {
    for (const lang of ['en', 'hinglish', 'hi', 'ta'] as const) {
      expect(!!checkDraft({ ...spec, language: lang }, { text })).toBe(lang === language)
    }
  })
  it.each([
    ['visit', 'Would [VISIT] or [VISIT] work?'],
    ['visit', 'Would [SLOT] suit you?'],
    ['visit', 'Would [VISIT]suit you?'],
    ['visit', 'Would an evening delivery suit you?'],
    ['visit', 'Would [VISIT] work? Please confirm.'],
    ['visit', 'Would [VISIT] work? Yes?'],
    ['day_for_slot', 'Which day works best?'],
    ['day_for_slot', 'What time works for [SLOT]?'],
    ['postal', 'What is your six digit PIN?'],
    ['postal', 'Could you share your six digit security code?'],
    ['check_payment', 'Would you like to switch from prepaid to cash?'],
    ['check_payment', 'Could you pay me online instead of cash?'],
    ['check_return', 'Would you send the parcel back to me from the seller?'],
    ['payment_choice', 'Could you share a payment link or pay cash later?'],
    ['payment_choice', 'Do you want a payment link?'],
    ['keep', 'Will you send your parcel to me?'],
    ['landmark', 'What is your bank name?'],
    ['pause', 'I will deliver when ready.'],
    ['pause', 'We will try again when ready.'],
    ['time', 'What day would suit you?'],
    ['street', 'Could you give your house number?'],
  ] as const)('rejects inappropriate %s wording · %s', (task, text) => {
    expect(checkDraft({ ...spec, task }, { text })).toBeNull()
  })
})
