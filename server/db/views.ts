import { sql } from './client'
import { type Connection, scope } from './intake'
import { KnownError, load, type Access } from './case'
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
import { availableDates } from '../agent/time'
import { brands, policyFor } from '../agent/policy'
import { z } from 'zod'

export type Desk = Extract<Access, { kind: 'demo' }>
const visible = (a: Desk) =>
  a.admin ? sql`true` : sql`(c.private_to is null or c.private_to=${a.viewer})`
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
const fields = (
  a: Desk,
) => sql`c.id,c.awb,c.lang,c.phase,c.version,c.outcome,c.opened_at as opened,c.last_touch as touched,
  c.replied_at is not null as replied,c.reminder_at is not null as reminded,
  case when c.owner is null then null when c.owner=${a.viewer} then 'me' else 'other' end as owner,
  s.brand,s.city,s.status,s.amount_paise::float/100 as amount,e.attempt,e.reason,e.failed_at as failed`
const join = sql`rescue.conversations c join rescue.shipments s using(tenant,awb) join rescue.ndr_events e on e.tenant=c.tenant and e.external_id=c.ndr`
const within = (days: number) =>
  days ? sql`e.failed_at>=now()-${days}*interval '1 day'` : sql`true`
const statuses: Record<string, ReturnType<typeof sql>> = {
  all: sql`true`,
  attention: sql`c.phase='human' and c.owner is null`,
  active: sql`c.phase in ('active','review','syncing')`,
  open: sql`c.phase not in ('closed','resolved','opted_out')`,
  replies: sql`c.replied_at is not null`,
  terminal: sql`c.phase in ('closed','resolved','opted_out')`,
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
          ? sql`(c.replied_at is not null) desc,e.attempt desc,c.last_touch desc`
          : sql`(c.replied_at is not null) desc,c.last_touch desc`
  const rows = await ctx.db.rows<CaseListItem & { total: number }>(sql`
   select ${fields(a)},count(*) over()::int total from ${join}
   where ${sql.join(filters, sql` and `)} order by ${order},c.id limit ${f.limit} offset ${(f.page - 1) * f.limit}`)
  const items = rows.map(({ total, ...r }) => ({ ...r, name: alias(r.id) }))
  return { items, total: rows[0]?.total ?? 0, page: f.page, limit: f.limit }
}

