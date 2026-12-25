// The league: one vault a day for a crew of friends, on a record that outlives
// the server. Clients submit inputs only, as in a party room, and every result
// comes from replaying them here through the rules the cabinet uses.
//
// A day's vault is locked by a picture: light these symbols and it opens. It is
// played in two runs. The first is a look round, two balls on one half of the
// vault. It counts for nothing and stays on the glass as chalk: the shots a crew
// has shown each other. Half of the vault is still unseen after it, so friends
// look at different halves. The second is the one that counts: four balls, one
// go, now or later that day. Its result is the ball that opened the lock, or
// that it held. Each run is taken once and never replaced.
//
// `play` takes a run as it goes, the way a party room does. The league keeps it
// from its first ball and wants to see that one finished, so a second tab or a
// second telephone goes on with it and gets no second try.
//
// Chalk stays sealed until a player has looked for themselves, and the results
// of others until theirs is in. Results are compared inside a crew only, never
// on a world ranking. A day that is over can still be played for a week. It
// opens the vault and touches nobody's table.
//
// The limit that cannot be fixed here: `daily` hands out the seed, and with the
// seed a determined player can work out the whole board at home. So can whoever
// enrols twice, though not unseen: whoever leaves a crew stays on its table for
// the days they played. That is why this is a crew game with nothing to win.
//
// Nothing here touches the network or the disk. A host passes `load` and
// `save`, and server/store.mjs keeps the one file the local server uses.
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { advance, Illegal, start } from '../src/rules.ts'
import { version } from '../src/challenge.ts'
import { shoot } from '../src/shot.ts'
import { checkTwist, jobMet } from '../src/games/twist.ts'
import { lockRules } from '../src/lock.ts'
import { carries, dice } from '../src/moves.ts'
import { isAlias, isGang } from '../src/names.ts'
import { lockOf, shotAt, shots } from '../src/odds.ts'
import { cleanAction, cleanName, PartyError, roomKey, same } from './lobby.mjs'
import found from './locks.json' with { type: 'json' }

/** The only errors whose text reaches a client. They are a party room's own
 * kind, so one guard in front of the server knows both. */
export { PartyError as LeagueError }
const verify = (ok, message = 'That request is not valid.', code, status) => {
  if (!ok) throw new PartyError(message, code, status)
}

const hour = 60 * 60 * 1000
const dayLong = 24 * hour
export const limits = {
  players: 500,
  /** Players in one crew, and crews for one player. */
  members: 50,
  crews: 5,
  /** Inputs in one run, as in a party room. */
  actions: 64,
  /** Chalk lines from other people on one ball. */
  chalk: 7,
  /** How long after a player's look Mabel rings, unless the host says. */
  wait: 3 * hour,
  /** Days that are over and can still be played. */
  back: 7,
  /** Days kept on the record, counting those that somebody played. */
  days: 35,
}
const kinds = ['look', 'crack']
const plain = (x) => !!x && typeof x === 'object' && !Array.isArray(x)
/** A record's own entry. Nothing a client names can reach what every object inherits. */
const own = (record, key) => (record && Object.hasOwn(record, key) ? record[key] : undefined)
const digest = (token) => createHash('sha256').update(token).digest('hex')

// Exactly these fields may accompany each operation.
const fields = {
  hello: [],
  enroll: ['name'],
  me: ['token'],
  crew: ['token', 'name'],
  join: ['token', 'code'],
  leave: ['token', 'crew'],
  daily: ['token', 'day', 'crew'],
  play: ['token', 'day', 'kind', 'late', 'actions'],
  glass: ['token', 'day'],
  ring: ['token', 'day'],
  table: ['token', 'day', 'crew'],
  week: ['token', 'day', 'crew'],
}

const dayName = (n) => new Date(n * dayLong).toISOString().slice(0, 10)
/** Days since 1970 for a real calendar date written YYYY-MM-DD. */
function dayNumber(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return
  const at = Date.parse(day + 'T00:00:00Z')
  // The 30th of February can be parsed, and is no date at all.
  if (Number.isFinite(at) && dayName(at / dayLong) === day) return at / dayLong
}
/** The first and last dates that are today somewhere on Earth, from UTC−12 to
 * UTC+14. A player gets a new vault at their own midnight, and nobody can
 * reach further forward than that. */
const open = (now) => [Math.floor((now - 12 * hour) / dayLong), Math.floor((now + 14 * hour) / dayLong)]
/** Those dates by name, earliest first: the days a run can count on. */
export function openDays(now = Date.now()) {
  const [first, last] = open(now)
  return Array.from({ length: last - first + 1 }, (_, i) => dayName(first + i))
}

// ─────────────── dealing

