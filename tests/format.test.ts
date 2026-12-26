import { expect, it } from 'vitest'
import { duration, percentage } from '../src/format'

it('rounds whole minutes and carries into the next hour', () => {
  expect(duration(null)).toBe('—')
  expect(duration(0.4)).toBe('1s')
  expect(duration(59.4)).toBe('59s')
  expect(duration(59.8)).toBe('1m')
  expect(duration(537)).toBe('9m')
  expect(duration(3599)).toBe('1h')
  expect(duration(3631)).toBe('1h 1m')
})

it('displays half-tenths consistently across the overview and scorecard', () => {
  expect(percentage(null)).toBe('—')
  expect(percentage(0)).toBe('0.0%')
  expect(percentage(4.05)).toBe('4.1%')
  expect(percentage(37.85)).toBe('37.9%')
})
