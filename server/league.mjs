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
// `play` takes a counted run as it goes, the way a party room does. The league
// keeps it from the first input and wants to see that one finished. `submit`
// takes a finished run and can only believe that it was the first: whoever
// closes the page on a bad start has told nobody. So a screen should `play`.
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
// blind run, or go without `play` and hand in the best of many. A second
// enrolment can scout for the first as well, though not unseen: whoever leaves
// a crew stays on its table for the days they played. That is why this is a
// crew game with nothing to win.
//
// Nothing here touches the network or the disk. A host passes `load` and
// `save`, and server/store.mjs keeps the one file the local server uses.
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { advance, Illegal, start } from '../src/rules.ts'
import { version } from '../src/challenge.ts'
import { shoot } from '../src/shot.ts'
import { checkTwist, setupDrops, twistById, twists } from '../src/games/twist.ts'
import { carries, dice, sensible, shownBy, stroll } from '../src/moves.ts'
import { cleanAction, cleanName, PartyError, roomKey, same } from './lobby.mjs'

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
  /** The same run again this soon is a lost answer being sent again, even
   * from a client that does not say which run it means. */
  echo: 30 * 1000,
  /** Days kept on the record, counting those that somebody played. */
  days: 35,
}
const venues = 5
const kinds = ['blind', 'inside']
const total = (g) => g.setup + g.bonus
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
  daily: ['token', 'day'],
  play: ['token', 'day', 'kind', 'actions'],
  submit: ['token', 'day', 'kind', 'actions'],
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
  const known = worked.get(seed),
    rules = JSON.stringify(twist)
  if (known?.rules === rules) return known.sums
  const lines = linesOf(seed, twist)
  const sums = { par: lines[0].score, lines, crack: crack ?? crackOf(seed, twist) }
  worked.set(seed, { rules, sums })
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