/** A whole number below `size`, fixed by the secret and by what is being drawn. */
const draw = (secret, what, n, size) =>
  createHmac('sha256', secret)
    .update(what + ' ' + n)
    .digest()
    .readUIntBE(0, 6) % size
/** Day `n`'s card from a pack of `size`, shuffled afresh by the secret for
 * every run of `size` days. Nothing comes round twice before everything has
 * come round once, and no pack opens on the card the last one closed on, so
 * two days running never match. Every day can be worked out alone. */
function deal(secret, what, n, size) {
  const pack = (k) => {
    const cards = Array.from({ length: size }, (_, i) => i)
    for (let i = size - 1; i > 0; i--) {
      const j = draw(secret, what + ' ' + k, i, i + 1)
      ;[cards[i], cards[j]] = [cards[j], cards[i]]
    }
    return cards
  }
  const k = Math.floor(n / size)
  const cards = pack(k)
  // Only the top two cards ever change places, so the pack before closed as it was shuffled.
  if (cards[0] === pack(k - 1)[size - 1]) [cards[0], cards[1]] = [cards[1], cards[0]]
  return cards[n - k * size]
}

// The locks that were measured and found fair, by house rule. `npm run locks`
// makes the file, and src/odds.ts says what is asked of a lock.
if (found.version !== version) throw Error('Run npm run locks. The locks were measured on another version.')
const read = (text) =>
  text.split(' ').map((word) => {
    const [board, picture] = word.split('.').map(Number)
    return { board, picture }
  })
const fair = Object.fromEntries(Object.entries(found.kind).map(([house, text]) => [house, read(text)]))
const hard = read(found.hard)
const rooms = ['reels', 'dynamite', 'diamond', 'wheel', 'motherlode']

/** What kind of night `n` is. Any seven nights running hold one hard lock and two
 * with a house rule, a different one each time. */
function nightOf(secret, n) {
  const at = n + draw(secret, 'week', 0, 7)
  const card = at % 7
  if (card === 4) return { house: 'none', hard: true }
  if (card !== 2 && card !== 6) return { house: 'none', hard: false }
  const turn = 2 * Math.floor(at / 7) + (card === 6 ? 1 : 0)
  return { house: ['once', 'nudge', turn % 2 ? 'left' : 'right'][turn % 3], hard: false }
}
/** Nights this close should not look alike. */
const span = 10
const nights = new Map()
/** The board and picture of night `n`. Two nights running never share a place or
 * a picture, and a picture stays away for as long as there is another. Nights
 * are dealt in ten rounds: each one minds those around it from earlier rounds
 * and no others, so any night can be worked out alone. */
function lockFor(secret, n) {
  const key = secret + ' ' + n
  const known = nights.get(key)
  if (known) return known
  const near = []
  for (let far = 1; far < span; far++)
    for (const m of [n - far, n + far]) if (m % span < n % span) near.push([far, lockFor(secret, m)])
  const venue = (lock) => lock.board % 5
  const alike = (lock) =>
    near.reduce(
      (sum, [far, other]) =>
        sum +
        (lock.picture === other.picture ? (far < 2 ? 1e6 : 10 * (span - far)) : 0) +
        (venue(lock) === venue(other) ? (far < 2 ? 1e6 : far < 5 ? 100 - 20 * far : 0) : 0) +
        (lock.board === other.board ? 30 : 0),
      0,
    )
  const night = nightOf(secret, n)
  const R = dice(draw(secret, 'lock', n, 2 ** 31))
  const lock = (night.hard ? hard : fair[night.house])
    .map((lock) => ({ ...lock, alike: alike(lock), rank: R(2 ** 31) }))
    .reduce((best, x) => ((x.alike - best.alike || x.rank - best.rank) < 0 ? x : best))
  if (nights.size > 2000) nights.clear()
  nights.set(key, lock)
  return lock
}
/** The vault of day `n`: a board, its rules with tonight's lock in them, and
 * whether it is the hard one of its week. The seed mod 30 is the board and the
 * rest of it is what waits in the bonus rooms. */
export function vault(secret, n) {
  const night = nightOf(secret, n)
  const { board, picture } = lockFor(secret, n)
  return {
    seed: draw(secret, 'seed', n, 100000000) * 30 + board,
    rules: lockRules(picture, night.house, rooms[deal(secret, 'room', n, rooms.length)]),
    hard: night.hard,
  }
}

/** Every shot a board can be asked for, as step, chute, rail and nudge: nine
 * steps, and a nudge either way on the four that are setup drops. */
const everyShot = Array.from({ length: 9 }, (_, step) =>
  [0, 1, 2, 3, 4].flatMap((chute) =>
    [-1, 1].flatMap((rail) => (step < 4 ? [0, -1, 1] : [0]).map((nudge) => [step, chute, rail, nudge])),
  ),
).flat()

