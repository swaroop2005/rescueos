import { describe, expect, it, vi } from 'vitest'
import { formatAddressForm } from '../shared/address-form'
import type { CaseInfo } from '../server/agent/copy'
import { decide, initial } from '../server/agent/engine'
import { defaultPolicy } from '../server/agent/policy'
import { trialInput } from '../server/db/trials'
import { TmsClient } from '../server/tms/client'
import { failed } from './fixtures'

const info: CaseInfo = {
  reason: 'COD_NOT_READY',
  city: 'Mumbai',
  awb: 'DEMO1234',
  brand: 'Plum',
  remark: '',
  policy: defaultPolicy,
}
const now = Date.parse('2026-12-21T03:00Z')
const address = formatAddressForm(
  { line1: 'Flat 5, Example Road', landmark: 'Test School', city: 'Mumbai', pincode: '400001' },
  'en',
)
const requests = [
  ['reattempt', 'CUSTOMER_NOT_REACHABLE', 'tomorrow afternoon'],
  ['payment-mode', 'COD_NOT_READY', 'I want to pay online'],
  ['address', 'ADDRESS_ISSUE', address],
  ['rto', 'CUSTOMER_REFUSED', 'I want to return it'],
] as const

describe('brand choices', () => {
  it.each([
    ['en', 'Yes', 'No'],
    ['hinglish', 'haan', 'nahi'],
    ['hi', 'हाँ', 'नहीं'],
    ['ta', 'ஆம்', 'இல்லை'],
  ] as const)(
    'treats replies to a handoff offer as answers about help in %s',
    async (lang, yes, no) => {
      const tools = { now, serviceable: vi.fn(async () => true) }
      for (const reason of [
        'CUSTOMER_NOT_REACHABLE',
        'CUSTOMER_REFUSED',
        'FUTURE_DELIVERY_REQUESTED',
        'ADDRESS_ISSUE',
        'COD_NOT_READY',
      ] as const) {
        const current = { ...info, reason, policy: { ...defaultPolicy, allowed: [] } }
        const state = initial(current, lang)
        const accept = await decide(current, state, yes, tools)
        expect(accept.phase, reason).toBe('human')
        expect(accept.event).toBe('Customer accepted a handoff')
        expect(accept.execute).toBeUndefined()
        const decline = await decide(current, state, no, tools)
        expect(decline.event, reason).toBe('Handoff declined')
        expect(decline.execute).toBeUndefined()
        expect(decline.state.proposal).toBeUndefined()
      }
    },
  )

  it('remembers an offer of help after switching languages or asking which order this is', async () => {
    const current: CaseInfo = {
      ...info,
      reason: 'ADDRESS_ISSUE',
      policy: { ...defaultPolicy, allowed: ['reattempt'] },
    }
    const tools = { now, serviceable: vi.fn(async () => true) }
    const state = initial(current)
    const switchLang = await decide(current, state, 'தமிழ்', tools)
    expect((await decide(current, switchLang.state, 'ஆம்', tools)).phase).toBe('human')
    const question = await decide(current, state, 'Which order is this?', tools)
    expect((await decide(current, question.state, 'Yes', tools)).phase).toBe('human')
    const delivery = await decide(current, state, 'tomorrow evening', tools)
    expect(delivery.state.proposal?.kind).toBe('reattempt')
    expect(delivery.state.offeredHelp).toBeUndefined()
    expect((await decide(current, delivery.state, 'Yes', tools)).execute?.kind).toBe('reattempt')
  })
  it('accepts a free-text request for a person without a booking', async () => {
    const handoff = await decide(info, initial(info), 'Please get me a person', {
      now,
      serviceable: vi.fn(),
    })
    expect(handoff.phase).toBe('human')
    expect(handoff.execute).toBeUndefined()
  })
  it.each([null, undefined, '', '  '])(
    'uses the selected default with no preference (%s)',
    (language) => {
      const current: CaseInfo = { ...info, policy: { ...defaultPolicy, languages: ['ta', 'en'] } }
      expect(initial(current, language).lang).toBe('ta')
      expect(initial(current, 'en').lang).toBe('en')
      expect(initial(current, 'hi').lang).toBe('ta')
    },
  )

  for (let mask = 0; mask < 16; mask++) {
    const allowed = requests.filter((_, i) => mask & (1 << i)).map(([kind]) => kind)
    it(
      'enforces ' + (allowed.join(', ') || 'no automatic actions') + ' through confirmation',
      async () => {
        for (const [kind, reason, text] of requests) {
          const current = { ...info, reason, policy: { ...defaultPolicy, allowed } }
          const tools = { now, serviceable: vi.fn(async () => true) }
          const first = await decide(current, initial(current), text, tools)
          expect(first.execute).toBeUndefined()
          if (!allowed.includes(kind)) {
            expect(first.phase, kind).toBe('human')
            expect(first.state.proposal).toBeUndefined()
            expect(tools.serviceable).not.toHaveBeenCalled()
          } else {
            expect(first.phase, kind).toBe('review')
            expect(first.state.proposal?.kind).toBe(kind)
            const approved = await decide(current, first.state, 'Yes, correct', tools)
            expect(approved.execute?.kind).toBe(kind)
          }
          const stop = await decide(current, first.state, 'STOP', tools)
          expect(stop.execute?.kind).toBe('opt-out')
        }
      },
    )
  }
  it.each(['What do you mean by a landmark?', 'What address details do you need?'])(
    'does not ask for disabled address details · %s',
    async (text) => {
      const current: CaseInfo = {
        ...info,
        reason: 'ADDRESS_ISSUE',
        policy: { ...defaultPolicy, allowed: [] },
      }
      const result = await decide(current, initial(current), text, { now, serviceable: vi.fn() })
      expect(result.phase).toBe('human')
      expect(result.state.proposal).toBeUndefined()
      expect(result.text).not.toMatch(/landmark|street|PIN|address/i)
    },
  )
})

