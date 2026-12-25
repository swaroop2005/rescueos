import { sql, type Database } from './client'
import type { Env } from '../env'
import { Vault } from '../privacy'
import { client } from '../tms/limit'
import { TmsError } from '../tms/client'
import type { Ndr } from '../tms/types'
import { initial } from '../agent/engine'
import { opening } from '../agent/copy'
import { policyFor } from '../agent/policy'
import type { Policy } from '../../shared/domain'

export type Connection = { db: Database; vault: Vault; env: Env }
export const scope = (tenant: string, id: string, field: string) => tenant + ':' + id + ':' + field
export const tenantId = (v: Vault, key: string) => v.digest('tms', key)

const safeRemarks = new Set([
  'Phone switched off, no answer at door',
  'Customer asked to come later',
  'Customer did not have cash',
  'Pincode mismatch',
  'Address incomplete, house number missing',
  'Refused at door',
  'Could not locate, landmark needed',
  'Customer says not ordered',
])
const makeRow = async (v: Vault, tenant: string, r: Ndr, policy: Policy) => {
  const id = crypto.randomUUID()
  const profile = {
    reason: r.reason_code,
    brand: r.brand,
    remark: r.courier_remark,
    awb: r.awb,
    city: r.address.city,
    policy,
  }
  const state = initial(profile, r.customer.preferred_language)
  const text = opening(profile, state.lang, !r.customer.preferred_language)
  const phone = String(r.customer.phone ?? '').replace(/\D/g, '')
  const [contact, sealed, body] = await Promise.all([
    v.digest('contact:' + tenant, phone.length >= 10 ? phone.slice(-10) : r.awb),
    v.seal(scope(tenant, id, 'state'), state),
    v.seal(scope(tenant, id, 'message'), text),
  ])
  return {
    id,
    contact,
    body,
    sealed,
    lang: state.lang,
    ref: r.ndr_id,
    awb: r.awb,
    reason: r.reason_code,
    brand: r.brand,
    remark: safeRemarks.has(r.courier_remark) ? r.courier_remark : 'Courier report received',
    attempt: r.attempt_no,
    failed: r.attempted_at,
    city: r.address.city,
    mode: r.payment_mode,
    amount: Math.round(Number(r.cod_amount) * 100),
    due: policy.remindAfter,
  }
}

// Insert the whole page atomically. Messages and timeline entries are tied to
// RETURNING rows only, so duplicate polling cannot create a second opening.
export async function ingest(
  ctx: Connection,
  tenant: string,
  events: Ndr[],
  policies: Map<string, Policy>,
) {
  if (!events.length) return []
  const batch = await Promise.all(
    events.map((r) => makeRow(ctx.vault, tenant, r, policyFor(r.brand, policies.get(r.brand)))),
  )
  return ctx.db.rows<{ id: string; awb: string }>(sql`
 with incoming as (
   select * from jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) as r(
    id uuid,contact text,body text,sealed text,lang text,ref text,awb text,reason text,brand text,remark text,
    attempt int,failed timestamptz,city text,mode text,amount bigint,due int)
 ), shipments as (
   insert into rescue.shipments(tenant,awb,brand,contact,city,payment_mode,amount_paise)
   select ${tenant},awb,brand,contact,city,mode,amount from incoming
   on conflict do nothing
 ), events as (
   insert into rescue.ndr_events(tenant,external_id,awb,reason,remark,attempt,failed_at)
   select ${tenant},ref,awb,reason,remark,attempt,failed from incoming
   on conflict do nothing
 ), invited as (
   select i.*,o.contact is not null as blocked from incoming i left join rescue.opt_outs o
   on o.tenant=${tenant} and o.contact=i.contact
 ), cases as (
   insert into rescue.conversations(tenant,id,ndr,awb,lang,phase,state,due_at,outcome,resolved_at)
   select ${tenant},id,ref,awb,lang,case when blocked then 'opted_out' else 'waiting' end,sealed,
      case when not blocked then now()+due*interval '1 minute' end,
      case when blocked then 'suppressed' end,case when blocked then now() end from invited
   on conflict do nothing returning tenant,id,awb,phase
 ), messages as (
   insert into rescue.messages(tenant,conversation,sender,body,source_id)
   select c.tenant,c.id,'agent',i.body,'opening' from cases c join invited i on c.id=i.id where not i.blocked
 ), history as (
   insert into rescue.timeline_events(tenant,conversation,actor,label,detail,at)
   select c.tenant,c.id,'TMS','Delivery failed',i.remark,i.failed from cases c join invited i on c.id=i.id
   union all select tenant,id,'RescueOS','Report received','',now() from cases
   union all select tenant,id,'Agent',case when phase='opted_out' then 'Contact suppressed' else 'Chat opened' end,'',clock_timestamp() from cases
 )
 select id,awb from cases`)
}

export async function registerDemo(ctx: Connection) {
  const id = await tenantId(ctx.vault, ctx.env.DEMO_TMS_KEY)
  await ctx.db.rows(
    sql`insert into rescue.tenants(id,kind) values(${id},'demo') on conflict(id) do nothing`,
  )
  return id
}
export async function startEvaluation(ctx: Connection, key: string, awb: string) {
  const tenant = await tenantId(ctx.vault, key)
  if (tenant === (await tenantId(ctx.vault, ctx.env.DEMO_TMS_KEY)))
    throw new TmsError('NOT_EVALUATION', 403)
  const event = await client(ctx.db, tenant, key).find(awb)
  if (event.status !== 'closed') {
    const credential = await ctx.vault.seal(tenant, key)
    await ctx.db.rows(sql`insert into rescue.tenants(id,kind,credential,expires_at)
    values(${tenant},'eval',${credential},now()+interval '24 hours')
    on conflict(id) do update set credential=excluded.credential,expires_at=excluded.expires_at where rescue.tenants.kind='eval'`)
    await ingest(ctx, tenant, [event], new Map())
  }
  const entry = await ctx.db.one<{ id: string; phase: string; body: string | null }>(sql`
   select c.id,c.phase,m.body from rescue.conversations c
   left join rescue.messages m on m.tenant=c.tenant and m.conversation=c.id and m.source_id='opening'
   where c.tenant=${tenant} and c.ndr=${event.ndr_id} and c.awb=${awb}`)
  if (!entry) throw new TmsError('NDR_CLOSED', 409)
  const messages =
    entry.body && entry.phase !== 'opted_out'
      ? [{ text: await ctx.vault.open<string>(scope(tenant, entry.id, 'message'), entry.body) }]
      : []
  return { conversation_id: entry.id, messages }
}
