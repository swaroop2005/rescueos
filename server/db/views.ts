import { sql } from './client'
import { origin } from '../tms/client'
import { type Connection, scope } from './intake'
import { KnownError, manualOnly, ownsTrial, type Access, type TrialAccess } from './case'
import type {
  CaseListItem,
  ChatState,
  Conversation,
  Journal,
  ListResponse,
  Message,
  Receipt,
  Snapshot,
} from '../../shared/console'
import type { Action, Policy } from '../../shared/domain'
import { disputedLabel } from '../agent/report'
import { availableDates } from '../agent/time'
import { brands, policyFor } from '../agent/policy'
import { z } from 'zod'
import type { State } from '../agent/engine'

export type Desk = Extract<Access, { kind: 'demo' }>
const visible = (a: Desk) =>
  a.admin ? sql`true` : sql`(c.private_to is null or c.private_to=${a.viewer})`
const shipmentHistory = (a: Desk) => sql`rescue.conversations h join rescue.timeline_events j
  on j.tenant=h.tenant and j.conversation=h.id
  where h.tenant=c.tenant and h.awb=c.awb and ${a.admin ? sql`true` : sql`(h.private_to is null or h.private_to=${a.viewer})`}`
// Use aliases independent of the TMS customer's identity, including in the shared demo.
const names =
  'Aarav Aisha Akash Aditi Kabir Kavya Vikram Meera Tara Anika Isha Dev Vihaan Priya Sai Zoya Rahul Shreya Nikhil Neha Aman Pooja Arjun Ravi Anjali Aditya Riya Lakshmi Karthik Nisha Rohan Ishan Sanjay Ritu Sonia Nidhi Pranav Sanya Naina Raghav Divya Varun'.split(
    ' ',
  )
export function alias(id: string) {
  const i = parseInt(id.slice(0, 7), 16)
  return (
    names[i % names.length] +
    ' ' +
    String.fromCharCode(65 + (Math.floor(i / names.length) % 26)) +
    '.'
  )
}
export const listQuery = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(60).default(25),
  phase: z.string().max(30).default(''),
  brand: z.string().max(70).default(''),
  reason: z.string().max(60).default(''),
  search: z.string().trim().max(64).default(''),
  attempt: z.coerce.number().int().min(0).max(10).default(0),
  lang: z.string().max(12).default(''),
  days: z.coerce.number().int().min(0).max(365).default(0),
  sort: z.enum(['active', 'oldest', 'latest', 'priority']).default('active'),
})
export type Filters = z.infer<typeof listQuery>
const disputed = sql`c.replied_at is not null and exists(
 select from rescue.timeline_events h where h.tenant=c.tenant and h.conversation=c.id and h.label=${disputedLabel}
)`
const contacted = sql`(c.outcome is distinct from 'suppressed' or exists(
 select from rescue.messages m where m.tenant=c.tenant and m.conversation=c.id and m.source_id='opening'
))`
const fields = (
  a: Desk,
) => sql`c.id,c.awb,c.lang,c.phase,c.version,c.outcome,c.opened_at as opened,c.last_touch as touched,
  c.replied_at is not null as replied,c.reminder_at is not null as reminded,${disputed} as disputed,
  case when c.owner is null then null when c.owner=${a.viewer} then 'me' else 'other' end as owner,
  s.brand,s.city,s.status,s.amount_paise::float/100 as amount,e.attempt,e.reason,e.failed_at as failed`
const join = sql`rescue.conversations c join rescue.shipments s using(tenant,awb) join rescue.ndr_events e on e.tenant=c.tenant and e.external_id=c.ndr`
const within = (days: number) =>
  days ? sql`e.failed_at>=now()-${days}*interval '1 day'` : sql`true`
