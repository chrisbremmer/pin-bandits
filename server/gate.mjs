// One shared password in front of the whole site, for a game that is only for
// friends. Whoever knows it gets a signed cookie. Changing it signs everyone out.
import { createHash, createHmac, scryptSync, timingSafeEqual } from 'node:crypto'

const cookie = 'pb_door'
const keep = 180 * 24 * 60 * 60 * 1000
const maxForm = 1024
const digest = (text) => createHash('sha256').update(text).digest()

const page = (problem) => `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Private vault</title>
<style>
  * { box-sizing: border-box }
  body { margin: 0; min-height: 100vh; min-height: 100dvh; display: grid; place-items: center; padding: 20px;
    background: radial-gradient(circle at 50% 20%, #17445a, #04121f 70%); color: #fff0bd;
    font: 700 18px/1.4 "Barlow Condensed", "Arial Narrow", system-ui, sans-serif }
  form { width: min(100%, 360px); padding: 28px 24px; border-radius: 24px; text-align: center;
    background: linear-gradient(135deg, #184253, #051e30 65%); border: 3px solid #c78735;
    box-shadow: 0 0 0 2px #502409, 0 16px 40px #0009 }
  h1 { margin: 0 0 4px; font-size: 32px; line-height: 1.1; color: #ffdd99 }
  p { margin: 0 0 18px }
  p[role=alert] { color: #ffb4a0 }
  label { display: block; text-align: left; margin-bottom: 6px }
  input, button { width: 100%; min-height: 52px; border-radius: 14px; font: inherit; font-size: 20px }
  input { padding: 0 14px; border: 2px solid #c78735; background: #fff4d6; color: #2b1608 }
  button { margin-top: 14px; border: 2px solid #ffc269; background: linear-gradient(#ff5a3c, #b81d12); color: #fff4ce; cursor: pointer }
  :focus-visible { outline: 3px solid #95ffe0; outline-offset: 3px }
</style>
<form method="post">
  <h1>Private vault</h1>
  <p${problem ? ` role="alert">${problem}` : '>Friends only. What’s the password?'}</p>
  <label for="password">Password</label>
  <input id="password" name="password" type="password" autocomplete="current-password" maxlength="200" required autofocus>
  <button>Open the door</button>
</form>
</html>
`

async function readForm(req) {
  let text = ''
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    text += chunk.toString('latin1')
    if (text.length > maxForm) return ''
  }
  return new URLSearchParams(text).get('password') ?? ''
}

/** Returns true when the request may pass. Otherwise it has been answered. */
export function gate(password, { clock = Date.now, mayTry, sameSite, timeout = 5000 }) {
  const key = scryptSync(password, 'pin-bandits-door', 32)
  const secret = digest(password)
  const sign = (until) => createHmac('sha256', key).update(String(until)).digest('base64url')

  function known(req) {
    for (const part of (req.headers.cookie ?? '').split(';')) {
      const match = /^\s*pb_door=(\d{1,16})\.([\w-]{43})\s*$/.exec(part)
      if (!match || Number(match[1]) < clock()) continue
      if (timingSafeEqual(Buffer.from(match[2]), Buffer.from(sign(match[1])))) return true
    }
    return false
  }

  return async function pass(req, res, { who, secure }) {
    if (known(req)) return true
    const path = req.url.split('?')[0]
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Robots-Tag', 'noindex')
    if (path === '/api/party') {
      req.resume()
      res.writeHead(401, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ error: 'Enter the password again.', code: 'password' }))
      return false
    }
    // Without this a browser would hide the origin of its own form.
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    )
    const show = (status, problem) => {
      res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' })
      res.end(req.method === 'HEAD' ? undefined : page(problem))
      return false
    }
    if (path !== '/' || req.method !== 'POST') {
      req.resume()
      return show(401)
    }
    if (!sameSite(req)) return show(403, 'Open this page directly and try again.')
    if (!mayTry(who)) return show(429, 'Too many tries. Wait a minute.')
    const timer = setTimeout(() => req.destroy(), timeout)
    const given = await readForm(req).finally(() => clearTimeout(timer))
    if (!timingSafeEqual(digest(given), secret)) return show(401, 'That’s not it. Try again.')
    const until = clock() + keep
    res.writeHead(303, {
      // The browser carries an invite over, because it lives after the #.
      Location: '/',
      'Set-Cookie': `${cookie}=${until}.${sign(until)}; Path=/; Max-Age=${keep / 1000}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`,
    })
    res.end()
    return false
  }
}
