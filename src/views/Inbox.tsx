import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ClipboardCopy,
  Ellipsis,
  Eye,
  Headphones,
  Info,
  MessageSquarePlus,
  PanelRight,
  RotateCcw,
  Search,
  SendHorizontal,
  ShieldCheck,
  X,
} from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { toast } from 'sonner'
import type { CaseListItem, Conversation } from '../../shared/console'
import type { PageProps } from '../Desk'
import { reasons } from '../../shared/domain'
import { ago, languages, outcomeNames, stamp } from '../format'
import {
  go,
  linkURL,
  notifyError,
  query,
  reloadDesk,
  request,
  RequestError,
  useDetail,
  useList,
  useLocation,
  type LinkReply,
} from '../api'
import {
  Avatar,
  Button,
  cn,
  Empty,
  Failed,
  Loading,
  Modal,
  Pager,
  Picker,
  Tag,
  Tip,
} from '../components/ui'
import { CaseDetails, ChatLog, Copy } from '../components/Case'
import { useMedia } from '../useMedia'

const queueOptions = [
  ['open', 'All open'],
  ['engaged', 'Replied · needs agent'],
  ['silent', 'No reply · needs agent'],
  ['attention', 'Needs attention'],
  ['disputed', 'Disputed reports'],
  ['unverified', 'Unverified writes'],
  ['mine', 'Assigned to me'],
  ['active', 'In progress'],
  ['waiting', 'Awaiting reply'],
  ['resolved', 'Resolved'],
  ['terminal', 'All closed'],
  ['all', 'Every case'],
].map(([value, label]) => ({ value: value!, label: label! }))
function hint(x: CaseListItem) {
  if (x.disputed && x.phase === 'human' && !x.owner) return 'Report disputed · Replied'
  if (x.outcome) return outcomeNames[x.outcome] ?? 'Closed'
  if (x.owner) return x.owner === 'me' ? 'Under your control' : 'With operator'
  if (x.phase === 'human') return x.replied ? 'Needs an operator' : 'No response after reminder'
  if (x.phase === 'review') return 'Waiting for confirmation'
  if (x.phase === 'active') return 'Conversation in progress'
  if (x.phase === 'syncing') return 'Checking the TMS'
  return x.reminded ? 'Reminder sent' : 'Waiting for a reply'
}
// Retain a draft only while the inbox is mounted. Reuse its nonce if the
// operator retries after a connection drops. Never put the text in storage.
type Drafts = Map<string, { text: string; nonce: string }>
function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('.queue-item'))
  const index = buttons.indexOf(event.target as HTMLButtonElement)
  if (index === -1) return
  const targets: Record<string, number> = {
    ArrowDown: index + 1,
    ArrowUp: index - 1,
    Home: 0,
    End: buttons.length - 1,
  }
  if (!Object.hasOwn(targets, event.key)) return
  event.preventDefault()
  buttons[targets[event.key]!]?.focus()
}
function Thread({
  drafts,
  data,
  back,
  showDetails,
  pin,
  preview,
  refresh,
}: {
  drafts: Drafts
  data: Conversation
  back: () => void
  showDetails: () => void
  pin: () => void
  preview: PageProps['preview']
  refresh: () => void
}) {
  const { item: x } = data
  const [reply, setReply] = useState(() => (x.owner === 'me' ? (drafts.get(x.id)?.text ?? '') : ''))
  const [problem, warn] = useState('')
  const [unseen, markUnseen] = useState(false)
  const following = useRef(true)
  function scrollToLatest() {
    const el = scroll.current
    if (el) el.scrollTop = el.scrollHeight
    following.current = true
    markUnseen(false)
  }
  function edit(text: string) {
    setReply(text)
    warn('')
    if (text) drafts.set(x.id, { text, nonce: crypto.randomUUID() })
    else drafts.delete(x.id)
  }
  const [pending, setPending] = useState('')
  const [resolve, confirm] = useState(false)
  const scroll = useRef<HTMLDivElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const terminal = ['resolved', 'closed', 'opted_out'].includes(x.phase)
  const mine = x.owner === 'me'
  const small = useMedia('(max-width:765px)')
  const hideDetails = useMedia('(max-width:1160px)')
  const busy = Boolean(pending)
  const verifying = data.receipts.some((r) => r.status === 'pending' || r.status === 'sending')
  useLayoutEffect(() => {
    if (following.current || data.messages.at(-1)?.sender === 'operator') scrollToLatest()
    else markUnseen(true)
  }, [data.messages.at(-1)?.id])
  useLayoutEffect(() => {
    if (mine && !terminal) {
      // Focus the reply box without moving the queue.
      box.current?.focus({ preventScroll: true })
      if (following.current) scrollToLatest()
    } else if (drafts.has(x.id)) edit('')
  }, [mine, terminal])
  async function act(which: string) {
    if (busy) return
    // The first desktop result is implicitly selected. Pin it before a
    // takeover removes it from the unassigned queue or the team reorders it.
    pin()
    setPending(which)
    warn('')
    try {
      const url = '/desk/cases/' + x.id
      if (which === 'preview' || which === 'copy') {
        const link = await request<LinkReply>(url + '/invite', {})
        if (which === 'copy') {
          try {
            await navigator.clipboard.writeText(linkURL(link))
            toast.success('Private link copied. Use once within 20 minutes.')
          } catch {
            toast.error('Clipboard unavailable. Use Customer view instead.')
          }
        } else preview(link)
      } else {
        await request(url + '/operate', {
          action: which,
          ...(which === 'reply'
            ? { text: reply.trim(), nonce: drafts.get(x.id)?.nonce ?? crypto.randomUUID() }
            : {}),
        })
        if (which === 'reply' || which === 'resolve' || which === 'release') edit('')
        if (which === 'take') toast.success('You’re in control. Automation is paused.')
        if (which === 'release') toast.success('Assistant resumed')
        if (which === 'resolve') toast.success('Case closed by operator')
      }
      confirm(false)
      refresh()
      await reloadDesk()
    } catch (e) {
      if (which === 'reply') {
        warn(
          e instanceof RequestError
            ? e.message
            : 'Couldn’t confirm delivery. Check the chat before retrying.',
        )
        box.current?.focus()
      } else notifyError(e)
      refresh()
    } finally {
      setPending('')
    }
  }
  return (
    <>
      <div className="thread-head">
        {small && (
          <Button variant="ghost" size="icon" aria-label="All conversations" onClick={back}>
            <ArrowLeft />
          </Button>
        )}
        <Avatar name={x.name} />
        <div className="conversation-id">
          <h2>{x.name}</h2>
          <div className="mono">
            {x.awb}
            <Copy text={x.awb} />
          </div>
        </div>
        <div className="flex items-center gap-1 ml-auto">
          {!terminal && (
            <Tip text="Open customer chat">
              <Button
                size={small ? 'icon' : 'sm'}
                aria-label="Customer view"
                variant={small ? 'ghost' : 'outline'}
                onClick={() => act('preview')}
                disabled={busy}
                busy={pending === 'preview'}
              >
                <Eye />
                {!small && 'Customer view'}
              </Button>
            </Tip>
          )}
          {hideDetails && (
            <Tip text="Shipment and timeline">
              <Button
                size="icon"
                variant="ghost"
                aria-label="Show case details"
                onClick={showDetails}
              >
                <PanelRight />
              </Button>
            </Tip>
          )}
          {!terminal && (
            <DropdownMenu.Root>
              <DropdownMenu.Trigger asChild>
                <Button size="icon" variant="ghost" aria-label="More actions" disabled={busy}>
                  <Ellipsis />
                </Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content className="drop-menu" align="end" sideOffset={6}>
                  <DropdownMenu.Item className="drop-item" onSelect={() => act('copy')}>
                    <ClipboardCopy size={15} />
                    Copy private chat link
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    className="drop-item"
                    onSelect={() => go('/shipments?case=' + x.id)}
                  >
                    <Info size={15} />
                    Shipment history
                  </DropdownMenu.Item>
                  {mine && (
                    <DropdownMenu.Item
                      className="drop-item"
                      disabled={verifying}
                      onSelect={() => confirm(true)}
                    >
                      <ShieldCheck size={15} />
                      Resolve manually
                    </DropdownMenu.Item>
                  )}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          )}
        </div>
      </div>
      <div className="thread-sub">
        <span>{reasons[x.reason]}</span>
        <i /> <span>{languages[x.lang]}</span>
        <Tag item={x} />
      </div>
      <div className="thread-history">
        <div
          className="thread-body"
          onScroll={(event) => {
            const el = event.currentTarget
            following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 46
            if (following.current) markUnseen(false)
          }}
          ref={scroll}
          role="region"
          aria-label="Conversation history"
          tabIndex={0}
        >
          <ChatLog messages={data.messages} />
        </div>
        {unseen && (
          <Button className="new-message" size="sm" onClick={scrollToLatest}>
            <ArrowDown /> New messages
          </Button>
        )}
      </div>
      <div className="thread-foot">
        {terminal ? (
          <div className="terminal">
            <ShieldCheck size={17} />
            {hint(x)} · Conversation closed
          </div>
        ) : mine ? (
          <>
            <div className="human-control">
              <span>
                <Headphones />
                You’re in control
              </span>
              {data.manualOnly ? (
                <Button variant="link" onClick={() => confirm(true)} disabled={busy || verifying}>
                  <ShieldCheck />
                  Resolve manually
                </Button>
              ) : (
                <Button
                  variant="link"
                  onClick={() => act('release')}
                  disabled={busy || verifying || !!reply.trim()}
                  title={reply.trim() ? 'Send or clear your draft first' : undefined}
                >
                  <RotateCcw />
                  Hand back
                </Button>
              )}
            </div>
            <form
              className="composer"
              onSubmit={(e) => {
                e.preventDefault()
                if (reply.trim()) act('reply')
              }}
            >
              <textarea
                rows={2}
                ref={box}
                onFocus={pin}
                maxLength={800}
                placeholder="Reply as an operator…"
                aria-label="Operator reply"
                value={reply}
                readOnly={busy}
                aria-describedby="operator-note"
                aria-invalid={problem ? true : undefined}
                onChange={(e) => edit(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    if (reply.trim()) act('reply')
                  }
                }}
              />
              <Button
                type="submit"
                size="icon"
                variant="primary"
                aria-label="Send operator reply"
                disabled={busy || !reply.trim()}
                busy={pending === 'reply'}
              >
                <SendHorizontal />
              </Button>
            </form>
            <div className="operator-note" id="operator-note">
              {problem ? (
                <span role="alert">{problem}</span>
              ) : verifying ? (
                <span>Waiting for TMS verification before handing back or closing.</span>
              ) : (
                <span>No offers, financial promises or sensitive data.</span>
              )}
              {!data.manualOnly && (
                <button disabled={busy || verifying} onClick={() => confirm(true)}>
                  Resolve case
                </button>
              )}
            </div>
          </>
        ) : (
          <div className="control-row">
            <div>
              <strong>
                {x.owner
                  ? 'Operator assigned'
                  : x.phase === 'human'
                    ? 'Waiting for an operator'
                    : x.phase === 'syncing'
                      ? 'Verifying change'
                      : 'AI assistant active'}
              </strong>
              <small>
                {x.phase === 'human'
                  ? 'Automated replies paused'
                  : 'Take over to respond personally'}
              </small>
            </div>
            {!x.owner && (
              <Button
                variant="primary"
                disabled={busy}
                busy={pending === 'take'}
                onClick={() => act('take')}
              >
                <Headphones />
                Take over
              </Button>
            )}
          </div>
        )}
      </div>
      <Modal
        open={resolve}
        onClose={() => confirm(false)}
        title="Resolve this conversation?"
        subtitle="This records an operator closure. It won’t change the shipment in the TMS or count as a recovery."
      >
        <div className="modal-content flex gap-2 justify-end">
          <Button onClick={() => confirm(false)}>Keep open</Button>
          <Button
            variant="primary"
            onClick={() => act('resolve')}
            disabled={verifying || !mine || terminal}
            busy={pending === 'resolve'}
          >
            Resolve case
          </Button>
        </div>
      </Modal>
    </>
  )
}

