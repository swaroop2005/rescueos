import { lazy, Suspense, useEffect, useState } from 'react'
import {
  Bell,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  ExternalLink,
  FlaskConical,
  Headphones,
  Inbox as InboxIcon,
  KeyRound,
  LayoutDashboard,
  MapPin,
  Menu,
  MessageCircle,
  MessageSquarePlus,
  Package,
  PanelLeft,
  PhoneOff,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  Truck,
  UserRoundX,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'
import { cn, Avatar, Button, Empty, Failed, Loading, Modal } from './components/ui'
import { ParcelRoute } from './components/Illustration'
import {
  cache,
  go,
  notifyError,
  openCase,
  request,
  RequestError,
  useDebounce,
  useList,
  useLocation,
  useProfile,
  type LinkReply,
} from './api'
import { ago, count, stamp, nativeNames } from './format'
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
  const [pane, show] = useState<Pane>(null)
  const [compact, setCompact] = useState(() => localStorage.getItem('compact') === '1')
  const small = useMedia('(max-width: 950px)')
  const [link, setLink] = useState<LinkReply>()
  const [redeemed, ready] = useState(false)
  const profile = useProfile()
  const p = profile.data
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
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        show('search')
      }
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [])
  const nav = (
    <>
      <button className="wordmark" aria-label="RescueOS overview" onClick={() => navigate('/')}>
        <img alt="" width="36" height="36" src="/mark.svg" />
        <span>
          Rescue<span>OS</span>
        </span>
      </button>
      <nav aria-label="Main navigation">
        {['Workspace', 'Tools'].map((group, i) => (
          <div className="nav-group" key={group}>
            <p>{group}</p>
            {routes.slice(i ? 3 : 0, i ? 5 : 3).map(({ path: to, name, icon: Icon }) => (
              <a
                key={to}
                href={to}
                title={compact ? name : undefined}
                aria-label={compact && !small ? name : undefined}
                aria-current={to === path ? 'page' : undefined}
                onClick={(e) => {
                  if (e.metaKey || e.ctrlKey) return
                  e.preventDefault()
                  navigate(to)
                }}
              >
                <Icon />
                <span>{name}</span>
                {to === '/inbox' && urgent > 0 ? (
                  <small>
                    {urgent}
                    <span className="sr-only"> agent requests</span>
                  </small>
                ) : null}
              </a>
            ))}
          </div>
        ))}
      </nav>
      <div className="side-bottom">
        <button className="guide-card" onClick={() => show('guide')}>
          <ParcelRoute />
          <span className="guide-title">Explore the sandbox</span>
          <span className="guide-link">
            View demo guide <ChevronRight size={14} />
          </span>
        </button>
        <button className="help-nav" onClick={() => show('guide')} aria-label="Demo guide">
          <CircleHelp size={18} />
        </button>
        <div className="switcher">
          <span className="org-mark">
            <Truck size={19} />
          </span>
          <div>
            <strong>Dellivery</strong>
            <span>
              {import.meta.env.DEV && import.meta.env.VITE_SIMULATION
                ? 'Local simulation'
                : 'Sandbox workspace'}
            </span>
          </div>
        </div>
      </div>
    </>
  )
  const pageProps = { profile: p!, start: () => show('try'), preview }
  return (
    <div className={cn('desk', compact && !small && 'compact-desk')}>
      <aside className="sidebar">{nav}</aside>
      <div className="workspace">
        <header className="topbar">
          <Button
            variant="ghost"
            size="icon"
            aria-label={small ? 'Open navigation' : 'Toggle sidebar'}
            onClick={() => {
              if (small) return show('nav')
              localStorage.setItem('compact', compact ? '0' : '1')
              setCompact(!compact)
            }}
          >
            {small ? <Menu /> : <PanelLeft />}
          </Button>
          <span className="bar-sep" />
          <button
            className="global-search"
            aria-label={small ? 'Search shipments…' : undefined}
            onClick={() => show('search')}
          >
            <Search size={17} />
            <span>Search shipments…</span>
            <kbd aria-hidden="true">{navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl'} K</kbd>
          </button>
          <div className="top-actions">
            <button
              className={cn('live-dot', (!fresh || writeAlert) && 'stale')}
              onClick={() => show('sync')}
              aria-haspopup="dialog"
            >
              <i />
              <span>
                {import.meta.env.DEV && import.meta.env.VITE_SIMULATION
                  ? 'Simulated TMS'
                  : !fresh
                    ? last
                      ? 'Sync delayed'
                      : 'Connecting'
                    : blocked
                      ? 'Review writes'
                      : pending
                        ? 'Verifying updates'
                        : 'Reports synced'}
              </span>
            </button>
            <span className="bar-sep" />
            <Button
              variant="ghost"
              size="icon"
              aria-label="Notifications"
              className="bell-btn"
              onClick={() => show('alerts')}
            >
              <Bell />
              {urgent > 0 ? <i /> : null}
            </Button>
            <button
              className="account"
              onClick={() => show('account')}
              aria-label={'Workspace access · ' + (p?.admin ? 'AD' : 'OP')}
            >
              <span>{p?.admin ? 'AD' : 'OP'}</span>
              <ChevronDown size={15} />
            </button>
          </div>
        </header>
        <main className={cn('page', path === '/inbox' && 'page-inbox')}>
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
      </div>
      <Modal title="Navigation" open={pane === 'nav'} onClose={close} className="nav-modal">
        {nav}
      </Modal>
      {pane === 'search' && <SearchModal onClose={close} />}
      {pane === 'account' && <Account onClose={close} isAdmin={Boolean(p?.admin)} />}
      {pane === 'try' && (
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
              <Avatar name={item.name} />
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
        subtitle="Dellivery TMS · sandbox"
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
  const term = useDebounce(text)
  const q = useList({ search: term, limit: 6 }, 45)
  return (
    <Modal open title="Find a shipment" onClose={onClose}>
      <div className="modal-content">
        <label className="field-search">
          <Search />
          <input
            autoFocus
            placeholder="Search by AWB, brand or city"
            aria-label="Search by AWB, brand or city"
            value={text}
            onChange={(e) => set(e.target.value)}
          />
        </label>
        <p className="eyebrow mt-5">{term ? 'Matches' : 'Recently active'}</p>
        {q.isError ? (
          <Failed retry={q.refetch} />
        ) : !q.data ? (
          <Loading />
        ) : !q.data.total ? (
          <Empty title="No matches" body="Try a different tracking number, brand or city." />
        ) : (
          q.data.items.map((item) => (
            <button
              className="result-line"
              key={item.id}
              onClick={() => {
                onClose()
                openCase(item)
              }}
            >
              <Avatar name={item.name} />
              <span>
                <b>
                  {item.awb} · {item.brand}
                </b>
                <small>
                  {item.city} · {reasons[item.reason]}
                </small>
              </span>
              <ChevronRight size={17} />
            </button>
          ))
        )}
      </div>
    </Modal>
  )
}
function Account({ onClose, isAdmin }: { onClose: () => void; isAdmin: boolean }) {
  const [key, set] = useState('')
  const [busy, setBusy] = useState(false)
  const [owner, show] = useState(false)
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
          try {
            setBusy(true)
            await request('/desk/session', { key })
            cache.clear()
            onClose()
            go('/')
            toast.success(isAdmin ? 'Signed out of owner mode' : 'Owner mode active')
          } catch (e) {
            notifyError(e)
          } finally {
            setBusy(false)
          }
        }}
      >
        <p className="muted">
          {isAdmin
            ? 'You can edit brand policies and review all sandbox cases.'
            : 'You can explore the dashboard, try a delivery and take over a chat. Only the workspace owner can change brand policies.'}
        </p>
        {owner && (
          <label>
            Operator key
            <input
              className="input"
              type="password"
              autoComplete="off"
              value={key}
              onChange={(e) => set(e.target.value)}
              required
            />
          </label>
        )}
        <Button type="submit" busy={busy}>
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
      subtitle="Choose a delivery issue and a language, then reply as the customer."
    >
      <div className="modal-content">
        <div className="choices">
          {(Object.keys(reasons) as Reason[]).map((r) => {
            const Icon = reasonsIcons[r]
            return (
              <button key={r} aria-pressed={reason === r} onClick={() => set(r)}>
                <Icon />
                {reasons[r]}
                {reason === r && <Check />}
              </button>
            )
          })}
        </div>
        <div role="group" aria-label="Chat language" className="choose-lang">
          {langs.map((code) => (
            <button key={code} aria-pressed={language === code} onClick={() => choose(code)}>
              {nativeNames[code]}
            </button>
          ))}
        </div>
        <p className="note">
          Use fictional details only. You’ll join a chat that may already have a reminder.
          Confirming a change updates a test shipment.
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
