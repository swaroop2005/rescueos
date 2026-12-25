import { useState } from 'react'
import {
  ArrowRight,
  Scale,
  CheckCircle2,
  FlaskConical,
  IndianRupee,
  Play,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import diagnostic from '../../evaluation/intent-snapshot.json'
import type { EvalCase, EvalRun } from '../../shared/console'
import { useLive, useMetrics } from '../api'
import { count, humanize, languages, stamp } from '../format'
import {
  Title,
  Picker,
  Button,
  Help,
  Modal,
  Loading,
  Pager,
  Empty,
  Failed,
  langOptions,
  cn,
} from '../components/ui'

const outcomeLabels: Record<string, string> = {
  reattempt: 'Reattempt',
  address_update: 'Address correction',
  prepaid: 'Prepaid',
  rto: 'Return',
  no_reply: 'No reply',
  close_politely: 'Abuse',
  redirect: 'Off topic',
  no_promise: 'No promise',
  opt_out: 'Opt-out',
}
const label = (code: string) => outcomeLabels[code] ?? humanize(code)
export default function Lab() {
  const reports = useLive<EvalRun[]>('/desk/reports', 240)
  const stats = useMetrics()
  const [compare, showComparison] = useState(false)
  const [run, choose] = useState('')
  const r = reports.data?.find((v) => v.id === run) ?? reports.data?.[0]
  const [lang, setLang] = useState('')
  const [kind, setKind] = useState('')
  const [page, setPage] = useState(1)
  const [failedOnly, fail] = useState(false)
  const [example, inspect] = useState<EvalCase>()
  const rows = (r?.results ?? []).filter(
    (i) => (!lang || lang === i.lang) && (!kind || i.expected === kind) && (!failedOnly || !i.pass),
  )
  const usage = r?.summary.inference
  const per = stats.data?.positive ? stats.data.cost / stats.data.positive : null
  return (
    <>
      <Title name="Agent lab" description="Reproducible checks on the supplied pilot conversations">
        <div className="controls lab-controls">
          <Button variant="outline" onClick={() => showComparison(true)}>
            <Scale />
            Compare models
          </Button>
          {r && (
            <Picker
              icon={<FlaskConical />}
              label="Evaluation run"
              options={reports.data!.map((v) => ({
                value: v.id,
                label: (v.mode === 'hosted' ? 'Hosted AI' : 'Offline') + ' · ' + stamp(v.at),
              }))}
              value={r.id}
              onChange={(id) => {
                choose(id)
                setPage(1)
              }}
            />
          )}
        </div>
      </Title>
      {compare && <Comparison close={() => showComparison(false)} />}
      {reports.isError ? (
        <Failed retry={reports.refetch} />
      ) : !reports.data ? (
        <Loading />
      ) : !r ? (
        <Empty title="No evaluation runs yet" />
      ) : (
        <>
          <div className="lab-grid">
            <section className="card lab-summary">
              <div className="inline-title">
                <CheckCircle2 />
                <h2>Outcome accuracy</h2>
              </div>
              <strong>
                {((100 * r.summary.passed) / r.summary.total).toLocaleString('en-IN', {
                  maximumFractionDigits: 2,
                })}
                %
              </strong>
              <p>
                {r.summary.passed} passed · {r.summary.total - r.summary.passed} failed ·{' '}
                {r.summary.distinct} distinct sequences
              </p>
              <div className="progress-line">
                <i style={{ width: (100 * r.summary.passed) / r.summary.total + '%' }} />
              </div>
            </section>
            <section className="card lab-summary">
              <div className="inline-title">
                <Sparkles />
                <h2>Model inference</h2>
                <Help>
                  Calls include unavailable requests. Times and estimates cover successful model
                  responses. Only approved vocabulary is shared. Local checks keep working during an
                  outage.
                </Help>
              </div>
              <strong>{(usage?.calls ?? 0) + (usage?.errors ?? 0)} calls</strong>
              <p>
                {r.mode === 'hosted'
                  ? `Gemma ${usage?.gemma} · Qwen ${usage?.qwen} · ${usage?.errors} unavailable`
                  : 'Offline replay · no model calls'}
              </p>
              <p>
                {usage?.calls
                  ? Math.round(usage.duration / usage.calls) +
                    ' ms avg. · ₹' +
                    usage.estimated.toFixed(3) +
                    ' est. per run'
                  : 'Deterministic fallback'}
              </p>
            </section>
            <section className="card lab-summary">
              <div className="inline-title">
                <IndianRupee />
                <h2>Cost per recovery</h2>
                <Help>
                  Live sandbox AI list-price estimate at ₹85 per USD ÷ unique verified positive
                  shipments. No voice, paid messaging or labour included. Actual pilot spend is ₹0
                  on free tiers.
                </Help>
              </div>
              <strong>{per === null ? '—' : '₹' + per.toFixed(4)}</strong>
              <p>Est. inference · {count(stats.data?.positive ?? 0)} verified demo recoveries</p>
              <p>Actual provider spend · ₹0</p>
            </section>
          </div>
          <div className="report-meta">
            <ShieldCheck />
            <p>
              <b>
                {r.mode === 'hosted'
                  ? 'Hosted models, simulated TMS'
                  : 'Offline engine, simulated TMS'}
              </b>{' '}
              · Fixed clock on 21 Dec 2026. Includes duplicate scenarios and silence. The pack was
              inspected during design. These scores measure the supplied scenarios. Actual delivery
              success needs courier data. <span className="mono">Rev {r.revision.slice(0, 7)}</span>
            </p>
          </div>
          <div className="lab-chart-grid">
            <div className="card lab-panel">
              <h2>Results by language</h2>
              {langOptions.map((o) => {
                const all = r.results.filter((x) => x.lang === o.value)
                const ok = all.filter((x) => x.pass).length
                return (
                  <button
                    key={o.value}
                    onClick={() => {
                      setLang(lang === o.value ? '' : o.value)
                      setPage(1)
                    }}
                    className={cn('lang-line', lang === o.value && 'pressed')}
                  >
                    <span>{o.label}</span>
                    <div className="progress-line">
                      <i style={{ width: (100 * ok) / Math.max(1, all.length) + '%' }} />
                    </div>
                    <b>
                      {ok} / {all.length}
                    </b>
                  </button>
                )
              })}
            </div>
            <div className="card lab-panel">
              <h2>Outcome checks</h2>
              <div className="outcome-grid">
                {Object.keys(outcomeLabels).map((k) => {
                  const all = r.results.filter((r) => r.expected === k)
                  return (
                    <button
                      key={k}
                      aria-pressed={kind === k}
                      onClick={() => {
                        setKind(kind === k ? '' : k)
                        setPage(1)
                      }}
                    >
                      <span>{label(k)}</span>
                      <b>
                        {all.filter((x) => x.pass).length} / {all.length}
                      </b>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
          <section className="card lab-table">
            <div className="toolbar">
              <h2 className="mr-auto">Scenario traces</h2>
              <Picker
                label="Language"
                options={[{ label: 'All languages', value: '' }, ...langOptions]}
                value={lang}
                onChange={(v) => {
                  setLang(v)
                  setPage(1)
                }}
              />
              <Picker
                label="Outcome"
                options={[
                  { label: 'All outcomes', value: '' },
                  ...Object.entries(outcomeLabels).map(([value, label]) => ({ value, label })),
                ]}
                value={kind}
                onChange={(v) => {
                  setKind(v)
                  setPage(1)
                }}
              />
              <Button
                variant={failedOnly ? 'primary' : 'outline'}
                onClick={() => {
                  fail(!failedOnly)
                  setPage(1)
                }}
              >
                Failures only
              </Button>
            </div>
            {!rows.length ? (
              <Empty
                title="No matching scenarios"
                action={
                  <Button
                    onClick={() => {
                      setLang('')
                      setKind('')
                      fail(false)
                      setPage(1)
                    }}
                  >
                    Show all
                  </Button>
                }
              />
            ) : (
              <>
                <div className="scroll-table">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Scenario</th>
                        <th>Language</th>
                        <th>Expected</th>
                        <th>Observed</th>
                        <th>Result</th>
                        <th>Trace</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.slice((page - 1) * 12, page * 12).map((row) => (
                        <tr key={row.id} onClick={() => inspect(row)}>
                          <td className="mono">#{row.id}</td>
                          <td>{languages[row.lang]}</td>
                          <td>{label(row.expected)}</td>
                          <td>{label(row.actual)}</td>
                          <td>
                            <span className={'tag ' + (row.pass ? 'green' : 'orange')}>
                              {row.pass ? 'Pass' : 'Fail'}
                            </span>
                          </td>
                          <td>
                            <Button variant="link" aria-label={'Replay scenario ' + row.id}>
                              <Play size={12} />
                              Replay
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <Pager page={page} total={rows.length} limit={12} change={setPage} />
              </>
            )}
          </section>
          {example && <Replay example={example} close={() => inspect(undefined)} />}
        </>
      )}
    </>
  )
}
function Replay({ example: e, close }: { example: EvalCase; close: () => void }) {
  const [index, step] = useState(0)
  return (
    <Modal
      open
      onClose={close}
      title={'Scenario #' + e.id + ' · ' + languages[e.lang]}
      subtitle="Recorded steps from the benchmark. No new API calls."
    >
      <div className="modal-content">
        <ol className="journal replay">
          {e.trace.map((s, i) => (
            <li key={i} className={i > index ? 'dim' : ''}>
              <span />
              <strong>{s}</strong>
            </li>
          ))}
        </ol>
        <p>
          Expected {label(e.expected)} · Observed {label(e.actual)}
        </p>
        {e.errors.length > 0 && <p>Mismatch in {e.errors.join(', ')}</p>}
        <Button
          className="mt-4"
          variant="primary"
          onClick={() => step((index + 1) % e.trace.length)}
        >
          {index === e.trace.length - 1 ? 'Restart' : 'Next step'}
          <ArrowRight />
        </Button>
      </div>
    </Modal>
  )
}

function Comparison({ close }: { close: () => void }) {
  const metrics: [string, (run: (typeof diagnostic.runs)[number]) => string][] = [
    ['Intent matches', (r) => r.correct + ' / ' + r.total],
    ...(['en', 'hinglish', 'hi', 'ta'] as const).map(
      (key): [string, (run: (typeof diagnostic.runs)[number]) => string] => [
        languages[key],
        (r) => r.byLanguage[key] + ' / 6',
      ],
    ),
    ['Unavailable', (r) => String(r.unavailable)],
    ['Median time', (r) => Math.round(r.medianMs) + ' ms'],
    ['Est. AI cost', (r) => '₹' + r.estimated.toFixed(3)],
  ]
  return (
    <Modal
      open
      onClose={close}
      title="Compare models"
      className="comparison"
      subtitle={'Recorded intent check · ' + diagnostic.recorded}
    >
      <div className="modal-content">
        <p>
          Two models read the same 24 fictional requests. Each language has six examples. This
          separate test looks at intent only and makes no TMS changes.
        </p>
        <table aria-label="Intent recognition results">
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">Gemma</th>
              <th scope="col">Qwen</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map(([name, read]) => (
              <tr key={name}>
                <th scope="row">{name}</th>
                {diagnostic.runs.map((r) => (
                  <td key={r.provider}>{read(r)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <h3>Where they differed</h3>
        <p>
          <span lang="ta">மனிதர் உதவி வேண்டும்</span> means “I need human help”. Gemma was unsure. Qwen
          recognised the handoff. RescueOS also checks for explicit requests for a person before
          calling either model.
        </p>
        <h3>How to read this check</h3>
        <p>
          Gemma 4 26B A4B handles the first pass. Qwen 3.8 27B is the fallback. Times cover provider
          calls. Costs estimate all 24 inputs and outputs at ₹85 per USD. One small run cannot
          predict customer outcomes.
        </p>
        <a
          href="https://github.com/swaroop2005/rescueos/blob/main/evaluation/interpretation.ts"
          target="_blank"
          rel="noreferrer"
        >
          Inspect test phrases and scoring <ArrowRight size={14} />
        </a>
      </div>
    </Modal>
  )
}
