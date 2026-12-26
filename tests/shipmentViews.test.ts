import { expect, it } from 'vitest'
import { choices, defaults, describe, limit, readViews, viewFrom } from '../src/shipmentViews'
const options = choices(['Wakefit', 'Snitch'])
const query = {
  brand: 'Wakefit',
  search: 'LOCAL0001',
  case: 'private-id',
  page: 3,
  lang: 'ta',
  days: '7',
  sort: 'oldest',
}
it('saves only approved filter choices and omits all free text and case context', () => {
  const v = viewFrom(query, options)
  expect(v).toEqual({ ...defaults, brand: 'Wakefit', lang: 'ta', days: '7', sort: 'oldest' })
  expect(describe(v, options)).toEqual(['Wakefit', 'Tamil', 'Last 7 days', 'Oldest attempt'])
  expect(viewFrom({ brand: 'fake', lang: 'injected', sort: 'faked' }, options)).toEqual(defaults)
  expect(readViews(JSON.stringify([v, v, defaults]), options)).toEqual([v])
})
it('drops removed brands, corrupt and oversized storage entries safely', () => {
  const v = viewFrom(query, options)
  expect(readViews(JSON.stringify([v]), choices(['Snitch']))).toEqual([])
  for (const raw of ['oops', '{}', null, '[null,{},true]', 'x'.repeat(12001)])
    expect(readViews(raw, options)).toEqual([])
  const views = Array.from({ length: limit + 1 }, (_, i) => ({
    ...v,
    phase: options.phase[i]!.value,
  }))
  expect(readViews(JSON.stringify(views), options)).toHaveLength(limit)
})