// Use the same definition on the status panel and in the queue. A blocked
// opt-out still needs a transport check even though the chat is already silent.
const pendingWrite = sql`w.status in ('pending','sending')`
const blockedWrite = sql`w.status='blocked' and (c.phase='human' or w.kind='opt-out')`
const statuses: Record<string, ReturnType<typeof sql>> = {
  all: sql`true`,
  disputed,
  unverified: sql`exists(select from rescue.actions w where w.tenant=c.tenant and
    w.conversation=c.id and (${pendingWrite} or (${blockedWrite})))`,
  contacted,
  attention: sql`c.phase='human' and c.owner is null`,
  silent: sql`c.phase='human' and c.owner is null and c.replied_at is null`,
  active: sql`c.phase in ('active','review','syncing')`,
  open: sql`c.phase not in ('closed','resolved','opted_out')`,
  replies: sql`c.replied_at is not null`,
  terminal: sql`c.phase in ('closed','resolved','opted_out') and ${contacted}`,
  rescued: sql`c.phase='resolved' and c.outcome in ('address','payment-mode','reattempt')`,
  engaged: sql`c.replied_at is not null and c.phase='human' and c.owner is null`,
}
export async function list(ctx: Connection, a: Desk, f: Filters): Promise<ListResponse> {
  const filters = [sql`c.tenant=${a.tenant}`, visible(a), within(f.days)]
  if (f.phase)
    filters.push(
      f.phase === 'mine'
        ? sql`c.owner=${a.viewer}`
        : Object.hasOwn(statuses, f.phase)
          ? statuses[f.phase]!
          : sql`c.phase=${f.phase}`,
    )
  if (f.brand) filters.push(sql`s.brand=${f.brand}`)
  if (f.reason) filters.push(sql`e.reason=${f.reason}`)
  if (f.lang) filters.push(sql`c.lang=${f.lang}`)
  if (f.attempt) filters.push(sql`e.attempt=${f.attempt}`)
  if (f.search) {
    const pattern = '%' + f.search.replace(/[\\%_]/g, '') + '%'
    filters.push(
      sql`(c.awb ilike ${pattern} or s.brand ilike ${pattern} or s.city ilike ${pattern})`,
    )
  }
  const order =
    f.sort === 'oldest'
      ? sql`e.failed_at asc`
      : f.sort === 'latest'
        ? sql`e.failed_at desc`
        : f.sort === 'priority'
          ? sql`(c.replied_at is not null) desc,(c.phase='human' and c.owner is null) desc,e.attempt desc,c.last_touch desc`
          : sql`(c.replied_at is not null) desc,c.last_touch desc`
  const rows = await ctx.db.rows<CaseListItem & { total: number }>(sql`
   select ${fields(a)},count(*) over()::int total from ${join}
   where ${sql.join(filters, sql` and `)} order by ${order},c.id limit ${f.limit} offset ${(f.page - 1) * f.limit}`)
  const items = rows.map(({ total, ...r }) => ({ ...r, name: alias(r.id) }))
  return { items, total: rows[0]?.total ?? 0, page: f.page, limit: f.limit }
}

type SealedMessage = Omit<Message, 'text'> & { body: string }
// Read the conversation and receipt from one snapshot. An approval between
// two reads could pair an old proposal with a new receipt. Send bigint IDs
// as strings so the browser keeps every digit.
const transcript = sql`coalesce((select json_agg(m) from (
  select id::text,body,sender,sent_at as at from rescue.messages
    where tenant=c.tenant and conversation=c.id order by messages.id desc limit 150
  ) m),'[]') as transcript`
