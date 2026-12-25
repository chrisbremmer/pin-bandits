import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { getEventListeners } from 'node:events'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crackOf, createLeague, LeagueError, limits, linesOf, openDays, parOf, vault } from './league.mjs'
import { PartyError } from './lobby.mjs'
import { partyServer } from './party.mjs'
import { fileStore, leaguePath, lookoutWait, Taken } from './store.mjs'
import * as page from '../src/league.ts'
import { initPhysics, shoot } from '../src/physics.ts'
import { supply } from '../src/shot.ts'
import { version } from '../src/challenge.ts'
import { twistById, twists } from '../src/games/twist.ts'
import { dice, stroll } from '../src/moves.ts'
import { advance, start, titles, unlocked } from '../src/rules.ts'
import { reader } from '../worker/shots.ts'
import table from '../worker/shots.json'

await initPhysics()

const hour = 60 * 60 * 1000
const dayLong = 24 * hour
const secret = 'league-test'
const dayName = (n) => new Date(n * dayLong).toISOString().slice(0, 10)
// Every test plays in the week that ends here, so each of its boards is simulated once.
const today = Date.parse('2026-12-24') / dayLong
const day = dayName(today)
const noon = (n) => n * dayLong + 12 * hour
const sha = (text) => createHash('sha256').update(text).digest('hex')
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Four drops and the Getaway, which the printed game allows on every board. */
const plan = (lanes = [0, 1, 2, 3], rail = 1, nudge = 0) => [
  ...lanes.map((lane) => ({ type: 'drop', lane, rail, ...(nudge ? { nudge } : {}) })),
  { type: 'choose', mode: 'getaway' },
  { type: 'volley', wide: true, rail: 1 },
]
const points = (g) => g.setup + g.bonus
const replay = (seed, actions, twist = null) => points(actions.reduce(advance, start(seed, undefined, twist)))
/** The inputs of a finished heist that took any legal turn, by the roll of `k`. */
const wander = (seed, k, twist = null) => stroll(start(seed, undefined, twist), dice(k)).actions
/** The first day of the tests' week, or soon after it, whose vault has this twist. */
function dayWith(id) {
  for (let n = today - 5; n < today + 21; n++) if (vault(secret, n).twist === id) return n
  assert.fail('No day near the tests has the twist ' + id)
}

/** A league with a clock the test can set, on a record it can reopen. */
function league({ at = noon(today), plain = true, ...options } = {}) {
  let now = at
  let disk
  const open = () =>
    createLeague({
      now: () => now,
      secret,
      lookoutWait: hour,
      load: () => (disk === undefined ? undefined : JSON.parse(disk)),
      save: (state) => (disk = JSON.stringify(state)),
      // Most tests play the game as printed, whatever twist the day would bring.
      ...(plain ? { twist: () => undefined } : {}),
      ...options,
    })
  let handle = open()
  const call = (op, body) => handle({ version, op, ...body })
  const enroll = (name) => {
    const who = call('enroll', { name })
    const ask = (op, body) => call(op, { token: who.token, ...body })
    return { ...who, ask, play: (actions, on = day) => ask('submit', { day: on, actions }) }
  }
  return {
    call,
    enroll,
    /** A crew of these players. The first one founds it. */
    crew(name, founder, ...others) {
      const { code } = founder.ask('crew', { name })
      for (const who of others) who.ask('join', { code })
      return code
    },
    wind: (ms) => (now += ms),
    set: (time) => (now = time),
    now: () => now,
    doors: () => handle,
    reopen: () => (handle = open()),
    record: () => JSON.parse(disk),
    rewrite(change) {
      const record = JSON.parse(disk)
      change(record)
      disk = JSON.stringify(record)
    },
  }
}
const code = (expected, status) => (error) => {
  assert.ok(error instanceof LeagueError, String(error?.stack))
  assert.equal(error.code, expected, error.message)
  if (status) assert.equal(error.status, status, error.message)
  return true
}
const row = (view, who) => view.rows.find((r) => r.id === who.id)
/** What each operation that names a day takes besides the day. */
const about = (op, crew) => (op === 'daily' ? {} : op === 'submit' ? { actions: plan() } : { crew })

test('hello tells the version and the date in UTC', () => {
  const l = league({ at: (today + 1) * dayLong - 1 })
  assert.deepEqual(l.call('hello'), { version, day })
  l.wind(1)
  assert.deepEqual(l.call('hello'), { version, day: dayName(today + 1) })
  assert.throws(() => l.doors()({ version: 'pb0', op: 'hello' }), code('version', 409))
  assert.throws(() => l.doors()({ op: 'hello' }), code('version', 409))
  assert.equal(LeagueError, PartyError, 'one guard in front of the server knows both')
})

test('enrolling hands out a token, and nothing but the token acts as that player', () => {
  const l = league()
  const ada = l.enroll('  Ada\u00a0 Lovelace ')
  assert.equal(ada.name, 'Ada Lovelace')
  assert.match(ada.token, /^[0-9a-f]{64}$/)
  const twin = l.enroll('Ada Lovelace')
  assert.notEqual(twin.id, ada.id)
  assert.notEqual(twin.token, ada.token)
  assert.deepEqual(ada.ask('me'), { id: ada.id, name: 'Ada Lovelace', crews: [] })
  assert.deepEqual(Object.keys(l.call('enroll', { name: 'Bo' })).sort(), ['id', 'name', 'token'])

  // The record keeps what a token hashes to, so reading the file lets nobody in.
  const kept = l.record().players[ada.id]
  assert.deepEqual(kept, { id: ada.id, name: 'Ada Lovelace', key: sha(ada.token) })
  assert.ok(!JSON.stringify(l.record()).includes(ada.token))
  const keys = [kept.key, ada.id, String(ada.id), ada.name, ada.token.toUpperCase(), ada.token + '0']
  for (const token of [
    ...keys,
    ada.token.slice(1),
    '',
    null,
    undefined,
    true,
    [ada.token],
    { token: ada.token },
  ])
    assert.throws(() => l.call('me', { token }), code('token', 403), String(token))
  assert.equal(l.call('me', { token: twin.token }).id, twin.id)

  for (const name of [
    '',
    ' ',
    'x'.repeat(17),
    '<b>Ada</b>',
    'Ada;',
    5,
    null,
    undefined,
    ['Ada'],
    { name: 'Ada' },
  ])
    assert.throws(() => l.call('enroll', { name }), code('name'), String(name))
  // Nobody enrols as somebody else, as a stand-in, or with an id of their choosing.
  for (const extra of [{ id: 1 }, { standin: true }, { token: ada.token }, { key: kept.key }])
    assert.throws(() => l.call('enroll', { name: 'Eve', ...extra }), code('invalid'))
  assert.deepEqual(
    Object.values(l.record().players).map((p) => p.name),
    ['Ada Lovelace', 'Ada Lovelace', 'Bo'],
  )
})

test('a crew is made, joined and left by its code', () => {
  const l = league()
  const [ada, bo, cy] = ['Ada', 'Bo', 'Cy'].map(l.enroll)
  const made = ada.ask('crew', { name: ' Night  Owls ' })
  assert.deepEqual(Object.keys(made).sort(), ['code', 'name'])
  assert.equal(made.name, 'Night Owls')
  assert.match(made.code, /^[A-HJ-NP-Z2-9]{10}$/, 'a code like a party room has')
  const { code: crew } = made
  assert.deepEqual(bo.ask('join', { code: crew }), { code: crew, name: 'Night Owls', size: 2 })
  assert.deepEqual(bo.ask('join', { code: crew }), { code: crew, name: 'Night Owls', size: 2 }, 'once')
  assert.deepEqual(bo.ask('me').crews, [{ code: crew, name: 'Night Owls', size: 2 }])
  assert.deepEqual(
    ada.ask('table', { day, crew }).rows.map((r) => [r.name, r.you]),
    [
      ['Ada', true],
      ['Bo', false],
    ],
  )

  assert.throws(() => cy.ask('join', { code: 'AAAAAAAAAA' }), code('crew', 404))
  for (const bad of ['abc', crew.toLowerCase(), crew + 'A', '', 5, null, undefined, [crew], '__proto__'])
    assert.throws(() => cy.ask('join', { code: bad }), code('crew', 400), String(bad))
  for (const name of ['', '<i>', 'x'.repeat(17), 7, null])
    assert.throws(() => cy.ask('crew', { name }), code('name'), String(name))

  // A stranger is told the same thing about a crew that exists and one that does not.
  const refusal = (who, op, body) => {
    try {
      who.ask(op, body)
    } catch (error) {
      return [error.message, error.code, error.status]
    }
  }
  for (const op of ['table', 'intel', 'week', 'leave']) {
    const body = op === 'leave' ? {} : { day }
    assert.deepEqual(refusal(cy, op, { ...body, crew }), ['You are not in that crew.', 'crew', 403], op)
    assert.deepEqual(refusal(cy, op, { ...body, crew: 'AAAAAAAAAA' }), refusal(cy, op, { ...body, crew }), op)
  }

  assert.deepEqual(bo.ask('leave', { crew }), { left: true })
  assert.throws(() => bo.ask('leave', { crew }), code('crew', 403))
  assert.throws(() => bo.ask('table', { day, crew }), code('crew', 403))
  assert.deepEqual(ada.ask('me').crews, [{ code: crew, name: 'Night Owls', size: 1 }])
  ada.ask('leave', { crew })
  assert.throws(() => cy.ask('join', { code: crew }), code('crew', 404), 'an empty crew is gone')
  assert.deepEqual(l.record().crews, {})
})

test('limits: players in the league, players in a crew, crews for a player', () => {
  // This one keeps no record, so five hundred enrolments are not five hundred saves.
  const l = league({ save: undefined })
  const [ada, ...rest] = Array.from({ length: limits.players }, (_, i) => l.enroll('P' + i))
  assert.throws(() => l.enroll('Late'), code('full', 503))
  assert.throws(() => l.doors().standin('Mabel'), code('full', 503))

  const full = ada.ask('crew', { name: 'Fifty' }).code
  for (const who of rest.slice(0, limits.members - 1)) who.ask('join', { code: full })
  assert.equal(ada.ask('me').crews[0].size, limits.members)
  assert.throws(() => rest.at(-1).ask('join', { code: full }), code('full'))
  assert.equal(rest[0].ask('join', { code: full }).size, limits.members, 'a member may ask again')

  const bo = rest.at(-2)
  const mine = Array.from({ length: limits.crews }, (_, i) => bo.ask('crew', { name: 'Crew ' + i }).code)
  assert.throws(() => bo.ask('crew', { name: 'One more' }), code('full'))
  const other = rest.at(-3).ask('crew', { name: 'Other' }).code
  assert.throws(() => bo.ask('join', { code: other }), code('full'))
  bo.ask('leave', { crew: mine[0] })
  assert.equal(bo.ask('join', { code: other }).size, 2)
  assert.equal(bo.ask('me').crews.length, limits.crews)
})

test('a day opens at the first midnight on Earth and closes at the last', () => {
  // One millisecond before ten in the morning, UTC. No clock on Earth shows tomorrow yet.
  const l = league({ at: today * dayLong + 10 * hour - 1 })
  const ada = l.enroll('Ada')
  const crew = l.crew('Owls', ada)
  const names = [-2, -1, 0, 1, 2].map((n) => dayName(today + n))
  const [, yesterday, , tomorrow] = names
  const open = () =>
    names.filter((on) => {
      try {
        return ada.ask('daily', { day: on }).day === on
      } catch (error) {
        assert.ok(code('day')(error))
        // The same answer for handing in a run, whatever the run is.
        assert.throws(() => ada.play(plan(), on), { message: error.message })
        return false
      }
    })
  assert.deepEqual(open(), [yesterday, day])
  assert.deepEqual(openDays(l.now()), [yesterday, day])
  assert.throws(() => ada.ask('daily', { day: tomorrow }), { message: 'That day has not begun.' })
  assert.throws(() => ada.ask('daily', { day: names[0] }), { message: 'That day is over.' })
  l.wind(1)
  assert.deepEqual(open(), [yesterday, day, tomorrow], 'midnight at UTC+14')
  assert.deepEqual(openDays(l.now()), [yesterday, day, tomorrow])
  l.set(noon(today) - 1)
  assert.deepEqual(open(), [yesterday, day, tomorrow], 'a minute to midnight at UTC−12')
  l.wind(1)
  assert.deepEqual(open(), [day, tomorrow])
  assert.deepEqual(openDays(l.now()), [day, tomorrow])
  assert.deepEqual(Object.keys(l.record().days).sort(), [yesterday, day, tomorrow], 'no other day was dealt')

  // A day that is over can still be read, and nothing can be handed in for it.
  assert.equal(ada.ask('table', { day: yesterday, crew }).day, yesterday)
  assert.throws(() => ada.ask('table', { day: names[0], crew }), code('day', 404))
  assert.equal(ada.ask('week', { day: names[0], crew }).days.length, 7)
  const bad = ['2026-02-30', '2026-13-01', '2026-12-24T00:00:00Z', ' 2026-12-24', '26-12-24', '2026-1-1']
  for (const on of [...bad, '', 'today', '__proto__', today, noon(today), null, undefined, [day], { day }])
    for (const op of ['daily', 'submit', 'table', 'intel', 'week'])
      assert.throws(() => ada.ask(op, { day: on, ...about(op, crew) }), { message: 'That is not a day.' })
  for (const on of ['9999-12-31', '2027-01-01', dayName(today + 2)])
    for (const op of ['daily', 'submit', 'table', 'intel', 'week'])
      assert.throws(() => ada.ask(op, { day: on, ...about(op, crew) }), {
        message: 'That day has not begun.',
      })
  assert.throws(() => ada.ask('daily', { day: '0001-01-01' }), { message: 'That day is over.' })
})

test('no operation shows a vault before its day has begun', () => {
  const l = league({ at: noon(today - 1), plain: false })
  const ada = l.enroll('Ada')
  const crew = l.crew('Owls', ada)
  const [yesterday, tomorrow] = [dayName(today - 1), dayName(today + 1)]
  // A server deals the next vault ahead of its players, a few shots at a time.
  let calls = 0
  while (l.doors().warm()) calls++
  assert.ok(calls > 60, 'in small steps, not three long ones: ' + calls)
  assert.equal(l.doors().warm(), false)
  assert.deepEqual(Object.keys(l.record().days), [yesterday, day, tomorrow])
  const kept = l.record().days[tomorrow]
  assert.deepEqual([kept.seed, kept.twist], Object.values(vault(secret, today + 1)))
  assert.equal(kept.par, parOf(kept.seed, twistById(kept.twist)))

  const quiet = (error) => code('day')(error) && !/\d{3}/.test(error.message)
  for (const op of ['daily', 'submit', 'table', 'intel', 'week'])
    assert.throws(() => ada.ask(op, { day: tomorrow, ...about(op, crew) }), quiet, op)
  const said = JSON.stringify([
    l.call('hello'),
    ada.ask('me'),
    ada.ask('daily', { day }),
    ada.play(wander(vault(secret, today).seed, 1, twistById(vault(secret, today).twist))),
    ada.ask('table', { day, crew }),
    ada.ask('intel', { day, crew }),
    ada.ask('week', { day, crew }),
  ])
  assert.ok(said.includes(String(vault(secret, today).seed)))
  assert.ok(!said.includes(String(kept.seed)), 'tomorrow is nowhere in what today says')
  l.set(today * dayLong + 10 * hour)
  assert.equal(ada.ask('daily', { day: tomorrow }).seed, kept.seed)
})

