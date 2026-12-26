import { useState } from 'react'
import { ArrowRight, CalendarDays, ChevronRight, MessageCirclePlus, Store } from 'lucide-react'
import { Button, Picker, Help, Empty, Failed, Loading } from '../components/ui'
import { useList, useMetrics, go, openCase, query, useLocation } from '../api'
import { ago, count, duration, languages, percentage, stamp } from '../format'
import type { PageProps } from '../Desk'
import { reasons } from '../../shared/domain'
import type { Snapshot } from '../../shared/console'
import { Scorecard } from '../components/Scorecard'
import { Activity } from '../components/Activity'
import '../overview.css'

import { periods } from '../shipmentViews'
type Filters = { brand: string; days: string }
type DataProps = { stats: Snapshot; filters: Filters }

function Indicators({ stats, filters }: DataProps) {
  const metrics = [
    {
      label: 'Contacted',
      value: count(stats.contacted),
      sub:
        count(stats.replied) + (stats.replied === 1 ? ' customer replied' : ' customers replied'),
      tip: 'An opening message was made available in web chat. Reply count tracks actual customer responses.',
      phase: 'contacted',
    },
    {
      label: 'Resolved',
      value: count(stats.resolved),
      sub: count(stats.open) + ' still open',
      tip: 'Cases with a final disposition, including returns, polite closures and acknowledged opt-outs.',
      phase: 'terminal',
    },
    {
      label: 'Rescue rate',
      value: percentage(stats.rate),
      sub:
        count(stats.positive) +
        (stats.positive === 1 ? ' verified recovery' : ' verified recoveries'),
      tip: 'Unique shipments with a verified reattempt, address fix or prepaid request divided by contacted shipments. Confirmed delivery requires a courier scan.',
      phase: 'rescued',
    },
    {
      label: 'Median resolution',
      value: duration(stats.median),
      sub:
        stats.deskMedian == null
          ? 'No resolutions'
          : duration(stats.deskMedian) + ' from first message',
      tip: 'Median time from failed delivery to resolution. The smaller figure starts at the first message, excluding delays before outreach.',
      phase: 'terminal',
    },
  ]
  return (
    <div className="indicators">
      {metrics.map(({ label, value, sub, tip, phase }) => (
        <section key={label} className="stat">
          <div className="stat-head">
            <h2>{label}</h2>
            <Help>{tip}</Help>
          </div>
          <button
            onClick={() => go(query('/shipments', { ...filters, phase }))}
            className="stat-body"
          >
            <span className="sr-only">View {label} shipments </span>
            <strong>
              {value}
              <ArrowRight size={17} />
            </strong>
            <small>{sub}</small>
          </button>
        </section>
      ))}
    </div>
  )
}

