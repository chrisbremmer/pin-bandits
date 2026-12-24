// One authoritative, in-memory party server for a circle of friends.
//   npm run build && npm run party -- --port 4174
// It answers this computer only. To invite phones on the same trusted network:
//   HOST=0.0.0.0 npm run party -- --port 4174
// A tunnel or reverse proxy needs its public name listed: PARTY_HOSTS=game.example
// Hosting it for friends: see HOSTING.md.
import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { hostname, networkInterfaces } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { initPhysics } from '../src/physics.ts'
import { createLobby, PartyError } from './lobby.mjs'
import { gate } from './gate.mjs'
import { site } from './site.mjs'

export { createLobby } from './lobby.mjs'

const maxBody = 8192
const policy = [
  "default-src 'self'",
  // Rapier compiles WebAssembly. No script may be evaluated from a string.
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'self'",
].join('; ')

/** A token bucket per address, so one noisy client cannot starve a room. */
function meter(burst, perSecond, clock) {
  const buckets = new Map()
  return (key) => {
    const now = clock()
    if (buckets.size > 2000)
      for (const [k, b] of buckets) if (now - b.at > (burst / perSecond) * 1000) buckets.delete(k)
    if (buckets.size > 4000) buckets.clear()
    const b = buckets.get(key) ?? { left: burst, at: now }
    b.left = Math.min(burst, b.left + ((now - b.at) / 1000) * perSecond)
    b.at = now
    buckets.set(key, b)
    if (b.left < 1) return false
    b.left--
    return true
  }
}

/** Splits a Host header into its name. Undefined when malformed. */
function nameOf(header) {
  const match = /^(\[[0-9a-fA-F:.]+\]|[a-zA-Z0-9.-]+)(?::\d{1,5})?$/.exec(header ?? '')
  return match?.[1].replace(/^\[|\]$/g, '').toLowerCase()
}
const loopback = (name) => ['localhost', '127.0.0.1', '::1'].includes(name)

function lanAddresses(port) {
  return Object.values(networkInterfaces())
    .flat()
    .filter((n) => n.family === 'IPv4' && !n.internal && !n.address.startsWith('169.254.'))
    .map((n) => `http://${n.address}:${port}`)
}

async function readBody(req, timeout) {
  const tooBig = () => new PartyError('That request is too large.', 'invalid', 413)
  if (Number(req.headers['content-length']) > maxBody) throw tooBig()
  const chunks = []
  let size = 0
  const timer = setTimeout(() => req.destroy(), timeout)
  try {
    for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length
      if (size > maxBody) throw tooBig()
      chunks.push(chunk)
    }
  } finally {
    clearTimeout(timer)
  }
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)))
  } catch {
    throw new PartyError('Unreadable request.')
  }
}