test('the vault of a day never changes and never repeats the day before', () => {
  const houses = [null, ...twists.map((t) => t.id)]
  const year = Array.from({ length: 366 }, (_, i) => vault(secret, today + i))
  // Worked out again, backwards and alone, every day is the same day.
  for (let i = 365; i >= 0; i -= 7) assert.deepEqual(vault(secret, today + i), year[i])
  for (const [i, v] of year.entries()) {
    assert.ok(Number.isInteger(v.seed) && v.seed >= 0 && v.seed <= 0xffffffff, 'a seed the rules take')
    assert.ok(houses.includes(v.twist))
    if (!i) continue
    assert.notEqual(v.seed % 5, year[i - 1].seed % 5, 'location on ' + dayName(today + i))
    assert.notEqual(v.twist, year[i - 1].twist, 'twist on ' + dayName(today + i))
  }
  // Nothing comes round twice before everything has come round once.
  const first = Math.ceil(today / houses.length) * houses.length
  for (let n = first; n + houses.length <= today + 366; n += houses.length) {
    const pack = Array.from({ length: houses.length }, (_, i) => vault(secret, n + i).twist)
    assert.equal(new Set(pack).size, houses.length, 'twists from ' + dayName(n))
  }
  for (let n = Math.ceil(today / 5) * 5; n + 5 <= today + 366; n += 5)
    assert.equal(new Set([0, 1, 2, 3, 4].map((i) => vault(secret, n + i).seed % 5)).size, 5)
  assert.equal(new Set(year.map((v) => v.seed % 30)).size, 30, 'every board has its day')
  assert.equal(new Set(year.map((v) => v.seed)).size, 366)
  // Another league has another calendar.
  const other = year.filter((v, i) => vault('another secret', today + i).seed === v.seed)
  assert.deepEqual(other, [])

  // The server deals exactly that vault, whoever asks and whenever.
  const l = league({ plain: false })
  const dealt = l.enroll('Ada').ask('daily', { day })
  assert.deepEqual([dealt.seed, dealt.twist], [year[0].seed, year[0].twist])
  l.reopen()
  l.set(noon(today) + 13 * hour)
  assert.deepEqual(l.enroll('Bo').ask('daily', { day }), dealt)
  // A league that is given no secret makes one and keeps it, and its calendar
  // comes from the one on its record.
  const own = league({ secret: undefined, plain: false })
  const mine = own.record().secret
  assert.match(mine, /^[0-9a-f]{64}$/)
  assert.notEqual(league({ secret: undefined }).record().secret, mine)
  own.reopen()
  assert.equal(own.record().secret, mine)
  own.rewrite((record) => (record.secret = secret))
  own.reopen()
  assert.equal(own.enroll('Cy').ask('daily', { day }).seed, dealt.seed)
})

test('par is the median of a few hundred unsteered heists, worked out once a day', () => {
  const l = league({ plain: false })
  const ada = l.enroll('Ada')
  const { seed, twist, par } = ada.ask('daily', { day })
  const rules = twistById(twist)
  assert.ok(rules, 'the tests expect a twist today')
  const R = dice(seed)
  const totals = Array.from({ length: limits.par }, () => points(stroll(start(seed, undefined, rules), R)))
  totals.sort((a, b) => a - b)
  assert.ok(limits.par >= 201 && limits.par % 2 === 1, 'a few hundred, and one of them in the middle')
  assert.equal(par, totals[(limits.par - 1) / 2])
  assert.equal(parOf(seed, rules), par)
  assert.ok(totals[0] < par && par < totals.at(-1))
  assert.notEqual(parOf(seed, null), par, 'the house rules are part of the day')

  assert.equal(l.enroll('Bo').ask('daily', { day }).par, par)
  assert.equal(l.record().days[day].par, par)
  // From then on it is read off the record, never worked out again.
  l.rewrite((record) => (record.days[day].par = 123))
  l.reopen()
  assert.equal(ada.ask('daily', { day }).par, 123)
  assert.equal(ada.play(wander(seed, 1, rules)).par, 123)
})

test('a run is replayed on the server, under the house rules of the day', () => {
  const l = league()
  const ada = l.enroll('Ada')
  const { seed, par, twist } = ada.ask('daily', { day })
  assert.equal(twist, null)
  assert.deepEqual(ada.play(plan()), { kind: 'blind', score: replay(seed, plan()), par })
  // Every legal heist is taken, whichever rooms it goes through.
  const bo = l.enroll('Bo')
  const rooms = new Set()
  for (let k = 0; k < 120; k++) {
    const run = wander(seed, k)
    rooms.add(run.find((a) => a.type === 'choose').mode)
    assert.equal(bo.play(run).score, replay(seed, run), 'heist ' + k)
    l.wind(limits.echo)
  }
  assert.ok(rooms.size >= 3, [...rooms].join())
  assert.equal(bo.ask('daily', { day }).stage, 'done')

  // Three drops, not four.
  const fuse = dayWith('short-fuse')
  const short = league({ at: noon(fuse), plain: false }).enroll('Cy')
  const quick = short.ask('daily', { day: dayName(fuse) })
  assert.equal(quick.twist, 'short-fuse')
  assert.throws(() => short.play(plan(), quick.day), code('illegal'))
  assert.deepEqual(short.play(plan([0, 1, 2]), quick.day), {
    kind: 'blind',
    score: replay(quick.seed, plan([0, 1, 2]), twistById('short-fuse')),
    par: quick.par,
  })
  // Each chute once.
  const bridges = dayWith('burned-bridges')
  const burned = league({ at: noon(bridges), plain: false }).enroll('Di')
  const once = burned.ask('daily', { day: dayName(bridges) })
  assert.equal(once.twist, 'burned-bridges')
  assert.throws(() => burned.play(plan([2, 1, 2, 0]), once.day), code('illegal'))
  assert.equal(burned.play(plan([2, 1, 3, 0]), once.day).score, replay(once.seed, plan([2, 1, 3, 0])))
  // The same day without its twist takes the run the house refused.
  const printed = league({ at: noon(bridges) }).enroll('Ed')
  assert.equal(printed.play(plan([2, 1, 2, 0]), once.day).kind, 'blind')
})

test('a hosted league deals and checks every kind of day from the shot table alone', () => {
  // The plain day and each twist, all on one board: the par of the day, and a run handed in.
  const kinds = () =>
    [null, ...twists].map((rules, k) => {
      const ada = league({ twist: () => rules ?? undefined }).enroll('Ada')
      const { seed, par } = ada.ask('daily', { day })
      return [rules?.id, par, ada.play(wander(seed, k, rules)).score]
    })
  const played = kinds()
  const l = league()
  const ada = l.enroll('Ada')
  ada.ask('daily', { day })
  supply(reader(table.shots))
  try {
    assert.deepEqual(kinds(), played)
    // A table without the shot is this server's fault, and nobody made an illegal move.
    supply(() => assert.fail('No such shot'))
    assert.throws(() => ada.play(plan()), { message: 'No such shot' })
  } finally {
    supply(shoot)
  }
  assert.equal(ada.play(plan()).kind, 'blind', 'nor has the run been spent')
})

test('a tampered, truncated or over-long run is refused and changes nothing', () => {
  const l = league()
  const ada = l.enroll('Ada')
  const crew = l.crew('Owls', ada)
  const { seed } = ada.ask('daily', { day })
  const before = JSON.stringify(l.record())
  const good = plan()
  const swap = (i, change) => good.map((a, at) => (at === i ? { ...a, ...change } : a))
  const tags = good.slice(0, 4).reduce(advance, start(seed)).tags
  const locked = Object.keys(titles).find((mode) => !unlocked(tags).includes(mode))
  const bad = {
    unfinished: [[], good.slice(0, 1), good.slice(0, 4), good.slice(0, -1)],
    illegal: [
      [...good, good.at(-1)],
      [...good, { type: 'drop', lane: 0, rail: 1 }],
      Array(limits.actions + 1).fill(good[0]),
      [...good, ...Array(limits.actions).fill(good[0])],
      ...[{ lane: 5 }, { lane: -1 }, { lane: 1.5 }, { lane: '1' }, { lane: null }].map((x) => swap(0, x)),
      ...[{ rail: 0 }, { rail: 2 }, { rail: '1' }, { nudge: 2 }, { nudge: true }].map((x) => swap(1, x)),
      ...[{ mode: locked }, { mode: 'vault' }, { mode: 5 }, { type: 'quiet' }].map((x) => swap(4, x)),
      ...[{ wide: 1 }, { gold: 3 }, { rail: -2 }, { type: 'gild', cup: 1 }].map((x) => swap(5, x)),
      // Fields the rules never read would be kept and shown to a whole crew.
      ...[{ points: 99999 }, { score: 5 }, { note: 'hello-crew' }, { to: 'Bo' }].map((x) => swap(3, x)),
      ...[{ type: 'win' }, { type: 'DROP' }, { type: '' }, { type: 7 }].map((x) => swap(0, x)),
      good.slice(4),
      [good[4], ...good.slice(0, 4), good[5]],
      [good],
      good.map((a) => JSON.stringify(a)),
      [null],
      [7],
      'drop',
      { 0: good[0], length: 1 },
      { ...good },
      null,
      undefined,
      7,
      [JSON.parse('{"type":"drop","lane":0,"rail":1,"__proto__":{"nudge":1}}'), ...good.slice(1)],
      [Object.assign(Object.create({ type: 'drop' }), { lane: 0, rail: 1 }), ...good.slice(1)],
    ],
  }
  for (const [kind, runs] of Object.entries(bad))
    for (const actions of runs) {
      assert.throws(() => ada.play(actions), code(kind, 400), JSON.stringify(actions)?.slice(0, 90))
      assert.equal(JSON.stringify(l.record()), before)
    }
  assert.throws(() => ada.play(Array(limits.actions + 1).fill(good[0])), { message: 'That run is too long.' })
  assert.equal(ada.ask('daily', { day }).stage, 'blind')
  assert.deepEqual(ada.ask('table', { day, crew }).rows, [
    { id: ada.id, name: 'Ada', you: true, standin: false, blind: false, inside: false, scout: 0 },
  ])
  assert.equal(ada.play(good).kind, 'blind')
  // What is kept is the inputs as the rules read them, in one fixed spelling.
  const kept = l.record().days[day].runs[ada.id].blind.actions
  assert.deepEqual(kept, good)
  for (const a of kept) assert.deepEqual(Object.keys(a), ['type', ...Object.keys(a).slice(1).sort()])
  assert.equal(replay(seed, kept), ada.ask('daily', { day }).blind)
})

test('a day prints three score lines with the odds that were measured', () => {
  const l = league({ plain: false })
  const { seed, twist, par, lines } = l.enroll('Ada').ask('daily', { day })
  const rules = twist && twistById(twist)
  assert.deepEqual(lines, linesOf(seed, rules))
  assert.equal(lines[0].score, par, 'the first line is the par')
  // Played over here with the same dice, and counted by hand.
  const R = dice(seed)
  const totals = Array.from({ length: limits.par }, () => points(stroll(start(seed, undefined, rules), R)))
  for (const [i, one] of [2, 5, 20].entries()) {
    const { score, reached, of } = lines[i]
    assert.equal(of, limits.par)
    assert.equal(reached, totals.filter((t) => t >= score).length)
    assert.ok(reached >= Math.round(of / one), 'ties can only add to those who got there')
    assert.ok(totals.filter((t) => t > score).length < of / one, 'and the next score up is rarer')
  }
  assert.ok(lines[0].score < lines[1].score && lines[1].score < lines[2].score)
})

test('a crack line fits the crew, and nobody who joins later can move it', () => {
  const l = league()
  const [ada, bo, cy, di] = ['Ada', 'Bo', 'Cy', 'Di'].map(l.enroll)
  const crew = l.crew('Owls', ada)
  const { seed } = ada.ask('daily', { day })
  const line = crackOf(seed, null)
  assert.equal(line.length, 4)
  assert.deepEqual(
    line,
    [...line].sort((a, b) => a - b),
    'more hands, never a lower line',
  )
  const crack = (who = ada) => who.ask('table', { day, crew }).crack
  assert.equal(crack(), line[0])
  bo.ask('join', { code: crew })
  assert.equal(crack(), line[1], 'nobody has been in, so the line still follows the crew')
  ada.play(plan())
  for (const who of [cy, di]) who.ask('join', { code: crew })
  assert.equal(crack(), line[1])
  cy.play(plan([4, 3, 2, 1]))
  assert.equal(crack(cy), line[1])
  assert.equal(ada.ask('week', { day, crew }).days[6].crack, line[1])
  l.reopen()
  assert.equal(crack(), line[1])
  // A record from before the lines were printed gets them, and keeps its par.
  l.rewrite((record) => {
    const d = record.days[day]
    for (const key of ['lines', 'crack', 'hands']) delete d[key]
    d.par = 123
  })
  l.reopen()
  assert.equal(crack(), line[3])
  assert.deepEqual([ada.ask('daily', { day }).par, ada.ask('daily', { day }).lines.length], [123, 3])
})

test('blind, then inside, then practice: a counted run is never replaced', () => {
  const l = league()
  const ada = l.enroll('Ada')
  const { seed, par, lines } = ada.ask('daily', { day })
  assert.deepEqual(ada.ask('daily', { day }), { day, seed, twist: null, par, lines, stage: 'blind' })
  // Four heists that score differently, worst first.
  const scored = new Map(
    Array.from({ length: 30 }, (_, k) => [replay(seed, wander(seed, k)), wander(seed, k)]),
  )
  const [low, mid, high, top] = [...scored]
    .sort((a, b) => a[0] - b[0])
    .map(([score, actions]) => ({ score, actions }))
  assert.ok(low.score < mid.score && mid.score < high.score && high.score < top.score)

  assert.deepEqual(ada.play(mid.actions), { kind: 'blind', score: mid.score, par })
  const began = l.now()
  const second = {
    day,
    seed,
    twist: null,
    par,
    lines,
    stage: 'intel',
    blind: mid.score,
    lookoutsAt: began + hour,
  }
  assert.deepEqual(ada.ask('daily', { day }), second)
  assert.throws(() => ada.play(top.actions.slice(0, -1)), code('unfinished'))
  assert.deepEqual(ada.ask('daily', { day }), second, 'a run that was refused is no run')

  l.wind(limits.echo)
  assert.deepEqual(ada.play(low.actions), { kind: 'inside', score: low.score, par })
  const third = { ...second, stage: 'done', inside: low.score }
  assert.deepEqual(ada.ask('daily', { day }), third)

  l.wind(limits.echo)
  assert.deepEqual(ada.play(high.actions), { kind: 'practice', score: high.score, par })
  assert.deepEqual(ada.ask('daily', { day }), { ...third, best: high.score })
  assert.equal(ada.play(low.actions).kind, 'practice')
  assert.equal(ada.play(mid.actions).kind, 'practice')
  assert.deepEqual(ada.ask('daily', { day }), { ...third, best: high.score }, 'practice keeps its best')
  assert.equal(ada.play(top.actions).kind, 'practice')
  assert.deepEqual(ada.ask('daily', { day }), { ...third, best: top.score })

  // The two counted runs are on the record as played, and practice is one number.
  const kept = l.record().days[day].runs[ada.id]
  assert.deepEqual(Object.keys(kept).sort(), ['best', 'blind', 'inside'])
  assert.deepEqual([kept.blind.actions, kept.inside.actions], [mid.actions, low.actions])
  // Tomorrow, already open further east, is a new vault and a new blind run.
  assert.equal(ada.ask('daily', { day: dayName(today + 1) }).stage, 'blind')
  assert.equal(ada.ask('daily', { day }).stage, 'done')
})

