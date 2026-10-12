// One row in the Home list: a push I sent or one I was sent.
export type FeedItem = {
  pushId: string
  question: string
  cap: number | null
  expiresAt: string
  eventAt: string | null
  place: string | null
  status: 'active' | 'cancelled'
  chatStarted: boolean
  createdAt: string
  role: 'creator' | 'recipient'
  yesCount: number // as seen by the organiser (invitees see names via get_push_responses)
  noCount: number
  pendingCount: number
  myResponse: boolean | null
  creatorName: string
}

const DAY = 24 * 3600 * 1000
const HISTORY_AFTER = 7 * DAY

const ms = (iso: string) => new Date(iso).getTime()

// When a push leaves the main list: 7 days after the event, or after the respond-by time if no event.
const archiveAt = (i: FeedItem) => ms(i.eventAt ?? i.expiresAt) + HISTORY_AFTER

const needsAnswer = (i: FeedItem, now: Date) =>
  i.role === 'recipient' && i.myResponse === null && i.status === 'active' && ms(i.expiresAt) > now.getTime()

export function splitFeed(items: FeedItem[], now: Date): { main: FeedItem[]; history: FeedItem[] } {
  const live = items.filter((i) => archiveAt(i) > now.getTime())
  const history = items
    .filter((i) => archiveAt(i) <= now.getTime())
    .sort((a, b) => archiveAt(b) - archiveAt(a))

  const byNewest = (a: FeedItem, b: FeedItem) => ms(b.createdAt) - ms(a.createdAt)
  const needs = live.filter((i) => needsAnswer(i, now)).sort((a, b) => ms(a.expiresAt) - ms(b.expiresAt))
  const sent = live.filter((i) => !needsAnswer(i, now) && i.role === 'creator').sort(byNewest)
  const answered = live.filter((i) => !needsAnswer(i, now) && i.role === 'recipient').sort(byNewest)
  return { main: [...needs, ...sent, ...answered], history }
}

export function statusOf(i: FeedItem, now: Date): string {
  if (i.status === 'cancelled') return 'cancelled'
  const expired = ms(i.expiresAt) <= now.getTime()
  if (i.role === 'recipient') {
    if (i.myResponse === true) return 'you said yes'
    if (i.myResponse === false) return 'you said no'
    return expired ? 'expired' : 'needs your answer'
  }
  const counts = `${i.yesCount} yes · ${i.noCount} no · ${i.pendingCount} waiting`
  const full = i.cap !== null && i.yesCount + 1 >= i.cap
  return `${full ? 'full · ' : expired ? 'closed · ' : ''}${counts}`
}

