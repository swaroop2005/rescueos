import { useId, useState } from 'react'
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts'
import {
  ArrowRight,
  CalendarDays,
  ChevronRight,
  LifeBuoy,
  MessagesSquare,
  MessageSquarePlus,
  PackageCheck,
  Store,
  Timer,
} from 'lucide-react'
import { Button, Avatar, Picker, Help, Empty, Failed, Loading, cn } from '../components/ui'
import { useList, useMetrics, go, openCase, query, useLocation } from '../api'
import { ago, count, duration, languages, palette } from '../format'
import type { PageProps } from '../Desk'
import { reasons } from '../../shared/domain'
import type { Snapshot } from '../../shared/console'
import { Scorecard } from '../components/Scorecard'
import { useMedia } from '../useMedia'

const periods = [
  { value: '1', label: 'Last 24 hours' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '0', label: 'All time' },
]

function Linelet({ numbers, color }: { numbers: number[]; color: string }) {
  const key = useId()
  if (numbers.length < 2) return null
  const min = Math.min(...numbers),
    max = Math.max(...numbers)
  const dots = numbers.map((v, i) => ({
    x: 1 + (90 * i) / (numbers.length - 1),
    y: max === min ? 18 : 29 - (25 * (v - min)) / (max - min),
  }))
  let line = 'M' + dots[0]!.x + ' ' + dots[0]!.y
  for (let i = 1; i < dots.length; i++) {
    const p = dots[i - 1]!,
      n = dots[i]!,
      x = (p.x + n.x) / 2
    line += ` C${x} ${p.y} ${x} ${n.y} ${n.x} ${n.y}`
  }
  return (
    <svg aria-hidden className="linelet" viewBox="0 0 92 40" preserveAspectRatio="none">
      <defs>
        <linearGradient id={key} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity=".2" />
          <stop offset="1" stopColor={color} stopOpacity=".01" />
        </linearGradient>
      </defs>
      <path d={line + ' L91 40 H1 Z'} fill={'url(#' + key + ')'} />
      <path
        d={line}
        stroke={color}
        strokeWidth={1.85}
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  )
}

function Indicators({ stats, filters }: { stats: Snapshot; filters: Record<string, string> }) {
  const groups = stats.history
  const cards = [
    {
      label: 'Contacted',
      icon: MessagesSquare,
      value: count(stats.contacted),
      sub: count(stats.replied) + ' replies',
      color: '#059781',
      series: groups.map((x) => x.contacted),
      tip: 'An opening message was made available in web chat. Reply count tracks actual customer responses.',
      phase: 'contacted',
    },
    {
      label: 'Resolved',
      icon: PackageCheck,
      value: count(stats.resolved),
      sub: count(stats.open) + ' still open',
      color: '#5278dc',
      series: groups.map((x) => x.completed),
      tip: 'Cases with a final disposition, including returns, polite closures and acknowledged opt-outs.',
      phase: 'terminal',
    },
    {
      label: 'Rescue rate',
      icon: LifeBuoy,
      value: stats.rate === null ? '—' : stats.rate.toFixed(1) + '%',
      sub: count(stats.positive) + ' verified recoveries',
      color: '#8864d8',
      series: groups.filter((x) => x.rate !== null).map((x) => x.rate!),
      tip: 'Unique shipments with a verified reattempt, address fix or prepaid request ÷ contacted shipments. Confirmed delivery is measured separately when courier data is available.',
      phase: 'rescued',
    },
    {
      label: 'Median resolution',
      icon: Timer,
      value: duration(stats.median),
      sub: stats.deskMedian == null ? 'No resolutions' : duration(stats.deskMedian) + ' from chat',
      color: '#ea772d',
      series: groups.filter((x) => x.median !== null).map((x) => x.median!),
      tip: 'Median elapsed time from the failed attempt to resolution. The smaller figure starts at web outreach and excludes inherited delays.',
      phase: 'terminal',
    },
  ]
  return (
    <div className="indicators">
      {cards.map(({ label, icon: Icon, value, sub, color, series, tip, phase }) => (
        <section key={label} className="stat card">
          <div className="stat-head">
            <span className="stat-icon" style={{ backgroundColor: color + '16', color }}>
              <Icon />
            </span>
            <h2>{label}</h2>
            <Help>{tip}</Help>
          </div>
          <button
            onClick={() => go(query('/shipments', { ...filters, phase }))}
            className="stat-body"
          >
            <span className="sr-only">View {label} shipments </span>
            <strong>{value}</strong>
            <small>{sub}</small>
            <Linelet numbers={series} color={color} />
          </button>
        </section>
      ))}
    </div>
  )
}

