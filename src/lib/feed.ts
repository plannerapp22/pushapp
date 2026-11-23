import { supabase } from './supabase'
import type { FeedItem } from './feedRules'

type SentRow = {
  id: string; question: string; cap: number | null; expires_at: string; event_at: string | null
  place: string | null; status: 'active' | 'cancelled'; chat_started: boolean; created_at: string
  push_recipients: { response: boolean | null }[]
}
type ReceivedRow = {
  response: boolean | null
  push: Omit<SentRow, 'push_recipients'> & { creator: { display_name: string | null; phone: string } | null }
}

export async function loadFeedItems(userId: string): Promise<FeedItem[]> {
  const [sent, received] = await Promise.all([
    supabase.from('pushes').select('*, push_recipients(response)').eq('creator_id', userId),
    supabase
      .from('push_recipients')
      .select('response, push:pushes(*, creator:profiles!creator_id(display_name, phone))')
      .eq('recipient_id', userId),
  ])

  if (sent.error) throw sent.error
  if (received.error) throw received.error

  const sentItems: FeedItem[] = ((sent.data ?? []) as unknown as SentRow[]).map((p) => {
    const r = p.push_recipients ?? []
    return {
      pushId: p.id, question: p.question, cap: p.cap, expiresAt: p.expires_at, eventAt: p.event_at,
      place: p.place, status: p.status, chatStarted: p.chat_started, createdAt: p.created_at,
      role: 'creator', yesCount: r.filter((x) => x.response === true).length,
      noCount: r.filter((x) => x.response === false).length,
      pendingCount: r.filter((x) => x.response === null).length, myResponse: null, creatorName: 'you',
    }
  })

  const receivedItems: FeedItem[] = ((received.data ?? []) as unknown as ReceivedRow[])
    .filter((row) => row.push)
    .map((row) => {
      const p = row.push
      return {
        pushId: p.id, question: p.question, cap: p.cap, expiresAt: p.expires_at, eventAt: p.event_at,
        place: p.place, status: p.status, chatStarted: p.chat_started, createdAt: p.created_at,
        role: 'recipient', yesCount: 0, noCount: 0, pendingCount: 0, myResponse: row.response,
        creatorName: p.creator?.display_name || p.creator?.phone || 'someone',
      }
    })

  return [...sentItems, ...receivedItems]
}
