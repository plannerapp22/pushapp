// Time options for creating a push. Pure functions of "now" so they can be tested.

export type TimeOption = { key: string; label: string; at: Date }

const addHours = (d: Date, h: number) => new Date(d.getTime() + h * 3600 * 1000)
const withTime = (d: Date, h: number, m = 0) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, 0)
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes())

// "Respond by": when people must answer by.
export function respondByOptions(now: Date): TimeOption[] {
  const tonight = withTime(now, 23, 0)
  const opts: TimeOption[] = [{ key: '1h', label: '1 hour', at: addHours(now, 1) }]
  if (tonight.getTime() - now.getTime() >= 30 * 60 * 1000) {
    opts.push({ key: 'tonight', label: 'tonight', at: tonight })
  }
  opts.push(
    { key: '24h', label: '24 hours', at: addDays(now, 1) },
    { key: '3d', label: '3 days', at: addDays(now, 3) },
    { key: '1w', label: '1 week', at: addDays(now, 7) }
  )
  return opts
}

// Quick picks for "when is it" (the organiser can also use the date picker).
export function eventChips(now: Date): TimeOption[] {
  const chips: TimeOption[] = []
  const tonight = withTime(now, 19, 0)
  if (now.getHours() * 60 + now.getMinutes() < 22 * 60) {
    const at = tonight.getTime() > now.getTime() ? tonight : withTime(addHours(now, 1), addHours(now, 1).getHours(), 0)
    chips.push({ key: 'tonight', label: 'tonight', at })
  }
  chips.push({ key: 'tomorrow', label: 'tomorrow', at: withTime(addDays(now, 1), 19, 0) })

  const SATURDAY = 6
  let ahead = (SATURDAY - now.getDay() + 7) % 7
  if (ahead === 0 && now.getTime() >= withTime(now, 12, 0).getTime()) ahead = 7
  if (ahead !== 1) chips.push({ key: 'saturday', label: 'saturday', at: withTime(addDays(now, ahead), 12, 0) })
  return chips
}
