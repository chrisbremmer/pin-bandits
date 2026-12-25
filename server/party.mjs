// One authoritative party server for a circle of friends. Rooms live in its
// memory. The league is kept in one file and comes back after a restart.
//   npm run build && npm run party -- --port 4174
// It answers this computer only. To invite phones on the same trusted network:
//   HOST=0.0.0.0 npm run party -- --port 4174
// A tunnel or reverse proxy needs its public name listed: PARTY_HOSTS=game.example
// The league file is data.nosync/league.json unless LEAGUE_DATA names another,
// and Mabel rings LEAGUE_MABEL_MINUTES after a look (180, or 0 for no wait).
//   npm run today
// is this server with --demo: a house crew of stand-ins, a Mabel who rings
// after a minute and a way to turn the day, on a file of its own. See
// server/demo.mjs. Add -- --fresh to start that file over.
//   npm run pb3
// is all of the 3.0 prototypes: that demo on another file of its own, with --preview.
import { createServer } from 'node:http'
import { isIP } from 'node:net'
import { hostname, networkInterfaces } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { initPhysics } from '../src/physics.ts'
import { demo } from './demo.mjs'
import { checkRecord, createLeague } from './league.mjs'
import { createLobby, PartyError } from './lobby.mjs'
import { meter } from './meter.mjs'
import { policy } from './policy.mjs'
import { site } from './site.mjs'
import { fileStore, leaguePath, mabelWait, Taken } from './store.mjs'

export { createLobby } from './lobby.mjs'

