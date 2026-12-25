// Independent read-only verification against a populated synthetic deployment.
// Keep messages, IDs, keys and courier data out of CI logs.
import type { Conversation, ListResponse, Profile } from '../shared/console'

const url = process.argv[2]
async function get<T>(path: string): Promise<T> {
  if (!url || new URL(url).protocol !== 'https:') throw Error('HTTPS required')
  const res = await fetch(new URL('/api/desk/' + path, url), {
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  })
  if (!res.ok) throw Error('Service unavailable')
  return res.json() as Promise<T>
}
async function main() {
  const p = await get<Profile>('profile')
  const delta = Date.now() - Date.parse(p.lastSuccess ?? '')
  if (!(delta >= -60000 && delta <= 300000) || p.admin) throw Error('No recent scheduled sync')
  const queue = await get<ListResponse>('cases?phase=attention&limit=60')
  const silent = queue.items.find((r) => !r.replied && r.reminded && !r.owner)
  if (!silent) throw Error('Needs a silent, handed-over sandbox case')
  const c = await get<Conversation>('cases/' + silent.id)
  const reminders = c.timeline.filter((e) => e.label === 'Reminder sent')
  const handover = c.timeline.find((e) => e.label === 'No reply · assigned to desk')
  const at = Date.parse(reminders[0]?.at ?? '')
  const count = c.messages.filter((m) => m.sender === 'agent').length
  if (
    reminders.length !== 1 ||
    !handover ||
    !(Date.parse(c.item.opened) < at && at < Date.parse(handover.at)) ||
    c.item.replied ||
    c.item.phase !== 'human' ||
    count !== 2 ||
    c.receipts.length !== 0
  )
    throw Error('Unexpected reminder or handoff sequence')
  const minutes = (t: string) => Math.floor((Date.parse(t) - Date.parse(c.item.opened)) / 60000)
  console.log(
    'PASS · recent cloud scheduler tick, one opening, one reminder at +' +
      minutes(reminders[0]!.at) +
      'm, desk handoff at +' +
      minutes(handover.at) +
      'm, no write',
  )
}
main().catch(() => {
  console.error('Scheduler verification failed. Check cron and the silent demo cohort.')
  process.exitCode = 1
})
