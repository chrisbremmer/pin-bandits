// Party rooms. Clients submit inputs only. Every score comes from replaying
// those inputs through the same rules the cabinet uses. Nothing touches disk.
import { randomBytes, randomInt } from 'node:crypto'
import { start, advance } from '../src/rules.ts'
import { version } from '../src/challenge.ts'

/** The only errors whose text reaches a client. */
export class PartyError extends Error {
  constructor(message, code = 'invalid', status = 400) {
    super(message)
    this.code = code
    this.status = status
  }
}
const verify = (ok, message = 'That request is not valid.', code, status) => {
  if (!ok) throw new PartyError(message, code, status)
}

export const limits = {
  rooms: 200,
  members: 16,
  actions: 64,
  idle: 2 * 60 * 60 * 1000,
  age: 12 * 60 * 60 * 1000,
  // A full house may evict a room everybody walked out of this long ago.
  stale: 10 * 60 * 1000,
  online: 30 * 1000,
  handover: 90 * 1000,
}
const venues = 5
const seats = (r) => (r.rounds === 1 ? 2 : 8)
const present = (r) => r.members.filter((m) => !m.gone)
const players = (r) => present(r).filter((m) => !m.viewer)
const total = (g) => g.setup + g.bonus
const finished = (m) => m.game.phase === 'done'
const done = (r) => r.round > 0 && players(r).every(finished)
const over = (r) => done(r) && r.round === r.rounds
const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const roomKey = () => Array.from({ length: 10 }, () => letters[randomInt(letters.length)]).join('')
const secret = () => randomBytes(24).toString('hex')

// Exactly these fields may accompany each operation.
const fields = {
  hello: [],
  create: ['name', 'rounds'],
  join: ['code', 'name', 'viewer'],
  state: ['code', 'token'],
  play: ['code', 'token', 'round', 'seed', 'actions'],
  react: ['code', 'token', 'emoji'],
  seat: ['code', 'token', 'viewer'],
  next: ['code', 'token', 'round'],
  lobby: ['code', 'token', 'rounds'],
  remove: ['code', 'token', 'id'],
  leave: ['code', 'token'],
}

export function cleanName(name) {
  verify(typeof name === 'string' && name.length <= 64, 'Use a name with 1–16 letters or digits.', 'name')
  const text = name.normalize('NFKC').replace(/\s+/g, ' ').trim()
  verify(
    [...text].length <= 16 && /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]*$/u.test(text),
    'Use a name with 1–16 letters or digits.',
    'name',
  )
  return text
}
const same = (a, b) => a.toLocaleLowerCase('en') === b.toLocaleLowerCase('en')

/** New bonus games add new actions, so check the shape here and leave meaning
 * to the rules. A stable field order makes logs directly comparable. */
export function cleanAction(action) {
  const bad = 'That move is not valid.'
  verify(action && typeof action === 'object' && !Array.isArray(action), bad, 'illegal')
  const keys = Object.keys(action).filter((k) => k !== 'type')
  verify(
    Object.hasOwn(action, 'type') &&
      typeof action.type === 'string' &&
      /^[a-z]{1,16}$/.test(action.type) &&
      keys.length <= 5,
    bad,
    'illegal',
  )
  const clean = { type: action.type }
  for (const key of keys.sort()) {
    const value = action[key]
    verify(/^[a-z][a-zA-Z]{0,15}$/.test(key) && !(key in Object.prototype), bad, 'illegal')
    verify(
      typeof value === 'boolean' ||
        (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,32}$/.test(value)) ||
        (Number.isSafeInteger(value) && Math.abs(value) < 100000),
      bad,
      'illegal',
    )
    clean[key] = value === 0 ? 0 : value
  }
  return clean
}

function stage(r, m) {
  if (!r.round || m.viewer) return 'wait'
  if (finished(m)) return 'done'
  return ['setup', 'doors'].includes(m.game.phase) ? m.game.phase : 'bonus'
}

/** What one member may know. A racer learns how far along a rival is, never the
 * route, bonus or running score, until their own run is settled. */
function view(r, me, now) {
  const open = !r.round || me.viewer || finished(me) || done(r)
  return {
    id: me.id,
    host: r.host,
    code: r.code,
    round: r.round,
    rounds: r.rounds,
    route: r.route,
    seed: r.seed,
    done: done(r),
    over: over(r),
    match: r.match,
    revision: r.revision,
    emotes: r.emotes,
    members: r.members.map((m) => {
      const shown = open || m === me
      return {
        id: m.id,
        name: m.name,
        viewer: m.viewer,
        waiting: m.waiting,
        gone: m.gone,
        online: !m.gone && now - m.seen < limits.online,
        scores: m.viewer ? [] : Array.from({ length: r.round }, (_, i) => m.scores[i] ?? null),
        stage: stage(r, m),
        drop: r.round && !m.viewer ? Math.min(4, m.game.step) : 0,
        ...(shown && !m.viewer
          ? { phase: m.game.phase, points: total(m.game), actions: m.game.actions }
          : {}),
      }
    }),
  }
}

