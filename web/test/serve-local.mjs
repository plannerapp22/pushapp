// Serves the web page + API locally on :3000 against the LOCAL Supabase, for manual testing in a browser.
// Run: node web/test/serve-local.mjs
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const st = Object.fromEntries(execSync('npx supabase status -o env', { encoding: 'utf8', cwd: path.join(here, '../..') }).split('\n')
  .map((l) => l.match(/^([A-Z_]+)="?(.*?)"?$/)).filter(Boolean).map((m) => [m[1], m[2]]))
if (!st.API_URL.startsWith('http://127.0.0.1')) throw new Error('not local')
Object.assign(process.env, { SUPABASE_URL: st.API_URL, SUPABASE_SERVICE_ROLE_KEY: st.SERVICE_ROLE_KEY, IP_HASH_SALT: 'local', APP_INSTALL_URL: 'https://testflight.example/push' })

const { GET: page } = await import('../api/page.js')
const { POST: respond } = await import('../api/respond.js')

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://127.0.0.1:3000')
    let r
    if (url.pathname.startsWith('/p/')) r = await page(new Request(`http://x/api/page?token=${url.pathname.slice(3)}`))
    else if (url.pathname === '/api/respond' && req.method === 'POST') {
      const chunks = []; for await (const c of req) chunks.push(c)
      r = await respond(new Request('http://x/api/respond', { method: 'POST', body: Buffer.concat(chunks), headers: { 'x-forwarded-for': '9.9.9.9' } }))
    } else {
      const file = path.join(here, '../public', url.pathname === '/' ? 'index.html' : url.pathname)
      if (fs.existsSync(file)) { res.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html' : 'text/plain' }); return res.end(fs.readFileSync(file)) }
      res.writeHead(404); return res.end('not found')
    }
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()))
  } catch (e) { res.writeHead(500); res.end(String(e)) }
}).listen(3000, '127.0.0.1', () => console.log('web on http://127.0.0.1:3000'))
