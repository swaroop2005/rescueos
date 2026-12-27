import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  Bell,
  X,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  ExternalLink,
  FlaskConical,
  Headphones,
  History,
  TriangleAlert,
  Inbox as InboxIcon,
  KeyRound,
  LayoutDashboard,
  MapPin,
  Menu,
  MessageCircle,
  MessageSquarePlus,
  Package,
  PhoneOff,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  UserRoundX,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn, Button, Empty, Failed, Loading, Modal, Tip } from './components/ui'
import { DropdownMenu } from 'radix-ui'
import {
  cache,
  go,
  openCase,
  request,
  RequestError,
  useDebounce,
  useList,
  useLocation,
  useProfile,
  type LinkReply,
} from './api'
import { ago, count, stamp, time, nativeNames } from './format'
import { reasons, type Reason } from '../shared/domain'
import { langs, type Lang } from '../shared/language'
import type { Profile } from '../shared/console'
import { Overview } from './views/Overview'
import { useMedia } from './useMedia'
const Shipments = lazy(() => import('./views/Shipments'))
const Inbox = lazy(() => import('./views/Inbox'))
const Lab = lazy(() => import('./views/Lab'))
const Settings = lazy(() => import('./views/Settings'))
const Customer = lazy(() => import('./views/Customer'))

const routes = [
  { path: '/', name: 'Overview', icon: LayoutDashboard },
  { path: '/inbox', name: 'Rescue inbox', icon: InboxIcon },
  { path: '/shipments', name: 'Shipments', icon: Package },
  { path: '/lab', name: 'Agent lab', icon: FlaskConical },
  { path: '/settings', name: 'Brand settings', icon: Settings2 },
]
const reasonsIcons = {
  CUSTOMER_NOT_REACHABLE: PhoneOff,
  ADDRESS_ISSUE: MapPin,
  FUTURE_DELIVERY_REQUESTED: CalendarClock,
  CUSTOMER_REFUSED: UserRoundX,
  COD_NOT_READY: Wallet,
}
type Pane = 'search' | 'guide' | 'try' | 'alerts' | 'account' | 'nav' | 'preview' | 'sync' | null

