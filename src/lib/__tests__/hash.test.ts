import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { hashPhone } from '../hash'

describe('hashPhone', () => {
  it('is the SHA-256 hex of the E.164 string (matches the database trigger)', () => {
    const expected = createHash('sha256').update('+61412345678').digest('hex')
    expect(hashPhone('+61412345678')).toBe(expected)
  })
  it('differs for different numbers', () => {
    expect(hashPhone('+61412345678')).not.toBe(hashPhone('+61412345679'))
  })
})
