import type { Vault } from '../privacy'
import { TmsError, origin, portalOrigin, type TmsOrigin } from '../tms/client'
import { client } from '../tms/limit'
import { sql } from './client'
import type { Connection } from './intake'

export type SandboxName = 'replacement' | 'portal'

// Only evaluator tenants can be active on the portal. Null origins belong
// to archived data and must never restart a reminder or pending operation.
export const activeTransport = sql`(
  (t.tms_origin=${origin} or (t.kind='eval' and t.tms_origin=${portalOrigin}))
  and (t.kind='demo' or t.expires_at>now())
)`

export const tenantId = (vault: Vault, key: string, host: TmsOrigin = origin) =>
  vault.digest('tms:' + host, key)

type Binding = { id: string; kind: string; tms_origin: string | null }

export async function evaluationTransport(ctx: Connection, key: string, choice?: SandboxName) {
  const { env, db, vault } = ctx
  if (
    [env.DEMO_TMS_KEY, env.TRIAL_TMS_KEY, env.ADMIN_KEY, env.ENCRYPTION_KEY].some(
      (secret) => secret && secret.trim() === key.trim(),
    )
  )
    throw new TmsError('NOT_EVALUATION', 403)

  const [primary, portal] = await Promise.all([
    tenantId(vault, key),
    tenantId(vault, key, portalOrigin),
  ])
  const forHost = (host: TmsOrigin) => {
    const tenant = host === origin ? primary : portal
    return { tenant, host, tms: client(db, tenant, key, false, host) }
  }

  // A known key is pinned even if its 24-hour credential has expired.
  // A new start still needs to read the shipment with the submitted key.
  const saved = await db.rows<Binding>(sql`select id,kind,tms_origin from rescue.tenants
    where id in (${primary},${portal})`)
  const preferred =
    choice === 'portal' ? portalOrigin : choice === 'replacement' ? origin : undefined
  const existing = saved[0]
  if (existing) {
    const host = existing.id === primary ? origin : portalOrigin
    if (
      saved.length !== 1 ||
      existing.kind !== 'eval' ||
      existing.tms_origin !== host ||
      (preferred && preferred !== host)
    )
      throw new TmsError('SANDBOX_MISMATCH', 409)
    return forHost(host)
  }
  if (preferred) return forHost(preferred)

  // The two contest services issue indistinguishable tms_ keys. Check a
  // constant PIN without sending the AWB. Never try the second host on
  // missing shipments, redirects, timeouts, throttling or server errors.
  const first = forHost(origin)
  if (!/^tms_[A-Za-z0-9_-]+$/.test(key)) return first
  try {
    await first.tms.serviceable('110001')
    return first
  } catch (e) {
    if (!(e instanceof TmsError && e.status === 401 && e.code === 'TMS_UNAUTHORIZED')) throw e
  }
  const second = forHost(portalOrigin)
  await second.tms.serviceable('110001')
  return second
}
