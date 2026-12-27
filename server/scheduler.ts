import { sql } from './db/client'
import { registerDemo, ingest, scope, type Connection } from './db/intake'
import { runOperation } from './db/actions'
import { ownsTrial } from './db/case'
import { client } from './tms/limit'
import { origin } from './tms/client'
import { reminder } from './agent/copy'
import { defaultPolicy } from './agent/policy'
import { dueStep, nextDeadline } from './agent/silence'
import type { Lang } from '../shared/interpret'
import type { Policy } from '../shared/domain'

export async function intake(ctx: Connection, tenant: string, explicitPage?: number) {
  const cursor = await ctx.db.one<{ next_page: number; last_page: number | null }>(
    sql`select next_page,last_page from rescue.tenants where id=${tenant} and kind='demo' and tms_origin=${origin}`,
  )
  if (!cursor) return 0
  const page = explicitPage ?? cursor.next_page
  const batch = await client(ctx.db, tenant, ctx.env.DEMO_TMS_KEY, true).page(page)
  let inserted = 0
  if (batch.data.length) {
    const ids = batch.data.map((r) => r.ndr_id)
    const existing = await ctx.db.rows<{
      id: string
    }>(sql`select external_id as id from rescue.ndr_events
     where tenant=${tenant} and external_id in (${sql.join(
       ids.map((i) => sql`${i}`),
       sql`,`,
     )})`)
    const seen = new Set(existing.map((r) => r.id))
    const added = batch.data.filter((r) => !seen.has(r.ndr_id))
    if (added.length) {
      const config = await ctx.db.rows<{ brand: string; policy: Policy }>(
        sql`select brand,policy from rescue.brand_policies where tenant=${tenant}`,
      )
      const results = await ingest(
        ctx,
        tenant,
        added,
        new Map(config.map((p) => [p.brand, p.policy])),
      )
      inserted = results.length
    }
  }
  // The mock appends new events at the tail. Sweep the full list, checking the
  // newest page between scans to catch late reports and shifting page boundaries.
  const lastPage = Math.max(1, Math.ceil(batch.total / batch.per_page))
  const next = batch.next_page ?? 1
  const nextPage = page === cursor.next_page ? next : cursor.next_page
  await ctx.db.rows(
    sql`update rescue.tenants set next_page=${nextPage},last_page=${lastPage},last_sync=now() where id=${tenant}`,
  )
  return inserted
}

interface Due {
  tenant: string
  id: string
  lang: Lang
  opened_at: Date
  reminder_at: Date | null
  policy: Policy | null
}
type PreviewDeadline = { viewer: string; id: string; version: number }

export async function silence(ctx: Connection, limit = 60, preview?: PreviewDeadline) {
  // Only a private brand test can skip the wait. A stale button must never
  // advance the next deadline, or overtake a customer reply or STOP.
  const dueNow = preview
    ? sql`c.id=${preview.id} and c.version=${preview.version} and ${ownsTrial(preview.viewer)}`
    : sql`c.due_at<=now()`
  // No message, including a reminder, is sent outside this web chat.
  const due = await ctx.db
    .rows<Due>(sql`select c.tenant,c.id,c.lang,c.opened_at,c.reminder_at,p.policy
   from rescue.conversations c join rescue.shipments s using(tenant,awb)
   join rescue.tenants t on t.id=c.tenant
   left join rescue.brand_policies p on p.tenant=c.tenant and p.brand=s.brand
   where c.phase='waiting' and ${dueNow} and c.replied_at is null and c.owner is null
    and t.tms_origin=${origin} and (t.kind='demo' or t.expires_at>now())
   order by (t.kind='eval') desc,(t.kind='trial'),c.due_at limit ${limit}`)
  if (!due.length) return 0
  const values = await Promise.all(
    due.map(async (r) => {
      const policy = r.policy ?? defaultPolicy
      const opened = r.opened_at.getTime()
      const reminded = r.reminder_at?.getTime()
      const step = dueStep(
        {
          phase: 'waiting',
          owner: false,
          suppressed: false,
          replied: false,
          opened,
          reminded,
          policy,
        },
        preview ? nextDeadline(opened, reminded, policy) : Date.now(),
      )
      const handover = step === 'handover'
      const body =
        step === 'reminder'
          ? await ctx.vault.seal(scope(r.tenant, r.id, 'message'), reminder(r.lang))
          : null
      return { id: r.id, tenant: r.tenant, handover, body, delay: policy.escalateAfter, step }
    }),
  )
  const result = await ctx.db.rows(sql`
 with checks as (
   select * from jsonb_to_recordset(${JSON.stringify(values)}::jsonb)
    as x(id uuid,tenant text,handover boolean,body text,delay int,step text)
 ), changed as (
   update rescue.conversations c set
     phase=case when x.handover then 'human' else 'waiting' end,version=c.version+1,last_touch=now(),
     reminder_at=coalesce(c.reminder_at,now()),
     due_at=case when not x.handover then greatest(now()+interval '1 minute',c.opened_at+x.delay*interval '1 minute') end
   from checks x,rescue.shipments s,rescue.tenants t
   where x.tenant=c.tenant and x.id=c.id and x.step is not null and s.tenant=c.tenant and s.awb=c.awb
     and t.id=c.tenant and t.tms_origin=${origin} and (t.kind='demo' or t.expires_at>now()) and ${dueNow}
     and c.owner is null and c.replied_at is null and c.phase='waiting' and c.processing is null
     and ((c.reminder_at is null and not x.handover) or (c.reminder_at is not null and x.handover))
     and not exists(select from rescue.opt_outs where tenant=c.tenant and contact=s.contact)
   returning c.id,c.tenant,x.handover,x.body
 ), messages as (
   insert into rescue.messages(tenant,conversation,sender,body,source_id)
   select tenant,id,'agent',body,'reminder' from changed where not handover
   on conflict do nothing
 )
 insert into rescue.timeline_events(tenant,conversation,actor,label)
 select tenant,id,'RescueOS',case when handover then 'No reply · assigned to desk' else 'Reminder sent' end from changed
 returning id`)
  return result.length
}

