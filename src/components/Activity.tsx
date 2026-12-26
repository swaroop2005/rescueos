import { useState } from 'react'
import type { Snapshot } from '../../shared/console'
import { Help, Picker, Empty } from './ui'
import { count } from '../format'
import { bins, chartTicks } from '../history'

export function Activity({ stats, hourly }: { stats: Snapshot; hourly: boolean }) {
  const [mode, setMode] = useState('reports')
  const reports = mode === 'reports'
  const { points, interval } = bins(stats.history, hourly)
  const [hover, setHover] = useState<number>()
  const [focused, setFocused] = useState(false)
  const [chosen, choose] = useState(0)
  const [hidden, hide] = useState(false)
  const end = points.length - 1
  const selected = Math.min(chosen, end)
  const cursor = hidden ? undefined : (hover ?? (focused ? selected : undefined))
  const active = cursor == null ? null : points[cursor]
  const labels = reports ? ['First attempt', 'Repeat attempt'] : ['Replies', 'Recoveries']
  const max = Math.max(
    1,
    ...points.map((p) => (reports ? p.reports : Math.max(p.responded, p.rescued))),
  )
  const unit = 10 ** Math.floor(Math.log10(max))
  const step = Math.max(1, unit * (max >= 4 * unit ? 0.5 : 0.1))
  const top = Math.ceil(max / (step * 2)) * step * 2
  const pair = (p: (typeof points)[number]) =>
    reports ? ([p.reports - p.repeats, p.repeats] as const) : ([p.responded, p.rescued] as const)
  const current = points[selected]
  return (
    <section className="volume">
      <div className="section-title">
        <div className="inline-title">
          <h2>{reports ? 'Failed attempts' : 'Recovery activity'}</h2>
          <Help>
            {'By failed delivery time in IST, grouped by ' +
              interval +
              '. The first and last intervals can be partial. Select a bar or use the arrow keys to inspect it.'}
          </Help>
        </div>
        <Picker
          className="compact-picker"
          label="Chart measure"
          value={mode}
          options={[
            { value: 'reports', label: 'Reports' },
            { value: 'recoveries', label: 'Recoveries' },
          ]}
          onChange={setMode}
        />
      </div>
      {!current ? (
        <Empty title="No reports in this period" />
      ) : (
        <>
          <div className="legend">
            {labels.map((label) => (
              <span key={label}>
                <i />
                {label}
              </span>
            ))}
          </div>
          <div className="volume-chart">
            <div className="scale" aria-hidden>
              {[top, top / 2, 0].map((n) => (
                <span key={n}>{count(n)}</span>
              ))}
            </div>
            <div
              className="plot"
              onPointerMove={(e) => {
                if (e.pointerType !== 'mouse') return
                const { left, width } = e.currentTarget.getBoundingClientRect()
                setHover(
                  Math.max(
                    0,
                    Math.min(end, Math.floor(((e.clientX - left) / width) * points.length)),
                  ),
                )
                hide(false)
              }}
              onPointerLeave={() => setHover(undefined)}
            >
              <div className={reports ? 'bars' : 'bars paired'} aria-hidden>
                {points.map((p, i) => {
                  const [a, b] = pair(p)
                  return (
                    <div key={p.key} className={active && i !== cursor ? 'bar subdued' : 'bar'}>
                      <i style={{ height: (a * 100) / top + '%' }} />
                      <i style={{ height: (b * 100) / top + '%' }} />
                    </div>
                  )
                })}
              </div>
              <input
                type="range"
                min={0}
                max={end}
                step={1}
                value={selected}
                aria-label={
                  reports
                    ? 'First and repeat attempts by time'
                    : 'Replies and recoveries by failure time'
                }
                aria-valuetext={
                  current.label +
                  ' IST, ' +
                  labels[0] +
                  ' ' +
                  pair(current)[0] +
                  ', ' +
                  labels[1] +
                  ' ' +
                  pair(current)[1]
                }
                onChange={(e) => choose(e.target.valueAsNumber)}
                onPointerDown={(e) => {
                  e.currentTarget.focus()
                  setHover(undefined)
                  hide(false)
                }}
                onFocus={() => {
                  setFocused(true)
                  hide(false)
                }}
                onBlur={() => {
                  setFocused(false)
                  hide(false)
                }}
                onKeyDown={(e) => {
                  setHover(undefined)
                  hide(e.key === 'Escape')
                }}
              />
              {active && cursor !== undefined && (
                <div
                  className="bar-detail"
                  aria-hidden
                  style={{
                    left:
                      'clamp(85px, ' +
                      (100 * (cursor + 0.5)) / points.length +
                      '%, calc(100% - 85px))',
                  }}
                >
                  <b>{active.label} IST</b>
                  {pair(active).map((n, i) => (
                    <span key={labels[i]}>
                      {labels[i]}
                      <strong>{count(n)}</strong>
                    </span>
                  ))}
                  {reports && (
                    <span>
                      Total <strong>{count(active.reports)}</strong>
                    </span>
                  )}
                </div>
              )}
              <div className="axis" aria-hidden>
                {chartTicks(points, hourly).map(({ key, text, left }) => (
                  <span key={key} style={{ left: left + '%' }}>
                    {text}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  )
}
