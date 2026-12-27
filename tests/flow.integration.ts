import { Client } from 'pg'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { Database, sql } from '../server/db/client'
import { ingest, registerDemo, startEvaluation, type Connection } from '../server/db/intake'
import { load } from '../server/db/case'
import { startTrial, trialInput } from '../server/db/trials'
import { commandInput, changePolicy, invite, operate, redeem, tryRescue } from '../server/db/ops'
import { chat, detail, list, listQuery, profile, snapshot, type Desk } from '../server/db/views'
import { intake, silence, tick } from '../server/scheduler'
import { turn } from '../server/service'
import intelligence from '../mcp'
import { Vault } from '../server/privacy'
import { reserve } from '../server/tms/limit'
import { origin, portalOrigin } from '../server/tms/client'
import { defaultPolicy } from '../server/agent/policy'
import { availableDates } from '../server/agent/time'
import { failed, transport } from './fixtures'

if (
  process.env.RESCUE_LOCAL_DB !== '1' ||
  !process.env.PGHOST?.startsWith('/tmp/rescueos-pg.') ||
  process.env.PGUSER !== 'rescue_runtime'
) {
  throw new Error('Run using npm run test:db in a disposable local cluster')
}
const key = randomBytes(32).toString('hex')
const secret = () => crypto.randomUUID()
const database = new Client()
const competitor = new Client()
const ctx: Connection = {
  db: new Database(database),
  vault: new Vault(key),
  env: {
    ENCRYPTION_KEY: key,
    ADMIN_KEY: secret(),
    DEMO_TMS_KEY: secret(),
    TRIAL_TMS_KEY: secret(),
    DB: { connectionString: '' },
    EVAL_ENABLED: 'true',
    MCP: { fetch: async () => new Response(null, { status: 503 }) },
  },
}
const other = { ...ctx, db: new Database(competitor) }
let tenant: string
let guest: Desk, operator: Desk, admin: Desk
let tms: ReturnType<typeof transport>
const testCase = async (awb: string, phone?: string) => {
  const records = await ingest(ctx, tenant, [failed(awb, phone)], new Map())
  return records[0]!.id
}
const info = (id: string) => detail(ctx, admin, id)
const date = availableDates(Date.now()).at(-1)!
beforeAll(async () => {
  await database.connect()
  await competitor.connect()
  tenant = await registerDemo(ctx)
  guest = { kind: 'demo', tenant, viewer: secret(), admin: false }
  operator = { ...guest, viewer: secret() }
  admin = { ...guest, viewer: secret(), admin: true }
})
beforeEach(async () => {
  // Each test has its own fake transport. Isolate its per-minute budget too,
  // so suites of independent tests never wait for earlier tests' reservations.
  await ctx.db.rows(
    sql`delete from rescue.request_windows where bucket in (${'tms:' + tenant},'tms:trial')`,
  )
  tms = transport()
  vi.stubGlobal('fetch', tms.send)
})
afterEach(() => vi.unstubAllGlobals())
afterAll(async () => {
  await Promise.all([database.end(), competitor.end()])
})

it('leaves previous sandbox invitations, reminders and shipments in their own workspace', async () => {
  const old = secret()
  const token = secret()
  const digest = await ctx.vault.digest('invite', token)
  await ctx.db.rows(sql`insert into rescue.tenants (id,kind) values (${old},'demo')`)
  try {
    const id = (await ingest(ctx, old, [failed('X-OLD-ORIGIN')], new Map()))[0]!.id
    await ctx.db.rows(
      sql`update rescue.conversations set due_at=now()-interval '1 hour' where id=${id}`,
    )
    await ctx.db
      .rows(sql`insert into rescue.chat_access_tokens (tenant,conversation,digest,expires_at)
      values (${old},${id},${digest},now()+interval '10 minutes')`)
    await expect(redeem(ctx, id, token)).rejects.toThrow('LINK_EXPIRED')
    await expect(chat(ctx, old, id)).rejects.toThrow('NOT_FOUND')
    await expect(load(ctx, id, { kind: 'chat', tenant: old })).rejects.toThrow('NOT_FOUND')
    expect(await intake(ctx, old)).toBe(0)
    await silence(ctx)
    expect(
      await ctx.db.one(sql`select reminder_at from rescue.conversations where id=${id}`),
    ).toEqual({ reminder_at: null })
    expect(tms.calls).toHaveLength(0)
    expect(await registerDemo(ctx)).toBe(tenant)
  } finally {
    await ctx.db.rows(sql`delete from rescue.tenants where id=${old}`)
  }
})

it('never forwards an evaluator credential or unfinished operation to a different sandbox', async () => {
  const awb = 'X-OLD-EVAL'
  tms.events.set(awb, failed(awb))
  const id = (await startEvaluation(ctx, secret(), awb)).conversation_id
  const access = { kind: 'eval' } as const
  const row = await load(ctx, id, access)
  const msg = await ctx.db.one<{ id: string }>(
    sql`select id from rescue.messages where conversation=${id} limit 1`,
  )
  await ctx.db.rows(sql`insert into rescue.actions
    (tenant,conversation,kind,proposal_version,approved_message,payload,attempts)
    values (${row.tenant},${id},'reattempt',1,${msg!.id},'inactive fixture',1)`)
  await ctx.db.rows(
    sql`update rescue.tenants set tms_origin='https://previous.invalid' where id=${row.tenant}`,
  )
  await expect(load(ctx, id, access)).rejects.toThrow('NOT_FOUND')
  await expect(turn(ctx, id, access, 'yes')).rejects.toThrow('NOT_FOUND')
  expect(await tick(ctx)).toMatchObject({ recovery: 0 })
  expect(tms.writes.size).toBe(0)
  expect(
    await ctx.db.one(sql`select attempts from rescue.actions where conversation=${id}`),
  ).toEqual({ attempts: 1 })
})

it('deduplicates concurrent intake, encrypts the state and opens exactly one chat', async () => {
  const event = failed('X-DUP')
  const both = await Promise.all([ctx, other].map((c) => ingest(c, tenant, [event], new Map())))
  expect(both.flat()).toHaveLength(1)
  const id = both.flat()[0]!.id
  const row = await load(ctx, id, guest)
  expect(row.state).not.toContain('turns')
  expect((await info(id)).messages).toHaveLength(1)
  expect((await info(id)).timeline.map((i) => i.label)).toEqual([
    'Delivery failed',
    'Report received',
    'Chat opened',
  ])
})
it('limits all replicas to one rolling budget and respects a shared pause', async () => {
  const bucket = secret()
  let results: number[] = []
  for (let i = 0; i < 16; i++) {
    const both = await Promise.all([ctx, other].map((c) => reserve(c.db, bucket, 30)))
    results = results.concat(both)
  }
  expect(results.filter((ms) => ms === 0)).toHaveLength(30)
  expect(results[30]).toBeGreaterThan(50000)
  const second = secret()
  expect(await reserve(ctx.db, second, 30, 3500)).toBeGreaterThan(3000)
  expect(await reserve(other.db, second, 30)).toBeGreaterThan(2500)
  expect(await reserve(other.db, secret(), 30)).toBe(0)
})
it('encrypts evaluator credentials and cannot read another tenant even with the same AWB', async () => {
  const awb = 'X-TENANT'
  tms.events.set(awb, failed(awb))
  const key1 = secret(),
    key2 = secret()
  const first = await startEvaluation(ctx, key1, awb)
  const second = await startEvaluation(ctx, key2, awb)
  expect(second.conversation_id).not.toBe(first.conversation_id)
  expect((await startEvaluation(ctx, key1, awb)).conversation_id).toBe(first.conversation_id)
  const a = await load(ctx, first.conversation_id, { kind: 'eval' })
  expect(a.credential).toBeTruthy()
  expect(a.credential).not.toContain(key1)
  await expect(load(ctx, first.conversation_id, admin)).rejects.toThrow('NOT_FOUND')
  await expect(startEvaluation(ctx, ctx.env.DEMO_TMS_KEY, awb)).rejects.toThrow('NOT_EVALUATION')
  await ctx.db.rows(
    sql`update rescue.tenants set expires_at=now()-interval '1 hour' where id=${a.tenant}`,
  )
  await expect(load(ctx, first.conversation_id, { kind: 'eval' })).rejects.toThrow('NOT_FOUND')
})
it('uses single-use invitations, private guest access, approvals and immutable evidence', async () => {
  const id = await testCase('X-PRIVATE')
  const link = await invite(ctx, guest, id)
  await redeem(ctx, id, link.token)
  await expect(redeem(ctx, id, link.token)).rejects.toThrow('LINK_EXPIRED')
  await expect(detail(ctx, operator, id)).rejects.toThrow('NOT_FOUND')
  await expect(invite(ctx, operator, id)).rejects.toThrow('NOT_FOUND')
  const nonce = secret()
  const msg = date + ' morning'
  await turn(ctx, id, guest, msg, nonce)
  await turn(ctx, id, guest, msg, nonce)
  expect((await info(id)).messages.filter((m) => m.sender === 'customer')).toHaveLength(1)
  await turn(ctx, id, guest, 'instead make it evening')
  expect(tms.writes.size).toBe(0)
  await turn(ctx, id, guest, 'yes')
  const proof = await info(id)
  expect(proof.receipts).toHaveLength(1)
  expect(proof.timeline.find((e) => e.label === 'Delivery window corrected')?.detail).toBe(
    date + ' morning → ' + date + ' evening',
  )
  expect(proof.receipts[0]).toMatchObject({ status: 'verified', event: 'REATTEMPT_SCHEDULED' })
  expect(proof.receipts[0]!.summary).toContain('evening')
  expect(proof.messages.find((m) => m.id === proof.receipts[0]?.approval)?.text).toBe('yes')
  await expect(
    ctx.db.rows(sql`update rescue.actions set payload='x' where conversation=${id}`),
  ).rejects.toMatchObject({ code: '42501' })
  await expect(
    ctx.db.rows(sql`delete from rescue.timeline_events where conversation=${id}`),
  ).rejects.toMatchObject({ code: '42501' })
  const own = await snapshot(ctx, guest, { brand: '', days: 0 })
  const publicStats = await snapshot(ctx, operator, { brand: '', days: 0 })
  expect(own.positive).toBe(1)
  expect(own.verifiedActions).toBe(1)
  expect(own.backlog).toBe(own.contacted)
  expect(own.onTime).toBe(0)
  expect(own.oldest).toBeGreaterThan(0)
  expect(own.urgent).toBe(own.repliedHandoffs + own.silence)
  expect(publicStats.privateCount).toBe(1)
  expect(publicStats.total).toBe(own.total)
  expect((await list(ctx, operator, listQuery.parse({ search: 'X-PRIVATE' }))).items).toHaveLength(
    0,
  )
})

