import { Hono, type Context as HonoContext } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { z } from 'zod'
import type { Env } from './env'
import { equals, Vault } from './privacy'
import { sql, withDb } from './db/client'
import type { Connection } from './db/intake'
import { tenantId } from './db/sandbox'
import { KnownError } from './db/case'
import { startTrial, trialInput } from './db/trials'
import { silence } from './scheduler'
import {
  type Desk,
  detail,
  chat,
  profile,
  list,
  listQuery,
  snapshot,
  viewRevision,
} from './db/views'
import { cap, commandInput, invite, operate, redeem, tryRescue, changePolicy } from './db/ops'
import { policySchema, brands } from './agent/policy'
import { reasons, type Reason } from '../shared/domain'
import { langs } from '../shared/interpret'
import { turn } from './service'
import { isOptOut } from './agent/understand'

type Bindings = { Bindings: Env }
type Web = HonoContext<Bindings>
const sessionCookie = 'rescue-desk'
const secure = { sameSite: 'Strict' as const, httpOnly: true, secure: true }
const ip = (c: Web) => c.req.header('CF-Connecting-IP') ?? 'local'
const uuid = (c: Web) => z.uuid().parse(c.req.param('id'))
const admin = (c: Web) =>
  Boolean(c.env.ADMIN_KEY) &&
  equals(c.req.header('Authorization') ?? '', 'Bearer ' + c.env.ADMIN_KEY)
const connect = <T>(c: Web, task: (ctx: Connection) => Promise<T>) =>
  withDb(c.env, c.executionCtx, (db) =>
    task({ db, env: c.env, vault: new Vault(c.env.ENCRYPTION_KEY) }),
  )

type Session = { viewer: string; admin: boolean; exp: number }
async function newSession(c: Web, vault: Vault, owner = false): Promise<Session> {
  const lifetime = owner ? 4 * 3600 : 24 * 3600
  const value = { viewer: crypto.randomUUID(), admin: owner, exp: Date.now() + lifetime * 1000 }
  setCookie(c, sessionCookie, await vault.seal('desk-session', value), {
    ...secure,
    maxAge: lifetime,
    path: '/api/desk',
  })
  return value
}
async function desk<T>(
  c: Web,
  task: (ctx: Connection, a: Desk) => Promise<T>,
  area: 'desk' | 'trial' | 'trial-stop' = 'desk',
) {
  return connect(c, async (ctx) => {
    let session: Session | undefined
    if (area === 'desk' && admin(c))
      session = { viewer: 'owner', admin: true, exp: Date.now() + 30000 }
    else {
      const token = getCookie(c, sessionCookie)
      if (token)
        session = await ctx.vault.open<Session>('desk-session', token).catch(() => undefined)
    }
    if (!session || session.exp <= Date.now()) {
      if (c.req.method !== 'GET') throw new KnownError('SESSION_EXPIRED', 403)
      session = await newSession(c, ctx.vault)
    }
    if (!session.admin && c.req.method !== 'GET' && area !== 'trial-stop')
      await cap(ctx, ip(c), area, 36)
    const tenant = await tenantId(ctx.vault, c.env.DEMO_TMS_KEY)
    return task(ctx, { kind: 'demo', tenant, viewer: session.viewer, admin: session.admin })
  })
}
export const deskApi = new Hono<Bindings>()
deskApi.post('/desk/session', async (c) => {
  const { key } = z.object({ key: z.string().max(128) }).parse(await c.req.json())
  return c.json(
    await connect(c, async (ctx) => {
      await cap(ctx, ip(c), 'access', 8)
      if (key && !equals(key, c.env.ADMIN_KEY)) throw new KnownError('ACCESS_DENIED', 403)
      await newSession(c, ctx.vault, Boolean(key))
      return { admin: Boolean(key) }
    }),
  )
})
deskApi.get('/desk/profile', async (c) => c.json(await desk(c, profile)))
deskApi.get('/desk/overview', async (c) => {
  const query = listQuery.parse(c.req.query())
  return c.json(await desk(c, (ctx, a) => snapshot(ctx, a, query)))
})
deskApi.get('/desk/cases', async (c) => {
  const f = listQuery.parse(c.req.query())
  return c.json(await desk(c, (ctx, a) => list(ctx, a, f)))
})
async function conditional<T extends object>(c: Web, tag: string, read: () => Promise<T>) {
  c.header('ETag', tag)
  if (c.req.header('If-None-Match') === tag) return c.body(null, 304)
  return c.json(await read())
}
deskApi.get('/desk/cases/:id', async (c) =>
  desk(c, async (ctx, a) => {
    const id = uuid(c)
    const tag = await viewRevision(ctx, a.tenant, id, a)
    return conditional(c, tag, () => detail(ctx, a, id))
  }),
)
deskApi.post('/desk/cases/:id/operate', async (c) => {
  const input = commandInput.parse(await c.req.json())
  return c.json(
    await desk(c, async (ctx, a) => {
      await operate(ctx, a, uuid(c), input)
      return { ok: true }
    }),
  )
})
deskApi.post('/desk/cases/:id/invite', async (c) =>
  c.json(await desk(c, (ctx, a) => invite(ctx, a, uuid(c)))),
)
deskApi.post('/desk/try', async (c) => {
  const { reason, language } = z
    .object({ reason: z.enum(Object.keys(reasons) as Reason[]), language: z.enum(langs) })
    .parse(await c.req.json())
  return c.json(
    await desk(c, async (ctx, a) => {
      await cap(ctx, ip(c), 'samples', 10)
      const { link, switchLanguage } = await tryRescue(ctx, a, reason, language)
      if (switchLanguage) {
        const preferred = { en: 'English', hinglish: 'Hinglish', hi: 'हिंदी', ta: 'தமிழ்' }
        await turn(ctx, link.id, a, preferred[language])
      }
      return link
    }),
  )
})
deskApi.post('/desk/policy', async (c) => {
  const { brand, policy } = z
    .object({ brand: z.enum(brands), policy: policySchema })
    .parse(await c.req.json())
  return c.json(
    await desk(c, async (ctx, a) => {
      await changePolicy(ctx, a, brand, policy)
      return { ok: true }
    }),
  )
})
const messageInput = z.object({
  text: z.string().trim().min(1).max(1600),
  nonce: z.uuid(),
  version: z.number().int().min(0).optional(),
})

