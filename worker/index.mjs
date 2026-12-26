// Pin Bandits on Cloudflare: the built game, one shared password and the same
// party rules as server/party.mjs. See HOSTING.md.
import { DurableObject } from 'cloudflare:workers'
import { version } from '../src/challenge.ts'
import { supply } from '../src/shot.ts'
import { createLeague } from '../server/league.mjs'
import { createLobby, limits, PartyError, roomKey } from '../server/lobby.mjs'
import { meter } from '../server/meter.mjs'
import { policy } from '../server/policy.mjs'
import { ask, known, matches, secure, secured, welcome } from './door.mjs'
import { reader } from './shots.ts'
import table from './shots.json'

if (table.version !== version) throw Error('Run npm run shots, then build again.')
supply(reader(table.shots))

const maxBody = 8192
// Rooms are kept in storage, so no client ever needs to hear about a restart.
const boot = 'cloud'
const minute = 60 * 1000

/** One room. Cloudflare may put it to sleep whenever nobody is asking, so every
 * change is stored before anyone hears about it. */
export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.mayAsk = meter(240, 60, Date.now)
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get('room')
      this.lobby = createLobby({ maxRooms: 1, boot, newCode: () => this.code })
      if (!saved) return
      this.code = saved.code
      this.lobby.restore(saved)
      this.kept = { revision: saved.revision, last: saved.last }
    })
  }
  async play(code, data, who) {
    this.code = code
    try {
      if (!this.mayAsk(who)) throw new PartyError('Too many requests. Wait a moment.', 'busy', 429)
      if (data.op === 'create' && this.lobby.snapshot(code))
        throw new PartyError('Try that again.', 'busy', 503)
      const body = this.lobby(data)
      await this.keep()
      return { status: 200, body }
    } catch (error) {
      // Looking in can hand the host's chair on, even when the answer is no.
      await this.keep()
      if (!(error instanceof PartyError)) throw error
      return { status: error.status, body: { error: error.message, code: error.code, boot } }
    }
  }
  async keep() {
    const room = this.lobby.snapshot(this.code)
    if (!room) {
      if (!this.kept) return
      this.kept = undefined
      await this.ctx.storage.deleteAlarm()
      await this.ctx.storage.deleteAll()
      return
    }
    // A poll changes nothing but the time, so note it only now and then.
    if (this.kept?.revision === room.revision && room.last - this.kept.last < 10 * minute) return
    if (!this.kept) await this.ctx.storage.setAlarm(Date.now() + limits.idle + minute)
    await this.ctx.storage.put('room', room)
    this.kept = { revision: room.revision, last: room.last }
  }
  /** Clears out a room once it has expired. */
  async alarm() {
    if (!this.kept) return
    await this.keep()
    if (this.kept) await this.ctx.storage.setAlarm(Date.now() + 30 * minute)
  }
}

/** The crews' record for Today's Vault. There is one of these, and only where the
 * settings bind it: the friends' copy has a league and the live game has none. */
export class League extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.mayAsk = meter(240, 60, Date.now)
    this.mayEnrol = meter(40, 0.5, Date.now)
    ctx.blockConcurrencyWhile(async () => {
      const saved = await ctx.storage.get('league')
      this.league = createLeague({
        // A record that cannot be read throws here, so nothing is ever saved over it.
        load: () => saved && JSON.parse(saved),
        save: (state) => (this.changed = state),
      })
      await this.keep()
    })
  }
  async play(data, who) {
    try {
      if (!this.mayAsk(who)) throw new PartyError('Too many requests. Wait a moment.', 'busy', 429)
      if (['enroll', 'crew', 'join'].includes(data?.op) && !this.mayEnrol(who))
        throw new PartyError('Too many new names. Wait a moment.', 'busy', 429)
      return { status: 200, body: this.league(data) }
    } catch (error) {
      if (!(error instanceof PartyError)) throw error
      return { status: error.status, body: { error: error.message, code: error.code } }
    } finally {
      // Stored before anyone hears about it, as a room is.
      await this.keep()
    }
  }
  async keep() {
    if (!this.changed) return
    const text = JSON.stringify(this.changed)
    this.changed = undefined
    await this.ctx.storage.put('league', text)
  }
}

/** Counts password guesses and new rooms for everyone together. */
export class Door extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env)
    this.guess = meter(10, 0.1, Date.now)
    this.anyGuess = meter(60, 1, Date.now)
    this.enter = meter(30, 0.5, Date.now)
  }
  mayGuess(who) {
    return this.guess(who) && this.anyGuess('all')
  }
  mayEnter(who) {
    return this.enter(who)
  }
}

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  })