function gate() {
  let unblock!: () => void
  let arrive!: () => void
  const entered = new Promise<void>((resolve) => {
    arrive = resolve
  })
  const wait = new Promise<void>((resolve) => {
    unblock = resolve
  })
  return {
    entered,
    unblock,
    hold: async () => {
      arrive()
      await wait
    },
  }
}
// Use the real MCP transports and SQL transaction with a deterministic model.
function simulatedMcp(
  onWrite?: () => Promise<void>,
  reply = 'Would [VISIT] work for your delivery?',
) {
  const run = vi.fn(async (_model: string, prompt: unknown) => {
    const { messages } = prompt as { messages: { content: string }[] }
    const writing = messages[0]!.content.includes('text field')
    if (writing) await onWrite?.()
    return {
      response: writing
        ? { text: reply }
        : { goal: 'delivery', day: null, slot: null, move: 'request', ambiguous: false },
      usage: { prompt_tokens: writing ? 110 : 500, completion_tokens: writing ? 19 : 38 },
    }
  })
  const MCP = { fetch: (r: Request) => intelligence.fetch(r, { AI: { run } }) }
  return { connection: { ...ctx, env: { ...ctx.env, MCP } }, run }
}

it('records two separate inferences, reuses no shipment data and meters fresh wording only', async () => {
  const { connection, run } = simulatedMcp()
  const first = await testCase('X-WRITING-1')
  const second = await testCase('X-WRITING-2')
  const a = await turn(connection, first, guest, 'please try ' + date + ' morning')
  expect(a.messages[0]?.text).toMatch(/^Would .*morning .*work for your delivery/)
  const b = await turn(connection, second, guest, 'please try ' + date + ' evening')
  expect(b.messages[0]?.text).toMatch(/^Would .*evening .*work for your delivery/)
  expect(b.messages[0]?.text).not.toContain('morning')
  expect(run).toHaveBeenCalledTimes(3)
  const one = await info(first)
  const two = await info(second)
  expect(one.timeline).toContainEqual(
    expect.objectContaining({ label: 'AI wrote reply', detail: 'Gemma · visit' }),
  )
  expect(two.timeline).toContainEqual(
    expect.objectContaining({ label: 'AI wording reused', detail: 'Gemma · visit' }),
  )
  expect(one.ai[0]?.turns).toBe(2)
  expect(two.ai[0]?.turns).toBe(1)
  expect(one.ai[0]!.cost).toBeGreaterThan(two.ai[0]!.cost)
  expect(tms.calls).toHaveLength(0)
  await turn(connection, second, guest, 'yes')
  expect((await info(second)).receipts).toHaveLength(1)
  expect(run).toHaveBeenCalledTimes(3)
})
it('records rejected output as usage without returning or storing the unsafe sentence', async () => {
  const { connection } = simulatedMcp(undefined, 'Would [VISIT] work for your free delivery?')
  const id = await testCase('X-REJECTED-WRITING')
  const { messages } = await turn(connection, id, guest, 'please try ' + date + ' morning')
  expect(messages[0]?.text).toContain('morning (IST)')
  const result = await info(id)
  expect(result.ai[0]?.turns).toBe(2)
  expect(result.timeline.some((e) => e.label === 'Reply safety fallback')).toBe(true)
  expect(JSON.stringify(result)).not.toContain('free delivery')
})
it.each(['STOP', 'takeover'])(
  'discards a reply being written when interrupted by %s',
  async (action) => {
    const id = await testCase('X-SLOW-WRITER-' + action)
    const g = gate()
    const { connection, run } = simulatedMcp(g.hold)
    const inFlight = turn(connection, id, guest, 'please try ' + date + ' afternoon')
    await g.entered
    try {
      if (action === 'STOP') await turn(other, id, guest, 'STOP')
      else await operate(other, guest, id, { action: 'take' })
    } finally {
      g.unblock()
    }
    expect((await inFlight).messages).toHaveLength(0)
    expect(run).toHaveBeenCalledTimes(2)
    const record = await info(id)
    expect(record.item.phase).toBe(action === 'STOP' ? 'opted_out' : 'human')
    expect(record.pending).toBeUndefined()
    expect(record.timeline.some((e) => e.label === 'AI wrote reply')).toBe(false)
    expect(record.receipts.map((e) => e.kind)).toEqual(action === 'STOP' ? ['opt-out'] : [])
  },
)

