import { analysisInput } from '../shared/interpret'
import { safeWords } from '../shared/vocabulary'
import { deskApi } from './desk'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { sql, withDb } from './db/client'
import type { Env } from './env'
import { analyze, compose } from './agent/mcp'
import { replyInput } from '../shared/reply'
import { turn } from './service'
import { equals, Vault } from './privacy'
import { KnownError } from './db/case'
import { intake, tick } from './scheduler'
import type { Context } from './env'
import { startEvaluation, registerDemo } from './db/intake'
import { TmsError, awbPattern } from './tms/client'

export const app = new Hono<{ Bindings: Env }>()
app.onError((err, c) => {
  if (err instanceof KnownError) {
    if (err.retryMs) c.header('Retry-After', String(Math.ceil(err.retryMs / 1000)))
    return c.json({ error: err.code }, err.status)
  }
  if (err instanceof TmsError) {
    const code = err.status
    if (err.retryMs) c.header('Retry-After', String(Math.ceil(err.retryMs / 1000)))
    return c.json(
      { error: err.code },
      code === 404
        ? 404
        : code === 403
          ? 403
          : code === 401
            ? 401
            : code === 409
              ? 409
              : code === 429
                ? 429
                : code === 400
                  ? 400
                  : 503,
    )
  }
  if (err instanceof z.ZodError || err instanceof SyntaxError)
    return c.json({ error: 'invalid_request' }, 400)
  return c.json({ error: 'service_temporarily_unavailable' }, 503)
})
app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'private, no-store')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('X-Content-Type-Options', 'nosniff')
  if (c.req.header('Origin') && c.req.header('Origin') !== new URL(c.req.url).origin)
    return c.json({ error: 'origin' }, 403)
  await next()
})
app.use('/api/*', bodyLimit({ maxSize: 8192, onError: (c) => c.json({ error: 'too_large' }, 413) }))
app.get('/api/health', async (c) =>
  withDb(c.env, c.executionCtx, async (db) => {
    await db.one(sql`select 1 as ok from rescue.tenants limit 1`)
    return c.json({ service: 'RescueOS', ready: true })
  }),
)
app.post('/api/admin/interpret', async (c) => {
  if (!c.env.ADMIN_KEY || !equals(c.req.header('Authorization') ?? '', 'Bearer ' + c.env.ADMIN_KEY))
    return c.notFound()
  const turn = analysisInput.parse(await c.req.json())
  if (safeWords(turn.words) !== turn.words) return c.json({ error: 'invalid_request' }, 400)
  return c.json(await analyze(c.env.MCP, turn))
})
app.post('/api/admin/compose', async (c) => {
  if (!c.env.ADMIN_KEY || !equals(c.req.header('Authorization') ?? '', 'Bearer ' + c.env.ADMIN_KEY))
    return c.notFound()
  const input = replyInput.parse(await c.req.json())
  return c.json(await compose(c.env.MCP, input))
})
app.post('/api/admin/diagnostic', async (c) => {
  if (!equals(c.req.header('Authorization') ?? '', 'Bearer ' + c.env.ADMIN_KEY) || !c.env.ADMIN_KEY)
    return c.notFound()
  const { provider } = await c.req.json<{ provider: string }>()
  if (provider !== 'gemma' && provider !== 'qwen') return c.notFound()
  const test = await analyze(c.env.MCP, {
    words: 'please come tomorrow evening',
    context: 'delivery',
    language: 'en',
    provider,
  })
  return c.json(test)
})
app.use('/api/eval/*', async (c, next) => {
  if (c.env.EVAL_ENABLED !== 'true') return c.notFound()
  await next()
})
const startSchema = z.object({
  awb: z.string().trim().regex(awbPattern),
  tms_api_key: z
    .string()
    .trim()
    .min(1)
    .max(512)
    .regex(/^[!-~]+$/),
})
const turnSchema = z.object({ text: z.string().trim().min(1).max(1600) })
app.post('/api/eval/conversations', async (c) => {
  const input = startSchema.parse(await c.req.json())
  const sandbox = z
    .enum(['replacement', 'portal'])
    .optional()
    .parse(c.req.header('X-RescueOS-Sandbox'))
  const vault = new Vault(c.env.ENCRYPTION_KEY)
  const response = await withDb(c.env, c.executionCtx, (db) =>
    startEvaluation({ env: c.env, db, vault }, input.tms_api_key, input.awb, sandbox),
  )
  return c.json(response)
})
app.post('/api/eval/conversations/:id/messages', async (c) => {
  const id = z.uuid().parse(c.req.param('id'))
  const { text } = turnSchema.parse(await c.req.json())
  const vault = new Vault(c.env.ENCRYPTION_KEY)
  const response = await withDb(c.env, c.executionCtx, (db) =>
    turn({ env: c.env, db, vault }, id, { kind: 'eval' }, text),
  )
  return c.json(response)
})
app.post('/api/admin/intake', async (c) => {
  if (!c.env.ADMIN_KEY || !equals(c.req.header('Authorization') ?? '', 'Bearer ' + c.env.ADMIN_KEY))
    return c.notFound()
  const { page } = z
    .object({ page: z.number().int().min(1).max(10000).optional() })
    .parse(await c.req.json())
  return c.json(
    await withDb(c.env, c.executionCtx, async (db) => {
      const ctx = { db, env: c.env, vault: new Vault(c.env.ENCRYPTION_KEY) }
      const tenant = await registerDemo(ctx)
      return { inserted: await intake(ctx, tenant, page) }
    }),
  )
})
app.route('/api', deskApi)
app.notFound((c) => c.json({ error: 'not_found' }, 404))
export default {
  fetch: app.fetch,
  async scheduled(_event: unknown, env: Env, ctx: Context) {
    await withDb(env, ctx, (db) => tick({ env, db, vault: new Vault(env.ENCRYPTION_KEY) }))
  },
}
