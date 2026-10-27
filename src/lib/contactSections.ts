// Groups the phone book for the recipient picker, WhatsApp "New chat" style:
// Recent, then people on Push, then everyone else to invite, A to Z.

export type PickerContact = { key: string; name: string; phone: string; userId: string | null }

export type PickerSection = {
  title: string // 'recent' | 'on push' | 'A'..'Z' | '#'
  data: PickerContact[]
  firstInvite?: boolean // the first invite section carries the "invite to push" heading
}

const MAX_RECENT = 5

const letterOf = (name: string) => {
  const ch = name.trim().charAt(0).toUpperCase()
  return ch >= 'A' && ch <= 'Z' ? ch : '#'
}
const byName = (a: PickerContact, b: PickerContact) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })

export function buildSections(
  contacts: PickerContact[],
  recents: PickerContact[],
  query: string,
  manual: PickerContact | null = null // a phone number typed into the search box
): { sections: PickerSection[]; letters: string[] } {
  const q = query.trim().toLowerCase()
  const digits = q.replace(/\D/g, '')
  const shown = q
    ? contacts.filter((c) => c.name.toLowerCase().includes(q) || (digits.length > 2 && c.phone.replace(/\D/g, '').includes(digits)))
    : contacts

  const sections: PickerSection[] = []

  if (!q) {
    const recent = recents.slice(0, MAX_RECENT)
    if (recent.length) sections.push({ title: 'recent', data: recent })
  }

  // A valid number typed into search that is not already in the phone book can be added directly.
  if (q && manual && !contacts.some((c) => c.phone === manual.phone)) {
    sections.push({ title: 'add number', data: [manual] })
  }

  const onPush = shown.filter((c) => c.userId).sort(byName)
  if (onPush.length) sections.push({ title: 'on push', data: onPush })

  const groups = new Map<string, PickerContact[]>()
  for (const c of shown.filter((x) => !x.userId).sort(byName)) {
    const l = letterOf(c.name)
    groups.set(l, [...(groups.get(l) ?? []), c])
  }
  const letters = [...groups.keys()].sort((a, b) => (a === '#' ? 1 : b === '#' ? -1 : a.localeCompare(b)))
  letters.forEach((l, i) => sections.push({ title: l, data: groups.get(l)!, firstInvite: i === 0 }))

  return { sections, letters: q ? [] : letters }
}
