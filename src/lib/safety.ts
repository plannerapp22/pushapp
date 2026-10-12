import { supabase } from './supabase'

// Contact for complaints, shown in Settings. Set in .env (see .env.example).
export const SUPPORT_EMAIL = process.env.EXPO_PUBLIC_SUPPORT_EMAIL ?? ''

export async function blockUser(blockedId: string): Promise<boolean> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  const { error } = await supabase.from('blocks').insert({ blocker_id: user.id, blocked_id: blockedId })
  return !error || error.code === '23505' // already blocked counts as done
}

export async function unblockUser(blockedId: string): Promise<boolean> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  const { error } = await supabase.from('blocks').delete().eq('blocker_id', user.id).eq('blocked_id', blockedId)
  return !error
}

export async function reportUser(opts: { targetUserId: string; messageId?: string; reason: string }): Promise<boolean> {
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return false
  const { error } = await supabase.from('reports').insert({
    reporter_id: user.id,
    target_user_id: opts.targetUserId,
    message_id: opts.messageId ?? null,
    reason: opts.reason,
  })
  return !error
}

export async function listBlocked(): Promise<{ id: string; name: string }[]> {
  const { data } = await supabase.from('blocks').select('blocked_id').order('created_at', { ascending: false })
  const ids = (data ?? []).map((b) => b.blocked_id as string)
  if (ids.length === 0) return []
  // Names of blocked people are still readable if you shared a push; otherwise fall back.
  const { data: profiles } = await supabase.from('profiles').select('id, display_name').in('id', ids)
  const names = new Map((profiles ?? []).map((p) => [p.id as string, p.display_name as string | null]))
  return ids.map((id) => ({ id, name: names.get(id) || 'someone' }))
}
