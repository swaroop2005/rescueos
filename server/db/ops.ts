import { sql } from './client'
import { type Connection, scope } from './intake'
import { type Desk, alias } from './views'
import { load, KnownError } from './case'
import { abuse, financial, privateInput } from '../agent/understand'
import { normalize } from '../agent/time'
import { say } from '../agent/copy'
import type { Lang } from '../../shared/interpret'
import type { Policy, Reason } from '../../shared/domain'
import { reserve } from '../tms/limit'
import { origin } from '../tms/client'
import { z } from 'zod'

export const commandInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('take') }),
  z.object({
    action: z.literal('reply'),
    text: z.string().trim().min(1).max(800),
    nonce: z.uuid(),
  }),
  z.object({ action: z.literal('release') }),
  z.object({ action: z.literal('resolve') }),
])
export function safeOperatorText(text: string) {
  const t = normalize(text)
  if (
    privateInput(t) ||
    financial(t) ||
    abuse(t) ||
    /https?:|www\.|\b[\w-]+\.[\w-]+\.[a-z]{2,}|\b[\w-]+\.(?:com|net|org|in|co|io|me|app|link|dev)\b|\bpay me\b|@|\b(?:otp|password|passcode|cvv|bank|guarantee[ds]?|guaranteed|promise|money|rebate|free|cash back|pin number|upi id)\b|[0-9][0-9 -]{8,}[0-9]|(?:गारंटी|वादा|पैसा वापस|உறுதி அளி|இலவசம்)/iu.test(
      t,
    )
  )
    return false
  return true
}

async function actor(ctx: Connection, a: Desk) {
  await ctx.db.rows(
    sql`insert into rescue.operators(tenant,id,role) values(${a.tenant},${a.viewer},${a.admin ? 'admin' : 'guest'}) on conflict do nothing`,
  )
}
export async function operate(
  ctx: Connection,
  a: Desk,
  id: string,
  input: z.infer<typeof commandInput>,
) {
  const row = await load(ctx, id, a)
  if (row.suppressed || ['resolved', 'closed', 'opted_out'].includes(row.phase))
    throw new KnownError('CLOSED', 409)
  const take = input.action === 'take',
    release = input.action === 'release',
    resolve = input.action === 'resolve',
    reply = input.action === 'reply'
  if (release && row.manualOnly) throw new KnownError('MANUAL_ONLY', 409)
  if (take) {
    if (row.owner === a.viewer) return
    if (row.owner && !a.admin) throw new KnownError('IN_USE', 409)
    await actor(ctx, a)
  } else if (row.owner !== a.viewer) throw new KnownError('TAKE_OVER_FIRST', 409)
  if (
    (release || resolve) &&
    (await ctx.db.one(
      sql`select 1 from rescue.actions where tenant=${a.tenant} and conversation=${id} and status in ('sending','pending')`,
    ))
  )
    throw new KnownError('ACTION_IN_FLIGHT', 409)
  if (reply && !safeOperatorText(input.text)) throw new KnownError('UNSAFE_REPLY', 400)
  const s = row.snapshot
  const message = reply
    ? input.text
    : release
      ? say(
          s.lang,
          'The delivery assistant is back. What would you like to do next?',
          'Delivery assistant wapas aa gaya hai. Ab aap kya karna chahenge?',
          'डिलीवरी सहायक वापस आ गया है। अब आप क्या करना चाहेंगे?',
          'டெலிவரி உதவியாளர் மீண்டும் வந்துள்ளார். அடுத்து என்ன செய்ய வேண்டும்?',
        )
      : null
  const body = message ? await ctx.vault.seal(scope(a.tenant, id, 'message'), message) : null
  const state = await ctx.vault.seal(scope(a.tenant, id, 'state'), {
    ...s,
    proposal: undefined,
    uncertain: 0,
  })
  const label = {
    take: 'Human takeover',
    release: 'Automation resumed',
    reply: 'Operator replied',
    resolve: 'Closed by operator',
  }[input.action]
  // A replayed draft must not touch the case version or add another timeline
  // event, even if we lost the first response after the database committed.
  const source = reply ? 'op:' + input.nonce : null
  const result = await ctx.db.one(sql`
 with target as (
   update rescue.conversations c set owner=${release || resolve ? null : a.viewer},private_to=coalesce(private_to,${a.viewer}),
    phase=${resolve ? 'resolved' : release ? 'active' : 'human'},state=${state},version=version+1,
    resolved_at=case when ${resolve} then now() else null end,outcome=${resolve ? 'operator' : null},
    processing=null,lease_until=null,due_at=null,last_touch=now()
   where tenant=${a.tenant} and id=${id} and version=${row.version}
    and (private_to is null or private_to=${a.viewer} or ${a.admin})
    and not exists(select from rescue.opt_outs where tenant=c.tenant and contact=${row.contact})
    and not exists(select from rescue.messages where tenant=c.tenant and conversation=c.id and source_id=${source})
   returning tenant,id
 ), msg as (
   insert into rescue.messages(tenant,conversation,sender,body,source_id)
   select tenant,id,${release ? 'agent' : 'operator'},${body},${source} from target where ${Boolean(body)}
   on conflict do nothing
 )
 insert into rescue.timeline_events(tenant,conversation,label,actor)
 select tenant,id,${label},'Operator' from target returning id`)
  if (result) return
  if (
    source &&
    (await ctx.db.one(sql`
      select 1 from rescue.messages
      where tenant=${a.tenant} and conversation=${id} and source_id=${source}
    `))
  )
    return
  throw new KnownError('REFRESH_CASE', 409)
}

