import { disputedLabel, disputesReport } from '../agent/report'
import type { Decision, State } from '../agent/engine'
import type { Analysis } from '../../shared/interpret'
import type { Loaded } from './case'
import { scope, type Connection } from './intake'
import { sql } from './client'

// Record input and claim the right to answer in a single statement. A takeover
// or STOP changes the version and invalidates a model call already in progress.
export async function claim(
  ctx: Connection,
  row: Loaded,
  text: string,
  urgent: boolean,
  source?: string,
) {
  const { tenant, id } = row
  const lease = crypto.randomUUID()
  const body = await ctx.vault.seal(scope(tenant, id, 'message'), text)
  const token = source ? 'in:' + source : null
  const received = await ctx.db.one<{ message: string }>(sql`
 with changed as (
   update rescue.conversations set processing=${lease},lease_until=now()+interval '100 seconds',
     last_touch=now(),replied_at=coalesce(replied_at,now()),due_at=null,version=version+1
   where tenant=${tenant} and id=${id} and version=${row.version}
     and (${urgent} or processing is null or lease_until<=now())
     and not exists (select from rescue.messages where tenant=${tenant} and conversation=${id} and source_id=${token})
   returning tenant,id
 ), history as (
   insert into rescue.timeline_events(tenant,conversation,actor,label)
   select tenant,id,'Customer','Message received' from changed
   union all select tenant,id,'Customer',${disputedLabel} from changed where ${!urgent && disputesReport(text)}
 )
 insert into rescue.messages(tenant,conversation,sender,body,source_id)
 select tenant,id,'customer',${body},${token} from changed returning id as message`)
  if (!received) return null
  return { message: received.message, lease }
}
export type Claim = NonNullable<Awaited<ReturnType<typeof claim>>>

