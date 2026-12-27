import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  CalendarClock,
  Check,
  ClipboardPen,
  Globe2,
  Headset,
  LoaderCircle,
  MapPin,
  RotateCcw,
  SendHorizontal,
  ShieldCheck,
  Wallet,
  X,
} from 'lucide-react'
import { formatAddressForm } from '../../shared/address-form'
import type { Address } from '../../shared/domain'
import type { ChatState, Message } from '../../shared/console'
import { slots, type Lang, type Slot } from '../../shared/language'
import { say, slotName } from '../../server/agent/copy'
import { displayDate, normalize } from '../../server/agent/time'
import { nativeNames } from '../format'
import { cache, chatPath, RequestError, reloadDesk, request, useChat } from '../api'
import { Button, Empty, Loading, Modal, Picker } from '../components/ui'
import { ChatLog } from '../components/Case'
type Part = 'slot' | 'address' | 'stop' | null
type Send = (t: string) => Promise<void>

function QuickActions({
  chat: x,
  send,
  open,
  busy,
}: {
  chat: ChatState
  send: Send
  open: (v: Part) => void
  busy: boolean
}) {
  const l = x.language
  const enabled = x.allowed ?? []
  const delivery = enabled.includes('reattempt') && (
    <button disabled={busy} onClick={() => open('slot')}>
      <CalendarClock />
      {say(l, 'Reschedule', 'Slot chunein', 'समय चुनें', 'நேரம் தேர்வு')}
    </button>
  )
  const address = enabled.includes('address') && (
    <button disabled={busy} onClick={() => open('address')}>
      <MapPin />
      {say(l, 'Fix address', 'Pata badlein', 'पता बदलें', 'முகவரி மாற்று')}
    </button>
  )
  const pay = enabled.includes('payment-mode') && (
    <button
      disabled={busy}
      onClick={() =>
        send(
          say(
            l,
            'I want to pay online',
            'Online pay karna hai',
            'ऑनलाइन भुगतान चाहिए',
            'ஆன்லைனில் செலுத்தலாமா?',
          ),
        )
      }
    >
      <Wallet />
      {say(l, 'Pay online', 'Online pay', 'ऑनलाइन भुगतान', 'ஆன்லைன் கட்டணம்')}
    </button>
  )
  const back = enabled.includes('rto') && (
    <button
      disabled={busy}
      onClick={() =>
        send(say(l, 'I want to return it', 'Wapas bhej do', 'वापस ले जाइए', 'திருப்பி அனுப்புங்கள்'))
      }
    >
      <RotateCcw />
      {say(l, 'Return order', 'Wapas bhejein', 'वापस करें', 'திருப்பி அனுப்பு')}
    </button>
  )
  if (
    x.phase === 'review' &&
    x.proposal &&
    x.proposal !== 'opt-out' &&
    enabled.includes(x.proposal)
  ) {
    return (
      <div className="quick-chat review-options">
        <button
          className="confirm-chat"
          disabled={busy}
          onClick={() => send(say(l, 'Yes, correct', 'Haan sahi hai', 'हाँ, सही है', 'ஆம், சரி'))}
        >
          <Check />
          {say(l, 'Yes, confirm', 'Haan, confirm', 'हाँ, पुष्टि करें', 'ஆம், உறுதி செய்')}
        </button>
        <button
          disabled={busy}
          onClick={() =>
            x.proposal === 'address'
              ? open('address')
              : x.proposal === 'reattempt'
                ? open('slot')
                : send(say(l, 'No', 'Nahi', 'नहीं', 'இல்லை'))
          }
        >
          <ClipboardPen />
          {say(l, 'Change', 'Badlein', 'बदलें', 'மாற்று')}
        </button>
      </div>
    )
  }
  const goal =
    x.focus ??
    (x.reason === 'ADDRESS_ISSUE'
      ? 'address'
      : x.reason === 'COD_NOT_READY'
        ? 'prepaid'
        : x.reason === 'CUSTOMER_REFUSED'
          ? 'return'
          : 'delivery')
  return (
    <div className="quick-chat">
      {goal === 'address' ? (
        <>
          {address}
          {delivery}
        </>
      ) : goal === 'return' ? (
        <>
          {delivery}
          {back}
        </>
      ) : goal === 'prepaid' ? (
        <>
          {pay}
          {delivery}
        </>
      ) : (
        <>
          {delivery}
          {address}
        </>
      )}
      <button
        disabled={busy}
        onClick={() =>
          send(
            say(
              l,
              'I want a human agent',
              'Agent se baat karni hai',
              'किसी एजेंट से बात करनी है',
              'மனிதர் உதவி வேண்டும்',
            ),
          )
        }
      >
        <Headset />
        {say(l, 'Talk to a person', 'Agent se baat', 'टीम से बात', 'மனித உதவி')}
      </button>
    </div>
  )
}
function CalendarDate({ iso, language }: { iso: string; language: Lang }) {
  const date = new Date(iso)
  const locale = language === 'hi' ? 'hi-IN' : language === 'ta' ? 'ta-IN' : 'en-IN'
  const format = (values: Intl.DateTimeFormatOptions) =>
    date.toLocaleDateString(locale, { ...values, timeZone: 'UTC' })
  return (
    <time dateTime={iso}>
      <span>{format({ weekday: 'short' })}</span>
      <b>{format({ day: 'numeric' })}</b>
      <span>{format({ month: 'short' })}</span>
      <span className="sr-only">{date.getUTCFullYear()}</span>
    </time>
  )
}
function Edit({
  x,
  part,
  close,
  send,
}: {
  x: ChatState
  part: Part
  close: () => void
  send: Send
}) {
  const l = x.language
  const [date, pick] = useState(x.date && x.dates.includes(x.date) ? x.date : '')
  const [slot, set] = useState<Slot | undefined>(x.slot)
  const [a, update] = useState<Partial<Address>>(x.address ?? {})
  const [pinTouched, touchPin] = useState(false)
  const badPin = pinTouched && !/^[1-9][0-9]{5}$/.test(a.pincode ?? '')
  const selectedDate = x.dates.includes(date) ? date : ''
  const daypart = say(l, 'Time of day', 'Samay', 'समय', 'நேரம்')
  const labels = {
    line1: say(
      l,
      'Flat / house, street & locality',
      'Ghar number, street aur area',
      'घर नंबर, सड़क और इलाका',
      'வீட்டு எண், தெரு, பகுதி',
    ),
    landmark: say(l, 'Landmark', 'Landmark', 'पहचान', 'அடையாளம்'),
    city: say(l, 'City', 'City', 'शहर', 'நகரம்'),
    pincode: say(l, 'Six-digit PIN', '6-digit PIN', 'पिनकोड', 'அஞ்சல் குறியீடு'),
  }
  const title =
    part === 'slot'
      ? say(
          l,
          'Pick a delivery slot',
          'Delivery slot chunein',
          'डिलीवरी का समय चुनें',
          'டெலிவரி நேரம் தேர்வு',
        )
      : part === 'address'
        ? say(l, 'Correct address', 'Pata badlein', 'पता बदलें', 'முகவரியை மாற்று')
        : say(l, 'Stop messages?', 'Messages band karein?', 'संदेश बंद करें?', 'செய்திகளை நிறுத்தவா?')
  const action = say(l, 'Review in chat', 'Chat mein check karein', 'चैट में जाँचें', 'உரையாடலில் சரிபார்')
  return (
    <Modal open onClose={close} title={title} className="chat-edit">
      {part === 'stop' ? (
        <div className="modal-content stack">
          <p>
            {say(
              l,
              'You will no longer receive delivery messages here.',
              'Yahan aur delivery messages nahi aayenge.',
              'यहाँ डिलीवरी के संदेश नहीं आएँगे।',
              'இனி டெலிவரி செய்திகள் வராது.',
            )}
          </p>
          <Button
            variant="danger"
            onClick={() => {
              close()
              send('STOP')
            }}
          >
            STOP
          </Button>
        </div>
      ) : part === 'slot' ? (
        <div className="modal-content stack delivery-slots">
          <p id="date-label">
            {say(
              l,
              'Available delivery dates · IST',
              'Available dates · IST',
              'उपलब्ध तारीखें · IST',
              'கிடைக்கும் தேதிகள் · IST',
            )}
          </p>
          <div className="choices date-choices" role="group" aria-labelledby="date-label">
            {x.dates.map((d) => (
              <button
                key={d}
                aria-pressed={selectedDate === d}
                onClick={() => pick(d)}
                title={displayDate(d, l)}
              >
                <CalendarDate iso={d} language={l} />
              </button>
            ))}
          </div>
          <p id="daypart-label">{daypart}</p>
          <div className="choices slot-choices" role="group" aria-labelledby="daypart-label">
            {slots.map((t) => (
              <button key={t} aria-pressed={slot === t} onClick={() => set(t)}>
                {slotName(l, t)}
              </button>
            ))}
          </div>
          <Button
            disabled={!slot || !selectedDate}
            variant="primary"
            onClick={() => {
              close()
              if (slot && selectedDate)
                send(selectedDate + (l === 'hinglish' ? ' ko ' : ' ') + slotName(l, slot))
            }}
          >
            {action}
          </Button>
        </div>
      ) : (
        <form
          className="modal-content stack address-fields"
          onSubmit={(e) => {
            e.preventDefault()
            const request = formatAddressForm(a, l)
            close()
            send(request)
          }}
        >
          <p className="muted">
            {say(
              l,
              'Sandbox demo. Use fictional details only.',
              'Demo hai. Sirf sample address dein.',
              'डेमो में केवल काल्पनिक पता दें।',
              'சோதனைக்கு கற்பனை முகவரியை மட்டும் உள்ளிடவும்.',
            )}
          </p>
          {(Object.keys(labels) as (keyof Address)[]).map((k) => (
            <label key={k}>
              {labels[k]}
              <input
                value={a[k] ?? ''}
                onBlur={k === 'pincode' ? () => touchPin(true) : undefined}
                onInvalid={k === 'pincode' ? () => touchPin(true) : undefined}
                aria-invalid={k === 'pincode' && badPin ? true : undefined}
                aria-describedby={k === 'pincode' && badPin ? 'pin-warning' : undefined}
                onChange={(e) =>
                  update({
                    ...a,
                    [k]: k === 'pincode' ? normalize(e.target.value) : e.target.value,
                  })
                }
                required
                maxLength={k === 'pincode' ? 6 : k === 'line1' ? 180 : k === 'city' ? 64 : 120}
                autoComplete="off"
                minLength={k === 'pincode' ? 6 : 2}
                pattern={k === 'pincode' ? '[1-9][0-9]{5}' : undefined}
                className="input"
                inputMode={k === 'pincode' ? 'numeric' : 'text'}
              />
            </label>
          ))}
          {badPin && (
            <p id="pin-warning" role="alert">
              {say(
                l,
                'Enter a six-digit pincode that starts with 1–9.',
                '1–9 se shuru hone wala 6-digit PIN likhein.',
                '1–9 से शुरू होने वाला छह अंकों का पिनकोड लिखें।',
                '1–9 இல் தொடங்கும் ஆறு இலக்க அஞ்சல் குறியீட்டை உள்ளிடவும்.',
              )}
            </p>
          )}
          <Button type="submit" variant="primary">
            {action}
          </Button>
        </form>
      )}
    </Modal>
  )
}
export function Room({
  id,
  testPanel,
}: {
  id: string
  testPanel?: (chat: ChatState, busy: boolean) => ReactNode
}) {
  const data = useChat(id, !!testPanel)
  const x = data.data
  const expires = x?.trial?.expires
  const [expired, end] = useState(false)
  useEffect(() => {
    if (!expires) return
    const timeout = window.setTimeout(
      () => end(true),
      Math.max(0, Date.parse(expires) - Date.now()),
    )
    return () => window.clearTimeout(timeout)
  }, [expires])
  const [text, draft] = useState('')
  const [view, open] = useState<Part>(null)
  const [sending, setPending] = useState<Message & { version: number }>()
  const [problem, setProblem] = useState('')
  // When a send times out, retry with the same message ID and case version.
  // That lets the server spot a duplicate or reject an outdated approval.
  const retry = useRef<{ text: string; version: number; nonce: string } | null>(null)
  const latest = useRef<string>('')
  const scroll = useRef<HTMLDivElement>(null)
  const l = x?.language ?? 'en'
  const ready = Boolean(x)
  useEffect(() => {
    if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
  }, [ready, x?.messages.at(-1)?.id, sending, x?.phase])
  if (
    testPanel &&
    (expired || (data.error instanceof RequestError && [403, 404, 410].includes(data.error.status)))
  )
    return (
      <Empty
        title="This private test has ended"
        body="Close this window to start a new test with your draft."
      />
    )
  if (!x)
    return data.isError ? (
      <Empty
        title="Private chat unavailable"
        body={data.error.message}
        action={<Button onClick={() => data.refetch()}>Retry</Button>}
      />
    ) : (
      <Loading label="Opening chat…" />
    )
  const terminal = ['opted_out', 'closed', 'resolved'].includes(x.phase)
  const human = x.phase === 'human' || x.owner
  const send: Send = async (raw) => {
    const value = raw.trim()
    // STOP must work even while a PIN lookup or model call is pending.
    // Ignore late replies so they can't restore the old draft.
    if (!value || (sending && (value !== 'STOP' || sending.text === 'STOP'))) return
    const attempt =
      retry.current?.text === value
        ? retry.current
        : {
            text: value,
            version: x.version,
            nonce: crypto.randomUUID(),
          }
    const { nonce, version } = attempt
    retry.current = null
    setProblem('')
    latest.current = nonce
    setPending({
      id: nonce,
      version,
      text: value,
      sender: 'customer',
      at: new Date().toISOString(),
    })
    // A language switch or quick reply must not erase an unfinished message.
    const typed = text.trim() === value
    if (typed || value === 'STOP') draft('')
    try {
      await request(chatPath(id, !!testPanel) + '/messages', attempt)
      if (latest.current !== nonce) return
      await data.refetch()
      if (!testPanel) void reloadDesk()
    } catch (e) {
      if (latest.current !== nonce) return
      const changed = e instanceof RequestError && e.status === 409
      if (!(e instanceof RequestError) || e.status >= 500) retry.current = attempt
      if (typed && !changed) draft(value)
      setProblem(
        changed
          ? say(
              l,
              'The chat changed. Review the latest reply before continuing.',
              'Chat badal gayi. Pehle naya reply dekhein.',
              'चैट बदल गई है। आगे बढ़ने से पहले नया जवाब देखें।',
              'உரையாடல் மாறிவிட்டது. புதிய பதிலைப் பார்க்கவும்.',
            )
          : say(
              l,
              'Couldn’t confirm the send. Check the chat and try again.',
              'Message check nahi hua. Chat dekhkar dobara bhejein.',
              'संदेश की पुष्टि नहीं हुई। चैट देखकर फिर कोशिश करें।',
              'செய்தி உறுதியாகவில்லை. உரையாடலைப் பார்த்து மீண்டும் முயலவும்.',
            ),
      )
      await data.refetch()
    } finally {
      if (latest.current === nonce) setPending(undefined)
    }
  }
  const stopping = sending?.text === 'STOP'
  const visible =
    sending && sending.version === x.version && x.phase !== 'opted_out'
      ? [...x.messages, sending]
      : x.messages
  return (
    <>
      <div className="chat-app" lang={l === 'hinglish' ? 'hi-Latn' : l}>
        <div className="customer-head">
          <div className="merchant-avatar">
            <img alt="" width="31" height="31" src="/mark.svg" />
          </div>
          <div>
            <b>Dellivery</b>
            <span>
              {human
                ? say(l, 'Support team', 'Support team', 'सहायता टीम', 'உதவி குழு')
                : say(l, 'AI assistant', 'AI assistant', 'AI सहायक', 'AI உதவியாளர்')}{' '}
              · {x.awb}
            </span>
          </div>
          {!terminal && (
            <Picker
              icon={<Globe2 />}
              className="chat-lang"
              label="Language"
              value={l}
              onChange={(v) => send(nativeNames[v as Lang])}
              options={x.languages.map((lang) => ({ value: lang, label: nativeNames[lang] }))}
              disabled={!!sending || human}
            />
          )}
        </div>
        <div
          ref={scroll}
          className="customer-body"
          role="region"
          tabIndex={0}
          aria-label={say(l, 'Chat history', 'Chat ke messages', 'बातचीत', 'உரையாடல்')}
        >
          <div className="chat-note">
            {say(
              l,
              'Demo chat · Use fictional details',
              'Demo chat · Sample data hi dein',
              'डेमो चैट · काल्पनिक जानकारी दें',
              'சோதனை · கற்பனை விவரங்கள் மட்டும்',
            )}
          </div>
          <ChatLog
            messages={visible}
            pending={sending?.id}
            typing={Boolean(sending) && !human && !terminal}
            customer
          />
        </div>
        {problem && x.phase !== 'opted_out' && (
          <div className="chat-warning" role="alert">
            {problem}
            <button aria-label="Dismiss" onClick={() => setProblem('')}>
              <X />
            </button>
          </div>
        )}
        {terminal || (testPanel && human) ? (
          <div className="customer-end">
            <ShieldCheck size={17} />
            {human && testPanel
              ? say(
                  l,
                  'Test handoff · No operator notified',
                  'Test handoff · Team ko nahi bataya',
                  'परीक्षण पूरा · टीम को सूचना नहीं भेजी',
                  'சோதனை முடிந்தது · குழுவுக்கு அறிவிக்கவில்லை',
                )
              : x.phase === 'opted_out'
                ? say(
                    l,
                    'Messages stopped',
                    'Messages band hain',
                    'संदेश बंद हैं',
                    'செய்திகள் நிறுத்தப்பட்டன',
                  )
                : say(l, 'Conversation closed', 'Chat band hai', 'चैट समाप्त हुई', 'உரையாடல் முடிந்தது')}
            {x.phase !== 'opted_out' && (
              <button className="stop-option" disabled={stopping} onClick={() => open('stop')}>
                {say(l, 'Stop messages', 'Messages band karein', 'संदेश बंद करें', 'செய்திகளை நிறுத்து')}
              </button>
            )}
          </div>
        ) : (
          <div className="customer-composer">
            {human ? (
              <div className="support-note">
                <Headset />
                {x.owner
                  ? say(
                      l,
                      'A person is handling this chat',
                      'Team member chat mein hai',
                      'टीम का सदस्य चैट में है',
                      'குழு உறுப்பினர் உரையாடலில் உள்ளார்',
                    )
                  : say(
                      l,
                      'Waiting for the delivery team',
                      'Delivery team ka intezaar hai',
                      'टीम का इंतज़ार है',
                      'குழுவிற்காக காத்திருக்கிறது',
                    )}
              </div>
            ) : x.phase === 'syncing' ? (
              <div className="support-note">
                <LoaderCircle className="spin" />
                {say(
                  l,
                  'Checking with Dellivery…',
                  'Check kar rahe hain…',
                  'जाँच चल रही है…',
                  'சரிபார்க்கிறோம்…',
                )}
              </div>
            ) : (
              <QuickActions chat={x} open={open} send={send} busy={Boolean(sending)} />
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault()
                send(text)
              }}
            >
              <textarea
                rows={1}
                maxLength={1600}
                aria-label="Customer message"
                placeholder={say(
                  l,
                  'Type a message',
                  'Message likhein',
                  'संदेश लिखें',
                  'செய்தி எழுதுங்கள்',
                )}
                value={text}
                onChange={(e) => draft(e.target.value)}
                readOnly={!!sending}
                autoComplete="off"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    send(text)
                  }
                }}
              />
              <button disabled={!text.trim() || !!sending} aria-label="Send message">
                <SendHorizontal />
              </button>
            </form>
            <button className="stop-option" disabled={stopping} onClick={() => open('stop')}>
              {say(l, 'Stop messages', 'Messages band karein', 'संदेश बंद करें', 'செய்திகளை நிறுத்து')}
            </button>
          </div>
        )}
        {view &&
          (view === 'stop'
            ? x.phase !== 'opted_out'
            : !terminal && !human && x.phase !== 'syncing') && (
            <Edit x={x} part={view} close={() => open(null)} send={send} key={view} />
          )}
      </div>
      {testPanel?.(x, !!sending)}
    </>
  )
}

export default function Customer({
  id,
  token,
  preview = false,
  onReady,
}: {
  id: string
  token?: string
  preview?: boolean
  onReady?: (v: boolean) => void
}) {
  const [ready, set] = useState(false)
  const [error, fail] = useState(false)
  useEffect(() => {
    if (!preview) document.title = 'Dellivery · Delivery support'
    const secret = token || location.hash.slice(1)
    if (!secret) {
      set(true)
      return
    }
    if (!preview) history.replaceState(null, '', location.pathname)
    request('/chat/' + id + '/redeem', { token: secret })
      .then(() => {
        cache.removeQueries({ queryKey: ['/chat/' + id] })
        set(true)
        onReady?.(true)
      })
      .catch(() => fail(true))
  }, [id, token])
  const room = error ? (
    <Empty
      title="Link unavailable"
      body="This one-time link may have expired. Open a new link from the rescue inbox."
    />
  ) : ready ? (
    <Room id={id} />
  ) : (
    <Loading label="Opening private chat…" />
  )
  return preview ? (
    room
  ) : (
    <main className="customer-page">
      <div className="phone-shell">{room}</div>
    </main>
  )
}
