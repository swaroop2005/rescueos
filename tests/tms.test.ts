import { describe, it, expect, vi } from 'vitest'
import { TmsClient, TmsError, retryAfter } from '../server/tms/client'
import type { Action } from '../shared/domain'

const action: Action = {
  kind: 'reattempt',
  payload: { date: '2026-12-26', slot: 'morning', note: 'Sandbox' },
}
const base = { awb: 'AWB123', status: 'NDR', timeline: [], opted_out: false, payment_mode: 'COD' }
const done = {
  ...base,
  status: 'REATTEMPT_SCHEDULED',
  timeline: [{ event: 'REATTEMPT_SCHEDULED', at: '2026-12-25T12:00:00Z' }],
  next_attempt: { date: '2026-12-26', slot: 'morning' },
}
const noWait = async () => {}
const reserve = async () => 0

describe('verification and replay', () => {
  it('keeps the desk client on the replacement sandbox by default', async () => {
    const send = vi.fn(async (_url: string, _init?: RequestInit) => Response.json(base))
    const client = new TmsClient('fake-demo-key', {
      send: send as unknown as typeof fetch,
      reserve,
    })
    await client.shipment(base.awb)
    expect(send).toHaveBeenCalledWith(
      'https://em6eedf3kv.ap-south-1.awsapprunner.com/v1/shipments/AWB123',
      expect.objectContaining({
        redirect: 'manual',
        headers: expect.objectContaining({ Authorization: 'Bearer fake-demo-key' }),
      }),
    )
  })
  it('rejects untrusted or malformed destinations before sending a credential', () => {
    const send = vi.fn()
    for (const bad of [
      'http://d2fx6o52qv8n2b.cloudfront.net',
      'https://elsewhere.invalid',
      'https://d2fx6o52qv8n2b.cloudfront.net.invalid',
      '',
      null,
    ]) {
      expect(() => new TmsClient('fake', { reserve, send, origin: bad as never })).toThrow(
        'INVALID_SANDBOX',
      )
    }
    expect(send).not.toHaveBeenCalled()
  })
  it('recovers an accepted booking after the network drops the reply', async () => {
    const calls: string[] = []
    const send = async (_: RequestInfo | URL, init?: RequestInit) => {
      calls.push(init!.method!)
      if (init!.method === 'POST') throw new Error('dropped after success')
      return Response.json(calls.length === 1 ? base : done)
    }
    const client = new TmsClient('test', { send: send as typeof fetch, reserve, sleep: noWait })
    expect((await client.apply(base.awb, action, 'op-1')).event).toBe(done.status)
    expect(calls).toEqual(['GET', 'POST', 'GET'])
  })
  it('retries an unaccepted attempt using the original idempotency key', async () => {
    const ids: string[] = []
    const sent = vi.fn(async (_: unknown, req: RequestInit) => {
      if (req.method === 'GET') return Response.json(ids.length < 2 ? base : done)
      ids.push(new Headers(req.headers).get('idempotency-key')!)
      return ids.length === 1 ? new Response('', { status: 500 }) : Response.json(done)
    })
    const limiter = vi.fn(reserve)
    const result = await new TmsClient('test', {
      send: sent as typeof fetch,
      reserve: limiter,
      sleep: noWait,
    }).apply(base.awb, action, 'op-2')
    expect(ids).toEqual(['op-2', 'op-2'])
    expect(result.count).toBe(1)
    expect(limiter).toHaveBeenCalledTimes(5)
  })
  it('reconciles before writing again when the lease has expired', async () => {
    const fetchOnce = vi.fn(async () => Response.json(done))
    const client = new TmsClient('test', { send: fetchOnce, reserve })
    expect((await client.apply(base.awb, action, 'op-3', { recovering: true })).count).toBe(1)
    expect(fetchOnce).toHaveBeenCalledTimes(1)
  })
  it('refuses to overwrite a different booking', async () => {
    const sent = vi.fn(async () =>
      Response.json({ ...done, next_attempt: { ...done.next_attempt, slot: 'evening' } }),
    )
    const client = new TmsClient('test', { send: sent, reserve })
    await expect(
      client.apply(base.awb, action, 'op-4', { recovering: true }),
    ).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(sent).toHaveBeenCalledTimes(1)
  })
  it('honours Retry-After across requests and checks consent after waiting', async () => {
    let now = 0,
      blockedUntil = 0
    const holds: number[] = []
    const budget = async (ms = 0) => {
      if (ms > 0) blockedUntil = now + ms
      return Math.max(0, blockedUntil - now)
    }
    const sent = vi.fn(async (_: unknown, init: RequestInit = {}) =>
      init.method === 'GET'
        ? Response.json(base)
        : new Response('', { status: 429, headers: { 'Retry-After': '3' } }),
    )
    const client = new TmsClient('test', {
      send: sent,
      reserve: budget,
      sleep: async (ms) => {
        now += ms
      },
    })
    await expect(
      client.apply(base.awb, action, 'slow', {
        beforeSend: async () => {
          holds.push(now)
          if (now > 0) throw new TmsError('WITHDRAWN', 409)
        },
      }),
    ).rejects.toMatchObject({ code: 'WITHDRAWN' })
    expect(sent).toHaveBeenCalledTimes(2)
    expect(holds[1]).toBeGreaterThanOrEqual(3000)
    expect(retryAfter('bad')).toBe(60000)
  })
  it('follows next_page through transient failures', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(Response.json({ page: 1, next_page: 2, data: [] }))
      .mockResolvedValueOnce(Response.json({ page: 2, next_page: null, data: [] }))
    const client = new TmsClient('test', { reserve, send, sleep: noWait })
    const pages = []
    for await (const page of client.pages()) pages.push(page.page)
    expect(pages).toEqual([1, 2])
    expect(send.mock.calls[2]![0]).toContain('page=2&')
  })
  it('does not retry invalid keys, follow redirects or expose upstream errors', async () => {
    const send = vi.fn(async () =>
      Response.json({ error: { message: 'private data' } }, { status: 401 }),
    )
    await expect(new TmsClient('bad', { send, reserve }).find(base.awb)).rejects.toMatchObject({
      code: 'TMS_401',
    })
    expect(send).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ redirect: 'manual' }),
    )
  })
})

