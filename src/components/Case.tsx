import { guidance } from '../../shared/review'
import { useEffect, useState } from 'react'
import {
  CheckCheck,
  Clock3,
  ChevronDown,
  Headset,
  ReceiptText,
  ShieldCheck,
  Check,
  Copy as CopyIcon,
} from 'lucide-react'
import {
  stamp,
  time,
  dayLabel,
  languages,
  money,
  outcomeNames,
  humanize,
  duration,
} from '../format'
import { cn, Avatar, Tip, Tag } from './ui'
import type { Conversation, Message, Receipt } from '../../shared/console'
import { reasons } from '../../shared/domain'

export function Copy({ text, label = 'Copy tracking number' }: { text: string; label?: string }) {
  const [status, set] = useState('')
  useEffect(() => {
    if (!status) return
    const timer = window.setTimeout(() => set(''), 2100)
    return () => window.clearTimeout(timer)
  }, [status])
  return (
    <Tip text={status || label}>
      <button
        type="button"
        className="copy-control"
        aria-label={status || label}
        data-copied={status === 'Copied to clipboard' || undefined}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text)
            set('Copied to clipboard')
          } catch {
            set('Select the text to copy it.')
          }
        }}
      >
        {status === 'Copied to clipboard' ? <Check size={14} /> : <CopyIcon size={14} />}
        <span className="sr-only" role="status">
          {status}
        </span>
      </button>
    </Tip>
  )
}
export function ChatLog({
  messages,
  customer = false,
  typing = false,
  pending,
}: {
  messages: Message[]
  customer?: boolean
  typing?: boolean
  pending?: string
}) {
  return (
    <div
      className={cn('chat-log', customer && 'customer-log')}
      role="log"
      aria-live="polite"
      aria-relevant="additions"
      aria-label="Messages"
    >
      {messages.map((m, i) => {
        const self = customer ? m.sender === 'customer' : m.sender !== 'customer'
        const previous = messages[i - 1]
        const day = dayLabel(m.at)
        const name =
          m.sender === 'customer'
            ? 'Customer'
            : m.sender === 'operator'
              ? 'Operator'
              : m.sender === 'system'
                ? 'System'
                : 'AI assistant'
        return (
          <div key={m.id}>
            {(!previous || dayLabel(previous.at) !== day) && (
              <div className="date-line">
                <span>{day}</span>
              </div>
            )}
            <div className={cn('bubble-wrap', self && 'mine', m.sender === 'operator' && 'staff')}>
              <div className="bubble">
                {!customer && <strong>{name}</strong>}
                {customer && !self && m.sender === 'operator' && (
                  <strong>
                    <Headset /> Operator
                  </strong>
                )}
                <p dir="auto">{m.text}</p>
                <div className="bubble-meta">
                  <time dateTime={m.at} title={stamp(m.at) + ' IST'}>
                    {time(m.at)}
                  </time>
                  {self &&
                    customer &&
                    (m.id === pending ? (
                      <Clock3 aria-label="Sending" />
                    ) : (
                      <CheckCheck aria-label="Sent" />
                    ))}
                </div>
              </div>
            </div>
          </div>
        )
      })}
      {typing && (
        <div className="typing-bubble" role="status" aria-label="Checking your request">
          <i />
          <i />
          <i />
        </div>
      )}
    </div>
  )
}
function Proof({ op, c }: { op: Receipt; c: Conversation }) {
  const [expanded, set] = useState(false)
  const approval = c.messages.find((m) => m.id === op.approval)
  const good = op.status === 'verified'
  const index = approval ? c.messages.indexOf(approval) : -1
  const proposal =
    index > 0 && op.kind !== 'opt-out'
      ? c.messages.slice(0, index).findLast((m) => m.sender === 'agent')
      : undefined
  const elapsed = op.verified ? (Date.parse(op.verified) - Date.parse(op.created)) / 1000 : null
  const estimated = c.ai.reduce((total, x) => total + x.cost, 0)
  return (
    <div className={cn('proof', !good && 'proof-pending')}>
      <div>
        <ReceiptText size={16} />
        <b>{good ? 'Verified receipt' : humanize(op.status) + ' write'}</b>
      </div>
      <strong>{good ? outcomeNames[op.kind] : humanize(op.kind)}</strong>
      <p>{op.summary}</p>
      {!good && (
        <p className="mt-2">
          {op.kind === 'opt-out' && 'Messages are stopped here. '}
          {op.status === 'blocked'
            ? 'Automatic checks stopped. Compare the approved request with the TMS timeline before acting.'
            : op.status === 'cancelled'
              ? 'No more attempts. Check for any earlier changes in the TMS.'
              : 'Awaiting TMS confirmation. Please don’t submit this request again.'}
        </p>
      )}
      <button onClick={() => set(!expanded)} aria-expanded={expanded}>
        {expanded ? 'Hide details' : 'View evidence'}
        <ChevronDown className={cn(expanded && 'flipped')} />
      </button>
      {expanded && (
        <dl>
          {proposal && (
            <>
              <dt>Proposal shown to customer</dt>
              <dd className="approved-copy">
                {op.kind === 'address' ? op.summary : proposal.text}
              </dd>
            </>
          )}
          <dt>{op.kind === 'opt-out' ? 'Customer instruction' : 'Customer confirmation'}</dt>
          <dd>{approval ? '“' + approval.text + '”' : 'Message ' + op.approval}</dd>
          <dt>TMS event</dt>
          <dd>{op.event ? humanize(op.event) : op.error ? humanize(op.error) : 'Verifying'}</dd>
          {op.eventCount != null && (
            <>
              <dt>Matching event type in TMS timeline</dt>
              <dd>
                {op.eventCount} {op.eventCount === 1 ? 'entry' : 'entries'}
                {op.eventAt ? ' · ' + stamp(op.eventAt) + ' IST' : ''}
              </dd>
            </>
          )}
          <dt>{good ? 'Verified' : 'Requested'} at</dt>
          <dd>{stamp(op.verified ?? op.created)} IST</dd>
          {op.status === 'pending' && op.nextTry && (
            <>
              <dt>Next check eligible from</dt>
              <dd>{stamp(op.nextTry)} IST</dd>
            </>
          )}
          <dt>Verification time · worker attempts</dt>
          <dd>
            {elapsed === null
              ? op.status === 'blocked' || op.status === 'cancelled'
                ? 'Stopped'
                : 'Pending'
              : elapsed < 1
                ? 'Under 1s'
                : duration(elapsed)}{' '}
            · {op.attempts}
          </dd>
          <dt>Est. AI cost for this chat</dt>
          <dd>₹{estimated.toFixed(4)}</dd>
          <dt>Operation ID</dt>
          <dd className="mono">
            {op.id.slice(0, 12)}… <Copy text={op.id} label="Copy operation ID" />
          </dd>
        </dl>
      )}
    </div>
  )
}
function History({ c }: { c: Conversation }) {
  return (
    <ol className="journal">
      {c.timeline.map((r, i) => (
        <li key={i}>
          <span
            className={cn(
              r.actor === 'TMS' && 'official',
              r.actor === 'Customer' && 'client-event',
            )}
          />
          <strong>{r.label}</strong>
          {r.detail ? <p>{humanize(r.detail)}</p> : null}
          <small>
            {r.otherAttempt ? 'Attempt ' + r.otherAttempt + ' · ' : ''}
            {r.actor} · <time dateTime={r.at}>{stamp(r.at)} IST</time>
          </small>
        </li>
      ))}
    </ol>
  )
}
export function CaseDetails({ c, drawer = false }: { c: Conversation; drawer?: boolean }) {
  const [tab, setTab] = useState<'Details' | 'Timeline'>(drawer ? 'Timeline' : 'Details')
  const x = c.item
  const reason = x.phase === 'human' && !c.manualOnly ? guidance(c.timeline) : undefined
  const aiTotal = c.ai.reduce((v, t) => v + t.cost, 0)
  return (
    <>
      {drawer && (
        <div className="drawer-ident">
          <Avatar name={x.name} />
          <div>
            <strong>{x.name}</strong>
            <p>
              {x.brand} · {x.city}
            </p>
          </div>
          <Tag item={x} />
        </div>
      )}
      <div className="detail-tabs">
        {(['Details', 'Timeline'] as const).map((v) => (
          <button key={v} onClick={() => setTab(v)} aria-pressed={tab === v}>
            {v}
            {v === 'Timeline' && <small>{c.timeline.length}</small>}
          </button>
        ))}
      </div>
      <div
        className="detail-scroll"
        key={tab}
        role="region"
        aria-label="Shipment record"
        tabIndex={0}
      >
        {c.receipts.map((r) => (
          <Proof key={r.id} op={r} c={c} />
        ))}
        {tab === 'Timeline' ? (
          <History c={c} />
        ) : (
          <>
            {reason && (
              <div className="pending manual">
                <strong>{reason.label}</strong>
                <p>{reason.advice}</p>
              </div>
            )}
            {x.disputed && (
              <div className="pending manual">
                <strong>Customer disputes the report</strong>
                <p>
                  Review the original remark and the customer’s message before deciding. Both
                  accounts are unverified.
                </p>
              </div>
            )}
            {c.manualOnly && x.phase === 'human' && (
              <div className="pending manual">
                <strong>Manual review required</strong>
                <p>
                  Check the latest report and verified actions. Keep automatic booking paused until
                  the desk has reviewed the shipment with the courier.
                </p>
              </div>
            )}
            {c.pending && (
              <div className="pending">
                <strong>Awaiting confirmation</strong>
                <p>{c.pending}</p>
              </div>
            )}
            <div className="info-section">
              <h3>Shipment</h3>
              <dl className="pair-list">
                <div>
                  <dt>AWB</dt>
                  <dd className="mono">
                    {x.awb} <Copy text={x.awb} />
                  </dd>
                </div>
                <div>
                  <dt>Brand</dt>
                  <dd>{x.brand}</dd>
                </div>
                <div>
                  <dt>City</dt>
                  <dd>{x.city}</dd>
                </div>
                <div>
                  <dt>Amount</dt>
                  <dd>{money(x.amount)}</dd>
                </div>
                <div>
                  <dt>Payment</dt>
                  <dd>{c.mode === 'COD' ? 'COD' : humanize(c.mode)}</dd>
                </div>
                <div>
                  <dt>Status in TMS</dt>
                  <dd>{x.status === 'NDR' ? 'NDR' : humanize(x.status)}</dd>
                </div>
              </dl>
            </div>
            <div className="info-section">
              <h3>Failed delivery</h3>
              <strong>{reasons[x.reason]}</strong>
              <p className="muted">
                Attempt {x.attempt} · {stamp(x.failed)}
              </p>
              <blockquote>
                “{c.remark}”<span>Courier report · unverified</span>
              </blockquote>
            </div>
            <div className="info-section">
              <h3>Conversation</h3>
              <dl className="pair-list">
                <div>
                  <dt>Language</dt>
                  <dd>{languages[x.lang]}</dd>
                </div>
                <div>
                  <dt>Opened</dt>
                  <dd>{stamp(x.opened)}</dd>
                </div>
                <div>
                  <dt>Reminder</dt>
                  <dd>{c.reminder ? stamp(c.reminder) : 'None sent'}</dd>
                </div>
                <div>
                  <dt>Handling</dt>
                  <dd>
                    {x.owner
                      ? 'Operator'
                      : x.phase === 'human'
                        ? 'Desk queue'
                        : x.phase === 'waiting' || x.phase === 'active' || x.phase === 'review'
                          ? 'Assistant'
                          : x.phase === 'syncing'
                            ? 'Checking with TMS'
                            : 'Complete'}
                  </dd>
                </div>
                {x.outcome && (
                  <div>
                    <dt>Outcome</dt>
                    <dd>{outcomeNames[x.outcome]}</dd>
                  </div>
                )}
                {c.ai.length > 0 && (
                  <>
                    <div>
                      <dt>Model</dt>
                      <dd>
                        {c.ai.map((i) => (i.model.includes('qwen') ? 'Qwen' : 'Gemma')).join(' + ')}
                      </dd>
                    </div>
                    <div>
                      <dt>Est. inference</dt>
                      <dd>₹{aiTotal.toFixed(4)}</dd>
                    </div>
                  </>
                )}
              </dl>
            </div>
            <p className="minor-note">
              <ShieldCheck size={15} />
              The name shown here is a demo alias.
            </p>
          </>
        )}
      </div>
    </>
  )
}
