import { describe, expect, it } from 'vitest'
import { readAddress, missingAddress } from '../server/agent/address'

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

describe('separating locations, unlabelled numbers and instructions', () => {
  const typed = (text: string) => readAddress(text, { city: 'Mumbai' }).address
  const existing = {
    line1: 'House 4, Demo Road',
    city: 'Delhi',
    landmark: 'East Mall',
    pincode: '110001',
  }
  it.each([
    [
      'B 19 Rose Apartments Sector 13 Noida near the water tank 201301',
      'B 19 Rose Apartments Sector 13',
      'Noida',
      'water tank',
    ],
    [
      '123 Main Street near Central School Bangalore 560001',
      '123 Main Street',
      'Bangalore',
      'Central School',
    ],
    [
      '12, Anna Street, Chennai - 600020. Landmark: Opp. Bus stop',
      '12, Anna Street',
      'Chennai',
      'Opp. Bus stop',
    ],
    [
      'New address Flat No. 5A, Park Avenue, Pune 411001 near railway station',
      'Flat No. 5A, Park Avenue',
      'Pune',
      'railway station',
    ],
    [
      'Flat 10, 3rd Cross, 1st Main, Chennai 600020 near City Hospital',
      'Flat 10, 3rd Cross, 1st Main',
      'Chennai',
      'City Hospital',
    ],
    [
      'No. 10, MG Road, Beside Town Hall, Hyderabad, Telangana, 500001',
      'No. 10, MG Road',
      'Hyderabad',
      'Town Hall',
    ],
    [
      'H.No. 15, NTR Colony, near City Hospital, Vijayawada 520010',
      'H.No. 15, NTR Colony',
      'Vijayawada',
      'City Hospital',
    ],
    [
      '10 Gandhi Road, landmark Green Gate, city Chennai, PIN 600020',
      '10 Gandhi Road',
      'Chennai',
      'Green Gate',
    ],
    [
      'Door 3/12, Garden Street, near Bus Stand, Chennai 600020, try again tomorrow evening.',
      'Door 3/12, Garden Street',
      'Chennai',
      'Bus Stand',
    ],
    ['मकान नं 23, गांधी नगर, स्कूल के पास, दिल्ली ११००३१', 'मकान नं 23, गांधी नगर', 'दिल्ली', 'स्कूल'],
    ['வீட்டு எண் 9, அண்ணா தெரு, பள்ளி அருகில், சென்னை 600020', 'வீட்டு எண் 9, அண்ணா தெரு', 'சென்னை', 'பள்ளி'],
    [
      'Flat 33, Mumbai Road, near Delhi Public School, Pune 411001',
      'Flat 33, Mumbai Road',
      'Pune',
      'Delhi Public School',
    ],
    [
      '4, Baker Road, near Bank of India, city: Ratnagiri, 415612',
      '4, Baker Road',
      'Ratnagiri',
      'Bank of India',
    ],
  ])('splits address fields in %s', (text, line1, city, landmark) => {
    const a = typed(text)
    expect(a).toMatchObject({ line1, city, landmark })
    expect(a.pincode).toMatch(/^\d{6}$/)
    expect(missingAddress(a)).toBeUndefined()
  })
  it.each(['change house number to 6', 'not 4, my house number is 6', 'House no. 6', '6'])(
    'changes just a house number · %s',
    (value) => {
      expect(readAddress(value, existing).address).toEqual({
        ...existing,
        line1: 'House 6, Demo Road',
      })
    },
  )
  it.each(['DLF Mall Gate 5', 'Library 24', 'Bus stop 12', 'East Block 2'])(
    'accepts digits in a requested landmark · %s',
    (value) => {
      expect(readAddress(value, existing, 'landmark').address).toEqual({
        ...existing,
        landmark: value,
      })
    },
  )
  it('changes a landmark without swallowing the edit instructions', () => {
    expect(readAddress('Landmark change to Test School', existing).address).toEqual({
      ...existing,
      landmark: 'Test School',
    })
  })
  it('waits for the street even when a labelled house number was supplied first', () => {
    let a = typed('My house number is 44')
    expect(missingAddress(a)).toBe('line1')
    a = readAddress('Baker street', a, 'line1').address
    expect(a.line1).toBe('44, Baker street')
    expect(missingAddress(a)).toBe('landmark')
    a = readAddress('By City Park', a, 'landmark').address
    expect(a.landmark).toBe('City Park')
    expect(a.city).toBe('Mumbai')
  })
})

describe('natural address corrections', () => {
  const prior = {
    line1: 'Flat 21, Sample Street',
    city: 'Chennai',
    landmark: 'Metro Gate',
    pincode: '600020',
  }
  it.each(['flat no 22 instead', 'नहीं, मकान नंबर २२', 'வீட்டு எண் 22', 'No, use 22 instead'])(
    'keeps the street when only the door changes · %s',
    (t) => {
      expect(readAddress(t, prior).address).toEqual({ ...prior, line1: 'Flat 22, Sample Street' })
    },
  )
  it('keeps a landmark whose name starts with City', () => {
    expect(
      readAddress('30, 2nd Street, City Library opposite, Chennai, 600001', {}).address,
    ).toEqual({
      line1: '30, 2nd Street',
      landmark: 'City Library',
      city: 'Chennai',
      pincode: '600001',
    })
  })
  it('accepts two edited fields without replacing the street', () => {
    expect(readAddress('Change city to Noida and the PIN to 201301', prior).address).toEqual({
      ...prior,
      city: 'Noida',
      pincode: '201301',
    })
  })
  it('replaces just the landmark', () => {
    expect(readAddress('near bus stop instead of metro', prior).address).toEqual({
      ...prior,
      landmark: 'bus stop',
    })
  })
  it('recognises a hyphen before a PIN and a request ahead of the house', () => {
    expect(
      readAddress('Please deliver to 24 Garden Street near test mall Bengaluru-560001', prior)
        .address,
    ).toEqual({
      line1: '24 Garden Street',
      landmark: 'test mall',
      city: 'Bengaluru',
      pincode: '560001',
    })
  })
  it('a numbered road alone is still missing a house', () => {
    expect(missingAddress(readAddress('1st Main Road, near Hospital, 560001', {}).address)).toBe(
      'house',
    )
  })
  it('keeps a slash-separated house number and an explicit city', () => {
    expect(
      readAddress('13/6, 3rd main, 1st cross, opposite Garden Park, Chennai-600020', {}).address,
    ).toEqual({
      line1: '13/6, 3rd main, 1st cross',
      landmark: 'Garden Park',
      city: 'Chennai',
      pincode: '600020',
    })
  })
})