async function messages(
  ctx: Connection,
  tenant: string,
  id: string,
  rows: SealedMessage[],
): Promise<Message[]> {
  return Promise.all(
    rows.reverse().map(async ({ body, ...m }) => ({
      ...m,
      text: await ctx.vault.open<string>(scope(tenant, id, 'message'), body),
    })),
  )
}
function summary(action: Action) {
  switch (action.kind) {
    case 'reattempt':
      return action.payload.date + ' · ' + action.payload.slot + ' IST'
    case 'address':
      return 'Address & landmark · ' + action.payload.city + ' · PIN checked'
    case 'payment-mode':
      return 'Switch to prepaid · payment pending'
    case 'rto':
      return action.payload.reason
    case 'opt-out':
      return 'No further contact'
  }
}
// A conditional poll needs a single indexed query. Include timeline and
// policy changes even when no customer messages arrived.
export async function viewRevision(ctx: Connection, tenant: string, id: string, a?: Desk) {
  const row = await ctx.db.one<{ revision: string }>(sql`
  select concat_ws('-', c.version,coalesce(p.version,0),c.phase,
    ${
      a
        ? sql`(select concat_ws('-',max(j.id),count(*)) from ${shipmentHistory(a)})`
        : sql`coalesce((select max(e.id) from rescue.timeline_events e where e.tenant=c.tenant and e.conversation=c.id),0)`
    },
    case when c.owner=${a?.viewer ?? null} then 1 else 0 end,
    to_char(now() at time zone 'Asia/Kolkata','YYYYMMDD')) as revision
  from rescue.conversations c join rescue.shipments s using(tenant,awb)
  left join rescue.brand_policies p on p.tenant=c.tenant and p.brand=s.brand
  where c.tenant=${tenant} and c.id=${id} and ${a ? visible(a) : sql`true`}`)
  if (!row) throw new KnownError('NOT_FOUND', 404)
  return '"' + row.revision + '"'
}
export async function detail(ctx: Connection, a: Desk, id: string): Promise<Conversation> {
  type Combined = CaseListItem & {
    state: string
    mode: string
    reminder: string
    transcript: SealedMessage[]
    remark: string
    journal: Journal[]
    manualOnly: boolean
    operations: (Omit<Receipt, 'summary'> & { payload: string })[]
    usage: Conversation['ai']
  }
  const row = await ctx.db.one<Combined>(sql`
   select ${fields(a)},c.state,s.payment_mode as mode,c.reminder_at as reminder,e.remark,${manualOnly} as "manualOnly",
     ${transcript},
     coalesce((select json_agg(j) from (
       select j.at,j.actor,j.label,j.detail,case when h.id<>c.id then
         (select n.attempt from rescue.ndr_events n where n.tenant=h.tenant and n.external_id=h.ndr)
         end as "otherAttempt" from ${shipmentHistory(a)}
       order by j.at desc,j.id desc
     ) j),'[]') as journal,
     coalesce((select json_agg(w) from (
       select id,kind,attempts,status,created_at as created,verified_at as verified,
       case when status='pending' then next_try end as "nextTry",
       approved_message::text as approval,payload,error_code as error,evidence->>'event' as event,
       evidence->>'at' as "eventAt",(evidence->>'count')::int as "eventCount"
       from rescue.actions where tenant=c.tenant and conversation=c.id order by created_at desc
     ) w),'[]') as operations,
     coalesce((select json_agg(u) from (
       select model,sum(latency_ms)::int as ms,sum(estimated_inr)::float as cost,count(*)::int as turns
       from rescue.ai_usage where tenant=c.tenant and conversation=c.id group by model
     ) u),'[]') as usage
   from ${join} where c.id=${id} and ${visible(a)} and c.tenant=${a.tenant}`)
  if (!row) throw new KnownError('NOT_FOUND', 404)
  const {
    mode,
    reminder,
    remark,
    transcript: entries,
    state,
    journal,
    manualOnly: needsPerson,
    operations,
    usage,
    ...item
  } = row
  const current = await ctx.vault.open<State>(scope(a.tenant, id, 'state'), state)
  const receipts = await Promise.all(
    operations.map(async ({ payload, ...op }) => {
      const data = await ctx.vault.open<Action>(scope(a.tenant, id, op.id), payload)
      return { ...op, summary: summary(data) }
    }),
  )
  return {
    item: { ...item, name: alias(id) },
    messages: await messages(ctx, a.tenant, id, entries),
    timeline: journal.reverse(),
    manualOnly: needsPerson,
    receipts,
    ai: usage,
    remark,
    mode,
    hasReply: item.replied,
    pending: item.phase === 'review' && current.proposal ? summary(current.proposal) : undefined,
    focus: current.focus,
    reminder,
    operatorNeeded: item.phase === 'human' && !item.owner,
  }
}
export async function chat(
  ctx: Connection,
  access: string | TrialAccess,
  id: string,
): Promise<ChatState> {
  const trial = typeof access !== 'string'
  const criteria = trial ? ownsTrial(access.viewer) : sql`t.kind='demo' and t.id=${access}`
  const testInfo = trial
    ? sql`json_build_object(
    'reminded',c.reminder_at is not null, 'replied',c.replied_at is not null,
    'expires',t.expires_at, 'tone',p.policy->>'tone',
    'handoff',case when c.phase='human' then (
      select case when e.label in ('Brand requires manual approval','Action outside brand policy','Availability needs review','Policy changed') then 'action'
        when e.label='Requested language needs an operator' then 'language' end
      from rescue.timeline_events e where e.tenant=c.tenant and e.conversation=c.id and e.actor='Agent'
      order by e.id desc limit 1
    ) end,
    'remindAfter',p.policy->'remindAfter', 'escalateAfter',p.policy->'escalateAfter',
    'receipts',coalesce((select json_agg(json_build_object('kind',a.kind,'status',a.status) order by a.created_at)
      from rescue.actions a where a.tenant=c.tenant and a.conversation=c.id),'[]'::json)
  )`
    : sql`null`
  const row = await ctx.db.one<
    Pick<ChatState, 'brand' | 'awb' | 'phase' | 'reason' | 'owner' | 'version'> & {
      policy?: Policy
      state: string
      tenant: string
      trial: ChatState['trial']
      transcript: SealedMessage[]
    }
  >(sql`
   select s.brand,c.awb,c.phase,e.reason,c.owner is not null as owner,c.version,
     p.policy,c.state,c.tenant,${testInfo} as trial,${transcript}
   from ${join} join rescue.tenants t on t.id=c.tenant
   left join rescue.brand_policies p on p.tenant=c.tenant and p.brand=s.brand
   where c.id=${id} and t.tms_origin=${origin} and ${criteria}`)
  if (!row) throw new KnownError('NOT_FOUND', 404)
  const { tenant } = row
  const s = await ctx.vault.open<State>(scope(tenant, id, 'state'), row.state)
  const policy = policyFor(row.brand, row.policy)
  return {
    id,
    ...(trial && { trial: row.trial }),
    brand: row.brand,
    awb: '•••• ' + row.awb.slice(-4),
    language: s.lang,
    languages: policy.languages,
    allowed: policy.allowed,
    phase: row.phase,
    reason: row.reason,
    owner: row.owner,
    messages: await messages(ctx, tenant, id, row.transcript),
    dates: availableDates(Date.now()),
    version: row.version,
    slot: s.slot,
    date: s.date,
    focus: s.focus,
    field: s.field,
    address: s.address,
    proposal: row.phase === 'review' ? s.proposal?.kind : undefined,
  }
}