it('invalidates a delayed inference completion on takeover and refuses an operator promise', async () => {
  const id = await testCase('X-TAKE')
  const g = gate()
  const env = {
    ...ctx.env,
    MCP: {
      fetch: async () => {
        await g.hold()
        return new Response(null, { status: 503 })
      },
    },
  }
  const work = turn({ ...ctx, env }, id, guest, 'please deliver tomorrow evening')
  await g.entered
  await operate(other, guest, id, { action: 'take' })
  g.unblock()
  expect((await work).messages).toHaveLength(0)
  expect((await info(id)).messages).toHaveLength(2)
  await expect(
    operate(
      ctx,
      guest,
      id,
      commandInput.parse({ action: 'reply', nonce: secret(), text: 'I promise a refund' }),
    ),
  ).rejects.toThrow('UNSAFE_REPLY')
  expect((await turn(ctx, id, guest, 'hello')).messages).toHaveLength(0)
  await operate(ctx, guest, id, { action: 'release' })
  expect((await info(id)).item.phase).toBe('active')
})
it('keeps one operator reply and timeline entry if a send response is lost', async () => {
  const id = await testCase('X-DRAFT')
  await operate(ctx, guest, id, { action: 'take' })
  const sent = commandInput.parse({
    action: 'reply',
    nonce: secret(),
    text: 'Is there a landmark near the building?',
  })
  await operate(ctx, guest, id, sent)
  const version = (await info(id)).item.version
  await operate(other, guest, id, sent)
  const record = await info(id)
  expect(record.messages.filter((v) => v.sender === 'operator')).toHaveLength(1)
  expect(record.timeline.filter((v) => v.label === 'Operator replied')).toHaveLength(1)
  expect(record.item.version).toEqual(version)
})
it('withdraws contact during model work and suppresses reminders across that contact', async () => {
  const phone = '00000' + '00001'
  const before = await snapshot(ctx, admin, { brand: '', days: 0 })
  const id = await testCase('X-STOP', phone)
  const sibling = await testCase('X-OTHER', phone)
  const g = gate()
  const env = {
    ...ctx.env,
    MCP: {
      fetch: async () => {
        await g.hold()
        return new Response(null, { status: 503 })
      },
    },
  }
  const work = turn({ ...ctx, env }, id, guest, 'please deliver tomorrow evening')
  await g.entered
  expect((await turn(other, id, guest, 'STOP')).messages).toHaveLength(1)
  g.unblock()
  expect((await work).messages).toHaveLength(0)
  const c = await info(id)
  expect(c.item.phase).toBe('opted_out')
  expect(c.receipts[0]?.event).toBe('CUSTOMER_OPTED_OUT')
  expect((await info(sibling)).item.phase).toBe('opted_out')
  expect((await turn(ctx, sibling, guest, 'Hello')).messages).toHaveLength(0)
  const future = await testCase('X-FUTURE', phone)
  expect((await info(future)).messages).toHaveLength(0)
  // STOP suppresses both a previously opened chat and a yet-to-arrive
  // shipment. Only the first was actually contacted.
  const after = await snapshot(ctx, admin, { brand: '', days: 0 })
  expect(after.contacted - before.contacted).toBe(2)
  expect(after.total - before.total).toBe(3)
  expect(after.resolved - before.resolved).toBe(2)
  expect((await list(ctx, admin, listQuery.parse({ phase: 'contacted' }))).total).toBe(
    after.contacted,
  )
  expect((await list(ctx, admin, listQuery.parse({ phase: 'terminal' }))).total).toBe(
    after.resolved,
  )
  await expect(operate(ctx, guest, id, { action: 'take' })).rejects.toThrow('CLOSED')
  expect(tms.writes.size).toBe(1)
})
it('serializes two simultaneous STOPs during human control', async () => {
  const id = await testCase('X-STOP2')
  await operate(ctx, guest, id, { action: 'take' })
  const res = await Promise.all([ctx, other].map((c) => turn(c, id, guest, 'STOP')))
  expect(res.flatMap((r) => r.messages)).toHaveLength(1)
  const c = await info(id)
  expect(c.receipts).toHaveLength(1)
  expect(c.item.phase).toBe('opted_out')
  expect(c.item.owner).toBeNull()
})
it('keeps a receipt when a human takes over after dispatch and suppresses stale success', async () => {
  const id = await testCase('X-SENT')
  await turn(ctx, id, guest, date + ' morning')
  const g = gate()
  tms.after(g.hold)
  const result = turn(ctx, id, guest, 'yes')
  await g.entered
  await operate(other, guest, id, { action: 'take' })
  g.unblock()
  expect((await result).messages).toHaveLength(0)
  const detail = await info(id)
  expect(detail.receipts[0]?.status).toBe('verified')
  expect(detail.item.phase).toBe('human')
  expect(detail.messages.at(-1)?.sender).toBe('customer')
})
it('sends just one reminder through competing schedulers and later hands off', async () => {
  const id = await testCase('X-LATE')
  await ctx.db.rows(
    sql`update rescue.conversations set opened_at=now()-interval '40 minutes',due_at=now()-interval '1 minute' where id=${id}`,
  )
  const result = await Promise.all([silence(ctx), silence(other)])
  expect(result[0]! + result[1]!).toBe(1)
  const after = await info(id)
  expect(after.messages).toHaveLength(2)
  expect(after.reminder).toBeTruthy()
  await ctx.db.rows(
    sql`update rescue.conversations set opened_at=now()-interval '72 minutes',reminder_at=now()-interval '29 minutes',due_at=now()-interval '1 minute' where id=${id}`,
  )
  await silence(ctx)
  expect((await info(id)).item.phase).toBe('human')
  expect((await info(id)).messages).toHaveLength(2)
  const waiting = (phase: string) =>
    list(ctx, guest, listQuery.parse({ phase, search: 'X-LATE' })).then((r) => r.total)
  expect(await waiting('attention')).toBe(1)
  expect(await waiting('silent')).toBe(1)
  expect(await waiting('engaged')).toBe(0)
  const metrics = await snapshot(ctx, guest, { brand: '', days: 0 })
  expect(metrics.silence).toBe((await list(ctx, guest, listQuery.parse({ phase: 'silent' }))).total)
  await operate(ctx, guest, id, { action: 'take' })
  expect(await waiting('silent')).toBe(0)
  expect(await waiting('attention')).toBe(0)
  expect(await waiting('mine')).toBe(1)
})
it('expires abandoned turns and blocks stale authorization after a brand edit', async () => {
  const id = await testCase('X-CHANGE')
  await turn(ctx, id, guest, date + ' evening')
  const off = { ...defaultPolicy, allowed: [] }
  await expect(changePolicy(ctx, guest, 'Wakefit', off)).rejects.toThrow('OWNER_ONLY')
  await changePolicy(ctx, admin, 'Wakefit', off)
  expect((await profile(ctx, guest)).policies.Wakefit?.allowed).toHaveLength(0)
  await turn(ctx, id, guest, 'yes')
  expect(tms.writes.size).toBe(0)
  expect((await info(id)).item.phase).toBe('human')
  await changePolicy(ctx, admin, 'Wakefit', defaultPolicy)
  const stale = await testCase('X-STALE')
  await ctx.db.rows(
    sql`update rescue.conversations set processing=gen_random_uuid(),lease_until=now()-interval '2 minutes' where id=${stale}`,
  )
  expect(await tick(ctx)).toMatchObject({ recovery: 0, cleanup: 0 })
  expect((await info(stale)).item.phase).toBe('human')
})
it('recovers an accepted booking after verification went offline and the worker restarted', async () => {
  const awb = 'X-RESTART'
  tms.events.set(awb, failed(awb))
  const first = await startEvaluation(ctx, secret(), awb)
  const id = first.conversation_id
  const access = { kind: 'eval' } as const
  await turn(ctx, id, access, date + ' afternoon')
  // Inject a lost reply, followed by an outage of every read-back in this invocation.
  tms.after(async () => {
    throw new Error('Lost response')
  })
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (tms.writes.size && String(input).endsWith('/' + awb) && init?.method === 'GET')
      return new Response(null, { status: 503 })
    return tms.send(input, init)
  })
  const answer = await turn(ctx, id, access, 'yes')
  expect(answer.messages[0]?.text).not.toContain('scheduled for')
  expect((await load(ctx, id, access)).phase).toBe('syncing')
  expect(await turn(other, id, access, 'Yes, correct')).toEqual({ messages: [] })
  expect((await load(ctx, id, access)).phase).toBe('syncing')
  const [action] = await ctx.db.rows<{ id: string; status: string; attempts: number }>(
    sql`update rescue.actions set next_try=now()-interval '1 minute' where conversation=${id} returning id,status,attempts`,
  )
  expect(action).toMatchObject({ status: 'pending', attempts: 1 })
  expect(tms.writes.has(action!.id)).toBe(true)
  vi.stubGlobal('fetch', tms.send)
  // An independent connection claims the pending action, checks the TMS and finds the write.
  expect(await tick(other)).toMatchObject({ recovery: 1 })
  expect(await tick(ctx)).toMatchObject({ recovery: 0 })
  expect((await load(ctx, id, access)).phase).toBe('resolved')
  expect(tms.calls.filter((c) => c.method === 'POST')).toHaveLength(1)
  expect(tms.shipments.get(awb)?.timeline).toHaveLength(1)
  expect(
    await ctx.db.one(sql`select status,attempts from rescue.actions where id=${action!.id}`),
  ).toEqual({ status: 'verified', attempts: 2 })
})

it('keeps one approval when a slow return loses its lease and two recovery checks are throttled', async () => {
  const awb = 'X-LATE-RETURN'
  const id = await testCase(awb)
  await turn(ctx, id, guest, 'Please return it to the seller')
  expect((await load(ctx, id, guest)).snapshot.proposal?.kind).toBe('rto')
  // Pause the first preflight read, before it can dispatch a return. Only the
  // disposable database's lease and rate-limit clocks are advanced below.
  const g = gate()
  let delayed = false
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    const read = await tms.send(input, init)
    if (!delayed && String(input).endsWith('/' + awb) && init?.method === 'GET') {
      delayed = true
      await g.hold()
    }
    return read
  })
  const first = turn(ctx, id, guest, 'Yes, correct')
  await g.entered
  try {
    const leased = await other.db.one<{ id: string }>(sql`update rescue.actions
      set lease_until=now()-interval '1 second' where conversation=${id} and status='sending' returning id`)
    expect(leased).toBeDefined()
    const bucket = 'tms:' + tenant
    await reserve(other.db, bucket, 30, 180000)
    const retry = async () => {
      await other.db.rows(
        sql`update rescue.actions set next_try=now()-interval '1 second' where conversation=${id}`,
      )
      expect(await tick(other)).toMatchObject({ recovery: 1 })
    }
    await retry()
    await retry()
    expect(tms.writes.size).toBe(0)
    const pending = await info(id)
    expect(pending.item.phase).toBe('syncing')
    expect(pending.receipts).toHaveLength(1)
    expect(pending.receipts[0]).toMatchObject({ status: 'pending', attempts: 3 })
    expect(
      await other.db.one(sql`select count(*)::int notices from rescue.messages
      where conversation=${id} and source_id like 'pending:%'`),
    ).toEqual({ notices: 1 })
    await other.db.rows(
      sql`update rescue.request_windows set blocked_until=now()-interval '1 second' where bucket=${bucket}`,
    )
    await retry()
    expect([...tms.writes]).toEqual([leased!.id])
  } finally {
    g.unblock()
  }
  expect((await first).messages).toHaveLength(0)
  expect(tms.calls.filter((c) => c.method === 'POST')).toHaveLength(1)
  expect(tms.shipments.get(awb)?.timeline).toHaveLength(1)
  const finished = await info(id)
  expect(finished.item.outcome).toBe('rto')
  expect(finished.receipts).toHaveLength(1)
  expect(finished.receipts[0]).toMatchObject({ status: 'verified', attempts: 4 })
  expect(finished.timeline.filter((e) => e.label === 'Write verified')).toHaveLength(1)
})