test('an answer lost on the way can be asked for again without spending a run', () => {
  const l = league()
  const ada = l.enroll('Ada')
  const first = ada.play(plan())
  l.wind(limits.echo - 1)
  assert.deepEqual(ada.play(plan()), first)
  assert.equal(ada.ask('daily', { day }).stage, 'intel')
  // Another heist in that half minute is a run of its own.
  const other = plan([4, 3, 2, 1])
  assert.equal(ada.play(other).kind, 'inside')
  assert.equal(ada.play(other).kind, 'inside')
  assert.equal(ada.play(plan()).kind, 'blind')
  assert.equal(l.record().days[day].runs[ada.id].best, undefined)
  l.wind(limits.echo)
  assert.equal(ada.play(plan()).kind, 'practice')
  // Whoever waits longer than that and sends the same heist has played it twice.
  const bo = l.enroll('Bo')
  bo.play(plan())
  l.wind(limits.echo)
  assert.equal(bo.play(plan()).kind, 'inside')
})

test('a client that says which run it hands in may ask again however late', () => {
  const l = league()
  const [ada, bo] = ['Ada', 'Bo'].map(l.enroll)
  const hand = (kind, actions, on = day) => ada.ask('submit', { day: on, kind, actions })
  const other = plan([4, 3, 2, 1])
  assert.throws(() => hand('inside', plan()), code('sealed', 403))
  const first = hand('blind', plan())
  assert.equal(first.kind, 'blind')
  l.wind(10 * limits.echo)
  assert.deepEqual(hand('blind', plan()), first)
  assert.equal(ada.ask('daily', { day }).stage, 'intel', 'the inside job is still to come')
  assert.throws(() => hand('blind', other), code('counted'))
  // The same heist under the other name is the second run, and no wait is needed to say so.
  const second = hand('inside', plan())
  assert.deepEqual(second, { ...first, kind: 'inside' })
  assert.deepEqual([hand('blind', plan()), hand('inside', plan())], [first, second])
  assert.throws(() => hand('inside', other), { message: 'Your inside job is in already.' })
  assert.equal(ada.ask('daily', { day }).best, undefined, 'and nothing was taken for practice')
  for (const kind of ['practice', 'intel', '', null, 7, ['blind']])
    assert.throws(() => hand(kind, other), code('invalid'), String(kind))

  // A run may be counted as its day closes, and the answer lost.
  const close = (today + 1) * dayLong + 12 * hour
  l.set(close - 2000)
  const late = bo.play(plan())
  l.set(close + 1000)
  assert.deepEqual(bo.play(plan()), late)
  l.wind(limits.echo)
  for (const who of [ada, bo]) assert.throws(() => who.play(plan()), { message: 'That day is over.' })
  assert.deepEqual(bo.ask('submit', { day, kind: 'blind', actions: plan() }), late)
  for (const actions of [other, plan().slice(0, 2)])
    assert.throws(() => bo.ask('submit', { day, kind: 'inside', actions }), { message: 'That day is over.' })
})

test('a run under way is kept from its first input, and nobody can start it over', () => {
  const l = league()
  const [ada, bo] = ['Ada', 'Bo'].map(l.enroll)
  const crew = l.crew('Owls', ada, bo)
  const { seed, par } = ada.ask('daily', { day })
  const go = (kind, actions) => ada.ask('play', { day, kind, actions })
  const [run, other] = [plan(), plan([4, 3, 2, 1])]
  assert.deepEqual(go('blind', []), { kind: 'blind', playing: [] })
  assert.equal(ada.ask('daily', { day }).playing, undefined, 'looking is not playing')
  for (let i = 1; i < run.length; i++)
    assert.deepEqual(go('blind', run.slice(0, i)), { kind: 'blind', playing: run.slice(0, i) })
  // The page is closed on a bad start. The run is where it was, on this server and on the next.
  l.reopen()
  const daily = ada.ask('daily', { day })
  assert.deepEqual([daily.stage, daily.playing], ['blind', run.slice(0, -1)])
  const before = JSON.stringify(l.record())
  for (const op of ['play', 'submit'])
    for (const actions of [other, [...run.slice(0, 3), ...other.slice(3)]])
      assert.throws(() => ada.ask(op, { day, kind: 'blind', actions }), code('diverged'), op)
  assert.throws(() => ada.play(other), code('diverged'), 'nor does it help to leave out which run it is')
  assert.throws(() => go('blind', [...run.slice(0, -1), { type: 'spin' }]), code('illegal'))
  assert.throws(() => go('inside', run.slice(0, 1)), code('sealed', 403))
  assert.throws(
    () => ada.ask('play', { day, actions: run }),
    code('invalid'),
    'a run is played under its name',
  )
  // Another tab that has fallen behind is told how far the run has got.
  assert.deepEqual(go('blind', run.slice(0, 2)), { kind: 'blind', playing: run.slice(0, -1) })
  assert.equal(JSON.stringify(l.record()), before, 'none of which changed it')
  // It is nobody else's business until it is done.
  const seen = ['table', 'week'].map((op) => bo.ask(op, { day, crew }))
  assert.equal(row(seen[0], ada).blind, false)
  assert.ok(!JSON.stringify(seen).includes('drop'))

  const score = replay(seed, run)
  assert.deepEqual(go('blind', run), { kind: 'blind', score, par })
  assert.deepEqual(go('blind', run), { kind: 'blind', score, par }, 'and its answer can be lost too')
  assert.throws(() => go('blind', other.slice(0, 1)), code('counted'))
  assert.equal(ada.ask('daily', { day }).playing, undefined)
  assert.deepEqual(Object.keys(l.record().days[day].runs[ada.id]), ['blind'])
  // The inside job is a run of its own, and `submit` can finish what `play` began.
  go('inside', other.slice(0, 1))
  assert.equal(ada.play(other).kind, 'inside')
  assert.throws(() => go('inside', run.slice(0, 1)), code('counted'))
  l.wind(limits.echo)
  assert.equal(ada.play(run).kind, 'practice', 'and practice may start over as often as it likes')

  // A vault somebody is in is not dealt again under them, and a run the rules can no longer read is let go.
  bo.ask('play', { day, kind: 'blind', actions: run.slice(0, 2) })
  const next = dayName(today + 1)
  bo.ask('play', { day: next, kind: 'blind', actions: run.slice(0, 2) })
  l.rewrite((record) => (record.days[next].par = 7))
  l.reopen()
  assert.equal(bo.ask('daily', { day: next }).par, 7)
  l.rewrite((record) => (record.version = 'pb2'))
  l.reopen()
  assert.equal(bo.ask('daily', { day }).playing, undefined)
  const fresh = bo.ask('daily', { day: next })
  assert.deepEqual([fresh.playing, fresh.par], [undefined, parOf(fresh.seed, null)])
})

test('a table is sealed until the asker has played blind, and so is the intel', () => {
  const l = league()
  const [ada, bo, cy, eve] = ['Ada', 'Bo', 'Cy', 'Eve'].map(l.enroll)
  const crew = l.crew('Owls', ada, bo, cy)
  const { seed, par } = ada.ask('daily', { day })
  const runs = [plan(), plan([4, 3, 2, 1], -1), plan([2, 2, 2, 2], 1, 1), plan([0, 4, 0, 4])]
  const [a, b, b2, c] = runs.map((actions) => replay(seed, actions))
  ada.play(runs[0])
  bo.play(runs[1])
  bo.play(runs[2])

  const sealed = cy.ask('table', { day, crew })
  assert.deepEqual(sealed, {
    day,
    crew: { code: crew, name: 'Owls' },
    sealed: true,
    par,
    crack: crackOf(seed, null)[2],
    rows: [
      { id: ada.id, name: 'Ada', you: false, standin: false, blind: true, inside: false, scout: 0 },
      { id: bo.id, name: 'Bo', you: false, standin: false, blind: true, inside: true, scout: 0 },
      { id: cy.id, name: 'Cy', you: true, standin: false, blind: false, inside: false, scout: 0 },
    ],
  })
  assert.throws(() => cy.ask('intel', { day, crew }), code('sealed', 403))
  // Their own practice in another crew, or a blind run on another day, opens nothing here.
  assert.throws(() => eve.ask('table', { day, crew }), code('crew', 403))
  assert.throws(() => eve.ask('intel', { day, crew }), code('crew', 403))

  cy.play(runs[3])
  const open = cy.ask('table', { day, crew })
  assert.equal(open.sealed, false)
  assert.deepEqual(
    open.rows.map((r) => [r.name, r.blind, r.inside]),
    [
      ['Ada', a, null],
      ['Bo', b, b2],
      ['Cy', c, null],
    ],
  )
  assert.deepEqual(
    ada.ask('table', { day, crew }).rows.map((r) => r.you),
    [true, false, false],
  )

  const { routes } = cy.ask('intel', { day, crew })
  assert.deepEqual(routes, [
    { id: ada.id, name: 'Ada', kind: 'blind', score: a, actions: runs[0] },
    { id: bo.id, name: 'Bo', kind: 'blind', score: b, actions: runs[1] },
    { id: bo.id, name: 'Bo', kind: 'inside', score: b2, actions: runs[2] },
    { id: cy.id, name: 'Cy', kind: 'blind', score: c, actions: runs[3] },
  ])
  for (const route of routes) assert.equal(replay(seed, route.actions), route.score, 'a client can replay it')
  // Practice is nobody's business, and a member who leaves has still been there.
  l.wind(limits.echo)
  bo.play(runs[0])
  bo.ask('leave', { crew })
  assert.deepEqual(
    cy.ask('intel', { day, crew }).routes.map((r) => [r.name, r.kind, r.gone]),
    [
      ['Ada', 'blind', undefined],
      ['Bo', 'blind', true],
      ['Bo', 'inside', true],
      ['Cy', 'blind', undefined],
    ],
  )
})

test('nobody reads a crew\u2019s routes and is gone without a trace', () => {
  const l = league()
  const [ada, bea, eve, mole] = ['Ada', 'Bea', 'Eve', 'Mole'].map(l.enroll)
  const crew = l.crew('Owls', ada, bea, eve)
  const { seed } = ada.ask('daily', { day })
  const runs = [plan(), plan([4, 3, 2, 1]), plan([2, 2, 2, 2]), plan([3, 3, 3, 3])]
  const [a, b, m, m2] = runs.map((actions) => replay(seed, actions))
  ada.play(runs[0])
  bea.play(runs[1])
  // Mole is Eve again. They join, hand in any run at all, read the routes and are off.
  mole.ask('join', { code: crew })
  mole.play(runs[2])
  const { routes } = mole.ask('intel', { day, crew })
  mole.ask('leave', { crew })
  eve.play(routes[1].actions)

  const names = (rows) => rows.map((r) => [r.name, r.gone])
  const crowd = [
    ['Ada', undefined],
    ['Bea', undefined],
    ['Eve', undefined],
    ['Mole', true],
  ]
  const { rows } = ada.ask('table', { day, crew })
  assert.deepEqual(names(rows), crowd)
  assert.deepEqual(
    rows.map((r) => r.blind),
    [a, b, b, m],
  )
  assert.deepEqual(rows[3], {
    id: mole.id,
    name: 'Mole',
    you: false,
    standin: false,
    gone: true,
    blind: m,
    inside: null,
    scout: 0,
  })
  const week = ada.ask('week', { day, crew })
  assert.deepEqual(names(week.members), crowd)
  assert.deepEqual([week.members[3].played, week.members[3].take], [1, m])
  for (const { rows } of week.days)
    assert.deepEqual(
      rows.map((r) => r.id),
      [ada, bea, eve, mole].map((who) => who.id),
      'every day of the week has a place for them',
    )
  assert.equal(ada.ask('intel', { day, crew }).routes.find((r) => r.name === 'Mole').gone, true)
  // Somebody who has not been in yet is told who has, the leaver included.
  const di = l.enroll('Di')
  di.ask('join', { code: crew })
  const sealed = di.ask('table', { day, crew })
  assert.deepEqual([sealed.sealed, row(sealed, mole).blind, row(sealed, mole).gone], [true, true, true])
  // Their name is all that stays. They are no member, and cannot look in again.
  assert.equal(ada.ask('me').crews[0].size, 4)
  assert.throws(() => mole.ask('table', { day, crew }), code('crew', 403))

  // What they play from then on is no business of this crew, until they sit down again.
  mole.play(runs[3])
  assert.equal(row(ada.ask('table', { day, crew }), mole).inside, null)
  mole.ask('join', { code: crew })
  const back = ada.ask('table', { day, crew })
  assert.deepEqual([back.rows.length, row(back, mole).gone, row(back, mole).inside], [5, undefined, m2])
  assert.deepEqual(
    ada.ask('intel', { day, crew }).routes.map((r) => [r.name, r.kind, r.brought]),
    [
      ['Ada', 'blind', undefined],
      ['Bea', 'blind', undefined],
      ['Mole', 'blind', undefined],
      ['Eve', 'blind', undefined],
      ['Mole', 'inside', true],
    ],
  )
  // A look round without a run leaves nothing behind. It opened no route.
  di.ask('leave', { crew })
  assert.equal(row(ada.ask('table', { day, crew }), di), undefined)
})

test('a counted run cannot be swapped for another by enrolling again', () => {
  const l = league()
  const [ada, eve] = ['Ada', 'Eve'].map(l.enroll)
  const crew = l.crew('Owls', ada, eve)
  ada.play(plan())
  const first = eve.play(plan([4, 3, 2, 1])).score
  eve.ask('leave', { crew })
  const again = l.enroll('Eve')
  again.ask('join', { code: crew })
  const second = again.play(plan([1, 1, 1, 1])).score
  const seen = [
    ['Eve (2)', undefined, second],
    ['Eve', true, first],
  ]
  assert.deepEqual(
    ada
      .ask('table', { day, crew })
      .rows.slice(1)
      .map((r) => [r.name, r.gone, r.blind]),
    seen,
  )
  assert.deepEqual(
    ada
      .ask('week', { day, crew })
      .members.slice(1)
      .map((r) => [r.name, r.gone, r.take]),
    seen,
  )
})

test('two crewmates who go by one name are told apart in every view', () => {
  const l = league()
  // Full-width letters, another case and a letter that draws nothing are all the same name to a reader.
  const crowd = ['Chris', 'chris', '\uff23\uff48\uff52\uff49\uff53', 'Ch\u3164ris'].map(l.enroll)
  assert.deepEqual(
    crowd.map((who) => who.name),
    ['Chris', 'chris', 'Chris', 'Chris'],
  )
  for (const blank of ['\u3164', '\uffa0\u115f', '\u200b', '\u2060 \u3164'])
    assert.throws(() => l.enroll(blank), code('name'), JSON.stringify(blank))
  const crew = l.crew('Owls', ...crowd)
  const [first, second, , last] = crowd
  const table = (who = second) => who.ask('table', { day, crew }).rows.map((r) => r.name)
  const names = ['Chris', 'chris (2)', 'Chris (3)', 'Chris (4)']
  assert.deepEqual(table(), names)
  for (const who of crowd) who.play(plan())
  assert.deepEqual(
    second.ask('week', { day, crew }).members.map((r) => r.name),
    names,
  )
  assert.deepEqual(
    second.ask('intel', { day, crew }).routes.map((r) => r.name),
    names,
  )
  // The number belongs to the seat in this crew. It is no part of the name, and no name can hold one.
  assert.equal(last.ask('me').name, 'Chris')
  assert.throws(() => l.enroll('Chris (2)'), code('name'))
  const elsewhere = l.crew('Solo', last)
  assert.equal(last.ask('table', { day, crew: elsewhere }).rows[0].name, 'Chris')

  // Nobody can wait for the first one to go and then sit down as them.
  first.ask('leave', { crew })
  second.ask('leave', { crew })
  const late = l.enroll('CHRIS')
  late.ask('join', { code: crew })
  l.reopen()
  assert.deepEqual(table(late), ['Chris (3)', 'Chris (4)', 'CHRIS (5)', 'Chris', 'chris (2)'])
  first.ask('join', { code: crew })
  second.ask('join', { code: crew })
  assert.deepEqual(table(), ['Chris (3)', 'Chris (4)', 'CHRIS (5)', 'Chris', 'chris (2)'], 'as they were')
})

