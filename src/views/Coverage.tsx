import { useLayoutEffect, useRef, type KeyboardEvent } from 'react'
import { Help, cn } from '../components/ui'
import { humanize, languages } from '../format'
import { useMedia } from '../useMedia'
import type { EvalCase } from '../../shared/console'

export const outcomeLabels: Record<string, string> = {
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
export const label = (code: string) => outcomeLabels[code] ?? humanize(code)
const abbreviations: Record<string, string> = {
  address_update: 'Address',
  en: 'EN',
  hi: 'HI',
  hinglish: 'Hing.',
  ta: 'TA',
}

// The small layout transposes the table. Use the rendered rows and columns
// for keyboard navigation, so ArrowDown always moves to the cell below.
function navigateCells(event: KeyboardEvent<HTMLTableElement>) {
  const source = event.target
  if (!(source instanceof HTMLButtonElement) || event.metaKey || event.ctrlKey || event.altKey)
    return
  const row = source.closest('tr')
  const cell = source.closest('th,td') as HTMLTableCellElement | null
  if (!row || !cell) return
  const { rows } = event.currentTarget
  let x = cell.cellIndex
  let y = row.rowIndex
  switch (event.key) {
    case 'ArrowDown':
      y++
      break
    case 'ArrowUp':
      y--
      break
    case 'ArrowLeft':
      x--
      break
    case 'ArrowRight':
      x++
      break
    case 'Home':
      x = 1
      break
    case 'End':
      x = row.cells.length - 1
      break
    default:
      return
  }
  event.preventDefault()
  rows[y]?.cells[x]?.querySelector('button')?.focus()
}

interface Props {
  results: EvalCase[]
  lang: string
  kind: string
  select: (lang: string, kind: string) => void
}

export function Coverage({ results, lang, kind, select }: Props) {
  const compact = useMedia('(max-width:1000px)')
  const short = useMedia('(max-width:560px)')
  // Transposing remounts each cell. Keep keyboard users on their chosen
  // language and outcome if they rotate a device or resize the window.
  const focusedCell = useRef<string>('')
  useLayoutEffect(() => {
    if (focusedCell.current && document.activeElement === document.body) {
      document.getElementById(focusedCell.current)?.focus()
    }
  }, [compact])
  const languagesShown = Object.keys(languages)
  const outcomes = Object.keys(outcomeLabels)
  const horizontal = compact ? languagesShown : outcomes
  const vertical = compact ? outcomes : languagesShown
  const display = (v: string) => (languages as Record<string, string>)[v] || label(v)
  const title = (v: string) =>
    (v === 'address_update' || short) && abbreviations[v] ? abbreviations[v] : display(v)
  function cell(row: string, column: string, total = false) {
    const language = compact ? column : row
    const outcome = compact ? row : column
    const selected = !!(lang || kind) && lang === language && kind === outcome
    const all = results.filter(
      (v) => (!language || v.lang === language) && (!outcome || v.expected === outcome),
    )
    const passed = all.filter((v) => v.pass).length
    const size = all.length
    const failed = passed < size
    const describe =
      [language && display(language), outcome && label(outcome)].filter(Boolean).join(' · ') ||
      'All scenarios'
    const density = size >= 25 ? 4 : size >= 15 ? 3 : size >= 8 ? 2 : size >= 3 ? 1 : 0
    return (
      <td key={column} className={cn(total && 'total', failed && 'mismatch')}>
        <button
          id={`coverage-${language}-${outcome}`}
          onFocus={(e) => {
            focusedCell.current = e.currentTarget.id
          }}
          onBlur={() => {
            focusedCell.current = ''
          }}
          aria-pressed={selected}
          aria-label={describe + ' · ' + passed + (failed ? '/' : ' of ') + size + ' passed'}
          title={describe + ' · ' + passed + ' of ' + size + ' passed'}
          data-level={!total && !failed ? density : undefined}
          onClick={() => select(language, outcome)}
          disabled={size === 0}
        >
          {failed ? passed + '/' + size : size || '–'}
        </button>
      </td>
    )
  }
  const failures = results.filter((v) => !v.pass).length
  return (
    <section className="coverage" aria-labelledby="coverage-title">
      <div className="coverage-title">
        <div className="inline-title">
          <h2 id="coverage-title">Scenario coverage</h2>
          <Help>
            Choose a count to see those traces. Darker cells have more examples. A fraction shows
            how many passed when a check failed.
          </Help>
        </div>
        <span>
          {failures ? 'Fractions show passed / tested' : 'All ' + results.length + ' passed'}
        </span>
      </div>
      <a href="#traces" className="skip-link">
        Skip to scenario traces
      </a>
      <table onKeyDown={navigateCells}>
        <caption className="sr-only">
          Scenarios by language and expected outcome. Choose a count to filter the results.
        </caption>
        <thead>
          <tr>
            <th scope="col">{compact ? 'Outcome' : 'Language'}</th>
            {horizontal.map((v) => (
              <th scope="col" key={v} aria-label={display(v)} title={display(v)}>
                {title(v)}
              </th>
            ))}
            <th scope="col">Total</th>
          </tr>
        </thead>
        <tbody>
          {vertical.map((v) => (
            <tr key={v}>
              <th scope="row" aria-label={display(v)}>
                {title(v)}
              </th>
              {horizontal.map((key) => cell(v, key))}
              {cell(v, '', true)}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            {horizontal.map((key) => cell('', key, true))}
            {cell('', '', true)}
          </tr>
        </tfoot>
      </table>
      <div className="matrix-hint">
        <p>Select a count to open the matching traces.</p>
        <span className="scale-key" aria-hidden="true">
          Fewer{' '}
          {[0, 1, 2, 3, 4].map((i) => (
            <i key={i} data-level={i} />
          ))}{' '}
          More
        </span>
      </div>
    </section>
  )
}