async function http(path: string, init: RequestInit = {}) {
  const { app } = await import('../server/index')
  const finishes: Promise<unknown>[] = []
  const execution = {
    waitUntil: (p: Promise<unknown>) => finishes.push(p),
    passThroughOnException: () => {},
    props: {},
    exports: {},
  }
  const res = await app.request('https://sandbox.invalid/api' + path, init, ctx.env, execution)
  await Promise.allSettled(finishes)
  return res
}
it('validates browser scope again even on a conditional read and refreshes when the timeline changes', async () => {
  const id = await testCase('X-VIEW')
  const path = '/desk/cases/' + id
  const first = await http(path)
  expect(first.status).toBe(200)
  const cookie = first.headers.get('set-cookie')!.split(';')[0]!
  const revision = first.headers.get('etag')!
  expect(revision).toBeTruthy()
  expect(first.headers.get('cache-control')).toContain('no-store')
  expect(await first.json()).toHaveProperty('item')
  const headers = { cookie, 'If-None-Match': revision }
  const next = await http(path, { headers })
  expect(next.status).toBe(304)
  await turn(ctx, id, guest, 'can i hear the options?')
  expect((await http(path, { headers })).status).toBe(200)
  await invite(ctx, guest, id)
  expect((await http(path, { headers })).status).toBe(404)
})
it('resolves both exact evaluator hooks through Hono and keeps keys out of the returned chat', async () => {
  const awb = 'X-HTTP'
  const key = secret()
  tms.events.set(awb, failed(awb))
  const base = '/eval/conversations'
  const body = (input: object) => ({
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  const start = await http(base, body({ awb, tms_api_key: key }))
  const first = (await start.json()) as { conversation_id: string; messages: { text: string }[] }
  expect(Object.keys(first).sort()).toEqual(['conversation_id', 'messages'])
  expect(JSON.stringify(first).includes(key)).toBe(false)
  expect(first.messages[0]?.text).toContain('Dellivery')
  expect((await http('/desk/cases/' + first.conversation_id)).status).toBe(404)
  const send = (text: string) =>
    http(base + '/' + first.conversation_id + '/messages', body({ text }))
  const proposed = await send(date + ' morning')
  expect(await proposed.json()).toMatchObject({
    messages: [{ text: expect.stringContaining('morning') }],
  })
  await send('actually evening')
  const end = await send('yes correct')
  expect(await end.json()).toMatchObject({
    messages: [{ text: expect.stringContaining('evening') }],
  })
  expect(tms.writes.size).toBe(1)
  expect(tms.shipments.get(awb)?.next_attempt).toMatchObject({ date, slot: 'evening' })
  expect((await http(base, body({ awb: 'bad input!', tms_api_key: key }))).status).toBe(400)
  expect((await http(base, { method: 'POST', body: 'X'.repeat(8200) })).status).toBe(413)
})

it('allocates separate samples to concurrent guests and records their language request', async () => {
  await Promise.all([
    testCase('TEST-LANG-1'),
    ingest(other, tenant, [failed('TEST-LANG-2')], new Map()),
  ])
  await testCase('TEST-LANG-3')
  const [a, b] = await Promise.all([
    tryRescue(ctx, guest, 'CUSTOMER_NOT_REACHABLE', 'en'),
    tryRescue(other, operator, 'CUSTOMER_NOT_REACHABLE', 'en'),
  ])
  expect(a.link.id).not.toBe(b.link.id)
  const profile = await http('/desk/profile')
  const cookie = profile.headers.get('set-cookie')!.split(';')[0]!
  const sample = await http('/desk/try', {
    method: 'POST',
    headers: { cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'CUSTOMER_NOT_REACHABLE', language: 'hinglish' }),
  })
  expect(sample.status).toBe(200)
  const value = (await sample.json()) as { id: string }
  const view = await info(value.id)
  expect(view.item.lang).toBe('hinglish')
  expect(view.messages.at(-1)?.text).toContain('Aapse')
})

it('a customer cannot approve a newer proposal from a stale tab, and STOP still wins', async () => {
  const id = await testCase('STALE-TAB')
  const view = async () => await load(ctx, id, guest)
  const first = (await view()).version
  const nonce = secret()
  await turn(ctx, id, guest, date + ' morning', nonce, first)
  const morning = (await view()).version
  // Retransmission cannot open a second proposal.
  await turn(ctx, id, guest, date + ' morning', nonce, first)
  expect((await view()).version).toBe(morning)
  await turn(other, id, guest, 'change to evening', secret(), morning)
  await expect(turn(ctx, id, guest, 'yes', secret(), morning)).rejects.toThrow('REFRESH_CASE')
  expect(tms.writes.size).toBe(0)
  expect((await view()).snapshot.slot).toBe('evening')
  await turn(ctx, id, guest, 'STOP', secret(), morning)
  expect((await view()).phase).toBe('opted_out')
  expect(tms.writes.size).toBe(1)
  expect(tms.shipments.get('STALE-TAB')?.opted_out).toBe(true)
})
it('removes high risk identifiers from decrypted history, even during takeover', async () => {
  const id = await testCase('MASK-VIEW')
  await turn(ctx, id, guest, 'my OTP is 123456')
  expect((await info(id)).messages[1]?.text).toBe('[Private details removed]')
  await operate(ctx, guest, id, { action: 'take' })
  await turn(ctx, id, guest, 'Call me on 0000000000')
  expect((await info(id)).messages.at(-1)?.text).toBe('[Private details removed]')
  await turn(ctx, id, guest, 'STOP messaging me at 0000000000')
  const thread = await info(id)
  expect(JSON.stringify(thread)).not.toContain('0000000000')
  expect(thread.item.phase).toBe('opted_out')
})

function scan(awb: string, attempt: number) {
  return {
    ...failed(awb),
    attempt_no: attempt,
    ndr_id: 'SCAN-' + awb + '-' + attempt,
    attempted_at: new Date(Date.UTC(2026, 10, attempt, 8)).toISOString(),
  }
}

it('links out-of-order reports on one page without duplicating outreach or hiding older history', async () => {
  const awb = 'X-HISTORY'
  const [c] = await ingest(ctx, tenant, [scan(awb, 2), scan(awb, 1), scan(awb, 2)], new Map())
  const id = c!.id
  expect(await ingest(ctx, tenant, [scan(awb, 1), scan(awb, 2)], new Map())).toHaveLength(0)
  const history = await info(id)
  expect(history.item.attempt).toBe(2)
  expect(history.messages).toHaveLength(1)
  expect(history.timeline.filter((e) => e.label === 'Additional delivery report')).toHaveLength(1)
  expect(history.manualOnly).toBe(false)
  await turn(ctx, id, guest, date + ' morning')
  expect((await info(id)).item.phase).toBe('review')
  await ingest(ctx, tenant, [{ ...scan(awb, 1), ndr_id: 'older-copy' }], new Map())
  expect((await info(id)).item.phase).toBe('review')
})

it('pauses stale consent when two replicas see a newer failure while a customer is deciding', async () => {
  const awb = 'X-OVERLAP'
  const [c] = await ingest(ctx, tenant, [scan(awb, 1)], new Map())
  const id = c!.id
  await turn(ctx, id, guest, date + ' afternoon')
  const before = await info(id)
  expect(before.pending).toBeTruthy()
  await Promise.all([ctx, other].map((db) => ingest(db, tenant, [scan(awb, 2)], new Map())))
  const current = await info(id)
  expect(current.item.phase).toBe('human')
  expect(current.pending).toBeUndefined()
  expect(current.manualOnly).toBe(true)
  expect(current.timeline.filter((e) => e.label === 'Additional delivery report')).toHaveLength(1)
  await expect(turn(ctx, id, guest, 'yes', secret(), before.item.version)).rejects.toThrow(
    'REFRESH_CASE',
  )
  await turn(ctx, id, guest, 'yes')
  await operate(ctx, guest, id, { action: 'take' })
  await expect(operate(ctx, guest, id, { action: 'release' })).rejects.toThrow('MANUAL_ONLY')
  expect(tms.writes.size).toBe(0)
})

it('associates a repeat evaluator start for a later scan with the existing private case', async () => {
  const awb = 'X-NEW-REPORT',
    key = secret()
  tms.events.set(awb, scan(awb, 1))
  const first = await startEvaluation(ctx, key, awb)
  tms.events.set(awb, scan(awb, 2))
  const second = await startEvaluation(ctx, key, awb)
  expect(second.conversation_id).toBe(first.conversation_id)
  const c = await load(ctx, first.conversation_id, { kind: 'eval' })
  expect(c.phase).toBe('human')
  expect(c.manualOnly).toBe(true)
})

it('keeps a per-shipment timeline across completed attempts without disclosing another guest’s case', async () => {
  const awb = 'X-NEXT'
  const [prior] = await ingest(ctx, tenant, [scan(awb, 1)], new Map())
  const first = prior!.id
  await invite(ctx, guest, first)
  await turn(ctx, first, guest, date + ' evening')
  await turn(ctx, first, guest, 'yes')
  expect((await info(first)).item.phase).toBe('resolved')
  const [later] = await ingest(ctx, tenant, [scan(awb, 2)], new Map())
  const second = later!.id
  expect(second).not.toBe(first)
  const combined = await info(second)
  expect(combined.item.status).toBe('NDR')
  expect(combined.item.attempt).toBe(2)
  expect(combined.timeline.filter((e) => e.label === 'Delivery failed')).toHaveLength(2)
  expect(combined.timeline.find((e) => e.label === 'Write verified')?.otherAttempt).toBe(1)
  expect(combined.messages).toHaveLength(1)
  expect(combined.receipts).toHaveLength(0)
  const limited = await detail(ctx, operator, second)
  expect(limited.timeline).toHaveLength(3)
  expect((await turn(ctx, first, guest, 'Change it again please')).messages).toHaveLength(0)
  expect((await info(second)).item.phase).toBe('waiting')
  await turn(ctx, first, guest, 'STOP')
  expect((await info(second)).item.phase).toBe('opted_out')
})

it('requires manual review for changes to an already accepted booking, even after takeover', async () => {
  const id = await testCase('X-FINAL')
  await turn(ctx, id, guest, date + ' evening')
  await turn(ctx, id, guest, 'yes')
  await turn(ctx, id, guest, 'No, can you please change that to morning?')
  expect((await info(id)).item.phase).toBe('human')
  await operate(ctx, guest, id, { action: 'take' })
  await expect(operate(ctx, guest, id, { action: 'release' })).rejects.toThrow('MANUAL_ONLY')
  await turn(ctx, id, guest, 'confirm it')
  expect(tms.writes.size).toBe(1)
  await operate(ctx, guest, id, { action: 'resolve' })
  expect((await info(id)).item.outcome).toBe('operator')
})

it('separates all three approvals and verifies the exact address, payment mode and booking', async () => {
  const awb = 'X-COMBINED',
    id = await testCase(awb)
  const text =
    'Please change my address to Flat 62, Demo Road, near Test School, Chennai 600020, switch to prepaid and deliver on ' +
    date +
    ' evening.'
  await turn(ctx, id, guest, text)
  expect(tms.writes.size).toBe(0)
  const signs: string[] = []
  for (const kind of ['address', 'payment-mode', 'reattempt']) {
    const row = await load(ctx, id, guest)
    expect(row.snapshot.proposal?.kind).toBe(kind)
    const nonce = secret()
    await turn(ctx, id, guest, 'yes, correct', nonce, row.version)
    // A network replay must never approve the *next* proposal.
    await turn(ctx, id, guest, 'yes, correct', nonce, row.version)
    const detail = await info(id)
    signs.push(detail.receipts[0]!.approval!)
    expect(detail.receipts).toHaveLength(signs.length)
    expect(tms.writes.size).toBe(signs.length)
  }
  expect(new Set(signs).size).toBe(3)
  expect(tms.shipments.get(awb)).toMatchObject({
    status: 'REATTEMPT_SCHEDULED',
    payment_mode: 'PREPAID_PENDING',
    address: {
      line1: 'Flat 62, Demo Road',
      landmark: 'Test School',
      city: 'Chennai',
      pincode: '600020',
    },
    next_attempt: { date, slot: 'evening' },
  })
  expect((await info(id)).item.phase).toBe('resolved')
})

it('shows a contested courier report only in the authorised queue and scorecard', async () => {
  const id = await testCase('X-DISPUTE')
  const before = await snapshot(ctx, operator, { brand: '', days: 0 })
  await invite(ctx, guest, id)
  await turn(ctx, id, guest, 'The delivery agent never called. Try ' + date + ' morning.')
  const c = await detail(ctx, guest, id)
  expect(c.item.disputed).toBe(true)
  expect(c.timeline.some((e) => e.label === 'Customer disputes courier report')).toBe(true)
  expect(c.remark).toBe('Phone switched off, no answer at door')
  const filter = listQuery.parse({ phase: 'disputed', search: 'X-DISPUTE' })
  expect((await list(ctx, guest, filter)).total).toBe(1)
  expect((await list(ctx, admin, filter)).total).toBe(1)
  expect((await list(ctx, operator, filter)).total).toBe(0)
  expect((await snapshot(ctx, guest, { brand: '', days: 0 })).disputes).toBeGreaterThan(
    before.disputes,
  )
  expect((await snapshot(ctx, operator, { brand: '', days: 0 })).disputes).toBe(before.disputes)
  expect(tms.writes.size).toBe(0)
})

it('withdraws consent while a confirmed booking is already accepted but still in flight', async () => {
  const id = await testCase('X-AFTER-SEND')
  await turn(ctx, id, guest, date + ' evening')
  const g = gate()
  tms.after(async () => {
    if (tms.writes.size === 1) await g.hold()
  })
  const booking = turn(ctx, id, guest, 'yes')
  await g.entered
  try {
    const stop = await turn(other, id, guest, 'STOP')
    expect(stop.messages).toHaveLength(1)
  } finally {
    g.unblock()
  }
  expect((await booking).messages).toHaveLength(0)
  const detail = await info(id)
  expect(detail.item.phase).toBe('opted_out')
  expect(detail.receipts).toHaveLength(2)
  expect(detail.receipts.every((r) => r.status === 'verified')).toBe(true)
  expect(detail.messages.at(-2)?.text).toBe('STOP')
  expect((await turn(ctx, id, guest, 'Yes')).messages).toHaveLength(0)
  expect(tms.writes.size).toBe(2)
  expect(tms.shipments.get('X-AFTER-SEND')?.opted_out).toBe(true)
})

it('adjusts both live timers after policy edits without creating a second reminder', async () => {
  const id = await testCase('X-NEW-TIMER')
  const first = { ...defaultPolicy, remindAfter: 10, escalateAfter: 25 }
  const later = { ...defaultPolicy, remindAfter: 60, escalateAfter: 120 }
  const earlier = { ...defaultPolicy, remindAfter: 6, escalateAfter: 14 }
  await ctx.db.rows(sql`update rescue.conversations set opened_at=now()-interval '12 minutes',
    due_at=now()+interval '18 minutes' where id=${id}`)
  try {
    await changePolicy(ctx, admin, 'Wakefit', first)
    await silence(ctx)
    expect((await info(id)).messages).toHaveLength(2)
    await ctx.db.rows(sql`update rescue.conversations set opened_at=now()-interval '30 minutes',
      reminder_at=now()-interval '18 minutes' where id=${id}`)
    await changePolicy(ctx, admin, 'Wakefit', later)
    await silence(ctx)
    expect((await info(id)).item.phase).toBe('waiting')
    await changePolicy(ctx, admin, 'Wakefit', earlier)
    await silence(ctx)
    expect((await info(id)).item.phase).toBe('human')
    expect((await info(id)).messages).toHaveLength(2)
  } finally {
    await changePolicy(ctx, admin, 'Wakefit', defaultPolicy)
  }
})

it('clears a stale evaluator key and later removes the isolated history without touching the demo', async () => {
  const awb = 'X-FORGET'
  tms.events.set(awb, failed(awb))
  const id = (await startEvaluation(ctx, secret(), awb)).conversation_id
  const row = await load(ctx, id, { kind: 'eval' })
  const setAge = async (days: number) => {
    await ctx.db.rows(
      sql`update rescue.tenants set expires_at=now()-${days}::int*interval '1 day' where id=${row.tenant}`,
    )
    expect(await tick(ctx)).toMatchObject({ cleanup: 0 })
    return ctx.db.one(sql`select credential from rescue.tenants where id=${row.tenant}`)
  }
  expect(await setAge(1)).toEqual({ credential: null })
  expect(await ctx.db.one(sql`select id from rescue.conversations where id=${id}`)).toBeTruthy()
  expect(await setAge(7)).toBeUndefined()
  expect(await ctx.db.one(sql`select id from rescue.conversations where id=${id}`)).toBeUndefined()
  expect(await ctx.db.one(sql`select id from rescue.tenants where id=${tenant}`)).toBeTruthy()
})

it('imports 2,000 NDRs across a quota boundary and catches an appended page without duplicate openings', async () => {
  const batch = Array.from({ length: 2000 }, (_, i) => failed('X-BULK-' + i))
  const pages: number[] = []
  vi.stubGlobal('fetch', async (input: string, options: RequestInit) => {
    const u = new URL(input)
    expect(u.pathname).toBe('/v1/ndr')
    expect(options.method).toBe('GET')
    expect(u.searchParams.get('status')).toBe('open')
    const page = Number(u.searchParams.get('page')),
      size = Number(u.searchParams.get('per_page'))
    expect(size).toBe(50)
    pages.push(page)
    return Response.json({
      data: batch.slice((page - 1) * size, page * size),
      page,
      per_page: size,
      next_page: page * size < batch.length ? page + 1 : null,
      total: batch.length,
    })
  })
  // Advance timestamps only in this fixture's local quota ledger. The
  // production admission check still runs for each call from each replica.
  const nextMinute = () =>
    ctx.db.rows(sql`update rescue.request_windows
    set hits=array(select t-interval '61 seconds' from unnest(hits) t) where bucket=${'tms:' + tenant}`)
  await ctx.db.rows(sql`update rescue.tenants set next_page=1,last_page=1 where id=${tenant}`)
  const cursor = () =>
    ctx.db.one(sql`select next_page,last_page from rescue.tenants where id=${tenant}`)
  for (let p = 1; p <= 40; p++) {
    if (p === 21) {
      await expect(intake(other, tenant)).rejects.toMatchObject({ code: 'RATE_LIMIT' })
      expect(await cursor()).toEqual({ next_page: 21, last_page: 40 })
      expect(pages).toHaveLength(20)
      await nextMinute()
    }
    expect(await intake(p % 2 ? ctx : other, tenant)).toBe(50)
  }
  expect(pages).toEqual(Array.from({ length: 40 }, (_, i) => i + 1))
  expect(await cursor()).toEqual({ next_page: 1, last_page: 40 })
  await nextMinute()
  // Last page was full. An intervening tail check discovers page 41.
  batch.push(failed('X-BULK-APPENDED'))
  expect(await intake(other, tenant, 40)).toBe(0)
  expect(await cursor()).toEqual({ next_page: 1, last_page: 41 })
  expect(await intake(ctx, tenant, 41)).toBe(1)
  expect(await intake(other, tenant, 41)).toBe(0)
  expect(await intake(ctx, tenant)).toBe(0)
  expect(await cursor()).toEqual({ next_page: 2, last_page: 41 })
  const audit = await ctx.db.one(sql`select count(distinct c.id)::int chats,
    count(distinct c.awb)::int shipments,count(m.id)::int messages
    from rescue.conversations c join rescue.messages m on c.id=m.conversation and c.tenant=m.tenant
    where c.tenant=${tenant} and c.awb like 'X-BULK-%' and m.source_id='opening'`)
  expect(audit).toEqual({ chats: 2001, shipments: 2001, messages: 2001 })
}, 30_000)

it('stops contact immediately when the TMS throttles an opt-out and safely syncs it later', async () => {
  const id = await testCase('X-SUPPRESS-NOW')
  await turn(ctx, id, guest, date + ' evening')
  let withheld: string | null = null
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith('/opt-out')) {
      withheld = new Headers(init?.headers).get('Idempotency-Key')
      return new Response(null, { status: 429, headers: { 'Retry-After': '180' } })
    }
    return tms.send(input, init)
  })
  expect((await turn(ctx, id, guest, 'STOP. Please return the order.')).messages).toHaveLength(1)
  expect(withheld).toBeTruthy()
  const before = await info(id)
  expect(before.item.phase).toBe('opted_out')
  expect(before.receipts).toHaveLength(1)
  expect(before.receipts[0]).toMatchObject({ kind: 'opt-out', status: 'pending' })
  expect(Date.parse(before.receipts[0]!.nextTry!)).toBeGreaterThan(Date.now() + 165000)
  const needsSync = listQuery.parse({ phase: 'unverified', search: 'X-SUPPRESS-NOW' })
  expect((await list(ctx, admin, needsSync)).total).toBe(1)
  expect(await reserve(other.db, 'tms:' + tenant, 30)).toBeGreaterThan(170000)
  expect(tms.writes.size).toBe(0)
  expect((await turn(other, id, guest, 'Yes')).messages).toHaveLength(0)
  await expect(operate(other, guest, id, { action: 'take' })).rejects.toThrow('CLOSED')
  // Advance the test pause and next retry together. A second replica
  // must reuse the authorization kept in storage, not a new operation.
  await ctx.db.rows(
    sql`update rescue.request_windows set blocked_until=now()-interval '1 second' where bucket=${'tms:' + tenant}`,
  )
  await ctx.db.rows(
    sql`update rescue.actions set next_try=now()-interval '1 second' where conversation=${id}`,
  )
  vi.stubGlobal('fetch', tms.send)
  expect(await tick(other)).toMatchObject({ recovery: 1 })
  expect([...tms.writes]).toEqual([withheld])
  expect(tms.shipments.get('X-SUPPRESS-NOW')?.opted_out).toBe(true)
  const after = await info(id)
  expect(after.messages).toHaveLength(before.messages.length)
  expect(after.receipts[0]?.status).toBe('verified')
  expect(after.receipts[0]?.nextTry).toBeNull()
  expect((await list(ctx, admin, needsSync)).total).toBe(0)
  expect(after.item.phase).toBe('opted_out')
  expect(await tick(ctx)).toMatchObject({ recovery: 0 })
})

