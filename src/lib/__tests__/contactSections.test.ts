import { describe, it, expect } from 'vitest'
import { buildSections, type PickerContact } from '../contactSections'

const c = (name: string, userId: string | null = null): PickerContact => ({
  key: '+614' + name.charCodeAt(0) + name.length, name, phone: '+61400000000', userId,
})

const list = [c('Bea', 'u1'), c('Alex'), c('amy'), c('Zed', 'u2'), c('Ben'), c('4Square'), c('Chris')]

describe('buildSections', () => {
  it('puts people on Push first, then the rest grouped by letter (A-Z, # last)', () => {
    const { sections, letters } = buildSections(list, [], '')
    expect(sections.map((s) => s.title)).toEqual(['on push', 'A', 'B', 'C', '#'])
    expect(sections[0].data.map((x) => x.name)).toEqual(['Bea', 'Zed'])
    expect(sections[1].data.map((x) => x.name)).toEqual(['Alex', 'amy'])
    expect(letters).toEqual(['A', 'B', 'C', '#'])
  })

  it('marks the first invite section so the screen can print "invite to push" once', () => {
    const { sections } = buildSections(list, [], '')
    expect(sections.filter((s) => s.firstInvite).map((s) => s.title)).toEqual(['A'])
  })

  it('shows a Recent section first (max 5, in the order given)', () => {
    const recents = [c('Zed', 'u2'), c('Alex')]
    const { sections } = buildSections(list, recents, '')
    expect(sections[0].title).toBe('recent')
    expect(sections[0].data.map((x) => x.name)).toEqual(['Zed', 'Alex'])
    expect(buildSections(list, Array.from({ length: 9 }, (_, i) => c('r' + i)), '').sections[0].data.length).toBe(5)
  })

  it('offers a typed-in phone number as "add number" unless it is already a contact', () => {
    const manual: PickerContact = { key: '+61411111111', name: '+61 411 111 111', phone: '+61411111111', userId: null }
    expect(buildSections(list, [], '0411111111', manual).sections[0].title).toBe('add number')
    const dup = { ...manual, phone: '+61400000000' }
    expect(buildSections(list, [], '0400000000', dup).sections.map((s) => s.title)).not.toContain('add number')
    expect(buildSections(list, [], '', manual).sections.map((s) => s.title)).not.toContain('add number')
  })

  it('search matches names and numbers, hides Recent and letters', () => {
    const { sections, letters } = buildSections(list, [c('x')], 'be')
    expect(sections.map((s) => s.title)).toEqual(['on push', 'B'])
    expect(sections[0].data.map((x) => x.name)).toEqual(['Bea'])
    expect(sections[1].data.map((x) => x.name)).toEqual(['Ben'])
    expect(letters).toEqual([])
  })

  it('has no empty sections', () => {
    const { sections } = buildSections([c('Alex')], [], '')
    expect(sections.map((s) => s.title)).toEqual(['A'])
    expect(buildSections([], [], '').sections).toEqual([])
  })
})
