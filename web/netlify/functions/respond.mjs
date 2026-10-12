import { rpc, sha256Hex, toE164 } from './lib.mjs'

export const config = { path: '/api/respond' }

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } })

export default async (req, context) => {
  if (req.method !== 'POST') return json({ error: 'method' }, 405)
  const env = process.env

  let body
  try { body = await req.json() } catch { return json({ error: 'bad_request' }, 400) }
  const { token, name, answer, device, phone } = body ?? {}
  if (typeof token !== 'string' || typeof name !== 'string' || typeof answer !== 'boolean' || typeof device !== 'string') {
    return json({ error: 'bad_request' }, 400)
  }

  // Optional mobile number: normalised, then only its SHA-256 hash goes to the database.
  let phoneHash = null
  if (typeof phone === 'string' && phone.trim() !== '') {
    const e164 = toE164(phone)
    if (!e164) return json({ error: 'invalid_phone' }, 400)
    phoneHash = await sha256Hex(e164)
  }

  // Only a salted hash of the network address is kept, for the per-hour limit.
  const ip = context?.ip ?? req.headers.get('x-nf-client-connection-ip') ?? 'unknown'
  const ipHash = await sha256Hex(`${env.IP_HASH_SALT ?? ''}|${ip}`)

  const r = await rpc(env, 'web_respond', {
    p_token: token, p_name: name, p_answer: answer, p_device_id: device, p_ip_hash: ipHash, p_phone_hash: phoneHash,
  })
  if (!r.ok) {
    const known = ['full', 'expired', 'cancelled', 'invalid_name', 'invalid_device', 'rate_limited', 'not_found', 'invalid_phone']
    const code = known.includes(r.error) ? r.error : 'error'
    return json({ error: code }, code === 'rate_limited' ? 429 : 400)
  }
  return json(r.data)
}