it('gives a bounded retry time on the demo and accepts only authenticated STOP during a chat pause', async () => {
  const id = await testCase('X-PRIORITY-STOP')
  const link = await invite(ctx, guest, id)
  const session = await redeem(ctx, id, link.token)
  const pause = async (area: string) =>
    reserve(ctx.db, await ctx.vault.digest('limit:' + area, 'local'), 10, 12000)
  const profile = await http('/desk/profile')
  const cookie = profile.headers.get('set-cookie')!.split(';')[0]!
  await pause('samples')
  const blocked = await http('/desk/try', {
    method: 'POST',
    headers: { cookie, 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'CUSTOMER_NOT_REACHABLE', language: 'en' }),
  })
  expect(blocked.status).toBe(429)
  expect(Number(blocked.headers.get('Retry-After'))).toBeGreaterThan(0)
  expect(Number(blocked.headers.get('Retry-After'))).toBeLessThanOrEqual(12)
  await pause('chat')
  const request = (text: string, authorized = true) =>
    http('/chat/' + id + '/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(authorized ? { cookie: 'rescue-chat=' + session } : {}),
      },
      body: JSON.stringify({ text, nonce: secret() }),
    })
  expect((await request('reschedule tomorrow')).status).toBe(429)
  expect((await request('STOP', false)).status).toBe(403)
  expect((await info(id)).item.phase).toBe('waiting')
  expect((await request('STOP')).status).toBe(200)
  const final = await info(id)
  expect(final.item.phase).toBe('opted_out')
  expect(final.receipts[0]?.status).toBe('verified')
})