function bin(day: string) {
  const [date, hour] = day.split(' ')
  const parts = date!.split('-')
  return {
    day:
      Number(parts[2]) +
      ' ' +
      ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][
        Number(parts[1]) - 1
      ],
    time: (hour || '00') + ':00',
  }
}
function Volume({ stats, hourly }: { stats: Snapshot; hourly: boolean }) {
  const compact = useMedia('(max-width:600px)')
  const [mode, setMode] = useState('reports')
  const history = stats.history
  const days = history
    .map((t) => t.day)
    .filter((v, i) => (hourly ? i % 4 === 0 : v.endsWith(' 00') || !v.includes(' ')))
  const chart =
    mode === 'reports'
      ? [
          { key: 'reports', color: '#079681', label: 'NDRs' },
          { key: 'repeats', color: '#ed873b', label: 'Repeat attempts' },
        ]
      : [
          { key: 'responded', color: '#079681', label: 'Replies' },
          { key: 'rescued', color: '#617bdf', label: 'Recoveries' },
        ]
  return (
    <section className="card volume">
      <div className="card-head">
        <div className="inline-title">
          <h2>{mode === 'reports' ? 'NDR volume' : 'Recovery activity'}</h2>
          <Help>
            {'Grouped by failed attempt time in IST, in ' +
              (hourly ? 'one-hour' : 'six-hour') +
              ' intervals. The first and last intervals may be partial.'}
          </Help>
        </div>
        <Picker
          className="compact-picker"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'reports', label: 'Reports' },
            { value: 'recoveries', label: 'Recoveries' },
          ]}
          label="Chart measure"
        />
      </div>
      <div className="legend">
        {chart.map((t) => (
          <span key={t.key}>
            <i style={{ background: t.color }} />
            {t.label}
          </span>
        ))}
      </div>
      {!history.length ? (
        <Empty title="No reports in this period" />
      ) : (
        <div
          className="volume-chart"
          role="img"
          aria-label={
            mode === 'reports'
              ? 'NDRs and repeat attempts by time'
              : 'Replies and verified recoveries by failure time'
          }
        >
          <ResponsiveContainer width="100%" height="100%" minWidth={0}>
            <AreaChart data={history} margin={{ top: 8, right: 14, bottom: 0, left: 0 }}>
              <defs>
                {chart.map((k) => (
                  <linearGradient id={'fill-' + k.key} key={k.key} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor={k.color} stopOpacity=".19" />
                    <stop offset="1" stopColor={k.color} stopOpacity=".012" />
                  </linearGradient>
                ))}
              </defs>
              <CartesianGrid stroke="#E3E8EB" strokeDasharray="4 4" vertical={false} />
              <XAxis
                dataKey="day"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: '#6C7989' }}
                tickMargin={10}
                ticks={days.length > 1 ? days : undefined}
                minTickGap={compact ? 7 : 14}
                tickFormatter={(k) => (hourly ? bin(String(k)).time : bin(String(k)).day)}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: '#6C7989' }}
                allowDecimals={false}
                width={35}
                tickMargin={9}
              />
              <Tooltip
                cursor={{ stroke: '#a2aeb9', strokeDasharray: '4 3' }}
                contentStyle={{
                  borderRadius: 10,
                  fontSize: 12,
                  borderColor: '#e1e6e9',
                  boxShadow: '0 6px 20px #10182812',
                }}
                labelFormatter={(label) =>
                  bin(String(label)).day + ' · ' + bin(String(label)).time + ' IST'
                }
              />
              {chart.map((t) => (
                <Area
                  dataKey={t.key}
                  name={t.label}
                  key={t.key}
                  type="monotone"
                  stroke={t.color}
                  strokeWidth={2.35}
                  fill={'url(#fill-' + t.key + ')'}
                  dot={history.length < 2 ? { r: 3 } : false}
                  activeDot={{ r: 4 }}
                  isAnimationActive={false}
                />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  )
}
function Breakdown({ stats, filters }: { stats: Snapshot; filters: Record<string, string> }) {
  const [active, focus] = useState(-1)
  let start = 0
  const split = stats.reasons
  const item = split[active]
  return (
    <section className="card breakdown">
      <div className="card-head">
        <div className="inline-title">
          <h2>Failure reasons</h2>
          <Help>
            Original courier reports, grouped by reason. Select a reason to inspect the shipments.
          </Help>
        </div>
      </div>
      {!stats.total ? (
        <Empty title="No matching reports" />
      ) : (
        <div className="donut-group">
          <div className="donut">
            <svg viewBox="0 0 160 160" role="img" aria-label="Reports by reason">
              {split.map((r, i) => {
                const arc = (100 * r.count) / stats.total
                const offset = start
                start += arc
                return (
                  <circle
                    key={r.reason}
                    cx="80"
                    cy="80"
                    r={active === i ? 65 : 64}
                    pathLength="100"
                    fill="none"
                    strokeWidth={active === i ? 24 : 21}
                    stroke={palette[r.reason]}
                    strokeDasharray={Math.max(0.08, arc - (split.length === 1 ? 0 : 0.72)) + ' 100'}
                    strokeDashoffset={-offset}
                    transform="rotate(-90 80 80)"
                    opacity={active < 0 || active === i ? 1 : 0.42}
                    onMouseEnter={() => focus(i)}
                    onMouseLeave={() => focus(-1)}
                    onClick={() => go(query('/shipments', { ...filters, reason: r.reason }))}
                  />
                )
              })}
            </svg>
            <div>
              <strong>{count(item?.count ?? stats.total)}</strong>
              <span>
                {item ? ((item.count * 100) / stats.total).toFixed(1) + '%' : 'Total NDRs'}
              </span>
            </div>
          </div>
          <div className="reason-list">
            {split.map((r, i) => (
              <button
                key={r.reason}
                onFocus={() => focus(i)}
                onBlur={() => focus(-1)}
                onMouseEnter={() => focus(i)}
                onMouseLeave={() => focus(-1)}
                onClick={() => go(query('/shipments', { ...filters, reason: r.reason }))}
                title={count(r.count) + ' reports'}
              >
                <i style={{ backgroundColor: palette[r.reason] }} />
                <span>{reasons[r.reason]}</span>
                <b>{((100 * r.count) / stats.total).toFixed(1)}%</b>
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

export function Overview({ profile, start }: PageProps) {
  const url = useLocation()
  const brand = url.searchParams.get('brand') || ''
  const days = url.searchParams.get('days') || '0'
  const filters = { brand, days }
  const update = (next: Partial<typeof filters>) => go(query('/', { ...filters, ...next }), true)
  const [explain, show] = useState(false)
  const stats = useMetrics(filters)
  const attention = useList({ ...filters, limit: 6, phase: 'attention', sort: 'priority' })
  const data = stats.data
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p className="score-intro">
            <span>Delivery recovery across {brand || 'all brands'}</span>
            {data && (
              <button onClick={() => show(true)}>
                Pilot scorecard <ChevronRight size={14} />
              </button>
            )}
          </p>
        </div>
        <div className="controls">
          <Picker
            label="Filter by brand"
            icon={<Store />}
            value={brand}
            onChange={(v) => update({ brand: v })}
            options={[
              { value: '', label: 'All brands' },
              ...Object.keys(profile.policies).map((b) => ({ label: b, value: b })),
            ]}
          />
          <Picker
            label="Report period"
            icon={<CalendarDays />}
            options={periods}
            value={days}
            onChange={(v) => update({ days: v })}
          />
          <Button variant="primary" onClick={start}>
            <MessageSquarePlus />
            Try a rescue
          </Button>
        </div>
      </div>
      {stats.isError && !data ? (
        <Failed retry={stats.refetch} />
      ) : !data ? (
        <div className="route-skeleton">
          <i />
          <i />
          <i />
          <i />
        </div>
      ) : (
        <>
          {explain && (
            <Scorecard
              data={data}
              filters={filters}
              period={periods.find((p) => p.value === days)?.label || 'All time'}
              close={() => show(false)}
            />
          )}
          <Indicators stats={data} filters={filters} />
          <div className="charts">
            <Volume stats={data} hourly={days === '1'} />
            <Breakdown stats={data} filters={filters} />
          </div>
          <section className="card attention">
            <div className="card-head">
              <div className="inline-title">
                <h2>Needs attention</h2>
                <span className="count-pill">{count(data.urgent)}</span>
                {data.urgent > 0 && (
                  <span className="attention-replies">
                    {count(data.repliedHandoffs)} with replies
                  </span>
                )}
              </div>
              <Button
                variant="link"
                onClick={() => go(query('/inbox', { ...filters, phase: 'attention' }))}
              >
                View inbox <ArrowRight />
              </Button>
            </div>
            {attention.isError ? (
              <Failed retry={attention.refetch} />
            ) : !attention.data ? (
              <Loading />
            ) : !attention.data.items.length ? (
              <Empty
                title="No unassigned handoffs"
                body="New requests for a person will appear here."
              />
            ) : (
              <div className="scroll-table">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>AWB</th>
                      <th>Brand</th>
                      <th>Issue</th>
                      <th>Response</th>
                      <th>Language</th>
                      <th>Last activity</th>
                      <th>
                        <span className="sr-only">Review</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {attention.data.items.map((item) => (
                      <tr key={item.id} onClick={() => openCase(item)}>
                        <td>
                          <button
                            className="person"
                            onClick={(e) => {
                              e.stopPropagation()
                              openCase(item)
                            }}
                          >
                            <Avatar name={item.name} />
                            {item.name}
                          </button>
                        </td>
                        <td className="mono">{item.awb}</td>
                        <td>{item.brand}</td>
                        <td>
                          {reasons[item.reason]}
                          {item.disputed ? ' · Disputed' : ''}
                        </td>
                        <td>
                          <span className={cn('reason-label', item.replied ? 'orange' : 'gray')}>
                            {item.replied ? 'Replied' : 'No reply'}
                          </span>
                        </td>
                        <td>{languages[item.lang]}</td>
                        <td className="muted">{ago(item.touched)}</td>
                        <td>
                          <ChevronRight size={16} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <div className="footnote">
            Sandbox activity · Test shipments and simulated replies · Times in IST
            {data.privateCount > 0 ? (
              <p>
                Workspace totals include {count(data.privateCount)} private{' '}
                {data.privateCount === 1 ? 'case' : 'cases'} from other sessions. Lists show cases
                you can access.
              </p>
            ) : null}
          </div>
        </>
      )}
    </>
  )
}