// List-price estimate in INR, not a bill. Token rates and FX assumption are
// documented in the evaluation report. Both inference accounts are on free plans.
export function cost(a: Pick<Analysis, 'provider' | 'input' | 'output'>) {
  const [input, output] = a.provider === 'gemma' ? [0.1, 0.3] : [0.8, 4]
  return ((a.input * input! + a.output * output!) * 85) / 1_000_000
}
export async function finish(ctx: Connection, row: Loaded, lock: Claim, d: Decision) {
  const { tenant, id } = row
  const op = d.execute ? crypto.randomUUID() : null
  const [state, reply, payload] = await Promise.all([
    ctx.vault.seal(scope(tenant, id, 'state'), d.state),
    d.text ? ctx.vault.seal(scope(tenant, id, 'message'), d.text) : null,
    op ? ctx.vault.seal(scope(tenant, id, op), d.execute) : null,
  ])
  const stop = d.execute?.kind === 'opt-out'
  const terminal = ['resolved', 'closed', 'opted_out'].includes(d.phase)
  const usage = d.ai
  const writing = d.writing
  const written = writing?.usage
  const writingEvent = writing
    ? {
        generated: 'AI wrote reply',
        reused: 'AI wording reused',
        rejected: 'Reply safety fallback',
        unavailable: 'Reply fallback',
      }[writing.result]
    : ''
  const writingDetail = writing
    ? [
        writing.provider === 'gemma'
          ? 'Gemma'
          : writing.provider === 'qwen'
            ? 'Qwen'
            : 'Writer unavailable',
        writing.task.replaceAll('_', ' '),
      ].join(' · ')
    : ''
  const assessed = usage
    ? (usage.provider === 'gemma' ? 'Gemma' : 'Qwen') +
      ' · ' +
      (usage.observation.move && usage.observation.move !== 'request'
        ? usage.observation.move.replaceAll('_', ' ')
        : usage.observation.goal)
    : 'Model unavailable'
  const before = row.snapshot.proposal,
    after = d.state.proposal
  const correction =
    before?.kind === 'reattempt' &&
    after?.kind === 'reattempt' &&
    (before.payload.slot !== after.payload.slot || before.payload.date !== after.payload.date)
      ? before.payload.date +
        ' ' +
        before.payload.slot +
        ' → ' +
        after.payload.date +
        ' ' +
        after.payload.slot
      : ''
  const result = await ctx.db.one(sql`
 with target as (
   update rescue.conversations set state=${state},lang=${d.state.lang},phase=${d.phase},
   outcome=${terminal ? (d.outcome ?? null) : null},resolved_at=case when ${terminal} then now() else null end,
   last_touch=now(),owner=case when ${stop} then null else owner end,
   processing=null,lease_until=null,version=version+1
   where tenant=${tenant} and id=${id} and processing=${lock.lease} and version=${row.version + 1}
    and (${stop} or not exists(select from rescue.opt_outs where tenant=${tenant} and contact=${row.contact}))
   returning tenant,id
 ), suppressed as (
   insert into rescue.opt_outs(tenant,contact,conversation)
   select tenant,${row.contact},id from target where ${stop}
   on conflict do nothing
 ), cancel_others as (
   update rescue.conversations c set phase='opted_out',outcome='suppressed',resolved_at=now(),
    owner=null,processing=null,lease_until=null,due_at=null,version=version+1,last_touch=now()
   from target t,rescue.shipments s
   where ${stop} and c.tenant=t.tenant and c.id<>t.id and s.tenant=c.tenant and s.awb=c.awb and s.contact=${row.contact}
    and c.phase not in ('resolved','closed','opted_out')
   returning c.tenant,c.id
 ), cancelled as (
   update rescue.actions a set status='cancelled',error_code='OPT_OUT'
   where ${stop} and a.tenant=${tenant} and a.status='pending' and a.kind<>'opt-out'
   and (a.conversation in (select id from target) or a.conversation in (select id from cancel_others))
 ), outgoing as (
   insert into rescue.messages(tenant,conversation,sender,body)
   select tenant,id,'agent',${reply} from target where ${Boolean(reply)}
 ), operation as (
   insert into rescue.actions(tenant,conversation,id,kind,proposal_version,approved_message,payload)
   select tenant,id,${op}::uuid,${d.execute?.kind ?? null},${row.version}::int,${lock.message}::bigint,${payload}
   from target where ${Boolean(op)}
 ), history as (
   insert into rescue.timeline_events(tenant,conversation,actor,label,detail)
   select tenant,id,'RescueOS',${d.interpretation ?? ''},${assessed} from target where ${Boolean(d.interpretation)}
   union all select tenant,id,'RescueOS',${writingEvent},${writingDetail} from target where ${Boolean(writing)}
   union all select tenant,id,'Customer','Delivery window corrected',${correction} from target where ${Boolean(correction)}
   union all select tenant,id,${d.execute ? 'Customer' : 'Agent'},${d.event},${d.execute?.kind ?? d.state.proposal?.kind ?? ''} from target
   union all select tenant,id,'RescueOS','Contact suppressed','' from cancel_others
   union all select tenant,id,'TMS','PIN serviceability verified','' from target where ${Boolean(d.state.verifiedPin && row.snapshot.verifiedPin !== d.state.verifiedPin)}
 ), usage as (
   insert into rescue.ai_usage(tenant,conversation,model,input_tokens,output_tokens,latency_ms,estimated_inr)
   select tenant,id,${usage?.model ?? ''},${usage?.input ?? 0}::int,${usage?.output ?? 0}::int,${usage?.ms ?? 0}::int,${usage ? cost(usage) : 0}::numeric from target where ${Boolean(usage)}
   union all select tenant,id,${written?.model ?? ''},${written?.input ?? 0}::int,${written?.output ?? 0}::int,${written?.ms ?? 0}::int,${written ? cost(written) : 0}::numeric from target where ${Boolean(written)}
 )
 select id from target`)
  return result ? { op } : null
}

export function recordOnly(snapshot: State, phase: Decision['phase'], event: string): Decision {
  return { state: snapshot, phase, event, text: '' }
}
