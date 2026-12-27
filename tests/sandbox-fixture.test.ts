import { afterEach, describe, expect, it, vi } from 'vitest'
import { fixture, standaloneReserve } from '../scripts/sandbox-fixture'
import { origin, portalOrigin } from '../server/tms/client'

const ndr = {
  path: 'ndr',
  key: 'fake',
  data: { reason_code: 'CUSTOMER_NOT_REACHABLE', language: 'en', customer_name: 'Test recipient' },
} as const
const tenant = { path: 'tenants', data: { name: 'Synthetic check' } } as const
const noWait = async (_ms: number) => {}

afterEach(() => vi.unstubAllGlobals())

describe('isolated smoke test setup', () => {
  it('keeps rolling reservations and an upstream retry deadline across standalone calls', async () => {
    let now = 100
    const reserve = standaloneReserve(() => now)
    expect(await reserve(5000)).toBe(5000)
    now += 1000
    expect(await reserve(500)).toBe(4000)
    now += 4000
    for (let i = 0; i < 30; i++) expect(await reserve()).toBe(0)
    expect(await reserve()).toBe(60000)
    now += 45000
    expect(await reserve()).toBe(15000)
    now += 15000
    expect(await reserve()).toBe(0)
  })
  it('backs off after transient fixture failures with one key and a fixed destination', async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('private', { status: 500 }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({ awb: 'TEST123' }))
    vi.stubGlobal('fetch', send)
    const log = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wait = vi.fn(noWait)
    expect(await fixture(ndr, wait)).toBe('TEST123')
    const attempts = send.mock.calls
    expect(attempts).toHaveLength(3)
    const ids = attempts.map(([path, request]) => {
      expect(path).toBe(origin + '/v1/sandbox/ndr')
      expect(request?.redirect).toBe('error')
      expect(request?.body).toBe(JSON.stringify(ndr.data))
      const h = new Headers(request?.headers)
      expect(h.get('Authorization')).toBe('Bearer fake')
      return h.get('Idempotency-Key')
    })
    expect(ids[0]).toBeTruthy()
    expect(new Set(ids).size).toBe(1)
    expect(wait.mock.calls[1]![0]).toBeGreaterThan(wait.mock.calls[0]![0])
    expect(log).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|fake|Test recipient|TEST123/)
  })
  it('can issue a fixture on the portal and disallows user-defined hosts', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ awb: 'TEST123' }))
    vi.stubGlobal('fetch', send)
    await expect(fixture({ ...ndr, origin: portalOrigin }, noWait)).resolves.toBe('TEST123')
    expect(send.mock.calls[0]?.[0]).toBe(portalOrigin + '/v1/sandbox/ndr')
    await expect(
      fixture({ ...ndr, origin: 'https://elsewhere.invalid' as never }, noWait),
    ).rejects.toThrow('INVALID_SANDBOX')
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('respects Retry-After and sends no bearer when creating a tenant', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '2' } }))
      .mockResolvedValueOnce(Response.json({ api_key: 'test-token' }))
    vi.stubGlobal('fetch', send)
    const wait = vi.fn(noWait)
    expect(await fixture(tenant, wait)).toBe('test-token')
    expect(wait).toHaveBeenCalledWith(2020)
    expect(send.mock.calls.every(([, r]) => !new Headers(r?.headers).has('Authorization'))).toBe(
      true,
    )
  })
  it('stops after four server errors', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const send = vi.fn(async () => new Response(null, { status: 500 }))
    vi.stubGlobal('fetch', send)
    await expect(fixture(tenant, noWait)).rejects.toThrow('Sandbox tenants HTTP 500')
    expect(send).toHaveBeenCalledTimes(4)
  })
  it('stops on a permanent error or a delay over budget', async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('private', { status: 403 }))
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '90' } }))
    vi.stubGlobal('fetch', send)
    const wait = vi.fn(noWait)
    await expect(fixture(ndr, wait)).rejects.toThrow('Sandbox ndr HTTP 403')
    await expect(fixture(ndr, wait)).rejects.toThrow('Sandbox ndr HTTP 429')
    expect(wait).not.toHaveBeenCalled()
    expect(send).toHaveBeenCalledTimes(2)
  })
  it('rejects a malformed success before contacting the evaluator', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ error: 'private' })),
    )
    await expect(fixture(tenant, noWait)).rejects.toThrow('Invalid sandbox fixture')
  })
})
