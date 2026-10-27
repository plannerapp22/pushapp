import { describe, it, expect } from 'vitest'
import { addRecents, topRecents } from '../recentRecipients'
import type { PickerContact } from '../contactSections'

const c = (key: string, name = key, userId: string | null = null): PickerContact => ({ key, name, phone: key, userId })

describe('recent recipients', () => {
  it('counts how often each person was pushed and ranks by it, then by recency', () => {
    let r = addRecents([], [c('a'), c('b')], 1)
    r = addRecents(r, [c('b'), c('c')], 2)
    r = addRecents(r, [c('b')], 3)
    expect(topRecents(r, [], 5).map((x) => x.key)).toEqual(['b', 'c', 'a'])
  })
  it('keeps people who are not in the phone book (typed-in numbers)', () => {
    const r = addRecents([], [c('+61400000009', '+61 400 000 009')], 1)
    expect(topRecents(r, [], 5).map((x) => x.name)).toEqual(['+61 400 000 009'])
  })
  it('uses the current phone-book copy when there is one', () => {
    const r = addRecents([], [c('a', 'Old Name')], 1)
    expect(topRecents(r, [c('a', 'New Name', 'u1')], 5)[0]).toMatchObject({ name: 'New Name', userId: 'u1' })
  })
  it('limits the list', () => {
    const many = Array.from({ length: 40 }, (_, i) => c('k' + i))
    expect(addRecents([], many, 1).length).toBe(30)
    expect(topRecents(addRecents([], many, 1), [], 5).length).toBe(5)
  })
})
