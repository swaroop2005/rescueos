import { reasons } from '../shared/domain'
import { languages, phaseNames } from './format'

const option = ([value, label]: [string, string]) => ({ value, label })
export const periods = [
  { value: '1', label: 'Last 24 hours' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '0', label: 'All time' },
]
const phases = [
  { label: 'All statuses', value: '' },
  { label: 'Open', value: 'open' },
  { label: 'Contacted', value: 'contacted' },
  { label: 'Disputed reports', value: 'disputed' },
  { label: 'Recovered', value: 'rescued' },
  { label: 'All dispositions', value: 'terminal' },
  ...Object.entries(phaseNames).map(option),
]
export const defaults = {
  brand: '',
  phase: '',
  reason: '',
  attempt: '',
  lang: '',
  days: '0',
  sort: 'active',
}
export type View = typeof defaults
export const criteria = Object.keys(defaults) as Array<keyof View>
export function choices(brands: string[]) {
  return {
    brand: [
      { label: 'All brands', value: '' },
      ...brands.map((value) => ({ label: value, value })),
    ],
    phase: phases,
    reason: [{ label: 'All issues', value: '' }, ...Object.entries(reasons).map(option)],
    attempt: [
      { value: '', label: 'All attempts' },
      { value: '1', label: 'First attempt' },
      { value: '2', label: 'Second attempt' },
    ],
    lang: [{ label: 'All languages', value: '' }, ...Object.entries(languages).map(option)],
    days: periods,
    sort: [
      { value: 'active', label: 'Recent replies first' },
      { value: 'latest', label: 'Latest attempt' },
      { value: 'oldest', label: 'Oldest attempt' },
      { value: 'priority', label: 'Priority' },
    ],
  }
}
export type Choices = ReturnType<typeof choices>

// Never keep a search, case ID or user-supplied label in browser storage.
// Rebuild exclusively from options offered by the workspace.
export function viewFrom(input: unknown, options: Choices): View {
  const clean = { ...defaults }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return clean
  for (const key of criteria) {
    const value = (input as Record<string, unknown>)[key]
    if (typeof value === 'string' && options[key].some((o) => o.value === value)) clean[key] = value
  }
  return clean
}
export const signature = (view: View) => JSON.stringify(criteria.map((k) => view[k]))
export function describe(view: View, options: Choices) {
  return criteria.flatMap((k) =>
    view[k] === defaults[k]
      ? []
      : options[k].filter((o) => o.value === view[k]).map((o) => o.label),
  )
}
export const limit = 12
export function readViews(raw: string | null, options: Choices): View[] {
  if (!raw || raw.length > 12000) return []
  try {
    const stored: unknown = JSON.parse(raw)
    if (!Array.isArray(stored)) return []
    const seen = new Set([signature(defaults)])
    const views: View[] = []
    for (const record of stored.slice(0, limit)) {
      const view = viewFrom(record, options)
      // Discard the whole entry if a brand or other filter is no longer offered.
      if (!record || criteria.some((k) => view[k] !== record[k]) || seen.has(signature(view)))
        continue
      seen.add(signature(view))
      views.push(view)
    }
    return views
  } catch {
    return []
  }
}
