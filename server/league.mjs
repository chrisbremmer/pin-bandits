// The league: one vault a day for a crew of friends, on a record that outlives
// the server. Clients submit inputs only, as in a party room, and every score
// comes from replaying them here through the rules the cabinet uses.
//
// A day has three steps. The blind run is a player's first finished run of the
// day's vault. Then comes intel: the routes their crew has taken and, after a
// wait, three shots from lookouts that nobody has played. The inside job is the
// second finished run, made with that knowledge. Each is counted once and never
// replaced. Later runs are practice and keep only a best score.
//
// One first look at a board is mostly luck, and knowing the board is nearly
// everything. So scores are compared with a par for the day and inside a crew,
// never on a world ranking, and whoever goes in early is credited as the scout
// each time a crewmate's inside job repeats one of their drops.
//
// A day prints two more things beside its par. Three score lines say what a
// heist that nobody steered reaches one time in two, in five and in twenty,
// with the count that was measured. And a crack line, set for the size of the
// crew, is the score one inside job has to reach for the crew to have cracked
// the vault together.
//
// The limit that cannot be fixed here: `daily` hands out the seed, and with the
// seed a determined player can work out the whole board at home before their
// blind run. A second enrolment can scout for the first just as well. Nothing
// here stops either, which is why this is a crew game with nothing to win.
//
// Nothing here touches the network or the disk. A host passes `load` and
// `save`, and server/store.mjs keeps the one file the local server uses.
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { start, advance } from '../src/rules.ts'
import { version } from '../src/challenge.ts'
import { shoot } from '../src/shot.ts'
import { setupDrops, twistById, twists } from '../src/games/twist.ts'
import { carries, dice, sensible, shownBy, stroll } from '../src/moves.ts'
import { cleanAction, cleanName, PartyError, roomKey } from './lobby.mjs'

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
  /** Heists behind a day's par. An odd number, so the median is one real score. */
  par: 301,
  /** Nights played over to set a day's crack lines. */
  nights: 100,
  /** Shots the lookouts bring back, and how long they take unless the host says. */
  lookouts: 3,
  wait: 3 * hour,
  /** The same run again this soon is a lost answer being sent again. */
  echo: 30 * 1000,
  /** Days kept on the record. */
  days: 35,
}
const venues = 5
const kinds = ['blind', 'inside']
const total = (g) => g.setup + g.bonus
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
  daily: ['token', 'day'],
  submit: ['token', 'day', 'actions'],
  table: ['token', 'day', 'crew'],
  intel: ['token', 'day', 'crew'],
  week: ['token', 'crew', 'day'],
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
 * reach further forward or back than that. */
const open = (now) => [Math.floor((now - 12 * hour) / dayLong), Math.floor((now + 14 * hour) / dayLong)]
/** Those dates by name, earliest first: the days a run can be handed in for. */
export function openDays(now = Date.now()) {
  const [first, last] = open(now)
  return Array.from({ length: last - first + 1 }, (_, i) => dayName(first + i))
}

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
/** The vault of day `n`: a board, and house rules from the catalogue or none.
 * The location is the seed mod 5, as it is in a party room. Five days visit
 * every location, and thirteen run through every twist and one plain day. */
export function vault(secret, n) {
  const houses = [null, ...twists.map((t) => t.id)]
  return {
    seed: draw(secret, 'seed', n, 800000000) * venues + deal(secret, 'place', n, venues),
    twist: houses[deal(secret, 'twist', n, houses.length)],
  }
}

/** The totals of a few hundred heists that nobody steered, where every legal
 * input is as likely as the next, lowest first. The dice come from the vault,
 * so a day has one set of sums wherever and whenever it is worked out. */
function unsteered(seed, twist) {
  const R = dice(seed)
  const totals = Array.from({ length: limits.par }, () => total(stroll(start(seed, undefined, twist), R)))
  return totals.sort((a, b) => a - b)
}
/** The median of those heists. */
export function parOf(seed, twist) {
  return unsteered(seed, twist)[limits.par >> 1]
}
/** The day's three score lines: what one of those heists reaches about one
 * time in two, in five and in twenty. The first is the par. `reached` counts
 * the heists that got there, ties and all, so the odds a screen prints are the
 * ones that were measured and not the ones that were aimed for. */
