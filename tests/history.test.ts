import { describe, it, expect } from 'vitest'
import { bins, chartTicks } from '../src/history'

const group = (day: string, reports = 3, repeats = 1) => ({
  day,
  reports,
  repeats,
  contacted: reports,
  rate: null,
  responded: 1,
  rescued: 0,
  completed: 0,
  median: null,
})
describe('activity chart', () => {
  it('does not shift Indian reporting dates with browser time zone', () => {
    const { points, interval } = bins([group('2026-12-31 18'), group('2027-01-01 06')], false)
    expect(interval).toBe('six hours')
    expect(points.map((p) => p.label)).toEqual(['31 Dec · 18:00', '1 Jan · 00:00', '1 Jan · 06:00'])
    expect(points[1]?.reports).toBe(0)
    expect(points[1]?.responded).toBe(0)
    expect(points[2]?.repeats).toBe(1)
  })
  it('uses hours for short windows and keeps one bar accessible', () => {
    const { points, interval } = bins([group('2026-12-26 07')], true)
    expect(interval).toBe('hour')
    expect(points[0]?.label).toBe('26 Dec · 07:00')
    expect(chartTicks(points, true)).toMatchObject([{ left: 50, text: '07:00' }])
    expect(bins([], false).points).toHaveLength(0)
  })
  it('keeps counts and leaves space for legible labels over longer periods', () => {
    const rows = Array.from({ length: 400 }, (_, i) =>
      group(new Date(Date.UTC(2026, 7, 1, i * 6)).toISOString().slice(0, 13).replace('T', ' ')),
    )
    const { points } = bins(rows, false)
    expect(points.length).toBeLessThanOrEqual(28)
    expect(points.reduce((s, d) => s + d.reports, 0)).toBe(1200)
    expect(points.reduce((s, d) => s + d.repeats, 0)).toBe(400)
    const ticks = chartTicks(points, false)
    expect(ticks.length).toBeGreaterThan(2)
    expect(ticks.at(-1)!.left).toBeLessThanOrEqual(94)
    for (let n = 1; n < ticks.length; n++)
      expect(ticks[n]!.left - ticks[n - 1]!.left).toBeGreaterThanOrEqual(18)
  })
})