export async function profile(ctx: Connection, a: Desk) {
  const configs = await ctx.db.rows<{ brand: string; policy: Policy }>(
    sql`select brand,policy from rescue.brand_policies where tenant=${a.tenant}`,
  )
  const clock = await ctx.db.one<{
    lastSync: string | null
    ticked: string | null
    lastSuccess: string | null
    pendingWrites: number
    blockedWrites: number
    lastVerified: string | null
  }>(sql`
    select t.last_sync as "lastSync",s.ticked_at as ticked,s.succeeded_at as "lastSuccess",writes.*
    from rescue.tenants t left join rescue.scheduler s on s.name='main'
    cross join lateral (
      select count(*) filter(where ${pendingWrite})::int as "pendingWrites",
       count(*) filter(where ${blockedWrite})::int as "blockedWrites",
       max(w.verified_at) filter(where w.status='verified') as "lastVerified"
      from rescue.actions w join rescue.conversations c on c.tenant=w.tenant and c.id=w.conversation
      where w.tenant=t.id and ${visible(a)}
    ) writes where t.id=${a.tenant}`)
  const policies = Object.fromEntries(
    brands.map((b) => [b, policyFor(b, configs.find((i) => i.brand === b)?.policy)]),
  )
  return { admin: a.admin, policies, ...clock }
}