test('founding, joining and leaving a crew are saved at once', () => {
  const l = league()
  const [ada, bo] = ['Ada', 'Bo'].map(l.enroll)
  const { code: crew } = ada.ask('crew', { name: 'Owls' })
  l.reopen()
  assert.equal(ada.ask('me').crews[0].size, 1)
  bo.ask('join', { code: crew })
  l.reopen()
  assert.equal(ada.ask('me').crews[0].size, 2)
  bo.ask('leave', { crew })
  l.reopen()
  assert.equal(ada.ask('me').crews[0].size, 1)
})

test('lookouts report after the wait with three shots nobody has shown', () => {
  const l = league()
  const [ada, bo] = ['Ada', 'Bo'].map(l.enroll)
  const crew = l.crew('Owls', ada, bo)
  const { seed } = ada.ask('daily', { day })
  ada.play(plan())
  const at = l.now() + hour
  assert.equal(ada.ask('daily', { day }).lookoutsAt, at)
  assert.deepEqual(ada.ask('intel', { day, crew }).lookouts, { ready: false, at })
  l.wind(hour - 1)
  assert.deepEqual(ada.ask('intel', { day, crew }).lookouts, { ready: false, at })
  l.wind(1)
  const { lookouts, routes } = ada.ask('intel', { day, crew })
  assert.deepEqual(Object.keys(lookouts), ['ready', 'at', 'shots'])
  assert.deepEqual([lookouts.ready, lookouts.at, lookouts.shots.length], [true, at, limits.lookouts])
  const word = (s) => [s.step, s.chute, s.rail, s.nudge].join('/')
  const shown = (list) =>
    list.flatMap((r) =>
      r.actions
        .slice(0, 4)
        .map((a, step) => word({ step, chute: a.lane, rail: a.rail, nudge: a.nudge ?? 0 })),
    )
  for (const shot of lookouts.shots) {
    assert.deepEqual(Object.keys(shot), ['step', 'chute', 'rail', 'nudge'])
    assert.ok(shot.step >= 0 && shot.step < 4 && [0, 1, 2, 3, 4].includes(shot.chute))
    assert.ok([-1, 1].includes(shot.rail) && [-1, 0, 1].includes(shot.nudge))
    // A real shot on today's board: a client simulates it exactly like this.
    assert.equal(typeof shoot(seed, shot.step, shot.chute, shot.rail, shot.nudge).cup, 'number')
    assert.ok(!shown(routes).includes(word(shot)))
  }
  assert.equal(new Set(lookouts.shots.map(word)).size, limits.lookouts)
  assert.deepEqual(ada.ask('intel', { day, crew }).lookouts, lookouts, 'the same three every time')

  // Each player has their own lookouts, and their own wait.
  bo.play(plan([1, 1, 1, 1], -1))
  assert.equal(bo.ask('intel', { day, crew }).lookouts.ready, false)
  l.wind(hour)
  const theirs = bo.ask('intel', { day, crew }).lookouts.shots
  assert.notDeepEqual(theirs.map(word), lookouts.shots.map(word))
  // Once a crewmate has played one of mine, it is intel already, and another takes its place.
  const [first] = lookouts.shots
  const lanes = [0, 1, 2, 3].map((step) => (step === first.step ? first.chute : 4 - step))
  const repeat = lanes.map((lane, step) => ({
    type: 'drop',
    lane,
    rail: step === first.step ? first.rail : -1,
    ...(step === first.step && first.nudge ? { nudge: first.nudge } : {}),
  }))
  bo.play([...repeat, ...plan().slice(4)])
  const next = ada.ask('intel', { day, crew })
  assert.ok(shown(next.routes).includes(word(first)))
  assert.ok(!next.lookouts.shots.map(word).includes(word(first)))
  assert.deepEqual(next.lookouts.shots.slice(0, 2), lookouts.shots.slice(1))
  for (const shot of next.lookouts.shots) assert.ok(!shown(next.routes).includes(word(shot)))

  // Unless the host says otherwise the wait is three hours, and it can be none at all.
  const slow = league({ lookoutWait: undefined })
  const cy = slow.enroll('Cy')
  cy.play(plan())
  assert.equal(cy.ask('daily', { day }).lookoutsAt, slow.now() + 3 * hour)
  const fast = league({ lookoutWait: 0 })
  const di = fast.enroll('Di')
  const alone = fast.crew('Solo', di)
  di.play(plan())
  assert.equal(di.ask('intel', { day, crew: alone }).lookouts.ready, true)
})

test('lookouts keep to the house rules, and repeat a shot only when every shot is shown', () => {
  // A host may bring its own catalogue. This house allows three drops and no nudge at all.
  const house = {
    id: 'test-night',
    name: 'Test Night',
    blurb: 'Three drops and no nudges.',
    drops: 3,
    nudges: 0,
  }
  const l = league({ plain: false, twist: () => house, lookoutWait: 0 })
  const crowd = ['Ada', 'Bo', 'Cy', 'Di', 'Ed'].map(l.enroll)
  const crew = l.crew('Owls', ...crowd)
  const { seed, twist } = crowd[0].ask('daily', { day })
  assert.equal(twist, vault(secret, today).twist)
  const chutes = [0, 1, 2, 3, 4].flatMap((lane) => [-1, 1].map((rail) => ({ type: 'drop', lane, rail })))
  /** A heist that opens with the same chute and rail three times. */
  const run = (i) =>
    stroll(
      [0, 1, 2].reduce((g) => advance(g, chutes[i]), start(seed, undefined, house)),
      dice(i),
    ).actions
  crowd[0].play(run(0))
  const some = crowd[0].ask('intel', { day, crew }).lookouts.shots
  assert.equal(some.length, 3)
  for (const shot of some) {
    assert.ok(shot.step < 3 && shot.nudge === 0, JSON.stringify(shot))
    assert.notDeepEqual([shot.chute, shot.rail], [0, -1])
  }
  // Ten heists show all thirty shots this house allows.
  l.wind(limits.echo)
  crowd[0].play(run(1))
  for (const [i, who] of crowd.slice(1).entries()) {
    who.play(run(2 + 2 * i))
    l.wind(limits.echo)
    who.play(run(3 + 2 * i))
  }
  const { routes, lookouts } = crowd[4].ask('intel', { day, crew })
  assert.equal(
    new Set(routes.flatMap((r) => r.actions.slice(0, 3).map((a, step) => [step, a.lane, a.rail].join())))
      .size,
    30,
  )
  assert.equal(lookouts.shots.length, 3, 'nothing is left unseen, so they bring what there is')
  for (const shot of lookouts.shots) assert.ok(shot.step < 3 && shot.nudge === 0)
})

test('lookouts bring other shots on another day', () => {
  const l = league({ lookoutWait: 0 })
  const ada = l.enroll('Ada')
  const crew = l.crew('Owls', ada)
  const [one, other] = [day, dayName(today + 1)].map((on) => {
    ada.play(plan(), on)
    return ada.ask('intel', { day: on, crew }).lookouts.shots
  })
  assert.notDeepEqual(one, other)
})

test('whoever made a drop first is its scout when a crewmate repeats it inside', () => {
  const l = league()
  const [ada, bo, cy, di] = ['Ada', 'Bo', 'Cy', 'Di'].map(l.enroll)
  const crew = l.crew('Owls', ada, bo, cy, di)
  const pair = l.crew('Pair', ada, cy)
  const marks = (who = ada, at = crew) => who.ask('table', { day, crew: at }).rows.map((r) => r.scout)
  ada.play(plan([0, 1, 2, 3]))
  bo.play(plan([0, 4, 2, 4]))
  cy.play(plan([4, 4, 4, 4], -1))
  assert.deepEqual(marks(), [0, 0, 0, 0], 'a blind run repeats nothing knowingly')

  // Ada was first down chute 0, 2 and 3. Bo was first down chute 4 on the second drop.
  cy.play(plan([0, 4, 2, 3]))
  assert.deepEqual(marks(), [3, 1, 0, 0])
  // Her own drops earn her nothing, and Bo's two earn him two.
  ada.play(plan([0, 4, 2, 4]))
  assert.deepEqual(marks(), [3, 3, 0, 0])
  bo.play(plan([4, 4, 4, 4], -1))
  assert.deepEqual(marks(), [3, 3, 4, 0])
  // The same chutes on other drops, the other rail or a nudge are different shots.
  di.play(plan([1, 0, 3, 2]))
  l.wind(limits.echo)
  di.play(plan([1, 0, 3, 2]))
  assert.deepEqual(marks(), [3, 3, 4, 0])
  const eve = l.enroll('Eve')
  eve.ask('join', { code: crew })
  eve.play(plan([0, 1, 2, 3], -1))
  eve.play(plan([0, 1, 2, 3], 1, 1))
  assert.deepEqual(marks(), [3, 3, 4, 0, 0])
  // A drop first made in an inside job has a scout too.
  const fay = l.enroll('Fay')
  fay.ask('join', { code: crew })
  fay.play(plan([3, 3, 3, 3]))
  fay.play(plan([1, 0, 3, 2]))
  assert.deepEqual(marks(), [3, 3, 4, 4, 0, 0])
  assert.deepEqual(marks(bo), marks(), 'everyone reads the same table')
  // Sealed or not, the marks are there: they say who helped, not what anyone scored.
  const gus = l.enroll('Gus')
  gus.ask('join', { code: crew })
  assert.equal(gus.ask('table', { day, crew }).sealed, true)
  assert.deepEqual(marks(gus), [3, 3, 4, 4, 0, 0, 0])

  // Marks are counted inside a crew. Bo is not in this one, so chute 4 on the
  // second drop was first Cy's, and Ada's repeat of it is his one mark.
  assert.deepEqual(marks(ada, pair), [3, 1])
  // Whoever leaves takes no mark away, neither the ones they earned nor the ones they gave.
  cy.ask('leave', { crew })
  assert.deepEqual(marks(), [3, 3, 4, 0, 0, 0, 4], 'Cy is listed last now')
})

test('a mark once earned stays where it is, whoever comes or goes', () => {
  const l = league()
  const [mabel, otis, mole, zoe] = ['Mabel', 'Otis', 'Mole', 'Zoe'].map(l.enroll)
  // Before any of the crew went in, Mole made the very same drops for themself.
  mole.play(plan())
  const crew = l.crew('Owls', mabel, otis)
  mabel.play(plan())
  otis.play(plan([4, 4, 4, 4], -1))
  // No nudge, spelled out. It is still the drop that Mabel made.
  otis.play(plan().map((a) => (a.type === 'drop' ? { ...a, nudge: 0 } : a)))
  const marks = () => Object.fromEntries(mabel.ask('table', { day, crew }).rows.map((r) => [r.name, r.scout]))
  const week = () =>
    Object.fromEntries(mabel.ask('week', { day, crew }).members.map((r) => [r.name, r.scout]))
  assert.deepEqual(marks(), { Mabel: 4, Otis: 0 })
  mole.ask('join', { code: crew })
  assert.deepEqual(marks(), { Mabel: 4, Otis: 0, Mole: 0 }, 'nobody had seen the newcomer\u2019s route')
  // Zoe made Mabel's drops in an inside job too, and had them from somewhere else.
  zoe.play(plan([1, 1, 1, 1], -1))
  zoe.play(plan())
  zoe.ask('join', { code: crew })
  assert.deepEqual(marks(), { Mabel: 4, Otis: 0, Mole: 0, Zoe: 0 })
  otis.ask('leave', { crew })
  assert.deepEqual(marks(), { Mabel: 4, Mole: 0, Zoe: 0, Otis: 0 })
  assert.deepEqual(week(), marks())
  // From then on a route somebody brought is there to be read, and its own drops have a scout.
  mabel.play(plan([1, 1, 1, 1], -1))
  assert.deepEqual(marks(), { Mabel: 4, Mole: 0, Zoe: 4, Otis: 0 })

  // A day that was over when a friend sat down has their score, and the marks it had.
  const late = l.enroll('Late')
  late.play(plan([0, 1, 2, 4]))
  l.wind(2 * dayLong)
  const before = marks()
  late.ask('join', { code: crew })
  assert.deepEqual(marks(), { Mabel: 4, Mole: 0, Zoe: 4, Late: 0, Otis: 0 })
  assert.equal(typeof row(mabel.ask('table', { day, crew }), late).blind, 'number')
  assert.equal(mabel.ask('intel', { day, crew }).routes.at(-1).name, 'Late')
  late.ask('leave', { crew })
  assert.deepEqual(marks(), before, 'it was never the crew\u2019s, so it goes when they do')
})

