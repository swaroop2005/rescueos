import type { Snapshot } from '../shared/console'

type Bucket = Snapshot['history'][number]
const hour = 3600000
const label = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const date = (t: number) => label.format(t)
const clock = (t: number) => new Date(t).toISOString().slice(11, 16)
const instant = (b: Bucket) =>
  Date.parse(b.day.slice(0, 10) + 'T' + (b.day.slice(11) || '00') + ':00:00Z')

// The API has already converted each bucket to India time. Work in an offset-free
// calendar here, so browser locale and daylight-saving changes cannot move a bar.
export function bins(rows: Bucket[], hourly: boolean) {
  const first = rows.at(0),
    last = rows.at(-1)
  const from = first ? instant(first) : 0
  const until = last ? instant(last) : 0
  const base = (hourly ? 1 : 6) * hour
  // Keep enough space for keyboard and touch exploration of longer ranges.
  const wide = (until - from) / base >= 28
  const days = wide ? Math.max(1, Math.ceil((until - from) / (27 * 24 * hour))) : 0
  const step = wide ? days * 24 * hour : base
  const start = wide ? Math.floor(from / (24 * hour)) * 24 * hour : from
  const interval = wide ? (days === 1 ? 'day' : days + ' days') : hourly ? 'hour' : 'six hours'
  const points = Array.from(
    { length: first ? Math.floor((until - start) / step) + 1 : 0 },
    (_, i) => {
      const key = start + i * step
      const title = wide
        ? days === 1
          ? date(key)
          : date(key) + ' – ' + date(key + step - 24 * hour)
        : date(key) + ' · ' + clock(key)
      return { key, label: title, reports: 0, repeats: 0, responded: 0, rescued: 0 }
    },
  )
  for (const row of rows) {
    const item = points[Math.floor((instant(row) - start) / step)]
    if (!item) continue
    item.reports += row.reports
    item.repeats += row.repeats
    item.responded += row.responded
    item.rescued += row.rescued
  }
  return { points, interval }
}

export function chartTicks(points: { key: number }[], hourly: boolean) {
  const dates = points.map((p) => date(p.key))
  const time = hourly || new Set(dates).size < 2
  const candidates = points.flatMap(({ key }, i) => {
    if (
      !time &&
      (dates[i - 1] === dates[i] || (i === 0 && dates[0] !== dates[1] && points.length > 8))
    )
      return []
    return [
      {
        key,
        text: time ? clock(key) : date(key),
        left: Math.min(94, Math.max(5, (100 * (i + 0.5)) / points.length)),
      },
    ]
  })
  // Avoid overlaps at both edges, even for partial first and last intervals.
  let previous = -20
  return candidates.filter((t) => {
    if (t.left - previous < 18) return false
    previous = t.left
    return true
  })
}
