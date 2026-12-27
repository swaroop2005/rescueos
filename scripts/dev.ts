// Disposable local rehearsal. No provider credentials or external requests.
import { randomBytes, randomUUID } from 'node:crypto'
import { createServer } from 'vite'
import { getRequestListener } from '@hono/node-server'
import { Client } from 'pg'
import { Database } from '../server/db/client'
import { ingest, registerDemo } from '../server/db/intake'
import { Vault } from '../server/privacy'
import { app } from '../server/index'
import { tick } from '../server/scheduler'
import { brands } from '../server/agent/policy'
import { reasons, type Reason } from '../shared/domain'
import { langs } from '../shared/interpret'
import { failed, transport } from '../tests/fixtures'

if (
  process.env.RESCUE_LOCAL_DB !== '1' ||
  !process.env.PGHOST?.startsWith('/tmp/rescueos-pg.') ||
  process.env.PGUSER !== 'rescue_runtime'
)
  throw Error('Launch with npm run dev')
const env = {
  ENCRYPTION_KEY: randomBytes(32).toString('hex'),
  ADMIN_KEY: randomUUID(),
  DEMO_TMS_KEY: randomUUID(),
  TRIAL_TMS_KEY: randomUUID(),
  DB: { connectionString: '' },
  EVAL_ENABLED: 'true',
  MCP: { fetch: async () => new Response(null, { status: 503 }) },
}
const local = transport()
// The mock fails closed for any hostname other than the TMS.
globalThis.fetch = local.send
const db = new Client()
await db.connect()
const ctx = { env, db: new Database(db), vault: new Vault(env.ENCRYPTION_KEY) }
const tenant = await registerDemo(ctx)
const codes = Object.keys(reasons) as Reason[]
const cases = Array.from({ length: 100 }, (_, i) => {
  const row = failed('LOCAL' + String(i + 1).padStart(5, '0'))
  row.reason_code = codes[i % codes.length]!
  row.brand = brands[(i + Math.floor(i / 10)) % brands.length]!
  row.attempted_at = new Date(Date.now() - i * 2400000).toISOString()
  row.attempt_no = 1 + (i % 2)
  row.customer.preferred_language = langs[i % langs.length]!
  row.courier_remark = 'Test fixture'
  local.events.set(row.awb, row)
  return row
})
await ingest(ctx, tenant, cases, new Map())
await tick(ctx)
const timer = setInterval(() => {
  void tick(ctx).catch(() => console.warn('Local tick failed'))
}, 60000)
const api = getRequestListener((request) =>
  app.fetch(request, env, {
    waitUntil: (promise) => {
      void promise.catch(() => {})
    },
    passThroughOnException: () => {},
    props: {},
    exports: {},
  }),
)
process.env.VITE_SIMULATION = 'true'
const server = await createServer({
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  plugins: [
    {
      name: 'rescue-local-api',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.url?.startsWith('/api/')) return api(req, res)
          next()
        })
      },
    },
  ],
})
server.httpServer?.on('close', () => {
  clearInterval(timer)
  void db.end()
})
await server.listen()
console.log(
  'Rehearsal · 100 fictional shipments · local TMS · models offline · data expires on exit',
)
server.printUrls()