test('the week shows seven days, seals only what can still be played and counts the best four', () => {
  const l = league({ at: noon(today - 5) })
  const [ada, bo] = ['Ada', 'Bo'].map(l.enroll)
  const crew = l.crew('Owls', ada, bo)
  const days = Array.from({ length: 7 }, (_, i) => dayName(today - 6 + i))
  const scores = { [ada.id]: {}, [bo.id]: {} }
  const pars = {}
  const cracks = {}
  for (const on of days.slice(1)) {
    l.set(noon(Date.parse(on) / dayLong))
    const { seed, par } = bo.ask('daily', { day: on })
    pars[on] = par
    cracks[on] = crackOf(seed, null)[1]
    // Bo plays every day, and never better than on the day Ada missed.
    const best = Array.from({ length: 12 }, (_, k) => wander(seed, k)).sort(
      (a, b) => replay(seed, b) - replay(seed, a),
    )
    scores[bo.id][on] = bo.play(best[on === days[1] ? 0 : 6], on).score
    if (on !== days[1]) scores[ada.id][on] = ada.play(plan(), on).score
  }
  // On the last day Bo comes back for an inside job down Ada's own chutes.
  const inside = bo.play(plan(), day).score
  const top = (who, on) =>
    on
      .map((d) => scores[who.id][d])
      .sort((a, b) => b - a)
      .slice(0, 4)
  const sum = (list) => list.reduce((a, b) => a + b, 0)

  const week = ada.ask('week', { day, crew })
  assert.deepEqual(Object.keys(week), ['crew', 'days', 'members'])
  assert.deepEqual(week.crew, { code: crew, name: 'Owls' })
  assert.deepEqual(
    week.days.map((d) => d.day),
    days,
  )
  // Nobody was dealt the first day. Ada missed the second. It is over, so there is nothing left to spoil.
  assert.deepEqual(week.days[0], {
    day: days[0],
    sealed: true,
    rows: [
      { id: ada.id, blind: false, inside: false },
      { id: bo.id, blind: false, inside: false },
    ],
  })
  assert.deepEqual(week.days[1], {
    day: days[1],
    sealed: false,
    par: pars[days[1]],
    crack: cracks[days[1]],
    rows: [
      { id: ada.id, blind: null, inside: null },
      { id: bo.id, blind: scores[bo.id][days[1]], inside: null },
    ],
  })
  for (const [i, on] of days.entries())
    if (i > 1)
      assert.deepEqual(week.days[i], {
        day: on,
        sealed: false,
        par: pars[on],
        crack: cracks[on],
        rows: [
          { id: ada.id, blind: scores[ada.id][on], inside: null },
          { id: bo.id, blind: scores[bo.id][on], inside: on === day ? inside : null },
        ],
      })
  const played = days.slice(2)
  const takes = [sum(top(ada, played)), sum(top(bo, days.slice(1)))]
  assert.deepEqual(week.members, [
    { id: ada.id, name: 'Ada', you: true, standin: false, played: 5, scout: 4, take: takes[0] },
    { id: bo.id, name: 'Bo', you: false, standin: false, played: 6, scout: 0, take: takes[1] },
  ])
  // Five days counted and the best four kept: a missed day, or three, costs nothing.
  assert.equal(top(ada, played).length, 4)
  assert.ok(sum(top(ada, played)) < sum(played.map((d) => scores[ada.id][d])))
  // Bo's best score is from the day Ada missed, and they still agree on who leads.
  assert.ok(scores[bo.id][days[1]] >= Math.max(...played.map((d) => scores[bo.id][d])))
  const sums = (who, on = day) => who.ask('week', { day: on, crew }).members.map((m) => m.take)
  assert.deepEqual(sums(bo), takes)
  // A newcomer reads the same sums, less the one day that is still sealed to them.
  const cy = l.enroll('Cy')
  cy.ask('join', { code: crew })
  const fresh = cy.ask('week', { day, crew })
  assert.deepEqual(
    fresh.days.map((d) => d.sealed),
    [true, false, false, false, false, false, true],
  )
  assert.deepEqual(fresh.days[6].rows[0], { id: ada.id, blind: true, inside: false })
  assert.deepEqual(
    fresh.members.map((m) => m.played),
    [5, 6, 0],
    'a sealed day still says who has been in',
  )
  const before = days.slice(1, -1)
  assert.deepEqual(sums(cy), [sum(top(ada, before.slice(1))), sum(top(bo, before)), 0])
  assert.equal(cy.ask('table', { day: days[1], crew }).rows[1].blind, scores[bo.id][days[1]])
  assert.throws(() => cy.ask('intel', { day: days[1], crew }), { message: 'You did not play that day.' })
  // When that day is over too, there is one week for everybody.
  l.wind(dayLong)
  for (const who of [ada, bo, cy]) assert.deepEqual(sums(who), [...takes, 0], who.name)
  l.wind(-dayLong)
  cy.ask('leave', { crew })

  // Any week that has begun can be read. It ends on the day asked for.
  const earlier = ada.ask('week', { day: days[3], crew })
  assert.deepEqual(
    earlier.days.map((d) => d.day),
    Array.from({ length: 7 }, (_, i) => dayName(today - 9 + i)),
  )
  assert.deepEqual(
    earlier.members.map((m) => [m.played, m.scout]),
    [
      [2, 0],
      [3, 0],
    ],
  )
  assert.throws(() => ada.ask('week', { day: dayName(today + 2), crew }), code('day'))
  assert.ok(ada.ask('week', { day: '2020-01-01', crew }).days.every((d) => d.sealed && d.par === undefined))
})

test('the league survives a restart: it loads what it saved', () => {
  const l = league()
  const [ada, bo] = ['Ada', 'Bo'].map(l.enroll)
  const crew = l.crew('Owls', ada, bo)
  const { seed } = ada.ask('daily', { day })
  ada.play(plan())
  bo.play(plan([4, 3, 2, 1]))
  l.wind(limits.echo)
  bo.play(plan())
  l.wind(limits.echo)
  bo.play(wander(seed, 3))
  const views = () => [
    ada.ask('me'),
    bo.ask('me'),
    ada.ask('daily', { day }),
    bo.ask('daily', { day }),
    ada.ask('table', { day, crew }),
    ada.ask('intel', { day, crew }),
    bo.ask('week', { day, crew }),
  ]
  const before = views()
  const saved = JSON.stringify(l.record())
  l.reopen()
  assert.deepEqual(views(), before)
  assert.equal(JSON.stringify(l.record()), saved, 'reading the record changes nothing in it')
  // New players and new runs carry on from where the record stopped.
  const cy = l.enroll('Cy')
  assert.equal(cy.id, bo.id + 1)
  assert.equal(ada.play(plan([2, 2, 2, 2])).kind, 'inside')
  l.reopen()
  assert.equal(ada.ask('daily', { day }).stage, 'done')
  assert.equal(cy.ask('me').name, 'Cy')

  // A file that is something else is not taken for an empty league.
  for (const other of [null, [], {}, { v: 2 }, 'league', 7])
    assert.throws(() => createLeague({ load: () => other }), { message: 'That is not a league record.' })
})

test('half a record is refused before anything is saved over the other half', () => {
  const l = league()
  const ada = l.enroll('Ada')
  const crew = l.crew('Owls', ada)
  ada.play(plan())
  const good = JSON.stringify(l.record())
  const open = (record) => createLeague({ load: () => record, save: () => assert.fail('It was saved.') })
  open(JSON.parse(good))
  // What a hand can do to a file that is still good JSON when it is done.
  const damage = {
    'cut before its days': (r) => delete r.days,
    'no secret': (r) => (r.secret = ''),
    'no version': (r) => delete r.version,
    'no serial': (r) => delete r.serial,
    'a serial left behind': (r) => (r.serial = 0),
    'players in a list': (r) => (r.players = Object.values(r.players)),
    'an empty list of players': (r) => Object.assign(r, { players: [], crews: {}, days: {} }),
    'a player who is null': (r) => (r.players[ada.id] = null),
    'a player under another id': (r) => (r.players = { 2: r.players[ada.id] }),
    'a player without a key': (r) => delete r.players[ada.id].key,
    'a crew under another code': (r) => (r.crews.AAAAAAAAAA = r.crews[crew]),
    'a crew without members': (r) => delete r.crews[crew].members,
    'a member nobody knows': (r) => r.crews[crew].members.push(2),
    'a day that is no date': (r) => (r.days['2026-02-30'] = r.days[day]),
    'a day without a seed': (r) => delete r.days[day].seed,
    'a day without a twist, or none': (r) => delete r.days[day].twist,
    'a day without a par': (r) => (r.days[day].par = null),
    'a day without runs': (r) => delete r.days[day].runs,
    'a run by nobody': (r) => (r.days[day].runs[2] = r.days[day].runs[ada.id]),
    'a run without a score': (r) => delete r.days[day].runs[ada.id].blind.score,
    'a score in words': (r) => (r.days[day].runs[ada.id].best = 'high'),
    'a run without a time': (r) => delete r.days[day].runs[ada.id].blind.at,
    'inputs that are none': (r) => (r.days[day].runs[ada.id].blind.actions = [null]),
    'a run under way without inputs': (r) => (r.days[day].runs[ada.id].log = [{}]),
    'a run at no place in a crew': (r) => (r.days[day].runs[ada.id].blind.crews[crew] = null),
    'a namesake without a number': (r) => (r.crews[crew].numbers = { [ada.id]: 'two' }),
    'house rules the game would refuse': (r) => (r.days[day].rules = { id: 'free-money', cups: [1e9] }),
  }
  for (const [what, spoil] of Object.entries(damage)) {
    const record = JSON.parse(good)
    spoil(record)
    assert.throws(() => open(record), { message: 'That is not a league record.' }, what)
  }
})

test('after a rules change the scores stay and the routes go', () => {
  const l = league()
  const [ada, bo] = ['Ada', 'Bo'].map(l.enroll)
  const crew = l.crew('Owls', ada, bo)
  const blind = ada.play(plan()).score
  bo.play(plan([4, 3, 2, 1]))
  bo.play(plan())
  assert.equal(row(ada.ask('table', { day, crew }), ada).scout, 4)
  l.rewrite((record) => (record.version = 'pb2'))
  l.reopen()
  assert.equal(l.record().version, version)
  // Inputs taken under other rules would replay as another heist, or as none.
  const table = ada.ask('table', { day, crew })
  assert.deepEqual([row(table, ada).blind, row(table, ada).scout, row(table, bo).inside], [blind, 0, blind])
  assert.deepEqual(ada.ask('intel', { day, crew }).routes, [])
  assert.equal(ada.ask('daily', { day }).stage, 'intel')
  assert.equal(ada.play(plan([1, 1, 1, 1])).kind, 'inside')
  assert.deepEqual(
    ada.ask('intel', { day, crew }).routes.map((r) => r.name + ' ' + r.kind),
    ['Ada inside'],
  )
})

test('after a rules change a vault nobody has played is dealt again, par and all', () => {
  const l = league({ plain: false })
  const ada = l.enroll('Ada')
  const [now, next] = [day, dayName(today + 1)].map((on) => ada.ask('daily', { day: on }))
  ada.play(wander(now.seed, 1, now.rules))
  l.rewrite((record) => {
    record.version = 'pb2'
    for (const d of Object.values(record.days)) d.par = 7
  })
  l.reopen()
  assert.equal(ada.ask('daily', { day }).par, 7, 'the par its scores were measured against')
  assert.deepEqual(ada.ask('daily', { day: next.day }), next)
})

test('a day keeps the house rules it was played under, whatever the catalogue says later', () => {
  const dealt = {
    id: 'dead-centre',
    name: 'Dead Centre',
    blurb: 'The middle cup pays 150.',
    cups: [10, 20, 50, 150, 50, 20, 10],
  }
  const cheaper = { ...dealt, blurb: 'The middle cup pays 80.', cups: [10, 20, 50, 80, 50, 20, 10] }
  let catalogue = dealt
  const l = league({ plain: false, twist: () => catalogue })
  const [ada, bo] = ['Ada', 'Bo'].map(l.enroll)
  const crew = l.crew('Owls', ada, bo)
  const [{ seed, twist, par }, next] = [day, dayName(today + 1)].map((on) => ada.ask('daily', { day: on }))
  const run = Array.from({ length: 30 }, (_, k) => wander(seed, k, dealt)).find(
    (actions) => replay(seed, actions, dealt) !== replay(seed, actions, cheaper),
  )
  const score = replay(seed, run, dealt)
  assert.deepEqual(ada.play(run), { kind: 'blind', score, par })

  // Somebody tunes the twist between two starts, and forgets the rules version.
  catalogue = cheaper
  l.reopen()
  assert.deepEqual(bo.play(run), { kind: 'blind', score, par }, 'the same inputs are the same score')
  assert.deepEqual(bo.ask('daily', { day }).rules, dealt, 'and a page is told which rules those are')
  const { routes, rules } = bo.ask('intel', { day, crew })
  for (const route of routes) assert.equal(replay(seed, route.actions, rules), route.score)
  // Tomorrow's was dealt and not played, so it can still have the rules of now.
  const fresh = ada.ask('daily', { day: next.day })
  assert.deepEqual([fresh.seed, fresh.twist, fresh.rules], [next.seed, next.twist, cheaper])
  assert.equal(fresh.par, parOf(next.seed, cheaper))

  // The twist leaves the catalogue. A day that was played under it still is.
  catalogue = undefined
  l.reopen()
  const kept = ada.ask('daily', { day })
  assert.deepEqual([kept.twist, kept.rules, kept.par], [twist, dealt, par])
  const printed = ada.ask('daily', { day: next.day })
  assert.deepEqual([printed.twist, printed.rules], [null, undefined])
  assert.equal(printed.par, parOf(next.seed, null))
})

test('a record from before days kept their rules, and runs their crews, opens as it was', () => {
  const l = league({ plain: false })
  const [ada, bo, cy] = ['Ada', 'Bo', 'Cy'].map(l.enroll)
  const crew = l.crew('Owls', ada, bo)
  const { seed, rules } = ada.ask('daily', { day })
  assert.ok(rules, 'the tests expect a twist today')
  const run = wander(seed, 1, rules)
  ada.play(run)
  bo.play(wander(seed, 2, rules))
  bo.play(run)
  cy.play(run)
  const views = () =>
    ['daily', 'table', 'intel', 'week'].map((op) => ada.ask(op, { day, ...about(op, crew) }))
  const before = views()
  assert.ok(row(before[1], ada).scout >= 3)
  l.rewrite((record) => {
    delete record.days[day].rules
    for (const { blind, inside } of Object.values(record.days[day].runs))
      for (const kept of [blind, inside]) delete kept?.crews
  })
  l.reopen()
  assert.deepEqual(views(), before)
  // Its members were in it when they played, as far as anybody can tell now.
  bo.ask('leave', { crew })
  assert.equal(row(ada.ask('table', { day, crew }), bo).gone, true)
  assert.equal(row(ada.ask('table', { day, crew }), cy), undefined)
  // One whose twist has left the catalogue since was played as printed from then on.
  l.rewrite((record) => {
    delete record.days[day].rules
    record.days[day].twist = 'long-gone'
  })
  l.reopen()
  const lost = ada.ask('daily', { day })
  assert.deepEqual([lost.twist, lost.rules, lost.stage], [null, undefined, 'intel'])
})

test('the routes of a day that is over can still be watched', () => {
  const l = league({ plain: false })
  const ada = l.enroll('Ada')
  const crew = l.crew('Owls', ada)
  const open = ada.ask('daily', { day })
  ada.play(wander(open.seed, 1, open.rules))
  l.wind(2 * dayLong)
  assert.throws(() => ada.ask('daily', { day }), { message: 'That day is over.' })
  const { seed, twist, rules, routes } = ada.ask('intel', { day, crew })
  assert.deepEqual([seed, twist], Object.values(vault(secret, today)))
  assert.deepEqual(rules, twistById(twist))
  assert.equal(replay(seed, routes[0].actions, rules), routes[0].score)
})

test('the record keeps the last 35 days that were played, and no clock sweeps them away', () => {
  const l = league({ at: noon(today - 1) })
  const ada = l.enroll('Ada')
  const crew = l.crew('Owls', ada)
  const { score } = ada.play(plan(), dayName(today - 1))
  const old = l.record().days[dayName(today - 1)]
  // Ada has played every other day for ten weeks. Two more vaults were dealt and never played.
  const names = Array.from({ length: limits.days + 1 }, (_, i) => dayName(today - 2 * (limits.days + 1 - i)))
  const [gone, stays] = [dayName(today - limits.days - 2), dayName(today - limits.days)]
  l.rewrite((record) => {
    record.days = Object.fromEntries(names.map((on) => [on, old]))
    for (const on of [gone, stays]) record.days[on] = { ...old, runs: {} }
  })
  l.reopen()
  l.set(noon(today))
  ada.ask('daily', { day })
  assert.deepEqual(Object.keys(l.record().days).sort(), [...names.slice(1), stays, day].sort())

  // One start with the clock a year ahead deals a vault there. It costs nobody a score.
  l.set(noon(today + 365))
  ada.ask('daily', { day: dayName(today + 365) })
  l.set(noon(today))
  assert.ok(names.slice(1).every((on) => l.record().days[on]))
  assert.equal(ada.ask('table', { day: names[1], crew }).rows[0].blind, score)
  // It takes a day that was played to push the oldest one out.
  ada.play(plan())
  ada.ask('daily', { day: dayName(today + 1) })
  assert.deepEqual(
    [names[1], names[2]].map((on) => on in l.record().days),
    [false, true],
  )
})

