// Shared helpers for the Push web page. No dependencies.

import { parsePhoneNumberFromString } from 'libphonenumber-js'

// Same rules as the app (src/lib/phone.ts): Australian by default, returns +E.164 or null.
export function toE164(input) {
  let text = String(input ?? '').trim()
  if (!text) return null
  const digits = text.replace(/\D/g, '')
  if (!text.startsWith('+') && !text.startsWith('00') && /^61[2-478]\d{8}$/.test(digits)) text = `+${digits}`
  if (text.startsWith('0011')) text = `+${text.slice(4)}`
  const parsed = parsePhoneNumberFromString(text, 'AU')
  return parsed && parsed.isValid() ? parsed.number : null
}

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

const TZ = 'Australia/Sydney' // Australia only for now

export function formatWhen(iso) {
  if (!iso) return null
  return new Intl.DateTimeFormat('en-AU', {
    weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: TZ,
  }).format(new Date(iso))
}

// Calls a database function as the website's server (service role). Returns {ok, data|error}.
export async function rpc(env, fn, args) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      // Old-style keys are JWTs and go in Authorization too; new sb_secret_ keys go in apikey only.
      ...(env.SUPABASE_SERVICE_ROLE_KEY.startsWith('eyJ') ? { authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` } : {}),
    },
    body: JSON.stringify(args),
  })
  const body = await res.json().catch(() => null)
  if (res.ok) return { ok: true, data: body }
  return { ok: false, error: body?.message ?? 'error' }
}

export async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function renderPage({ token, push, installUrl }) {
  const when = formatWhen(push.event_at)
  const respondBy = formatWhen(push.expires_at)
  const title = `${push.sender}: ${push.question}`
  const bits = [when && `When: ${when}`, push.place && `Where: ${push.place}`, `Respond by ${respondBy}`, `${push.going} going`].filter(Boolean)
  const description = bits.join(' · ')
  const closed = push.status !== 'open'
  const closedText = { cancelled: 'This push was cancelled.', expired: 'The respond-by time has passed.', full: 'All spots are taken.' }[push.status]

  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Push">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<meta name="twitter:card" content="summary"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}">
<meta name="robots" content="noindex">
<style>
 body{font-family:system-ui,sans-serif;background:#0a0a0a;color:#fff;margin:0;padding:24px;max-width:480px;margin:auto}
 h1{font-size:26px;line-height:1.25;margin:8px 0 16px}.muted{color:#999}.row{margin:6px 0}
 input{width:100%;box-sizing:border-box;padding:14px;font-size:18px;border-radius:10px;border:1px solid #333;background:#111;color:#fff;margin:16px 0 12px}
 .btns{display:flex;gap:12px}button,.btn{flex:1;padding:16px;font-size:18px;border-radius:12px;border:0;font-weight:700;text-align:center;text-decoration:none;display:block}
 .yes{background:#e8e030;color:#000}.no{background:#222;color:#fff}.code{font-size:32px;letter-spacing:4px;font-family:monospace;color:#e8e030}
 .card{border:1px solid #333;border-radius:12px;padding:16px;margin-top:20px}
</style></head><body>
<div class="muted">${esc(push.sender)} pushed you</div>
<h1>${esc(push.question)}</h1>
${when ? `<div class="row">🗓 ${esc(when)}</div>` : ''}${push.place ? `<div class="row">📍 ${esc(push.place)}</div>` : ''}
<div class="row muted">Respond by ${esc(respondBy)} · ${esc(push.going)} going${push.cap ? ` of ${esc(push.cap)}` : ''}</div>
<div id="ask">
${closed ? `<p class="card">${esc(closedText)}</p>` : `
<input id="name" placeholder="Your first name" maxlength="40" autocomplete="given-name">
<input id="phone" type="tel" placeholder="Mobile number (optional)" autocomplete="tel" style="margin-top:0">
<div class="muted" style="font-size:13px;margin-bottom:12px">Add your number and your answer joins you automatically when you sign up to Push. We keep only a scrambled version, never the number.</div>
<div class="btns"><button class="yes" data-a="true">Yes</button><button class="no" data-a="false">No</button></div>
<p id="err" class="muted"></p>`}
</div>
<div id="done" class="card" hidden>
 <div id="doneMsg" style="font-size:20px;font-weight:700"></div>
 <div id="withPhone" hidden><p>Want to see who else is going and join the chat? Install Push and sign in with the number you just gave. Your answer will be there.</p></div>
 <div id="noPhone" hidden><p>Want to see who else is going and join the chat? Install Push, sign in, then enter this code:</p>
 <div class="code" id="code"></div></div>
 ${installUrl ? `<p><a class="btn yes" href="${esc(installUrl)}">Get Push</a></p>` : ''}
</div>
<script>
 const token=${JSON.stringify(token)};
 const KEY='push_device_id';
 let dev=localStorage.getItem(KEY);
 if(!dev){dev=crypto.randomUUID().replace(/-/g,'');localStorage.setItem(KEY,dev)}
 const ERR={full:'All spots are taken. You can still say no.',expired:'The respond-by time has passed.',cancelled:'This push was cancelled.',invalid_name:'Please enter your first name.',rate_limited:'Too many answers from this network. Try again later.',invalid_phone:'That mobile number does not look right. Check it or leave it blank.'};
 document.querySelectorAll('button[data-a]').forEach(b=>b.onclick=async()=>{
  const name=document.getElementById('name').value.trim();
  if(!name){document.getElementById('err').textContent=ERR.invalid_name;return}
  const r=await fetch('/api/respond',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({token,name,answer:b.dataset.a==='true',device:dev,phone:document.getElementById('phone').value})});
  const j=await r.json();
  if(!r.ok){document.getElementById('err').textContent=ERR[j.error]||'Something went wrong. Try again.';return}
  document.getElementById('ask').hidden=true;
  document.getElementById('doneMsg').textContent=j.response?"You're in 🎉":'Got it, thanks.';
  document.getElementById(j.has_phone?'withPhone':'noPhone').hidden=false;
  document.getElementById('code').textContent=j.claim_token;
  document.getElementById('done').hidden=false;
  if(!j.has_phone&&navigator.clipboard)navigator.clipboard.writeText(j.claim_token).catch(function(){})
 });
</script></body></html>`
}
