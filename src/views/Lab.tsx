import { useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronRight, Scale, Play } from 'lucide-react'
import diagnostic from '../../evaluation/intent-snapshot.json'
import type { EvalCase, EvalRun } from '../../shared/console'
import { useLive, useMetrics } from '../api'
import { count, languages, stamp } from '../format'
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
} from '../components/ui'
import { Coverage, label, outcomeLabels } from './Coverage'
import '../lab.css'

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
  const section = useRef<HTMLElement>(null)
  function review(language: string, outcome: string) {
    setLang(language)
    setKind(outcome)
    setPage(1)
    fail(false)
    requestAnimationFrame(() => {
      section.current?.focus({ preventScroll: true })
      section.current?.scrollIntoView({
        block: 'start',
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    })
  }
  const usage = r?.summary.inference
  const per = stats.data?.positive ? stats.data.cost / stats.data.positive : null
  return (
    <>
      <Title
        name="Agent lab"
        description="Replay the supplied pilot conversations and inspect the results."
      >
        <div className="controls lab-controls">
          <Button variant="outline" onClick={() => showComparison(true)}>
            <Scale />
            Compare models
          </Button>
          {r && (
            <Picker
              label="Evaluation run"
              options={reports.data!.map((v) => ({
                value: v.id,
                label:
                  (v.mode === 'hosted' ? 'Hosted' : 'Offline') + ' · ' + v.revision.slice(0, 7),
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
            <section className="lab-summary">
              <div className="inline-title">
                <h2>Outcome accuracy</h2>
                <Help>
                  The share of supplied scenarios matching the expected outcome and its checks.
                  These examples informed development. This is a regression test.
                </Help>
              </div>
              <strong>
                {((100 * r.summary.passed) / r.summary.total).toLocaleString('en-IN', {
                  maximumFractionDigits: 2,
                })}
                %
              </strong>
              <p>
                {r.summary.passed} passed · {r.summary.total - r.summary.passed} failed
              </p>
            </section>
            <section className="lab-summary">
              <div className="inline-title">
                <h2>Distinct sequences</h2>
                <Help>
                  The pilot includes repeated customer messages and silent conversations. Each row
                  still has its own outcome check.
                </Help>
              </div>
              <strong>{r.summary.distinct}</strong>
              <p>Across {r.summary.total} scenarios</p>
            </section>
            <section className="lab-summary">
              <div className="inline-title">
                <h2>Model calls</h2>
                <Help>
                  {'Includes interpretation and reply writing. Duration and cost cover completed calls. Reused wording adds no inference cost.' +
                    (r.summary.reusedInputs
                      ? ' This replay also reused ' +
                        r.summary.reusedInputs +
                        ' identical masked requests.'
                      : '')}
                </Help>
              </div>
              <strong>{(usage?.calls ?? 0) + (usage?.errors ?? 0)}</strong>
              <p>
                {r.mode === 'hosted'
                  ? `Gemma ${usage?.gemma ?? 0} · Qwen ${usage?.qwen ?? 0} · ${usage?.errors ?? 0} unavailable`
                  : 'Offline replay'}
              </p>
            </section>
            <section className="lab-summary">
              <div className="inline-title">
                <h2>Cost per recovery</h2>
                <Help>
                  Estimated inference cost in the live demo divided by distinct verified recoveries
                  at ₹85 per US dollar. Excludes voice, messaging and staff costs. Pilot spend is
                  ₹0.
                </Help>
              </div>
              <strong>{per === null ? '—' : '₹' + per.toFixed(4)}</strong>
              <p>
                {stats.isError
                  ? 'Live estimate unavailable'
                  : stats.data
                    ? 'Est. for ' + count(stats.data.positive) + ' live demo recoveries'
                    : 'Checking live recoveries…'}
              </p>
            </section>
          </div>
          <div className="report-meta">
            <p>
              <b>
                {r.mode === 'hosted'
                  ? 'Hosted models, simulated TMS'
                  : 'Offline engine, simulated TMS'}
              </b>
              {usage?.calls
                ? ' · ' +
                  Math.round(usage.duration / usage.calls) +
                  ' ms average · ₹' +
                  usage.estimated.toFixed(3) +
                  ' est. per run'
                : ''}
            </p>
            {r.mode === 'hosted' && r.summary.writing && (
              <p>
                <b>AI wording</b> · {r.summary.writing.generated} fresh · {r.summary.writing.reused}{' '}
                reused · {r.summary.writing.rejected + r.summary.writing.unavailable} fallback
              </p>
            )}
            <p>Imported {stamp(r.at)} IST</p>
          </div>
          <Coverage results={r.results} lang={lang} kind={kind} select={review} />
          <section
            id="traces"
            className="lab-table"
            ref={section}
            tabIndex={-1}
            aria-labelledby="traces-title"
          >
            <div className="toolbar">
              <h2 id="traces-title">
                Scenario traces <span aria-live="polite">{rows.length}</span>
              </h2>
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
                aria-pressed={failedOnly}
                variant="outline"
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
                title={failedOnly ? 'No failures in this selection' : 'No matching scenarios'}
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
                  <table className="data-table" aria-label="Recorded scenarios">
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
                          <td className="mono">
                            #{row.id}
                            <small>{languages[row.lang]}</small>
                          </td>
                          <td>{languages[row.lang]}</td>
                          <td>
                            {label(row.expected)}
                            {!row.pass && <small>Observed {label(row.actual)}</small>}
                          </td>
                          <td>{label(row.actual)}</td>
                          <td>
                            <span className={'tag ' + (row.pass ? 'green' : 'orange')}>
                              {row.pass ? 'Pass' : 'Fail'}
                            </span>
                          </td>
                          <td>
                            <Button variant="link" aria-label={'Replay scenario ' + row.id}>
                              Replay <ChevronRight size={15} />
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
          <p className="footnote">
            The pilot set informed development and includes repeated and silent conversations. We
            tested it with a simulated transport system and a fixed clock on{' '}
            {new Date(r.summary.date).toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              timeZone: 'Asia/Kolkata',
            })}
            . Delivery success requires a courier scan.
          </p>
          {example && <Replay example={example} close={() => inspect(undefined)} />}
        </>
      )}
    </>
  )
}
function Replay({ example: e, close }: { example: EvalCase; close: () => void }) {
  const [index, step] = useState(0)
  const last = e.trace.length - 1
  return (
    <Modal
      open
      onClose={close}
      className="trace-modal"
      title={'Scenario #' + e.id + ' · ' + languages[e.lang]}
      subtitle="Recorded steps from the benchmark. No new API calls."
    >
      <div className="modal-content">
        <ol className="journal replay">
          {e.trace.map((s, i) => (
            <li
              key={i}
              aria-current={i === index ? 'step' : undefined}
              className={i > index ? 'dim' : ''}
            >
              <span />
              <strong>{s}</strong>
            </li>
          ))}
        </ol>
        <dl className="pair-list">
          <div>
            <dt>Expected</dt>
            <dd>{label(e.expected)}</dd>
          </div>
          <div>
            <dt>Observed</dt>
            <dd>{label(e.actual)}</dd>
          </div>
          {e.errors.length > 0 && (
            <div>
              <dt>Mismatch</dt>
              <dd>{e.errors.join(', ')}</dd>
            </div>
          )}
        </dl>
        {last >= 0 && (
          <div className="trace-actions">
            <span aria-live="polite">
              Step {index + 1} of {e.trace.length}
              <span className="sr-only"> · {e.trace[index]}</span>
            </span>
            <Button
              size="icon"
              aria-label="Previous step"
              disabled={index === 0}
              onClick={() => step(index - 1)}
            >
              <ArrowLeft />
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() => step(index === last ? 0 : index + 1)}
            >
              {index === last ? 'Restart' : 'Next step'}
              {index === last ? <Play /> : <ArrowRight />}
            </Button>
          </div>
        )}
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
