import { sql, type Database } from '../db/client'
import { TmsClient, origin, type TmsOrigin } from './client'

export async function reserve(db: Database, bucket: string, limit: number, pauseMs = 0) {
  const row = await db.one<{ ms: number }>(
    sql`select rescue.reserve(${bucket},${limit},${pauseMs}) as ms`,
  )
  if (!row) throw new Error('Missing reservation')
  return row.ms
}
export function client(
  db: Database,
  tenant: string,
  key: string,
  background = false,
  host: TmsOrigin = origin,
) {
  // Keep headroom for interactive work. All replicas and all retries share the same rolling minute.
  return new TmsClient(key, {
    origin: host,
    reserve: (pause) => reserve(db, 'tms:' + tenant, background ? 20 : 30, pause),
    waitBudget: background ? 0 : 62000,
  })
}