async function messages(ctx: Connection, tenant: string, id: string): Promise<Message[]> {
  const rows = await ctx.db.rows<Omit<Message, 'text'> & { body: string }>(sql`
   select id,body,sender,sent_at as at from rescue.messages
   where tenant=${tenant} and conversation=${id} order by id desc limit 150`)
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
    coalesce((select max(e.id) from rescue.timeline_events e where e.tenant=c.tenant and e.conversation=c.id),0),
    case when c.owner=${a?.viewer ?? null} then 1 else 0 end,
    to_char(now() at time zone 'Asia/Kolkata','YYYYMMDD')) as revision
  from rescue.conversations c join rescue.shipments s using(tenant,awb)
  left join rescue.brand_policies p on p.tenant=c.tenant and p.brand=s.brand
  where c.tenant=${tenant} and c.id=${id} and ${a ? visible(a) : sql`true`}`)
  if (!row) throw new KnownError('NOT_FOUND', 404)
  return '"' + row.revision + '"'
}
export async function detail(ctx: Connection, a: Desk, id: string): Promise<Conversation> {
  const row = await load(ctx, id, a)
  const item = await ctx.db.one<CaseListItem & { mode: string; reminder: string }>(sql`
 select ${fields(a)},s.payment_mode as mode,c.reminder_at as reminder
 from ${join} where c.id=${id} and ${visible(a)} and c.tenant=${a.tenant}`)
  if (!item) throw new KnownError('NOT_FOUND', 404)
  const entries = await messages(ctx, a.tenant, id)
  const history = await ctx.db.rows<Journal>(
    sql`select at,actor,label,detail from rescue.timeline_events where tenant=${a.tenant} and conversation=${id} order by at,id limit 250`,
  )
  const raw = await ctx.db.rows<
    Receipt & { payload: string }
  >(sql`select id,kind,attempts,status,created_at as created,
  verified_at as verified,approved_message as approval,payload,error_code as error,evidence->>'event' as event, evidence->>'at' as "eventAt", (evidence->>'count')::int as "eventCount"
  from rescue.actions where tenant=${a.tenant} and conversation=${id} order by created_at desc`)
  const receipts = await Promise.all(
    raw.map(async ({ payload, ...op }) => {
      const data = await ctx.vault.open<Action>(scope(a.tenant, id, op.id), payload)
      return { ...op, summary: summary(data) }
    }),
  )
  const ai = await ctx.db.rows<
    Conversation['ai'][number]
  >(sql`select model,sum(latency_ms)::int as ms,sum(estimated_inr)::float as cost,count(*)::int as turns
   from rescue.ai_usage where tenant=${a.tenant} and conversation=${id} group by model`)
  const { mode, reminder, ...fieldsOnly } = item
  return {
    item: { ...fieldsOnly, name: alias(id) },
    messages: entries,
    timeline: history,
    receipts,
    ai,
    remark: row.remark,
    mode,
    hasReply: item.replied,
    pending: row.snapshot.proposal ? summary(row.snapshot.proposal) : undefined,
    focus: row.snapshot.focus,
    reminder,
    operatorNeeded: row.phase === 'human' && !row.owner,
  }
}
export async function chat(ctx: Connection, tenant: string, id: string): Promise<ChatState> {
  const row = await load(ctx, id, { kind: 'chat', tenant })
  const s = row.snapshot
  return {
    id,
    brand: row.brand,
    awb: '•••• ' + row.awb.slice(-4),
    language: s.lang,
    languages: row.info.policy.languages,
    allowed: row.info.policy.allowed,
    phase: row.phase,
    reason: row.reason,
    owner: Boolean(row.owner),
    messages: await messages(ctx, tenant, id),
    dates: availableDates(Date.now()),
    version: row.version,
    slot: s.slot,
    date: s.date,
    focus: s.focus,
    field: s.field,
    address: s.address,
    proposal: s.proposal?.kind,
  }
}

export async function profile(ctx: Connection, a: Desk) {
  const configs = await ctx.db.rows<{ brand: string; policy: Policy }>(
    sql`select brand,policy from rescue.brand_policies where tenant=${a.tenant}`,
  )
  const clock = await ctx.db.one(
    sql`select last_sync as "lastSync",ticked_at as ticked,succeeded_at as "lastSuccess" from rescue.tenants t left join rescue.scheduler on name='main' where id=${a.tenant}`,
  )
  const policies = Object.fromEntries(
    brands.map((b) => [b, policyFor(b, configs.find((i) => i.brand === b)?.policy)]),
  )
  return { admin: a.admin, policies, ...clock }
}

// Use a single snapshot for all cards. A reattempt request is a recovery proxy,
// never proof of delivery. Negative dispositions remain outside the numerator.
export async function snapshot(ctx: Connection, a: Desk, f: Pick<Filters, 'brand' | 'days'>) {
  const data = await ctx.db.one<Snapshot>(sql`
 with cohort as (
  select c.id,c.awb,c.tenant,c.phase,c.outcome,c.replied_at,c.owner,c.resolved_at,c.opened_at,
    e.failed_at,e.reason,e.attempt,
    ${visible(a)} as accessible,
    c.outcome is distinct from 'suppressed' as contacted,
    c.phase='resolved' and c.outcome in ('reattempt','address','payment-mode') and
     exists(select from rescue.actions x where x.tenant=c.tenant and x.conversation=c.id and x.status='verified' and x.kind=c.outcome) as positive
  from ${join} where c.tenant=${a.tenant} and ${within(f.days)}
    ${f.brand ? sql`and s.brand=${f.brand}` : sql``}
 ), history as (
  select to_char(date_bin(${f.days === 1 ? '1 hour' : '6 hours'}::interval,failed_at at time zone 'Asia/Kolkata',timestamp '2026-01-01'),'YYYY-MM-DD HH24') as day,
    count(*)::int reports,count(*) filter(where attempt>1)::int repeats,
    count(replied_at)::int responded,count(*) filter(where positive)::int rescued,count(resolved_at)::int completed, (percentile_cont(0.5) within group(order by extract(epoch from resolved_at-failed_at)) filter(where contacted))::float as median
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
    count(*) filter(where phase='human' and owner is null and accessible)::int urgent,
    count(*) filter(where phase='waiting')::int awaiting,count(*) filter(where resolved_at is null)::int open
    from cohort
 )
 select stats.*,
   coalesce((select sum(estimated_inr)::float from rescue.ai_usage u join cohort c on u.tenant=c.tenant and u.conversation=c.id),0) cost,
   (select last_sync from rescue.tenants where id=${a.tenant}) as "lastSync",
   coalesce((select json_agg(history) from history),'[]') as history,
   coalesce((select json_agg(reasons) from reasons),'[]') as reasons,
   coalesce((select json_agg(outcomes) from outcomes),'[]') as outcomes
 from stats`)
  if (!data) throw new KnownError('NO_SNAPSHOT', 503)
  return data
}
