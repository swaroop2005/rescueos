import { describe, expect, it } from 'vitest'
import { Vault } from '../server/privacy'
import { modelInput } from '../server/agent/understand'
import { safeWords } from '../shared/vocabulary'
import { safeOperatorText } from '../server/db/ops'
import { app } from '../server/index'

describe('private by construction', () => {
  it('encrypts using a fresh IV and binds ciphertext to its original scope', async () => {
    const v = new Vault('bc'.repeat(32))
    const first = await v.seal('A:message', 'Synthetic sender')
    const next = await v.seal('A:message', 'Synthetic sender')
    expect(first).not.toContain('Synthetic')
    expect(first).not.toEqual(next)
    expect(await v.open('A:message', first)).toBe('Synthetic sender')
    await expect(v.open('B:message', first)).rejects.toThrow()
    expect(await v.digest('tenantA', 'mobile')).not.toBe(await v.digest('tenantB', 'mobile'))
  })
  it.each([
    'I am Testname, call 9000000001',
    'flat 32, Starlight Lane',
    'Behind the mint green tea shop',
    'text me at visitor@example.invalid',
    'secret://token',
    'AWB XYZ123456789',
    '123456',
    'मेरा पता बदलें',
    'नंबर ७८९०१२३४५६',
    'பின்கோடு ௬௦௦௦௨௦',
  ])('blocks private input', (text) => {
    expect(modelInput(text, 'en', 'delivery')).toBeNull()
  })
  it('retains meaning without unfamiliar tokens', () => {
    expect(safeWords('Xzywqi please deliver tomorrow afternoon')).toEqual(
      'please deliver tomorrow afternoon',
    )
    expect(modelInput('please deliver tomorrow afternoon', 'en', 'delivery')?.words).toBe(
      'please deliver tomorrow afternoon',
    )
    expect(modelInput('landmark is a post office', 'en', 'address')).toBeNull()
  })
  it.each([
    'Sure, I promise you free delivery',
    'Here is your discount',
    'Send your OTP',
    'Pay me at a@invalid',
    'We will refund everything',
    'Your address is 9000000001',
  ])('also restricts human messages', (text) => {
    expect(safeOperatorText(text)).toBe(false)
  })
  it('keeps the evaluator behind the deployment flag', async () => {
    const r = await app.request(
      '/api/eval/conversations',
      { method: 'POST', body: '{}' },
      { EVAL_ENABLED: 'false' },
    )
    expect(r.status).toBe(404)
  })
})
