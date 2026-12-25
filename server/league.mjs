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
// On some nights ball 1 is everybody's own. The looks start at balls 2 and 3 then, and
// no line for ball 1 leaves here for anybody whose own run is not over.
//
// `play` takes a run as it goes, the way a party room does. The league hears of
// a ball when it leaves the chute and again when it has landed, and it wants to
// see that run finished. So a second tab or a second telephone goes on with it
// and gets no second try, at a run or at a ball.
//
// The glass stays as it is from the first ball that counts. Whoever goes in early
// goes in on what there was, and that is what the crew's table says of them.
//
// Chalk stays sealed until a player has looked for themselves, and the results
// of others until theirs is in. The shots that opened a vault are for whoever has
// opened it, and everybody else hears no more than that there are some. Results are
// compared inside a crew only, never on a world ranking. A day that is over can
// still be played for a week. It opens the vault and touches nobody's table. A vault
// that held can be gone back for in that week too, as often as it takes and with the
// shots that opened it on the glass, and that touches nothing at all: it pays the
// person who was waiting.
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
import { checkTwist, halves, jobMet } from '../src/games/twist.ts'
import { nightly } from '../src/payroll.ts'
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
  play: ['token', 'day', 'kind', 'from', 'late', 'air', 'actions'],
  glass: ['token', 'day', 'late'],
  openings: ['token', 'day'],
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

// The locks that were measured and found fair, each with its second house rule if it
// has one. `npm run locks` makes the file, and src/odds.ts says what is asked of a lock.
if (found.version !== version) throw Error('Run npm run locks. The locks were measured on another version.')
const fair = Object.entries(found.fair).flatMap(([house, text]) =>
  text.split(' ').map((word) => {
    const [board, picture] = word.split('.').map(Number)
    return { board, picture, house, kind: house === 'none' || house === 'own' ? house : 'throw' }
  }),
)

/** Nights this close never have the same picture at the same place: two weeks. */
const span = 14
/** Nights this close never have the same board: as far back as anybody can still play.
 * Every shot runs there as it did then, so the old glass would be tonight's as well.
 * The two are the dates that are today somewhere besides a player's own. */
const reach = limits.back + 2
/** Nights the dealer looks ahead. With fewer, one now and then would have nothing to deal. */
const sight = 4
/** Whether a lock may not come `far` nights after another: the same picture at the same
 * place, a board that is still in the drawer, or a neighbour with the same picture, place
 * or second rule. */
function clash(lock, other, far) {
  const picture = lock.picture === other.picture
  const place = lock.board % 5 === other.board % 5
  const rule = lock.kind !== 'none' && lock.house === other.house
  return (
    (picture && place) ||
    (lock.board === other.board && far <= reach) ||
    (far < 2 && (picture || place || rule))
  )
}
/** How much it looks like that other. A million is too much. Besides, what has been away
 * longest should come first. Three kinds of night take turns: no second rule, one about what
 * can be thrown, and a first ball that is everybody's own. */
function alike(lock, other, far) {
  const picture = lock.picture === other.picture
  const place = lock.board % 5 === other.board % 5
  const rule = lock.kind !== 'none' && lock.house === other.house
  return (
    (clash(lock, other, far) ? 1e6 : 0) +
    (picture ? (far < 8 ? 400 : 0) + 10 * (span + 1 - far) : 0) +
    (place && far < 5 ? 100 - 20 * far : 0) +
    (far < 3 && lock.kind === other.kind ? 200 / far : 0) +
    (rule && lock.kind === 'throw' && far < 9 ? 60 : 0) +
    (lock.board === other.board ? 30 : 0)
  )
}
/** Whether that many nights more can be dealt after these. */
const goesOn = (before, nights) =>
  !nights ||
  fair.some(
    (lock) =>
      !before.some((other, i) => clash(lock, other, before.length - i)) &&
      goesOn([...before.slice(1 - span), lock], nights - 1),
  )
/** The lock of night `n` after those of the two weeks before it, latest last. One that
 * would soon leave a night nothing to deal is passed over. */
function deal(secret, n, before) {
  const R = dice(draw(secret, 'lock', n, 2 ** 31))
  const list = fair
    .map((lock) => ({
      lock,
      alike: before.reduce((sum, other, i) => sum + alike(lock, other, before.length - i), 0),
      rank: R(2 ** 31),
    }))
    .sort((a, b) => a.alike - b.alike || a.rank - b.rank)
    .map(({ lock }) => lock)
  return list.find((lock) => goesOn([...before.slice(1 - span), lock], sight)) ?? list[0]
}
/** Nights are dealt one after another, so the count has to begin somewhere: on 1 December
 * 2026, and afresh every eleven years, or a clock gone wrong could ask for a million. */