describe('sandbox test setup', () => {
  const input = {
    nonce: crypto.randomUUID(),
    brand: info.brand,
    reason: info.reason,
    policy: defaultPolicy,
  }
  it.each([
    { awb: 'ELSEWHERE' },
    { viewer: 'owner' },
    { tms_api_key: 'other' },
    { admin: true },
    { brand: 'unknown' },
    { reason: 'unknown' },
    { nonce: 'bad' },
    { language: 'es' },
    { policy: { ...defaultPolicy, languages: [] } },
    { policy: { ...defaultPolicy, languages: ['hi', 'hi'] } },
    { policy: { ...defaultPolicy, languages: ['ta'] }, language: 'en' },
    { policy: { ...defaultPolicy, allowed: ['opt-out'] } },
    { policy: { ...defaultPolicy, remindAfter: 60 } },
    { policy: { ...defaultPolicy, escalateAfter: 1441 } },
    { policy: { ...defaultPolicy, autoApprove: true } },
  ])('rejects an invalid or out-of-scope override %j', (extra) => {
    expect(trialInput.safeParse({ ...input, ...extra }).success).toBe(false)
  })
  it('uses a fixed fictional customer and the same request key through a sandbox error', async () => {
    const reserve = vi.fn(async () => 0)
    const send = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      Response.json(failed('TRIAL1')),
    )
    send.mockResolvedValueOnce(new Response(null, { status: 500 }))
    const client = new TmsClient('example', { reserve, send, sleep: async () => {} })
    expect((await client.createTrial('CUSTOMER_NOT_REACHABLE', 'ta')).awb).toBe('TRIAL1')
    expect(reserve).toHaveBeenCalledTimes(2)
    const calls = send.mock.calls
    const first = new Headers(calls[0]![1]?.headers)
    expect(first.get('Idempotency-Key')).toBeTruthy()
    for (const [url, request] of calls) {
      expect(url).toMatch(/\/v1\/sandbox\/ndr$/)
      expect(new Headers(request?.headers).get('Idempotency-Key')).toBe(
        first.get('Idempotency-Key'),
      )
      expect(JSON.parse(String(request?.body))).toEqual({
        customer_name: 'Test Customer',
        reason_code: 'CUSTOMER_NOT_REACHABLE',
        language: 'ta',
      })
    }
  })
  it.each([
    { awb: '../unsafe' },
    { reason_code: 'CUSTOMER_REFUSED' },
    { status: 'closed' },
    { customer: null },
  ])('rejects a mismatched fixture %j', async (extra) => {
    const client = new TmsClient('example', {
      reserve: async () => 0,
      send: async () => Response.json({ ...failed('SAMPLE1'), ...extra }),
    })
    await expect(client.createTrial('CUSTOMER_NOT_REACHABLE', 'en')).rejects.toThrow(
      'INVALID_TRIAL',
    )
  })
})