/** One input, checked for shape and stripped of nothing: a field the rules
 * never read is refused, because a run is kept and shown to a whole crew. */
function input(action) {
  const clean = cleanAction(action)
  const known = own(carries, clean.type)
  verify(
    known && Object.keys(clean).every((k) => k === 'type' || known.includes(k)),
    'That move is not valid.',
    'illegal',
  )
  return clean
}
/** The setup balls of a run, as places in the list of shots. */
const balls = (actions) => {
  const end = actions.findIndex((a) => a.type !== 'drop')
  return (end < 0 ? actions : actions.slice(0, end)).map((a) => shotAt({ ...a, nudge: a.nudge ?? 0 }))
}

// ─────────────── the record

/** Whether every part the league reads is there and of its kind. */
function whole({ v, version, secret, serial, players, crews, days }) {
  const text = (...all) => all.every((x) => x && typeof x === 'string')
  const count = (...all) => all.every((x) => Number.isSafeInteger(x) && x >= 0)
  const each = (group, test) => plain(group) && Object.entries(group).every(([key, x]) => test(x, key))
  const inputs = (log) => !log || log.every((a) => text(a.type))
  const run = (x) => !x || (count(x.at, x.n) && x.crews.every((c) => text(c)) && inputs(x.actions))
  return (
    v === 2 &&
    text(version, secret) &&
    count(serial) &&
    // A serial left behind would give the next player somebody else's place.
    each(players, (p, id) => String(p.id) === id && p.id <= serial && text(p.name, p.key)) &&
    each(
      crews,
      (c, code) =>
        c.code === code &&
        text(c.name) &&
        c.members.every((id) => own(players, id)) &&
        (!c.numbers || each(c.numbers, (k, id) => count(k) && own(players, id))),
    ) &&
    each(
      days,
      (d, day) =>
        dayNumber(day) !== undefined &&
        checkTwist(d.rules).job.kind === 'picture' &&
        count(d.seed, d.count) &&
        each(
          d.runs,
          (r, id) =>
            own(players, id) &&
            (r.from === 0 || r.from === 2) &&
            run(r.look) &&
            run(r.crack) &&
            (!r.crack || (r.crack.ball >= 0 && r.crack.ball <= 4)) &&
            (!r.mabel || (count(r.mabel.at) && r.mabel.lines.every((l) => l.every((shot) => shots[shot])))) &&
            (!r.log || (kinds.includes(r.log.kind) && inputs(r.log.actions))),
        ),
    )
  )
}
/** Gives a saved record back, or throws. A file mended by hand can be good JSON
 * and half a league, and the next save would make that half all there is. */
export function checkRecord(record) {
  let ok = false
  try {
    ok = whole(record)
  } catch {
    /* It tripped over a part that is missing, or is something else. */
  }
  if (!ok) throw new Error('That is not a league record.')
  return record
}