export function createLobby({ now: clock = Date.now, maxRooms = limits.rooms } = {}) {
  const rooms = new Map()
  // Lets a client tell a restarted server apart from being removed.
  const boot = randomBytes(6).toString('hex')

  function sweep(now) {
    for (const [code, r] of rooms)
      if (now - r.last > limits.idle || now - r.born > limits.age) rooms.delete(code)
  }
  function vacancy(now) {
    if (rooms.size < maxRooms) return true
    const [oldest] = [...rooms.values()].sort((a, b) => a.last - b.last)
    if (now - oldest.last <= limits.stale) return false
    return rooms.delete(oldest.code)
  }
  function heir(r, now) {
    const others = present(r).filter((m) => m.id !== r.host)
    const awake = others.filter((m) => now - m.seen < limits.online)
    return awake.find((m) => !m.viewer) ?? awake[0]
  }
  function admit(r, name, viewer, now) {
    const running = r.round > 0
    const crowded = players(r).length >= seats(r)
    const m = {
      id: ++r.serial,
      name,
      viewer: viewer || running || crowded,
      // Wants a chair, and gets one when the next match begins.
      waiting: !viewer && (running || crowded),
      gone: false,
      game: start(r.seed),
      scores: [],
      token: secret(),
      seen: now,
      reacted: -Infinity,
    }
    r.members.push(m)
    r.revision++
    return m
  }
  function depart(r, m, now) {
    m.token = null
    // Keep finished rounds on the table. A lobby has nothing to keep.
    if (r.round && !m.viewer) m.gone = true
    else r.members = r.members.filter((x) => x !== m)
    const rest = present(r)
    if (!rest.length) rooms.delete(r.code)
    else if (m.id === r.host) r.host = (heir(r, now) ?? players(r)[0] ?? rest[0]).id
  }
  function reset(r) {
    r.round = 0
    r.route = []
    r.members = present(r)
    for (const m of r.members) {
      m.scores = []
      m.game = start(r.seed)
    }
    // Duel to tournament and back changes the number of chairs.
    for (const m of players(r).slice(seats(r))) Object.assign(m, { viewer: true, waiting: true })
    for (const m of r.members)
      if (m.waiting && players(r).length < seats(r)) Object.assign(m, { viewer: false, waiting: false })
  }
  function play(r, me, data) {
    const { actions, seed, round } = data
    verify(!me.viewer, 'You are watching this round.', 'stale')
    verify(r.round > 0 && seed === r.seed && round === r.round, 'That round is over.', 'stale')
    verify(Array.isArray(actions) && actions.length <= limits.actions, 'That move is not valid.', 'illegal')
    const log = actions.map(cleanAction)
    const known = me.game.actions
    verify(
      known.every((a, i) => i >= log.length || JSON.stringify(a) === JSON.stringify(log[i])),
      'Your room run has moved on. Resume it from the room.',
      'diverged',
    )
    if (log.length <= known.length) return false
    let g = me.game
    for (const a of log.slice(known.length)) {
      verify(g.phase !== 'done', 'That run is already finished.', 'illegal')
      try {
        g = advance(g, a)
      } catch {
        throw new PartyError('That move is not allowed here.', 'illegal')
      }
    }
    // Paths are rebuilt by each client, and would dominate the memory of a room.
    me.game = { ...g, paths: [], actions: log }
    if (finished(me)) me.scores[r.round - 1] = total(g)
    return true
  }

  function handle(data, { lan } = {}) {
    verify(data && typeof data === 'object' && !Array.isArray(data), 'Unreadable request.')
    verify(
      data.version === version,
      'This room runs a different version of the game. Reload.',
      'version',
      409,
    )
    const { op } = data
    verify(typeof op === 'string' && Object.hasOwn(fields, op), 'Unknown request.')
    verify(
      Object.keys(data).every((k) => k === 'op' || k === 'version' || fields[op].includes(k)),
      'Unknown field.',
    )
    const now = clock()
    sweep(now)
    const reply = (r, me, extra) => ({ boot, ...extra, ...(lan ? { lan } : {}), ...view(r, me, now) })
    if (op === 'hello') return { boot, ...(lan ? { lan } : {}) }

    if (op === 'create') {
      const name = cleanName(data.name)
      verify(data.rounds === 1 || data.rounds === 5, 'Choose a duel or a five-round tournament.')
      verify(vacancy(now), 'Every room is taken. Try again later.', 'full', 503)
      let code = roomKey()
      while (rooms.has(code)) code = roomKey()
      const r = {
        code,
        seed: 0,
        host: 1,
        born: now,
        last: now,
        match: 0,
        round: 0,
        rounds: data.rounds,
        route: [],
        members: [],
        serial: 0,
        revision: 0,
        emotes: [],
        spoken: 0,
      }
      rooms.set(code, r)
      const me = admit(r, name, false, now)
      return reply(r, me, { token: me.token })
    }

    verify(
      typeof data.code === 'string' && /^[A-Z2-9]{10}$/.test(data.code),
      'Check the invite code.',
      'room',
    )
    const r = rooms.get(data.code)
    if (op === 'join') {
      verify(r, 'No open room has that code. It may have expired.', 'room', 404)
      const name = cleanName(data.name)
      verify(data.viewer === undefined || typeof data.viewer === 'boolean')
      verify(present(r).length < limits.members, 'That room is full.', 'full')
      verify(
        !present(r).some((m) => same(m.name, name)),
        'That name is taken. If it was you, ask the host to remove the old seat.',
        'name',
      )
      const me = admit(r, name, !!data.viewer, now)
      r.last = now
      return reply(r, me, { token: me.token })
    }

    verify(r, 'That room has closed.', 'expired', 404)
    const me =
      typeof data.token === 'string' && data.token.length === 48
        ? r.members.find((m) => m.token === data.token)
        : undefined
    verify(me, 'You are no longer in that room.', 'removed', 403)
    me.seen = r.last = now
    const host = r.members.find((m) => m.id === r.host)
    if (now - host.seen > limits.handover) {
      const next = heir(r, now)
      if (next) {
        r.host = next.id
        r.revision++
      }
    }

    if (op === 'state') return reply(r, me)
    if (op === 'play') {
      if (play(r, me, data)) r.revision++
      return reply(r, me)
    }
    if (op === 'react') {
      verify(Number.isInteger(data.emoji) && data.emoji >= 0 && data.emoji < 5, 'Pick a reaction.')
      if (now - me.reacted > 500) {
        me.reacted = now
        r.emotes = [...r.emotes, { seq: ++r.spoken, name: me.name, emoji: data.emoji }].slice(-8)
        r.revision++
      }
      return reply(r, me)
    }
    if (op === 'seat') {
      verify(typeof data.viewer === 'boolean')
      if (data.viewer) {
        // Standing up mid-match would erase finished rounds from the table.
        verify(me.viewer || !r.round, 'Finish or leave this match first.')
        Object.assign(me, { viewer: true, waiting: false })
      } else if (me.viewer) {
        const free = !r.round && players(r).length < seats(r)
        Object.assign(me, { viewer: !free, waiting: !free })
      }
      r.revision++
      return reply(r, me)
    }
    if (op === 'leave') {
      depart(r, me, now)
      r.revision++
      return { boot, left: true }
    }

    // Everything below belongs to the host.
    verify(me.id === r.host, 'Only the host can do that.', 'host', 403)
    if (op === 'remove') {
      const target = present(r).find((m) => m.id === data.id)
      verify(target, 'That player already left.')
      verify(target !== me, 'Use Leave to close your own seat.')
      depart(r, target, now)
    } else if (op === 'lobby') {
      verify(data.rounds === 1 || data.rounds === 5, 'Choose a duel or a five-round tournament.')
      verify(!r.round || done(r) || players(r).length < 2, 'Finish this round first.')
      r.rounds = data.rounds
      reset(r)
    } else {
      verify(data.round === r.round, 'The round already changed.', 'stale')
      verify(!r.round || done(r), 'Waiting for players to finish.')
      const fresh = !r.round || over(r)
      const ready = present(r).filter((m) => !m.viewer || (fresh && m.waiting)).length
      verify(ready >= 2, 'You need at least two players.', 'players')
      if (fresh) {
        reset(r)
        r.match++
        // Five rounds call at all five venues, in a new order for each match.
        r.route = Array.from({ length: venues }, (_, i) => i)
        for (let i = venues - 1; i > 0; i--) {
          const j = randomInt(i + 1)
          ;[r.route[i], r.route[j]] = [r.route[j], r.route[i]]
        }
        r.route = r.route.slice(0, r.rounds)
      }
      const last = r.seed
      do r.seed = randomInt(0, 800000000) * venues + r.route[r.round]
      while (r.seed === last)
      r.round++
      for (const m of r.members) m.game = start(r.seed)
    }
    r.revision++
    return reply(r, me)
  }
  handle.boot = boot
  return handle
}