deskApi.post('/desk/trials', async (c) => {
  const input = trialInput.parse(await c.req.json())
  return c.json(
    await desk(
      c,
      async (ctx, a) => {
        await cap(ctx, a.viewer, 'trial-starts', 8)
        return startTrial(ctx, a.viewer, input)
      },
      'trial',
    ),
  )
})
deskApi.get('/desk/trials/:id', async (c) =>
  c.json(
    await desk(c, (ctx, a) => chat(ctx, { kind: 'trial', viewer: a.viewer }, uuid(c)), 'trial'),
  ),
)
deskApi.post('/desk/trials/:id/messages', async (c) => {
  const { text, nonce, version } = messageInput
    .required()
    .strict()
    .parse(await c.req.json())
  return c.json(
    await desk(
      c,
      (ctx, a) => turn(ctx, uuid(c), { kind: 'trial', viewer: a.viewer }, text, nonce, version),
      isOptOut(text) ? 'trial-stop' : 'trial',
    ),
  )
})
deskApi.post('/desk/trials/:id/advance', async (c) => {
  const { version } = z
    .strictObject({ version: z.number().int().positive() })
    .parse(await c.req.json())
  return c.json(
    await desk(
      c,
      async (ctx, a) => {
        const id = uuid(c)
        const moved = await silence(ctx, 1, { viewer: a.viewer, id, version })
        const current = await chat(ctx, { kind: 'trial', viewer: a.viewer }, id)
        if (!moved) throw new KnownError('REFRESH_CASE', 409)
        return current
      },
      'trial',
    ),
  )
})
deskApi.post('/chat/:id/redeem', async (c) => {
  const id = uuid(c)
  const { token } = z.object({ token: z.string().min(32).max(128) }).parse(await c.req.json())
  return c.json(
    await connect(c, async (ctx) => {
      await cap(ctx, ip(c), 'redeem', 24)
      const sealed = await redeem(ctx, id, token)
      setCookie(c, 'rescue-chat', sealed, { ...secure, maxAge: 7200, path: '/api/chat/' + id })
      return { ok: true }
    }),
  )
})
async function customer<T>(
  c: Web,
  task: (ctx: Connection, tenant: string, id: string) => Promise<T>,
) {
  const id = uuid(c)
  const token = getCookie(c, 'rescue-chat')
  if (!token) throw new KnownError('PRIVATE_CHAT', 403)
  return connect(c, async (ctx) => {
    const user = await ctx.vault
      .open<{ tenant: string; id: string; exp: number }>('chat-session', token)
      .catch(() => null)
    if (!user || user.id !== id || user.exp < Date.now()) throw new KnownError('LINK_EXPIRED', 410)
    return task(ctx, user.tenant, id)
  })
}
deskApi.get('/chat/:id', async (c) =>
  customer(c, async (ctx, tenant, id) => {
    const tag = await viewRevision(ctx, tenant, id)
    return conditional(c, tag, () => chat(ctx, tenant, id))
  }),
)
deskApi.post('/chat/:id/messages', async (c) => {
  const { text, nonce, version } = messageInput.parse(await c.req.json())
  return c.json(
    await customer(c, async (ctx, tenant, id) => {
      // A legitimate opt-out must still work when another chat on the
      // same network has used the shared allowance. Access is checked above.
      if (!isOptOut(text)) await cap(ctx, ip(c), 'chat', 36)
      return turn(ctx, id, { kind: 'chat', tenant }, text, nonce, version)
    }),
  )
})
// Owner can run a controlled role-play on an isolated synthetic shipment. This
// cannot target an evaluator tenant or impersonate credentials from a browser.
deskApi.post('/admin/cases/:id/roleplay', async (c) => {
  if (!admin(c)) return c.notFound()
  const { text } = z.object({ text: z.string().min(1).max(1600) }).parse(await c.req.json())
  return c.json(await desk(c, (ctx, a) => turn(ctx, uuid(c), a, text)))
})

deskApi.get('/desk/reports', async (c) =>
  c.json(
    await desk(c, async (ctx, a) => {
      return ctx.db.rows(sql`select r.id,r.mode,r.at,r.revision,r.summary,
    (select json_agg(result order by scenario) from rescue.evaluation_results e
      where e.tenant=r.tenant and e.run=r.id) as results
   from rescue.evaluation_runs r where r.tenant=${a.tenant}
   order by r.at desc limit 3`)
    }),
  ),
)