function sameSite(request) {
  const site = request.headers.get('sec-fetch-site')
  if (site && site !== 'same-origin') return false
  const origin = request.headers.get('origin')
  return origin === null || origin === new URL(request.url).origin
}

/** The body as text, or undefined when it is longer than allowed. */
async function read(request, max) {
  if (Number(request.headers.get('content-length')) > max) return
  if (!request.body) return ''
  const chunks = []
  let size = 0
  for await (const chunk of request.body) {
    size += chunk.length
    if (size > max) return
    chunks.push(chunk)
  }
  const all = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    all.set(chunk, at)
    at += chunk.length
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(all)
}

/** What a page asked, once it is sure that it was one of ours. */
async function asked(request) {
  if (request.method !== 'POST') throw new PartyError('Use the game to talk to this server.', 'invalid', 405)
  if (!/^application\/json(\s*;\s*charset=utf-8)?$/i.test(request.headers.get('content-type') ?? ''))
    throw new PartyError('Use the game to talk to this server.', 'invalid', 415)
  if (!sameSite(request)) throw new PartyError('Open the game from this server.', 'invalid', 403)
  let data
  try {
    const text = await read(request, maxBody)
    if (text === undefined) throw new PartyError('That request is too large.', 'invalid', 413)
    data = JSON.parse(text)
  } catch (error) {
    if (error instanceof PartyError) throw error
    throw new PartyError('Unreadable request.')
  }
  return data
}

async function crews(request, env, who) {
  const { status, body } = await env.LEAGUE.getByName('league').play(await asked(request), who)
  return json(body, status)
}

async function party(request, env, who) {
  const data = await asked(request)
  // These need no room. The lobby gives the usual answer or complaint.
  const op = data?.op
  if (op !== 'create' && !(typeof data?.code === 'string' && /^[A-Z2-9]{10}$/.test(data.code)))
    return json(createLobby({ boot })(data))
  if (['create', 'join'].includes(op) && !(await env.DOOR.getByName('door').mayEnter(who)))
    throw new PartyError('Too many rooms opened. Wait a moment.', 'busy', 429)
  const code = op === 'create' ? roomKey() : data.code
  const { status, body } = await env.ROOMS.getByName(code).play(code, data, who)
  return json(body, status)
}

export default {
  async fetch(request, env) {
    const moved = secure(request)
    if (moved) return moved
    const { pathname } = new URL(request.url)
    const password = env.PARTY_PASSWORD
    // The friends' copy says so in its settings. Anything else fails shut rather than
    // open to the whole internet.
    const open = env.OPEN === 'yes'
    if (!open && (typeof password !== 'string' || password.length < 8))
      return new Response('This vault has no password yet. See HOSTING.md.', {
        status: 503,
        headers: { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' },
      })
    const who = request.headers.get('cf-connecting-ip') ?? ''
    if (!open && !(await known(request, password))) {
      if (pathname === '/api/party')
        return json({ error: 'Enter the password again.', code: 'password' }, 401)
      if (pathname !== '/' || request.method !== 'POST') return ask(401, '', request.method === 'HEAD')
      if (!sameSite(request)) return ask(403, 'Open this page directly and try again.')
      if (!(await env.DOOR.getByName('door').mayGuess(who))) return ask(429, 'Too many tries. Wait a minute.')
      const text = await read(request, 1024).catch(() => '')
      const given = new URLSearchParams(text ?? '').get('password') ?? ''
      return (await matches(given, password))
        ? welcome(request, password)
        : ask(401, 'That’s not it. Try again.')
    }
    const answer =
      pathname === '/api/party' ? party : pathname === '/api/league' && env.LEAGUE ? crews : undefined
    if (answer)
      try {
        return await answer(request, env, who)
      } catch (error) {
        if (error instanceof PartyError)
          return json({ error: error.message, code: error.code, boot }, error.status)
        console.error('Request failed:', pathname, error?.name ?? 'Error')
        return json({ error: 'Something went wrong. Try again.', code: 'server' }, 500)
      }
    // Signing in twice, for example from the back button.
    if (!open && request.method === 'POST' && pathname === '/') return welcome(request, password)
    const file = await env.ASSETS.fetch(request)
    const response = new Response(file.body, file)
    response.headers.set('Content-Security-Policy', policy)
    response.headers.set('X-Content-Type-Options', 'nosniff')
    response.headers.set('Referrer-Policy', 'no-referrer')
    response.headers.set('Cross-Origin-Resource-Policy', 'same-origin')
    response.headers.set('X-Robots-Tag', 'noindex')
    response.headers.set('Strict-Transport-Security', secured)
    response.headers.set(
      'Cache-Control',
      pathname.startsWith('/assets/') && file.ok
        ? 'private, max-age=31536000, immutable'
        : 'private, no-cache',
    )
    return response
  },
}
