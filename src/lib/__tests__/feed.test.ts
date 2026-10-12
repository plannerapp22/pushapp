import { describe, it, expect } from 'vitest'
import { splitFeed, statusOf, type FeedItem } from '../feedRules'

const DAY = 24 * 3600 * 1000
const now = new Date('2026-10-12T12:00:00Z')
const iso = (ms: number) => new Date(now.getTime() + ms).toISOString()

const item = (o: Partial<FeedItem>): FeedItem => ({
  pushId: 'p', question: 'q', cap: null, expiresAt: iso(DAY), eventAt: null, place: null, status: 'active',
  chatStarted: false, createdAt: iso(-DAY), role: 'recipient', yesCount: 0, noCount: 0, pendingCount: 0,
  myResponse: null, creatorName: 'Sam', ...o,
})

describe('splitFeed', () => {
  it('puts incoming pushes needing an answer first, then sent, then answered incoming', () => {
    const needs = item({ pushId: 'needs' })
    const sent = item({ pushId: 'sent', role: 'creator' })
    const answered = item({ pushId: 'answered', myResponse: true })
    const { main } = splitFeed([answered, sent, needs], now)
    expect(main.map((i) => i.pushId)).toEqual(['needs', 'sent', 'answered'])
  })
  it('orders needs-answer by soonest respond-by first', () => {
    const later = item({ pushId: 'later', expiresAt: iso(3 * DAY) })
    const sooner = item({ pushId: 'sooner', expiresAt: iso(DAY) })
    expect(splitFeed([later, sooner], now).main.map((i) => i.pushId)).toEqual(['sooner', 'later'])
  })
  it('an expired unanswered push does not count as needing an answer', () => {
    const expired = item({ pushId: 'expired', expiresAt: iso(-DAY) })
    const sent = item({ pushId: 'sent', role: 'creator' })
    expect(splitFeed([expired, sent], now).main.map((i) => i.pushId)).toEqual(['sent', 'expired'])
  })
  it('moves a push to history 7 days after the event time', () => {
    const recent = item({ pushId: 'recent', eventAt: iso(-6 * DAY) })
    const old = item({ pushId: 'old', eventAt: iso(-8 * DAY) })
    const r = splitFeed([recent, old], now)
    expect(r.main.map((i) => i.pushId)).toEqual(['recent'])
    expect(r.history.map((i) => i.pushId)).toEqual(['old'])
  })
  it('with no event time, uses 7 days after the respond-by time', () => {
    const recent = item({ pushId: 'recent', expiresAt: iso(-6 * DAY) })
    const old = item({ pushId: 'old', expiresAt: iso(-8 * DAY) })
    const r = splitFeed([recent, old], now)
    expect(r.history.map((i) => i.pushId)).toEqual(['old'])
  })
  it('history is newest first', () => {
    const a = item({ pushId: 'a', expiresAt: iso(-9 * DAY) })
    const b = item({ pushId: 'b', expiresAt: iso(-20 * DAY) })
    expect(splitFeed([b, a], now).history.map((i) => i.pushId)).toEqual(['a', 'b'])
  })
})

describe('statusOf', () => {
  it('cancelled wins', () => expect(statusOf(item({ status: 'cancelled' }), now)).toBe('cancelled'))
  it('needs answer', () => expect(statusOf(item({}), now)).toBe('needs your answer'))
  it('you said', () => {
    expect(statusOf(item({ myResponse: true }), now)).toBe('you said yes')
    expect(statusOf(item({ myResponse: false }), now)).toBe('you said no')
  })
  it('expired for an unanswered incoming push', () =>
    expect(statusOf(item({ expiresAt: iso(-1000) }), now)).toBe('expired'))
  it('sent push summarises answers', () =>
    expect(statusOf(item({ role: 'creator', yesCount: 2, noCount: 1, pendingCount: 3 }), now)).toBe('2 yes · 1 no · 3 waiting'))
  it('sent push that is full or expired says so', () => {
    expect(statusOf(item({ role: 'creator', cap: 3, yesCount: 2 }), now)).toBe('full · 2 yes · 0 no · 0 waiting')
    expect(statusOf(item({ role: 'creator', expiresAt: iso(-1000) }), now)).toBe('closed · 0 yes · 0 no · 0 waiting')
  })
})
