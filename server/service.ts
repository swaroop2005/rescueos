import { analyze, compose, type PrivateBinding } from './agent/mcp'
import { reusableWriter } from './agent/writer'
import { decide, stopped } from './agent/engine'
import { normalize } from './agent/time'
import { isOptOut, identify, command, privateInput } from './agent/understand'
import { transfer } from './agent/copy'
import { claim, finish, recordOnly } from './db/conversations'
import { KnownError, load, resolveKey, type Access, type Loaded } from './db/case'
import { runOperation } from './db/actions'
import type { Connection } from './db/intake'
import { client } from './tms/limit'
import { sql } from './db/client'

// Keep each binding's cached replies and retry timer separate.
const writers = new WeakMap<PrivateBinding, ReturnType<typeof reusableWriter>>()
function writerFor(binding: PrivateBinding) {
  let reuse = writers.get(binding)
  if (!reuse) {
    reuse = reusableWriter()
    writers.set(binding, reuse)
  }
  return reuse((input) => compose(binding, input))
}
const messages = (text = '') => ({ messages: text ? [{ text }] : [] })

// STOP applies to every chat for this contact, even during a takeover.
// Lock those chats in the same order each time. Save the message, suppression and
// pending opt-out together before calling the TMS.
async function withdraw(
  ctx: Connection,
  current: Loaded,
  access: Access,
  text: string,
  source?: string,
) {
  const { tenant, contact, id } = current
  const accepted = await ctx.db.tx(async (db) => {
    await db.rows(sql`select c.id from rescue.conversations c join rescue.shipments s using(tenant,awb)
     where c.tenant=${tenant} and s.contact=${contact} order by c.id for update of c`)
    const row = await load(ctx, id, access)
    if (row.suppressed || row.phase === 'opted_out') return null
    const lock = await claim(ctx, row, privateInput(text) ? 'STOP' : text, true, source)
    if (!lock) return null
    const d = stopped({ ...row.snapshot, lang: identify(text, row.lang) })
    const result = await finish(ctx, row, lock, d)
    if (!result?.op) throw new KnownError('RETRY_TURN', 409)
    return { op: result.op, text: d.text }
  })
  if (!accepted) return messages()
  await runOperation(ctx, id, access, accepted.op)
  return messages(accepted.text)
}

export async function turn(
  ctx: Connection,
  id: string,
  access: Access,
  text: string,
  source?: string,
  expectedVersion?: number,
) {
  const row = await load(ctx, id, access)
  if (row.suppressed || row.phase === 'opted_out') return messages()
  if (isOptOut(text)) return withdraw(ctx, row, access, text, source)
  // Check STOP first so it still works from an old link.
  if (row.superseded) return messages()
  const alreadyReceived = async () =>
    source &&
    ctx.db.one(
      sql`select 1 from rescue.messages where tenant=${row.tenant} and conversation=${id} and source_id=${'in:' + source}`,
    )
  // A second tab may have changed the proposal since this one loaded.
  // A retry of a message we already saved can return quietly.
  if (expectedVersion !== undefined && row.version !== expectedVersion) {
    if (await alreadyReceived()) return messages()
    throw new KnownError('REFRESH_CASE', 409)
  }
  if (row.leased) throw new KnownError('TURN_IN_PROGRESS', 409)
  if (row.phase === 'closed') return messages()
  // If the booking is done or we're checking it, ignore a second "yes".
  // A correction or question still needs the operator's attention.
  if ((row.phase === 'resolved' || row.phase === 'syncing') && command(normalize(text)).yes)
    return messages()
  const lock = await claim(
    ctx,
    row,
    privateInput(text) ? '[Private details removed]' : text,
    false,
    source,
  )
  if (!lock) {
    if (await alreadyReceived()) return messages()
    throw new KnownError('RETRY_TURN', 409)
  }
  const tms = client(ctx.db, row.tenant, await resolveKey(ctx, row))
  const state = { ...row.snapshot, lang: identify(text, row.lang) }
  let d
  if (row.owner || row.phase === 'human') {
    d = recordOnly(state, 'human', 'Routed to operator')
  } else if (row.phase === 'syncing' || row.manualOnly) {
    d = recordOnly(state, 'human', 'Customer follow-up needs review')
    d.text = transfer(state.lang)
  } else {
    d = await decide(row.info, row.snapshot, text, {
      now: Date.now(),
      serviceable: (pin) => tms.serviceable(pin),
      analyze: (input) => analyze(ctx.env.MCP, input),
      write: writerFor(ctx.env.MCP),
    })
  }
  const committed = await finish(ctx, row, lock, d)
  if (!committed) return messages()
  if (!committed.op) return messages(d.text)
  const reply = await runOperation(ctx, id, access, committed.op)
  return messages(reply)
}
