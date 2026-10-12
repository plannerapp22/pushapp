import { rpc, renderPage, esc } from './_lib.js'

// /p/<token> is rewritten to /api/page?token=<token> (see vercel.json)
export async function GET(request) {
  const env = process.env
  const token = new URL(request.url).searchParams.get('token') ?? ''
  if (!/^[A-Za-z0-9_-]{12,128}$/.test(token)) return notFound()

  const r = await rpc(env, 'get_push_public', { p_token: token })
  if (!r.ok) return notFound()

  return new Response(renderPage({ token, push: r.data, installUrl: env.APP_INSTALL_URL }), {
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  })
}

const notFound = () =>
  new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Push</title><body style="font-family:system-ui;background:#0a0a0a;color:#fff;padding:24px"><h1>${esc('Link not found')}</h1><p>This push may have been removed.</p>`, {
    status: 404, headers: { 'content-type': 'text/html; charset=utf-8' },
  })