describe('independent TMS changes', () => {
  it.each([
    [done, 'ALREADY_APPLIED'],
    [{ ...done, status: 'RTO_CONFIRMED' }, 'CONFLICT'],
    [{ ...base, opted_out: true }, 'CONFLICT'],
    [{ ...done, next_attempt: { ...done.next_attempt, slot: 'evening' } }, 'CONFLICT'],
  ] as const)(
    'does not overwrite or take credit for someone else’s action · %s',
    async (row, code) => {
      const sent = vi.fn(async (_: unknown, init: RequestInit = {}) => {
        expect(init.method).toBe('GET')
        return Response.json(row)
      })
      const client = new TmsClient('test', { send: sent, reserve, sleep: noWait })
      await expect(client.apply(base.awb, action, 'fresh')).rejects.toMatchObject({ code })
      expect(sent).toHaveBeenCalledTimes(1)
    },
  )
  it('chooses the newest matching failure even when the feed is oldest first', async () => {
    const data = [
      { awb: base.awb, attempted_at: '2026-12-24T15:00Z', status: 'closed' },
      { awb: 'OTHER', attempted_at: '2026-12-26T15:00Z', status: 'open' },
      { awb: base.awb, attempted_at: '2026-12-25T15:00Z', status: 'open' },
    ]
    const client = new TmsClient('test', { send: async () => Response.json({ data }), reserve })
    expect(await client.find(base.awb)).toEqual(data[2])
  })
})