const maxBody = 8192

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
  // Sixteen people behind one home router can poll without touching these. The
  // league counts newcomers by itself, and there each of them enrols and then
  // joins a crew, all in the same minute.
  requests = { burst: 240, perSecond: 60 },
  joins = { burst: 40, perSecond: 0.5 },
  // What createLeague is given besides the clock, or a sentence for players
  // when this server has no league. Left alone the league lives in memory:
  // it is `npm run party` that keeps it in a file.
  league: record = {},
  // Something to stand between requests and the league. Only the demo does.
  wrap = (league) => league,
  // Deal each day's vault before anybody asks for it.
  warm = false,
  log = console.error,
} = {}) {
  await initPhysics()
  const handle = createLobby({ now: clock, maxRooms })
  const league = typeof record === 'string' ? undefined : wrap(createLeague({ now: clock, ...record }))
  const files = site(root)
  const allowed = new Set([hostname().toLowerCase(), ...hosts.map((h) => h.trim().toLowerCase())])
  const mayAsk = meter(requests.burst, requests.perSecond, clock)
  const mayJoin = meter(joins.burst, joins.perSecond, clock)
  const mayEnrol = meter(joins.burst, joins.perSecond, clock)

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

  /** One front door for both protocols: JSON only, from this site, small and
   * not too often. `answer` is the room or the league behind it. */
  async function api(req, res, answer) {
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
      const who = req.socket.remoteAddress ?? ''
      if (!mayAsk(who)) throw new PartyError('Too many requests. Wait a moment.', 'busy', 429)
      send(answer(await readBody(req, bodyTimeout), who, req))
    } catch (error) {
      if (req.destroyed && !req.complete) return
      // A room lives in this server's memory, so its clients are told which boot they reached.
      const boot = answer === party ? { boot: handle.boot } : {}
      if (error instanceof PartyError)
        return send({ error: error.message, code: error.code, ...boot }, error.status)
      log(
        (answer === party ? 'Party' : 'League') + ' request failed:',
        error?.name ?? 'Error',
        error?.stack?.split('\n')[1]?.trim() ?? '',
      )
      send({ error: 'Something went wrong. Try again.', code: 'server' }, 500)
    }
  }
  function party(data, who, req) {
    if (['create', 'join'].includes(data?.op) && !mayJoin(who))
      throw new PartyError('Too many rooms opened. Wait a moment.', 'busy', 429)
    // Only the person at this computer needs to know what phones should open.
    const bound = req.socket.server.address()
    const lan =
      loopback(nameOf(req.headers.host)) && bound && !loopback(bound.address)
        ? lanAddresses(bound.port)
        : undefined
    return handle(data, { lan })
  }
  function crews(data, who) {
    if (!league) throw new PartyError(record, 'closed', 503)
    if (['enroll', 'crew', 'join'].includes(data?.op) && !mayEnrol(who))
      throw new PartyError('Too many new names. Wait a moment.', 'busy', 429)
    return league(data)
  }
  const apis = { '/api/party': party, '/api/league': crews }

  const server = createServer(
    {
      headersTimeout: 8000,
      requestTimeout: 12000,
      connectionsCheckingInterval: 2000,
      keepAliveTimeout: 20000,
    },
    (req, res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Referrer-Policy', 'no-referrer')
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
      res.setHeader('Content-Security-Policy', policy)
      if (!trusted(nameOf(req.headers.host))) {
        res.writeHead(421, { 'Content-Type': 'text/plain; charset=utf-8' })
        res.end('This address is not on the party list. See PARTY_HOSTS in server/party.mjs.')
        return
      }
      const path = req.url.split('?')[0]
      const work = Object.hasOwn(apis, path) ? api(req, res, apis[path]) : files(req, res)
      work.catch(() => res.destroy())
    },
  )
  server.maxConnections = 400
  if (league && warm) {
    // A board nobody has shot at is about a second of physics. Deal each vault
    // before its day opens, a few shots at a time so requests get a turn.
    const deal = () => {
      try {
        if (league.warm()) setImmediate(deal)
      } catch (error) {
        log('League vault failed:', error?.name ?? 'Error')
      }
    }
    const timer = setInterval(deal, 10 * 60 * 1000)
    timer.unref()
    server.once('listening', () => setImmediate(deal))
    server.on('close', () => clearInterval(timer))
  }
  return server
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  // The prototypes have a port of their own, and the demo's crew with them.
  const preview = process.argv.includes('--preview')
  if (preview) process.env.PORT ||= '4190'
  const flag = process.argv.indexOf('--port')
  const port = Number(flag < 0 ? process.env.PORT || 4173 : process.argv[flag + 1])
  const host = process.env.HOST || '127.0.0.1'
  const demoing = preview || process.argv.includes('--demo')
  // A browser keeps what somebody has played apart for localhost and for 127.0.0.1. So every
  // command goes by one name: the party by the one it has always printed, where people have
  // chips, and the demos by the README's. Whoever asks for a name gets that.
  const name = loopback(process.env.HOST) ? host : demoing ? 'localhost' : '127.0.0.1'
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('Use a port between 1 and 65535, for example: npm run party -- --port 4174')
    process.exit(1)
  }
  // A file each, so that both demos and a real crew can be open at the same time.
  const path = leaguePath(process.env, preview ? 'pb3' : demoing ? 'demo' : 'league')
  let wait
  try {
    wait = mabelWait()
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
  let file, league, wrap
  try {
    // The demo keeps more than a league in its file, and looks it over by itself.
    file = fileStore(path, demoing ? {} : { check: checkRecord })
    // Read now, while a file nobody can use still costs only the league. It is
    // left as it is: without a league, nothing is ever saved over it.
    if (demoing) {
      const { record, wrap: around } = demo(file, { wait, fresh: process.argv.includes('--fresh') })
      league = record
      wrap = around
    } else {
      const record = file.load()
      league = { load: () => record, save: file.save, wait }
    }
  } catch (error) {
    // Two servers on one file would each write over the other. Parties need no file.
    file?.close()
    file = undefined
    const why = error.code ? `The league file ${path} cannot be opened: ${error.message}.` : error.message
    console.error(why + ' This server runs without a league.')
    league =
      error instanceof Taken
        ? 'The league is open on another server on this computer.'
        : 'This server could not open its league file.'
  }
  const server = await partyServer({
    hosts: (process.env.PARTY_HOSTS ?? '').split(',').filter(Boolean),
    ...(process.env.PARTY_DIST ? { root: process.env.PARTY_DIST } : {}),
    league,
    ...(wrap ? { wrap } : {}),
    warm: true,
  })
  // Ctrl+C must not cost the league its last quarter second: exiting writes it.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => process.exit(0))
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${port} is busy. Try another with --port.` : e.message)
    if (preview && e.code === 'EADDRINUSE')
      console.error(
        `If an earlier npm run pb3 has it, it is still at http://${name}:${port}/#preview\nOtherwise: npm run pb3 -- --port ${port + 1}`,
      )
    process.exit(1)
  })
  server.listen(port, host, () => {
    const actual = server.address().port
    const here = `http://${name}:${actual}`
    if (loopback(host)) {
      console.log('Pin Bandits party at ' + here)
      const run = preview ? 'pb3' : demoing ? 'today' : 'party'
      console.log(`Only this computer can join. For phones on your network: HOST=0.0.0.0 npm run ${run}`)
    } else {
      const open = host === '0.0.0.0' || host === '::' ? lanAddresses(actual) : [`http://${host}:${actual}`]
      console.log('Pin Bandits party at ' + (open.join(' or ') || here))
      console.log('Anyone on this network can open it. Rooms still need an invite code.')
    }
    if (file) console.log('The league is kept in ' + file.path)
    const at = loopback(host) ? here : (lanAddresses(actual)[0] ?? here)
    if (demoing) console.log(`Today's Vault: ${at}/#today`)
    if (preview)
      console.log(`\nStop it with Ctrl+C. The same command picks everything up again.\nOpen ${at}/#preview`)
  })
}