// Read all cards from one snapshot. Count a verified reattempt as a recovery.
// Only a later delivery scan can tell us whether the parcel arrived.
export async function snapshot(ctx: Connection, a: Desk, f: Pick<Filters, 'brand' | 'days'>) {
  const data = await ctx.db.one<Snapshot>(sql`
 with cohort as (
  select c.id,c.awb,c.tenant,c.phase,c.outcome,c.replied_at,c.owner,c.resolved_at,c.opened_at,c.reminder_at,
    e.failed_at < (select created_at from rescue.tenants where id=${a.tenant}) as inherited,
    e.failed_at,e.reason,e.attempt,
    ${visible(a)} as accessible,
    ${contacted} as contacted,${disputed} as disputed,
    c.phase='resolved' and c.outcome in ('reattempt','address','payment-mode') and
     exists(select from rescue.actions x where x.tenant=c.tenant and x.conversation=c.id and x.status='verified' and x.kind=c.outcome) as positive
  from ${join} where c.tenant=${a.tenant} and ${within(f.days)}
    ${f.brand ? sql`and s.brand=${f.brand}` : sql``}
 ), history as (
  select to_char(date_bin(${f.days === 1 ? '1 hour' : '6 hours'}::interval,failed_at at time zone 'Asia/Kolkata',timestamp '2026-01-01'),'YYYY-MM-DD HH24') as day,
    count(*)::int reports,count(*) filter(where contacted)::int contacted,count(*) filter(where attempt>1)::int repeats,
    count(replied_at)::int responded,count(*) filter(where positive)::int rescued,
    (count(distinct awb) filter(where positive))::float/nullif(count(distinct awb) filter(where contacted),0) as rate,
    count(resolved_at) filter(where contacted)::int completed, (percentile_cont(0.5) within group(order by extract(epoch from resolved_at-failed_at)) filter(where contacted))::float as median
  from cohort group by day order by day
 ), reasons as (
   select reason,count(*)::int as count from cohort group by reason order by count desc
 ), outcomes as (
   select outcome,count(*)::int as count from cohort where outcome is not null group by outcome order by count desc
 ), stats as (
   select count(*)::int total,count(*) filter(where contacted)::int contacted,
    count(replied_at)::int replied,count(resolved_at) filter(where contacted)::int resolved,
    count(distinct awb) filter(where positive)::int positive,
    round(100.0*count(distinct awb) filter(where positive)/nullif(count(distinct awb) filter(where contacted),0),2)::float rate,
    (percentile_cont(0.5) within group(order by extract(epoch from resolved_at-failed_at)) filter(where contacted))::float median,
    (percentile_cont(0.5) within group(order by extract(epoch from resolved_at-opened_at)) filter(where contacted))::float "deskMedian",
    count(*) filter(where not accessible)::int as "privateCount",
    count(*) filter(where contacted and inherited)::int as backlog,
    count(*) filter(where contacted and not inherited and opened_at between failed_at and failed_at+interval '30 minutes')::int as "onTime",
    extract(epoch from now()-min(failed_at) filter(where resolved_at is null))::float as oldest,
    count(reminder_at)::int reminders,
    count(*) filter(where disputed and accessible)::int as disputes,
    count(*) filter(where phase='human' and owner is null and replied_at is null and accessible)::int as silence,
    count(*) filter(where phase='human' and owner is null and replied_at is not null and accessible)::int as "repliedHandoffs",
    count(*) filter(where phase='human' and owner is null and accessible)::int urgent,
    count(*) filter(where phase='waiting')::int awaiting,count(*) filter(where resolved_at is null)::int open
    from cohort
 )
 , actions as (
   select count(*) filter(where a.status='verified')::int as "verifiedActions",
     count(*) filter(where a.status='blocked')::int as blocked,
     count(*) filter(where a.status in ('pending','sending'))::int as verifying
   from rescue.actions a join cohort c on c.tenant=a.tenant and c.id=a.conversation
 )
 select stats.*,actions.*,
   coalesce((select sum(estimated_inr)::float from rescue.ai_usage u join cohort c on u.tenant=c.tenant and u.conversation=c.id),0) cost,
   (select last_sync from rescue.tenants where id=${a.tenant}) as "lastSync",
   coalesce((select json_agg(history) from history),'[]') as history,
   coalesce((select json_agg(reasons) from reasons),'[]') as reasons,
   coalesce((select json_agg(outcomes) from outcomes),'[]') as outcomes
 from stats cross join actions`)
  if (!data) throw new KnownError('NO_SNAPSHOT', 503)
  return data
}