it('surfaces a write outage only to authorised viewers and prevents a second booking', async () => {
  const id = await testCase('X-OUTAGE')
  await invite(ctx, guest, id)
  const filter = listQuery.parse({ phase: 'unverified', search: 'X-OUTAGE' })
  const before = await profile(ctx, guest)
  const elsewhere = await profile(ctx, operator)
  const metrics = await snapshot(ctx, guest, { days: 0, brand: '' })
  const sent: (string | null)[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === 'POST' && String(input).endsWith('/reattempt')) {
      sent.push(new Headers(init.headers).get('Idempotency-Key'))
      return new Response(null, { status: 500 })
    }
    return tms.send(input, init)
  })
  await turn(ctx, id, guest, date + ' morning')
  const waiting = await turn(ctx, id, guest, 'Yes, correct')
  expect(waiting.messages[0]?.text).toContain('still checking')
  const pending = await info(id)
  expect(pending.item.phase).toBe('syncing')
  expect(pending.receipts[0]!.status).toBe('pending')
  expect((await profile(ctx, guest)).pendingWrites).toBe(before.pendingWrites! + 1)
  expect((await profile(other, operator)).pendingWrites).toBe(elsewhere.pendingWrites)
  expect((await list(ctx, guest, filter)).total).toBe(1)
  expect((await list(other, operator, filter)).total).toBe(0)
  expect(await turn(other, id, guest, 'yes')).toEqual({ messages: [] })
  expect((await info(id)).item.phase).toBe('syncing')

  for (let i = 2; i <= 5; i++) {
    // Advance the simulated minute, including the shared TMS request window.
    await ctx.db.rows(sql`delete from rescue.request_windows where bucket=${'tms:' + tenant}`)
    await ctx.db.rows(
      sql`update rescue.actions set next_try=now()-interval '1 second' where conversation=${id}`,
    )
    expect(await tick(other)).toMatchObject({ recovery: 1 })
  }
  const final = await info(id)
  expect(final.receipts).toHaveLength(1)
  expect(final.receipts[0]).toMatchObject({ status: 'blocked', attempts: 5, nextTry: null })
  expect(final.item.phase).toBe('human')
  expect(final.manualOnly).toBe(true)
  expect(new Set(sent)).toEqual(new Set([final.receipts[0]!.id]))
  expect(final.messages.filter((m) => m.text.includes('still checking'))).toHaveLength(1)
  expect(final.messages.at(-1)!.text).toContain('delivery team')
  expect((await profile(other, operator)).blockedWrites).toBe(elsewhere.blockedWrites)
  expect((await profile(ctx, guest)).blockedWrites).toBe(before.blockedWrites! + 1)
  expect((await list(ctx, admin, filter)).total).toBe(1)
  await operate(ctx, guest, id, { action: 'take' })
  await expect(operate(ctx, guest, id, { action: 'release' })).rejects.toThrow('MANUAL_ONLY')
  await operate(ctx, guest, id, { action: 'resolve' })
  expect((await list(ctx, guest, filter)).total).toBe(0)
  expect((await profile(ctx, guest)).blockedWrites).toBe(before.blockedWrites)
  expect((await snapshot(ctx, guest, { days: 0, brand: '' })).positive).toBe(metrics.positive)
  expect(tms.writes.size).toBe(0)
}, 30000)

it('distinguishes an edit from a duplicate confirmation while a booking is paused', async () => {
  const id = await testCase('X-THROTTLED-EDIT')
  await invite(ctx, guest, id)
  await turn(ctx, id, guest, date + ' morning')
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith('/reattempt'))
      return new Response(null, { status: 429, headers: { 'Retry-After': '180' } })
    return tms.send(input, init)
  })
  await turn(ctx, id, guest, 'Yes')
  expect((await info(id)).receipts[0]?.status).toBe('pending')
  await turn(ctx, id, guest, 'Yes but actually make it evening')
  expect((await info(id)).item.phase).toBe('human')
  await ctx.db.rows(sql`delete from rescue.request_windows where bucket=${'tms:' + tenant}`)
  await ctx.db.rows(
    sql`update rescue.actions set next_try=now()-interval '1 second' where conversation=${id}`,
  )
  vi.stubGlobal('fetch', tms.send)
  expect(await tick(other)).toMatchObject({ recovery: 1 })
  const final = await info(id)
  expect(final.receipts[0]?.status).toBe('cancelled')
  expect(final.item.phase).toBe('human')
  expect(tms.writes.size).toBe(0)
})

const draftTest = (patch: Partial<typeof defaultPolicy> = {}) =>
  trialInput.parse({
    nonce: secret(),
    brand: 'Snitch',
    reason: 'COD_NOT_READY',
    policy: { ...defaultPolicy, ...patch },
  })
const tester = (a: Desk) => ({ kind: 'trial', viewer: a.viewer }) as const

