import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Check, FastForward, RotateCcw, Minus } from 'lucide-react'
import type { ChatState, TrialState } from '../../shared/console'
import { reasons, type Policy, type Reason } from '../../shared/domain'
import type { Lang } from '../../shared/language'
import { cache, chatPath, notifyError, request, RequestError } from '../api'
import { Button, Empty, Loading, Modal } from '../components/ui'
import { humanize, nativeNames, outcomeNames, phaseNames, time } from '../format'
import { useMedia } from '../useMedia'
import { Room } from './Customer'

export type Scenario = { brand: string; policy: Policy; reason: Reason; language?: Lang }
const actionLabels = [
  ['reattempt', 'Reschedule'],
  ['address', 'Address correction'],
  ['payment-mode', 'Switch to prepaid'],
  ['rto', 'Return to origin'],
] as const

function Details({ chat, trial }: { chat: ChatState; trial: TrialState }) {
  return (
    <div className="test-details">
      <dl>
        <div>
          <dt>Opening tone</dt>
          <dd>{humanize(trial.tone)}</dd>
        </div>
        <div>
          <dt>Default language</dt>
          <dd>{nativeNames[chat.languages[0]!]}</dd>
        </div>
        <div>
          <dt>Reminder</dt>
          <dd>{trial.remindAfter} min</dd>
        </div>
        <div>
          <dt>Handoff</dt>
          <dd>{trial.escalateAfter} min</dd>
        </div>
      </dl>
      <ul aria-label="Actions in this test">
        {actionLabels.map(([kind, name]) => {
          const enabled = chat.allowed.includes(kind)
          return (
            <li key={kind}>
              <span>{name}</span>
              <span>
                {enabled ? <Check /> : <Minus />}
                {enabled ? 'On' : 'Off'}
              </span>
            </li>
          )
        })}
      </ul>
      <p>
        Only this session can open the test. It expires at {time(trial.expires)} IST. Shared
        settings, reports and the inbox stay unchanged.
      </p>
    </div>
  )
}

function receiptLabel(receipt: TrialState['receipts'][number]) {
  if (receipt.status === 'verified') return outcomeNames[receipt.kind] + ' · Verified'
  if (receipt.status === 'blocked') return 'Sandbox change blocked'
  if (receipt.status === 'cancelled') return 'Change cancelled'
  return 'Checking with the sandbox…'
}

function Controls({
  chat,
  busy,
  restart,
}: {
  chat: ChatState
  busy: boolean
  restart: () => void
}) {
  const compact = useMedia('(max-width: 740px)')
  const [details, show] = useState(false)
  const [advancing, update] = useState(false)
  const trial = chat.trial
  if (!trial) return null
  const waiting = chat.phase === 'waiting' && !trial.replied
  const next = trial.reminded ? 'handoff' : 'reminder'
  const minutes = trial.reminded ? trial.escalateAfter : trial.remindAfter
  const status =
    chat.phase === 'human'
      ? 'Handed off'
      : waiting && trial.reminded
        ? 'Reminder sent'
        : phaseNames[chat.phase]

  async function advance() {
    if (advancing || busy || !waiting) return
    const path = chatPath(chat.id, true)
    update(true)
    try {
      const current = await request<ChatState>(path + '/advance', { version: chat.version })
      await cache.cancelQueries({ queryKey: [path] })
      cache.setQueryData<ChatState>([path], (previous) =>
        previous && previous.version > current.version ? previous : current,
      )
    } catch (e) {
      await cache.invalidateQueries({ queryKey: [path] })
      notifyError(e)
    } finally {
      update(false)
    }
  }

  return (
    <aside className="test-controls" aria-label="Test results">
      <div className="test-outcome" role="status" aria-atomic="true">
        <h3>{status}</h3>
        {trial.handoff === 'action' && <p>This brand has that action turned off.</p>}
        {trial.handoff === 'language' && <p>This language is turned off.</p>}
        {chat.phase === 'human' && !trial.replied && (
          <p>No reply after {trial.escalateAfter} min.</p>
        )}
        {trial.receipts.length ? (
          trial.receipts.map((r, i) => <p key={i}>{receiptLabel(r)}</p>)
        ) : (
          <p>No shipment changes</p>
        )}
      </div>
      {compact && (
        <Button variant="link" size="sm" onClick={() => show(true)}>
          Details
        </Button>
      )}
      {waiting && (
        <div className="test-clock">
          <p>See what happens if the customer doesn’t reply.</p>
          <Button size="sm" onClick={advance} busy={advancing} disabled={busy}>
            {!advancing && <FastForward />}Skip to {next} · {minutes} min
          </Button>
        </div>
      )}
      {!compact && <Details chat={chat} trial={trial} />}
      <Button size="sm" className="test-restart" onClick={restart} disabled={busy || advancing}>
        <RotateCcw />
        New test
      </Button>
      {compact && details && (
        <Modal
          open
          title="Test details"
          subtitle={chat.brand}
          className="test-sheet"
          onClose={() => show(false)}
        >
          <Details chat={chat} trial={trial} />
        </Modal>
      )}
    </aside>
  )
}

function StartError({ error, retry }: { error: Error; retry: () => void }) {
  const limited = error instanceof RequestError && error.status === 429
  const [wait, set] = useState(limited ? error.retrySeconds || 60 : 0)
  useEffect(() => {
    if (!wait) return
    const timer = window.setTimeout(() => set(wait - 1), 1000)
    return () => window.clearTimeout(timer)
  }, [wait])
  return (
    <Empty
      title="Couldn’t open the test"
      body={
        limited
          ? 'The sandbox is busy. Keep your draft and try again shortly.'
          : error instanceof RequestError
            ? error.message
            : 'Check your connection and try again. Your draft is still here.'
      }
      action={
        <Button size="sm" onClick={retry} disabled={!!wait}>
          {wait ? `Retry in ${wait}s` : 'Retry'}
        </Button>
      }
    />
  )
}

export default function BrandTest({ scenario, close }: { scenario: Scenario; close: () => void }) {
  const [nonce, set] = useState(() => crypto.randomUUID())
  // Only the launch button and New test allocate a new shipment. Focus,
  // connection retries and reads of an existing chat reuse the same nonce.
  const test = useQuery({
    queryKey: ['start-brand-test', nonce],
    queryFn: () => request<{ id: string }>('/desk/trials', { ...scenario, nonce }),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  return (
    <Modal
      open
      onClose={close}
      title={'Private test · ' + scenario.brand}
      subtitle={reasons[scenario.reason] + ' · Use fictional details only'}
      className="brand-test"
    >
      <div className="test-body">
        {test.data ? (
          <Room
            id={test.data.id}
            key={test.data.id}
            testPanel={(chat, busy) => (
              <Controls chat={chat} busy={busy} restart={() => set(crypto.randomUUID())} />
            )}
          />
        ) : test.isError ? (
          <StartError key={test.errorUpdatedAt} error={test.error} retry={() => test.refetch()} />
        ) : (
          <Loading label="Opening a fresh sandbox shipment…" />
        )}
      </div>
    </Modal>
  )
}