export async function invite(ctx: Connection, a: Desk, id: string, resume = false) {
  const row = await load(ctx, id, a)
  if (row.suppressed || ['resolved', 'closed', 'opted_out'].includes(row.phase))
    throw new KnownError('CLOSED', 409)
  const token = crypto.randomUUID() + crypto.randomUUID()
  const digest = await ctx.vault.digest('invite', token)
  const resumeSilent =
    resume && row.phase === 'human' && !row.manualOnly && !row.owner && !row.snapshot.turns
  const result = await ctx.db.one(sql`
 with owned as (
  update rescue.conversations set private_to=coalesce(private_to,${a.viewer}),
    phase=case when ${resumeSilent} then 'active' else phase end,
    last_touch=case when ${resumeSilent} then now() else last_touch end
  where tenant=${a.tenant} and id=${id} and version=${row.version}
   and (private_to is null or private_to=${a.viewer} or ${a.admin})
  returning tenant,id
 ), history as (
  insert into rescue.timeline_events(tenant,conversation,actor,label)
  select tenant,id,'Operator',case when ${resumeSilent} then 'Reopened for customer demo' else 'Private chat link issued' end from owned
 )
 insert into rescue.chat_access_tokens(tenant,conversation,digest,expires_at)
 select tenant,id,${digest},now()+interval '20 minutes' from owned returning conversation`)
  if (!result) throw new KnownError('REFRESH_CASE', 409)
  return { id, token, name: alias(id) }
}

export async function tryRescue(ctx: Connection, a: Desk, reason: Reason, lang: Lang) {
  return ctx.db.tx(async (db) => {
    // Separate simultaneous demonstrations even when two people select the same issue.
    const picked = await db.one<{ id: string; lang: Lang }>(sql`
 select c.id,c.lang from rescue.conversations c
 join rescue.ndr_events e on e.tenant=c.tenant and e.external_id=c.ndr
 join rescue.shipments s on s.tenant=c.tenant and s.awb=c.awb
 left join rescue.brand_policies p on p.tenant=c.tenant and p.brand=s.brand
 where c.tenant=${a.tenant} and e.reason=${reason} and c.phase in ('waiting','human')
   and c.owner is null and c.replied_at is null and c.private_to is null
   and not exists(select from rescue.related_reports rr where rr.tenant=c.tenant and rr.conversation=c.id and rr.requires_review)
   and not exists(select from rescue.opt_outs o where o.tenant=c.tenant and o.contact=s.contact)
   and (p.policy is null or (p.policy->'languages') ? ${lang})
 order by (c.lang=${lang}) desc,(c.lang='en') desc,(c.phase='waiting') desc,e.failed_at desc,c.id
 limit 1 for update of c skip locked`)
    if (!picked) throw new KnownError('NO_MATCH', 409)
    const link = await invite(ctx, a, picked.id, true)
    return { link, switchLanguage: picked.lang !== lang }
  })
}

export async function redeem(ctx: Connection, id: string, token: string) {
  const digest = await ctx.vault.digest('invite', token)
  const row = await ctx.db.one<{
    tenant: string
  }>(sql`update rescue.chat_access_tokens set redeemed_at=now()
   where digest=${digest} and conversation=${id} and redeemed_at is null and expires_at>now()
   and exists (select 1 from rescue.tenants t where t.id=tenant and t.tms_origin=${origin}) returning tenant`)
  if (!row) throw new KnownError('LINK_EXPIRED', 410)
  return ctx.vault.seal('chat-session', { tenant: row.tenant, id, exp: Date.now() + 2 * 3600000 })
}
export async function changePolicy(ctx: Connection, a: Desk, brand: string, policy: Policy) {
  if (!a.admin) throw new KnownError('OWNER_ONLY', 403)
  // Keep the deadline index consistent with the rule the scheduler reads.
  // A shorter interval may make a case due on the next tick. A reminder that
  // was already sent is final, with at least one minute before the handoff.
  await ctx.db.rows(sql`with saved as (
    insert into rescue.brand_policies(tenant,brand,policy) values(${a.tenant},${brand},${JSON.stringify(policy)}::jsonb)
    on conflict(tenant,brand) do update set policy=excluded.policy,updated_at=now(),version=rescue.brand_policies.version+1
    returning tenant,brand
  )
  update rescue.conversations c set due_at=case when c.reminder_at is null
    then c.opened_at+${policy.remindAfter}::int*interval '1 minute'
    else greatest(c.reminder_at+interval '1 minute', c.opened_at+${policy.escalateAfter}::int*interval '1 minute') end
  from rescue.shipments s join saved b using(tenant,brand)
  where s.tenant=c.tenant and s.awb=c.awb and c.phase='waiting'
    and c.owner is null and c.replied_at is null and c.processing is null`)
}
export async function cap(ctx: Connection, ip: string, area: string, limit: number) {
  const bucket = await ctx.vault.digest('limit:' + area, ip)
  const retryMs = await reserve(ctx.db, bucket, limit)
  if (retryMs > 0) throw new KnownError('TOO_MANY_REQUESTS', 429, retryMs)
}