export async function partyServer({
  root = fileURLToPath(new URL('../dist/', import.meta.url)),
  hosts = [],
  clock = Date.now,
  maxRooms,
  bodyTimeout = 5000,
  // Sixteen people behind one home router can poll without touching these.
  requests = { burst: 240, perSecond: 60 },
  joins = { burst: 30, perSecond: 0.5 },
  tries = { burst: 10, perSecond: 0.1 },
  // Wrong passwords from everywhere together, however many addresses they use.
  allTries = { burst: 60, perSecond: 1 },
  password,
  // Behind a host's proxy every player arrives from the proxy's address. This
  // names the header holding the real one. Set it only when such a proxy exists.
  proxyHeader,
  log = console.error,
} = {}) {
  await initPhysics()
  const handle = createLobby({ now: clock, maxRooms })
  const files = site(root, { shared: !password })
  const allowed = new Set([hostname().toLowerCase(), ...hosts.map((h) => h.trim().toLowerCase())])
  const mayAsk = meter(requests.burst, requests.perSecond, clock)
  const mayJoin = meter(joins.burst, joins.perSecond, clock)

  const address = (req) => {
    const named = proxyHeader && req.headers[proxyHeader]
    return typeof named === 'string' && isIP(named) ? named : (req.socket.remoteAddress ?? '')
  }

  // A rebinding attack arrives under the attacker's own domain name, so accept
  // only loopback, literal addresses, this machine's name and listed hosts.
  const trusted = (name) =>
    !!name &&
    (loopback(name) || isIP(name) > 0 || allowed.has(name) || allowed.has(name.replace(/\.local$/, '')))
  function sameSite(req) {
    const { origin, host } = req.headers
    const site = req.headers['sec-fetch-site']
    if (site && site !== 'same-origin') return false
    if (origin === undefined) return true
    return origin === 'http://' + host || origin === 'https://' + host
  }

  const mayTry = meter(tries.burst, tries.perSecond, clock)
  const anyMayTry = meter(allTries.burst, allTries.perSecond, clock)
  const door =
    password &&
    gate(password, {
      clock,
      sameSite,
      timeout: bodyTimeout,
      mayTry: (who) => mayTry(who) && anyMayTry('all'),
    })

  async function api(req, res) {
    const send = (body, status = 200) => {
      const text = JSON.stringify(body)
      res.writeHead(status, {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(text),
        'Cache-Control': 'no-store',
        // Never wait on the rest of a refused upload.
        ...(status === 413 ? { Connection: 'close' } : {}),
      })
      res.end(text)
    }
    try {
      if (req.method !== 'POST') throw new PartyError('Use the game to talk to this server.', 'invalid', 405)
      if (!/^application\/json(\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] ?? ''))
        throw new PartyError('Use the game to talk to this server.', 'invalid', 415)
      if (!sameSite(req)) throw new PartyError('Open the game from this server.', 'invalid', 403)
      const who = address(req)
      if (!mayAsk(who)) throw new PartyError('Too many requests. Wait a moment.', 'busy', 429)
      const data = await readBody(req, bodyTimeout)
      if (['create', 'join'].includes(data?.op) && !mayJoin(who))
        throw new PartyError('Too many rooms opened. Wait a moment.', 'busy', 429)
      // Only the person at this computer needs to know what phones should open.
      const bound = req.socket.server.address()
      const lan =
        loopback(nameOf(req.headers.host)) && bound && !loopback(bound.address)
          ? lanAddresses(bound.port)
          : undefined
      send(handle(data, { lan }))
    } catch (error) {
      if (req.destroyed && !req.complete) return
      if (error instanceof PartyError)
        return send({ error: error.message, code: error.code, boot: handle.boot }, error.status)
      log('Party request failed:', error?.name ?? 'Error', error?.stack?.split('\n')[1]?.trim() ?? '')
      send({ error: 'Something went wrong. Try again.', code: 'server' }, 500)
    }
  }

  const server = createServer(
    {
      headersTimeout: 8000,
      requestTimeout: 12000,
      connectionsCheckingInterval: 2000,
      keepAliveTimeout: 20000,
    },
    (req, res) => {
      if (req.url === '/healthz') {
        res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' })
        res.end('ok')
        return
      }
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
      res.setHeader('Content-Security-Policy', policy)
      if (!trusted(nameOf(req.headers.host))) {
        res.writeHead(421, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('This address is not on the party list. See PARTY_HOSTS in server/party.mjs.')
        return
      }
      const answer = () => (req.url.split('?')[0] === '/api/party' ? api(req, res) : files(req, res))
      const secure = !!proxyHeader && req.headers['x-forwarded-proto'] === 'https'
      const work = door
        ? door(req, res, { who: address(req), secure }).then((known) => known && answer())
        : answer()
      work.catch(() => res.destroy())
    },
  )
  server.maxConnections = 400
  return server
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const flag = process.argv.indexOf('--port')
  const port = Number(flag < 0 ? process.env.PORT || 4173 : process.argv[flag + 1])
  const host = process.env.HOST || '127.0.0.1'
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('Use a port between 1 and 65535, for example: npm run party -- --port 4174')
    process.exit(1)
  }
  const password = process.env.PARTY_PASSWORD
  // A hosted copy fails to start rather than open to the whole internet.
  if ((process.env.PARTY_PRIVATE || password) && (password?.length ?? 0) < 8) {
    console.error('Set PARTY_PASSWORD to at least 8 characters.')
    process.exit(1)
  }
  const server = await partyServer({
    hosts: [
      ...(process.env.PARTY_HOSTS ?? '').split(','),
      process.env.FLY_APP_NAME ? process.env.FLY_APP_NAME + '.fly.dev' : '',
    ].filter(Boolean),
    password,
    proxyHeader: process.env.PARTY_PROXY_HEADER?.toLowerCase(),
    ...(process.env.PARTY_DIST ? { root: process.env.PARTY_DIST } : {}),
  })
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy. Try another with --port.` : e.message)
    process.exit(1)
  })
  server.listen(port, host, () => {
    const actual = server.address().port
    if (loopback(host)) {
      console.log('Pin Bandits party at http://' + host + ':' + actual)
      console.log('Only this computer can join. For phones on your network: HOST=0.0.0.0 npm run party')
    } else if (process.env.PARTY_PRIVATE) {
      console.log('Pin Bandits party is ready on port ' + actual + '. The password is on.')
    } else {
      const open = host === '0.0.0.0' || host === '::' ? lanAddresses(actual) : [`http://${host}:${actual}`]
      console.log('Pin Bandits party at ' + (open.join(' or ') || 'http://localhost:' + actual))
      console.log('Anyone on this network can open it. Rooms still need an invite code.')
    }
  })
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => {
      server.close(() => process.exit(0))
      server.closeIdleConnections()
      setTimeout(() => process.exit(0), 2000).unref()
    })
}
