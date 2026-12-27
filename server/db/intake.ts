import { sql, type Database } from './client'
import type { Env } from '../env'
import { Vault } from '../privacy'
import { evaluationTransport, tenantId, type SandboxName } from './sandbox'
import { origin, TmsError } from '../tms/client'
import type { Ndr } from '../tms/types'
import { initial } from '../agent/engine'
import { opening } from '../agent/copy'
import { policyFor } from '../agent/policy'
import type { Policy } from '../../shared/domain'

export type Connection = { db: Database; vault: Vault; env: Env }
export const scope = (tenant: string, id: string, field: string) => tenant + ':' + id + ':' + field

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

// Serialize pages that share an AWB. A second poll can now distinguish a
// duplicate of an existing report from a different failure on the same parcel.
// Never hold these locks while fetching data or running a model.
export async function ingest(
  ctx: Connection,
  tenant: string,
  events: Ndr[],
  policies: Map<string, Policy>,
  privateTo?: string,
) {
  if (!events.length) return []
  const batch = await Promise.all(
    events.map((r) => makeRow(ctx.vault, tenant, r, policyFor(r.brand, policies.get(r.brand)))),
  )
  const incoming = sql`jsonb_to_recordset(${JSON.stringify(batch)}::jsonb) as r(
    id uuid,contact text,body text,sealed text,lang text,ref text,awb text,reason text,brand text,remark text,
    attempt int,failed timestamptz,city text,mode text,amount bigint,due int)`
  return ctx.db.tx(async (db) => {
    // Upsert in sorted order, taking a row lock even if the page was delivered
    // twice. Subsequent statements see concurrent committed cases on the AWB.
    await db.rows(sql`insert into rescue.shipments(tenant,awb,brand,contact,city,payment_mode,amount_paise)
      select distinct on (awb) ${tenant},awb,brand,contact,city,mode,amount from ${incoming}
      order by awb,failed desc,attempt desc,ref
      on conflict(tenant,awb) do update set updated_at=now()`)
    // Work only on reports actually inserted. The most recent fresh report can
    // open a conversation. An older arrival can add context, never a new chat.
    return db.rows<{ id: string; awb: string }>(sql`
 with incoming as (
   select distinct on (ref) * from ${incoming} order by ref,failed desc,attempt desc
 ), fresh as (
   insert into rescue.ndr_events(tenant,external_id,awb,reason,remark,attempt,failed_at)
   select ${tenant},ref,awb,reason,remark,attempt,failed from incoming
   on conflict do nothing returning external_id
 ), ranked as (
   select i.*,row_number() over(partition by awb order by failed desc,attempt desc,ref) as position
   from incoming i join fresh f on f.external_id=i.ref
 ), chosen as (
   select i.*,prior.id as prior_id,prior.phase as prior_phase,
     coalesce((i.failed,i.attempt)>(prior.failed_at,prior.attempt),true) as newer,
     o.contact is not null as blocked
   from ranked i left join lateral (
     select c.id,c.phase,e.failed_at,e.attempt from rescue.conversations c
     join rescue.ndr_events e on e.tenant=c.tenant and e.external_id=c.ndr
     where c.tenant=${tenant} and c.awb=i.awb order by c.opened_at desc limit 1 for update of c
   ) prior on true
   left join rescue.opt_outs o on o.tenant=${tenant} and o.contact=i.contact
   where i.position=1
 ), cases as (
   insert into rescue.conversations(tenant,id,ndr,awb,lang,phase,state,due_at,outcome,resolved_at,private_to)
   select ${tenant},id,ref,awb,lang,case when blocked then 'opted_out' else 'waiting' end,sealed,
      case when not blocked then now()+due*interval '1 minute' end,
      case when blocked then 'suppressed' end,case when blocked then now() end,${privateTo ?? null} from chosen
   where prior_id is null or (newer and prior_phase in ('resolved','closed','opted_out'))
   returning tenant,id,awb,phase
 ), refreshed as (
   update rescue.shipments s set status='NDR',city=i.city,brand=i.brand,contact=i.contact,
      payment_mode=i.mode,amount_paise=i.amount,updated_at=now()
   from cases c join chosen i on c.id=i.id
   where s.tenant=c.tenant and s.awb=c.awb and i.prior_id is not null
 ), messages as (
   insert into rescue.messages(tenant,conversation,sender,body,source_id)
   select c.tenant,c.id,'agent',i.body,'opening' from cases c join chosen i on c.id=i.id where not i.blocked
 ), linked as (
   insert into rescue.related_reports(tenant,external_id,awb,conversation,requires_review)
   select ${tenant},r.ref,r.awb,coalesce(c.id,i.prior_id),c.id is null and i.newer and r.position=1
   from ranked r join chosen i using(awb) left join cases c using(awb)
   where r.id is distinct from c.id returning *
 ), paused as (
   update rescue.conversations c set phase='human',due_at=null,processing=null,lease_until=null,
     last_touch=now(),version=version+1
   from linked l where c.tenant=l.tenant and c.id=l.conversation and l.requires_review
   returning c.tenant,c.id
 ), history as (
   insert into rescue.timeline_events(tenant,conversation,actor,label,detail,at)
   select c.tenant,c.id,'TMS','Delivery failed',i.remark,i.failed from cases c join chosen i on c.id=i.id
   union all select tenant,id,'RescueOS','Report received','',now() from cases
   union all select tenant,id,'Agent',case when phase='opted_out' then 'Contact suppressed' else 'Chat opened' end,'',clock_timestamp() from cases
   union all select l.tenant,l.conversation,'TMS','Additional delivery report',
     concat('Attempt ',i.attempt,' · ',i.remark),i.failed from linked l join ranked i on l.external_id=i.ref
   union all select tenant,id,'RescueOS','Newer report · automation paused','Check the latest attempt before responding',clock_timestamp() from paused
 )
 select id,awb from cases`)
  })
}