export function linesOf(seed, twist) {
  const totals = unsteered(seed, twist)
  return [2, 5, 20].map((one) => {
    const score = totals[limits.par - Math.round(limits.par / one)]
    return { score, reached: totals.filter((t) => t >= score).length, of: limits.par }
  })
}

/** Every shot a board can be asked for, as step, chute, rail and nudge: nine
 * steps, and a nudge either way on the four that can be setup drops. */
const everyShot = Array.from({ length: 9 }, (_, step) =>
  [0, 1, 2, 3, 4].flatMap((chute) =>
    [-1, 1].flatMap((rail) => (step < 4 ? [0, -1, 1] : [0]).map((nudge) => [step, chute, rail, nudge])),
  ),
).flat()
/** The setup shots tonight's house rules leave open. */
const setupShots = (twist) =>
  everyShot.filter(([step, , , nudge]) => step < setupDrops(twist) && (!nudge || twist?.nudges !== 0))

/** How often a crew of one, two, three, and four or more should crack a vault.
 * One line cannot serve them all: measured over 26 vaults, the score a crew of
 * four reaches six nights in ten is one a lone player reaches one night in
 * ten. So the line is set for the size of the crew. */
const cracks = [0.4, 0.47, 0.53, 0.6]
/** The crack lines of a vault, one for each of those sizes. A night is played
 * over `limits.nights` times by players who look before they drop, each
 * telling two shots apart: four blind runs, then for a crew of each size its
 * inside jobs in turn, each with the routes shown so far and three lookout
 * shots in hand. The line for a size is the score that its best inside job
 * reached on that share of the nights. A bigger crew never has a lower line.
 * `npm run cracks` plays other nights with other dice against these lines.
 * It stops for breath after every night, so a server can work between requests. */
function* nightsOf(seed, twist) {
  // Not the dice the par was thrown with.
  const R = dice(seed ^ 0x2545f491)
  const fresh = () => start(seed, undefined, twist)
  const shots = setupShots(twist)
  const best = cracks.map(() => [])
  for (let night = 0; night < limits.nights; night++) {
    const blind = cracks.map(() => sensible(fresh(), 2, R))
    for (const [i, scores] of best.entries()) {
      const runs = blind.slice(0, i + 1)
      let top = 0
      for (let member = 0; member <= i; member++) {
        const shown = shownBy(runs)
        const words = new Set(runs.flatMap((g) => drops(g.actions)))
        const unseen = shots.filter((shot) => !words.has(shot.join('/')))
        for (let k = 0; k < limits.lookouts && unseen.length; k++) {
          const [step, lane, rail, nudge] = unseen.splice(R(unseen.length), 1)[0]
          ;(shown[step] ??= []).push({ type: 'drop', lane, rail, nudge })
        }
        const g = sensible(fresh(), 2, R, shown)
        runs.push(g)
        top = Math.max(top, total(g))
      }
      scores.push(top)
    }
    yield
  }
  let floor = 0
  return best.map((scores, i) => {
    scores.sort((a, b) => a - b)
    return (floor = Math.max(floor, scores[limits.nights - Math.round(cracks[i] * limits.nights)]))
  })
}
export function crackOf(seed, twist) {
  const nights = nightsOf(seed, twist)
  let night = nights.next()
  while (!night.done) night = nights.next()
  return night.value
}
/** A vault's sums are the same wherever they are worked out, and a restarted
 * server asks for the same vault again. The last few are kept. */
const worked = new Map()
function sumsOf(seed, twist, crack) {
  const known = worked.get(seed)
  if (known?.twist === twist) return known.sums
  const lines = linesOf(seed, twist)
  const sums = { par: lines[0].score, lines, crack: crack ?? crackOf(seed, twist) }
  worked.set(seed, { twist, sums })
  if (worked.size > 16) worked.delete(worked.keys().next().value)
  return sums
}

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

/** The setup drops of a finished run, one word each: step, chute, rail and
 * nudge. A run opens with them and its next input picks a door. */
function drops(actions) {
  const words = []
  for (const [step, a] of actions.entries()) {
    if (a.type !== 'drop') break
    words.push([step, a.lane, a.rail, a.nudge ?? 0].join('/'))
  }
  return words
}