it('keeps a private draft and its receipt outside the desk, customer and evaluator', async () => {
  const shared = await profile(ctx, admin)
  const metrics = await snapshot(ctx, admin, { days: 0, brand: '' })
  const input = draftTest({ tone: 'formal', languages: ['hi', 'en'], allowed: ['payment-mode'] })
  const { id } = await startTrial(ctx, guest.viewer, input)
  expect(await startTrial(ctx, guest.viewer, input)).toEqual({ id })
  expect(tms.calls.filter((c) => c.path === 'sandbox/ndr')).toHaveLength(1)
  const a = tester(guest)
  const room = await chat(ctx, a, id)
  expect(room).toMatchObject({
    brand: input.brand,
    language: 'hi',
    languages: ['hi', 'en'],
    allowed: ['payment-mode'],
    phase: 'waiting',
  })
  expect(room.messages[0]?.text).toContain('नमस्कार।')
  expect(room.messages[0]?.text).toContain('हिंदी / English')
  const testCase = await load(ctx, id, a)
  expect(JSON.stringify(room)).not.toContain(testCase.awb)
  expect(JSON.stringify(room)).not.toContain(ctx.env.TRIAL_TMS_KEY)
  expect(testCase.tenant).not.toBe(tenant)
  for (const viewer of [operator, admin]) {
    await expect(chat(ctx, tester(viewer), id)).rejects.toThrow('NOT_FOUND')
    await expect(turn(ctx, id, tester(viewer), 'STOP')).rejects.toThrow('NOT_FOUND')
    await expect(info(id)).rejects.toThrow('NOT_FOUND')
  }
  await expect(chat(ctx, testCase.tenant, id)).rejects.toThrow('NOT_FOUND')
  await expect(operate(ctx, admin, id, { action: 'take' })).rejects.toThrow('NOT_FOUND')
  await expect(invite(ctx, admin, id)).rejects.toThrow('NOT_FOUND')
  await expect(turn(ctx, id, { kind: 'eval' }, 'STOP')).rejects.toThrow('NOT_FOUND')
  await expect(turn(ctx, id, { kind: 'chat', tenant: testCase.tenant }, 'yes')).rejects.toThrow(
    'NOT_FOUND',
  )
  await expect(startEvaluation(ctx, ctx.env.TRIAL_TMS_KEY!, testCase.awb)).rejects.toThrow(
    'NOT_EVALUATION',
  )
  await expect(changePolicy(ctx, guest, input.brand, input.policy)).rejects.toThrow('OWNER_ONLY')
  await turn(ctx, id, a, 'I want to pay online')
  const review = await chat(ctx, a, id)
  expect(review.proposal).toBe('payment-mode')
  expect(review.trial?.receipts).toEqual([])
  const approval = secret()
  await turn(ctx, id, a, 'Yes, correct', approval, review.version)
  await turn(ctx, id, a, 'Yes, correct', approval, review.version)
  expect((await chat(ctx, a, id)).trial?.receipts).toEqual([
    { kind: 'payment-mode', status: 'verified' },
  ])
  expect(tms.writes.size).toBe(1)
  expect(tms.shipments.get(testCase.awb)?.payment_mode).toBe('PREPAID_PENDING')
  expect((await profile(ctx, admin)).policies).toEqual(shared.policies)
  const after = await snapshot(ctx, admin, { days: 0, brand: '' })
  for (const k of [
    'total',
    'resolved',
    'verifiedActions',
    'contacted',
    'positive',
    'open',
    'privateCount',
  ] as const)
    expect(after[k]).toEqual(metrics[k])
})

it('separates guests, repeated tests, disabled actions and STOP even with the same phone', async () => {
  const input = draftTest({ allowed: [] })
  const a = tester(guest),
    b = tester(operator)
  const first = await startTrial(ctx, a.viewer, input)
  const second = await startTrial(ctx, b.viewer, input)
  const third = await startTrial(ctx, a.viewer, draftTest())
  expect(new Set([first.id, second.id, third.id]).size).toBe(3)
  await turn(ctx, first.id, a, 'I want to pay online')
  expect((await chat(ctx, a, first.id)).phase).toBe('human')
  await turn(ctx, first.id, a, 'yes')
  expect(tms.writes.size).toBe(0)
  await turn(ctx, first.id, a, 'STOP')
  expect((await chat(ctx, a, first.id)).phase).toBe('opted_out')
  expect((await chat(ctx, b, second.id)).phase).toBe('waiting')
  await turn(ctx, third.id, a, 'I want to pay online')
  expect((await chat(ctx, a, third.id)).proposal).toBe('payment-mode')
  expect(tms.writes.size).toBe(1)
  expect(
    await ctx.db.one(
      sql`select cardinality(hits) as used from rescue.request_windows where bucket='tms:trial'`,
    ),
  ).toEqual({ used: 5 })
})

it('advances one deadline at a time, never someone else’s or after a reply', async () => {
  const input = draftTest({ remindAfter: 720, escalateAfter: 1440 })
  const a = tester(guest)
  const { id } = await startTrial(ctx, a.viewer, input)
  const demoId = await testCase('X-PRIVATE-TIMER')
  const step = { id, viewer: a.viewer, version: 1 }
  expect(await silence(ctx, 1, { ...step, viewer: admin.viewer })).toBe(0)
  expect(await silence(ctx, 1, { ...step, id: demoId })).toBe(0)
  const race = await Promise.all([silence(ctx, 1, step), silence(other, 1, step)])
  expect(race.sort()).toEqual([0, 1])
  const room = await chat(ctx, a, id)
  expect(room.trial).toMatchObject({
    reminded: true,
    replied: false,
    remindAfter: 720,
    escalateAfter: 1440,
  })
  expect(room.messages).toHaveLength(2)
  expect(await silence(ctx, 1, step)).toBe(0)
  expect(await silence(ctx, 1, { ...step, version: room.version })).toBe(1)
  expect((await chat(ctx, a, id)).phase).toBe('human')
  expect((await chat(ctx, a, id)).messages).toHaveLength(2)
  expect((await chat(ctx, tenant, demoId)).messages).toHaveLength(1)
  const replied = await startTrial(ctx, a.viewer, draftTest())
  await turn(ctx, replied.id, a, 'I want to pay online')
  const current = await chat(ctx, a, replied.id)
  expect(await silence(ctx, 1, { ...step, id: replied.id, version: current.version })).toBe(0)
  expect((await chat(ctx, a, replied.id)).messages).toEqual(current.messages)
  expect(tms.writes.size).toBe(0)
})

it('rejects missing, demo or rotated test keys and a reused sandbox shipment', async () => {
  const input = draftTest()
  for (const key of [undefined, ctx.env.DEMO_TMS_KEY]) {
    await expect(
      startTrial({ ...ctx, env: { ...ctx.env, TRIAL_TMS_KEY: key } }, guest.viewer, input),
    ).rejects.toThrow('TRIAL_UNAVAILABLE')
  }
  expect(tms.calls).toHaveLength(0)
  const { id } = await startTrial(ctx, guest.viewer, input)
  const a = tester(guest)
  const prior = await load(ctx, id, a)
  const env = { ...ctx.env, TRIAL_TMS_KEY: secret() }
  await expect(turn({ ...ctx, env }, id, a, 'I want to pay online')).rejects.toThrow(
    'TRIAL_UNAVAILABLE',
  )
  vi.stubGlobal('fetch', async () => Response.json(tms.events.get(prior.awb)))
  await expect(startTrial(ctx, operator.viewer, input)).rejects.toThrow()
  expect((await chat(ctx, a, id)).messages).toHaveLength(1)
  expect(tms.writes.size).toBe(0)
})

it('reconciles a private write, then blocks access at expiry and clears only that test', async () => {
  const a = tester(guest)
  const { id } = await startTrial(ctx, a.viewer, draftTest())
  const row = await load(ctx, id, a)
  await turn(ctx, id, a, 'I want to pay online')
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).endsWith('/payment-mode'))
      return new Response(null, { status: 429, headers: { 'Retry-After': '180' } })
    return tms.send(input, init)
  })
  await turn(ctx, id, a, 'yes')
  expect((await chat(ctx, a, id)).trial?.receipts[0]?.status).toBe('pending')
  vi.stubGlobal('fetch', tms.send)
  await ctx.db.rows(sql`delete from rescue.request_windows where bucket='tms:trial'`)
  await ctx.db.rows(
    sql`update rescue.actions set next_try=now()-interval '1 second' where conversation=${id}`,
  )
  expect(await tick(other)).toMatchObject({ recovery: 1 })
  expect((await chat(ctx, a, id)).trial?.receipts[0]?.status).toBe('verified')
  const separate = await startTrial(ctx, a.viewer, draftTest())
  await ctx.db.rows(
    sql`update rescue.tenants set expires_at=now()-interval '1 second' where id=${row.tenant}`,
  )
  await expect(chat(ctx, a, id)).rejects.toThrow('NOT_FOUND')
  await expect(turn(ctx, id, a, 'STOP')).rejects.toThrow('NOT_FOUND')
  await tick(other)
  expect(
    await ctx.db.one(sql`select id from rescue.tenants where id=${row.tenant}`),
  ).toBeUndefined()
  expect(
    await ctx.db.one(sql`select id from rescue.actions where conversation=${id}`),
  ).toBeUndefined()
  expect((await chat(ctx, a, separate.id)).phase).toBe('waiting')
  expect(await registerDemo(ctx)).toBe(tenant)
})

