import { z } from 'zod'
import { reasons, type Reason } from '../../shared/domain'
import { langs } from '../../shared/language'
import { brands, policySchema } from '../agent/policy'
import { origin } from '../tms/client'
import { client } from '../tms/limit'
import { trialKey, trialShipment } from '../tms/trial'
import { KnownError, ownsTrial } from './case'
import { sql } from './client'
import { ingest, type Connection } from './intake'

export const trialInput = z
  .strictObject({
    nonce: z.uuid(),
    brand: z.enum(brands),
    policy: policySchema,
    reason: z.enum(Object.keys(reasons) as Reason[]),
    language: z.enum(langs).optional(),
  })
  .refine(({ language, policy }) => !language || policy.languages.includes(language))

export async function startTrial(
  ctx: Connection,
  viewer: string,
  input: z.infer<typeof trialInput>,
) {
  const key = trialKey(ctx)
  const { brand, policy, reason, language } = input
  // No tracking number, customer details or permissions come from the browser.
  // A retry in this session finds the same test, even if its first reply was lost.
  const tenant = await ctx.vault.digest(
    'brand-trial:' + origin + ':' + viewer,
    JSON.stringify(input),
  )
  const reserved = await ctx.db.one(sql`insert into rescue.tenants(id,kind,expires_at,tms_origin)
    values(${tenant},'trial',now()+interval '1 hour',${origin})
    on conflict(id) do nothing returning id`)
  if (!reserved) {
    const previous = await ctx.db.one<{ id: string }>(sql`select c.id from rescue.conversations c
      join rescue.tenants t on t.id=c.tenant where t.id=${tenant} and t.tms_origin=${origin}
      and ${ownsTrial(viewer)}`)
    if (!previous) throw new KnownError('TRIAL_STARTING', 409)
    return previous
  }

  try {
    const transport = client(ctx.db, 'trial', key)
    const event = await transport.createTrial(reason, language ?? policy.languages[0]!)
    const fingerprint = await trialShipment(ctx, event.awb)
    // The sandbox picks a random brand. Apply the selected brand and preference
    // only inside this test. Preserve the real AWB for confirmation and readback.
    const sample = {
      ...event,
      brand,
      customer: { ...event.customer, preferred_language: language ?? null },
    }
    await ctx.db.rows(sql`with bound as (
      update rescue.tenants set trial_shipment=${fingerprint}
      where id=${tenant} and kind='trial' and trial_shipment is null returning id
    )
    insert into rescue.brand_policies(tenant,brand,policy)
      select id,${brand},${JSON.stringify(policy)}::jsonb from bound`)
    const [created] = await ingest(ctx, tenant, [sample], new Map([[brand, policy]]), viewer)
    if (!created) throw new KnownError('TRIAL_UNAVAILABLE', 503)
    return { id: created.id }
  } catch (err) {
    // A lost acknowledgement of a committed conversation must not erase it.
    await ctx.db.rows(sql`delete from rescue.tenants where id=${tenant} and kind='trial'
      and not exists(select from rescue.conversations where tenant=${tenant})`)
    throw err
  }
}
