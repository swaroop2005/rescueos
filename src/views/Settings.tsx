import { useState } from 'react'
import { Check, ArrowDown, ArrowRight, ArrowUp, LockKeyhole, RotateCcw, Store } from 'lucide-react'
import { toast } from 'sonner'
import type { Profile } from '../../shared/console'
import type { Policy, Reason } from '../../shared/domain'
import type { Lang } from '../../shared/interpret'
import { opening } from '../../server/agent/copy'
import { notifyError, request, reloadDesk } from '../api'
import { Button, Picker, Title, langOptions, reasonOptions } from '../components/ui'
import { nativeNames } from '../format'
import BrandTest, { type Scenario } from './BrandTest'
import '../settings.css'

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

// Only the first language has a special meaning. Actions form an unordered set.
function matches(a: Policy, b: Policy) {
  return (
    a.tone === b.tone &&
    a.remindAfter === b.remindAfter &&
    a.escalateAfter === b.escalateAfter &&
    a.allowed.length === b.allowed.length &&
    a.allowed.every((k) => b.allowed.includes(k)) &&
    a.languages.join() === b.languages.join()
  )
}

function languageChoices(languages: Lang[]) {
  return languages.map((value) => ({ value, label: nativeNames[value] }))
}

function Preview({
  brand,
  policy,
  valid,
  saving,
}: {
  brand: string
  policy: Policy
  valid: boolean
  saving: boolean
}) {
  const [test, openTest] = useState<Scenario>()
  const [reason, selectReason] = useState<Reason>('COD_NOT_READY')
  const [language, selectLanguage] = useState<Lang>()
  const preference = language && policy.languages.includes(language) ? language : undefined
  const lang = preference ?? policy.languages[0]!
  const message = opening(
    { brand, reason, awb: '1234', city: '', remark: '', policy },
    lang,
    !preference,
  )
  return (
    <aside className="settings-side" id="opening-preview" tabIndex={-1}>
      <section>
        <div className="policy-heading">
          <h2>Opening preview</h2>
          <a className="settings-jump" href="#edit-brand">
            Edit <ArrowUp />
          </a>
        </div>
        <p>See what a customer of {brand} would receive.</p>
        <div className="preview-selectors">
          <Picker
            className="compact-picker"
            label="Example delivery issue"
            options={reasonOptions}
            value={reason}
            onChange={(v) => selectReason(v as Reason)}
          />
          <Picker
            className="compact-picker"
            label="Example language"
            options={[{ value: '', label: 'No preference' }, ...languageChoices(policy.languages)]}
            value={preference || ''}
            onChange={(v) => selectLanguage(v ? (v as Lang) : undefined)}
          />
        </div>
        <div className="policy-preview" aria-live="polite" aria-atomic="true">
          <p lang={lang === 'hinglish' ? 'hi-Latn' : lang}>{message}</p>
        </div>
        <div className="try-policy">
          <Button
            variant="primary"
            disabled={!valid || saving}
            aria-describedby="trial-note"
            onClick={() => openTest({ brand, policy, reason, language: preference })}
          >
            Test configuration <ArrowRight />
          </Button>
          <p id="trial-note">
            {valid
              ? 'Try this draft in a private chat. Each test uses a fresh sandbox shipment and stays out of shared reports.'
              : 'Fix the reminder and handover times to start a test.'}
          </p>
        </div>
        {test && <BrandTest scenario={test} close={() => openTest(undefined)} />}
      </section>
      <section className="fixed-rules">
        <div className="policy-heading">
          <h3>Always on</h3>
          <LockKeyhole size={15} />
        </div>
        <ul>
          {[
            'STOP ends future contact',
            'Personal details stay out of AI prompts',
            'No discounts or refund promises',
            'Confirmation before a shipment change',
          ].map((line) => (
            <li key={line}>
              <Check size={15} />
              {line}
            </li>
          ))}
        </ul>
      </section>
    </aside>
  )
}

