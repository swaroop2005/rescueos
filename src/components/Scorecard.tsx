import { ArrowUpRight, Clock3, PackageCheck, Signal } from 'lucide-react'
import type { Snapshot } from '../../shared/console'
import { go, query } from '../api'
import { count, duration, outcomeNames, percentage } from '../format'
import { Button, Modal } from './ui'

const fraction = (n: number, d: number) => (d ? percentage((n / d) * 100) : '—')
type Props = {
  data: Snapshot
  filters: { brand: string; days: string }
  period: string
  close: () => void
}
export function Scorecard({ data: s, filters, period, close }: Props) {
  const observed = s.contacted - s.backlog
  const per = s.positive ? s.cost / s.positive : null
  return (
    <Modal
      open
      onClose={close}
      title="Pilot scorecard"
      className="scorecard"
      subtitle={
        (filters.brand || 'All brands') +
        ' · ' +
        period +
        ' · ' +
        count(s.total) +
        ' sandbox reports'
      }
    >
      <div className="modal-content">
        <section>
          <h3>
            <Clock3 />
            Outreach and resolution
          </h3>
          <dl className="pair-list">
            <div>
              <dt>Opened within 30 min of a new failure</dt>
              <dd>{observed ? count(s.onTime) + ' / ' + count(observed) : 'No new reports'}</dd>
            </div>
            <div>
              <dt>Customers who replied</dt>
              <dd>
                {count(s.replied)} of {count(s.contacted)} · {fraction(s.replied, s.contacted)}
              </dd>
            </div>
            <div>
              <dt>Median from failure · target under 2h</dt>
              <dd>{duration(s.median)}</dd>
            </div>
            <div>
              <dt>Median from opening chat</dt>
              <dd>{duration(s.deskMedian)}</dd>
            </div>
            <div>
              <dt>Oldest unresolved failure</dt>
              <dd>{duration(s.oldest)}</dd>
            </div>
          </dl>
          <p>
            {count(s.backlog)} of {count(s.contacted)} contacted reports predate the pilot. These
            count toward the failure-to-resolution median and are excluded from the new failure
            outreach target.
          </p>
        </section>
        <section>
          <h3>
            <PackageCheck />
            Transport writes
          </h3>
          <div className="score-actions">
            {(
              [
                ['Verified', s.verifiedActions],
                ['Verifying', s.verifying],
                ['Blocked', s.blocked],
              ] as const
            ).map(([label, n]) => (
              <div key={label}>
                <span>{label}</span>
                <b>{count(n)}</b>
              </div>
            ))}
          </div>
          <dl className="pair-list">
            {s.outcomes
              .filter((o) => o.outcome !== 'suppressed')
              .map((o) => (
                <div key={o.outcome}>
                  <dt>{outcomeNames[o.outcome] ?? o.outcome}</dt>
                  <dd>{count(o.count)}</dd>
                </div>
              ))}
            <div>
              <dt>Est. AI cost per recovery</dt>
              <dd>{per === null ? '—' : '₹' + per.toFixed(4)}</dd>
            </div>
          </dl>
          <p>
            {count(s.positive)} unique shipments ended with a verified reattempt, address fix or
            prepaid request. One shipment may have multiple writes. The demo runs on free plans.
            Estimates exclude labour and messaging.
          </p>
        </section>
        <section>
          <h3>
            <Signal />
            Follow-up
          </h3>
          <dl className="pair-list">
            <div>
              <dt>Reminders sent</dt>
              <dd>{count(s.reminders)}</dd>
            </div>
            <div>
              <dt>Disputed courier reports in this view</dt>
              <dd>
                {s.disputes ? (
                  <Button
                    variant="link"
                    onClick={() => go(query('/shipments', { ...filters, phase: 'disputed' }))}
                  >
                    Review {count(s.disputes)} <ArrowUpRight />
                  </Button>
                ) : (
                  '0'
                )}
              </dd>
            </div>
            <div>
              <dt>Waiting for an operator in this view</dt>
              <dd>
                {count(s.repliedHandoffs)} replied · {count(s.silence)} silent
              </dd>
            </div>
          </dl>
          <p>
            Four-week goals are over 70% delivery on reattempt and under 24% returns. Neither is
            measurable here. We need completed delivery scans and a comparable COD shipment cohort.
          </p>
        </section>
        <Button
          variant="primary"
          onClick={() => go(query('/inbox', { ...filters, phase: 'attention' }))}
        >
          Review handoffs <ArrowUpRight />
        </Button>
      </div>
    </Modal>
  )
}