test('hostile shapes are refused in words, and pollute nothing', () => {
  const l = league()
  const ada = l.enroll('Ada')
  const crew = l.crew('Owls', ada)
  ada.play(plan())
  const before = JSON.stringify(l.record())
  const ok = { version, op: 'daily', token: ada.token, day }
  const as = (op, body) => ({ version, op, token: ada.token, ...body })
  const evil = JSON.parse(
    '{"__proto__":{"standin":true,"token":"x"},"constructor":{"prototype":{"polluted":1}}}',
  )
  const requests = [
    ...[null, undefined, 0, 7, '', 'hello', true, [], [ok], () => ok, Symbol('x')],
    ...[{}, { op: 'hello' }, { ...ok, version: 'pb2' }, { ...ok, version: [version] }],
    ...['', 'Hello', 'state', 'standin', 'dismiss', 'warm', 'toString'].map((op) => ({ ...ok, op })),
    ...['constructor', '__proto__', 7, null, ['daily'], { op: 'daily' }].map((op) => ({ ...ok, op })),
    // Nothing a request says can name the file, the secret or a seed.
    ...[{ path: '/tmp/x.json' }, { LEAGUE_DATA: '/tmp/x' }, { secret: 'mine' }, { seed: 1 }, { id: 1 }].map(
      (extra) => ({ ...ok, ...extra }),
    ),
    ...[{ crew }, { actions: plan() }, { name: 'Ada' }, { code: crew }, { standin: true }, evil].map(
      (extra) => ({ ...ok, ...extra }),
    ),
    JSON.parse(`{"version":"${version}","op":"hello","__proto__":{"op":"enroll"}}`),
    // What a prototype would lend a request is not in the request.
    Object.create(ok),
    Object.assign(Object.create({ version, op: 'me' }), { token: ada.token }),
    ...[{ toString: () => ada.token }, [ada.token], 7, true].map((token) => ({ ...ok, token })),
    ...[{ toString: () => day }, [day], 20811, true].map((on) => ({ ...ok, day: on })),
    ...[{ toString: () => crew }, [crew], '__proto__', 'constructor', 'CONSTRUCTR', 'HASOWNPROP'].map(
      (other) => as('table', { day, crew: other }),
    ),
    as('join', { code: 'HASOWNPROP' }),
    as('join', { code: { length: 10 } }),
    as('crew', { name: evil }),
    as('crew', { name: '__proto__' }),
    { version, op: 'enroll', name: '__proto__' },
    { version, op: 'enroll', name: { toString: () => 'Ada' } },
    as('submit', { day, actions: [{ type: 'constructor' }] }),
    as('submit', { day, actions: [{ type: 'drop', lane: 0, rail: 1, constructor: 1 }] }),
    as('submit', { day, actions: [evil] }),
    as('submit', { day, actions: { length: 3 } }),
  ]
  for (const data of requests) {
    let error
    try {
      l.doors()(data)
    } catch (thrown) {
      error = thrown
    }
    const what = (JSON.stringify(data) ?? String(data)).slice(0, 80)
    assert.ok(error instanceof LeagueError, 'refused: ' + what)
    // One short sentence for a player, with nothing of the machine in it.
    assert.match(error.message, /^[A-Z][A-Za-z0-9 ,.'–-]{6,70}\.$/, what)
    assert.ok(!/undefined|null|object|function|league\.mjs|secret|\bat\b .*:\d/i.test(error.message), what)
    assert.ok(typeof error.code === 'string' && error.status >= 400 && error.status < 500, what)
  }
  assert.equal(JSON.stringify(l.record()), before, 'and none of it reached the record')
  assert.deepEqual(Object.keys(Object.prototype), [])
  for (const key of ['standin', 'token', 'polluted', 'op', 'crew']) assert.equal({}[key], undefined, key)
  assert.deepEqual(ada.ask('me'), { id: ada.id, name: 'Ada', crews: [{ code: crew, name: 'Owls', size: 1 }] })
})

test('stand-ins are flagged in every view, and one call takes them all away', () => {
  const l = league({ lookoutWait: 0 })
  const ada = l.enroll('Ada')
  const crew = l.crew('Owls', ada)
  const side = l.doors()
  const mabel = side.standin('Mabel')
  assert.deepEqual(Object.keys(mabel), ['id', 'token', 'name'])
  assert.deepEqual(side.standin(' Mabel '), mabel, 'the same name is the same stand-in')
  const otis = side.standin('Otis')
  const as = (who, op, body) => l.call(op, { token: who.token, ...body })
  // From there on they use the front door like anyone else.
  for (const who of [mabel, otis]) as(who, 'join', { code: crew })
  const theirs = as(otis, 'crew', { name: 'Back Room' }).code
  ada.play(plan())
  as(mabel, 'submit', { day, actions: plan([4, 3, 2, 1]) })
  as(mabel, 'submit', { day, actions: plan() })

  assert.deepEqual(as(mabel, 'me'), {
    id: mabel.id,
    name: 'Mabel',
    standin: true,
    crews: [{ code: crew, name: 'Owls', size: 3 }],
  })
  assert.equal(ada.ask('me').standin, undefined)
  const flags = (rows) => rows.map((r) => [r.name, r.standin])
  const cast = [
    ['Ada', false],
    ['Mabel', true],
    ['Otis', true],
  ]
  assert.deepEqual(flags(ada.ask('table', { day, crew }).rows), cast)
  assert.deepEqual(flags(as(otis, 'table', { day, crew }).rows), cast, 'sealed or not')
  assert.deepEqual(flags(ada.ask('week', { day, crew }).members), cast)
  assert.deepEqual(
    ada.ask('intel', { day, crew }).routes.map((r) => [r.name, r.standin]),
    [
      ['Ada', undefined],
      ['Mabel', true],
      ['Mabel', true],
    ],
  )
  assert.equal(l.record().players[mabel.id].standin, true)
  assert.equal(row(ada.ask('table', { day, crew }), ada).scout, 4)
  // No request can make a stand-in, or make a player one.
  for (const op of ['standin', 'dismiss']) assert.throws(() => l.call(op, { name: 'Eve' }), code('invalid'))
  assert.throws(() => side.standin('<b>'), code('name'))

  assert.equal(side.dismiss(), 2)
  assert.equal(side.dismiss(), 0)
  assert.deepEqual(ada.ask('table', { day, crew }).rows, [
    {
      id: ada.id,
      name: 'Ada',
      you: true,
      standin: false,
      blind: replay(vault(secret, today).seed, plan()),
      inside: null,
      scout: 0,
    },
  ])
  assert.deepEqual(
    ada.ask('intel', { day, crew }).routes.map((r) => r.name),
    ['Ada'],
  )
  assert.throws(() => as(mabel, 'me'), code('token', 403))
  assert.throws(() => ada.ask('join', { code: theirs }), code('crew', 404), 'their own crew went with them')
  const record = l.record()
  assert.deepEqual(Object.keys(record.players), [String(ada.id)])
  assert.deepEqual(Object.keys(record.days[day].runs), [String(ada.id)])
  // Asked back, they are new players with nothing to their names.
  assert.notEqual(side.standin('Mabel').id, mabel.id)
})

// ─────────────── over HTTP

async function listen(t, options) {
  const log = []
  const server = await partyServer({ log: (...args) => log.push(args.join(' ')), ...options })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const { port } = server.address()
  return { server, port, log, ...client(port) }
}
function client(port) {
  const raw = (body, headers = {}, method = 'POST', path = '/api/league') =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          port,
          host: '127.0.0.1',
          method,
          path,
          headers: { 'Content-Type': 'application/json', ...headers },
        },
        (res) => {
          const chunks = []
          res.on('data', (c) => chunks.push(c))
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString()
            let data
            try {
              data = JSON.parse(text)
            } catch {
              /* not every answer is JSON */
            }
            resolve({ status: res.statusCode, headers: res.headers, text, data })
          })
        },
      )
      req.on('error', reject)
      req.end(body)
    })
  const post = async (op, body, headers) =>
    (await raw(JSON.stringify({ version, op, ...body }), headers)).data
  return { raw, post }
}

/** As much of a browser as src/league.ts needs: an address, storage, and a
 * fetch that reaches this server. */
function browser(t, port) {
  const kept = new Map()
  const real = ['fetch', 'location', 'localStorage'].map((key) => [
    key,
    Object.getOwnPropertyDescriptor(globalThis, key),
  ])
  const put = (key, value) =>
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true })
  const { fetch } = globalThis
  put('fetch', (path, init) => fetch('http://127.0.0.1:' + port + path, init))
  put('location', { protocol: 'http:' })
  put('localStorage', {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, String(value)),
    removeItem: (key) => void kept.delete(key),
  })
  t.after(() => {
    for (const [key, was] of real)
      if (was) Object.defineProperty(globalThis, key, was)
      else delete globalThis[key]
  })
  return kept
}
const fault = (expected, message) => (error) =>
  error instanceof page.Fault && error.code === expected && (!message || error.message === message)

test('the browser client enrols, forms a crew and trades verified runs', async (t) => {
  const { port, raw, post } = await listen(t, {
    clock: () => noon(today),
    league: { secret, lookoutWait: 0 },
  })
  const kept = browser(t, port)
  assert.deepEqual(await page.ask('hello', {}), { version, day })
  assert.equal(page.identity(), undefined)
  await assert.rejects(page.mine('me', {}), fault('token', 'Join the league first.'))
  const ada = await page.enroll(' Ada ')
  assert.deepEqual(Object.keys(ada), ['id', 'token', 'name'])
  assert.deepEqual(page.identity(), ada)
  assert.deepEqual(JSON.parse(kept.get('pb-league')), ada, 'kept under the one key the game knows')
  const { code: crew } = await page.mine('crew', { name: 'Owls' })
  // Bo is another browser. All that tells them apart here is the token.
  const bo = await page.ask('enroll', { name: 'Bo' })
  const his = (op, body) => page.ask(op, { token: bo.token, ...body })
  assert.deepEqual(await his('join', { code: crew }), { code: crew, name: 'Owls', size: 2 })

  const daily = await page.mine('daily', { day })
  const rules = twistById(daily.twist)
  const run = wander(daily.seed, 1, rules)
  const score = replay(daily.seed, run, rules)
  assert.deepEqual(await page.mine('submit', { day, actions: run }), { kind: 'blind', score, par: daily.par })
  assert.equal((await his('table', { day, crew })).sealed, true)
  await assert.rejects(his('intel', { day, crew }), fault('sealed', 'Play your blind run first.'))
  await his('submit', { day, actions: run })
  const intel = await his('intel', { day, crew })
  assert.deepEqual(intel.routes, [
    { id: ada.id, name: 'Ada', kind: 'blind', score, actions: run },
    { id: bo.id, name: 'Bo', kind: 'blind', score, actions: run },
  ])
  assert.equal(intel.lookouts.shots.length, 3)
  assert.equal((await page.mine('week', { day, crew })).days.at(-1).day, day)
  assert.deepEqual(await his('leave', { crew }), { left: true })
  assert.deepEqual((await page.mine('me', {})).crews, [{ code: crew, name: 'Owls', size: 1 }])
  assert.equal(
    page.today(new Date(2026, 11, 24, 23, 59)),
    '2026-12-24',
    'the date on the player\u2019s own wall',
  )

  // Forgotten or damaged, the browser is nobody. The league has no copy of a token to give back.
  for (const text of ['{"id":1,"name":"Ada"', JSON.stringify({ ...ada, token: 'short' }), 'null', '7']) {
    kept.set('pb-league', text)
    assert.equal(page.identity(), undefined, text)
  }
  page.remember(ada)
  assert.deepEqual(page.identity(), ada)
  page.remember()
  assert.deepEqual([page.identity(), kept.has('pb-league')], [undefined, false])
  // A browser that keeps nothing still knows who it is for as long as the page lives.
  globalThis.localStorage = undefined
  page.remember(ada)
  assert.equal((await page.mine('me', {})).name, 'Ada')
  page.remember()

  // Every way of getting no answer is a code a screen can act on.
  const answers = [
    [() => Promise.reject(new TypeError('fetch failed')), 'offline'],
    [async () => new Response('Bad gateway', { status: 502 }), 'offline'],
    [async () => new Response('<!doctype html>'), 'absent'],
    [async () => new Response('{"ok":true}', { status: 404 }), 'absent'],
  ]
  for (const [answer, expected] of answers) {
    globalThis.fetch = answer
    await assert.rejects(page.ask('hello', {}), fault(expected), expected)
  }
  // A league gone quiet is given eight seconds, and a caller may give up sooner.
  globalThis.fetch = (_, { signal }) =>
    new Promise((_, no) =>
      signal.aborted ? no(signal.reason) : signal.addEventListener('abort', () => no(signal.reason)),
    )
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const quiet = page.ask('hello', {})
  t.mock.timers.tick(7999)
  const stop = new AbortController()
  const dropped = page.ask('hello', {}, stop.signal)
  stop.abort()
  await assert.rejects(dropped, fault('aborted'))
  await assert.rejects(page.ask('hello', {}, stop.signal), fault('aborted'), 'or before asking')
  t.mock.timers.tick(1)
  // By the next turn of the loop it has given up, or it would keep this test waiting for good.
  const patient = new Promise((_, no) => setImmediate(no, Error('Eight seconds were not enough.')))
  await assert.rejects(Promise.race([quiet, patient]), fault('offline', 'The league did not answer.'))
  t.mock.timers.reset()
  globalThis.location.protocol = 'file:'
  await assert.rejects(page.ask('hello', {}), fault('absent'))

  // A refusal is JSON with a code and a status, and says nothing of rooms or boots.
  const refused = await raw(JSON.stringify({ version, op: 'me', token: 'x' }))
  assert.equal(refused.status, 403)
  assert.deepEqual(refused.data, {
    error: 'The league does not know this player. Enrol again.',
    code: 'token',
  })
  assert.equal(refused.headers['cache-control'], 'no-store')
  // The party protocol is still next door, and neither answers for the other.
  const next = (path) => raw(JSON.stringify({ version, op: 'hello' }), {}, 'POST', path)
  assert.equal((await next('/api/party')).data.day, undefined)
  assert.equal((await post('create', { name: 'Ada', rounds: 1 })).error, 'Unknown request.')
  assert.equal((await next('/api/league/')).status, 405)
})

test('the browser client plays a run as it goes, and takes nobody else\u2019s JSON for the league\u2019s', async (t) => {
  const { port } = await listen(t, { clock: () => noon(today), league: { secret, twist: () => undefined } })
  browser(t, port)
  await page.enroll('Ada')
  const run = plan()
  const play = (length) => page.mine('play', { day, kind: 'blind', actions: run.slice(0, length) })
  assert.deepEqual(await play(3), { kind: 'blind', playing: run.slice(0, 3) })
  assert.deepEqual((await page.mine('daily', { day })).playing, run.slice(0, 3))
  const done = await play(run.length)
  assert.deepEqual([done.kind, done.score], ['blind', replay(vault(secret, today).seed, run)])
  assert.deepEqual(await page.mine('submit', { day, kind: 'blind', actions: run }), done)

  // It asks this site only, with its cookies, and lets go of the caller's signal afterwards.
  const { fetch } = globalThis
  const asked = []
  globalThis.fetch = (path, init) => (asked.push([path, init]), fetch(path, init))
  const { signal } = new AbortController()
  await page.mine('me', {}, signal)
  const [[path, { method, credentials, cache }]] = asked
  assert.deepEqual([path, method, credentials, cache], ['/api/league', 'POST', 'same-origin', 'no-store'])
  assert.deepEqual(getEventListeners(signal, 'abort'), [])

  // Something else may answer at this address, and cheerfully.
  const ops = ['hello', 'enroll', 'me', 'crew', 'join', 'leave']
  for (const text of ['{"status":"ok"}', '{}', '[]', 'null', '7', '"day"'])
    for (const op of [...ops, 'daily', 'play', 'submit', 'table', 'intel', 'week']) {
      globalThis.fetch = async () => new Response(text)
      await assert.rejects(page.ask(op, {}), fault('absent', 'No league here.'), op + ' ' + text)
    }
})

