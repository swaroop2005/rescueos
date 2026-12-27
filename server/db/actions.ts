import type { Action } from '../../shared/domain'
import { afterSuccess, type Decision } from '../agent/engine'
import { checking, transfer } from '../agent/copy'
import { permitted } from '../agent/policy'
import { allowedDate } from '../agent/time'
import { TmsError } from '../tms/client'
import type { Evidence } from '../tms/types'
import { load, manualOnly, transportFor, type Access, type Loaded } from './case'
import { scope, type Connection } from './intake'
import { sql } from './client'

type Job = { id: string; kind: Action['kind']; payload: string; lease_id: string; attempts: number }

async function guard(ctx: Connection, row: Loaded, job: Job, action: Action) {
  const current = await ctx.db.one<{ permitted: boolean }>(sql`
   select (a.kind='opt-out' or (c.phase='syncing' and c.owner is null and c.processing is null and not ${manualOnly} and
    not exists(select from rescue.opt_outs where tenant=c.tenant and contact=s.contact)
    and (p.policy is null or (p.policy->'allowed') ? a.kind))) as permitted
   from rescue.actions a join rescue.conversations c on c.id=a.conversation and c.tenant=a.tenant
   join rescue.shipments s on s.awb=c.awb and s.tenant=c.tenant
   left join rescue.brand_policies p on p.tenant=s.tenant and p.brand=s.brand
   where a.id=${job.id} and a.tenant=${row.tenant} and a.status='sending'
    and exists(select from rescue.tenants t where t.id=c.tenant and t.kind=${row.kind}
        and t.tms_origin=${row.tms_origin} and (t.kind='demo' or t.expires_at>now()))
    and a.lease_id=${job.lease_id} and a.lease_until>now()`)
  if (!current?.permitted || !permitted(row.info.policy, action.kind))
    throw new TmsError('WITHDRAWN', 409)
  if (action.kind === 'reattempt' && !allowedDate(action.payload.date, Date.now()))
    throw new TmsError('DATE_OUT_OF_RANGE', 422)
}

async function complete(
  ctx: Connection,
  row: Loaded,
  job: Job,
  decision: Decision,
  evidence: Evidence,
) {
  const { tenant, id } = row
  const stop = job.kind === 'opt-out'
  const [state, reply] = await Promise.all([
    ctx.vault.seal(scope(tenant, id, 'state'), decision.state),
    ctx.vault.seal(scope(tenant, id, 'message'), decision.text),
  ])
  // If an operator, STOP or another message intervened, keep the receipt but
  // don't overwrite the new owner's state or deliver an obsolete reply.
  const result = await ctx.db.one(sql`
 with verified as (
   update rescue.actions set status='verified',verified_at=now(),evidence=${JSON.stringify(evidence)}::jsonb,
    lease_until=null,lease_id=null,error_code=null
   where tenant=${tenant} and id=${job.id} and lease_id=${job.lease_id} and status='sending'
   returning tenant,conversation
 ), synced as (
   update rescue.shipments s set status=${evidence.status},payment_mode=${evidence.paymentMode},updated_at=now()
   from verified v where s.tenant=v.tenant and s.awb=${row.awb}
 ), opt as (
   update rescue.opt_outs o set synced_at=now() from verified v
   where ${stop} and o.tenant=v.tenant and o.conversation=v.conversation
 ), updated as (
   update rescue.conversations c set state=${state},phase=${decision.phase},version=version+1,last_touch=now(),
    outcome=${decision.outcome ?? null},resolved_at=case when ${decision.phase === 'resolved'} then now() else null end
   from verified v where c.id=v.conversation and c.tenant=v.tenant and c.phase='syncing'
    and c.owner is null and c.processing is null and not ${stop}
   returning c.tenant,c.id
 ), history as (
   insert into rescue.timeline_events(tenant,conversation,actor,label,detail)
   select tenant,conversation,'TMS','Write verified',${evidence.event} from verified
   union all select tenant,id,'Agent',${decision.event},'' from updated
 )
 insert into rescue.messages(tenant,conversation,sender,body,source_id)
 select tenant,id,'agent',${reply},${'verified:' + job.id} from updated returning id`)
  return result ? decision.text : ''
}

async function recover(ctx: Connection, row: Loaded, job: Job, err: unknown) {
  const { tenant, id } = row
  const failure = err instanceof TmsError ? err : new TmsError('CONNECTION_LOST', 503)
  const again = failure.transient && job.attempts < (job.kind === 'opt-out' ? 12 : 5)
  const delay = Math.max(Math.ceil(failure.retryMs / 1000), Math.min(900, 15 * 2 ** job.attempts))
  const status = again ? 'pending' : failure.code === 'WITHDRAWN' ? 'cancelled' : 'blocked'
  const text = again ? checking(row.lang) : transfer(row.lang)
  const body = await ctx.vault.seal(scope(tenant, id, 'message'), text)
  const result = await ctx.db.one(sql`
 with failed as (
   update rescue.actions set status=${status},error_code=${failure.code},lease_until=null,lease_id=null,
    next_try=now()+${delay}*interval '1 second'
   where tenant=${tenant} and id=${job.id} and lease_id=${job.lease_id} and status='sending'
   returning tenant,conversation
 ), history as (
   insert into rescue.timeline_events(tenant,conversation,actor,label,detail)
   select tenant,conversation,'TMS',${again ? 'Verification pending' : 'Needs operator review'},${failure.code} from failed
 ), updated as (
   update rescue.conversations c set phase=${again ? 'syncing' : 'human'},last_touch=now(),version=version+1
   from failed f where c.tenant=f.tenant and c.id=f.conversation and c.phase='syncing' and c.owner is null
    and c.processing is null and ${job.kind !== 'opt-out'}
   returning c.tenant,c.id
 )
 insert into rescue.messages(tenant,conversation,sender,body,source_id)
 select tenant,id,'agent',${body},${status + ':' + job.id} from updated
 on conflict do nothing returning id`)
  return result ? text : ''
}

export async function runOperation(
  ctx: Connection,
  id: string,
  access: Access,
  op: string,
  background = false,
) {
  const row = await load(ctx, id, access)
  const job = await ctx.db.one<Job>(sql`
 with leased as (
   update rescue.actions set status='sending',lease_until=now()+interval '140 seconds',lease_id=gen_random_uuid(),attempts=attempts+1
   where tenant=${row.tenant} and conversation=${id} and id=${op}
    and ((status='pending' and next_try<=now()) or (status='sending' and lease_until<now()))
   returning *
 ), history as (
   insert into rescue.timeline_events(tenant,conversation,actor,label,detail)
   select tenant,conversation,'RescueOS',case when attempts=1 then 'Write requested' else 'Reconciling write' end,kind from leased
 )
 select id,payload,kind,lease_id,attempts from leased`)
  if (!job) return ''
  try {
    const action = await ctx.vault.open<Action>(scope(row.tenant, id, op), job.payload)
    const tms = await transportFor(ctx, row, background)
    const evidence = await tms.apply(row.awb, action, op, {
      recovering: job.attempts > 1,
      beforeSend: () => guard(ctx, row, job, action),
    })
    return await complete(
      ctx,
      row,
      job,
      afterSuccess(row.snapshot, action, Date.now(), row.info.policy),
      evidence,
    )
  } catch (err) {
    return recover(ctx, row, job, err)
  }
}