/** Whether every part the league reads is there and of its kind. */
function whole({ v, version, secret, serial, players, crews, days }) {
  const text = (...all) => all.every((x) => x && typeof x === 'string')
  const count = (...all) => all.every((x) => Number.isSafeInteger(x) && x >= 0)
  const each = (group, test) => plain(group) && Object.entries(group).every(([key, x]) => test(x, key))
  const inputs = (log) => !log || log.every((a) => text(a.type))
  const run = (x) =>
    !x ||
    (Number.isFinite(x.score) &&
      count(x.at, x.n) &&
      (!x.crews || each(x.crews, (n) => count(n))) &&
      inputs(x.actions))
  return (
    v === 1 &&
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
        (d.twist === null || text(d.twist)) &&
        (!d.rules || checkTwist(d.rules)) &&
        count(d.seed, d.count) &&
        Number.isFinite(d.par) &&
        each(
          d.runs,
          (r, id) =>
            own(players, id) &&
            Number.isFinite(r.best ?? 0) &&
            run(r.blind) &&
            run(r.inside) &&
            inputs(r.log),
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
  twist: catalogue = twistById,
  lookoutWait = limits.wait,
} = {}) {
  const saved = load?.()
  const state =
    saved === undefined
      ? {
          v: 1,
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
  /** A twist's rules as they stand in the catalogue, or undefined for the game as printed. */
  const rulesOf = (id) => {
    const twist = id && catalogue(id)
    return twist ? checkTwist(twist) : undefined
  }
  const played = (d) => Object.keys(d.runs).length > 0
  const crewsOf = (id) => Object.values(state.crews).filter((c) => c.members.includes(id))
  /** The crews a run is played in, each with its number in the order of the day. */
  const crewsNow = (id, n) => Object.fromEntries(crewsOf(id).map((c) => [c.code, n]))
  // Runs are kept as inputs, and inputs only mean something under the rules
  // that took them. After a rules change the scores stay and the routes go. A
  // day keeps the par its scores were measured against, and a vault nobody has
  // played yet is dealt again under the rules of now.
  const stale = state.version !== version
  for (const [day, d] of Object.entries(state.days)) {
    const rules = rulesOf(d.twist)
    // Days used to keep a twist's name and look the rest up.
    if (d.twist && !d.rules) Object.assign(d, rules ? { rules } : { twist: null })
    for (const [id, theirs] of Object.entries(d.runs)) {
      for (const run of kinds.map((kind) => theirs[kind]).filter(Boolean)) {
        // Runs used to count in whatever crew their player was in when somebody asked.
        run.crews ??= crewsNow(Number(id), run.n)
        if (stale) delete run.actions
      }
      if (stale) delete theirs.log
      if (!Object.keys(theirs).length) delete d.runs[id]
    }
    if (!played(d) && (stale || JSON.stringify(d.rules) !== JSON.stringify(rules))) delete state.days[day]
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
  /** Tonight's house rules for a day, or null for the game as printed. */
  const house = (d) => d.rules ?? null
  /** What a client needs to play a day's vault, or to replay a route on it. */
  const board = (d) => ({ seed: d.seed, twist: d.twist, ...(d.rules ? { rules: d.rules } : {}) })

  /** A day on the record. An open day is dealt on first sight: its vault, the
   * house rules in full, and a par, score lines and crack lines worked out
   * once. Once somebody has played it, it keeps them for good, whatever the
   * catalogue says later. */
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
    const rules = rulesOf(twist)
    const drawn = rules ? { twist, rules } : { twist: null }
    state.days[day] = { seed, ...drawn, ...sumsOf(seed, rules ?? null), count: 0, runs: {} }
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
  /** The score one inside job must reach for this crew to have cracked the
   * day's vault. More hands, a thicker door. The size counted is the one the
   * crew had when its first run of the day came in, so nobody who joins later
   * can close a vault that was open. */
  const crackFor = (d, c) => d.crack[Math.min(own(d.hands, c.code) ?? c.members.length, cracks.length) - 1]
  /** The counted runs of a day that a crew may look at: every one of its
   * members', and from whoever left the ones they played or brought while they
   * sat there. Else a second enrolment could join, read every route and be
   * gone without a trace. */
  const runsOf = (c, d) =>
    Object.entries(d?.runs ?? {}).flatMap(([id, theirs]) =>
      kinds
        .filter((kind) => theirs[kind])
        .map((kind) => ({ id: Number(id), kind, ...theirs[kind] }))
        .filter((run) => run.crews[c.code] || c.members.includes(run.id)),
    )
  /** Those runs with their inputs, in the order the crew got to see them. A run
   * somebody brought along comes after all that was there when they sat down.
   * Routes that a rules change made unreadable are left out. */
  function routesOf(c, d) {
    const place = (run) => run.crews[c.code] ?? d.count + run.n
    return runsOf(c, d)
      .filter((run) => run.actions)
      .sort((a, b) => place(a) - place(b))
      .map((run) => ({ ...run, brought: place(run) !== run.n }))
  }
  /** Whoever made a drop first is its scout. Each time a crewmate's inside job
   * makes that same drop, the scout gets a mark. Nothing that happens to the
   * crew later moves one: a leaver's routes stay, and a run brought along was
   * made without this crew's intel, so it marks nobody. */
  function marks(c, d) {
    const scouts = new Map()
    const tally = new Map()
    for (const run of routesOf(c, d))
      for (const word of drops(run.actions)) {
        const scout = scouts.get(word)
        if (scout === undefined) scouts.set(word, run.id)
        else if (run.kind === 'inside' && !run.brought && scout !== run.id)
          tally.set(scout, (tally.get(scout) ?? 0) + 1)
      }
    return tally
  }
  /** Everyone at a crew's table: its members, then whoever left and has one of these runs. */
  const roster = (c, runs) => [...new Set([...c.members, ...runs.map((run) => run.id)])]
  /** Seats a player in a crew, with the runs they bring on days that can still be played. */
  function sit(c, p, now) {
    const known = roster(
      c,
      Object.values(state.days).flatMap((d) => runsOf(c, d)),
    )
    const twins = (ids) => ids.filter((id) => same(state.players[id].name, p.name))
    // A number is something no name can hold. It goes to whoever came second and
    // stays with them, so nobody can sit down as somebody else.
    if (!known.includes(p.id) && twins(known).length) {
      const numbers = (c.numbers ??= {})
      numbers[p.id] ??= 1 + Math.max(1, ...twins(Object.keys(numbers)).map((id) => numbers[id]))
    }
    for (const day of openDays(now)) {
      const d = own(state.days, day)
      for (const kind of kinds) {
        const run = own(d?.runs, p.id)?.[kind]
        if (run) run.crews[c.code] ??= ++d.count
      }
    }
    c.members.push(p.id)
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
      verify(crewsOf(me.id).length < limits.crews, 'You are in five crews already. Leave one first.', 'full')

    if (op === 'me') return { ...face(me.id), crews: crewsOf(me.id).map(brief) }
    if (op === 'crew') {
      const name = cleanName(data.name)
      spare()
      let code = roomKey()
      while (own(state.crews, code)) code = roomKey()
      state.crews[code] = { code, name, members: [] }
      sit(state.crews[code], me, now)
      keep()
      return { code, name }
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

  /** The operations that name a day. `c` is the crew, where one is named. */
  function onDay(op, data, me, c, now) {
    const n = dayNumber(data.day)
    const [first, last] = open(now)
    verify(n !== undefined, 'That is not a day.', 'day')
    verify(n <= last, 'That day has not begun.', 'day')
    /** A day is sealed to whoever has yet to play it. Once it is over there is
     * nothing left to spoil, and the whole crew reads the same scores. */
    const sealedOn = (at, d) => !d || (at >= first && !own(d.runs, me.id)?.blind)
    const find = (runs, id, kind) => runs.find((run) => run.id === id && run.kind === kind)
    /** What a player's day looks like to someone who has, or has not, been in. */
    const shown = (runs, id, sealed) => {
      const [blind, inside] = kinds.map((kind) => find(runs, id, kind))
      return sealed
        ? { blind: !!blind, inside: !!inside }
        : { blind: blind?.score ?? null, inside: inside?.score ?? null }
    }
    const row = (id) => ({ ...face(id, c), you: id === me.id, standin: !!state.players[id].standin })

    if (op === 'week') {
      const days = Array.from({ length: 7 }, (_, i) => {
        const d = dayAt(n - 6 + i)
        return {
          day: dayName(n - 6 + i),
          sealed: sealedOn(n - 6 + i, d),
          par: d ? { par: d.par, ...(d.crack ? { crack: crackFor(d, c) } : {}) } : {},
          runs: runsOf(c, d),
          scouts: d ? marks(c, d) : new Map(),
        }
      })
      const ids = roster(
        c,
        days.flatMap(({ runs }) => runs),
      )
      return {
        crew: { code: c.code, name: c.name },
        days: days.map(({ day, sealed, par, runs }) => ({
          day,
          sealed,
          ...par,
          rows: ids.map((id) => ({ id, ...shown(runs, id, sealed) })),
        })),
        members: ids.map((id) => {
          const blinds = days.filter(({ runs }) => find(runs, id, 'blind'))
          return {
            ...row(id),
            played: blinds.length,
            scout: days.reduce((sum, { scouts }) => sum + (scouts.get(id) ?? 0), 0),
            // The best four of seven, from every day that is not sealed to the asker.
            take: blinds
              .filter(({ sealed }) => !sealed)
              .map(({ runs }) => find(runs, id, 'blind').score)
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
        const runs = runsOf(c, d)
        const scouts = marks(c, d)
        const sealed = sealedOn(n, d)
        return {
          day: data.day,
          crew: { code: c.code, name: c.name },
          sealed,
          par: d.par,
          ...(d.crack ? { crack: crackFor(d, c) } : {}),
          rows: roster(c, runs).map((id) => ({
            ...row(id),
            ...shown(runs, id, sealed),
            scout: scouts.get(id) ?? 0,
          })),
        }
      }
      const advice = n < first ? 'You did not play that day.' : 'Play your blind run first.'
      verify(run?.blind, advice, 'sealed', 403)
      const routes = routesOf(c, d)
      const at = run.blind.at + lookoutWait
      return {
        // `daily` stops answering when the day is over, and its routes can still be watched.
        ...board(d),
        routes: routes.map(({ id, kind, score, actions, brought }) => ({
          ...face(id, c),
          kind,
          score,
          ...(brought ? { brought } : {}),
          actions,
        })),
        lookouts:
          now < at ? { ready: false, at } : { ready: true, at, shots: scouted(data.day, d, me.id, routes) },
      }
    }

    const over = n < first
    const d = dayAt(n, !over)
    const run = own(d?.runs, me.id)
    // A day that is over takes no run, and still answers for the ones it took.
    verify(!over || (run && op !== 'daily'), 'That day is over.', 'day')
    if (op === 'daily')
      return {
        day: data.day,
        ...board(d),
        par: d.par,
        lines: d.lines,
        stage: !run?.blind ? 'blind' : !run.inside ? 'intel' : 'done',
        ...(run?.blind ? { blind: run.blind.score, lookoutsAt: run.blind.at + lookoutWait } : {}),
        ...(run?.inside ? { inside: run.inside.score } : {}),
        ...(run?.best !== undefined ? { best: run.best } : {}),
        ...(run?.log ? { playing: run.log } : {}),
      }

    // What is left is a run: played as it goes, or handed in when it is done.
    const { kind } = data
    verify(kinds.includes(kind) || (op === 'submit' && kind === undefined))
    verify(Array.isArray(data.actions), 'That move is not valid.', 'illegal')
    verify(data.actions.length <= limits.actions, 'That run is too long.', 'illegal')
    const log = data.actions.map(input)
    // A lost answer makes an honest client send its run again. If it says which
    // run that is, it is answered as before, however late. If not, only half a
    // minute tells a lost answer from the same heist played a second time.
    const text = JSON.stringify(log)
    const echo = (kind ? [kind] : ['inside', 'blind']).find(
      (k) => JSON.stringify(run?.[k]?.actions) === text && (kind || now - run[k].at < limits.echo),
    )
    if (echo) return { kind: echo, score: run[echo].score, par: d.par }
    verify(!over, 'That day is over.', 'day')
    const next = kinds.find((k) => !run?.[k]) ?? 'practice'
    if (kind) {
      verify(kind === 'blind' || run?.blind, 'Play your blind run first.', 'sealed', 403)
      verify(kind === next, `Your ${kind === 'blind' ? 'blind run' : 'inside job'} is in already.`, 'counted')
    }
    // A run that was begun with `play` goes on from where it is. Another start
    // would be a second first look.
    const kept = run?.log ?? []
    verify(
      kept.every((a, i) => i >= log.length || JSON.stringify(a) === JSON.stringify(log[i])),
      'That run has moved on. Pick it up where it was.',
      'diverged',
    )
    // The game is built here and the inputs are replayed, so a score can be
    // earned and never typed.
    let g = start(d.seed, undefined, house(d))
    for (const a of log) {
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
    if (g.phase !== 'done') {
      verify(op === 'play', 'That run is not finished.', 'unfinished')
      if (log.length <= kept.length) return { kind, playing: kept }
      ;(d.runs[me.id] ??= {}).log = log
      keep()
      return { kind, playing: log }
    }
    const score = total(g)
    const mine = (d.runs[me.id] ??= {})
    if (next === 'practice') mine.best = Math.max(mine.best ?? 0, score)
    else {
      const place = ++d.count
      mine[next] = { score, at: now, n: place, crews: crewsNow(me.id, place), actions: log }
      for (const c of crewsOf(me.id)) (d.hands ??= {})[c.code] ??= c.members.length
      delete mine.log
    }
    keep()
    return { kind: next, score, par: d.par }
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
      const rules = rulesOf(twist) ?? null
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
      for (const p of gone) delete c.numbers?.[p.id]
      if (!c.members.length) delete state.crews[c.code]
    }
    if (gone.length) keep()
    return gone.length
  }
  return handle
}
