import type { PickerContact } from './contactSections'

// People you have pushed before, ranked by how often (then how recently). Stored on this phone only.
export type RecentEntry = { contact: PickerContact; count: number; last: number }

const MAX_STORED = 30

export function addRecents(existing: RecentEntry[], chosen: PickerContact[], now: number): RecentEntry[] {
  const map = new Map(existing.map((e) => [e.contact.key, e]))
  for (const c of chosen) {
    const prev = map.get(c.key)
    map.set(c.key, { contact: c, count: (prev?.count ?? 0) + 1, last: now })
  }
  return [...map.values()].sort(rank).slice(0, MAX_STORED)
}

const rank = (a: RecentEntry, b: RecentEntry) => b.count - a.count || b.last - a.last

// Prefer the phone book's current copy of a contact (name or "on push" status may have changed).
export function topRecents(entries: RecentEntry[], contacts: PickerContact[], max: number): PickerContact[] {
  const byKey = new Map(contacts.map((c) => [c.key, c]))
  return [...entries].sort(rank).slice(0, max).map((e) => byKey.get(e.contact.key) ?? e.contact)
}