export function createLeague({
  now: clock = Date.now,
  load,
  save,
  // Vaults are drawn from this. Made at random on first run and kept in the record.
  secret,
  wait = limits.wait,
} = {}) {
  const saved = load?.()
  const state =
    saved === undefined
      ? {
          v: 2,
          version,
          secret: secret ?? randomBytes(32).toString('hex'),
          serial: 0,
          players: {},
          crews: {},
          days: {},
        }
      : checkRecord(saved)
  if (secret !== undefined) state.secret = secret
  const keep = () => save?.(state)
  const played = (d) => Object.keys(d.runs).length > 0
  const crewsOf = (id) => Object.values(state.crews).filter((c) => c.members.includes(id))
  // Runs are kept as inputs, and inputs only mean something under the rules
  // that took them. After a rules change the results stay and the chalk goes. A
  // vault nobody has played yet is dealt again under the rules of now.
  const stale = state.version !== version
  if (stale)
    for (const [day, d] of Object.entries(state.days)) {
      for (const theirs of Object.values(d.runs)) {
        for (const kind of kinds) if (theirs[kind]) delete theirs[kind].actions
        delete theirs.log
        delete theirs.mabel
      }
      if (!played(d)) delete state.days[day]
    }
  state.version = version
  if (!saved || stale) keep()
  // Tokens are never kept, only what they hash to.
  const byKey = new Map(Object.values(state.players).map((p) => [p.key, p]))

  function admit(name, token, standin) {
    verify(byKey.size < limits.players, 'The league is full.', 'full', 503)
    const p = { id: ++state.serial, name, key: digest(token), ...(standin ? { standin: true } : {}) }
    state.players[p.id] = p
    byKey.set(p.key, p)
    keep()
    return p
  }
  const brief = (c) => ({ code: c.code, name: c.name, size: c.members.length })
  function crewAt(code) {
    verify(typeof code === 'string' && /^[A-Z2-9]{10}$/.test(code), 'Check the crew code.', 'crew')
    return own(state.crews, code)
  }
  /** A player, and in a crew what crewmates should know about them. Stand-ins
   * are flagged in every view. So is whoever left the crew, and the second
   * player to go by one name has a number behind it. */
  const face = (id, c) => {
    const p = state.players[id]
    const number = own(c?.numbers, id)
    return {
      id,
      name: p.name + (number ? ` (${number})` : ''),
      ...(p.standin ? { standin: true } : {}),
      ...(c && !c.members.includes(id) ? { gone: true } : {}),
    }
  }

  /** A day on the record. A day that can be played is dealt on first sight and
   * keeps its vault for good, whatever the dealer would say later. */
  function dayAt(n, dealing) {
    const day = dayName(n)
    const known = own(state.days, day)
    if (known || !dealing) return known
    state.days[day] = { ...vault(state.secret, n), count: 0, runs: {} }
    sweep(n)
    keep()
    return state.days[day]
  }
  /** Lets the oldest days go. The ones somebody played are counted, never
   * dated: one start with the clock far ahead would make them all old. */
  function sweep(n) {
    const days = Object.entries(state.days)
    const kept = days
      .filter(([, d]) => played(d))
      .map(([day]) => day)
      .sort()
      .slice(-limits.days)
    for (const [day, d] of days)
      if (day < (played(d) ? kept[0] : dayName(n - limits.days))) delete state.days[day]
  }
  const locks = new Map()
  /** A day's lock with what every shot does to it. */
  function lockAt(d) {
    const known = locks.get(d)
    if (known) return known
    if (locks.size > 8) locks.delete(locks.keys().next().value)
    const lock = lockOf(d.seed, d.rules)
    locks.set(d, lock)
    return lock
  }

  /** The runs of one kind that a crew may look at: every one of its members', and
   * from whoever left the ones they played or brought while they sat there. Else
   * a second enrolment could join, read the glass and be gone without a trace.
   * One played after its day was over is nobody's but the player's. */
  const runsOf = (c, d, kind) =>
    Object.entries(d?.runs ?? {}).flatMap(([id, theirs]) => {
      const run = theirs[kind]
      if (!run || run.late || !(run.crews.includes(c.code) || c.members.includes(Number(id)))) return []
      return [{ id: Number(id), from: theirs.from, ...run }]
    })
  /** Who else has looked at a day's vault, in any crew of this player's, first come first. */
  function friends(id, d) {
    const seen = new Map()
    for (const c of crewsOf(id))
      for (const run of runsOf(c, d, 'look'))
        if (run.id !== id) seen.set(run.id, { ...run, face: face(run.id, c) })
    return [...seen.values()].sort((a, b) => a.n - b.n)
  }
  /** The chalk one player can read, ball by ball: their own two, their friends' and
   * Mabel's. A shot is written once, under the name of whoever threw it first. */
  function glassOf(id, d) {
    const theirs = d.runs[id]
    const lines = [[], [], [], []]
    const write = (who, from, list, most = Infinity) => {
      for (const [i, shot] of list.entries()) {
        const on = lines[from + i]
        if (!on.some((l) => l.shot === shot) && on.filter((l) => l.who !== id).length < most)
          on.push({ who, shot })
      }
    }
    if (theirs.look?.actions) write(id, theirs.from, balls(theirs.look.actions))
    for (const run of friends(id, d))
      if (run.actions) write(run.id, run.from, balls(run.actions), limits.chalk)
    for (const [ball, hers] of (theirs.mabel?.lines ?? []).entries())
      for (const shot of hers) write(0, ball, [shot])
    return lines
  }
  const only = (lines) => lines.map((on) => on.map((l) => l.shot))
  /** Mabel rings one player, once a day. This is all there is to it, whatever made
   * her: a first evening, the wait after a look, or a page that asks. What she
   * phones in stays on the glass, so nobody's plan is wiped by a friend. */
  function ring(day, d, id, at) {
    const theirs = d.runs[id]
    if (theirs.mabel || !theirs.look?.actions) return
    const R = dice(draw(state.secret, 'mabel ' + day, id, 2 ** 31))
    theirs.mabel = { at, lines: lockAt(d).ring(only(glassOf(id, d)), theirs.from, R) }
    keep()
  }
  /** When she rings, for a player who has looked. */
  const due = (look) => look.at + wait

  /** Everyone at a crew's table: its members, then whoever left and has one of these runs. */
  const roster = (c, runs) => [...new Set([...c.members, ...runs.map((run) => run.id)])]
  /** Seats a player in a crew, with the runs they bring on days that can still be played. */
  function sit(c, p, now) {
    const known = roster(
      c,
      Object.values(state.days).flatMap((d) => runsOf(c, d, 'look')),
    )
    const twins = (ids) => ids.filter((id) => same(state.players[id].name, p.name))
    // A number is something no name can hold. It goes to whoever came second and
    // stays with them, so nobody can sit down as somebody else.
    if (!known.includes(p.id) && twins(known).length) {
      const numbers = (c.numbers ??= {})
      numbers[p.id] ??= 1 + Math.max(1, ...twins(Object.keys(numbers)).map((id) => numbers[id]))
    }
    for (const day of openDays(now)) {
      const theirs = own(own(state.days, day)?.runs, p.id)
      for (const kind of kinds)
        if (theirs?.[kind] && !theirs[kind].crews.includes(c.code)) theirs[kind].crews.push(c.code)
    }
    c.members.push(p.id)
  }

  function handle(request) {
    verify(plain(request), 'Unreadable request.')
    // Only what the request itself carries counts, never what a prototype would lend it.
    const data = { ...request }
    verify(
      data.version === version,
      'This league runs a different version of the game. Reload.',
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
    if (op === 'hello') return { version, day: dayName(Math.floor(now / dayLong)) }
    if (op === 'enroll') {
      verify(isAlias(data.name), 'Pick one of the names on offer.', 'name')
      // The token is the only credential, and it is handed out exactly once.
      const token = randomBytes(32).toString('hex')
      return { id: admit(data.name, token).id, token, name: data.name }
    }
    // Today's paper is for everybody. A first look needs no name either: it is
    // always balls 1 and 2, and it is handed in when the player signs.
    if (op === 'daily' && data.token === undefined) return paper(data, now)

    const me =
      typeof data.token === 'string' && /^[0-9a-f]{64}$/.test(data.token)
        ? byKey.get(digest(data.token))
        : undefined
    verify(me, 'The league does not know this player. Enrol again.', 'token', 403)
    const spare = () =>
      verify(crewsOf(me.id).length < limits.crews, 'You are in five crews already. Leave one first.', 'full')

    if (op === 'me') return { ...face(me.id), crews: crewsOf(me.id).map(brief) }
    if (op === 'crew') {
      // A stand-in plays for whoever runs the server, and so does the name of its crew.
      verify(
        isGang(data.name) || (me.standin && cleanName(data.name)),
        'Pick one of the names on offer.',
        'name',
      )
      spare()
      let code = roomKey()
      while (own(state.crews, code)) code = roomKey()
      state.crews[code] = { code, name: data.name, members: [] }
      sit(state.crews[code], me, now)
      keep()
      return { code, name: data.name }
    }
    if (op === 'join') {
      const c = crewAt(data.code)
      verify(c, 'No crew has that code.', 'crew', 404)
      if (!c.members.includes(me.id)) {
        verify(c.members.length < limits.members, 'That crew is full.', 'full')
        spare()
        sit(c, me, now)
        keep()
      }
      return brief(c)
    }
    // Leave and table name a crew of mine, and week may. A stranger learns
    // nothing about one, not even that it exists.
    const named = op === 'leave' || op === 'table' || data.crew !== undefined
    const c = named ? crewAt(data.crew) : undefined
    verify(!named || c?.members.includes(me.id), 'You are not in that crew.', 'crew', 403)
    if (op === 'leave') {
      c.members = c.members.filter((id) => id !== me.id)
      if (!c.members.length) delete state.crews[c.code]
      keep()
      return { left: true }
    }
    return onDay(op, data, me, c, now)
  }

  /** The front page for somebody with no name yet. Whoever holds a crew's code
   * could sit down in it, so they may hear how many of it have looked. */
  function paper(data, now) {
    const [n, d] = playable(data.day, now)
    const c = data.crew === undefined ? undefined : crewAt(data.crew)
    verify(c || data.crew === undefined, 'No crew has that code.', 'crew', 404)
    const looks = c ? runsOf(c, d, 'look') : []
    return {
      ...front(n, d, now),
      stage: 'look',
      from: 0,
      seen: [0, 2].map((from) => looks.filter((run) => run.from === from).length),
      looks: [],
      ...(c ? { crew: { code: c.code, name: c.name } } : {}),
    }
  }
  /** A day by name that can be played now, for its table or for its own sake. */
  function playable(day, now) {
    const n = dayNumber(day)
    const [first, last] = open(now)
    verify(n !== undefined, 'That is not a day.', 'day')
    verify(n <= last, 'That day has not begun.', 'day')
    verify(n >= first - limits.back, 'That day is over.', 'day')
    return [n, dayAt(n, true)]
  }
  /** What a day's front page prints for anybody. */
  const front = (n, d, now) => ({
    day: dayName(n),
    seed: d.seed,
    rules: d.rules,
    ...(d.hard ? { hard: true } : {}),
    ...(n < open(now)[0] ? { over: true } : {}),
  })

  /** The operations that name a day. `c` is the crew, where one is named. */
  function onDay(op, data, me, c, now) {
    const [first] = open(now)
    const [n, d] = playable(data.day, now)
    const mine = own(d.runs, me.id)
    // A wait that ran out while nobody was looking.
    if (mine?.look && !mine.crack && now >= due(mine.look)) ring(data.day, d, me.id, due(mine.look))
    /** Results are sealed to whoever has yet to play. Once a day is over there is
     * nothing left to spoil, and the whole crew reads the same table. */
    const sealedOn = (at, on) => at >= first && !own(on?.runs, me.id)?.crack
    /** A counted run as others see it. */
    const shown = (run, sealed) =>
      sealed
        ? { cracked: !!run }
        : run
          ? { ball: run.ball, ...(run.take !== undefined ? { take: run.take } : {}), by: run.by, on: run.on }
          : { ball: null }
    const row = (id) => ({ ...face(id, c), you: id === me.id })
    const seat = c ?? { code: '', members: [me.id] }

    if (op === 'table') {
      const looks = runsOf(c, d, 'look')
      const cracks = runsOf(c, d, 'crack')
      const sealed = sealedOn(n, d)
      return {
        day: data.day,
        crew: { code: c.code, name: c.name },
        sealed,
        rows: roster(c, [...looks, ...cracks]).map((id) => ({
          ...row(id),
          looked: looks.some((run) => run.id === id),
          ...shown(
            cracks.find((run) => run.id === id),
            sealed,
          ),
        })),
      }
    }
    if (op === 'week') {
      // Monday to Sunday: "the first four days you play" means the same days to everybody.
      const monday = n - ((n + 3) % 7)
      const days = Array.from({ length: 7 }, (_, i) => {
        const on = dayAt(monday + i)
        return { day: dayName(monday + i), sealed: sealedOn(monday + i, on), runs: runsOf(seat, on, 'crack') }
      })
      const ids = roster(
        seat,
        days.flatMap(({ runs }) => runs),
      )
      const find = (runs, id) => runs.find((run) => run.id === id)
      return {
        ...(c ? { crew: { code: c.code, name: c.name } } : {}),
        days: days.map(({ day, sealed, runs }) => ({
          day,
          sealed,
          rows: ids.map((id) => ({ id, ...shown(find(runs, id), sealed) })),
        })),
        members: ids.map((id) => {
          const balls = days
            .filter(({ sealed }) => !sealed)
            .flatMap(({ runs }) => find(runs, id)?.ball ?? [])
            .slice(0, 4)
          const opened = balls.filter((ball) => ball > 0)
          return {
            ...row(id),
            played: balls.length,
            opened: opened.length,
            balls: opened.reduce((sum, ball) => sum + ball, 0),
          }
        }),
        // The last seven issues, newest first, and how this player left each of them.
        back: Array.from({ length: limits.back }, (_, i) => {
          const on = n - 1 - i < first - limits.back ? undefined : dayAt(n - 1 - i, true)
          const run = own(on?.runs, me.id)
          return on
            ? {
                ...front(n - 1 - i, on, now),
                stage: stageOf(run),
                ...(run?.crack ? { ball: run.crack.ball } : {}),
                ...(run?.crack?.late ? { late: true } : {}),
              }
            : undefined
        }).filter(Boolean),
      }
    }
    if (op === 'daily') {
      const looks = friends(me.id, d)
      return {
        ...front(n, d, now),
        stage: stageOf(mine),
        from: mine?.from ?? halfFor(me, d),
        seen: [0, 2].map((from) => looks.filter((run) => run.from === from).length),
        looks: looks.map(({ face, from, at }) => ({ ...face, from, at })),
        ...(mine?.look ? { look: mine.look.actions ?? [], mabel: mabelOf(mine) } : {}),
        ...(mine?.crack
          ? {
              crack: {
                ...shown(mine.crack),
                actions: mine.crack.actions ?? [],
                ...(mine.crack.late && { late: true }),
              },
              next: teaser(dayAt(n + 1, true)),
            }
          : {}),
        ...(mine?.log ? { playing: { kind: mine.log.kind, actions: mine.log.actions } } : {}),
      }
    }
    if (op === 'glass' || op === 'ring') {
      verify(mine?.look, 'Look round first.', 'sealed', 403)
      if (op === 'ring') {
        // The honest way in for whatever else in the game may move her. A page
        // that asks for nothing better than chalk has nothing to win by it.
        ring(data.day, d, me.id, now)
        return { mabel: mabelOf(mine) }
      }
      return glass(me, data.day, d)
    }
    return play(data, me, n, d, now)
  }
  /** The place and the picture, for whoever is done with this one. Not the board. */
  const teaser = (d) => ({
    place: d.seed % 5,
    blurb: d.rules.blurb,
    ...(d.hard ? { hard: true } : {}),
  })
  const stageOf = (run) => (!run?.look ? 'look' : run.crack ? 'done' : 'glass')
  const mabelOf = (run) => (run.mabel ? { rung: true, at: run.mabel.at } : { rung: false, at: due(run.look) })

  /** The half a player looks at: the one fewer of their friends have been given,
   * and balls 1 and 2 when it is all one. A first look ever is always balls 1
   * and 2, the order anybody expects. It is settled when the look begins. */
  function halfFor(me, d) {
    if (!me.looked) return 0
    const mates = new Set(crewsOf(me.id).flatMap((c) => c.members))
    const given = (from) =>
      Object.entries(d.runs).filter(
        ([id, run]) => Number(id) !== me.id && mates.has(Number(id)) && run.from === from && !run.look?.late,
      ).length
    return given(2) < given(0) ? 2 : 0
  }

  /** The chalk a player can read and what the lock does with it on. The figures
   * are the casual player's of src/odds.ts. The first is worked out for the
   * chalk that is really there. What is to come is dealt at random, so what a
   * friend or Mabel will really bring is given away to nobody. */
  function glass(me, day, d) {
    const mine = d.runs[me.id]
    const lines = glassOf(me.id, d)
    const lock = lockAt(d)
    const now = only(lines)
    const others = friends(me.id, d)
    const faces = new Map(others.map((run) => [run.id, run.face]))
    // The same glass gets the same answer, however often it is asked for.
    const R = dice(draw(state.secret, 'odds ' + day + ' ' + JSON.stringify(now), me.id, 2 ** 31))
    const few = 3 - others.length
    const looked = [0, 2].map((from) => [mine, ...others].filter((run) => run.from === from).length)
    return {
      day,
      from: mine.from,
      lines: lines.flatMap((on, ball) =>
        on.map(({ who, shot }) => ({
          ball,
          ...shots[shot],
          lit: lock.want.filter((_, i) => lock.lights[ball][shot] & (1 << i)),
          ...(who === me.id ? { ...face(who), you: true } : who ? faces.get(who) : { id: 0, name: 'Mabel' }),
        })),
      ),
      mabel: mabelOf(mine),
      friends: others.length,
      odds: {
        now: lock.run(now, 'casual').open,
        ...(mine.mabel ? {} : { mabel: lock.later(now, mine.from, {}, R) }),
        ...(few > 0 ? { friends: lock.later(now, mine.from, { friends: few, looked }, R) } : {}),
      },
    }
  }

  /** Takes a run as far as it goes. */
  function play(data, me, n, d, now) {
    const { kind } = data
    const over = n < open(now)[0]
    verify(kinds.includes(kind) && [undefined, true].includes(data.late))
    verify(Array.isArray(data.actions), 'That move is not valid.', 'illegal')
    verify(data.actions.length <= limits.actions, 'That run is too long.', 'illegal')
    const actions = data.actions.map(input)
    const theirs = own(d.runs, me.id)
    const text = JSON.stringify(actions)
    /** What a page needs to know of a run: how far it is, and what it came to. */
    const answer = (run = d.runs[me.id]) => ({
      kind,
      from: run.from,
      ...(run.log?.kind === kind ? { playing: run.log.actions } : {}),
      ...(kind === 'crack' && run.crack
        ? { ball: run.crack.ball, ...(run.crack.take === undefined ? {} : { take: run.crack.take }) }
        : {}),
    })
    // A lost answer makes an honest page send its run again. It is answered as before, however late.
    const going = theirs?.log?.kind === kind
    if (theirs?.[kind] && !going) {
      verify(
        JSON.stringify(theirs[kind].actions) === text,
        kind === 'look' ? 'You have looked round already.' : 'You have had your go at this one.',
        'counted',
      )
      return answer()
    }
    verify(kind === 'look' || theirs?.look, 'Look round first.', 'sealed', 403)
    // A run that was begun goes on from where it is. Another start would be a
    // second try at the same ball.
    const kept = going ? theirs.log.actions : []
    verify(
      kept.every((a, i) => i >= actions.length || JSON.stringify(a) === JSON.stringify(actions[i])),
      'That run has moved on. Pick it up where it was.',
      'diverged',
    )
    const from = theirs?.from ?? halfFor(me, d)
    // Nobody has gone in before a ball is thrown.
    if (kind === 'crack' && !going && !actions.length) return { kind, from, playing: [] }
    // The game is built here and the inputs are replayed, so a result can be
    // earned and never typed.
    let g = start(d.seed, undefined, kind === 'look' ? { ...d.rules, look: from } : d.rules)
    for (const a of actions) {
      verify(g.phase !== 'done', 'That run is already finished.', 'illegal')
      try {
        g = advance(g, a)
      } catch (error) {
        // The rules turn a move down, and the source of shots one off the board.
        // Anything else is a fault here, and a player must not be blamed for it.
        if (!(error instanceof Illegal || error instanceof RangeError)) throw error
        throw new PartyError('That move is not allowed here.', 'illegal')
      }
    }
    if (going && actions.length <= kept.length) return answer()
    const run = (d.runs[me.id] ??= { from })
    if (!going) {
      // Whether a run counts for the crew is settled with its first ball. A page
      // may say its paper is an old one: that only ever costs the player.
      const late = over || data.late
      run.log = {
        kind,
        ...(late ? { late: true } : {}),
        // How much there was to go by when they went.
        ...(kind === 'crack' ? { on: { friends: friends(me.id, d).length, mabel: !!run.mabel } } : {}),
      }
    }
    run.log.actions = actions
    const taken = () => ({
      at: now,
      n: ++d.count,
      crews: run.log.late ? [] : crewsOf(me.id).map((c) => c.code),
      ...(run.log.late ? { late: true } : {}),
    })
    if (kind === 'look') {
      if (g.phase === 'done') {
        run.look = { ...taken(), actions }
        delete run.log
        // On a first evening, and on an old paper, she has rung already.
        if (!me.looked || run.look.late) ring(data.day, d, me.id, now)
        me.looked = true
      }
    } else if (g.phase !== 'setup') {
      // The result stands as soon as the lock has opened or held. What the room
      // pays is the take, and it is no part of it.
      run.crack ??= {
        ...taken(),
        ball: jobMet(d.rules.job, g) ? g.landed.length : 0,
        on: run.log.on,
        by: whose(me.id, d, actions),
      }
      run.crack.actions = actions
      if (g.phase === 'done') {
        run.crack.take = g.bonus
        delete run.log
      }
    }
    keep()
    return answer(run)
  }
  /** Whose chalk each ball of a run went down: a player's id, 0 for Mabel's, null
   * where nobody had been. */
  function whose(id, d, actions) {
    const lines = glassOf(id, d)
    return balls(actions).map((shot, ball) => lines[ball].find((l) => l.shot === shot)?.who ?? null)
  }

  // The side doors below are for whoever runs the server. They are not
  // operations, so nothing a request says can reach them.

  /** Works towards the next vault that is open, or opens next, and has not been
   * dealt. A board nobody has shot at is about a second of physics, so this
   * takes a few shots a call and deals the vault when they are all in. A server
   * calls it between requests until it answers false, and nobody waits. */
  let ahead = { n: 0, shots: 0 }
  handle.warm = (budget = 4) => {
    const [first, last] = open(clock())
    for (let n = first; n <= last + 1; n++) {
      if (dayAt(n)) continue
      if (ahead.n !== n) ahead = { n, shots: 0 }
      const { seed } = vault(state.secret, n)
      while (budget-- > 0 && ahead.shots < everyShot.length) shoot(seed, ...everyShot[ahead.shots++])
      if (ahead.shots === everyShot.length) dayAt(n, true)
      return true
    }
    return false
  }
  /** A stand-in is a flagged player this computer plays for, so one person can
   * see a living crew. Its token comes from the secret, so the same name is
   * the same stand-in every time and no token has to be kept anywhere. */
  handle.standin = (name) => {
    const clean = cleanName(name)
    const token = createHmac('sha256', state.secret)
      .update('standin ' + clean)
      .digest('hex')
    return { id: (byKey.get(digest(token)) ?? admit(clean, token, true)).id, token, name: clean }
  }
  /** Settles which half a stand-in will look at, before they do. A demo opens with
   * one at balls 3 and 4, so that a newcomer's own look comes first. */
  handle.seat = (id, day, from) => {
    dayAt(dayNumber(day), true).runs[id] ??= { from }
    keep()
  }
  /** Takes every stand-in off the record: their runs, their seats, and any
   * crew that leaves empty. Answers how many went. */
  handle.dismiss = () => {
    const gone = Object.values(state.players).filter((p) => p.standin)
    for (const p of gone) {
      delete state.players[p.id]
      byKey.delete(p.key)
      for (const d of Object.values(state.days)) delete d.runs[p.id]
    }
    for (const c of Object.values(state.crews)) {
      c.members = c.members.filter((id) => own(state.players, id))
      for (const p of gone) delete c.numbers?.[p.id]
      if (!c.members.length) delete state.crews[c.code]
    }
    if (gone.length) keep()
    return gone.length
  }
  return handle
}