test('a browser that will not keep a new player still plays as them', async (t) => {
  const { port } = await listen(t, { league: { secret } })
  const kept = browser(t, port)
  const old = await page.enroll('Old')
  const full = () => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
  }
  const { setItem, removeItem } = localStorage
  localStorage.setItem = full
  const fresh = await page.enroll('New')
  assert.equal(JSON.parse(kept.get('pb-league')).name, 'Old', 'the storage still has the old one')
  assert.deepEqual(page.identity(), fresh)
  assert.equal((await page.mine('me', {})).name, 'New')
  localStorage.removeItem = full
  page.remember()
  assert.equal(page.identity(), undefined, 'and forgetting works as well')
  // Once there is room, storage is right again, and another tab may write to it.
  Object.assign(localStorage, { setItem, removeItem })
  page.remember(fresh)
  assert.deepEqual(page.identity(), fresh)
  kept.set('pb-league', JSON.stringify(old))
  assert.deepEqual(page.identity(), old)
  page.remember()
})

test('the league has the same guards on its door as the party', async (t) => {
  const { port, raw, log } = await listen(t, { hosts: ['party.example'], league: { secret } })
  const hello = JSON.stringify({ version, op: 'hello' })
  assert.equal((await raw(hello)).status, 200)
  assert.equal((await raw(hello, { Origin: 'http://127.0.0.1:' + port })).status, 200)
  assert.equal((await raw(hello, { Host: 'party.example', Origin: 'https://party.example' })).status, 200)
  for (const headers of [
    { Origin: 'https://evil.example' },
    { Origin: 'null' },
    { Origin: 'http://127.0.0.1:1' },
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'Sec-Fetch-Site': 'same-site' },
  ])
    assert.equal((await raw(hello, headers)).status, 403, JSON.stringify(headers))
  for (const Host of ['evil.example', 'evil.example:' + port, 'localhost.evil.example', 'a@b'])
    assert.equal((await raw(hello, { Host })).status, 421, Host)
  assert.equal((await raw(hello, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await raw(hello, { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 415)
  for (const method of ['GET', 'PUT', 'DELETE']) assert.equal((await raw(undefined, {}, method)).status, 405)
  for (const body of ['', '{', 'null', '[]', '"x"', '5', '{"op":"hello"', '\xff\xfe'])
    assert.ok((await raw(body)).status >= 400, body)
  const polluted = await raw(`{"version":"${version}","op":"hello","__proto__":{"a":1}}`)
  assert.equal(polluted.status, 400)
  const big = await raw(JSON.stringify({ version, op: 'hello', pad: 'x'.repeat(9000) }))
  assert.equal(big.status, 413)
  const streamed = await raw('x'.repeat(9000), { 'Transfer-Encoding': 'chunked' })
  assert.equal(streamed.status, 413)
  assert.equal((await raw(hello)).status, 200, 'still answering')
  assert.deepEqual(log, [])
})

test('eager clients are slowed, and new names sooner than the rest', async (t) => {
  const { post } = await listen(t, {
    requests: { burst: 12, perSecond: 0.01 },
    joins: { burst: 2, perSecond: 0.01 },
    league: { secret },
  })
  const ada = await post('enroll', { name: 'Ada' })
  assert.ok(ada.token)
  assert.ok((await post('crew', { token: ada.token, name: 'Owls' })).code)
  for (const [op, body] of [
    ['enroll', { name: 'Bo' }],
    ['crew', { token: ada.token, name: 'More' }],
    ['join', { token: ada.token, code: 'AAAAAAAAAA' }],
  ])
    assert.deepEqual(await post(op, body), { error: 'Too many new names. Wait a moment.', code: 'busy' }, op)
  assert.equal((await post('me', { token: ada.token })).name, 'Ada')
  let answer
  for (let i = 0; i < 12; i++) answer = await post('hello')
  assert.deepEqual(answer, { error: 'Too many requests. Wait a moment.', code: 'busy' })
})

test('sixteen people behind one router sit down as a crew and still get a party room', async (t) => {
  // The clock stands still, so nobody is saved by the seconds it takes.
  const { post, raw } = await listen(t, { clock: () => noon(today), league: { secret } })
  const people = []
  for (let i = 0; i < 16; i++) people.push(await post('enroll', { name: 'P' + i }))
  const { code } = await post('crew', { token: people[0].token, name: 'Owls' })
  for (const [i, { token }] of people.entries())
    if (i) assert.deepEqual(await post('join', { token, code }), { code, name: 'Owls', size: i + 1 })
  const party = async (body) => {
    const answer = await raw(JSON.stringify({ version, ...body }), {}, 'POST', '/api/party')
    assert.equal(answer.status, 200, answer.data.error)
    return answer.data
  }
  const room = await party({ op: 'create', name: 'P0', rounds: 1 })
  for (let i = 1; i < 16; i++) await party({ op: 'join', name: 'P' + i, code: room.code })
})

test('a crash inside the league never leaks its message', async (t) => {
  const boom = () => assert.fail('/secret/path of ' + secret)
  let saves = 0
  const broken = await listen(t, {
    clock: () => noon(today),
    league: { secret, twist: boom, save: () => saves++ > 1 && boom() },
  })
  const ada = await broken.post('enroll', { name: 'Ada' })
  // Dealing the day asks the catalogue, and the next change tries to save.
  for (const body of [
    { op: 'daily', token: ada.token, day },
    { op: 'enroll', name: 'Bo' },
  ]) {
    const failed = await broken.raw(JSON.stringify({ version, ...body }))
    assert.equal(failed.status, 500, body.op)
    assert.deepEqual(failed.data, { error: 'Something went wrong. Try again.', code: 'server' })
  }
  assert.equal(broken.log.length, 2)
  for (const line of broken.log) {
    assert.match(line, /^League request failed: AssertionError/)
    assert.ok(!line.includes('/secret/path') && !line.includes(secret) && !line.includes('Ada'))
  }
  assert.equal((await broken.post('me', { token: ada.token })).name, 'Ada', 'and it still answers')
})

test('a server deals vaults ahead of its players, and one without a league says so', async (t) => {
  const saved = []
  const day0 = noon(today - 1)
  const ahead = await listen(t, {
    clock: () => day0,
    warm: true,
    league: { secret, save: (state) => saved.push(Object.keys(state.days)) },
  })
  // Three boards take a few seconds when this test runs alone on a busy computer.
  for (let i = 0; i < 9000 && saved.at(-1)?.length !== 3; i++) await pause(10)
  assert.deepEqual(saved.at(-1), [dayName(today - 1), day, dayName(today + 1)])
  assert.equal((await ahead.post('hello')).day, dayName(today - 1))
  assert.deepEqual(ahead.log, [])

  // A vault that cannot be dealt is reported and does not take the server along.
  const stuck = await listen(t, {
    clock: () => day0,
    warm: true,
    league: { secret, twist: () => assert.fail('/secret/path') },
  })
  for (let i = 0; i < 500 && !stuck.log.length; i++) await pause(10)
  assert.deepEqual(stuck.log, ['League vault failed: AssertionError'])
  assert.equal((await stuck.post('hello')).day, dayName(today - 1))

  const closed = await listen(t, { league: 'The league is open on another server on this computer.' })
  const answer = await closed.raw(JSON.stringify({ version, op: 'hello' }))
  assert.equal(answer.status, 503)
  assert.deepEqual(answer.data, {
    error: 'The league is open on another server on this computer.',
    code: 'closed',
  })
  const party = await closed.raw(
    JSON.stringify({ version, op: 'create', name: 'Ada', rounds: 1 }),
    {},
    'POST',
    '/api/party',
  )
  assert.equal(party.status, 200, 'rooms need no file')
})

// ─────────────── on disk

async function folder(t) {
  const root = await mkdtemp(join(tmpdir(), 'league-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return root
}

test('the file is written whole, a little later, and only its owner can read it', async (t) => {
  const root = await folder(t)
  const path = join(root, 'deep', 'er', 'league.json')
  const file = fileStore(path, { delay: 30 })
  assert.deepEqual(
    readdirSync(join(root, 'deep', 'er')),
    ['league.json.lock'],
    'the folder is made on demand',
  )
  assert.equal(file.load(), undefined)
  const state = { v: 1, n: 1 }
  file.save(state)
  state.n = 2
  file.save(state)
  assert.ok(!existsSync(path), 'not on every change')
  await pause(120)
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { v: 1, n: 2 }, 'the latest state, once')
  assert.equal(statSync(path).mode & 0o777, 0o600)
  assert.deepEqual(readdirSync(join(root, 'deep', 'er')).sort(), ['league.json', 'league.json.lock'])
  assert.deepEqual(file.load(), { v: 1, n: 2 })
  // Closing writes at once what was still waiting, and lets go of the file.
  state.n = 3
  file.save(state)
  file.close()
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { v: 1, n: 3 })
  assert.deepEqual(readdirSync(join(root, 'deep', 'er')), ['league.json'])
  file.close()

  // A file that cannot be read is never taken for an empty league and written over.
  writeFileSync(path, '{"v":1,')
  const damaged = fileStore(path)
  assert.throws(() => damaged.load(), /cannot be read\. Move it aside/)
  assert.throws(() => createLeague({ load: damaged.load, save: damaged.save }), /cannot be read/)
  damaged.close()
  assert.equal(readFileSync(path, 'utf8'), '{"v":1,')
  // Nor is one that is there and will not open. A folder does that to every user, root too.
  const shut = join(root, 'shut.json')
  mkdirSync(shut)
  const unread = fileStore(shut)
  assert.throws(() => unread.load(), { code: 'EISDIR' })
  unread.close()
})

test('a save that fails harms nothing, and is tried again without waiting for a change', async (t) => {
  const path = join(await folder(t), 'league.json')
  const said = t.mock.method(console, 'error', () => {}).mock
  const file = fileStore(path, { delay: 5, retry: 40 })
  const kept = () => JSON.parse(readFileSync(path, 'utf8'))
  file.save({ v: 1, n: 1 })
  file.flush()
  // A folder where the draft goes stands in for a full disk, whoever runs this test.
  mkdirSync(path + '.draft')
  file.save({ v: 1, n: 2 })
  await pause(160)
  assert.deepEqual(kept(), { v: 1, n: 1 }, 'the old record is whole')
  assert.equal(said.callCount(), 1, 'and the host is told once, not at every try')
  assert.match(said.calls[0].arguments.join(' '), /^The league was not saved: EISDIR/)
  rmSync(path + '.draft', { recursive: true })
  for (let i = 0; i < 200 && kept().n === 1; i++) await pause(10)
  assert.deepEqual(kept(), { v: 1, n: 2 }, 'nobody had to change anything')
  assert.equal(said.callCount(), 2, 'and the host hears that it is safe again')
  // What cannot be written at all must not cost what was.
  file.save({ v: 1, n: 3n })
  assert.throws(() => file.flush(), /BigInt/)
  assert.deepEqual(kept(), { v: 1, n: 2 })
  file.save({ v: 1, n: 4 })
  file.close()
  assert.deepEqual(kept(), { v: 1, n: 4 })
})

test('one process owns the league file at a time', async (t) => {
  const path = join(await folder(t), 'league.json')
  const first = fileStore(path)
  assert.throws(
    () => fileStore(path),
    (error) => error instanceof Taken,
  )
  first.close()
  // Another server that is running keeps it. Its message says which one to
  // stop, and what to delete if that number is somebody else's by now.
  writeFileSync(path + '.lock', String(process.ppid))
  assert.throws(
    () => fileStore(path),
    (error) =>
      error instanceof Taken &&
      error.message.includes('process ' + process.ppid) &&
      error.message.endsWith('delete ' + path + '.lock.'),
  )
  assert.equal(readFileSync(path + '.lock', 'utf8'), String(process.ppid), 'and its lock is left alone')
  // So does one that belongs to somebody else, which may be seen and not signalled.
  writeFileSync(path + '.lock', '1')
  assert.throws(
    () => fileStore(path),
    (error) => error instanceof Taken,
  )
  // One that crashed left its lock behind, and the next server takes over.
  for (const stale of ['999999999', 'not a pid', '', '-1']) {
    writeFileSync(path + '.lock', stale)
    const next = fileStore(path)
    assert.equal(readFileSync(path + '.lock', 'utf8'), String(process.pid))
    next.close()
  }
})

test('where the league is kept and how long lookouts take come from the environment only', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  assert.equal(leaguePath({}), join(root, 'data.nosync', 'league.json'))
  assert.equal(leaguePath({ LEAGUE_DATA: '' }), join(root, 'data.nosync', 'league.json'))
  assert.equal(leaguePath({ LEAGUE_DATA: '/somewhere/else.json' }), '/somewhere/else.json')
  assert.match(readFileSync(join(root, '.gitignore'), 'utf8'), /^\*\.nosync$/m, 'and git never sees it')
  assert.equal(lookoutWait({}), undefined)
  assert.equal(lookoutWait({ LEAGUE_LOOKOUT_MINUTES: '' }), undefined)
  assert.equal(lookoutWait({ LEAGUE_LOOKOUT_MINUTES: '0' }), 0)
  assert.equal(lookoutWait({ LEAGUE_LOOKOUT_MINUTES: '180' }), 3 * hour)
  assert.equal(lookoutWait({ LEAGUE_LOOKOUT_MINUTES: '0.5' }), 30 * 1000)
  for (const bad of ['-1', 'soon', '1e9', 'NaN', 'Infinity'])
    assert.throws(() => lookoutWait({ LEAGUE_LOOKOUT_MINUTES: bad }), /LEAGUE_LOOKOUT_MINUTES/, bad)

  // Nothing a request says moves the file: whatever is sent, one file and its lock are all there is.
  const dir = await folder(t)
  const file = fileStore(join(dir, 'league.json'), { delay: 0 })
  const { post, raw } = await listen(t, { league: { load: file.load, save: file.save } })
  const ada = await post('enroll', { name: 'Ada' })
  for (const extra of [
    { path: join(dir, 'x.json') },
    { LEAGUE_DATA: join(dir, 'y.json') },
    { file: '../z.json' },
  ])
    assert.equal((await post('me', { token: ada.token, ...extra })).error, 'Unknown field.')
  for (const name of ['../../etc/passwd', join(dir, 'crew.json'), '..', 'a/b'])
    assert.equal((await post('crew', { token: ada.token, name })).code, 'name', name)
  await raw(
    JSON.stringify({ version, op: 'hello' }),
    {},
    'POST',
    '/api/league?path=' + encodeURIComponent(join(dir, 'q.json')),
  )
  await pause(50)
  assert.deepEqual(readdirSync(dir).sort(), ['league.json', 'league.json.lock'])
  file.close()
  const text = readFileSync(join(dir, 'league.json'), 'utf8')
  assert.ok(
    text.includes(sha(ada.token)) && !text.includes(ada.token),
    'a hash of the token, never the token',
  )
  assert.match(JSON.parse(text).secret, /^[0-9a-f]{64}$/, 'and the secret made on first run')
})

/** The local server as `npm run party` starts it, on a port of its own. */
async function command(t, env) {
  const child = spawn(
    process.execPath,
    ['--import', 'tsx', fileURLToPath(new URL('./party.mjs', import.meta.url)), '--port', '0'],
    { env: { ...process.env, HOST: '127.0.0.1', ...env } },
  )
  t.after(() => child.kill('SIGKILL'))
  const said = { out: '', err: '' }
  child.stderr.on('data', (chunk) => (said.err += chunk))
  const port = await new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk) => {
      const url = /http:\/\/127\.0\.0\.1:(\d+)/.exec((said.out += chunk))
      if (url) resolve(Number(url[1]))
    })
    child.on('exit', () => reject(Error('The party server stopped: ' + said.err)))
  })
  const stop = (signal) =>
    new Promise((resolve) => {
      child.once('exit', resolve)
      child.kill(signal)
    })
  return { ...client(port), said, stop }
}

