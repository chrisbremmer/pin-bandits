// One authoritative, in-memory party server. UI clients submit inputs only.
import { createServer } from 'node:http'
import { randomBytes, randomInt } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { extname, join } from 'node:path'
import { initPhysics } from '../src/physics.ts'
import { start, advance } from '../src/rules.ts'
import { version } from '../src/challenge.ts'

const staticRoot = fileURLToPath(new URL('../dist/', import.meta.url))
const types = {
  '.js': 'text/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.webm': 'video/webm',
  '.jpg': 'image/jpeg',
}
const verify = (v, msg = 'Invalid play') => {
  if (!v) throw Error(msg)
}
const players = (r) => r.members.filter((p) => !p.viewer)
const score = (g) => g.setup + g.bonus
const done = (r) => r.round > 0 && players(r).every((p) => p.game.phase === 'done')
const roomKey = () =>
  Array.from({ length: 10 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[randomInt(32)]).join('')
const secret = () => randomBytes(24).toString('hex')
function view(r, p) {
  return {
    id: p.id,
    host: r.host,
    code: r.code,
    round: r.round,
    rounds: r.rounds,
    seed: r.seed,
    done: done(r),
    revision: r.revision,
    emotes: r.emotes,
    members: r.members.map((m) => ({
      id: m.id,
      name: m.name,
      viewer: m.viewer,
      scores: m.scores,
      points: score(m.game),
      phase: m.game.phase,
      actions: m.game.actions,
      online: Date.now() - m.seen < 30000,
    })),
  }
}
export function createLobby() {
  const rooms = new Map()
  function handle(data) {
    const { op, token, name } = data
    verify(version === data.version, 'Update the game before joining.')
    const now = Date.now()
    for (const [code, r] of rooms) if (now - r.last > 2 * 60 * 60 * 1000) rooms.delete(code)
    let r = rooms.get(data.code)
    if (op === 'create' || op === 'join') {
      verify(
        typeof name === 'string' && /^[\p{L}\p{N} _-]{1,16}$/u.test(name) && name.trim(),
        'Use a name with 1–16 letters or digits.',
      )
      if (op === 'create') {
        verify(rooms.size < 200, 'Room limit reached. Try later.')
        let code = roomKey()
        while (rooms.has(code)) code = roomKey()
        r = {
          code,
          seed: 0,
          host: 1,
          last: now,
          round: 0,
          rounds: data.rounds === 5 ? 5 : 1,
          members: [],
          serial: 0,
          revision: 0,
          emotes: [],
        }
        rooms.set(code, r)
      }
      verify(r, 'Room not found. Check the code and host.')
      const viewer =
        !!r.round || !!(data.viewer && op === 'join') || players(r).length >= (r.rounds === 1 ? 2 : 8)
      verify(r.members.length < 16, 'Room is full.')
      verify(
        !r.members.some((p) => p.name.toLowerCase() === name.trim().toLowerCase()),
        'That name is taken.',
      )
      const p = {
        id: ++r.serial,
        name: name.trim(),
        viewer,
        game: start(r.seed),
        scores: [],
        token: secret(),
        seen: now,
        lastReact: 0,
      }
      r.members.push(p)
      r.revision++
      return { token: p.token, ...view(r, p) }
    }
    const p = r?.members.find((m) => m.token === token)
    verify(p, 'Session ended. Rejoin with your code.')
    p.seen = r.last = now
    if (op === 'state') return view(r, p)
    if (op === 'play') {
      const { actions, seed } = data
      verify(!p.viewer && r.round && seed === r.seed, 'Round unavailable.')
      verify(Array.isArray(actions) && actions.length <= 48, 'Invalid moves.')
      const known = p.game.actions
      verify(
        known.every((a, i) => i >= actions.length || JSON.stringify(a) === JSON.stringify(actions[i])),
        'Resume the current room run.',
      )
      if (actions.length <= known.length) return view(r, p)
      let g = p.game
      for (const a of actions.slice(known.length)) {
        verify(
          g.phase !== 'done' &&
            a &&
            typeof a.type === 'string' &&
            Object.values(a).every(
              (x) =>
                typeof x === 'boolean' ||
                (typeof x === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(x)) ||
                (Number.isSafeInteger(x) && Math.abs(x) < 100000),
            ),
        )
        g = advance(g, a)
      }
      p.game = g
      if (g.phase === 'done') p.scores.push(score(g))
    } else if (op === 'react') {
      verify(Number.isInteger(data.emoji) && data.emoji >= 0 && data.emoji < 5, 'Select a reaction.')
      if (now - p.lastReact > 500) {
        p.lastReact = now
        r.emotes.push({ seq: r.revision + 1, name: p.name, emoji: data.emoji })
        r.emotes = r.emotes.slice(-8)
      }
    } else if (op === 'next') {
      verify(p.id === r.host && data.round === r.round, 'Host only.')
      verify(players(r).length >= 2, 'Needs at least two players.')
      verify(!r.round || done(r), 'Waiting for players.')
      if (r.round === r.rounds) {
        r.round = 0
        for (const m of r.members) m.scores = []
      }
      r.round++
      // Visit every location once per tournament. Solo duels get a random board.
      r.seed = randomInt(0, 800000000) * 5 + (r.rounds === 5 ? r.round - 1 : randomInt(5))
      for (const m of r.members) m.game = start(r.seed)
    } else if (op === 'leave' || op === 'remove') {
      verify(op === 'leave' || (p.id === r.host && data.id !== p.id), 'Host only.')
      const id = op === 'leave' ? p.id : data.id
      r.members = r.members.filter((m) => m.id !== id)
      if (!players(r).length) rooms.delete(r.code)
      else if (id === r.host) r.host = players(r)[0].id
      if (op === 'leave') {
        r.revision++
        return { left: true }
      }
    } else throw Error('Unknown request.')
    r.revision++
    return view(r, p)
  }
  return handle
}
export async function partyServer() {
  await initPhysics()
  const handle = createLobby()
  return createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cache-Control', 'no-store')
    function json(o, status = 200) {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(o))
    }
    if (req.url === '/api/party') {
      try {
        verify(
          req.method === 'POST' && req.headers['content-type'] === 'application/json',
          'Use the game client.',
        )
        let payload = ''
        req.setEncoding('utf8')
        for await (const chunk of req) {
          payload += chunk
          verify(payload.length <= 8192, 'Payload too large.')
        }
        const data = JSON.parse(payload)
        json(handle(data))
      } catch (e) {
        json({ error: e.message }, 400)
      }
      return
    }
    try {
      let path = req.url.split('?')[0]
      if (path === '/') path = '/index.html'
      verify(
        ['GET', 'HEAD'].includes(req.method) && /^\/[a-zA-Z0-9_.\/-]+$/.test(path) && !path.includes('..'),
      )
      const file = join(staticRoot, path)
      const details = await stat(file)
      verify(details.isFile())
      res.writeHead(200, {
        'Content-Type': types[extname(file)] ?? 'application/octet-stream',
        'Content-Length': details.size,
      })
      if (req.method === 'HEAD') res.end()
      else
        createReadStream(file)
          .on('error', () => res.destroy())
          .pipe(res)
    } catch {
      res.writeHead(404)
      res.end('File not found')
    }
  })
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const server = await partyServer()
  const i = process.argv.indexOf('--port')
  const port = Number(i < 0 ? process.env.PORT || 4173 : process.argv[i + 1])
  const host = process.env.HOST || '127.0.0.1'
  server.listen(port, host, () => console.log('Pin Bandits party at http://' + host + ':' + port))
}