export default function Inbox({ preview, start }: PageProps) {
  const url = useLocation()
  const selected = url.pathname.split('/')[2]
  const {
    phase = 'open',
    search = '',
    page = '1',
    brand = '',
    days = '0',
  } = Object.fromEntries(url.searchParams)
  const [term, set] = useState(search)
  const drafts = useRef<Drafts>(new Map())
  const list = useRef<HTMLDivElement>(null)
  const [side, show] = useState(false)
  const small = useMedia('(max-width:765px)')
  const params = { phase, search, page, brand, days }
  const listing = useList({ ...params, sort: 'priority', limit: 18 }, 20, !small || !selected)
  const id = selected || (!small ? listing.data?.items[0]?.id : undefined)
  const focused = useDetail(id)
  const select = (key?: string) => go(query('/inbox' + (key ? '/' + key : ''), params))
  const change = (f: Record<string, string>) =>
    go(query('/inbox', { ...params, page: '1', ...f }), true)
  useEffect(() => set(search), [search])
  useEffect(() => {
    if (term === search) return
    const timer = window.setTimeout(() => change({ search: term }), 240)
    return () => window.clearTimeout(timer)
  }, [term, search, phase, brand, days, page, selected])
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
  }, [phase, search, page, brand, days])
  const detail = focused.data
  return (
    <div className={cn('inbox', selected && 'selected')}>
      <section aria-label="Conversation queue" className="queue">
        <div className="queue-head">
          <div className="flex justify-between items-center">
            <h1>Rescue inbox</h1>
            <Tip text="Try a rescue">
              <Button variant="primary" size="icon" aria-label="Try a rescue" onClick={start}>
                <MessageSquarePlus />
              </Button>
            </Tip>
          </div>
          <label className="field-search">
            <Search />
            <input
              placeholder="AWB, brand or city"
              aria-label="Filter conversations"
              value={term}
              onChange={(e) => set(e.target.value)}
            />
            {term && (
              <button type="button" aria-label="Reset search" onClick={() => set('')}>
                <X size={15} />
              </button>
            )}
          </label>
          <div className="queue-sort">
            <Picker
              className="compact-picker"
              label="Queue"
              value={phase}
              options={queueOptions}
              onChange={(phase) => change({ phase })}
            />
            {brand || days !== '0' ? (
              <button
                className="remove-filter"
                onClick={() => change({ brand: '', days: '0' })}
                aria-label="Clear overview filters"
                title="Clear overview filters"
              >
                <span>{[brand, days !== '0' && days + 'd'].filter(Boolean).join(' · ')}</span>{' '}
                <X size={13} />
              </button>
            ) : (
              <span>{listing.data?.total.toLocaleString('en-IN') ?? '—'}</span>
            )}
          </div>
        </div>
        <div className="queue-items" onKeyDown={moveFocus} ref={list}>
          {listing.isError ? (
            <Failed retry={listing.refetch} />
          ) : !listing.data ? (
            <Loading />
          ) : !listing.data.total ? (
            <Empty title="No conversations" body="Choose a different queue or search." />
          ) : (
            listing.data.items.map((row) => (
              <button
                className="queue-item"
                key={row.id}
                aria-current={row.id === id ? 'true' : undefined}
                onClick={() => select(row.id)}
              >
                <Avatar name={row.name} />
                <div>
                  <strong>{row.name}</strong>
                  <time dateTime={row.touched} title={stamp(row.touched) + ' IST'}>
                    {ago(row.touched)}
                  </time>
                  <span>
                    {row.brand} · {row.awb.slice(-6)}
                  </span>
                  <p className={cn(row.phase === 'human' && 'to-human')}>
                    {row.phase === 'human' && !row.owner && !row.disputed
                      ? reasons[row.reason] + ' · ' + (row.replied ? 'Replied' : 'No reply')
                      : hint(row)}
                  </p>
                </div>
              </button>
            ))
          )}
        </div>
        {listing.data && <Pager {...listing.data} change={(n) => change({ page: String(n) })} />}
      </section>
      <section className="thread" aria-label="Conversation">
        {detail ? (
          <Thread
            drafts={drafts.current}
            key={detail.item.id}
            data={detail}
            preview={preview}
            back={() => select()}
            showDetails={() => show(true)}
            pin={() => {
              if (!selected) go(query('/inbox/' + detail.item.id, params), true)
            }}
            refresh={() => focused.refetch()}
          />
        ) : !id && listing.isLoading ? (
          <Loading label="Loading conversations…" />
        ) : !id ? (
          <Empty
            title="Choose a conversation"
            body="Open a case or try a new rescue."
            action={<Button onClick={start}>Try a rescue</Button>}
          />
        ) : focused.isError ? (
          <Empty
            title="Conversation unavailable"
            action={<Button onClick={() => select()}>Return to queue</Button>}
          />
        ) : (
          <Loading label="Loading conversation…" />
        )}
      </section>
      <aside className="case-sidebar">
        {detail ? <CaseDetails key={detail.item.id} c={detail} /> : null}
      </aside>
      <Modal
        title="Shipment details"
        open={side}
        side
        className="shipment-drawer"
        onClose={() => show(false)}
      >
        {detail && <CaseDetails c={detail} drawer />}
      </Modal>
    </div>
  )
}
