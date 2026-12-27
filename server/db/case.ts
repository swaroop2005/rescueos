import type { Phase, Policy, Reason } from '../../shared/domain'
import { policyFor } from '../agent/policy'
import type { CaseInfo } from '../agent/copy'
import type { State } from '../agent/engine'
import { sql } from './client'
import type { TmsOrigin } from '../tms/client'
import { activeTransport, tenantId } from './sandbox'
import { client } from '../tms/limit'
import { trialKey, trialShipment } from '../tms/trial'
import { scope, type Connection } from './intake'

export type TrialAccess = { kind: 'trial'; viewer: string }

// All trial queries use aliases t for the tenant and c for the conversation.
// An owner session is subject to exactly the same viewer check as a guest.
export const ownsTrial = (viewer: string) =>
  sql`t.kind='trial' and t.expires_at>now() and c.private_to=${viewer}`

export type Access =
  | TrialAccess
  | { kind: 'eval' }
  | { kind: 'demo'; tenant: string; viewer: string; admin: boolean }
  | { kind: 'chat'; tenant: string }
export class KnownError extends Error {
  constructor(
    public code: string,
    public status: 400 | 403 | 404 | 409 | 410 | 429 | 503,
    public retryMs = 0,
  ) {
    super(code)
  }
}
export type CaseRow = {
  tenant: string
  id: string
  awb: string
  reason: Reason
  remark: string
  brand: string
  city: string
  kind: 'eval' | 'demo' | 'trial'
  tms_origin: TmsOrigin
  trial_shipment: string | null
  credential: string | null
  lang: State['lang']
  state: string
  phase: Phase
  policy?: Policy
  version: number
  contact: string
  owner: string | null
  private_to: string | null
  processing: string | null
  leased: boolean
  suppressed: boolean
  superseded: boolean
  manualOnly: boolean
  outcome: string | null
}
export type Loaded = CaseRow & { snapshot: State; info: CaseInfo }
// Verified final instructions and conflicting courier scans both require a
// person. An operator must not hand the same case back to book it again.
export const manualOnly = sql`(
  exists(select from rescue.related_reports x where x.tenant=c.tenant and x.conversation=c.id and x.requires_review)
  or exists(select from rescue.actions x where x.tenant=c.tenant and x.conversation=c.id
    and (x.status='blocked' or (x.status='verified' and x.kind in ('reattempt','rto'))))
)`
export async function load(ctx: Connection, id: string, access: Access): Promise<Loaded> {
  const criteria =
    access.kind === 'eval'
      ? sql`t.kind='eval'`
      : access.kind === 'trial'
        ? ownsTrial(access.viewer)
        : sql`t.kind='demo' and t.id=${access.tenant}`
  const row = await ctx.db
    .one<CaseRow>(sql`select c.tenant,c.id,c.awb,c.lang,c.state,c.phase,c.version,c.outcome,
  c.owner,c.private_to,c.processing,c.lease_until>now() as leased, e.reason,e.remark,s.brand,s.city,
  s.contact,t.kind,t.tms_origin,t.credential,t.trial_shipment,b.policy,o.contact is not null as suppressed,
  ${manualOnly} as "manualOnly",
  exists(select from rescue.conversations n where n.tenant=c.tenant and n.awb=c.awb and n.opened_at>c.opened_at) as superseded
  from rescue.conversations c join rescue.tenants t on t.id=c.tenant
  join rescue.shipments s using(tenant,awb)
  join rescue.ndr_events e on e.tenant=c.tenant and e.external_id=c.ndr
  left join rescue.brand_policies b on b.tenant=c.tenant and b.brand=s.brand
  left join rescue.opt_outs o on o.tenant=c.tenant and o.contact=s.contact
  where c.id=${id} and ${activeTransport} and ${criteria}`)
  if (
    !row ||
    (access.kind === 'demo' && !access.admin && row.private_to && row.private_to !== access.viewer)
  )
    throw new KnownError('NOT_FOUND', 404)
  const info = {
    reason: row.reason,
    remark: row.remark,
    brand: row.brand,
    city: row.city,
    awb: row.awb,
    policy: policyFor(row.brand, row.policy),
  }
  const snapshot = await ctx.vault.open<State>(scope(row.tenant, id, 'state'), row.state)
  return { ...row, snapshot, info }
}
export async function transportFor(ctx: Connection, session: Loaded, background = false) {
  if (session.kind === 'trial') {
    if (session.trial_shipment !== (await trialShipment(ctx, session.awb)))
      throw new KnownError('TRIAL_UNAVAILABLE', 503)
    return client(ctx.db, 'trial', trialKey(ctx), background)
  }
  if (session.kind === 'demo')
    return client(ctx.db, session.tenant, ctx.env.DEMO_TMS_KEY, background)
  if (!session.credential) throw new KnownError('EXPIRED', 410)
  const key = await ctx.vault.open<string>(session.tenant, session.credential)
  // A changed origin cannot redirect a stored key or replay an approval.
  if ((await tenantId(ctx.vault, key, session.tms_origin)) !== session.tenant)
    throw new KnownError('SANDBOX_MISMATCH', 409)
  return client(ctx.db, session.tenant, key, background, session.tms_origin)
}
