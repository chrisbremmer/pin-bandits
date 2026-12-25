// One shared password in front of the whole site. Whoever knows it gets a
// signed cookie. Changing the password signs everyone out.
const cookie = 'pb_door'
const keep = 180 * 24 * 60 * 60 * 1000
const bytes = (text) => new TextEncoder().encode(text)
const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('')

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

const signer = (password) =>
  crypto.subtle.importKey(
    'raw',
    bytes('pin-bandits-door:' + password),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )

export async function known(request, password, now = Date.now()) {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const match = /^\s*pb_door=(\d{1,16})\.([0-9a-f]{64})\s*$/.exec(part)
    if (!match || Number(match[1]) < now) continue
    const signature = Uint8Array.from(match[2].match(/../g), (b) => parseInt(b, 16))
    if (await crypto.subtle.verify('HMAC', await signer(password), signature, bytes(match[1]))) return true
  }
  return false
}

/** Tells browsers to use https here from now on. They ignore it on a local http run. */
export const secured = 'max-age=31536000'
/** Where to send a visitor who came over plain http, which would show the password
 * to the network. A local run has nothing else. */
export function secure(request) {
  const url = new URL(request.url)
  if (url.protocol !== 'http:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return
  url.protocol = 'https:'
  return Response.redirect(url.href, 301)
}

export function ask(status, problem, head = false) {
  return new Response(head ? null : page(problem), {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'Strict-Transport-Security': secured,
      'X-Robots-Tag': 'noindex',
      'X-Content-Type-Options': 'nosniff',
      // With no referrer at all, a browser hides the origin of its own form.
      'Referrer-Policy': 'same-origin',
      'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
  })
}

/** Compares digests, so timing says nothing about how close a guess was. */
export async function matches(given, password) {
  const [a, b] = await Promise.all([given, password].map((t) => crypto.subtle.digest('SHA-256', bytes(t))))
  return crypto.subtle.timingSafeEqual(a, b)
}

export async function welcome(request, password, now = Date.now()) {
  const until = String(now + keep)
  const signature = hex(await crypto.subtle.sign('HMAC', await signer(password), bytes(until)))
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
  return new Response(null, {
    status: 303,
    headers: {
      // The browser carries an invite over, because it lives after the #.
      Location: '/',
      'Cache-Control': 'no-store',
      'Set-Cookie': `${cookie}=${until}.${signature}; Path=/; Max-Age=${keep / 1000}; HttpOnly; SameSite=Lax${secure}`,
    },
  })
}
