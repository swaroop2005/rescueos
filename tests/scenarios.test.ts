import { describe, expect, it } from 'vitest'
import { decide, initial, afterSuccess } from '../server/agent/engine'
import { defaultPolicy } from '../server/agent/policy'
import { scenarios } from '../evaluation/scenarios'
import { hosted, configured } from '../evaluation/hosted'

const withModels = process.env.RESCUE_AI_TEST === '1'
if (withModels && !configured) throw Error('Configure your own deployment for hosted tests')
const clock = Date.parse('2026-12-26T10:00:00+05:30')
describe('five reasons × four languages', () => {
  for (const test of scenarios(clock)) {
    it(`${test.reason} · ${test.lang}`, async () => {
      const info = {
        brand: 'Practice',
        city: 'Chennai',
        awb: 'FICTION0426',
        reason: test.reason,
        remark: '',
        policy: defaultPolicy,
      }
      let state = initial(info, test.lang)
      const tools = {
        now: clock,
        serviceable: async (p: string) => p === '600020',
        analyze: withModels ? hosted : undefined,
      }
      for (const [text, phrase, review] of test.turns) {
        const d = await decide(info, state, text, tools)
        expect(d.execute, text).toBeUndefined()
        expect(d.state.lang, text).toEqual(test.lang)
        if (phrase) expect(d.text, text).toContain(phrase)
        expect(d.phase, text).toBe(review ? 'review' : 'active')
        state = d.state
      }
      const d = await decide(info, state, test.approve, tools)
      expect(d.execute?.kind).toBe(test.expected)
      if (test.expected === 'reattempt')
        expect(d.execute?.payload).toMatchObject({ date: test.date, slot: test.slot })
      if (test.expected === 'address')
        expect(d.execute?.payload).toMatchObject({
          line1: 'Flat 9, Garden Street',
          city: 'Chennai',
          pincode: '600020',
          landmark: 'Demo Library',
        })
      expect(afterSuccess(d.state, d.execute!, clock, info.policy).phase).toBe('resolved')
    }, 65000)
  }
})