test('npm run party keeps the league in LEAGUE_DATA across a restart', async (t) => {
  const dir = await folder(t)
  const path = join(dir, 'kept', 'league.json')
  const serve = () => command(t, { LEAGUE_DATA: path, LEAGUE_LOOKOUT_MINUTES: '0', PARTY_DIST: dir })
  const read = () => JSON.parse(readFileSync(path, 'utf8'))
  const first = await serve()
  // It deals the vaults ahead by itself, before anybody has asked for one.
  for (let i = 0; i < 3000 && !(existsSync(path) && Object.keys(read().days).length); i++) await pause(10)
  assert.ok(Object.keys(read().days).length)
  const on = (await first.post('hello')).day
  const ada = await first.post('enroll', { name: 'Ada' })
  const { code: crew } = await first.post('crew', { token: ada.token, name: 'Owls' })
  const daily = await first.post('daily', { token: ada.token, day: on })
  const run = wander(daily.seed, 1, daily.twist ? twistById(daily.twist) : null)
  const { score } = await first.post('submit', { token: ada.token, day: on, actions: run })
  assert.match(first.said.out, new RegExp('The league is kept in ' + path.replace(/[.\\]/g, '\\$&')))

  // A second server on the same file would write over the first, so it runs without a league.
  const second = await serve()
  assert.deepEqual(await second.post('hello'), {
    error: 'The league is open on another server on this computer.',
    code: 'closed',
  })
  assert.match(second.said.err, /is open in another server \(process \d+\)\. Stop that one first/)
  assert.ok(!second.said.out.includes('The league is kept in'))
  await second.stop()
  assert.ok(existsSync(path + '.lock'), 'and the first keeps its lock')

  // Stopped with Ctrl+C, it writes what it has and lets go of the file.
  await first.stop('SIGINT')
  assert.deepEqual(readdirSync(join(dir, 'kept')), ['league.json'])
  const record = read()
  assert.equal(record.days[on].runs[ada.id].blind.score, score)
  assert.equal(statSync(path).mode & 0o777, 0o600)

  const again = await serve()
  assert.deepEqual(await again.post('me', { token: ada.token }), {
    id: ada.id,
    name: 'Ada',
    crews: [{ code: crew, name: 'Owls', size: 1 }],
  })
  const back = await again.post('daily', { token: ada.token, day: on })
  assert.deepEqual(
    [back.seed, back.twist, back.par, back.stage, back.blind],
    [daily.seed, daily.twist, daily.par, 'intel', score],
  )
  const intel = await again.post('intel', { token: ada.token, day: on, crew })
  assert.deepEqual(intel.routes, [{ id: ada.id, name: 'Ada', kind: 'blind', score, actions: run }])
  assert.equal(intel.lookouts.ready, true, 'LEAGUE_LOOKOUT_MINUTES=0 means at once')
  // So it does when it is told to stop, or its window is closed, right after a change.
  await again.post('enroll', { name: 'Bo' })
  await again.stop('SIGTERM')
  const last = await serve()
  await last.post('enroll', { name: 'Cy' })
  await last.stop('SIGHUP')
  assert.deepEqual(readdirSync(join(dir, 'kept')), ['league.json'])
  assert.deepEqual(
    Object.values(read().players).map((p) => p.name),
    ['Ada', 'Bo', 'Cy'],
  )
})

test('a league file that cannot be used costs the league and never the party', async (t) => {
  const dir = await folder(t)
  const kept = {
    'cut.json': '{"v":1,"version":"pb3","sec',
    'other.json': '{}',
    'half.json': `{"v":1,"version":"${version}","secret":"s","serial":1,"players":{},"crews":{}}`,
  }
  for (const [name, text] of Object.entries(kept)) writeFileSync(join(dir, name), text)
  // A path through a file can be neither made nor read, whoever starts the server.
  const paths = [...Object.keys(kept), join('cut.json', 'league.json')].map((name) => join(dir, name))
  await Promise.all(
    paths.map(async (path) => {
      const server = await command(t, { LEAGUE_DATA: path, PARTY_DIST: dir })
      assert.deepEqual(await server.post('hello'), {
        error: 'This server could not open its league file.',
        code: 'closed',
      })
      const room = JSON.stringify({ version, op: 'create', name: 'Ada', rounds: 1 })
      assert.equal((await server.raw(room, {}, 'POST', '/api/party')).status, 200, 'rooms need no file')
      assert.ok(!server.said.out.includes('The league is kept in'))
      // One line for the host, with the file in it and what became of the league.
      assert.match(server.said.err, /^The league file .+ cannot be .+ This server runs without a league\.\n$/)
      assert.ok(server.said.err.includes(path), server.said.err)
      assert.ok(!existsSync(path + '.lock'), 'and the file is free to be mended')
      await server.stop()
    }),
  )
  assert.deepEqual(readdirSync(dir).sort(), Object.keys(kept).sort(), 'no lock is left behind')
  for (const [name, text] of Object.entries(kept)) assert.equal(readFileSync(join(dir, name), 'utf8'), text)
  // A setting nobody can read is a slip at the keyboard, so that one stops the server and says why.
  await assert.rejects(
    command(t, { LEAGUE_DATA: join(dir, 'new.json'), LEAGUE_LOOKOUT_MINUTES: 'soon' }),
    /The party server stopped: LEAGUE_LOOKOUT_MINUTES is a number of minutes[^\n]+\n$/,
  )
})

test('npm run standins seats a flagged crew, plays its days and takes it away again', async (t) => {
  const path = join(await folder(t), 'league.json')
  // A league that exists already, with a secret the test knows. These days are
  // long over: a plain one, whatever the catalogue holds, and the day before it.
  writeFileSync(path, JSON.stringify({ v: 1, version, secret, serial: 0, players: {}, crews: {}, days: {} }))
  let n = Date.parse('2025-01-02') / dayLong
  while (vault(secret, n).twist) n++
  const days = [n - 1, n].map(dayName)
  const script = fileURLToPath(new URL('../scripts/standins.ts', import.meta.url))
  const run = (...args) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, ['--import', 'tsx', script, ...args], {
        env: { ...process.env, LEAGUE_DATA: path },
      })
      let out = ''
      for (const pipe of [child.stdout, child.stderr]) pipe.on('data', (chunk) => (out += chunk))
      child.on('exit', (status) => resolve({ status, out }))
    })
  const played = await run('--day', days[1], '--days', '2')
  assert.equal(played.status, 0, played.out)
  const crew = /^Crew Night Shift, code ([A-HJ-NP-Z2-9]{10})\./m.exec(played.out)?.[1]
  assert.ok(crew, played.out)
  for (const word of [...days, 'Newcomer', 'Regular', 'Sharp', 'scout', 'day off'])
    assert.ok(played.out.includes(word), word + ' in:\n' + played.out)
  const text = readFileSync(path, 'utf8')
  const record = JSON.parse(text)
  assert.deepEqual(
    Object.values(record.players).map((p) => [p.name, p.standin]),
    ['Mabel', 'Otis', 'Pearl', 'Gus', 'Dot', 'Lefty'].map((name) => [name, true]),
  )
  assert.deepEqual(Object.values(record.crews), [
    { code: crew, name: 'Night Shift', members: [1, 2, 3, 4, 5, 6] },
  ])
  assert.deepEqual(Object.keys(record.days), days)
  assert.deepEqual(readdirSync(join(path, '..')), ['league.json'], 'and the file is let go')

  // Read back through the league, it is a crew with routes, inside jobs and scouts.
  const l = createLeague({ now: () => Date.parse(days[1]) + 12 * hour, load: () => record })
  const { token } = l.standin('Pearl')
  let marks = 0
  for (const on of days) {
    const table = l({ version, op: 'table', token, day: on, crew })
    assert.ok(!table.sealed && table.rows.every((r) => r.standin), on)
    assert.ok(table.rows.filter((r) => r.blind !== null).length >= 4, on)
    marks += table.rows.reduce((sum, r) => sum + r.scout, 0)
    const { routes } = l({ version, op: 'intel', token, day: on, crew })
    assert.ok(routes.filter((r) => r.kind === 'inside').length >= 2 && routes.every((r) => r.standin), on)
    // With no house rules in the way, an inside job is made only of drops the crew had shown.
    if (record.days[on].twist) continue
    for (const [i, route] of routes.entries())
      for (const [step, drop] of route.actions.slice(0, 4).entries())
        assert.ok(
          route.kind === 'blind' ||
            routes.slice(0, i).some((r) => JSON.stringify(r.actions[step]) === JSON.stringify(drop)),
          route.name + ' on drop ' + step,
        )
  }
  assert.deepEqual(
    days.map((on) => record.days[on].twist),
    [vault(secret, n - 1).twist, null],
  )
  assert.ok(marks > 0, 'somebody was the scout')

  // Run again, it finds everybody at the table and nothing left to play.
  assert.equal((await run('--day', days[1], '--days', '2')).status, 0)
  assert.equal(readFileSync(path, 'utf8'), text)
  // While a server has the league open, the script leaves it alone and says why.
  writeFileSync(path + '.lock', String(process.pid))
  const shut = await run('--remove')
  assert.equal(shut.status, 1)
  assert.match(shut.out, /is open in another server \(process \d+\)\. Stop that one first/)
  rmSync(path + '.lock')
  const gone = await run('--remove')
  assert.match(gone.out, /^6 stand-ins taken off the record\.$/m)
  const after = JSON.parse(readFileSync(path, 'utf8'))
  assert.deepEqual([after.players, after.crews], [{}, {}])
  assert.deepEqual(
    Object.values(after.days).map((d) => d.runs),
    [{}, {}],
  )
})

/** The stand-ins script at a given time, on a file of its own. It looks its
 * shots up, so four weeks of boards take it a second or two. */
async function script(t, at) {
  const dir = await folder(t)
  const path = join(dir, 'league.json')
  const from = (file) => JSON.stringify(new URL(file, import.meta.url).href)
  const setup = join(dir, 'setup.mjs')
  writeFileSync(
    setup,
    `import ${from('../src/physics.ts')}
     import { supply } from ${from('../src/shot.ts')}
     import { reader } from ${from('../worker/shots.ts')}
     import table from ${from('../worker/shots.json')}
     supply(reader(table.shots))
     Date.now = () => ${at}`,
  )
  const file = fileURLToPath(new URL('../scripts/standins.ts', import.meta.url))
  const run = (...args) =>
    new Promise((resolve) => {
      const child = spawn(process.execPath, ['--import', 'tsx', '--import', setup, file, ...args], {
        env: { ...process.env, LEAGUE_DATA: path },
      })
      let out = ''
      for (const pipe of [child.stdout, child.stderr]) pipe.on('data', (chunk) => (out += chunk))
      child.on('exit', (status) => resolve({ status, out }))
    })
  /** What the server does to the file while the script is not running. */
  const serve = (work) => {
    let record = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined
    const l = createLeague({ now: () => at, secret, load: () => record, save: (state) => (record = state) })
    const answer = work((op, body) => l({ version, op, ...body }))
    writeFileSync(path, JSON.stringify(record))
    return answer
  }
  return { path, run, serve }
}

test('stand-ins play today in the crew they are given, and latecomers wait for a real player', async (t) => {
  const at = noon(today) + 90 * 60 * 1000
  const { path, run, serve } = await script(t, at)
  const { token, code } = serve((ask) => {
    const { token } = ask('enroll', { name: 'Ada' })
    return { token, ...ask('crew', { token, name: 'Owls' }) }
  })
  const table = () => serve((ask) => ask('table', { token, day, crew: code }))
  const inside = () =>
    table()
      .rows.filter((r) => r.inside)
      .map((r) => r.name)
  const first = await run('--day', day, '--crew', code)
  assert.equal(first.status, 0, first.out)
  assert.ok(first.out.startsWith(`Crew Owls, code ${code}.`), first.out)
  assert.match(first.out, /^Gus and Dot will play the inside job once a real player has made a blind run\./m)
  assert.deepEqual(
    table().rows.map((r) => [r.name, r.blind]),
    // Mabel has this day off.
    [
      ['Ada', false],
      ['Mabel', false],
      ...['Otis', 'Pearl', 'Gus', 'Dot', 'Lefty'].map((name) => [name, true]),
    ],
  )
  assert.deepEqual(inside(), ['Otis'])
  const { crews, days } = JSON.parse(readFileSync(path, 'utf8'))
  assert.deepEqual(Object.keys(crews), [code], 'and founded no crew of their own')
  for (const { blind } of Object.values(days[day].runs)) assert.equal(blind.at, at, 'played now, not at noon')

  serve((ask) => {
    const { seed, rules } = ask('daily', { token, day })
    ask('submit', { token, day, kind: 'blind', actions: wander(seed, 1, rules) })
  })
  const second = await run('--day', day, '--crew', code)
  assert.ok(second.status === 0 && !second.out.includes('once a real player'), second.out)
  assert.deepEqual(inside(), ['Otis', 'Gus', 'Dot'])

  // A slip at the keyboard changes nothing.
  const before = readFileSync(path, 'utf8')
  const slips = [
    [['--day', dayName(today + 2)], 'That day has not begun anywhere yet.'],
    [['--day', '2026-02-30'], 'Write the day as YYYY-MM-DD.'],
    [['--days', '29'], 'Use --days with a number from 1 to 28.'],
    [['--dya', day], 'Use --day YYYY-MM-DD, --days N, --crew CODE or --remove.'],
  ]
  for (const [args, says] of slips) {
    const slip = await run(...args)
    assert.ok(slip.status === 1 && slip.out.startsWith(says), args.join(' ') + ': ' + slip.out)
  }
  assert.equal(readFileSync(path, 'utf8'), before)
})

test('over four weeks the sharper stand-ins bring home more', async (t) => {
  const { path, run } = await script(t, noon(today))
  const played = await run('--day', '2025-02-28', '--days', '28')
  assert.equal(played.status, 0, played.out)
  const { players, days } = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(Object.keys(days).length, 28)
  const mean = (...names) => {
    const ids = Object.values(players)
      .filter((p) => names.includes(p.name))
      .map((p) => p.id)
    const scores = Object.values(days).flatMap(({ runs }) =>
      ids.map((id) => runs[id]?.blind.score ?? []).flat(),
    )
    return scores.reduce((sum, n) => sum + n, 0) / scores.length
  }
  const [newcomers, regulars, sharps] = [mean('Pearl', 'Lefty'), mean('Otis', 'Gus'), mean('Mabel', 'Dot')]
  assert.ok(newcomers < regulars && regulars < sharps, [newcomers, regulars, sharps].join())
})