export async function registerDemo(ctx: Connection) {
  const id = await tenantId(ctx.vault, ctx.env.DEMO_TMS_KEY)
  await ctx.db.rows(
    sql`insert into rescue.tenants(id,kind,tms_origin) values(${id},'demo',${origin}) on conflict(id) do nothing`,
  )
  return id
}
export async function startEvaluation(
  ctx: Connection,
  key: string,
  awb: string,
  choice?: SandboxName,
) {
  const { tenant, host, tms } = await evaluationTransport(ctx, key, choice)
  const event = await tms.find(awb)
  if (event.status !== 'closed') {
    const credential = await ctx.vault.seal(tenant, key)
    const bound = await ctx.db
      .one(sql`insert into rescue.tenants(id,kind,credential,expires_at,tms_origin)
    values(${tenant},'eval',${credential},now()+interval '24 hours',${host})
    on conflict(id) do update set credential=excluded.credential,expires_at=excluded.expires_at
      where rescue.tenants.kind='eval' and rescue.tenants.tms_origin=excluded.tms_origin returning id`)
    if (!bound) throw new TmsError('SANDBOX_MISMATCH', 409)
    await ingest(ctx, tenant, [event], new Map())
  }
  const entry = await ctx.db.one<{ id: string; phase: string; body: string | null }>(sql`
   select c.id,c.phase,m.body from rescue.conversations c
   join rescue.tenants t on t.id=c.tenant and t.kind='eval' and t.tms_origin=${host} and t.expires_at>now()
   left join rescue.messages m on m.tenant=c.tenant and m.conversation=c.id and m.source_id='opening'
   left join rescue.related_reports r on r.tenant=c.tenant and r.conversation=c.id and r.external_id=${event.ndr_id}
   where c.tenant=${tenant} and c.awb=${awb} and (c.ndr=${event.ndr_id} or r.external_id is not null)`)
  if (!entry) throw new TmsError('NDR_CLOSED', 409)
  const messages =
    entry.body && entry.phase !== 'opted_out'
      ? [{ text: await ctx.vault.open<string>(scope(tenant, entry.id, 'message'), entry.body) }]
      : []
  return { conversation_id: entry.id, messages }
}