const [epoch, era] = [Date.parse('2026-12-01') / dayLong, 4000]
const dealt = new Map()
function lockFor(secret, n) {
  const first = epoch + Math.floor((n - epoch) / era) * era
  const key = secret + ' ' + first
  const nights = dealt.get(key) ?? []
  if (!nights.length && dealt.size > 20) dealt.clear()
  dealt.set(key, nights)
  for (let m = first + nights.length; m <= n; m++) nights.push(deal(secret, m, nights.slice(-span)))
  return nights[n - first]
}
/** The vault of day `n`: a board, and its rules with tonight's lock in them. The seed
 * mod 30 is the board. */
export function vault(secret, n) {
  const { board, picture, house } = lockFor(secret, n)
  return { seed: draw(secret, 'seed', n, 100000000) * 30 + board, rules: lockRules(picture, house) }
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
/** The balls of a run, as places in the list of shots. */
const balls = (actions) => actions.map((a) => shotAt({ ...a, nudge: a.nudge ?? 0 }))

// ─────────────── the record

/** Whether every part the league reads is there and of its kind. */
function whole({ v, version, secret, serial, players, crews, days }) {
  const text = (...all) => all.every((x) => x && typeof x === 'string')
  const count = (...all) => all.every((x) => Number.isSafeInteger(x) && x >= 0)
  const each = (group, test) => plain(group) && Object.entries(group).every(([key, x]) => test(x, key))
  const inputs = (log) => !log || log.every((a) => a.type === 'drop')
  const run = (x) => !x || (count(x.at, x.n) && x.crews.every((c) => text(c)) && inputs(x.actions))
  const met = (x) => count(x.on.friends)
  const result = (x) =>
    !x ||
    (run(x) &&
      x.ball >= 0 &&
      x.ball <= 4 &&
      Array.isArray(x.by) &&
      met(x) &&
      (x.chance === undefined || (x.chance >= 0 && x.chance <= 1)))
  const line = (l) => count(l.who) && shots[l.shot] && (!l.also || count(...l.also))
  const log = (x) =>
    kinds.includes(x.kind) &&
    inputs(x.actions) &&
    (x.kind === 'look' || met(x)) &&
    (!x.glass || (x.glass.length === 4 && x.glass.every((on) => on.every(line))))
  return (
    v === 3 &&
    text(version, secret) &&
    count(serial) &&
    // A serial left behind would give the next player somebody else's place.
    each(
      players,
      (p, id) =>
        String(p.id) === id && p.id <= serial && text(p.name, p.key) && (!p.paid || count(...p.paid)),
    ) &&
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
            halves(d.rules).includes(r.from) &&
            run(r.look) &&
            result(r.crack) &&
            result(r.paid) &&
            (!r.mabel || (count(r.mabel.at) && r.mabel.lines.every((l) => l.every((shot) => shots[shot])))) &&
            (!r.read || count(...r.read)) &&
            (!r.log || log(r.log)),
        ),
    )
  )
}
/** Whom a player has paid: one of the people on the payroll for every vault they opened. */
function pay(player, n) {
  const who = n % nightly.length
  if (!player.paid?.includes(who)) player.paid = [...(player.paid ?? []), who]
}
/** A record from when a bonus room lay behind the lock. Its results stand, what the
 * room paid goes, and whoever was still in there is out. */
function upgrade(record) {
  if (record?.v !== 2) return
  for (const [day, d] of Object.entries(record.days)) {
    delete d.hard
    delete d.rules.job.room
    for (const [id, r] of Object.entries(d.runs)) {
      if (!r.crack) continue
      delete r.log
      delete r.crack.take
      if (r.crack.actions) r.crack.actions = r.crack.actions.slice(0, r.crack.by.length)
      if (r.crack.ball) pay(record.players[id], dayNumber(day))
    }
  }
  record.v = 3
}
/** Gives a saved record back, or throws. A file mended by hand can be good JSON
 * and half a league, and the next save would make that half all there is. */
