// Runs the app's real database lookups against the LOCAL stack as a signed-in test user, and fails on any
// error (e.g. HTTP 300 "ambiguous relationship"). Needs `npx supabase start`. Run: node scripts/api-smoke.mjs
import { execSync } from 'node:child_process'
import assert from 'node:assert/strict'

const env = Object.fromEntries(execSync('npx supabase status -o env', { encoding: 'utf8' }).split('\n')
  .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]))
const API = env.API_URL, KEY = env.ANON_KEY
assert.ok(API.startsWith('http://127.0.0.1'), 'refusing to run against a non-local API')

const j = (r) => r.json()
async function signIn(phone) {
  await fetch(`${API}/auth/v1/otp`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify({ phone }) })
  const r = await j(await fetch(`${API}/auth/v1/verify`, { method: 'POST', headers: { apikey: KEY, 'content-type': 'application/json' }, body: JSON.stringify({ phone, token: '123456', type: 'sms' }) }))
  assert.ok(r.access_token, 'sign-in failed: ' + JSON.stringify(r))
  return { token: r.access_token, id: r.user.id }
}
const get = async (who, path) => {
  const r = await fetch(`${API}/rest/v1/${path}`, { headers: { apikey: KEY, authorization: `Bearer ${who.token}` } })
  assert.equal(r.status, 200, `${path.slice(0, 70)} -> HTTP ${r.status} ${await r.clone().text()}`)
  return r.json()
}
const rpc = async (who, fn, body) => {
  const r = await fetch(`${API}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: KEY, authorization: `Bearer ${who.token}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
  return { status: r.status, body: await r.json().catch(() => null) }
}

const a = await signIn('+61400000002'), b = await signIn('+61400000001') // the two test numbers that accept code 123456
// create a push as A, invite B (same calls the app makes)
const created = await fetch(`${API}/rest/v1/pushes`, { method: 'POST', headers: { apikey: KEY, authorization: `Bearer ${a.token}`, 'content-type': 'application/json', prefer: 'return=representation' },
  body: JSON.stringify({ creator_id: a.id, question: 'smoke test', expires_at: new Date(Date.now() + 86400000).toISOString() }) })
assert.equal(created.status, 201); const [push] = await created.json()
const inv = await fetch(`${API}/rest/v1/push_recipients`, { method: 'POST', headers: { apikey: KEY, authorization: `Bearer ${a.token}`, 'content-type': 'application/json' }, body: JSON.stringify([{ push_id: push.id, recipient_id: b.id }]) })
assert.equal(inv.status, 201)

// the lookups each screen makes
await get(a, `pushes?select=*,push_recipients(response)&creator_id=eq.${a.id}`)                                   // Home (sent)
const recv = await get(b, `push_recipients?select=response,push:pushes(*,creator:profiles!creator_id(display_name,phone))&recipient_id=eq.${b.id}`) // Home (received)
assert.equal(recv.length, 1)
await get(b, `pushes?select=*,creator:profiles!creator_id(phone,display_name),push_recipients(id,recipient_id,response,responded_at,profile:profiles!recipient_id(phone,display_name))&id=eq.${push.id}`) // Detail
assert.equal((await rpc(b, 'respond_to_push', { p_push: push.id, p_answer: true })).status, 200)
assert.equal((await rpc(b, 'get_push_responses', { p_push: push.id })).status, 200)
await get(b, `messages?select=*,sender:profiles!sender_id(phone,display_name)&push_id=eq.${push.id}&order=created_at.asc`)   // Chat
await get(b, `chat_mutes?select=push_id&push_id=eq.${push.id}`)
await get(b, 'blocks?select=blocked_id')

// clean up: delete the test push (cascades to its recipients, messages, events)
await fetch(`${API}/rest/v1/pushes?id=eq.${push.id}`, { method: 'DELETE', headers: { apikey: KEY, authorization: `Bearer ${a.token}` } })
console.log('PASS: all app lookups succeed against the local API')
