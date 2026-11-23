import { describe, it, expect } from 'vitest'
import { toE164 } from '../phone'

describe('toE164 (Australia default)', () => {
  it.each([
    ['0412 345 678', '+61412345678'],
    ['0412345678', '+61412345678'],
    ['412 345 678', '+61412345678'],
    ['+61 412 345 678', '+61412345678'],
    ['61412345678', '+61412345678'],
    ['(04) 1234-5678', '+61412345678'],
    ['+61 (0)412 345 678', '+61412345678'],
    ['02 9374 4000', '+61293744000'],
    ['0011 61 412 345 678', '+61412345678'],
  ])('normalises %s', (input, expected) => {
    expect(toE164(input)).toBe(expected)
  })

  it('keeps valid international numbers', () => {
    expect(toE164('+44 7911 123456')).toBe('+447911123456')
  })

  it.each(['', '   ', 'abc', '123', '0412', '+61 12', '04123456789012'])(
    'rejects %j',
    (input) => {
      expect(toE164(input)).toBeNull()
    }
  )
})
