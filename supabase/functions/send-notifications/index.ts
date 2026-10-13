// Delivers one queued notification through Expo's push service.
// Called by the database (see dispatch_outbox) with a shared secret header. Body: { id: <outbox id> }.
import { createClient } from 'npm:@supabase/supabase-js@2'

const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

Deno.serve(async (req) => {
  // Called only by the database, which sends a shared secret (this function is deployed with --no-verify-jwt).
  const secret = Deno.env.get('NOTIFY_SECRET')
  if (!secret || req.headers.get('x-notify-secret') !== secret) return new Response('forbidden', { status: 403 })

  const { id } = await req.json().catch(() => ({}))
  if (typeof id !== 'number') return new Response('bad request', { status: 400 })

  const { data: row } = await supabase
    .from('notification_outbox')
    .select('id, user_id, title, body, data, sent_at')
    .eq('id', id)
    .single()
  if (!row || row.sent_at) return new Response('ok')

  const { data: profile } = await supabase.from('profiles').select('expo_push_token').eq('id', row.user_id).single()
  const token = profile?.expo_push_token
  if (!token) {
    await supabase.from('notification_outbox').update({ sent_at: new Date().toISOString(), error: 'no_token' }).eq('id', id)
    return new Response('no token')
  }

  const res = await fetch('https://exp.host/--/api/v2/push/send', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ to: token, title: row.title, body: row.body, data: row.data, sound: 'default' }),
  })
  const result = await res.json().catch(() => null)
  const ticket = result?.data
  const failed = !res.ok || ticket?.status === 'error'
  await supabase
    .from('notification_outbox')
    .update({ sent_at: new Date().toISOString(), error: failed ? JSON.stringify(ticket ?? result).slice(0, 300) : null })
    .eq('id', id)

  // A token Expo says is dead should not be tried again.
  if (ticket?.details?.error === 'DeviceNotRegistered') {
    await supabase.from('profiles').update({ expo_push_token: null }).eq('id', row.user_id)
  }
  return new Response(failed ? 'failed' : 'sent')
})