async function repair(ctx: Connection) {
  const jobs = await ctx.db.rows<{
    tenant: string
    kind: 'demo' | 'eval' | 'trial'
    viewer: string
    conversation: string
    id: string
  }>(sql`
    select a.tenant,t.kind,a.conversation,a.id,c.private_to as viewer
    from rescue.actions a join rescue.tenants t on t.id=a.tenant
    join rescue.conversations c on c.id=a.conversation and c.tenant=a.tenant
    where t.tms_origin=${origin} and (t.kind='demo' or t.expires_at>now()) and (
      (status='pending' and next_try<=now() and (attempts>0 or a.created_at<now()-interval '15 seconds')) or (status='sending' and a.lease_until<=now()))
    order by (t.kind='trial'),(a.kind='opt-out') desc,next_try limit 2`)
  for (const job of jobs) {
    await runOperation(
      ctx,
      job.conversation,
      job.kind === 'eval'
        ? { kind: 'eval' }
        : job.kind === 'trial'
          ? { kind: 'trial', viewer: job.viewer }
          : { kind: 'demo', tenant: job.tenant, viewer: 'scheduler', admin: true },
      job.id,
      true,
    )
  }
  return jobs.length
}

async function housekeeping(ctx: Connection) {
  await ctx.db.rows(sql`with interrupted as (
   update rescue.conversations set processing=null,lease_until=null,phase='human',last_touch=now(),version=version+1
   where processing is not null and lease_until<now() and phase<>'opted_out'
    and not exists(select from rescue.tenants t where t.id=tenant and t.kind='trial' and t.expires_at<=now())
    returning tenant,id
 ), expire as (
   update rescue.tenants set credential=null where expires_at<now() and credential is not null and expires_at>=now()-interval '6 days'
 ), old as (delete from rescue.tenants where expires_at<now()-interval '6 days'
    or (kind='trial' and expires_at<=now())),
 tokens as (delete from rescue.chat_access_tokens where expires_at<now()),
 stale as (delete from rescue.request_windows where touched<now()-interval '1 day')
 insert into rescue.timeline_events(tenant,conversation,actor,label)
 select tenant,id,'RescueOS','Interrupted turn assigned to desk' from interrupted`)
}

export async function tick(ctx: Connection) {
  const lease = await ctx.db
    .one(sql`insert into rescue.scheduler(name,ticked_at,lease_until) values('main',now(),now()+interval '55 seconds')
  on conflict(name) do update set ticked_at=now(),lease_until=excluded.lease_until
  where rescue.scheduler.lease_until is null or rescue.scheduler.lease_until<now() returning name`)
  if (!lease) return { busy: true }
  let note = 'ok'
  const result: Record<string, number | string> = {}
  try {
    const tenant = await registerDemo(ctx)
    const minute = Math.floor(Date.now() / 60000)
    const tasks: [string, () => Promise<number | void>][] = [
      ['recovery', () => repair(ctx)],
      ['silence', () => silence(ctx)],
      ['cleanup', () => housekeeping(ctx)],
      [
        'intake',
        async () => {
          if (minute % 2) {
            const cursor = await ctx.db.one<{ last_page: number }>(
              sql`select last_page from rescue.tenants where id=${tenant}`,
            )
            return intake(ctx, tenant, cursor?.last_page ?? 1)
          }
          return intake(ctx, tenant)
        },
      ],
    ]
    for (const [label, perform] of tasks) {
      try {
        result[label] = (await perform()) ?? 0
      } catch {
        note = 'retry ' + label
        result[label] = 'retry'
      }
    }
    return result
  } finally {
    await ctx.db.rows(
      sql`update rescue.scheduler set lease_until=null,note=${note},succeeded_at=case when ${note}='ok' then now() else succeeded_at end where name='main'`,
    )
  }
}
