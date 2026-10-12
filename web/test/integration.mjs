// Integration test against the LOCAL Supabase stack (npx supabase start). Run: node web/test/integration.mjs
import { execSync } from 'node:child_process'
import assert from 'node:assert/strict'

const status = Object.fromEntries(
  execSync('npx supabase status -o env', { encoding: 'utf8' }).split('\n')
    .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]))
Object.assign(process.env, { SUPABASE_URL: status.API_URL, SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY, IP_HASH_SALT: 'test', APP_INSTALL_URL: 'https://testflight.example/abc' })

const sql = (q) => execSync('docker exec -i supabase_db_push psql -U postgres -qAt', { input: q, encoding: 'utf8' }).trim()
const U = '00000000-0000-0000-0000-0000000000e1'
const TOKEN = 'webtesttokenwebtesttoken01'
sql(`delete from auth.users where id='${U}';
 insert into auth.users (id, phone, instance_id, aud, role) values ('${U}','61400000e01','00000000-0000-0000-0000-000000000000','authenticated','authenticated');
 update public.profiles set display_name='Ben Smith' where id='${U}';
 insert into public.pushes (creator_id, question, expires_at, place, share_token) values ('${U}','Drinks <b>tonight</b>?', now()+interval '1 day','The "Local"','${TOKEN}');`)

const page = (await import('../netlify/functions/page.mjs')).default
const respond = (await import('../netlify/functions/respond.mjs')).default
const get = (t) => page(new Request(`http://x/p/${t}`), { params: { token: t } })
const post = (b, ip = '1.2.3.4') => respond(new Request('http://x/api/respond', { method: 'POST', body: JSON.stringify(b) }), { ip })

try {
  const res = await get(TOKEN)
  const html = await res.text()
  assert.equal(res.status, 200)
  assert.match(html, /<meta property="og:title" content="Ben: Drinks &lt;b&gt;tonight&lt;\/b&gt;\?">/, 'OG title is escaped and has sender')
  assert.ok(!html.includes('<b>tonight</b>'), 'question is HTML-escaped')
  assert.ok(!html.includes(U), 'no internal ids leak')
  assert.equal((await get('does-not-exist-token')).status, 404)

  const dev = 'a'.repeat(32)
  const r1 = await post({ token: TOKEN, name: 'Zed', answer: true, device: dev })
  const j1 = await r1.json()
  assert.equal(r1.status, 200); assert.match(j1.claim_token, /^[0-9A-F]{10}$/); assert.equal(j1.going, 2)
  const j2 = await (await post({ token: TOKEN, name: 'Zed', answer: true, device: dev })).json()
  assert.equal(j2.claim_token, j1.claim_token, 'same device keeps one answer'); assert.equal(j2.going, 2)
  assert.equal((await post({ token: TOKEN, name: '', answer: true, device: 'b'.repeat(32) })).status, 400)
  assert.equal((await post({ token: TOKEN, name: 'X', answer: 'yes', device: 'b'.repeat(32) })).status, 400)
  assert.equal(sql(`select count(*) from public.web_responses where push_id=(select id from public.pushes where share_token='${TOKEN}')`), '1')
  assert.ok(!sql(`select ip_hash from public.web_responses limit 1`).includes('1.2.3.4'), 'raw IP is not stored')
  // optional phone: stored only as a hash, bad numbers rejected
  const j3 = await (await post({ token: TOKEN, name: 'Yan', answer: true, device: 'c'.repeat(32), phone: '0412 345 678' })).json()
  assert.equal(j3.has_phone, true)
  const stored = sql(`select phone_hash from public.web_responses where name='Yan'`)
  assert.match(stored, /^[0-9a-f]{64}$/); assert.ok(!stored.includes('412345678'))
  assert.equal((await post({ token: TOKEN, name: 'Bad', answer: true, device: 'd'.repeat(32), phone: '12' })).status, 400)
  console.log('PASS: web page and respond endpoint')
} finally {
  sql(`delete from auth.users where id='${U}';`)
}