function Breakdown({ stats, filters }: DataProps) {
  const peak = Math.max(1, ...stats.reasons.map((r) => r.count))
  return (
    <section className="breakdown">
      <div className="section-title">
        <div className="inline-title">
          <h2>Failure reasons</h2>
          <Help>Original courier reports by reason. Select a reason to see its shipments.</Help>
        </div>
        <span className="muted">
          {count(stats.total)} {stats.total === 1 ? 'report' : 'reports'}
        </span>
      </div>
      {!stats.total ? (
        <Empty title="No matching reports" />
      ) : (
        <div className="reason-list">
          {stats.reasons.map((r) => (
            <button
              key={r.reason}
              onClick={() => go(query('/shipments', { ...filters, reason: r.reason }))}
            >
              <span>{reasons[r.reason]}</span>
              <span aria-hidden>
                <i style={{ width: (100 * r.count) / peak + '%' }} />
              </span>
              <b>{count(r.count)}</b>
              <span>{percentage((100 * r.count) / stats.total)}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

function Attention({ stats, filters }: DataProps) {
  const [selection, select] = useState<string>()
  const views = [
    { phase: 'engaged', label: 'Replied', total: stats.repliedHandoffs },
    { phase: 'silent', label: 'No reply', total: stats.silence },
    { phase: 'attention', label: 'All', total: stats.urgent },
  ]
  const phase = selection ?? (stats.repliedHandoffs ? 'engaged' : 'attention')
  // The default queue and the notification menu share one request.
  const data = useList(
    {
      phase,
      limit: 6,
      sort: 'priority',
      brand: filters.brand,
      days: filters.days === '0' ? '' : filters.days,
    },
    45,
  )
  const items = data.data?.items
  return (
    <section className="attention">
      <div className="section-title">
        <h2>Needs attention</h2>
        <Button variant="link" onClick={() => go(query('/inbox', { ...filters, phase }))}>
          Open inbox <ArrowRight />
        </Button>
      </div>
      <div className="queue-views" role="group" aria-label="Filter handoffs">
        {views.map((v) => (
          <button key={v.phase} aria-pressed={v.phase === phase} onClick={() => select(v.phase)}>
            {v.label} <small>{count(v.total)}</small>
          </button>
        ))}
      </div>
      {data.isError ? (
        <Failed retry={data.refetch} />
      ) : !items ? (
        <Loading label="Loading handoffs…" />
      ) : !items.length ? (
        <Empty
          title={
            phase === 'engaged'
              ? 'No replies waiting'
              : phase === 'silent'
                ? 'No silent handoffs'
                : 'All caught up'
          }
          body={
            stats.urgent
              ? 'Select another view to see the remaining cases.'
              : 'New requests for an operator will appear here.'
          }
          action={
            stats.urgent > 0 && <Button onClick={() => select('attention')}>All handoffs</Button>
          }
        />
      ) : (
        <table className="data-table handoffs">
          <thead>
            <tr>
              <th scope="col">Customer</th>
              <th scope="col">Shipment</th>
              <th scope="col">Issue</th>
              {phase === 'attention' && <th scope="col">Response</th>}
              <th scope="col">Last activity</th>
              <th scope="col">
                <span className="sr-only">Review</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} onClick={() => openCase(item)}>
                <td>
                  <button
                    className="person"
                    onClick={(e) => {
                      e.stopPropagation()
                      openCase(item)
                    }}
                  >
                    <span>
                      {item.name}
                      <small>{languages[item.lang]}</small>
                      <span className="sr-only"> · Open {item.awb}</span>
                    </span>
                  </button>
                </td>
                <td>
                  {item.brand}
                  <small>{item.awb}</small>
                </td>
                <td>
                  {item.disputed ? 'Disputed report' : reasons[item.reason]}
                  {item.disputed && <small>{reasons[item.reason]}</small>}
                </td>
                {phase === 'attention' && (
                  <td className="response">{item.replied ? 'Replied' : 'No reply'}</td>
                )}
                <td className="activity">
                  <time title={stamp(item.touched) + ' IST'} dateTime={item.touched}>
                    {ago(item.touched)}
                  </time>
                </td>
                <td>
                  <ChevronRight size={16} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  )
}

export function Overview({ profile, start }: PageProps) {
  const url = useLocation()
  const brand = url.searchParams.get('brand') || ''
  const days = url.searchParams.get('days') || '0'
  const filters = { brand, days }
  const update = (next: Partial<Filters>) => go(query('/', { ...filters, ...next }), true)
  const [explain, show] = useState(false)
  const stats = useMetrics(filters)
  const data = stats.data
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Delivery overview</h1>
          <p className="score-intro">
            <span>
              {import.meta.env.DEV && import.meta.env.VITE_SIMULATION === 'true'
                ? 'Local rehearsal'
                : 'Dellivery sandbox'}
            </span>
            <button disabled={!data} onClick={() => show(true)}>
              Pilot scorecard <ChevronRight size={14} />
            </button>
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
            <MessageCirclePlus /> Try a rescue
          </Button>
        </div>
      </div>
      {stats.isError && !data ? (
        <Failed retry={stats.refetch} />
      ) : !data ? (
        <div className="route-skeleton" aria-label="Loading overview">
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
          <div className="overview-main">
            <Attention stats={data} filters={filters} />
            <div className="analysis">
              <Activity stats={data} hourly={days === '1'} />
              <Breakdown stats={data} filters={filters} />
            </div>
          </div>
          <div className="footnote">
            Test shipments and simulated replies · All times in IST
            {data.privateCount > 0 && (
              <p>
                Workspace totals include {count(data.privateCount)} private{' '}
                {data.privateCount === 1 ? 'case' : 'cases'} from other sessions. Lists show cases
                you can access.
              </p>
            )}
          </div>
        </>
      )}
    </>
  )
}