export function createLeague({
  now: clock = Date.now,
  load,
  save,
  // Vaults are drawn from this. Made at random on first run and kept in the record.
  secret,
  twist: catalogue = twistById,
  lookoutWait = limits.wait,
} = {}) {
  const saved = load?.()
  if (saved !== undefined && saved?.v !== 1) throw new Error('That is not a league record.')
  const state = saved ?? {
    v: 1,
    version,
    secret: secret ?? randomBytes(32).toString('hex'),
    serial: 0,
    players: {},
    crews: {},
    days: {},
  }
  if (secret !== undefined) state.secret = secret
  const keep = () => save?.(state)
  // Runs are kept as inputs, and inputs only mean something under the rules
  // that took them. After a rules change the scores stay and the routes go. A
  // day keeps the par its scores were measured against.
  const stale = state.version !== version
  if (stale)
    for (const d of Object.values(state.days))
      for (const run of Object.values(d.runs)) for (const kind of kinds) delete run[kind]?.actions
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
  const crewsOf = (p) => Object.values(state.crews).filter((c) => c.members.includes(p.id))
  const brief = (c) => ({ code: c.code, name: c.name, size: c.members.length })
  function crewAt(code) {
    verify(typeof code === 'string' && /^[A-Z2-9]{10}$/.test(code), 'Check the crew code.', 'crew')
    return own(state.crews, code)
  }
  /** A member as crewmates see them. Stand-ins are flagged in every view. */
  const face = (id) => {
    const p = state.players[id]
    return { id, name: p.name, ...(p.standin ? { standin: true } : {}) }
  }
  /** Tonight's house rules for a day, or null for the game as printed. */
  const house = (d) => (d.twist && catalogue(d.twist)) || null

  /** A day on the record. An open day is dealt on first sight: its vault, and
   * a par, score lines and crack lines worked out once. It keeps them for
   * good, whatever the catalogue holds later. */
  function dayAt(n, dealing) {
    const day = dayName(n)
    const known = own(state.days, day)
    // A day dealt before the lines were printed gets them now, and keeps its par.
    if (known && dealing && !known.crack) {
      const { lines, crack } = sumsOf(known.seed, house(known))
      Object.assign(known, { lines, crack })
      keep()
    }
    if (known || !dealing) return known
    const { seed, twist } = vault(state.secret, n)
    const d = { seed, twist: twist && catalogue(twist) ? twist : null, count: 0, runs: {} }
    Object.assign(d, sumsOf(seed, house(d)))
    state.days[day] = d
    for (const old of Object.keys(state.days)) if (dayNumber(old) < n - limits.days) delete state.days[old]
    keep()
    return d
  }
  /** The score one inside job must reach for this crew to have cracked the
   * day's vault. More hands, a thicker door. The size counted is the one the
   * crew had when its first run of the day came in, so nobody who joins later
   * can close a vault that was open. */
  const crackFor = (d, c) => d.crack[Math.min(own(d.hands, c.code) ?? c.members.length, cracks.length) - 1]
  /** Every counted run of a crew on one day, first played first. Routes that a
   * rules change made unreadable are left out. */
  const runsOf = (c, d) =>
    c.members
      .flatMap((id) => kinds.map((kind) => ({ id, kind, ...own(d.runs, id)?.[kind] })))
      .filter((run) => run.actions)
      .sort((a, b) => a.n - b.n)
  /** Whoever made a drop first is its scout. Each time a crewmate's inside job
   * makes that same drop, the scout gets a mark. */
  function marks(c, d) {
    const scouts = new Map()
    const tally = new Map()
    for (const run of runsOf(c, d))
      for (const word of drops(run.actions)) {
        const scout = scouts.get(word)
        if (scout === undefined) scouts.set(word, run.id)
        else if (run.kind === 'inside' && scout !== run.id) tally.set(scout, (tally.get(scout) ?? 0) + 1)
      }
    return tally
  }
  /** Three setup shots for one player, in an order only the secret knows. The
   * ones no route in the crew has shown come first. */
  function scouted(day, d, id, routes) {
    const rules = house(d)
    const shown = new Set(routes.flatMap((r) => drops(r.actions)))
    return setupShots(rules)
      .map((shot) => {
        const word = shot.join('/')
        const rank = createHmac('sha256', state.secret)
          .update(['lookout', day, id, word].join(' '))
          .digest('hex')
        return { shot, rank: (shown.has(word) ? '1' : '0') + rank }
      })
      .sort((a, b) => (a.rank < b.rank ? -1 : 1))
      .slice(0, limits.lookouts)
      .map(({ shot: [step, chute, rail, nudge] }) => ({ step, chute, rail, nudge }))
  }

  function handle(request) {
    verify(request && typeof request === 'object' && !Array.isArray(request), 'Unreadable request.')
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
      const name = cleanName(data.name)
      // The token is the only credential, and it is handed out exactly once.
      const token = randomBytes(32).toString('hex')
      return { id: admit(name, token).id, token, name }
    }

    const me =
      typeof data.token === 'string' && /^[0-9a-f]{64}$/.test(data.token)
        ? byKey.get(digest(data.token))
        : undefined
    verify(me, 'The league does not know this player. Enrol again.', 'token', 403)
    const spare = () =>
      verify(crewsOf(me).length < limits.crews, 'You are in five crews already. Leave one first.', 'full')

    if (op === 'me') return { ...face(me.id), crews: crewsOf(me).map(brief) }
    if (op === 'crew') {
      const name = cleanName(data.name)
      spare()
      let code = roomKey()
      while (own(state.crews, code)) code = roomKey()
      state.crews[code] = { code, name, members: [me.id] }
      keep()
      return { code, name }
    }
    if (op === 'join') {
      const c = crewAt(data.code)
      verify(c, 'No crew has that code.', 'crew', 404)
      if (!c.members.includes(me.id)) {
        verify(c.members.length < limits.members, 'That crew is full.', 'full')
        spare()
        c.members.push(me.id)
        keep()
      }
      return brief(c)
    }
    // Leave, table, intel and week name a crew of mine. A stranger learns
    // nothing about one, not even that it exists.
    const named = fields[op].includes('crew')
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

  /** The five operations that name a day. `c` is the crew, where one is named. */
  function onDay(op, data, me, c, now) {
    const n = dayNumber(data.day)
    const [first, last] = open(now)
    verify(n !== undefined, 'That is not a day.', 'day')
    verify(n <= last, 'That day has not begun.', 'day')
    /** What a member's day looks like to someone who has, or has not, been in. */
    const shown = (d, id, sealed) => {
      const run = own(d?.runs, id)
      return sealed
        ? { blind: !!run?.blind, inside: !!run?.inside }
        : { blind: run?.blind?.score ?? null, inside: run?.inside?.score ?? null }
    }
    const row = (id) => {
      const p = state.players[id]
      return { id, name: p.name, you: p === me, standin: !!p.standin }
    }

    if (op === 'week') {
      const days = Array.from({ length: 7 }, (_, i) => {
        const d = dayAt(n - 6 + i)
        return { day: dayName(n - 6 + i), d, sealed: !own(d?.runs, me.id)?.blind, scouts: d && marks(c, d) }
      })
      return {
        crew: { code: c.code, name: c.name },
        days: days.map(({ day, d, sealed }) => ({
          day,
          sealed,
          ...(d ? { par: d.par } : {}),
          ...(d?.crack ? { crack: crackFor(d, c) } : {}),
          rows: c.members.map((id) => ({ id, ...shown(d, id, sealed) })),
        })),
        members: c.members.map((id) => {
          const blinds = days.filter(({ d }) => own(d?.runs, id)?.blind)
          return {
            ...row(id),
            played: blinds.length,
            scout: days.reduce((sum, { scouts }) => sum + (scouts?.get(id) ?? 0), 0),
            // The best four of seven, from the days the asker has played too.
            take: blinds
              .filter(({ sealed }) => !sealed)
              .map(({ d }) => d.runs[id].blind.score)
              .sort((a, b) => b - a)
              .slice(0, 4)
              .reduce((sum, score) => sum + score, 0),
          }
        }),
      }
    }
    if (op === 'table' || op === 'intel') {
      const d = dayAt(n, n >= first)
      verify(d, 'Nobody played that day.', 'day', 404)
      const run = own(d.runs, me.id)
      if (op === 'table') {
        const scouts = marks(c, d)
        return {
          day: data.day,
          crew: { code: c.code, name: c.name },
          sealed: !run?.blind,
          par: d.par,
          ...(d.crack ? { crack: crackFor(d, c) } : {}),
          rows: c.members.map((id) => ({
            ...row(id),
            ...shown(d, id, !run?.blind),
            scout: scouts.get(id) ?? 0,
          })),
        }
      }
      verify(run?.blind, 'Play your blind run first.', 'sealed', 403)
      const routes = runsOf(c, d)
      const at = run.blind.at + lookoutWait
      return {
        routes: routes.map(({ id, kind, score, actions }) => ({ ...face(id), kind, score, actions })),
        lookouts:
          now < at ? { ready: false, at } : { ready: true, at, shots: scouted(data.day, d, me.id, routes) },
      }
    }

    verify(n >= first, 'That day is over.', 'day')
    if (op === 'daily') {
      const d = dayAt(n, true)
      const run = own(d.runs, me.id)
      return {
        day: data.day,
        seed: d.seed,
        twist: house(d) ? d.twist : null,
        par: d.par,
        lines: d.lines,
        stage: !run?.blind ? 'blind' : !run.inside ? 'intel' : 'done',
        ...(run?.blind ? { blind: run.blind.score, lookoutsAt: run.blind.at + lookoutWait } : {}),
        ...(run?.inside ? { inside: run.inside.score } : {}),
        ...(run?.best !== undefined ? { best: run.best } : {}),
      }
    }
    // What is left is a run handed in. The game is built here and the inputs
    // are replayed, so a score can be earned and never typed.
    verify(Array.isArray(data.actions), 'That move is not valid.', 'illegal')
    verify(data.actions.length <= limits.actions, 'That run is too long.', 'illegal')
    const log = data.actions.map(input)
    const d = dayAt(n, true)
    let g = start(d.seed, undefined, house(d))
    for (const a of log) {
      verify(g.phase !== 'done', 'That run is already finished.', 'illegal')
      try {
        g = advance(g, a)
      } catch {
        throw new PartyError('That move is not allowed here.', 'illegal')
      }
    }
    verify(g.phase === 'done', 'That run is not finished.', 'unfinished')
    const score = total(g)
    const run = (d.runs[me.id] ??= {})
    // A lost answer makes an honest client send its run again, and nobody
    // plays the same heist twice in half a minute. Answer as before.
    const text = JSON.stringify(log)
    const echo = ['inside', 'blind'].find(
      (k) => now - run[k]?.at < limits.echo && JSON.stringify(run[k].actions) === text,
    )
    if (echo) return { kind: echo, score, par: d.par }
    const kind = kinds.find((k) => !run[k]) ?? 'practice'
    if (kind === 'practice') run.best = Math.max(run.best ?? 0, score)
    else {
      run[kind] = { score, at: now, n: ++d.count, actions: log }
      for (const c of crewsOf(me)) (d.hands ??= {})[c.code] ??= c.members.length
    }
    keep()
    return { kind, score, par: d.par }
  }

  // The side doors below are for whoever runs the server. They are not
  // operations, so nothing a request says can reach them.

  /** Works towards the next vault that is open, or opens next, and has not
   * been dealt. Measured on a quiet computer, a par is about 1.2 seconds on a
   * board nobody has shot at and 8 milliseconds once its 170 shots are known.
   * The nights behind its crack lines are some 5 milliseconds each. So this
   * takes a few shots or a few nights a call, some 30 milliseconds, and deals
   * the vault when they are all in. A server calls it between requests until it
   * answers false, and nobody waits on a par. */
  let ahead = { n: 0, shots: 0 }
  handle.warm = (budget = 4) => {
    const [first, last] = open(clock())
    for (let n = first; n <= last + 1; n++) {
      if (dayAt(n)) continue
      if (ahead.n !== n) ahead = { n, shots: 0 }
      const { seed, twist } = vault(state.secret, n)
      if (ahead.shots < everyShot.length) {
        while (budget-- > 0 && ahead.shots < everyShot.length) shoot(seed, ...everyShot[ahead.shots++])
        return true
      }
      const rules = (twist && catalogue(twist)) || null
      ahead.nights ??= nightsOf(seed, rules)
      while (budget-- > 0) {
        const { done, value } = ahead.nights.next()
        if (!done) continue
        sumsOf(seed, rules, value)
        dayAt(n, true)
        break
      }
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
      if (!c.members.length) delete state.crews[c.code]
    }
    if (gone.length) keep()
    return gone.length
  }
  return handle
}