export function checkRecord(record) {
  let ok = false
  try {
    upgrade(record)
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
} = {}) {
  const saved = load?.()
  const state =
    saved === undefined
      ? {
          v: 3,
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
        for (const kind of [...kinds, 'paid']) if (theirs[kind]) delete theirs[kind].actions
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
   * player to go by one name has a number behind it. Only stand-ins are ever taken off
   * the record, and a run that is under way still has their chalk. */
  const face = (id, c) => {
    const p = own(state.players, id) ?? { name: 'Somebody', standin: true }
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

  /** Whether a run is for a crew to see: every one of its members', and from whoever
   * left the ones they played or brought while they sat there. Else a second enrolment
   * could join, read the glass and be gone without a trace. A page may call its paper an
   * old one while others still have that night before them, and that hides nothing from
   * them. Only a run on a night that is over everywhere is nobody's but the player's. */
  const seenBy = (c, id, run) => run.crews.includes(c.code) || (!run.late && c.members.includes(id))
  const runsOf = (c, d, kind) =>
    Object.entries(d?.runs ?? {}).flatMap(([id, theirs]) => {
      const run = theirs[kind]
      return run && seenBy(c, Number(id), run) ? [{ id: Number(id), from: theirs.from, ...run }] : []
    })
  /** Who else has been at a day's vault, to look or to crack it, in any crew of this
   * player's, first come first. What came of a late go is between them and the paper. */
  function friends(id, d, kind = 'look') {
    const seen = new Map()
    for (const c of crewsOf(id))
      for (const run of runsOf(c, d, kind))
        if (run.id !== id && !(kind === 'crack' && run.late))
          seen.set(run.id, { ...run, face: face(run.id, c) })
    // And whose chalk they had read when they left a crew that night. They still know it.
    for (const who of (kind === 'look' && own(d.runs, id)?.read) || []) {
      const run = own(d.runs, who)
      if (run?.look && !seen.has(who))
        seen.set(who, { id: who, from: run.from, ...run.look, face: face(who) })
    }
    return [...seen.values()].sort((a, b) => a.n - b.n)
  }
  /** A glass for one player, ball by ball, and what writes a run on it from some ball
   * on. A shot is written once, under the name of whoever threw it first and with the
   * others who did, and there is only so much room for other people's. */
  function blank(id, room = limits.chalk) {
    const lines = [[], [], [], []]
    const write = (who, from, actions = []) => {
      for (const [i, shot] of balls(actions).entries()) {
        const on = lines[from + i]
        const known = on.find((l) => l.shot === shot)
        if (known) {
          if (known.who !== who && !known.also?.includes(who)) (known.also ??= []).push(who)
        } else if (who === id || on.filter((l) => l.who !== id).length < room) on.push({ who, shot })
      }
    }
    return { lines, write }
  }
  /** The chalk one player can read: their own two, their friends' and Mabel's, as it
   * was at the first ball of a run that is under way. Whoever goes `back` for a vault
   * that held also reads what was thrown to crack it: by themselves, and by every
   * friend who did. */
  function glassOf(id, d, back = false) {
    const theirs = d.runs[id]
    if (theirs.log?.glass) return theirs.log.glass
    const { lines, write } = blank(id)
    write(id, theirs.from, theirs.look?.actions)
    if (back) {
      write(id, 0, theirs.crack.actions)
      for (const run of friends(id, d, 'crack')) if (run.ball) write(run.id, 0, run.actions)
    }
    for (const run of friends(id, d)) write(run.id, run.from, run.actions)
    // Hers stay on the glass however many come after them, or a friend could wipe a plan.
    // Where she has said that one of them works they stay hers as well, whoever throws the same.
    for (const [ball, hers] of (theirs.mabel?.lines ?? []).entries())
      for (const shot of hers) {
        const known = lines[ball].find((l) => l.shot === shot)
        if (known && (known.who === id || !theirs.mabel.works)) continue
        if (known) lines[ball].splice(lines[ball].indexOf(known), 1)
        const also = known && [known.who, ...(known.also ?? [])]
        lines[ball].push({ who: 0, shot, ...(also ? { also } : {}) })
      }
    return lines
  }
  /** Whether a player whose vault held may go back for it: from the next day on. A page
   * may say that its paper is an old one as soon as that is so for somebody on Earth. */
  const canReturn = (theirs, n, late, now) =>
    theirs?.crack?.ball === 0 && (n < open(now)[0] || (!!late && n < open(now)[1]))
  const only = (lines) => lines.map((on) => on.map((l) => l.shot))
  /** Mabel rings one player, once a day. This is all there is to it, whatever made
   * her: the end of a look, or a page that asks. What she phones in stays on the
   * glass, so nobody's plan is wiped by a friend. With nothing to bring she does
   * not ring at all, and never while a run is under way. `works` has her look the
   * shots up, as far as there is anything to be found from this glass. */
  function ring(day, d, id, at, works = false) {
    const theirs = d.runs[id]
    if (theirs.mabel || !theirs.look?.actions || theirs.log?.glass) return
    const R = dice(draw(state.secret, 'mabel ' + day, id, 2 ** 31))
    const glass = only(glassOf(id, d, !!theirs.crack))
    const found = works ? lockAt(d).lookUp(glass, theirs.from, R) : undefined
    const lines = found ?? lockAt(d).ring(glass, theirs.from, R)
    if (!lines.some((hers) => hers.length)) return
    theirs.mabel = { at, lines, ...(found ? { works: true } : {}) }
    keep()
  }
  /** Whether a player has nobody to wait for: nobody else sits in any crew of theirs, or
   * none of those who do looked round the day before. */
  function alone(id, n) {
    const before = dayAt(n - 1)?.runs
    const looked = (mate) => own(before, mate)?.look && !own(before, mate).look.late
    return !crewsOf(id).some((c) => c.members.some((mate) => mate !== id && looked(mate)))
  }
  /** How many vaults of the day have held for a player, one after another, up to the last
   * one they played. A day they did not play changes nothing, and neither does going back
   * for one: that night held. */
  function held(id) {
    const days = Object.keys(state.days).sort().reverse()
    const cracks = days
      .flatMap((day) => own(state.days[day].runs, id)?.crack ?? [])
      .filter((run) => !run.late)
    const opened = cracks.findIndex((run) => run.ball)
    return opened < 0 ? cracks.length : opened
  }
  /** `mabel` for an answer: how many lines she brought to each ball, if she has rung, and
   * whether one of them on each works. It does not say which. */
  function mabelOf(d, id) {
    const { mabel } = d.runs[id]
    if (!mabel) return {}
    return {
      mabel: { lines: mabel.lines.map((hers) => hers.length), ...(mabel.works ? { works: true } : {}) },
    }
  }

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
    // Today's paper is for everybody. A first look needs no name either. The paper says
    // which half it is, and the page says so again when the player signs and hands it in.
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
      for (const day of openDays(now)) {
        const d = own(state.days, day)
        const theirs = own(d?.runs, me.id)
        if (theirs?.look && !theirs.crack) theirs.read = friends(me.id, d).map((run) => run.id)
      }
      c.members = c.members.filter((id) => id !== me.id)
      if (!c.members.length) delete state.crews[c.code]
      keep()
      return { left: true }
    }
    return onDay(op, data, me, c, now)
  }

  /** The front page for somebody with no name yet. Whoever holds a crew's code
   * could sit down in it, so they may hear who of it has looked. */
  function paper(data, now) {
    const [n, d] = playable(data.day, now)
    const c = data.crew === undefined ? undefined : crewAt(data.crew)
    verify(c || data.crew === undefined, 'No crew has that code.', 'crew', 404)
    const looks = c ? runsOf(c, d, 'look') : []
    const from = halfFor(c ? [c] : [], d)
    return {
      ...front(n, d, now),
      stage: 'look',
      from,
      seen: lookedAt(d, looks),
      looks: looks.map(({ id, from, at }) => ({ ...face(id, c), from, at })),
      ...jobOf(d, from, looks),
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
    ...(n < open(now)[0] ? { over: true } : {}),
  })

  /** The operations that name a day. `c` is the crew, where one is named. */
  function onDay(op, data, me, c, now) {
    const [first] = open(now)
    const [n, d] = playable(data.day, now)
    const mine = own(d.runs, me.id)
    verify(data.late === undefined || data.late === true)
    const back = canReturn(mine, n, data.late, now)
    /** Results are sealed to whoever has yet to play. Once a day is over there is
     * nothing left to spoil, and the whole crew reads the same table. */
    const sealedOn = (at, on) => at >= first && !own(on?.runs, me.id)?.crack
    /** A counted run as others see it. Of a late one they hear that there was one. */
    const shown = (run, sealed) =>
      sealed
        ? { cracked: !!run }
        : run && !run.late
          ? resultOf(run)
          : { ball: null, ...(run ? { late: true } : {}) }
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
      const find = (runs, id) => runs.find((run) => run.id === id)
      const weekFrom = (monday) => {
        const days = Array.from({ length: 7 }, (_, i) => {
          const on = dayAt(monday + i)
          return {
            day: dayName(monday + i),
            sealed: sealedOn(monday + i, on),
            runs: runsOf(seat, on, 'crack'),
          }
        })
        const ids = roster(
          seat,
          days.flatMap(({ runs }) => runs),
        )
        const members = ids.map((id) => {
          const theirs = days
            .filter(({ sealed }) => !sealed)
            .flatMap(({ runs }) => find(runs, id) ?? [])
            .filter((run) => !run.late)
            .slice(0, 4)
          const opened = theirs.filter((run) => run.ball)
          const sum = (list, of) => list.reduce((all, run) => all + of(run), 0)
          return {
            ...row(id),
            played: theirs.length,
            opened: opened.length,
            balls: sum(opened, (run) => run.ball),
            // How many the chalk alone was good for. Whoever goes in late, or only on nights
            // when the glass is full, has more of it, and opening more is no wonder then. A
            // run from before it was taken down did as well as it did.
            chance: Math.round(10 * sum(theirs, (run) => run.chance ?? (run.ball ? 1 : 0))) / 10,
          }
        })
        return { days, ids, members }
      }
      // Monday to Sunday: "the first four days you play" means the same days to everybody.
      const monday = n - ((n + 3) % 7)
      const { days, ids, members } = weekFrom(monday)
      const eve = dayAt(n - 1)
      const had = own(eve?.runs, me.id)?.crack
      return {
        ...(c ? { crew: { code: c.code, name: c.name } } : {}),
        days: days.map(({ day, sealed, runs }) => ({
          day,
          sealed,
          rows: ids.map((id) => ({ id, ...shown(find(runs, id), sealed) })),
        })),
        members,
        // How the week before it ended, for whoever opens the first paper of a new one.
        last: weekFrom(monday - 7).members.filter((m) => m.played),
        // Friends went on coming after this player had closed last night's paper.
        ...(had && !had.late
          ? {
              eve: {
                day: dayName(n - 1),
                runs: friends(me.id, eve, 'crack').map((run) => ({ ...run.face, ...resultOf(run) })),
              },
            }
          : {}),
        paid: me.paid ?? [],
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
                ...(run?.paid ? { paid: run.paid.ball } : {}),
              }
            : undefined
        }).filter(Boolean),
      }
    }
    if (op === 'daily') {
      const looks = friends(me.id, d)
      const found = mine?.look ? finds(me.id, d) : undefined
      return {
        ...front(n, d, now),
        stage: stageOf(mine),
        from: mine?.from ?? halfFor(crewsOf(me.id), d, me.id),
        seen: lookedAt(d, looks),
        looks: looks.map(({ id, face, from, at }) => ({
          ...face,
          from,
          at,
          ...(found?.get(id).length ? { found: found.get(id) } : {}),
        })),
        ...(mine?.look
          ? { look: mine.look.actions ?? [], found: found.get(me.id), ...mabelOf(d, me.id) }
          : jobOf(d, mine?.from ?? halfFor(crewsOf(me.id), d, me.id), looks)),
        ...(mine?.crack
          ? {
              crack: {
                ...resultOf(mine.crack),
                actions: mine.crack.actions ?? [],
                ...(mine.crack.late && { late: true }),
              },
              best: lockAt(d).sure([0, 1, 2, 3].map(() => [...shots.keys()])),
              next: teaser(dayAt(n + 1, true)),
              payroll: me.paid?.length ?? 0,
            }
          : {}),
        ...(mine?.paid ? { paid: { ...resultOf(mine.paid), actions: mine.paid.actions ?? [] } } : {}),
        // Their own place among the looks, which are first come first.
        ...(mine?.look ? { at: mine.look.at } : {}),
        ...(mine?.log
          ? {
              playing: {
                kind: mine.log.kind,
                actions: mine.log.actions,
                ...(mine.log.air ? { air: true } : {}),
                ...(mine.log.again ? { again: true } : {}),
              },
            }
          : {}),
      }
    }
    if (op === 'glass' || op === 'ring') {
      verify(mine?.look, 'Look round first.', 'sealed', 403)
      if (op === 'ring') {
        // The honest way in for whatever else in the game may move her. A page
        // that asks for nothing better than chalk has nothing to win by it.
        ring(data.day, d, me.id, now)
        return { mabel: null, ...mabelOf(d, me.id) }
      }
      // Whoever reads an old paper has friends in town who do too, and those bring nothing to it.
      return glass(me, data.day, d, n < first || !!data.late, back)
    }
    if (op === 'openings') {
      verify(mine?.crack?.ball || mine?.paid, 'Open it first.', 'sealed', 403)
      return openings(me, data.day, d)
    }
    return play(data, me, n, d, now)
  }
  /** How many of these looks were at each half of a vault. */
  const lookedAt = (d, looks) =>
    halves(d.rules).map((from) => looks.filter((run) => run.from === from).length)
  /** What a run came to, and nothing of how it was thrown. */
  const resultOf = ({ ball, by, on, sure, chance }) => ({
    ball,
    by,
    on,
    ...(sure === undefined ? {} : { sure }),
    ...(chance === undefined ? {} : { chance }),
  })
  /** The wanted symbols one look lights, as a number, and such a number as symbols. */
  const litBy = (d, { from, actions = [] }) =>
    balls(actions).reduce((m, shot, i) => m | lockAt(d).lights[from + i][shot], 0)
  const symbols = (d, mask) => lockAt(d).want.filter((_, i) => mask & (1 << i))
  /** The wanted symbols that a player and each of their friends was the first to light,
   * for whoever may read the chalk. What Mabel had lit before a friend is no find of
   * theirs. A player who was there before everybody else has found nothing that anybody
   * was looking for. */
  function finds(id, d) {
    const { look, from, mabel } = d.runs[id]
    const hers = (mabel?.lines ?? [])
      .flatMap((on, ball) => on.map((shot) => lockAt(d).lights[ball][shot]))
      .reduce((m, more) => m | more, 0)
    const mine = litBy(d, { from, ...look })
    const all = friends(id, d)
    let known = 0
    const found = all.map((run) => {
      const mask = litBy(d, run)
      const before = known | mine | (mabel?.at <= run.at ? hers : 0)
      known |= mask
      return [run.id, symbols(d, mask & ~before)]
    })
    const earlier = all.filter((run) => run.n < look.n)
    const first = earlier.reduce((m, run) => m & ~litBy(d, run), earlier.length ? mine : 0)
    return new Map([...found, [id, symbols(d, first)]])
  }
  /** What a look from ball `from` on could still do for a crew that has been, by symbol
   * and never by ball or chute: light one that nobody has, or else find a way to light
   * them all for certain, or a shorter one than there is. Nothing where nobody has been. */
  function jobOf(d, from, looks) {
    if (!looks.some((run) => run.actions)) return {}
    const { whole, sure } = lockAt(d)
    const { lines, write } = blank()
    for (const run of looks) write(run.id, run.from, run.actions)
    const missing = symbols(d, whole & ~looks.reduce((m, run) => m | litBy(d, run), 0))
    const now = sure(only(lines))
    const best = sure(only(lines).map((on, i) => (i === from || i === from + 1 ? [...shots.keys()] : on)))
    const way = best && (!now || best < now) ? { way: now ? 'shorter' : 'any' } : {}
    return { job: missing.length ? { missing } : way }
  }
  /** The place and the picture, for whoever is done with this one. Not the board. */
  const teaser = (d) => ({ place: d.seed % 5, blurb: d.rules.blurb })
  const stageOf = (run) => (!run?.look ? 'look' : run.crack ? 'done' : 'glass')

  /** The half a player looks at: the one that fewer have been given in these crews, and
   * balls 1 and 2 when it is all one. A newcomer is no exception, or a new crew would
   * have all its chalk on the same two balls. It is settled when the look begins. */
  function halfFor(crews, d, id) {
    const [one, two] = halves(d.rules)
    const given = (from) =>
      Object.entries(d.runs).filter(
        ([who, run]) =>
          Number(who) !== id &&
          run.from === from &&
          crews.some((c) => seenBy(c, Number(who), run.look ?? { crews: [] })),
      ).length
    return given(two) < given(one) ? two : one
  }

  /** The chalk a player can read and what the lock does with it on. The figures
   * are the button's of src/odds.ts: what comes of only pressing Drop. The first is
   * worked out for the chalk that is really there. What is to come is dealt at random,
   * so what a friend will really bring is given away to nobody. */
  function glass(me, day, d, over, back) {
    const mine = d.runs[me.id]
    const lines = glassOf(me.id, d, back)
    const lock = lockAt(d)
    const now = only(lines)
    const others = friends(me.id, d)
    // The same glass gets the same answer, however often it is asked for.
    const R = dice(draw(state.secret, 'odds ' + day + ' ' + JSON.stringify(now), me.id, 2 ** 31))
    const looked = lookedAt(d, [mine, ...others])
    // Friends who may still look. Nobody is told what more of them would bring than
    // there are, and nothing is to come once a run or the day itself is under way or over.
    const mates = new Set(crewsOf(me.id).flatMap((c) => c.members))
    const still = !over && !mine.log?.glass && !mine.crack
    const coming = [...mates].filter((id) => still && id !== me.id && !own(d.runs, id)?.look)
    // The half that whoever comes next will be given, as long as that is one and the same.
    const next = new Set(coming.map((id) => own(d.runs, id)?.from ?? halfFor(crewsOf(id), d, id)))
    const player = 'button'
    const o = { looked, player, hers: lines.map((on) => on.filter((l) => !l.who).length) }
    const later = (friends) => ({ friends, ...lock.later(now, mine.from, { ...o, friends }, R) })
    return {
      day,
      from: mine.from,
      lines: signed(me.id, d, lines),
      ...mabelOf(d, me.id),
      friends: others.length,
      ...(next.size === 1 ? { next: [...next][0] } : {}),
      odds: {
        now: lock.run(now, player).open,
        sure: lock.sure(now),
        // With one of them in, and with three, or with all there are.
        ...(coming.length ? { friends: [...new Set([1, Math.min(3, coming.length)])].map(later) } : {}),
      },
    }
  }

  /** Chalk as a player reads it, with a name under every line. */
  function signed(id, d, lines) {
    const known = new Map(kinds.flatMap((kind) => friends(id, d, kind)).map((run) => [run.id, run.face]))
    const name = (who) =>
      who === id ? { ...face(id), you: true } : who ? (known.get(who) ?? face(who)) : { id: 0, name: 'Mabel' }
    return lines.flatMap((on, ball) =>
      on.map(({ who, shot, also, own }) => ({
        ball,
        ...shots[shot],
        lit: symbols(d, lockAt(d).lights[ball][shot]),
        ...name(who),
        ...(also ? { also: also.map(name) } : {}),
        ...(own ? { own } : {}),
      })),
    )
  }
  /** How a vault was opened: the player's own run and those of their friends in the order
   * they came, with the ball it opened on, and their shots. One that nobody had chalked,
   * for them or for this player, is marked. A run that held is in here with a 0, or the
   * news that a friend has been would lead to a glass without them. */
  function openings(me, day, d) {
    const theirs = d.runs[me.id]
    const chalk = only(glassOf(me.id, d))
    // Nobody has to choose from these, so there is room for everybody's.
    const { lines, write } = blank(me.id, limits.members)
    const runs = [
      { ...(theirs.paid ?? theirs.crack), id: me.id, face: { ...face(me.id), you: true } },
      ...friends(me.id, d, 'crack'),
    ]
    for (const run of runs) {
      write(run.id, 0, run.actions)
      for (const [ball, shot] of balls(run.actions ?? []).entries()) {
        const line = lines[ball].find((l) => l.shot === shot && l.who === run.id)
        if (line && run.by[ball] === null && !chalk[ball].includes(shot)) line.own = true
      }
    }
    return {
      day,
      runs: runs.map((run) => ({ ...run.face, ball: run.ball })),
      lines: signed(me.id, d, lines),
    }
  }

  /** Takes a run as far as it goes. */
  function play(data, me, n, d, now) {
    const { kind } = data
    const over = n < open(now)[0]
    verify(kinds.includes(kind) && (data.air === undefined || data.air === true))
    verify(data.from === undefined || (kind === 'look' && halves(d.rules).includes(data.from)))
    verify(Array.isArray(data.actions), 'That move is not valid.', 'illegal')
    verify(data.actions.length <= limits.actions, 'That run is too long.', 'illegal')
    const actions = data.actions.map(input)
    const theirs = own(d.runs, me.id)
    // A vault that held can be gone back for once its day is over, wherever that player
    // lives. What it came to on the night stands, whatever comes of it.
    const log = theirs?.log?.kind === kind ? theirs.log : undefined
    const again = kind === 'crack' && (log ? !!log.again : canReturn(theirs, n, data.late, now))
    const had = again ? theirs.paid : theirs?.[kind]
    /** What a page needs to know of a run: how far it is, and what it came to. */
    const answer = (run) => ({
      kind,
      from: run.from,
      ...(run.log?.kind === kind ? { playing: run.log.actions } : {}),
      ...(kind === 'crack' && run.crack ? { ball: again ? (run.paid?.ball ?? 0) : run.crack.ball } : {}),
    })
    // A lost answer makes an honest page send its run again. It is answered as before, however late.
    if (had && !log) {
      verify(
        JSON.stringify(had.actions) === JSON.stringify(actions),
        kind === 'look' ? 'You have looked round already.' : 'You have had your go at this one.',
        'counted',
      )
      return answer(theirs)
    }
    verify(kind === 'look' || theirs?.look, 'Look round first.', 'sealed', 403)
    // A run that was begun goes on from where it is. Another start would be a
    // second try at the same ball. One that is in the air can still be nudged, once.
    const kept = log?.actions ?? []
    const nudged = (a, b) => b.type === 'drop' && a.lane === b.lane && a.rail === b.rail && !a.nudge
    verify(
      (!theirs || (data.from ?? theirs.from) === theirs.from) &&
        kept.every(
          (a, i) =>
            i >= actions.length ||
            JSON.stringify(a) === JSON.stringify(actions[i]) ||
            (log.air && i === kept.length - 1 && nudged(a, actions[i])),
        ),
      'That run has moved on. Pick it up where it was.',
      'diverged',
    )
    // A page asks which half it is before the first ball. Only a look from before its player
    // had a name comes in one piece, and it says which balls they threw, or it was 1 and 2.
    const from =
      theirs?.from ?? data.from ?? (actions.length ? halves(d.rules)[0] : halfFor(crewsOf(me.id), d, me.id))
    // Nobody has gone in before a ball is thrown.
    if (kind === 'crack' && !log && !actions.length) return { kind, from, playing: [] }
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
    // Nothing here that the league has not heard. An old call that a ball has left must
    // not lift one that has landed.
    if (log && (actions.length < kept.length || (actions.length === kept.length && !log.air)))
      return answer(theirs)
    const run = (d.runs[me.id] ??= { from })
    // Whether a run counts is settled with its first ball. A page may say its paper is an
    // old one: that only ever costs the player, and the crew sees that they have been.
    run.log ??= { kind, ...(over || data.late ? { late: true } : {}), ...(again ? { again } : {}) }
    if (kind === 'crack' && !run.log.glass) {
      // What there was to go by when they went, for the table, and for whose chalk it was.
      const lines = glassOf(me.id, d, again)
      run.log.on ??= { friends: friends(me.id, d).length, mabel: !!run.mabel }
      run.log.sure = lockAt(d).sure(only(lines))
      run.log.chance = lockAt(d).run(only(lines), 'button').open
      run.log.glass = lines
    }
    run.log.actions = actions
    const { late, on, sure, chance, glass: lines } = run.log
    delete run.log.air
    if (data.air && actions.length) run.log.air = true
    else if (g.phase === 'done') {
      delete run.log
      const taken = {
        at: now,
        n: ++d.count,
        crews: late && over ? [] : crewsOf(me.id).map((c) => c.code),
        ...(late ? { late } : {}),
        actions,
      }
      if (kind === 'look') {
        run.look = taken
        // Mabel rings now or not at all: on a first night, for whoever has nobody to wait for,
        // and after two vaults that held. On any other night a ball that nobody has looked at
        // stays dark, or she would have done what a friend is wanted for. The first night of
        // all and the one after three that held are the two she looks her shots up for.
        const lost = held(me.id)
        if (!me.looked || alone(me.id, n) || lost > 1) ring(data.day, d, me.id, now, !me.looked || lost > 2)
        me.looked = true
      } else {
        const ball = jobMet(d.rules.job, g) ? actions.length : 0
        /** Whose chalk each ball went down: a player's id, 0 for Mabel's, null where nobody had been. */
        const by = balls(actions).map((shot, i) => lines[i].find((l) => l.shot === shot)?.who ?? null)
        // Going back for a vault that holds again leaves nothing, so it can be tried until it opens.
        if (!again) run.crack = { ...taken, ball, on, sure, chance, by }
        else if (ball) run.paid = { ...taken, ball, on, sure, chance, by }
        if (ball) pay(me, n)
      }
    }
    keep()
    return answer(run)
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