export default function Desk() {
  const location = useLocation()
  const path = '/' + (location.pathname.split('/')[1] || '')
  const active = routes.find((r) => r.path === path)
  // A link from the offline walkthrough opens the chooser. It never creates
  // a sandbox shipment or carries chat data without the user starting one.
  const fromGuide = path === '/' && location.searchParams.get('try') === '1'
  const [pane, show] = useState<Pane>(null)
  const small = useMedia('(max-width: 990px)')
  const menuTrigger = useRef<HTMLButtonElement>(null)
  const openFromMenu = (to: Pane) => {
    menuTrigger.current?.focus({ preventScroll: true })
    show(to)
  }
  const [link, setLink] = useState<LinkReply>()
  const [redeemed, ready] = useState(false)
  const profile = useProfile()
  const p = profile.data
  // A new guest receives a scoped cookie from the profile request.
  useEffect(() => {
    if (!fromGuide || !p) return
    show('try')
    go('/', true)
  }, [fromGuide, p])
  const notifications = useList({ phase: 'engaged', limit: 6, sort: 'priority' }, 45, Boolean(p))
  const urgent = notifications.data?.total || 0
  const last = p?.lastSync
  const fresh = last && Date.now() - Date.parse(last) < 5 * 60000
  const pending = p?.pendingWrites ?? 0
  const blocked = p?.blockedWrites ?? 0
  const writeAlert = pending + blocked > 0
  const close = () => show(null)
  const navigate = (to: string) => {
    close()
    go(to)
  }
  const preview = (link: LinkReply) => {
    ready(false)
    setLink(link)
    show('preview')
  }
  useEffect(() => {
    document.title = (active?.name ?? 'Page unavailable') + ' · RescueOS'
    window.scrollTo(0, 0)
  }, [path])
  useEffect(() => {
    function handler(e: KeyboardEvent) {
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'k' &&
        !document.querySelector(
          ':is([role="dialog"], [role="menu"], [role="listbox"]):not([data-state="closed"])',
        )
      ) {
        e.preventDefault()
        show('search')
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])
  const mark = (
    <a
      className="wordmark"
      href="/"
      aria-label="RescueOS overview"
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey || e.shiftKey) return
        e.preventDefault()
        navigate('/')
      }}
    >
      <img src="/mark.svg" width="30" height="30" alt="" />
      RescueOS
    </a>
  )
  const nav = (
    <nav aria-label="Main navigation" className="routes">
      {routes.map(({ path: to, name, icon: Icon }) => (
        <a
          key={to}
          href={to}
          aria-current={to === path ? 'page' : undefined}
          onClick={(e) => {
            if (e.ctrlKey || e.metaKey || e.shiftKey) return
            e.preventDefault()
            navigate(to)
          }}
        >
          {small && <Icon />}
          {name}
          {to === '/inbox' && urgent > 0 && (
            <small>
              {count(urgent)}
              <span className="sr-only"> agent requests</span>
            </small>
          )}
        </a>
      ))}
    </nav>
  )
  useEffect(() => {
    if (!small && pane === 'nav') show(null)
  }, [small, pane])
  const pageProps = { profile: p!, start: () => show('try'), preview }
  const rehearsal = import.meta.env.DEV && import.meta.env.VITE_SIMULATION === 'true'
  const warning = blocked
    ? 'Review ' + count(blocked) + (blocked === 1 ? ' update' : ' updates')
    : pending
      ? count(pending) + (pending === 1 ? ' pending update' : ' pending updates')
      : p && !fresh
        ? 'Reports delayed'
        : null
  const reportTime = rehearsal
    ? 'Simulated TMS'
    : last
      ? 'Last check ' + (fresh ? time(last) : stamp(last)) + ' IST'
      : 'No report check yet'
  const role = p?.admin ? 'Owner' : 'Operator'
  return (
    <div className="desk">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="topbar">
        <div className="masthead">
          {small && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Open navigation"
              onClick={() => show('nav')}
            >
              <Menu />
            </Button>
          )}
          {mark}
          {!small && nav}
          <div className="top-actions">
            {warning && (
              <Tip text={warning + ' · View transport details'}>
                <button
                  className={cn('transport-alert', pending > 0 && !blocked && fresh && 'checking')}
                  onClick={() => show('sync')}
                  aria-haspopup="dialog"
                  aria-label={warning}
                >
                  {blocked || !fresh ? <TriangleAlert size={16} /> : <History size={16} />}
                  <span>{warning}</span>
                </button>
              </Tip>
            )}
            <button
              className="global-search"
              aria-label="Search shipments"
              aria-keyshortcuts="Control+k Meta+k"
              onClick={() => show('search')}
            >
              <Search size={16} />
              <span>Search shipments</span>
              <kbd
                aria-hidden="true"
                data-shortcut={navigator.platform.startsWith('Mac') ? '⌘ K' : 'Ctrl K'}
              />
            </button>
            <Tip text={urgent ? count(urgent) + ' customers waiting' : 'Agent requests'}>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Notifications"
                className="bell-btn"
                onClick={() => show('alerts')}
              >
                <Bell />
              </Button>
            </Tip>
            <span className="bar-sep" />
            <DropdownMenu.Root modal={false}>
              <DropdownMenu.Trigger
                ref={menuTrigger}
                className="account"
                aria-label={role + ' menu'}
              >
                {role}
                <ChevronDown size={15} />
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  align="end"
                  sideOffset={10}
                  collisionPadding={12}
                  className="drop-menu account-menu"
                  onCloseAutoFocus={(e) => {
                    if (document.querySelector('[role="dialog"][data-state="open"]'))
                      e.preventDefault()
                  }}
                >
                  <DropdownMenu.Label>
                    {rehearsal ? 'Local rehearsal' : 'Dellivery sandbox'}
                  </DropdownMenu.Label>
                  {small && (
                    <DropdownMenu.Item
                      className="drop-item"
                      onSelect={() => openFromMenu('alerts')}
                    >
                      <Bell /> Agent requests ({count(urgent)})
                    </DropdownMenu.Item>
                  )}
                  <DropdownMenu.Item className="drop-item" onSelect={() => openFromMenu('account')}>
                    <KeyRound /> Workspace access
                  </DropdownMenu.Item>
                  <DropdownMenu.Item className="drop-item" onSelect={() => openFromMenu('guide')}>
                    <CircleHelp /> Demo guide
                  </DropdownMenu.Item>
                  <DropdownMenu.Item
                    className="drop-item transport-item"
                    onSelect={() => openFromMenu('sync')}
                    aria-haspopup="dialog"
                  >
                    <History />
                    <span>
                      Transport status<small>{reportTime}</small>
                    </span>
                  </DropdownMenu.Item>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
        </div>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className={cn('page', path === '/inbox' && 'page-inbox', path === '/' && 'page-overview')}
      >
        <Suspense fallback={<Loading />}>
          {!p ? (
            profile.isError ? (
              <Failed retry={profile.refetch} />
            ) : (
              <div className="route-skeleton" aria-label="Loading workspace">
                <i />
                <i />
                <i />
                <i />
              </div>
            )
          ) : path === '/' ? (
            <Overview {...pageProps} />
          ) : path === '/shipments' ? (
            <Shipments {...pageProps} />
          ) : path === '/inbox' ? (
            <Inbox {...pageProps} />
          ) : path === '/lab' ? (
            <Lab />
          ) : path === '/settings' ? (
            <Settings profile={p} access={() => show('account')} />
          ) : (
            <Empty
              title="Page unavailable"
              action={<Button onClick={() => go('/')}>Go to overview</Button>}
            />
          )}
        </Suspense>
      </main>
      <Modal
        title="Navigation"
        open={small && pane === 'nav'}
        onClose={close}
        className="nav-modal"
      >
        {mark}
        {nav}
        <Button variant="ghost" onClick={() => show('guide')}>
          <CircleHelp />
          Demo guide
        </Button>
        <Button variant="ghost" onClick={() => show('sync')}>
          <History />
          Transport status
        </Button>
      </Modal>
      {pane === 'search' && <SearchModal onClose={close} />}
      {pane === 'account' && <Account onClose={close} isAdmin={Boolean(p?.admin)} />}
      {pane === 'try' && p && (
        <TryRescue
          onClose={close}
          launch={(v) => {
            go('/inbox/' + v.id)
            preview(v)
          }}
        />
      )}
      <Modal
        open={pane === 'alerts'}
        title="Agent requests"
        subtitle="Customers who replied and still need an operator."
        onClose={close}
      >
        <div className="modal-content">
          {notifications.data?.items.map((item) => (
            <button
              key={item.id}
              className="result-line"
              onClick={() => navigate('/inbox/' + item.id)}
            >
              <span>
                <b>
                  {item.name} · {item.brand}
                </b>
                <small>
                  {reasons[item.reason]} · {ago(item.touched)}
                </small>
              </span>
              <ChevronRight size={17} />
            </button>
          ))}
          {!urgent ? (
            <Empty title="No new requests" />
          ) : (
            <Button
              className="w-full mt-4"
              variant="primary"
              onClick={() => navigate('/inbox?phase=engaged')}
            >
              View all {count(urgent)} requests
            </Button>
          )}
        </div>
      </Modal>
      <Modal
        open={pane === 'sync'}
        title="Transport system"
        subtitle={rehearsal ? 'Local rehearsal · Simulated TMS' : 'Dellivery TMS · sandbox'}
        onClose={close}
      >
        <div className="modal-content">
          <dl className="pair-list">
            <div>
              <dt>Last report sync</dt>
              <dd>{last ? stamp(last) + ' IST' : 'Pending'}</dd>
            </div>
            <div>
              <dt>Last scheduler check</dt>
              <dd>{p?.ticked ? stamp(p.ticked) + ' IST' : 'Pending'}</dd>
            </div>
            <div>
              <dt>Last verified change</dt>
              <dd>{p?.lastVerified ? stamp(p.lastVerified) + ' IST' : 'None yet'}</dd>
            </div>
            <div>
              <dt>Awaiting verification</dt>
              <dd>{p ? count(pending) : '…'}</dd>
            </div>
            <div>
              <dt>Blocked · needs review</dt>
              <dd>{p ? count(blocked) : '…'}</dd>
            </div>
          </dl>
          <p className="note">
            Reports sync every minute. Changes are checked separately for the cases you can see.
            {writeAlert
              ? ' Check the receipt before sending another request.'
              : ' All shipments are fictional.'}
          </p>
          <div className="stack">
            {writeAlert && (
              <Button variant="primary" onClick={() => navigate('/inbox?phase=unverified')}>
                <InboxIcon /> View unverified writes
              </Button>
            )}
            <Button className="w-full" onClick={() => profile.refetch()} busy={profile.isFetching}>
              <RefreshCw /> Refresh status
            </Button>
          </div>
        </div>
      </Modal>
      <Modal
        open={pane === 'guide'}
        title="Explore RescueOS"
        subtitle="A safe workspace with synthetic shipments and real sandbox writes."
        onClose={close}
      >
        <div className="modal-content guide">
          <div>
            <MessageCircle />
            <p>
              <b>Play the customer</b>Choose a delivery issue. Request a different slot, change your
              mind, then confirm. All dates use India time.
            </p>
          </div>
          <div>
            <Headphones />
            <p>
              <b>Take over a conversation</b>Open the customer chat in a separate tab and take over
              in the inbox. Your replies will appear in the customer tab.
            </p>
          </div>
          <div>
            <ShieldCheck />
            <p>
              <b>Check the outcome</b>Look for the verified TMS receipt in the conversation or
              shipment timeline. A booked reattempt doesn’t guarantee delivery.
            </p>
          </div>
          <div>
            <Settings2 />
            <p>
              <b>Test brand settings</b>Open Brand settings, change a rule and choose Test
              configuration. Your private shipment stays out of the inbox and reports.
            </p>
          </div>
          <p className="note">
            Use invented details only. Demo names are aliases. The shared examples include simulated
            customer replies. Once you interact with a case, it becomes private to your browser and
            the workspace owner.
          </p>
          <Button variant="primary" onClick={() => show('try')}>
            Try a rescue <ChevronRight />
          </Button>
        </div>
      </Modal>
      {link && pane === 'preview' && (
        <Modal
          open
          title="Customer view"
          subtitle="Private web chat · synthetic shipment"
          className="chat-preview"
          onClose={close}
        >
          <Suspense fallback={<Loading />}>
            <Customer id={link.id} token={link.token} preview onReady={ready} />
          </Suspense>
          <div className="preview-footer">
            <Button size="sm" variant="ghost" onClick={close}>
              Back to desk
            </Button>
            {redeemed ? (
              <a
                className="btn outline-btn sm"
                href={'/chat/' + link.id}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open in new tab <ExternalLink />
              </a>
            ) : (
              <Button disabled size="sm">
                Open in new tab <ExternalLink />
              </Button>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}

export interface PageProps {
  profile: Profile
  start: () => void
  preview: (r: LinkReply) => void
}
function SearchModal({ onClose }: { onClose: () => void }) {
  const [text, set] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const [index, highlight] = useState(0)
  const term = useDebounce(text.trim(), 180)
  const q = useList({ search: term, limit: 6 }, 45)
  const pending = term !== text.trim() || q.isLoading
  const matches = pending ? [] : (q.data?.items ?? [])
  const active = matches[index] ?? matches[0]
  const choose = (item: typeof active) => {
    if (!item) return
    onClose()
    openCase(item)
  }
  return (
    <Modal open title="Find a shipment" onClose={onClose} className="finder">
      <div className="modal-content">
        <div className="field-search">
          <Search />
          <input
            ref={input}
            autoFocus
            maxLength={64}
            role="combobox"
            aria-expanded="true"
            aria-controls="search-results"
            aria-activedescendant={active ? 'match-' + active.id : undefined}
            aria-autocomplete="list"
            placeholder="Search by AWB, brand or city"
            aria-label="Search by AWB, brand or city"
            value={text}
            onChange={(e) => {
              set(e.target.value)
              highlight(0)
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter') {
                e.preventDefault()
                choose(active)
              } else if (matches.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault()
                const direction = e.key === 'ArrowDown' ? 1 : -1
                const n = (index + direction + matches.length) % matches.length
                highlight(n)
                document
                  .getElementById('match-' + matches[n]!.id)
                  ?.scrollIntoView({ block: 'nearest' })
              }
            }}
          />
          {text && (
            <button
              className="clear-field"
              aria-label="Clear search"
              onClick={() => {
                set('')
                highlight(0)
                input.current?.focus()
              }}
            >
              <X size={15} />
            </button>
          )}
        </div>
        <div className="search-summary" aria-live="polite">
          <span>{term ? 'Matches' : 'Recently active'}</span>
          {!pending && term && q.data && (
            <span>
              Showing {matches.length} of {count(q.data.total)}
            </span>
          )}
        </div>
        {q.isError ? (
          <Failed retry={q.refetch} />
        ) : pending ? (
          <Loading label="Searching…" />
        ) : (
          !matches.length && (
            <Empty title="No matches" body="Try a different tracking number, brand or city." />
          )
        )}
        <div role="listbox" id="search-results" aria-label="Shipments" aria-busy={pending}>
          {matches.map((item, i) => (
            <div
              role="option"
              id={'match-' + item.id}
              key={item.id}
              className="result-line"
              aria-selected={active?.id === item.id}
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse') highlight(i)
              }}
              onClick={() => choose(item)}
            >
              <span>
                <b>
                  {item.awb} · {item.brand}
                </b>
                <small>
                  {item.city} · {reasons[item.reason]}
                </small>
              </span>
              <ChevronRight size={17} />
            </div>
          ))}
        </div>
      </div>
    </Modal>
  )
}
function Account({ onClose, isAdmin }: { onClose: () => void; isAdmin: boolean }) {
  const [key, set] = useState('')
  const [busy, setBusy] = useState(false)
  const [owner, show] = useState(false)
  const [problem, warn] = useState('')
  const input = useRef<HTMLInputElement>(null)
  return (
    <Modal
      open
      onClose={onClose}
      title="Workspace access"
      subtitle={isAdmin ? 'Owner · Full demo permissions' : 'Demo operator · Sandbox only'}
    >
      <form
        className="modal-content stack"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!owner && !isAdmin) return show(true)
          if (busy) return
          warn('')
          try {
            setBusy(true)
            await request('/desk/session', { key })
            cache.clear()
            onClose()
            go('/')
            toast.success(isAdmin ? 'Signed out of owner mode' : 'Owner mode active')
          } catch (e) {
            warn(
              e instanceof RequestError
                ? e.message
                : 'Couldn’t check workspace access. Please try again.',
            )
            input.current?.focus()
            input.current?.select()
          } finally {
            setBusy(false)
          }
        }}
      >
        <p className="muted">
          {isAdmin
            ? 'You can save brand policies and review shared demo cases. Brand tests stay private to each session.'
            : 'You can test brand settings privately, try a delivery and take over a chat. Only the workspace owner can save settings for everyone.'}
        </p>
        {owner && (
          <label>
            Operator key
            <input
              className="input"
              type="password"
              ref={input}
              autoFocus
              readOnly={busy}
              aria-invalid={!!problem}
              aria-describedby={problem ? 'access-warning' : undefined}
              autoComplete="off"
              value={key}
              onChange={(e) => {
                warn('')
                set(e.target.value)
              }}
              required
            />
          </label>
        )}
        {problem && (
          <p id="access-warning" role="alert" className="retry-note">
            {problem}
          </p>
        )}
        <Button type="submit" busy={busy} variant="primary">
          <KeyRound />
          {isAdmin ? 'Return to demo access' : owner ? 'Sign in' : 'Owner access'}
        </Button>
      </form>
    </Modal>
  )
}
function TryRescue({ onClose, launch }: { onClose: () => void; launch: (v: LinkReply) => void }) {
  const [reason, set] = useState<Reason>('CUSTOMER_NOT_REACHABLE')
  const [language, choose] = useState<Lang>('en')
  const [busy, waiting] = useState(false)
  const [retryAt, setRetryAt] = useState(0)
  const [remaining, setRemaining] = useState(0)
  const [issue, setIssue] = useState('')
  useEffect(() => {
    if (!retryAt) return
    const update = () => {
      const seconds = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000))
      setRemaining(seconds)
      if (!seconds) setRetryAt(0)
    }
    update()
    const timer = window.setInterval(update, 500)
    return () => window.clearInterval(timer)
  }, [retryAt])
  return (
    <Modal
      open
      onClose={onClose}
      title="Try a rescue"
      className="trial-dialog"
      subtitle="Choose a delivery issue and a language, then reply as the customer."
    >
      <div className="modal-content">
        <div role="group" aria-label="Delivery issue" className="choices">
          {(Object.keys(reasons) as Reason[]).map((r) => {
            const Icon = reasonsIcons[r]
            return (
              <button
                key={r}
                disabled={busy}
                aria-pressed={reason === r}
                onClick={() => {
                  setIssue('')
                  set(r)
                }}
              >
                <Icon />
                {reasons[r]}
                {reason === r && <Check />}
              </button>
            )
          })}
        </div>
        <div role="group" aria-label="Chat language" className="choose-lang">
          {langs.map((code) => (
            <button
              key={code}
              disabled={busy}
              aria-pressed={language === code}
              onClick={() => {
                setIssue('')
                choose(code)
              }}
            >
              {nativeNames[code]}
            </button>
          ))}
        </div>
        <p className="note">
          Use fictional details only. You may see an earlier reminder. Confirmed changes go to the
          test shipment.
          {language === 'hinglish'
            ? ' We’ll request Hinglish in chat if the original message is in another language.'
            : ''}
        </p>
        {(remaining > 0 || issue) && (
          <p className="note retry-note" role="alert">
            {remaining
              ? 'This network has reached the demo limit. Your choices are saved here.'
              : issue}
          </p>
        )}
        <Button
          variant="primary"
          className="w-full"
          disabled={remaining > 0}
          busy={busy}
          onClick={async () => {
            try {
              waiting(true)
              setIssue('')
              const r = await request<LinkReply>('/desk/try', { reason, language })
              launch(r)
            } catch (e) {
              if (e instanceof RequestError && e.status === 429) {
                setRetryAt(Date.now() + 1000 * Math.max(1, e.retrySeconds || 60))
              } else
                setIssue(
                  e instanceof RequestError
                    ? e.message
                    : 'Couldn’t open a chat. Check your connection and try again.',
                )
            } finally {
              waiting(false)
            }
          }}
        >
          <MessageSquarePlus />
          {remaining ? `Retry in ${remaining}s` : 'Open customer chat'}
        </Button>
      </div>
    </Modal>
  )
}
