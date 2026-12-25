import { describe, expect, it } from 'vitest'
import { readAddress } from '../server/agent/address'

describe('shipping labels with a second request', () => {
  const fields = {
    line1: 'Flat 62, Demo Road',
    city: 'Chennai',
    landmark: 'Test School',
    pincode: '600020',
  }
  it.each([
    ', switch to prepaid and deliver on 2026-12-28 evening.',
    ' and send me a payment link',
    '. Please deliver tomorrow morning',
    ', aur kal shaam ko aana',
    ' और कल सुबह आना',
    ', ऑनलाइन भुगतान चाहिए',
    ' மற்றும் நாளை மாலை வரவும்',
    ', ஆன்லைனில் பணம் செலுத்த வேண்டும்',
  ])('keeps the other instruction off the address · %s', (suffix) => {
    const text = 'Please change my address to Flat 62, Demo Road, near Test School, Chennai 600020'
    expect(readAddress(text + suffix, { city: 'Mumbai' }).address).toEqual(fields)
  })
  it('recognises an explicit city before the landmark', () => {
    expect(
      readAddress('Flat 62, Demo Road, Chennai, near Test School 600020 and pay online', {})
        .address,
    ).toEqual(fields)
  })
  it('keeps a conjunction and punctuation in a location name', () => {
    expect(
      readAddress('Flat 62, Demo Road, near C. K. Arts and Crafts School, Chennai 600020', {})
        .address,
    ).toEqual({ ...fields, landmark: 'C. K. Arts and Crafts School' })
  })
})