export default function Settings({ profile, access }: Props) {
  const brands = Object.keys(profile.policies).sort((a, b) => a.localeCompare(b))
  const [brand, choose] = useState(brands[0])
  // Switching between brands keeps previews separate until this page unmounts.
  const [drafts, change] = useState<Record<string, Policy>>({})
  const [busy, save] = useState(false)
  if (!brand || !profile.policies[brand]) return <p>No brand policies available.</p>
  const original = profile.policies[brand]
  const draft = drafts[brand] ?? original
  const edited = !matches(original, draft)
  function reset() {
    change((prev) => {
      const next = { ...prev }
      delete next[brand!]
      return next
    })
  }
  function set(p: Policy) {
    if (matches(p, original!)) reset()
    else change((prev) => ({ ...prev, [brand!]: p }))
  }
  const reminderOK =
    Number.isInteger(draft.remindAfter) && draft.remindAfter >= 5 && draft.remindAfter <= 720
  const handoverOK =
    Number.isInteger(draft.escalateAfter) &&
    draft.escalateAfter >= 10 &&
    draft.escalateAfter <= 1440 &&
    draft.escalateAfter > draft.remindAfter
  const timeOK = reminderOK && handoverOK
  const update = async () => {
    if (!timeOK || !profile.admin || busy || !edited) return
    try {
      save(true)
      await request('/desk/policy', { brand, policy: draft })
      await reloadDesk()
      reset()
      toast.success(brand + ' settings saved')
    } catch (e) {
      notifyError(e)
    } finally {
      save(false)
    }
  }
  return (
    <>
      <Title name="Brand settings" description="Choose how each brand handles a missed delivery.">
        <div className="brand-tools">
          <Picker
            label="Brand"
            icon={<Store size={16} />}
            options={brands.map((value) => ({ value, label: value }))}
            value={brand}
            onChange={choose}
            disabled={busy}
          />
          <a href="#opening-preview" className="settings-jump">
            Preview &amp; test <ArrowDown />
          </a>
        </div>
      </Title>
      <div className="settings-layout">
        <div id="edit-brand" tabIndex={-1} className="settings-main">
          {!profile.admin && (
            <div className="preview-note">
              <span>
                <b>Preview mode</b> Test any change privately. Only the owner can save it for
                everyone.
              </span>
              <Button variant="link" size="sm" onClick={access}>
                Owner access
              </Button>
            </div>
          )}
          <fieldset disabled={busy}>
            <legend className="sr-only">Assistant settings for {brand}</legend>
            <section>
              <h2>Opening tone</h2>
              <div role="group" aria-label="Opening tone" className="tones">
                {tones.map((t) => (
                  <button
                    key={t}
                    aria-label={t}
                    aria-pressed={draft.tone === t}
                    onClick={() => set({ ...draft, tone: t })}
                  >
                    {t}
                  </button>
                ))}
              </div>
              <h3>Available languages</h3>
              <div className="language-toggles" role="group" aria-label="Available languages">
                {langOptions.map((o) => {
                  const lang = o.value as Lang
                  const active = draft.languages.includes(lang)
                  return (
                    <button
                      key={lang}
                      aria-pressed={active}
                      disabled={active && draft.languages.length === 1}
                      onClick={() => set({ ...draft, languages: toggle(draft.languages, lang) })}
                    >
                      <span>{active && <Check />}</span>
                      {nativeNames[lang]}
                    </button>
                  )
                })}
              </div>
              <div className="fallback-language">
                <div>
                  <b>Default language</b>
                  <p>Used when the customer has no preference.</p>
                </div>
                <Picker
                  className="compact-picker"
                  label="Default language"
                  options={languageChoices(draft.languages)}
                  value={draft.languages[0]!}
                  disabled={busy || draft.languages.length === 1}
                  onChange={(v) =>
                    set({
                      ...draft,
                      languages: [v as Lang, ...draft.languages.filter((l) => l !== v)],
                    })
                  }
                />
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
                Both timers start at the first message. Each chat gets one reminder at most. You can
                skip the wait in a private test.
              </p>
              <div className="timer-grid">
                {(['remindAfter', 'escalateAfter'] as const).map((key, i) => (
                  <label key={key}>
                    {i ? 'Hand over after' : 'Remind after'}
                    <span>
                      <input
                        type="number"
                        inputMode="numeric"
                        className="input"
                        value={draft[key] || ''}
                        min={i ? 10 : 5}
                        max={i ? 1440 : 720}
                        aria-invalid={i ? !handoverOK : !reminderOK}
                        aria-describedby={timeOK ? undefined : 'timer-warning'}
                        onChange={(e) => set({ ...draft, [key]: Number(e.target.value) })}
                      />
                      min
                    </span>
                  </label>
                ))}
              </div>
              {!timeOK && (
                <p className="error-text" id="timer-warning" role="alert">
                  {!reminderOK
                    ? 'Enter a reminder between 5 and 720 minutes.'
                    : draft.escalateAfter <= draft.remindAfter
                      ? 'Set handover later than the reminder.'
                      : 'Enter a handover between 10 and 1,440 minutes.'}
                </p>
              )}
            </section>
          </fieldset>
          <footer>
            <Button size="sm" disabled={!edited || busy} onClick={reset}>
              <RotateCcw />
              Reset
            </Button>
            {profile.admin ? (
              <Button variant="primary" busy={busy} disabled={!edited || !timeOK} onClick={update}>
                Save changes
              </Button>
            ) : (
              <a href="#opening-preview" className="settings-jump">
                Preview &amp; test <ArrowDown />
              </a>
            )}
          </footer>
        </div>
        <Preview key={brand} brand={brand} policy={draft} valid={timeOK} saving={busy} />
      </div>
    </>
  )
}