// Give each official sandbox its own records and authentication, even
// when both issue the same tracking number and customer phone.
function twoSandboxes() {
  const portal = transport(portalOrigin)
  const portalKey = 'tms_' + secret()
  const mainKey = 'tms_' + secret()
  const awb = 'X-SHARED'
  for (const courier of [tms, portal]) courier.events.set(awb, failed(awb, 'same-0000000000'))
  const calls: string[] = []
  const send: typeof fetch = async (input, init) => {
    const url = new URL(String(input))
    const token = new Headers(init?.headers).get('Authorization')
    const old = url.origin === portalOrigin
    const courier = old ? portal : tms
    if (token === 'Bearer ' + ctx.env.DEMO_TMS_KEY && !old) return tms.send(input, init)
    calls.push((old ? 'portal ' : 'replacement ') + init?.method + ' ' + url.pathname + url.search)
    if (token !== 'Bearer ' + (old ? portalKey : mainKey))
      return Response.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 })
    return courier.send(input, init)
  }
  vi.stubGlobal('fetch', send)
  const start = (credential: string, hint?: string, tracking = awb) =>
    http('/eval/conversations', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(hint ? { 'X-RescueOS-Sandbox': hint } : {}),
      },
      body: JSON.stringify({ awb: tracking, tms_api_key: credential }),
    })
  return { portal, portalKey, mainKey, awb, calls, send, start }
}

it('uses the unmodified judge requests on either sandbox without mixing identical AWBs', async () => {
  const { portal, portalKey, mainKey, awb, calls, start } = twoSandboxes()
  const primary = await start(mainKey)
  const alternate = await start(portalKey)
  expect([primary.status, alternate.status]).toEqual([200, 200])
  expect(calls).toEqual([
    'replacement GET /v1/pincodes/110001',
    'replacement GET /v1/ndr?awb=' + awb,
    'replacement GET /v1/pincodes/110001',
    'portal GET /v1/pincodes/110001',
    'portal GET /v1/ndr?awb=' + awb,
  ])
  const a = (await primary.json()).conversation_id
  const b = (await alternate.json()).conversation_id
  expect(a).not.toBe(b)
  const body = await load(ctx, b, { kind: 'eval' })
  expect(body.tms_origin).toBe(portalOrigin)
  expect(body.credential).not.toContain(portalKey)
  expect((await http('/desk/cases/' + b)).status).toBe(404)
  calls.length = 0
  expect((await (await start(portalKey)).json()).conversation_id).toBe(b)
  expect(calls).toEqual(['portal GET /v1/ndr?awb=' + awb])
  const send = async (id: string, text: string) => {
    const r = await http('/eval/conversations/' + id + '/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    })
    expect(r.status).toBe(200)
    const result = await r.json()
    expect(JSON.stringify(result)).not.toContain(portalKey)
    return result.messages
  }
  await send(b, date + ' morning')
  await send(b, 'Nahi, shaam ko')
  expect(portal.writes.size).toBe(0)
  await send(b, 'haan sahi hai')
  await send(b, 'haan sahi hai')
  expect(portal.shipments.get(awb)?.next_attempt).toMatchObject({ date, slot: 'evening' })
  expect(portal.writes.size).toBe(1)
  expect(calls.every((c) => c.startsWith('portal '))).toBe(true)
  expect(tms.writes.size).toBe(0)
  calls.length = 0
  await send(a, 'STOP')
  expect(await send(a, 'hello')).toEqual([])
  expect(tms.shipments.get(awb)?.opted_out).toBe(true)
  expect(portal.shipments.get(awb)?.opted_out).toBe(false)
  expect(calls.every((c) => c.startsWith('replacement '))).toBe(true)
})

it('accepts an explicit single sandbox, refuses a different host after binding and never follows URL hints', async () => {
  const { portalKey, mainKey, start, calls, awb } = twoSandboxes()
  expect((await start(portalKey, 'https://elsewhere.invalid')).status).toBe(400)
  for (const forbidden of [
    ctx.env.DEMO_TMS_KEY,
    ctx.env.TRIAL_TMS_KEY!,
    ctx.env.ADMIN_KEY,
    ctx.env.ENCRYPTION_KEY,
  ])
    expect((await start(forbidden, 'portal')).status).toBe(403)
  expect(calls).toHaveLength(0)
  expect((await start(portalKey, 'portal')).status).toBe(200)
  expect((await start(mainKey, 'replacement')).status).toBe(200)
  expect((await start(portalKey, 'replacement')).status).toBe(409)
  expect((await start(mainKey, 'portal')).status).toBe(409)
  expect(calls).toEqual(['portal GET /v1/ndr?awb=' + awb, 'replacement GET /v1/ndr?awb=' + awb])
})

it('stops after both services reject a new sandbox key and never sends a shipment number', async () => {
  const { start, calls } = twoSandboxes()
  expect((await start('tms_' + secret())).status).toBe(401)
  expect(calls).toEqual(['replacement GET /v1/pincodes/110001', 'portal GET /v1/pincodes/110001'])
})

it('does not change hosts if the authenticated server cannot find a shipment', async () => {
  const { start, mainKey, portalKey, calls } = twoSandboxes()
  expect((await start(mainKey, undefined, 'X-ABSENT')).status).toBe(404)
  expect(calls.filter((c) => c.startsWith('portal '))).toHaveLength(0)
  calls.length = 0
  expect((await start(portalKey, undefined, 'X-OTHER')).status).toBe(404)
  expect(calls.filter((c) => c.includes('ndr?'))).toEqual(['portal GET /v1/ndr?awb=X-OTHER'])
})

it.each([301, 401, 403, 404, 429, 500])(
  'leaves an ambiguous probe on the primary for HTTP %i',
  async (status) => {
    const { mainKey, start } = twoSandboxes()
    const destinations: string[] = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      destinations.push(String(input))
      return Response.json(
        { error: { code: 'OTHER' } },
        { status, headers: { 'Retry-After': '180' } },
      )
    })
    const response = await start(mainKey)
    expect(response.ok).toBe(false)
    expect(destinations).toEqual(Array(status === 500 ? 4 : 1).fill(origin + '/v1/pincodes/110001'))
  },
)

it('does not discover a second host after a key has already been accepted', async () => {
  const { mainKey, start } = twoSandboxes()
  expect((await start(mainKey)).status).toBe(200)
  const fetcher = vi.fn(async () =>
    Response.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 }),
  )
  vi.stubGlobal('fetch', fetcher)
  expect((await start(mainKey)).status).toBe(401)
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('reconciles a portal write on the portal after a lost response and worker restart', async () => {
  const { portal, portalKey, send, awb, calls } = twoSandboxes()
  const access = { kind: 'eval' } as const
  const id = (await startEvaluation(ctx, portalKey, awb)).conversation_id
  const row = await load(ctx, id, access)
  calls.length = 0
  await turn(ctx, id, access, 'I want to pay online')
  let unavailable = false
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (unavailable) return new Response(null, { status: 429, headers: { 'Retry-After': '180' } })
    const response = await send(input, init)
    if (init?.method === 'POST') {
      unavailable = true
      throw new Error('Courier saved the change but the response was lost')
    }
    return response
  })
  await turn(ctx, id, access, 'yes')
  expect((await load(ctx, id, access)).phase).toBe('syncing')
  expect(portal.writes.size).toBe(1)
  vi.stubGlobal('fetch', send)
  await ctx.db.rows(sql`delete from rescue.request_windows where bucket=${'tms:' + row.tenant}`)
  await ctx.db.rows(
    sql`update rescue.actions set next_try=now()-interval '1 second' where conversation=${id}`,
  )
  expect(await tick(other)).toMatchObject({ recovery: 1 })
  expect((await load(other, id, access)).phase).toBe('resolved')
  expect(portal.shipments.get(awb)?.payment_mode).toBe('PREPAID_PENDING')
  expect(portal.writes.size).toBe(1)
  expect(calls.filter((c) => c.includes(' POST '))).toHaveLength(1)
  expect(calls.every((c) => c.startsWith('portal '))).toBe(true)
  expect(tms.writes.size).toBe(0)
})

it('keeps reminders and STOP on the portal and retires its expired credentials', async () => {
  const { portalKey, portal, awb, calls } = twoSandboxes()
  const access = { kind: 'eval' } as const
  const id = (await startEvaluation(ctx, portalKey, awb)).conversation_id
  const row = await load(ctx, id, access)
  calls.length = 0
  await ctx.db.rows(sql`update rescue.conversations set opened_at=now()-interval '35 minutes',
    due_at=now()-interval '5 minutes' where id=${id}`)
  await silence(ctx)
  await silence(other)
  expect(
    await ctx.db.one(sql`select count(*)::int as n from rescue.messages
    where conversation=${id} and source_id='reminder'`),
  ).toEqual({ n: 1 })
  await turn(ctx, id, access, 'STOP')
  expect(portal.shipments.get(awb)?.opted_out).toBe(true)
  expect(calls.every((c) => c.startsWith('portal '))).toBe(true)
  await ctx.db.rows(
    sql`update rescue.tenants set expires_at=now()-interval '1 minute' where id=${row.tenant}`,
  )
  await expect(load(ctx, id, access)).rejects.toThrow('NOT_FOUND')
  await tick(other)
  expect(
    await ctx.db.one(sql`select credential from rescue.tenants where id=${row.tenant}`),
  ).toEqual({ credential: null })
})

it('rejects an altered tenant binding even when the other address is on the allowlist', async () => {
  const { portalKey, awb, calls } = twoSandboxes()
  const id = (await startEvaluation(ctx, portalKey, awb)).conversation_id
  const row = await load(ctx, id, { kind: 'eval' })
  await ctx.db.rows(sql`update rescue.tenants set tms_origin=${origin} where id=${row.tenant}`)
  calls.length = 0
  await expect(startEvaluation(ctx, portalKey, awb)).rejects.toThrow('SANDBOX_MISMATCH')
  await expect(turn(ctx, id, { kind: 'eval' }, 'Tomorrow morning')).rejects.toThrow(
    'SANDBOX_MISMATCH',
  )
  expect(calls).toEqual([])
})
