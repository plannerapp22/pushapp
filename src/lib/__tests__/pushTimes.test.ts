import { describe, it, expect } from 'vitest'
import { respondByOptions, eventChips } from '../pushTimes'

// local-time helper: constructs a Date in the machine's zone, which is what the app uses
const at = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min)

describe('respondByOptions', () => {
  it('offers 1 hour, tonight, 24 hours, 3 days, 1 week in the afternoon', () => {
    const opts = respondByOptions(at(2026, 10, 12, 15, 0))
    expect(opts.map((o) => o.key)).toEqual(['1h', 'tonight', '24h', '3d', '1w'])
    expect(opts.find((o) => o.key === '1h')!.at).toEqual(at(2026, 10, 12, 16, 0))
    expect(opts.find((o) => o.key === 'tonight')!.at).toEqual(at(2026, 10, 12, 23, 0))
    expect(opts.find((o) => o.key === '24h')!.at).toEqual(at(2026, 10, 13, 15, 0))
    expect(opts.find((o) => o.key === '3d')!.at).toEqual(at(2026, 10, 15, 15, 0))
    expect(opts.find((o) => o.key === '1w')!.at).toEqual(at(2026, 10, 19, 15, 0))
  })
  it('hides "tonight" when less than 30 minutes of tonight is left', () => {
    const opts = respondByOptions(at(2026, 10, 12, 22, 45))
    expect(opts.map((o) => o.key)).not.toContain('tonight')
  })
  it('every option is in the future', () => {
    const now = at(2026, 10, 12, 23, 59)
    for (const o of respondByOptions(now)) expect(o.at.getTime()).toBeGreaterThan(now.getTime())
  })
})

describe('eventChips', () => {
  it('Tonight 7pm, Tomorrow 7pm, Saturday noon', () => {
    // Monday 12 Oct 2026, 3pm
    const c = eventChips(at(2026, 10, 12, 15, 0))
    expect(c.map((x) => x.key)).toEqual(['tonight', 'tomorrow', 'saturday'])
    expect(c[0].at).toEqual(at(2026, 10, 12, 19, 0))
    expect(c[1].at).toEqual(at(2026, 10, 13, 19, 0))
    expect(c[2].at).toEqual(at(2026, 10, 17, 12, 0))
  })
  it('Tonight moves to an hour from now if 7pm has passed, and is hidden after 10pm', () => {
    expect(eventChips(at(2026, 10, 12, 20, 10))[0].at).toEqual(at(2026, 10, 12, 21, 0))
    expect(eventChips(at(2026, 10, 12, 22, 30)).map((x) => x.key)).not.toContain('tonight')
  })
  it('on Saturday morning, Saturday chip is today; after noon it is next week', () => {
    expect(eventChips(at(2026, 10, 17, 9, 0)).find((x) => x.key === 'saturday')!.at).toEqual(at(2026, 10, 17, 12, 0))
    expect(eventChips(at(2026, 10, 17, 13, 0)).find((x) => x.key === 'saturday')!.at).toEqual(at(2026, 10, 24, 12, 0))
  })
  it('skips the Saturday chip when tomorrow is Saturday', () => {
    expect(eventChips(at(2026, 10, 16, 10, 0)).map((x) => x.key)).toEqual(['tonight', 'tomorrow'])
  })
})
