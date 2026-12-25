import { useState } from 'react'
import {
  Building2,
  Check,
  LockKeyhole,
  ShieldCheck,
  TimerReset,
  Eye,
  Languages,
  MessageCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import type { Profile } from '../../shared/console'
import type { Policy } from '../../shared/domain'
import { opening } from '../../server/agent/copy'
import { notifyError, request, reloadDesk } from '../api'
import { Button, Picker, Title, langOptions } from '../components/ui'
import { nativeNames } from '../format'

type Props = { profile: Profile; access: () => void }
const allowedActions = [
  ['reattempt', 'Reschedule delivery', 'Offer eligible dates and three time slots.'],
  ['address', 'Correct an address', 'Check the PIN code and collect a landmark.'],
  ['payment-mode', 'Switch to prepaid', 'Let the transport system request payment.'],
  ['rto', 'Return to origin', 'Require explicit confirmation of a return.'],
] as const
const tones = ['friendly', 'formal', 'concise'] as const
function toggle<T>(list: T[], item: T) {
  return list.includes(item) ? list.filter((v) => v !== item) : [...list, item]
}
export default function Settings({ profile, access }: Props) {
  const brands = Object.keys(profile.policies).sort((a, b) => a.localeCompare(b))
  const [brand, choose] = useState(brands[0])
  if (!brand) return <p>No brand policies available.</p>
  return (
    <>
      <Title name="Brand settings" description="Tailor the assistant to each brand in the sandbox.">
        <Picker
          label="Brand"
          icon={<Building2 size={16} />}
          options={brands.map((value) => ({ value, label: value }))}
          value={brand}
          onChange={choose}
        />
      </Title>
      <Editor key={brand} brand={brand} profile={profile} access={access} />
    </>
  )
}
function Editor({ profile, access, brand }: Props & { brand: string }) {
  const original = profile.policies[brand]!
  const [draft, set] = useState<Policy>(original)
  const [busy, save] = useState(false)
  const edited = JSON.stringify(original) !== JSON.stringify(draft)
  const timeOK =
    Number.isInteger(draft.remindAfter) &&
    Number.isInteger(draft.escalateAfter) &&
    draft.remindAfter >= 5 &&
    draft.remindAfter <= 720 &&
    draft.escalateAfter > draft.remindAfter &&
    draft.escalateAfter >= 10 &&
    draft.escalateAfter <= 1440
  const update = async () => {
    if (!timeOK || !profile.admin) return
    try {
      save(true)
      await request('/desk/policy', { brand, policy: draft })
      await reloadDesk()
      toast.success(brand + ' settings saved')
    } catch (e) {
      notifyError(e)
    } finally {
      save(false)
    }
  }
  return (
    <div className="settings-layout">
      <div className="card settings-main">
        <section>
          <h2>Opening tone</h2>
          <div className="tones">
            {tones.map((t) => (
              <button
                key={t}
                aria-pressed={draft.tone === t}
                onClick={() => set({ ...draft, tone: t })}
              >
                <span>{t}</span>
                {t === draft.tone && <Check size={15} />}
              </button>
            ))}
          </div>
          <h3>Available languages</h3>
          <p>Use the first available language when the customer has no preference.</p>
          <div className="language-toggles">
            {langOptions.map((o) => {
              const language = o.value as Policy['languages'][number]
              const active = draft.languages.includes(language)
              return (
                <button
                  key={language}
                  aria-pressed={active}
                  disabled={active && draft.languages.length === 1}
                  onClick={() => set({ ...draft, languages: toggle(draft.languages, language) })}
                >
                  {active ? <Check size={14} /> : <Languages size={14} />}
                  {nativeNames[language]}
                </button>
              )
            })}
          </div>
        </section>
        <section>
          <h2>Allowed actions</h2>
          <p>Requests outside this list go to an operator.</p>
          {allowedActions.map(([kind, title, detail]) => (
            <label key={kind} className="action-choice">
              <span>
                <b>{title}</b>
                <small>{detail}</small>
              </span>
              <button
                type="button"
                aria-label={title}
                role="switch"
                aria-checked={draft.allowed.includes(kind)}
                className="switch"
                onClick={() => set({ ...draft, allowed: toggle(draft.allowed, kind) })}
              >
                <i />
              </button>
            </label>
          ))}
        </section>
        <section>
          <h2>When a customer doesn’t reply</h2>
          <p>
            Timers run from the opening message. Changes apply to waiting chats. Each chat gets at
            most one reminder.
          </p>
          <div className="timer-grid">
            {(['remindAfter', 'escalateAfter'] as const).map((key, i) => (
              <label key={key}>
                {i ? 'Hand over after' : 'Remind after'}
                <span>
                  <input
                    type="number"
                    className="input"
                    value={draft[key] || ''}
                    min={i ? 10 : 5}
                    max={i ? 1440 : 720}
                    onChange={(e) => set({ ...draft, [key]: Number(e.target.value) })}
                  />{' '}
                  min
                </span>
              </label>
            ))}
          </div>
          {!timeOK && (
            <p className="error-text" role="alert">
              Set a reminder from 5 to 720 minutes and a later handover from 10 to 1,440 minutes.
            </p>
          )}
        </section>
        <footer>
          <Button variant="ghost" size="sm" disabled={!edited} onClick={() => set(original)}>
            <TimerReset />
            Reset
          </Button>
          {profile.admin ? (
            <Button variant="primary" busy={busy} disabled={!edited || !timeOK} onClick={update}>
              Save changes
            </Button>
          ) : (
            <Button onClick={access}>
              <LockKeyhole />
              Owner access
            </Button>
          )}
        </footer>
      </div>
      <aside>
        {!profile.admin && (
          <div className="preview-note">
            <Eye />
            <span>
              <b>Preview mode</b>Try different settings here. Only the owner can save changes.
            </span>
          </div>
        )}
        <div className="card settings-side">
          <h2>
            <MessageCircle />
            Opening preview
          </h2>
          <div className="policy-preview">
            <p>
              {opening(
                {
                  brand,
                  reason: draft.allowed.includes('payment-mode')
                    ? 'COD_NOT_READY'
                    : 'CUSTOMER_NOT_REACHABLE',
                  awb: '1234',
                  city: '',
                  remark: '',
                  policy: draft,
                },
                draft.languages[0]!,
                true,
              )}
            </p>
          </div>
          <p>
            Example for {brand} · {nativeNames[draft.languages[0]!]}
          </p>
        </div>
        <div className="card settings-side">
          <h2>
            <ShieldCheck />
            Every brand
          </h2>
          {[
            'STOP ends future contact',
            'Personal details stay out of AI prompts',
            'No discounts or refund promises',
            'Confirmation before a shipment change',
          ].map((line) => (
            <div className="safety-item" key={line}>
              <Check />
              {line}
            </div>
          ))}
        </div>
      </aside>
    </div>
  )
}
