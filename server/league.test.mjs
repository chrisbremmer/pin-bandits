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
import { createLeague, LeagueError, limits, openDays, vault } from './league.mjs'
import { PartyError } from './lobby.mjs'
import { partyServer } from './party.mjs'
import { fileStore, leaguePath, Taken } from './store.mjs'
import * as page from '../src/league.ts'
import { initPhysics, shoot } from '../src/physics.ts'
import { supply } from '../src/shot.ts'
import { version } from '../src/challenge.ts'
import { checkTwist } from '../src/games/twist.ts'
import { dice, stroll } from '../src/moves.ts'
import { copied, lockOf, measure, shotAt, shots } from '../src/odds.ts'
import { advance, start } from '../src/rules.ts'
import { reader } from '../worker/shots.ts'
import table from '../worker/shots.json'
import { goodSecret } from './demo.mjs'
import found from './locks.json' with { type: 'json' }

await initPhysics()
// The table of shots is the physics, as the venue tests prove, and takes no time.
supply(reader(table.shots))

const hour = 60 * 60 * 1000
const dayLong = 24 * hour
// One of many whose nights suit the tests: today's has no second rule, so any shot may be
// thrown first, and the nights around it open on whichever ball a test asks for.
const secret = 'league-test 14'
const dayName = (n) => new Date(n * dayLong).toISOString().slice(0, 10)
// A Monday without a house rule, on which a lock can be opened with two balls or more.
const today = Date.parse('2026-12-28') / dayLong
const day = dayName(today)
const noon = (n) => n * dayLong + 12 * hour
const sha = (text) => createHash('sha256').update(text).digest('hex')
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Balls as inputs, each a place in the list of shots. */
const throwing = (...list) => list.map((shot) => ({ type: 'drop', ...shots[shot] }))
/** Balls 3 and 4. A look that is handed in whole has to say so. */
const latter = (balls) => Object.defineProperty(balls, 'from', { value: 2 })
/** A look at any two shots the house allows, and a different one for every `k`. Where ball 1
 * is everybody's own the first look there is starts at ball 2. */
function looking(n, k = 0, from = 0) {
  const lock = lockOf(vault(secret, n).seed, vault(secret, n).rules)
  const balls = throwing(...lock.look(Math.max(from, lock.halves[0]), 1, dice(77 + k)))
  return from === 2 ? latter(balls) : balls
}
/** The four balls of a run on day `n`'s vault that opens it on ball `ball`, or that never does for 0. */
function setup(n, ball, k = 0) {
  const { seed, rules } = vault(secret, n)
  const lock = lockOf(seed, rules)
  const R = dice(4000 * n + 10 * ball + k)
  for (let i = 0; i < 200000; i++) {
    let at = 0
    const thrown = []
    while (thrown.length < 4 && (at & lock.whole) !== lock.whole) {
      const may = lock.free(at).flatMap((ok, shot) => (ok ? [shot] : []))
      thrown.push(may[R(may.length)])
      at = lock.after(at, thrown.length - 1, thrown.at(-1))
    }
    if ((at & lock.whole) === lock.whole ? thrown.length === ball : !ball) return throwing(...thrown)
  }
  assert.fail(`No run opens the vault of ${dayName(n)} on ball ${ball}`)
}
/** Such a run played out. */
function run(n, ball, k = 0) {
  const { seed, rules } = vault(secret, n)
  return setup(n, ball, k).reduce(advance, start(seed, undefined, rules))
}

/** A league with a clock the test can set, on a record it can reopen. */
function league({ at = noon(today), ...options } = {}) {
  let now = at
  let disk
  const open = () =>
    createLeague({
      now: () => now,
      secret,
      load: () => (disk === undefined ? undefined : JSON.parse(disk)),
      save: (state) => (disk = JSON.stringify(state)),
      ...options,
    })
  let handle = open()
  const call = (op, body) => handle({ version, op, ...body })
  const enroll = (name) => {
    const who = call('enroll', { name })
    const ask = (op, body) => call(op, { token: who.token, ...body })
    const play =
      (kind) =>
      (actions, on = day, late) =>
        ask('play', {
          day: on,
          kind,
          actions,
          ...(actions?.from ? { from: actions.from } : {}),
          ...(late ? { late } : {}),
        })
    return { ...who, ask, look: play('look'), crack: play('crack') }
  }
  return {
    call,
    enroll,
    /** Players by the first names on the generator's list, who have all looked
     * round before: from then on the league may give them either half. */
    old: (...names) =>
      names.map((name) => {
        const who = enroll(name)
        who.look(looking(today - 6), dayName(today - 6), true)
        return who
      }),
    /** These have looked round the day before, so whoever sits in a crew with one of them
     * has somebody to wait for, and Mabel does not ring. */
    around(...all) {
      const [was, on] = [now, dayName(today - 1)]
      now = noon(today - 1)
      for (const who of all) who.look(looking(today - 1, 0, who.look([], on).from), on)
      now = was
    },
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
const [ADA, BO, CY, DI, EVE] = ['Velvet Magpie', 'Quiet Moth', 'Copper Otter', 'Rusty Fox', 'Lucky Teacup']
const [OWLS, HATS] = ['Midnight Owls', 'Silver Hats']
/** What each operation that names a day takes besides the day. */
const about = (op, crew) =>
  ({ play: { kind: 'look', actions: [] }, table: { crew }, week: { crew } })[op] ?? {}
const onADay = ['daily', 'play', 'glass', 'openings', 'ring', 'table', 'week']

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
  const ada = l.enroll(ADA)
  assert.equal(ada.name, ADA)
  assert.match(ada.token, /^[0-9a-f]{64}$/)
  const twin = l.enroll(ADA)
  assert.notEqual(twin.id, ada.id)
  assert.notEqual(twin.token, ada.token)
  assert.deepEqual(ada.ask('me'), { id: ada.id, name: ADA, crews: [] })
  assert.deepEqual(Object.keys(l.call('enroll', { name: BO })).sort(), ['id', 'name', 'token'])

  // The record keeps what a token hashes to, so reading the file lets nobody in.
  const kept = l.record().players[ada.id]
  assert.deepEqual(kept, { id: ada.id, name: ADA, key: sha(ada.token) })
  assert.ok(!JSON.stringify(l.record()).includes(ada.token))
  const keys = [kept.key, ada.id, String(ada.id), ada.name, ada.token.toUpperCase(), ada.token + '0']
  for (const token of [...keys, ada.token.slice(1), '', null, true, [ada.token], { token: ada.token }])
    assert.throws(() => l.call('me', { token }), code('token', 403), String(token))
  assert.throws(() => l.call('me'), code('token', 403))
  assert.equal(l.call('me', { token: twin.token }).id, twin.id)
  // Nobody enrols as a stand-in, or with an id of their choosing.
  for (const extra of [{ id: 1 }, { standin: true }, { token: ada.token }, { key: kept.key }])
    assert.throws(() => l.call('enroll', { name: EVE, ...extra }), code('invalid'))
  assert.equal(Object.keys(l.record().players).length, 3)
})

test('nobody can type a name: a player and a crew take one the game made', () => {
  const l = league()
  const ada = l.enroll(ADA)
  // Some players are children, and a crew is found by a link anybody can pass on.
  for (const name of [
    ...['', ' ', 'Ada', 'Velvet', 'velvet magpie', 'Velvet  Magpie', ' Velvet Magpie', 'Velvet Magpie Moth'],
    ...[
      'Magpie Velvet',
      'Velvet Owls',
      '<b>Velvet</b> Magpie',
      '__proto__',
      5,
      null,
      undefined,
      [ADA],
      { name: ADA },
    ],
  ])
    assert.throws(() => l.call('enroll', { name }), code('name'), String(name))
  for (const name of ['', 'Owls', 'midnight owls', 'Midnight Magpie', 'Our Crew', 7, null, [OWLS]])
    assert.throws(() => ada.ask('crew', { name }), code('name'), String(name))
  assert.deepEqual([Object.keys(l.record().players).length, l.record().crews], [1, {}])
})

test('a crew is made, joined and left by its code', () => {
  const l = league()
  const [ada, bo, cy] = [ADA, BO, CY].map(l.enroll)
  const made = ada.ask('crew', { name: OWLS })
  assert.deepEqual(Object.keys(made).sort(), ['code', 'name'])
  assert.match(made.code, /^[A-HJ-NP-Z2-9]{10}$/, 'a code like a party room has')
  const { code: crew } = made
  assert.deepEqual(bo.ask('join', { code: crew }), { code: crew, name: OWLS, size: 2 })
  assert.deepEqual(bo.ask('join', { code: crew }), { code: crew, name: OWLS, size: 2 }, 'once')
  assert.deepEqual(bo.ask('me').crews, [{ code: crew, name: OWLS, size: 2 }])
  assert.deepEqual(
    ada.ask('table', { day, crew }).rows.map((r) => [r.name, r.you]),
    [
      [ADA, true],
      [BO, false],
    ],
  )

  assert.throws(() => cy.ask('join', { code: 'AAAAAAAAAA' }), code('crew', 404))
  for (const bad of ['abc', crew.toLowerCase(), crew + 'A', '', 5, null, undefined, [crew], '__proto__'])
    assert.throws(() => cy.ask('join', { code: bad }), code('crew', 400), String(bad))

  // A stranger is told the same thing about a crew that exists and one that does not.
  const refusal = (who, op, body) => {
    try {
      who.ask(op, body)
    } catch (error) {
      return [error.message, error.code, error.status]
    }
  }
  for (const op of ['table', 'week', 'leave']) {
    const body = op === 'leave' ? {} : { day }
    assert.deepEqual(refusal(cy, op, { ...body, crew }), ['You are not in that crew.', 'crew', 403], op)
    assert.deepEqual(refusal(cy, op, { ...body, crew: 'AAAAAAAAAA' }), refusal(cy, op, { ...body, crew }), op)
  }

  assert.deepEqual(bo.ask('leave', { crew }), { left: true })
  assert.throws(() => bo.ask('leave', { crew }), code('crew', 403))
  assert.throws(() => bo.ask('table', { day, crew }), code('crew', 403))
  assert.deepEqual(ada.ask('me').crews, [{ code: crew, name: OWLS, size: 1 }])
  ada.ask('leave', { crew })
  assert.throws(() => cy.ask('join', { code: crew }), code('crew', 404), 'an empty crew is gone')
  assert.deepEqual(l.record().crews, {})
})

test('limits: players in the league, players in a crew, crews for a player', () => {
  // This one keeps no record, so five hundred enrolments are not five hundred saves.
  const l = league({ save: undefined })
  const [ada, ...rest] = Array.from({ length: limits.players }, () => l.enroll(ADA))
  assert.throws(() => l.enroll(BO), code('full', 503))
  assert.throws(() => l.doors().standin('Nell'), code('full', 503))

  const full = ada.ask('crew', { name: OWLS }).code
  for (const who of rest.slice(0, limits.members - 1)) who.ask('join', { code: full })
  assert.equal(ada.ask('me').crews[0].size, limits.members)
  assert.throws(() => rest.at(-1).ask('join', { code: full }), code('full'))
  assert.equal(rest[0].ask('join', { code: full }).size, limits.members, 'a member may ask again')

  const bo = rest.at(-2)
  const mine = Array.from({ length: limits.crews }, () => bo.ask('crew', { name: HATS }).code)
  assert.throws(() => bo.ask('crew', { name: HATS }), code('full'))
  const other = rest.at(-3).ask('crew', { name: HATS }).code
  assert.throws(() => bo.ask('join', { code: other }), code('full'))
  bo.ask('leave', { crew: mine[0] })
  assert.equal(bo.ask('join', { code: other }).size, 2)
  assert.equal(bo.ask('me').crews.length, limits.crews)
})

test('a day opens at the first midnight on Earth, and can be played for a week after the last', () => {
  // One millisecond before ten in the morning, UTC. No clock on Earth shows tomorrow yet.
  const l = league({ at: today * dayLong + 10 * hour - 1 })
  const ada = l.enroll(ADA)
  const crew = l.crew(OWLS, ada)
  const names = Array.from({ length: 12 }, (_, i) => dayName(today - 9 + i))
  /** The first and the last day the league will speak of, and those that are over. */
  const open = () => {
    const known = names.flatMap((on) => {
      try {
        return [ada.ask('daily', { day: on })]
      } catch (error) {
        assert.ok(code('day', 400)(error))
        // The same answer for playing one.
        assert.throws(() => ada.look([], on), { message: error.message })
        return []
      }
    })
    return [known[0].day, known.at(-1).day, known.filter((d) => d.over).length]
  }
  assert.deepEqual(open(), [dayName(today - 8), day, 7])
  assert.deepEqual(openDays(l.now()), [dayName(today - 1), day])
  assert.throws(() => ada.ask('daily', { day: dayName(today + 1) }), { message: 'That day has not begun.' })
  assert.throws(() => ada.ask('daily', { day: names[0] }), { message: 'That day is over.' })
  l.wind(1)
  assert.deepEqual(open(), [dayName(today - 8), dayName(today + 1), 7], 'midnight at UTC+14')
  assert.deepEqual(
    openDays(l.now()),
    [-1, 0, 1].map((i) => dayName(today + i)),
  )
  l.set(noon(today) - 1)
  assert.deepEqual(open(), [dayName(today - 8), dayName(today + 1), 7], 'a minute to midnight at UTC−12')
  l.wind(1)
  assert.deepEqual(open(), [dayName(today - 7), dayName(today + 1), 7])

  const bad = ['2026-02-30', '2026-13-01', '2026-12-24T00:00:00Z', ' 2026-12-24', '26-12-24', '2026-1-1']
  for (const on of [...bad, '', 'today', '__proto__', today, noon(today), null, undefined, [day], { day }])
    for (const op of onADay)
      assert.throws(() => ada.ask(op, { day: on, ...about(op, crew) }), { message: 'That is not a day.' })
  for (const on of ['9999-12-31', '2027-01-01', dayName(today + 2)])
    for (const op of onADay)
      assert.throws(() => ada.ask(op, { day: on, ...about(op, crew) }), {
        message: 'That day has not begun.',
      })
  assert.throws(() => ada.ask('daily', { day: '0001-01-01' }), { message: 'That day is over.' })
})

test('no operation shows a vault before its day has begun', () => {
  const l = league({ at: noon(today - 1) })
  const [ada] = l.old(ADA)
  const crew = l.crew(OWLS, ada)
  const tomorrow = dayName(today + 1)
  // A server deals the next vault ahead of its players, a few shots at a time.
  let calls = 0
  while (l.doors().warm()) calls++
  assert.ok(calls > 60, 'in small steps, not three long ones: ' + calls)
  assert.equal(l.doors().warm(), false)
  const kept = l.record().days[tomorrow]
  assert.deepEqual(kept, { ...vault(secret, today + 1), count: 0, runs: {} })

  const quiet = (error) => code('day')(error) && !/\d{3}/.test(error.message)
  for (const op of onADay) assert.throws(() => ada.ask(op, { day: tomorrow, ...about(op, crew) }), quiet, op)
  assert.throws(() => l.call('daily', { day: tomorrow }), quiet)
  ada.look(looking(today))
  const said = JSON.stringify([
    l.call('hello'),
    l.call('daily', { day }),
    ada.ask('me'),
    ada.crack(run(today, 0).actions),
    ...['daily', 'glass', 'ring', 'table', 'week'].map((op) => ada.ask(op, { day, ...about(op, crew) })),
  ])
  assert.ok(said.includes(String(vault(secret, today).seed)))
  assert.ok(!said.includes(String(kept.seed)), 'tomorrow is nowhere in what today says')
  l.set(today * dayLong + 10 * hour)
  assert.equal(ada.ask('daily', { day: tomorrow }).seed, kept.seed)
})

test('a night is dealt from the secret, alone or in any order, and never like the ones before it', () => {
  const nights = Array.from({ length: 366 }, (_, i) => vault(secret, today + i))
  const face = (v) => v.rules.job.want.join()
  const both = (v) => (v.seed % 5) + ' ' + face(v)
  const second = ({ rules }) => [rules.nudges, rules.rail, rules.own].join()
  const plain = second({ rules: {} })
  // Worked out again, backwards and alone, every night is the same night.
  for (let i = 365; i >= 0; i -= 7) assert.deepEqual(vault(secret, today + i), nights[i])
  for (const [i, v] of nights.entries()) {
    const on = dayName(today + i)
    assert.ok(Number.isInteger(v.seed) && v.seed >= 0 && v.seed <= 0xffffffff, 'a seed the rules take')
    assert.deepEqual(checkTwist(v.rules), v.rules, 'rules the game takes')
    assert.equal(v.rules.once, true, 'each chute works once, every night')
    if (!i) continue
    const last = nights[i - 1]
    assert.notEqual(v.seed % 5, last.seed % 5, 'place on ' + on)
    assert.notEqual(face(v), face(last), 'picture on ' + on)
    if (second(v) !== plain) assert.notEqual(second(v), second(last), 'second rule on ' + on)
  }
  // No place has the same picture twice in two weeks, whatever the league. And no board
  // comes back while anybody can open a paper it was in: every shot would run as it did then.
  const drawer = limits.back + openDays(noon(today)).length
  assert.equal(drawer, 9)
  for (const other of [secret, 'one', 'two', 'three']) {
    const long = Array.from({ length: 1200 }, (_, i) => vault(other, today + i))
    for (const [i, v] of long.entries()) {
      const on = `${other}, ${dayName(today + i)}`
      const before = long.slice(Math.max(0, i - 14), i)
      assert.ok(!before.some((o) => both(o) === both(v)), `${on}: ${both(v)}`)
      assert.ok(
        !before.slice(-drawer).some((o) => o.seed % 30 === v.seed % 30),
        `${on}: board ${v.seed % 30}`,
      )
    }
  }
  // Three to six nights a week have a second rule, and each of the four has its turn. On
  // about one night in three ball 1 is everybody's own, and no two of those follow each other.
  for (let i = 0; i + 7 <= 366; i++) {
    const week = nights.slice(i, i + 7)
    const [ruled, theirs] = [(v) => second(v) !== plain, (v) => v.rules.own].map((f) => week.filter(f).length)
    assert.ok(
      ruled >= 3 && ruled <= 6 && theirs >= 1 && theirs <= 4,
      [ruled, theirs, dayName(today + i)].join(),
    )
  }
  assert.equal(new Set(nights.map(second)).size, 5)
  const theirs = nights.filter((v) => v.rules.own)
  assert.ok(theirs.length > 366 * 0.28 && theirs.length < 366 * 0.38, theirs.length + ' of 366')
  assert.ok(new Set(theirs.map(both)).size >= 12, 'and they are not the same few')
  // A picture seldom comes back within a week, and every one with a fair lock has its night.
  const again = nights.filter((v, i) => nights.slice(Math.max(0, i - 6), i).some((o) => face(o) === face(v)))
  assert.ok(again.length < 10, again.length + ' of 366')
  const fair = Object.values(found.fair).join(' ').split(' ')
  assert.equal(new Set(nights.map(face)).size, new Set(fair.map((lock) => lock.split('.')[1])).size)
  assert.ok(new Set(nights.map(face)).size >= 14)
  assert.equal(new Set(nights.map((v) => v.seed)).size, 366)
  // Another league has another calendar.
  assert.ok(nights.every((v, i) => vault('another secret', today + i).seed !== v.seed))
  // A clock that is wrong by years or centuries gets a vault as well, and at once.
  for (const n of [0, today - 4000, today + 4000, Date.parse('9999-12-31') / dayLong])
    assert.deepEqual(checkTwist(vault(secret, n).rules), vault(secret, n).rules)

  // The server deals exactly that vault, whoever asks and whenever.
  const l = league()
  const dealt = l.enroll(ADA).ask('daily', { day })
  assert.deepEqual([dealt.seed, dealt.rules], [nights[0].seed, nights[0].rules])
  l.reopen()
  l.set(noon(today) + 13 * hour)
  assert.deepEqual(l.enroll(BO).ask('daily', { day }), dealt)
  // A league that is given no secret makes one and keeps it, and its calendar
  // comes from the one on its record.
  const own = league({ secret: undefined })
  const mine = own.record().secret
  assert.match(mine, /^[0-9a-f]{64}$/)
  assert.notEqual(league({ secret: undefined }).record().secret, mine)
  own.reopen()
  assert.equal(own.record().secret, mine)
  own.rewrite((record) => (record.secret = secret))
  own.reopen()
  assert.equal(own.enroll(CY).ask('daily', { day }).seed, dealt.seed)
})

test('sixty nights keep every promise the dealer makes, by dice of their own', () => {
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length
  const casual = []
  // The table was measured with a point to spare, over 6,000 glasses to a lock.
  // Fewer here, so a promise may be out by the two or three points that chance adds.
  const out = 0.03
  for (let n = today; n < today + 60; n++) {
    const { seed, rules } = vault(secret, n)
    const lock = lockOf(seed, rules)
    const [newcomer, careful] = ['casual', 'careful'].map((who, k) => measure(lock, who, dice(n + k), 1500))
    const on = dayName(n)
    for (const m of [...newcomer, ...careful])
      assert.ok(m.short <= m.open + out, `${on}: one short ${m.short} and open ${m.open}`)
    for (const m of newcomer) assert.ok(m.open >= 0.5 - out, `${on}: casual ${m.open}`)
    for (const m of careful) {
      assert.ok(m.open >= 0.6 - out && m.open <= 0.9 + out, `${on}: careful ${m.open}`)
      assert.ok(m.copied <= copied(rules) + out, `${on}: their look lights all: ${m.copied}`)
    }
    casual.push(...newcomer.map((m) => m.open))
    // Three to five symbols, four balls, and no rule about what anything pays.
    assert.ok(rules.job.want.length >= 3 && rules.job.want.length <= 5)
    assert.deepEqual(
      Object.keys(rules).filter(
        (k) => !['id', 'name', 'blurb', 'job', 'once', 'nudges', 'rail', 'own'].includes(k),
      ),
      [],
    )
  }
  const average = mean(casual)
  assert.ok(average > 0.55 && average < 0.63, 'near 58 in 100 for a newcomer: ' + average)
})

test('a hosted league deals and measures every night from the shot table alone', () => {
  const nights = [today, today + 3, today + 4]
  const sums = () =>
    nights.map((n) => {
      const { seed, rules } = vault(secret, n)
      return [lockOf(seed, rules).lights, run(n, 0).tags]
    })
  const looked = sums()
  supply(shoot)
  try {
    assert.deepEqual(sums(), looked, 'and the physics says the same')
    // A table without the shot is this server's fault, and nobody made an illegal move.
    const ada = league().enroll(ADA)
    supply(() => assert.fail('No such shot'))
    assert.throws(() => ada.look(throwing(0, 6)), { message: 'No such shot' })
  } finally {
    supply(reader(table.shots))
  }
})

test('the league says which half a player looks at', () => {
  const l = league()
  const [ada, bo, cy, di] = l.old(ADA, BO, CY, DI)
  const eve = l.enroll(EVE)
  const crew = l.crew(OWLS, ada, bo, cy, di)
  const half = (who) => who.ask('daily', { day }).from
  // Nobody has been, so it is all one, and that means balls 1 and 2.
  assert.deepEqual([ada, bo, cy].map(half), [0, 0, 0])
  // It is settled as the look begins, before any ball is thrown.
  assert.deepEqual(ada.look([]), { kind: 'look', from: 0, playing: [] })
  assert.deepEqual([ada, bo, cy].map(half), [0, 2, 2])
  assert.equal(bo.look([]).from, 2)
  assert.deepEqual([ada, bo, cy, di].map(half), [0, 2, 0, 0])
  assert.equal(cy.look(looking(today, 1)).from, 0)
  assert.equal(di.look(looking(today, 2, 2)).from, 2)
  // Handed out once: it stays theirs whoever comes and goes, and after a restart.
  for (const who of [cy, di]) who.ask('leave', { crew })
  l.reopen()
  assert.deepEqual([ada.look([]).from, bo.look([]).from], [0, 2])
  // The balls of the other half are other balls. What is counted is what this half does.
  const other = looking(today, 3, 2)
  bo.look(other)
  assert.deepEqual(l.record().days[day].runs[bo.id].look.actions, other)

  // A newcomer is given what is missing like anybody else.
  eve.ask('join', { code: crew })
  const seen = eve.ask('daily', { day }).seen
  assert.deepEqual([seen, half(eve)], [[1, 2], 0])
  assert.equal(eve.look([]).from, 0)
  // Two crews are counted together, and nobody twice.
  const [fay, gil] = l.old('Smoky Lantern', 'Dusty Weasel')
  l.crew(HATS, fay, bo, gil)
  gil.ask('join', { code: crew })
  // Bo and Di have seen balls 3 and 4, and Ada, Cy and Eve balls 1 and 2.
  assert.deepEqual([half(fay), half(gil)], [0, 2])
})

test('a new crew sees both halves on its first night, whoever signs before or after they look', () => {
  const l = league()
  const ada = l.enroll(ADA)
  ada.look(looking(today))
  const crew = l.crew(OWLS, ada)
  // Without a name there is only the paper, and it goes by the crew that invites them.
  const front = (code) => l.call('daily', { day, ...(code ? { crew: code } : {}) })
  assert.deepEqual([front().from, front(crew).from], [0, 2])
  // Three friends open the link one after the other. Each looks round, and signs for it.
  const halves = [BO, CY, DI].map((name, k) => {
    const { from } = front(crew)
    const who = l.enroll(name)
    who.ask('join', { code: crew })
    const look = looking(today, 1 + k, from)
    assert.deepEqual(who.look(look), { kind: 'look', from })
    const lines = ada
      .ask('glass', { day })
      .lines.filter((x) => x.id === who.id || x.also?.some((o) => o.id === who.id))
    assert.deepEqual([...new Set(lines.map((x) => x.ball))], [from, from + 1], name)
    return from
  })
  assert.deepEqual(halves, [2, 0, 2])
  assert.deepEqual(front(crew).seen, [2, 2])

  // The balls are the ones they threw, whatever is missing by the time they sign.
  const eve = l.enroll(EVE)
  const fay = l.enroll('Smoky Lantern')
  for (const who of [eve, fay]) who.ask('join', { code: crew })
  eve.look(looking(today, 7))
  assert.equal(fay.ask('daily', { day }).from, 2)
  // One that does not say is the first half, and it goes for a second evening as well.
  assert.equal(fay.look(looking(today, 8)).from, 0)
  const tomorrow = dayName(today + 1)
  eve.look(looking(today + 1), tomorrow)
  assert.equal(fay.ask('daily', { day: tomorrow }).from, 2)
  const [first] = lockOf(vault(secret, today + 1).seed, vault(secret, today + 1).rules).halves
  assert.equal(fay.look(looking(today + 1, 1), tomorrow).from, first)
  // Once it is under way or over, a page that says another half has another look in mind.
  assert.throws(() => ada.ask('play', { day, kind: 'look', from: 2, actions: [] }), code('counted'))
  const [gil] = l.old('Dusty Weasel')
  assert.equal(gil.look([]).from, 0)
  assert.throws(() => gil.look(looking(today, 9, 2)), code('diverged'))
  assert.equal(gil.ask('play', { day, kind: 'look', from: 0, actions: looking(today, 9) }).from, 0)
  for (const from of [1, 3, -1, '2', null, true])
    assert.throws(
      () => ada.ask('play', { day, kind: 'look', from, actions: [] }),
      code('invalid'),
      String(from),
    )
})

test('a look is two balls of that half, once, and counts for nothing', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  const crew = l.crew(OWLS, ada, bo)
  const { seed, rules } = vault(secret, today)
  ada.look(looking(today))
  const mine = looking(today, 5, 2)
  assert.deepEqual(bo.look([]), { kind: 'look', from: 2, playing: [] })
  assert.deepEqual(bo.look(mine.slice(0, 1)), { kind: 'look', from: 2, playing: mine.slice(0, 1) })
  assert.equal(bo.ask('daily', { day }).stage, 'look')
  assert.deepEqual(bo.ask('daily', { day }).playing, { kind: 'look', actions: mine.slice(0, 1) })
  // It cannot be begun again with another ball, here or in another tab.
  assert.throws(() => bo.look(looking(today, 6, 2)), code('diverged'))
  for (const more of [mine[1], { type: 'choose', mode: 'getaway' }])
    assert.throws(() => bo.look([...mine, more]), code('illegal'))
  assert.deepEqual(bo.look(mine), { kind: 'look', from: 2 })
  assert.deepEqual(bo.look(mine), { kind: 'look', from: 2 }, 'an answer that was lost is given again')
  assert.throws(() => bo.look(looking(today, 6, 2)), code('counted'))
  assert.throws(() => bo.look([]), code('counted'))

  const seen = bo.ask('daily', { day })
  assert.deepEqual([seen.stage, seen.from, seen.look, seen.playing], ['glass', 2, mine, undefined])
  // Balls 3 and 4 are what balls 3 and 4 will be when the run counts.
  const looked = mine.reduce(advance, start(seed, undefined, { ...rules, look: 2 }))
  const before = setup(today, 0)
    .slice(0, 2)
    .reduce(advance, start(seed, undefined, rules))
  const counted = mine.reduce(advance, { ...before, twist: { ...rules, once: undefined, nudges: undefined } })
  assert.deepEqual(looked.landed, counted.landed.slice(2))
  for (const id of looked.tags) assert.ok(counted.tags.includes(id))
  assert.ok(!bo.ask('table', { day, crew }).rows.some((r) => r.cracked))
})

/** Somebody who only presses Drop, played by hand and many times over: down the chalk that lights
 * the most, the first in the row first, or else where nobody has been, but not down a chute that the
 * quickest sure way through the rest of the chalk needs. It opens as often as `said`. */
function pressing(lock, glass, said) {
  const R = dice(9)
  /** The balls it takes from here if every one goes down chalk or is thrown away. */
  const way = (at, ball) => {
    if ((at & lock.whole) === lock.whole) return ball
    if (ball === 4) return 9
    const next = glass[ball].filter((shot) => lock.free(at)[shot])
    return Math.min(way(at, ball + 1), ...next.map((shot) => way(lock.after(at, ball, shot), ball + 1)))
  }
  const lots = new Map()
  const lot = (at, ball) => {
    const key = at * 4 + ball
    if (!lots.has(key)) {
      const plain = shots.flatMap((s, shot) => (lock.free(at)[shot] && !s.nudge ? [shot] : []))
      // Nobody knows what it will light, so it is counted as if it lit nothing.
      const then = plain.map((shot) => way(lock.after(at, ball, shot) & (~lock.whole | at), ball + 1))
      const safe = plain.filter((_, i) => then[i] === Math.min(...then))
      const fresh = safe.filter((shot) => !glass[ball].includes(shot))
      lots.set(key, fresh.length ? fresh : safe)
    }
    return lots.get(key)
  }
  let open = 0
  for (let i = 0; i < 20000; i++) {
    let at = 0
    for (let ball = 0; ball < 4 && (at & lock.whole) !== lock.whole; ball++) {
      const may = lock.free(at)
      const more = (shot) =>
        may[shot] ? lock.want.filter((_, i) => lock.lights[ball][shot] & ~at & (1 << i)).length : 0
      const [best] = glass[ball].filter(more).sort((a, b) => more(b) - more(a))
      const any = best === undefined ? lot(at, ball) : []
      at = lock.after(at, ball, best ?? any[R(any.length)])
    }
    if ((at & lock.whole) === lock.whole) open++
  }
  assert.ok(Math.abs(open / 20000 - said) < 0.015, `${open / 20000} and ${said}`)
}

/** The first night from today on when ball 1 is everybody's own. */
const theirOwn = Array.from({ length: 21 }, (_, i) => today + i).find((n) => vault(secret, n).rules.own)

test('where ball 1 is everybody’s own the looks start at balls 2 and 3, half of the friends at each', () => {
  const l = league()
  const on = dayName(theirOwn)
  const old = l.old(...Array.from({ length: 8 }, () => ADA))
  const crew = l.crew(OWLS, ...old)
  l.set(noon(theirOwn))
  const ask = (who) => who.ask('daily', { day: on })
  // The front page of a stranger, and of whoever holds an invitation.
  for (const more of [{}, { crew }]) {
    const paper = l.call('daily', { day: on, ...more })
    assert.deepEqual([paper.from, paper.seen, paper.rules.own], [1, [0, 0], true])
  }
  // In whatever order they come, as many are given one half as the other.
  const given = old.map((who, i) => {
    const { from } = who.look([], on)
    who.look(looking(theirOwn, i, from), on)
    return from
  })
  assert.deepEqual(given, [1, 2, 1, 2, 1, 2, 1, 2])
  assert.deepEqual(l.call('daily', { day: on, crew }).seen, [4, 4])
  assert.deepEqual(ask(old[0]).seen, [3, 4])
  // The balls of a look are the ones the run will throw, and ball 1 is in nobody's.
  const { seed, rules } = vault(secret, theirOwn)
  const { look } = ask(old[1])
  const looked = look.reduce(advance, start(seed, undefined, { ...rules, look: 2 }))
  assert.deepEqual([look.length, looked.phase, looked.step, ask(old[1]).from], [2, 'done', 4, 2])
  // The first look anybody ever makes is the first there is.
  const eve = l.enroll(EVE)
  assert.equal(eve.look(looking(theirOwn, 9), on).from, 1)
})

test('nobody gets a line for a ball that is their own before their run is over, and everybody after it', () => {
  const l = league()
  const on = dayName(theirOwn)
  const [ada, bo, cy, di] = l.old(ADA, BO, CY, DI)
  const crew = l.crew(OWLS, ada, bo, cy, di)
  l.set(noon(theirOwn))
  const crowd = [ada, bo, cy, di]
  for (const [i, who] of crowd.entries()) who.look(looking(theirOwn, i, who.look([], on).from), on)
  const first = (who, late) =>
    who
      .ask('glass', { day: on, ...(late ? { late } : {}) })
      .lines.filter((x) => !x.ball)
      .map(shotAt)
  // Mabel's are for the balls that are not one's own, whenever and however she rings.
  for (const [i, who] of crowd.entries()) {
    if (i % 2) l.wind(3 * hour)
    const { mabel } = who.ask('ring', { day: on })
    assert.equal(mabel?.lines[0] ?? 0, 0)
    assert.deepEqual(first(who), [])
  }
  const { odds, lines, from } = ada.ask('glass', { day: on })
  const lock = lockOf(vault(secret, theirOwn).seed, vault(secret, theirOwn).rules)
  const glass = [0, 1, 2, 3].map((ball) => lines.filter((x) => x.ball === ball).map(shotAt))
  assert.deepEqual([from, glass[0], odds.now], [1, [], lock.run(glass, 'button').open])
  // Whoever only presses Drop throws that ball too, out of the way of the others, and the figure
  // is theirs.
  pressing(lock, glass, odds.now)
  assert.equal(odds.sure, lock.sure(glass))

  // Three have been in, and nothing of how they threw is anywhere in what the last can read.
  const goes = [run(theirOwn, 3), run(theirOwn, 4), run(theirOwn, 0)].map((g) => g.actions)
  for (const [i, who] of [bo, cy, di].entries()) who.crack(goes[i], on)
  assert.deepEqual(first(ada), [])
  assert.throws(() => ada.ask('openings', { day: on }), code('sealed', 403))
  const others = ['table', 'week'].map((op) => ada.ask(op, { day: on, ...about(op, crew) }))
  assert.ok(!JSON.stringify(others).includes('lane'))
  // Nor once her own ball 1 is in the air. The run says that nobody had been there.
  const mine = run(theirOwn, 3, 7).actions
  ada.ask('play', { day: on, kind: 'crack', actions: mine.slice(0, 1), air: true })
  assert.deepEqual(first(ada), [])
  ada.crack(mine, on)
  assert.equal(ada.ask('daily', { day: on }).crack.by[0], null)

  // Afterwards everybody's is there, under the name of whoever threw it.
  const { runs, lines: how } = ada.ask('openings', { day: on })
  assert.deepEqual(
    runs.map((x) => x.name),
    [ADA, BO, CY, DI],
  )
  const theirs = new Map([mine, ...goes].map((actions) => [shotAt(actions[0]), actions]))
  assert.deepEqual(new Set(how.filter((x) => !x.ball).map(shotAt)), new Set(theirs.keys()))
  assert.ok(how.filter((x) => !x.ball).every((x) => x.own))
  // Whoever was held has them on the glass the day after, to go back with.
  assert.deepEqual(first(di), [])
  l.set(noon(theirOwn + 1))
  const back = first(di, true)
  assert.ok(
    [...theirs.keys()].slice(1).every((shot) => back.includes(shot)) && back.includes(shotAt(goes[2][0])),
  )
})

test('chalk is sealed until a player has looked, and then says who and which symbols', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  l.around(ada, bo, cy)
  const crew = l.crew(OWLS, ada, bo, cy)
  const { rules, seed } = vault(secret, today)
  const [a, b] = [looking(today, 1), looking(today, 2, 2)]
  ada.look(a)
  l.wind(60000)
  bo.look(b)
  // Before that it is known who has been, at which balls and when. No more.
  const front = cy.ask('daily', { day })
  assert.deepEqual(front.seen, [1, 1])
  assert.deepEqual(front.looks, [
    { id: ada.id, name: ADA, from: 0, at: noon(today) },
    { id: bo.id, name: BO, from: 2, at: noon(today) + 60000 },
  ])
  for (const op of ['glass', 'ring']) assert.throws(() => cy.ask(op, { day }), code('sealed', 403))
  const known = JSON.stringify([front, cy.ask('table', { day, crew }), cy.ask('week', { day, crew })])
  assert.ok(!known.includes('lane') && !known.includes('drop'))

  const c = looking(today, 3)
  cy.look(c)
  const { lines, friends, from } = cy.ask('glass', { day })
  assert.deepEqual([friends, from], [2, 0])
  const lit = (ball, { lane, rail, nudge }) => {
    const { hits } = reader(table.shots)(seed, ball, lane, rail, nudge)
    return rules.job.want.filter((id) => hits.includes(id))
  }
  const line = (who, ball, { type, ...shot }, more) => ({
    ball,
    ...shot,
    lit: lit(ball, shot),
    id: who.id,
    name: who.name,
    ...more,
  })
  assert.deepEqual(lines, [
    line(cy, 0, c[0], { you: true }),
    line(ada, 0, a[0]),
    line(cy, 1, c[1], { you: true }),
    line(ada, 1, a[1]),
    line(bo, 2, b[0]),
    line(bo, 3, b[1]),
  ])
  // What a shot was worth and where it landed is said nowhere.
  for (const l of lines)
    for (const key of ['cup', 'value', 'points', 'score', 'hits']) assert.ok(!(key in l), key)
  // A stranger's look is on nobody's glass.
  const [di] = l.old(DI)
  di.look(looking(today, 4))
  assert.deepEqual([...new Set(di.ask('glass', { day }).lines.map((x) => x.name))], [DI, 'Mabel'])
  assert.equal(cy.ask('glass', { day }).lines.length, 6)
})

test('a shot is on the glass once, under the name of whoever threw it first, and seven at most', () => {
  const l = league()
  const many = l.old(...Array.from({ length: 11 }, () => ADA))
  l.crew(OWLS, ...many)
  const [first, second, ...rest] = many
  first.look(throwing(0, 6))
  // Ties go to balls 1 and 2, so every other one is given these.
  second.look(looking(today, 1, 2))
  const again = rest[0]
  again.look(throwing(0, 7))
  for (const [i, who] of rest.slice(1).entries()) {
    const { from } = who.look([])
    who.look(from ? looking(today, 20 + i, 2) : throwing(i + 1, 12 + i))
  }
  const on = (who, ball) => who.ask('glass', { day }).lines.filter((l) => l.ball === ball)
  const mine = on(again, 0)
  assert.equal(mine.filter((l) => l.lane === shots[0].lane && l.rail === shots[0].rail && !l.nudge).length, 1)
  assert.equal(mine[0].you, true, 'your own is yours, whoever threw it before')
  assert.equal(on(second, 0)[0].id, first.id)
  const looks = l.record().days[day].runs
  const others = Object.values(looks).filter((r) => r.from === 0).length
  assert.ok(others > 5)
  for (const who of many)
    for (const ball of [0, 1, 2, 3])
      assert.ok(on(who, ball).filter((l) => !l.you && l.id).length <= limits.chalk)
})

test('Mabel rings right after a look where there is nobody to wait for, and else not at all that day', () => {
  /** Whether she rings the player whom `ready` answers, as they look at today's vault. */
  const rings = (ready) => {
    const l = league()
    const who = ready(l)
    who.look(looking(today, 0, who.look([]).from))
    const rung = () => {
      const at = 'mabel' in who.ask('daily', { day })
      assert.equal('mabel' in who.ask('glass', { day }), at)
      assert.equal(
        who.ask('glass', { day }).lines.some((x) => !x.id),
        at,
      )
      return at
    }
    const said = rung()
    // It is settled there and then. No hour of the day changes it, nor anybody who leaves.
    for (const { code } of who.ask('me').crews) who.ask('leave', { crew: code })
    l.wind(11 * hour)
    l.reopen()
    assert.equal(rung(), said)
    return said
  }
  /** Two who were in yesterday, in one crew. */
  const pair = (l) => {
    const [ada, bo] = l.old(ADA, BO)
    l.around(ada, bo)
    return { ada, bo, crew: l.crew(OWLS, ada, bo) }
  }
  assert.equal(
    rings((l) => pair(l).ada),
    false,
  )
  // On a first night she rings, whoever is about.
  const fresh = (l) => {
    const { crew } = pair(l)
    const cy = l.enroll(CY)
    cy.ask('join', { code: crew })
    return cy
  }
  assert.equal(rings(fresh), true)
  // So she does with no crew, and in one with nobody else in it.
  const single = (l) => {
    const [ada] = l.old(ADA)
    l.around(ada)
    return ada
  }
  assert.equal(rings(single), true)
  const last = (l) => {
    const { ada, bo, crew } = pair(l)
    bo.ask('leave', { crew })
    return ada
  }
  assert.equal(rings(last), true, 'whoever has left is nobody to wait for')
  // And where nobody else was in yesterday. The player's own look is no company.
  const quiet = (l) => {
    const [ada, bo] = l.old(ADA, BO)
    l.around(ada)
    l.crew(OWLS, ada, bo)
    return ada
  }
  assert.equal(rings(quiet), true)
  const late = (l) => {
    const ada = quiet(l)
    const [cy] = l.old(CY)
    cy.ask('join', { code: ada.ask('me').crews[0].code })
    cy.look(looking(today - 1), dayName(today - 1))
    return ada
  }
  assert.equal(rings(late), true, 'one who looks at an old paper today was not in yesterday')
  // One friend in any crew of theirs is enough, whenever they sat down there.
  const second = (l) => {
    const ada = quiet(l)
    const [cy, di] = l.old(CY, DI)
    l.around(di)
    l.crew(HATS, cy, ada, di)
    return ada
  }
  assert.equal(rings(second), false)
})

test('after two vaults in a row that held Mabel rings whoever is about, until one opens', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  l.around(bo)
  l.crew(OWLS, ada, bo)
  /** Bo is in every night, so nothing but how Ada fares can make her ring. */
  const night = (n, ball) => {
    const on = dayName(today + n)
    l.set(noon(today + n))
    for (const who of ball === null ? [bo] : [bo, ada])
      who.look(looking(today + n, 0, who.look([], on).from), on)
    if (typeof ball === 'number') ada.crack(run(today + n, ball).actions, on)
    const { mabel } = ada.ask('daily', { day: on })
    return mabel ? (mabel.works ? 'looked up' : 'at random') : ''
  }
  assert.deepEqual([night(0, 0), night(1, 0)], ['', ''])
  // After a third and a fourth she has looked her shots up, and one that opens sets the
  // count to nothing.
  assert.deepEqual([night(2, 0), night(3, 0), night(4, 3)], ['at random', 'looked up', 'looked up'])
  // A night without a run changes nothing, and neither does one that was missed.
  assert.deepEqual([night(5, 0), night(6), night(7, null), night(8, 0)], ['', '', '', ''])
  assert.equal(night(9), 'at random')
  // Neither does a run on an old paper, whatever comes of it: that night is over.
  const [again, missed] = [dayName(today + 8), dayName(today + 7)]
  assert.equal(ada.crack(run(today + 8, 2).actions, again).ball, 2)
  assert.equal(night(10, 2), 'at random', 'going back for one that held')
  ada.look(looking(today + 7, 0, ada.look([], missed).from), missed)
  assert.equal(ada.crack(run(today + 7, 0).actions, missed).ball, 0)
  assert.deepEqual([night(11, 0), night(12), night(13, 0), night(14)], ['', '', '', 'at random'])
})

test('on a first night one of the two shots Mabel brings to a ball works, and they stay hers', () => {
  const l = league()
  const { lock } = lights(today)
  const [bo, cy] = l.old(BO, CY)
  l.around(bo, cy)
  const crew = l.crew(OWLS, bo, cy)
  // Nobody can open it yet with the chalk that these two bring.
  bo.look(looking(today, 14, bo.look([]).from))
  const ada = l.enroll(ADA)
  ada.ask('join', { code: crew })
  ada.look(looking(today))
  const glass = () => ada.ask('glass', { day })
  const { mabel, lines, odds } = glass()
  assert.deepEqual(mabel, { lines: [0, 0, 2, 2], works: true })
  assert.deepEqual(ada.ask('daily', { day }).mabel, mabel)
  const drawn = (some) =>
    [0, 1, 2, 3].map((ball) => lines.filter((x) => x.ball === ball && some(x)).map(shotAt))
  const hers = drawn((x) => !x.id)
  assert.deepEqual([lock.sure(drawn((x) => x.id)), odds.sure > 0], [0, true], 'hers open it')
  // Whoever throws the same shot after her is on it as well, and both of hers are still there.
  const pairs = hers[2].flatMap((a) => hers[3].map((b) => [a, b]))
  const same = pairs.find(([a, b]) => shots[a].lane !== shots[b].lane)
  cy.look([])
  l.rewrite((record) => (record.days[day].runs[cy.id].from = 2))
  l.reopen()
  cy.look(throwing(...same))
  assert.deepEqual(glass().mabel, mabel)
  assert.deepEqual(
    glass()
      .lines.filter((x) => !x.id)
      .map((x) => [x.ball, shotAt(x), x.also?.map((p) => p.name)]),
    [2, 3].flatMap((ball) =>
      hers[ball].map((shot) => [ball, shot, shot === same[ball - 2] ? [CY] : undefined]),
    ),
  )

  // Where nothing is to be found from a glass she brings what she always does, and says so.
  let k = 0
  const other = league()
  const di = other.enroll(DI)
  const poor = (list) => !lock.lookUp([[shotAt(list[0])], [shotAt(list[1])], [], []], 0, dice(1))
  while (!poor(looking(today, k))) k++
  di.look(looking(today, k))
  assert.deepEqual(di.ask('glass', { day }).mabel, { lines: [0, 0, 2, 2] })
})

test('Mabel makes up two lines on the balls of the other half, and they stay', () => {
  // Nobody was in yesterday, so she rings for both of them.
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  l.crew(OWLS, ada, bo, cy)
  ada.look(looking(today))
  assert.deepEqual(ada.ask('daily', { day }).mabel, { lines: [0, 0, 2, 2] })
  bo.look(looking(today, 8, 2))
  // Ada's chalk is on balls 1 and 2 by then, so she brings one more to each.
  const glass = () => bo.ask('glass', { day })
  const rung = glass()
  assert.deepEqual(rung.mabel, { lines: [1, 1, 0, 0] })
  assert.deepEqual(
    rung.lines.filter((x) => !x.id).map((x) => [x.ball, x.name]),
    [0, 1].map((ball) => [ball, 'Mabel']),
  )
  // They are shots nobody had thrown. She says the same after a restart, and a friend
  // who comes later rubs nothing out.
  const drawn = (view) => view.lines.map((x) => x.ball + '/' + shotAt(x))
  assert.equal(new Set(drawn(rung)).size, 6)
  l.reopen()
  assert.deepEqual(glass(), rung)
  cy.look(looking(today, 3, cy.look([]).from))
  for (const line of drawn(rung)) assert.ok(drawn(glass()).includes(line), line)
  assert.equal(glass().friends, 2)
})

test('a record from when she kept players waiting still loads, with what she had brought by then', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  l.around(ada, bo)
  l.crew(OWLS, ada, bo)
  ada.look(looking(today))
  bo.look(looking(today, 1, 2))
  // She had rung Ada, and Bo was to hear from her in three hours. Nobody waits for that now.
  const lines = [[], [], [3, 4], [5]]
  l.rewrite((record) => (record.days[day].runs[ada.id].mabel = { at: noon(today), lines }))
  l.wind(5 * hour)
  l.reopen()
  const view = ada.ask('glass', { day })
  assert.deepEqual(view.mabel, { lines: [0, 0, 2, 1] }, 'picked at random, as they were')
  assert.equal(view.lines.filter((x) => !x.id).length, 3)
  assert.equal('mabel' in bo.ask('glass', { day }), false)
  assert.equal(ada.crack(run(today, 0).actions).ball, 0)
  assert.equal(ada.ask('table', { day, crew: ada.ask('me').crews[0].code }).rows[0].on.mabel, true)
})

test('with nothing to bring Mabel does not ring, and she can be made to where she has', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  l.crew(OWLS, ada, bo, cy)
  const [first, second] = [throwing(3, 9), throwing(21, 15)]
  ada.look(first)
  // Two have been at balls 1 and 2 before Bo looks at the others, with different chalk.
  cy.look([])
  l.rewrite((record) => (record.days[day].runs[cy.id].from = 0))
  l.reopen()
  cy.look(second)
  bo.look(looking(today, 1, 2))
  const view = bo.ask('daily', { day })
  assert.equal(view.stage, 'glass')
  assert.equal('mabel' in view, false)
  assert.deepEqual(bo.ask('ring', { day }), { mabel: null })
  assert.ok(bo.ask('glass', { day }).lines.every((x) => x.id))

  // Another part of the game may have earned her call.
  const other = league()
  const [di, eve] = other.old(DI, EVE)
  other.around(di, eve)
  other.crew(OWLS, di, eve)
  assert.throws(() => di.ask('ring', { day }), code('sealed', 403))
  di.look(looking(today))
  assert.equal('mabel' in di.ask('daily', { day }), false)
  const rung = { mabel: { lines: [0, 0, 2, 2] } }
  assert.deepEqual(di.ask('ring', { day }), rung, 'at random, whoever asks')
  const { lines } = di.ask('glass', { day })
  assert.equal(lines.filter((x) => !x.id).length, 4)
  assert.deepEqual(di.ask('ring', { day }), rung, 'once a day')
  assert.deepEqual(di.ask('glass', { day }).lines, lines)
})

test('the figures on the glass are the ones measured for the chalk that is on it', () => {
  const l = league()
  const [ada, bo, cy, di] = l.old(ADA, BO, CY, DI)
  l.crew(OWLS, ada, bo, cy, di)
  const { seed, rules } = vault(secret, today)
  const lock = lockOf(seed, rules)
  ada.look(looking(today))
  const check = () => {
    const { lines, odds } = ada.ask('glass', { day })
    const glass = [0, 1, 2, 3].map((ball) => lines.filter((x) => x.ball === ball).map(shotAt))
    assert.equal(odds.now, lock.run(glass, 'button').open)
    pressing(lock, glass, odds.now)
    return odds
  }
  const alone = check()
  // Three more of the crew could come, and the first of them makes a difference.
  const come = ({ friends }) => friends.map((x) => x.friends)
  assert.deepEqual(come(alone), [1, 3])
  assert.ok(alone.friends[1].open > alone.now, JSON.stringify(alone))
  assert.deepEqual(ada.ask('glass', { day }).odds, alone, 'the same glass has the same figures')
  // Bo thinks before he throws, so his chalk is of some use.
  bo.look(latter(throwing(...lock.look(2, 8, dice(7)))))
  const two = check()
  assert.ok(two.now > alone.now, `${alone.now} and ${two.now}`)
  assert.deepEqual(come(two), [1, 2], 'no more is promised than there are to come')
  cy.look([])
  cy.look(looking(today, 2, cy.look([]).from))
  assert.deepEqual(come(check()), [1], 'whoever has begun to look has yet to bring anything')
  di.look(looking(today, 3, di.look([]).from))
  assert.equal(ada.ask('glass', { day }).friends, 3)
  assert.deepEqual(Object.keys(check()), ['now', 'sure'], 'and nothing at all once they have all been')
})

test('nobody is told of friends they do not have, nor of chalk that can no longer come', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  l.crew(OWLS, bo, cy)
  /** How many friends the figures are for, and the half that the next of them will get. */
  const still = (who, on = day) => {
    const { odds, next } = who.ask('glass', { day: on })
    return [odds.friends?.map((x) => x.friends), next]
  }
  // Without a crew there is nobody to wait for, and in a crew of two there is one.
  ada.look(looking(today))
  assert.deepEqual(still(ada), [undefined, undefined])
  bo.look(looking(today, 1))
  assert.deepEqual(still(bo), [[1], 2])
  // On an old paper nobody is still to come.
  const old = dayName(today - 2)
  bo.look(looking(today - 2, 1), old)
  assert.deepEqual(still(bo, old), [undefined, undefined])
  // Nor in the morning, for as long as last night goes on somewhere further west.
  l.wind(-4 * hour)
  const last = dayName(today - 1)
  bo.look(looking(today - 1, 1), last, true)
  assert.deepEqual(still(bo, last), [[1], 2])
  const { odds, next } = bo.ask('glass', { day: last, late: true })
  assert.deepEqual([odds.friends, next], [undefined, undefined])
  l.wind(4 * hour)
  // And once a run is under way the chalk stays as it is.
  bo.crack(setup(today, 0).slice(0, 1))
  assert.deepEqual(still(bo), [undefined, undefined])
})

test('a dark ball is promised to whoever comes next only while that is settled', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  l.around(ada, bo, cy)
  const crew = l.crew(OWLS, ada, bo, cy)
  const { next, lines } = (ada.look(looking(today)), ada.ask('glass', { day }))
  assert.deepEqual([next, new Set(lines.map((x) => x.ball))], [2, new Set([0, 1])])
  // Once Bo has begun with that half, Cy will be given the other one.
  assert.equal(bo.look([]).from, 2)
  const after = () => ada.ask('glass', { day }).next
  assert.equal(after(), undefined)
  bo.look(looking(today, 1, 2))
  assert.deepEqual([after(), cy.look([]).from], [0, 0])
  // Somebody who has never looked anywhere is no exception, and gets the half that fewer have.
  cy.look(looking(today, 2, 0))
  l.enroll(DI).ask('join', { code: crew })
  assert.equal(after(), 2)
})

test('a certain way is certain: thrown for real it opens the lock on that ball, and nothing shorter does', () => {
  /** The fewest balls that light the picture by these lines, through the rules the game
   * is played by, and the lines. Every line on every ball is tried after every other. */
  function fewest(seed, rules, glass) {
    let runs = [{ g: start(seed, undefined, rules), way: [] }]
    for (const [ball, lines] of glass.entries()) {
      // A ball may be thrown away. Nothing it lights is counted on.
      const next = runs.map(({ g, way }) => ({ g: { ...g, step: g.step + 1 }, way }))
      for (const { g, way } of runs)
        for (const shot of lines)
          try {
            const thrown = advance(g, { type: 'drop', ...shots[shot] })
            next.push({ g: thrown, way: [...way, { ball, ...shots[shot] }] })
          } catch {
            // The house does not allow it any more.
          }
      const done = next.find(({ g }) => rules.job.want.every((id) => g.tags.includes(id)))
      if (done) return { balls: ball + 1, way: done.way }
      // Two runs that have lit the same and may throw the same go on as one.
      const same = ({ g }) => String([[...g.tags].sort(), '/', g.chutes, '/', g.nudged])
      runs = [...new Map(next.map((run) => [same(run), run])).values()]
    }
    return { balls: 0, way: [] }
  }
  // The demo's ten nights, by the date on which somebody tries it, and a month of others.
  const some = (many, first, secret) => Array.from({ length: many }, (_, i) => vault(secret, first + i))
  const nights = [
    ...[today - 4, today, today + 9].flatMap((first) => some(10, first, goodSecret(first))),
    ...some(30, today, secret),
  ]
  const seen = new Set()
  for (const [i, { seed, rules }] of nights.entries()) {
    const lock = lockOf(seed, rules)
    const R = dice(i)
    for (let k = 0; k < 6; k++) {
      const glass = [[], [], [], []]
      for (const half of [0, 1, 0, 1].slice(0, 1 + (k % 4)))
        lock.chalk(glass, lock.halves[half], lock.look(lock.halves[half], 2, R))
      if (k > 2)
        for (const [ball, hers] of lock.ring(glass, lock.halves[0], R).entries()) glass[ball].push(...hers)
      const { balls, way } = fewest(seed, rules, glass)
      assert.equal(lock.sure(glass), balls, seed + ' ' + rules.blurb + JSON.stringify(glass))
      seen.add(balls)
      // And with real balls, not the ones in the table.
      if (k > 3 || !balls) continue
      const hits = way.flatMap((x) => shoot(seed, x.ball, x.lane, x.rail, x.nudge).hits)
      assert.ok(rules.job.want.every((id) => hits.includes(id)) && way.at(-1).ball === balls - 1)
    }
  }
  for (const balls of [0, 2, 3, 4]) assert.ok(seen.has(balls), String([...seen]))
})

test('a run counts once, only after a look, and comes to what it came to here', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  const crew = l.crew(OWLS, ada, bo)
  const opens = run(today, 3)
  assert.throws(() => ada.crack(opens.actions), code('sealed', 403), 'look first')
  assert.throws(() => ada.crack([]), code('sealed', 403))
  ada.look(looking(today))
  assert.deepEqual(ada.crack([]), { kind: 'crack', from: 0, playing: [] })
  assert.equal(ada.ask('daily', { day }).playing, undefined, 'looking in is not going in')

  // It is kept from the first ball. No other start is taken from this tab or any other.
  const balls = opens.actions.slice(0, 3)
  assert.deepEqual(ada.crack(balls.slice(0, 1)), { kind: 'crack', from: 0, playing: balls.slice(0, 1) })
  l.reopen()
  assert.deepEqual(ada.ask('daily', { day }).playing, { kind: 'crack', actions: balls.slice(0, 1) })
  const other = { ...balls[0], lane: (balls[0].lane + 1) % 5 }
  assert.throws(() => ada.crack([other]), code('diverged'))
  assert.deepEqual(ada.crack([]).playing, balls.slice(0, 1), 'a tab that is behind is told how far it is')
  ada.crack(balls.slice(0, 2))
  assert.equal(bo.ask('table', { day, crew }).rows[0].cracked, false)
  assert.throws(() => ada.crack([...balls, balls[0]]), code('illegal'), 'the balls left are not thrown')
  // The result is there when the lock opens, and nothing comes after it.
  const last = { kind: 'crack', from: 0, ball: 3 }
  assert.deepEqual(ada.crack(balls), last)
  assert.equal(ada.ask('daily', { day }).stage, 'done')
  assert.equal(bo.ask('table', { day, crew }).rows[0].cracked, true)
  assert.deepEqual(ada.crack(balls), last, 'an answer that was lost is given again')
  for (const actions of [[...balls, balls[0]], ...[run(today, 2), run(today, 0)].map((g) => g.actions)])
    assert.throws(() => ada.crack(actions), { message: 'You have had your go at this one.' })
  const { crack, playing, payroll } = ada.ask('daily', { day })
  assert.deepEqual([crack.ball, crack.actions, playing, payroll], [3, balls, undefined, 1])
  // Whoever is done hears how few balls it can be done in, and nobody before them.
  const best = [1, 2, 3].find((ball) => {
    try {
      return setup(today, ball)
    } catch {
      return false
    }
  })
  assert.deepEqual([ada.ask('daily', { day }).best, 'best' in bo.ask('daily', { day })], [best, false])

  // A lock that holds is a result too.
  bo.look(looking(today, 1, bo.look([]).from))
  assert.deepEqual(bo.crack(run(today, 0).actions), { kind: 'crack', from: 2, ball: 0 })
  assert.equal(bo.ask('daily', { day }).payroll, 0)
})

test('a ball that has left the chute is taken, and nobody throws it again', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  const crew = l.crew(OWLS, ada, bo)
  ada.look(looking(today))
  const up = (actions, more) => ada.ask('play', { day, kind: 'crack', actions, air: true, ...more })
  const [a, b] = run(today, 0).actions
  const other = { type: 'drop', lane: (a.lane + 1) % 5, rail: 1, nudge: 0 }
  assert.deepEqual(up([{ ...a, nudge: 0 }]).playing, [{ ...a, nudge: 0 }])
  // Another tab, or a telephone, sees that it is falling and cannot throw another.
  l.reopen()
  assert.deepEqual(ada.ask('daily', { day }).playing, {
    kind: 'crack',
    actions: [{ ...a, nudge: 0 }],
    air: true,
  })
  assert.throws(() => up([other]), code('diverged'))
  assert.throws(() => ada.crack([other]), code('diverged'))
  // Its one nudge can still be given while it falls, and only once.
  const nudged = { type: 'drop', lane: a.lane, rail: a.rail, nudge: 1 }
  up([nudged])
  assert.throws(() => up([{ ...nudged, nudge: -1 }]), code('diverged'))
  assert.throws(() => up([{ ...nudged, nudge: 0 }]), code('diverged'))
  ada.crack([nudged])
  const landed = { kind: 'crack', actions: [nudged] }
  assert.deepEqual(ada.ask('daily', { day }).playing, landed)
  // A call that comes late does not lift a ball that is down.
  up([nudged])
  assert.deepEqual(ada.ask('daily', { day }).playing, landed)
  assert.throws(() => up([{ ...nudged, nudge: 0 }]), code('diverged'))
  // The next ball says that the one before it has landed.
  up([nudged, b])
  assert.deepEqual(ada.ask('daily', { day }).playing.actions, [nudged, b])
  assert.throws(() => up([other, b]), code('diverged'))
  up([], undefined)
  assert.equal(ada.ask('daily', { day }).playing.actions.length, 2, 'and no call takes one back')

  // Nobody has been in until the ball that opens the lock, or the last, is down.
  const opens = run(today, 2, 3).actions
  bo.look(looking(today, 1, bo.look([]).from))
  bo.ask('play', { day, kind: 'crack', actions: opens, air: true })
  assert.equal(bo.ask('daily', { day }).stage, 'glass')
  assert.equal(row(ada.ask('table', { day, crew }), bo).cracked, false)
  assert.equal(bo.crack(opens).ball, 2)
  assert.equal(row(ada.ask('table', { day, crew }), bo).cracked, true)
  // A look goes the same way.
  const [cy] = l.old(CY)
  const mine = looking(today, 2)
  cy.ask('play', { day, kind: 'look', actions: mine.slice(0, 1), air: true })
  assert.equal(cy.ask('daily', { day }).playing.air, true)
  assert.throws(() => cy.look([{ ...mine[0], rail: -mine[0].rail }, mine[1]]), code('diverged'))
  cy.look(mine)
  assert.equal(cy.ask('daily', { day }).stage, 'glass')
})

test('the chalk stays as it was at the first ball, for the glass, the credits and the table', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  const crew = l.crew(OWLS, ada, bo, cy)
  ada.look(looking(today))
  const glass = () => ada.ask('glass', { day })
  const before = glass()
  const held = run(today, 0).actions
  ada.crack(held.slice(0, 1))
  // Bo looks while Ada is in there, and throws the very shot she is about to.
  const { from } = bo.look([])
  assert.equal(from, 2)
  bo.look(held.slice(2))
  assert.deepEqual(glass().lines, before.lines)
  assert.equal(ada.ask('daily', { day }).looks.length, 1, 'though it is known that he looked')
  l.wind(5 * hour)
  l.reopen()
  assert.deepEqual(glass().lines, before.lines)
  ada.crack(held)
  const { crack } = ada.ask('daily', { day })
  assert.ok(!crack.by.includes(bo.id), 'nobody is credited with a shot they threw afterwards')
  assert.equal(crack.on.friends, 0)
  assert.equal(crack.sure, before.odds.sure, 'and what the chalk could do is taken down as it was')
  assert.deepEqual(row(ada.ask('table', { day, crew }), ada).on, crack.on)
  // Whoever has not gone in goes on reading everything.
  assert.equal(cy.ask('daily', { day }).looks.length, 2)
  cy.look(looking(today, 4, cy.look([]).from))
  assert.equal(cy.ask('glass', { day }).friends, 2)
})

test('two who throw the same shot are both named on it', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  l.crew(OWLS, ada, bo, cy)
  const same = looking(today, 1)
  ada.look(same)
  cy.look([])
  l.rewrite((record) => (record.days[day].runs[cy.id].from = 0))
  l.reopen()
  cy.look([same[0], looking(today, 2)[1]])
  bo.look(looking(today, 1, 2))
  const on = (who) => who.ask('glass', { day }).lines.find((x) => !x.ball && shotAt(x) === shotAt(same[0]))
  assert.deepEqual([on(bo).name, on(bo).also], [ADA, [{ id: cy.id, name: CY }]])
  assert.deepEqual([on(cy).you, on(cy).also], [true, [{ id: ada.id, name: ADA }]])
})

test('the news can say what a friend was the first to light, once a player has looked', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  l.crew(OWLS, ada, bo, cy)
  const { seed, rules } = vault(secret, today)
  const lock = lockOf(seed, rules)
  const lit = (ball, actions) => {
    const mask = actions.reduce((m, a, i) => m | lock.lights[ball + i][shotAt(a)], 0)
    return lock.want.filter((_, i) => mask & (1 << i))
  }
  // Ada's two light nothing at all, so whatever Bo's light he was the first to.
  const none = [0, 1].map((ball) => throwing(shots.findIndex((_, shot) => !lock.lights[ball][shot]))[0])
  const some = latter(throwing(...lock.look(2, 40, dice(1))))
  ada.look(none)
  const hers = ada.ask('glass', { day }).lines.filter((x) => !x.id)
  bo.look(some)
  assert.ok(lit(2, some).length)
  const [seen] = ada.ask('daily', { day }).looks
  const known = new Set(hers.flatMap((x) => x.lit))
  // Mabel rang Ada before Bo looked. What she had brought was no find of his.
  assert.deepEqual(
    seen.found ?? [],
    lit(2, some).filter((id) => !known.has(id)),
  )
  const { looks } = cy.ask('daily', { day })
  assert.ok(
    looks.every((x) => !('found' in x)),
    'and nothing of it before one\u2019s own look',
  )
})

/** The league's lock of a night, and the wanted symbols that some shots light on some balls. */
function lights(n) {
  const { seed, rules } = vault(secret, n)
  const lock = lockOf(seed, rules)
  const lit = (from, list) => {
    const mask = list.reduce((m, shot, i) => m | lock.lights[from + i][shot], 0)
    return lock.want.filter((_, i) => mask & (1 << i))
  }
  /** Two shots down two chutes, from ball `from` on, that light exactly these. */
  const pair = (from, ...want) => {
    for (const [a, one] of shots.entries())
      for (const [b, two] of shots.entries())
        if (one.lane !== two.lane && String(lit(from, [a, b])) === String(want)) return [a, b]
    assert.fail(`Nothing from ball ${from + 1} lights ${want}`)
  }
  return { lock, lit, pair }
}

test('before a look the paper says what a crew has not found, by symbol and nothing else', () => {
  const { lock, pair } = lights(today)
  const [one, two, three] = lock.want
  const start = () => {
    const l = league()
    const [ada, bo, cy, di] = l.old(ADA, BO, CY, DI)
    const crew = l.crew(OWLS, ada, bo, cy, di)
    return { l, ada, bo, cy, di, crew, job: (who) => who.ask('daily', { day }).job }
  }
  // Nobody has been: there is nothing to say yet.
  const { l, ada, bo, cy, di, crew, job } = start()
  assert.equal(job(ada), undefined)
  ada.look(throwing(...pair(0, one)))
  assert.deepEqual(job(bo), { missing: [two, three] })
  assert.deepEqual(job(ada), undefined, 'and not to whoever has looked')
  // Whoever holds an invitation could sit down and read as much.
  assert.deepEqual(l.call('daily', { day, crew }).job, { missing: [two, three] })
  assert.equal(l.call('daily', { day }).job, undefined)
  bo.look(throwing(...pair(2, one, two)))
  assert.deepEqual(job(cy), { missing: [three] })
  // Not a word about where: no ball, no chute, nobody's name.
  assert.deepEqual(Object.keys(cy.ask('daily', { day })).sort(), [
    ...['day', 'from', 'job', 'looks', 'rules', 'seed', 'seen', 'stage'],
  ])

  // With every symbol found it is the way in that is missing, for as long as these two balls can bring one.
  cy.look(throwing(...pair(cy.look([]).from, three)))
  const chalk = [0, 1, 2, 3].map((ball) =>
    cy
      .ask('glass', { day })
      .lines.filter((x) => x.ball === ball && x.id)
      .map(shotAt),
  )
  const { from } = di.look([])
  const now = lock.sure(chalk)
  const best = lock.sure(chalk.map((on, i) => (i === from || i === from + 1 ? [...shots.keys()] : on)))
  assert.ok(best && best < (now || 5), 'the test is about a board where they can')
  assert.deepEqual(job(di), { way: now ? 'shorter' : 'any' })

  // Two balls that open it leave nothing shorter to look for, and the paper promises nothing.
  const other = start()
  other.ada.look(throwing(...pair(0, ...lock.want)))
  assert.equal(other.ada.ask('glass', { day }).odds.sure, 2)
  if (!lock.lights[0].includes(lock.whole)) assert.deepEqual(other.job(other.bo), {})
})

test('a player hears once what their own look was the first to light', () => {
  const { lock, pair } = lights(today)
  const [one, two, three] = lock.want
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  l.crew(OWLS, ada, bo, cy)
  const found = (who) => who.ask('daily', { day }).found
  ada.look(throwing(...pair(0, one)))
  // The first to look found nothing that anybody was looking for.
  assert.deepEqual(found(ada), [])
  l.wind(60000)
  bo.look(throwing(...pair(2, one, two)))
  assert.deepEqual(found(bo), [two])
  // Each of them can tell who was there before whom.
  const at = (who) => who.ask('daily', { day }).at
  assert.deepEqual([at(ada), at(bo), at(cy)], [l.now() - 60000, l.now(), undefined])
  cy.look(throwing(...pair(cy.look([]).from, two)))
  assert.deepEqual(found(cy), [], 'Bo was there before')
  // And it stays so, whoever looks after them.
  assert.deepEqual([found(ada), found(bo)], [[], [two]])
  assert.ok(![ada, bo, cy].some((who) => found(who).includes(three)))
})

test('the shots that opened a vault are for whoever has opened it, signed, each of them once', () => {
  // An hour into the day, and nobody on Earth has the next paper.
  const l = league({ at: today * dayLong + hour })
  const [ada, bo, cy, di, eve] = l.old(ADA, BO, CY, DI, EVE)
  l.around(ada, bo, cy, di, eve)
  l.crew(OWLS, ada, bo, cy, di, eve)
  const { lock } = lights(today)
  for (const [i, who] of [ada, bo, cy, di, eve].entries()) who.look(looking(today, 30 + i, who.look([]).from))
  const sealed = (who) =>
    assert.throws(() => who.ask('openings', { day }), code('sealed', 403), 'before their own is open')
  sealed(ada)
  const [mine, theirs, held] = [run(today, 3), run(today, 2), run(today, 0)].map((g) => g.actions)
  bo.crack(theirs)
  sealed(ada)
  ada.crack(mine)
  // Cy throws Bo's run after him, and Di's vault holds. Eve has not been in yet.
  cy.crack(theirs)
  di.crack(held)
  for (const who of [di, eve]) sealed(who)

  const { runs, lines } = ada.ask('openings', { day })
  assert.deepEqual(runs, [
    { id: ada.id, name: ADA, you: true, ball: 3 },
    { id: bo.id, name: BO, ball: 2 },
    { id: cy.id, name: CY, ball: 2 },
    { id: di.id, name: DI, ball: 0 },
  ])
  const on = (ball) => lines.filter((x) => x.ball === ball)
  const chalk = ada.ask('glass', { day }).lines
  for (const ball of [0, 1, 2, 3]) {
    const thrown = [mine[ball], theirs[ball], held[ball]].filter(Boolean).map(shotAt)
    assert.deepEqual(on(ball).map(shotAt), [...new Set(thrown)], 'ball ' + (ball + 1))
    for (const x of on(ball)) {
      assert.deepEqual(
        x.lit,
        lock.want.filter((_, i) => lock.lights[ball][shotAt(x)] & (1 << i)),
      )
      // Whoever threw a shot after somebody else is named behind them.
      if (x.id === bo.id) assert.deepEqual(x.also, [{ id: cy.id, name: CY }])
    }
  }
  // Four balls that did not open it are on it as well, under the name of whoever threw them.
  for (const [ball, a] of held.entries()) {
    const x = on(ball).find((x) => shotAt(x) === shotAt(a))
    assert.ok([x, ...(x.also ?? [])].some((p) => p.id === di.id))
  }
  // A shot nobody had chalked is marked as its owner's.
  const known = (x) => chalk.some((c) => c.ball === x.ball && shotAt(c) === shotAt(x))
  assert.ok(lines.some((x) => x.own) && lines.every((x) => !(x.own && known(x))))
  assert.ok(lines.filter((x) => !known(x)).every((x) => x.own))

  // Whoever was held sees the chalk as it was, tonight. Tomorrow it is on the glass to go back with,
  // and the rest is shown once that has opened it.
  const shown = (who, late) =>
    who.ask('glass', { day, ...(late ? { late } : {}) }).lines.map((x) => x.ball + ' ' + shotAt(x))
  const all = theirs.map((a, ball) => ball + ' ' + shotAt(a))
  const before = shown(di, true)
  assert.ok(all.some((x) => !before.includes(x)))
  l.set(today * dayLong + 23 * hour)
  assert.deepEqual(shown(di), before)
  assert.ok(
    all.every((x) => shown(di, true).includes(x)),
    'a page may say that its paper is an old one',
  )
  sealed(di)
  di.crack(mine, day, true)
  assert.deepEqual(
    di.ask('openings', { day }).runs.map((x) => [x.name, x.ball]),
    [
      [DI, 3],
      [BO, 2],
      [ADA, 3],
      [CY, 2],
    ],
  )
  // A late opening is nobody's but the player's, and so are the shots that did it.
  const after = ada.ask('openings', { day })
  assert.deepEqual(
    after.runs.map((x) => x.ball),
    [3, 2, 2, 0],
  )
  assert.equal(after.lines.length, lines.length)
})

test('however many have been at a vault, whoever opened it sees the shots of each of them', () => {
  const l = league()
  const names = 'Magpie Fingers Otter Hatpin Walnut Moth Fox Pigeon Button Weasel'.split(' ')
  const all = l.old(...names.map((name) => 'Velvet ' + name))
  l.crew(OWLS, ...all.slice(0, 5))
  l.crew(HATS, all[0], ...all.slice(5))
  for (const [i, who] of all.entries()) {
    who.look(looking(today, i, who.look([]).from))
    who.crack(run(today, i % 3 ? 3 : i ? 0 : 2, i).actions)
  }
  const { runs, lines } = all[0].ask('openings', { day })
  assert.equal(runs.length, all.length)
  for (const { id, ball } of runs)
    assert.equal(lines.filter((x) => [x, ...(x.also ?? [])].some((p) => p.id === id)).length, ball || 4)
})

test('a vault that held can be gone back for from the next day on, until it opens', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  const crew = l.crew(OWLS, ada, bo, cy)
  for (const [i, who] of [ada, bo, cy].entries()) who.look(looking(today, i, who.look([]).from))
  const [held, again, opens, theirs] = [run(today, 0), run(today, 0, 1), run(today, 3), run(today, 2)]
  ada.crack(held.actions)
  bo.crack(theirs.actions)
  cy.crack(run(today, 0, 2).actions)
  const go = (actions, late = true) => ada.crack(actions, day, late)
  // Not today: it was one go. A page that says its paper is old is not believed
  // before that day is over anywhere.
  const counted = { message: 'You have had your go at this one.' }
  assert.throws(() => go(opens.actions, false), counted)
  l.set(today * dayLong)
  assert.throws(() => go(opens.actions), counted)
  l.set(noon(today + 1))
  const views = () =>
    ['table', 'week'].map((op) => JSON.stringify(bo.ask(op, { day, ...about(op, crew) }))).join()
  const before = views()
  assert.equal(ada.ask('daily', { day }).paid, undefined)

  // On the glass by now: what was thrown to crack it, by Ada herself and by whoever did.
  const { lines, odds } = ada.ask('glass', { day })
  const has = (g) =>
    g.actions.every((a, ball) => lines.some((x) => x.ball === ball && shotAt(x) === shotAt(a)))
  assert.deepEqual([has(held), has(theirs)], [true, true])
  assert.equal(odds.sure, 2)
  assert.deepEqual(Object.keys(odds), ['now', 'sure'])

  // It is a run like any other, kept as it goes, and one that holds leaves nothing.
  go(again.actions.slice(0, 2))
  assert.deepEqual(ada.ask('daily', { day }).playing, {
    kind: 'crack',
    actions: again.actions.slice(0, 2),
    again: true,
  })
  assert.throws(() => go(opens.actions), code('diverged'))
  assert.deepEqual(go(again.actions), { kind: 'crack', from: 0, ball: 0 })
  assert.equal(ada.ask('daily', { day }).playing, undefined)
  assert.equal(ada.ask('daily', { day }).payroll, 0)
  const paid = go(opens.actions)
  assert.deepEqual(paid, { kind: 'crack', from: 0, ball: 3 })
  assert.deepEqual(go(opens.actions), paid, 'an answer that was lost is given again')
  assert.throws(() => go(theirs.actions), counted, 'and once it is open there is nothing to go back for')

  // It pays the person who was waiting, and changes nothing about that night.
  const view = ada.ask('daily', { day })
  assert.deepEqual([view.crack.ball, view.paid.ball, view.payroll, view.stage], [0, 3, 1, 'done'])
  assert.equal(views(), before)
  assert.equal(row(ada.ask('table', { day, crew }), ada).ball, 0)
  const back = ada.ask('week', { day: dayName(today + 1) }).back[0]
  assert.deepEqual([back.day, back.ball, back.paid], [day, 0, 3])
  l.reopen()
  assert.equal(ada.ask('daily', { day }).paid.ball, 3)
  // Whoever opened it on the night has no reason to.
  assert.throws(() => bo.crack(opens.actions, day, true), counted)
})

test('whoever has paid somebody has paid them for good', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  const paid = () => l.record().players[ada.id].paid ?? []
  for (let n = today - 3; n <= today; n++) {
    const on = dayName(n)
    ada.look(looking(n), on)
    ada.crack(run(n, n === today ? 0 : 3).actions, on)
  }
  assert.equal(ada.ask('daily', { day }).payroll, 3)
  // A month later the same three are owed again, and still are among those who were paid.
  const later = today + 27
  l.set(noon(later))
  ada.look(looking(later), dayName(later))
  assert.equal(ada.crack(run(later, 2).actions, dayName(later)).ball, 2)
  assert.equal(ada.ask('daily', { day: dayName(later) }).payroll, 3)
  assert.equal(new Set(paid()).size, 3)
  // And their page has them by name, whichever night it is, to read what they wrote again.
  assert.deepEqual(ada.ask('week', { day: dayName(later) }).paid, paid())
  assert.deepEqual(bo.ask('week', { day: dayName(later) }).paid, [])
})

test('the next paper says what friends made of a night, to whoever had had their go at it', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  l.crew(OWLS, ada, bo, cy)
  for (const who of [ada, bo, cy]) who.look(looking(today, 1, who.look([]).from))
  ada.crack(run(today, 0).actions)
  // Bo goes in after her, and Cy never does.
  bo.crack(run(today, 3).actions)
  l.set(noon(today + 1))
  const next = { day: dayName(today + 1) }
  const { eve } = ada.ask('week', next)
  assert.equal(eve.day, day)
  assert.deepEqual(
    eve.runs.map((r) => [r.name, r.ball, r.by.length]),
    [[BO, 3, 3]],
  )
  // To somebody who can still play it, it is as sealed as it was.
  assert.equal('eve' in cy.ask('week', next), false)
  assert.equal('eve' in ada.ask('week', { day: dayName(today) }), false, 'nor is there one before the first')
})

test('the first paper of a week says how the last one ended', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  const crew = l.crew(OWLS, ada, bo)
  const sunday = today - 1
  for (const [n, ball] of [
    [sunday - 1, 2],
    [sunday, 0],
  ]) {
    l.set(noon(n))
    ada.look(looking(n), dayName(n))
    ada.crack(run(n, ball).actions, dayName(n))
  }
  l.set(noon(today))
  const { last, members } = ada.ask('week', { day, crew })
  const chance = [sunday - 1, sunday].reduce(
    (sum, n) => sum + ada.ask('daily', { day: dayName(n) }).crack.chance,
    0,
  )
  assert.deepEqual(last, [
    {
      id: ada.id,
      name: ADA,
      you: true,
      played: 2,
      opened: 1,
      balls: 2,
      chance: Math.round(10 * chance) / 10,
    },
  ])
  assert.deepEqual(
    members.map((m) => m.played),
    [0, 0],
  )
})

test('nothing a page says about a result is believed', () => {
  const l = league()
  const [ada] = l.old(ADA)
  const crew = l.crew(OWLS, ada)
  ada.look(looking(today))
  const before = JSON.stringify(l.record())
  const good = run(today, 4).actions
  const swap = (i, change) => good.map((a, at) => (at === i ? { ...a, ...change } : a))
  const bad = [
    [...good, good.at(-1)],
    Array(limits.actions + 1).fill(good[0]),
    ...[{ lane: 5 }, { lane: -1 }, { lane: 1.5 }, { lane: '1' }, { lane: null }].map((x) => swap(0, x)),
    ...[{ rail: 0 }, { rail: 2 }, { rail: '1' }, { nudge: 2 }, { nudge: true }].map((x) => swap(1, x)),
    // Nothing lies behind the lock, and no other game can be played from it.
    ...['getaway', 'reels'].map((mode) => [...good, { type: 'choose', mode }]),
    [good[0], { type: 'volley', wide: true, rail: 1 }],
    // Fields the rules never read would be kept and shown to a whole crew.
    ...[{ ball: 1 }, { cracked: true }, { note: 'hello-crew' }, { lit: 7 }].map((x) => swap(1, x)),
    ...[{ type: 'win' }, { type: 'DROP' }, { type: '' }, { type: 7 }].map((x) => swap(0, x)),
    [{ type: 'choose', mode: 'getaway' }, ...good],
    [good],
    good.map((a) => JSON.stringify(a)),
    ...[[null], [7], 'drop', { 0: good[0], length: 1 }, { ...good }, null, undefined, 7],
    [JSON.parse('{"type":"drop","lane":0,"rail":1,"__proto__":{"nudge":1}}'), ...good.slice(1)],
    [Object.assign(Object.create({ type: 'drop' }), { lane: 0, rail: 1 }), ...good.slice(1)],
  ]
  for (const actions of bad) {
    assert.throws(() => ada.crack(actions), code('illegal', 400), JSON.stringify(actions)?.slice(0, 90))
    assert.equal(JSON.stringify(l.record()), before)
  }
  // The drop feel is one of them: the league plays every ball the way the board is printed.
  for (const extra of [
    { ball: 1 },
    { take: 99999 },
    { result: 'open' },
    { half: 2 },
    { from: 2 },
    { physics: 'save' },
  ])
    assert.throws(() => ada.ask('play', { day, kind: 'crack', actions: good, ...extra }), code('invalid'))
  for (const kind of ['blind', 'inside', 'done', '', null, 7, ['crack'], undefined])
    assert.throws(() => ada.ask('play', { day, kind, actions: good }), code('invalid'), String(kind))
  for (const flag of ['late', 'air'])
    for (const value of [false, 1, 'yes', null])
      assert.throws(
        () => ada.ask('play', { day, kind: 'crack', actions: good, [flag]: value }),
        code('invalid'),
      )
  assert.equal(JSON.stringify(l.record()), before)
  // The house rules of the night are part of it. This one lets each chute work once.
  let n = today
  while (!vault(secret, n).rules.once) n++
  const ruled = league({ at: noon(n) })
  const bo = ruled.enroll(BO)
  bo.look(looking(n), dayName(n))
  const twice = [
    { type: 'drop', lane: 2, rail: 1 },
    { type: 'drop', lane: 2, rail: -1 },
  ]
  assert.throws(() => bo.crack(twice, dayName(n)), code('illegal'))
  // What is kept is the inputs as the rules read them, in one fixed spelling.
  assert.equal(ada.crack(good).ball, 4)
  const kept = l.record().days[day].runs[ada.id].crack.actions
  assert.deepEqual(kept, good)
  for (const a of kept) assert.deepEqual(Object.keys(a), ['type', ...Object.keys(a).slice(1).sort()])
  assert.equal(row(ada.ask('table', { day, crew }), ada).ball, 4)
})

test('a run says whose chalk it went down, and chalk nobody threw is nobody\u2019s', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  l.crew(OWLS, ada, bo)
  const balls = setup(today, 0)
  // Bo has shown ball 3 of this run and another ball 4. Ada threw its first ball herself.
  const spare = [0, 1, 2, 3, 4].find((lane) => balls.every((a) => a.lane !== lane))
  ada.look([balls[0], { ...balls[1], lane: spare }])
  bo.look(latter([balls[2], { ...balls[3], lane: spare }]))
  const { lines, mabel } = ada.ask('glass', { day })
  // The other two go where nobody has been, and light nothing.
  const lock = lockOf(vault(secret, today).seed, vault(secret, today).rules)
  const used = [balls[0].lane, balls[2].lane]
  const wild = (ball) => {
    const seen = lines.filter((x) => x.ball === ball).map(shotAt)
    const free = shots.map((s, shot) => !used.includes(s.lane) && !seen.includes(shot))
    const shot = free.findIndex((ok, shot) => ok && !lock.lights[ball][shot])
    used.push(shots[shot].lane)
    return throwing(shot)[0]
  }
  ada.crack([balls[0], wild(1), balls[2], wild(3)])
  const { crack } = ada.ask('daily', { day })
  assert.deepEqual(
    [crack.ball, crack.by, crack.on],
    [0, [ada.id, null, bo.id, null], { friends: 1, mabel: !!mabel }],
  )
  // Mabel's chalk is hers, and what there was to go by is what there was when the run began.
  const [cy] = l.old(CY)
  const first = looking(today, 3)
  cy.look(first)
  const hers = (ball) =>
    cy
      .ask('glass', { day })
      .lines.filter((x) => !x.id && x.ball === ball)
      .map((x) => throwing(shotAt(x))[0])
  const mine = hers(2)
    .flatMap((a) => hers(3).map((b) => [...first, a, b]))
    .find((run) => new Set(run.map((a) => a.lane)).size === 4)
  const done = mine.reduce(advance, start(vault(secret, today).seed, undefined, vault(secret, today).rules))
  cy.crack(mine.slice(0, done.landed.length))
  const by = cy.ask('daily', { day }).crack
  assert.deepEqual(by.by, [cy.id, cy.id, 0, 0].slice(0, done.landed.length))
  assert.deepEqual(by.on, { friends: 0, mabel: true })
})

test('results are sealed until one\u2019s own is in, and open to all once the day is over', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  const crew = l.crew(OWLS, ada, bo, cy)
  for (const [i, who] of [ada, bo].entries()) who.look(looking(today, i, who.look([]).from))
  const [a, b] = [run(today, 2), run(today, 0)]
  const on = [ada, bo].map((who, i) => {
    const { lines, friends, mabel, odds } = who.ask('glass', { day })
    const by = [a, b][i].actions.map(
      (x, ball) => lines.find((l) => l.ball === ball && shotAt(l) === shotAt(x))?.id ?? null,
    )
    return { by, on: { friends, mabel: !!mabel }, sure: odds.sure, chance: odds.now }
  })
  ada.crack(a.actions)
  const table = (who) => who.ask('table', { day, crew })
  const sealed = {
    day,
    crew: { code: crew, name: OWLS },
    sealed: true,
    rows: [
      { id: ada.id, name: ADA, you: false, looked: true, cracked: true },
      { id: bo.id, name: BO, you: true, looked: true, cracked: false },
      { id: cy.id, name: CY, you: false, looked: false, cracked: false },
    ],
  }
  assert.deepEqual(table(bo), sealed, 'a look opens the chalk and not the results')
  assert.throws(() => l.enroll(EVE).ask('table', { day, crew }), code('crew', 403))
  bo.crack(b.actions.slice(0, 2))
  assert.equal(table(bo).sealed, true, 'nor does a run that is under way')
  bo.crack(b.actions)
  assert.deepEqual(
    table(bo).rows,
    [
      { ...sealed.rows[0], ball: 2, ...on[0] },
      { ...sealed.rows[1], ball: 0, ...on[1] },
      { ...sealed.rows[2], ball: null },
    ].map(({ cracked, ...r }) => r),
  )
  assert.equal(table(cy).sealed, true)
  // Nobody can play it for the crew any more, so there is nothing left to spoil.
  l.set((today + 1) * dayLong + 12 * hour)
  assert.equal(table(cy).sealed, false)
  assert.deepEqual(
    table(cy).rows.map((r) => r.ball),
    [2, 0, null],
  )
  // But for how it is done, which no table says: Cy can still open this vault from the back issues.
  assert.ok(![bo, cy].some((who) => JSON.stringify(table(who)).includes('lane')))
})

test('nobody reads a crew\u2019s glass and is gone without a trace', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  const crew = l.crew(OWLS, ada)
  ada.look(looking(today))
  const spy = bo
  spy.ask('join', { code: crew })
  spy.look(looking(today, 1, 2))
  assert.equal(spy.ask('glass', { day }).friends, 1)
  spy.crack(run(today, 2).actions)
  spy.ask('leave', { crew })
  assert.throws(() => spy.ask('table', { day, crew }), code('crew', 403))
  // The rest see what was looked at and what came of it, and that they left.
  ada.crack(run(today, 3).actions)
  const left = row(ada.ask('table', { day, crew }), bo)
  assert.deepEqual([left.gone, left.looked, left.ball], [true, true, 2])
  assert.deepEqual(
    ada
      .ask('glass', { day })
      .lines.filter((x) => x.gone)
      .map((x) => x.ball),
    [2, 3],
  )
  assert.equal(ada.ask('week', { day, crew }).members[1].gone, true)
  // Alone again, the spy has nobody's chalk, and what is played elsewhere stays elsewhere.
  assert.equal(spy.ask('glass', { day }).friends, 0)
  const tomorrow = dayName(today + 1)
  spy.look(looking(today + 1), tomorrow)
  assert.deepEqual(ada.ask('daily', { day: tomorrow }).looks, [])
  // Whoever comes back is who they were.
  spy.ask('join', { code: crew })
  assert.equal(row(ada.ask('table', { day, crew }), bo).gone, undefined)
})

test('leaving a crew unreads nothing of its chalk', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  const crew = l.crew(OWLS, ada, bo, cy)
  const opens = run(today, 3).actions
  const spare = [0, 1, 2, 3, 4].find((lane) => opens.every((a) => a.lane !== lane))
  ada.look(opens.slice(0, 2))
  bo.look(latter([opens[2], { ...opens[2], lane: spare }]))
  cy.look(looking(today, 1))
  const read = cy.ask('glass', { day })
  assert.deepEqual([read.friends, read.odds.sure > 0], [2, true])
  // Out of the crew just before the first ball, and back in after the last.
  cy.ask('leave', { crew })
  assert.deepEqual(cy.ask('glass', { day }).lines, read.lines)
  l.reopen()
  assert.equal(cy.crack(opens).ball, 3)
  cy.ask('join', { code: crew })
  ada.crack(run(today, 0).actions)
  const { ball, by, on, sure } = row(ada.ask('table', { day, crew }), cy)
  assert.deepEqual([ball, by, on.friends, sure], [3, [ada.id, ada.id, bo.id], 2, read.odds.sure])
  // Whoever comes to look once they are out is no friend of theirs.
  const [di, eve] = l.old(DI, EVE)
  l.crew(HATS, di, eve)
  di.look(looking(today, 2))
  eve.ask('leave', { crew: di.ask('me').crews[0].code })
  eve.look(looking(today, 3))
  assert.equal(eve.ask('glass', { day }).friends, 0)
})

test('nor by saying that tonight\u2019s paper is an old one', () => {
  const l = league()
  const [ada, bo, spy] = l.old(ADA, BO, CY)
  const crew = l.crew(OWLS, ada, bo)
  ada.look(looking(today))
  bo.look(looking(today, 1, 2))
  bo.crack(run(today, 3).actions)
  // By noon it is tomorrow somewhere, so a page with its clock put forward gets this far.
  spy.look(looking(today, 2), day, true)
  spy.ask('join', { code: crew })
  assert.equal(spy.ask('glass', { day }).friends, 2)
  assert.equal(spy.crack(run(today, 0).actions, day, true).ball, 0)
  // Now they can read what Ada cannot: how it went for Bo, and with which shots.
  assert.equal(row(spy.ask('table', { day, crew }), bo).ball, 3)
  assert.ok(spy.ask('glass', { day, late: true }).lines.some((x) => x.id === bo.id && x.ball === 0))
  // And Ada can read who has been, while they sit there and once they have left.
  const seen = () => {
    const { looked, cracked, gone } = row(ada.ask('table', { day, crew }), spy)
    const { looks, seen } = ada.ask('daily', { day })
    const chalk = ada.ask('glass', { day }).lines.filter((x) => x.id === spy.id).length
    return [looked, cracked, gone, looks.some((x) => x.id === spy.id), seen, chalk]
  }
  assert.deepEqual(seen(), [true, true, undefined, true, [1, 1], 2])
  spy.ask('leave', { crew })
  assert.deepEqual(seen(), [true, true, true, true, [1, 1], 2])

  // What a late go came to stays between them and the paper, and it counts in no week.
  ada.crack(run(today, 4).actions)
  const { ball, late } = row(ada.ask('table', { day, crew }), spy)
  assert.deepEqual([ball, late], [null, true])
  const week = ada.ask('week', { day, crew })
  assert.deepEqual(
    week.days[0].rows.map((r) => [r.id, r.ball, r.late]),
    [
      [ada.id, 4, undefined],
      [bo.id, 3, undefined],
      [spy.id, null, true],
    ],
  )
  assert.deepEqual(
    week.members.map((m) => [m.name, m.played, m.gone]),
    [
      [ADA, 1, undefined],
      [BO, 1, undefined],
      [CY, 0, true],
    ],
  )
  assert.ok(ada.ask('openings', { day }).runs.every((r) => r.id !== spy.id))
})

test('a crew sees what a new member brings on a day that can still be played', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  const crew = l.crew(OWLS, ada)
  ada.look(looking(today))
  bo.look(looking(today, 1))
  bo.crack(run(today, 0).actions)
  assert.deepEqual(ada.ask('daily', { day }).looks, [])
  bo.ask('join', { code: crew })
  assert.deepEqual(
    ada.ask('daily', { day }).looks.map((x) => [x.name, x.from]),
    [[BO, 0]],
  )
  assert.equal(row(ada.ask('table', { day, crew }), bo).cracked, true)
  // And keeps it when they leave: it was on this table.
  bo.ask('leave', { crew })
  assert.equal(ada.ask('daily', { day }).looks[0].gone, true)
})

test('two crewmates who go by one name are told apart in every view', () => {
  const l = league()
  const [ada, twin, third, bo] = l.old(ADA, ADA, ADA, BO)
  const crew = l.crew(OWLS, ada, twin, bo, third)
  for (const [i, who] of [ada, twin, third, bo].entries()) who.look(looking(today, i, who.look([]).from))
  const names = [ADA, ADA + ' (2)', BO, ADA + ' (3)']
  assert.deepEqual(
    bo.ask('table', { day, crew }).rows.map((r) => r.name),
    names,
  )
  assert.deepEqual(
    bo.ask('week', { day, crew }).members.map((r) => r.name),
    names,
  )
  assert.deepEqual(
    bo.ask('daily', { day }).looks.map((r) => r.name),
    [ADA, ADA + ' (2)', ADA + ' (3)'],
  )
  // The number stays with them, whoever leaves, and comes back with them.
  ada.ask('leave', { crew })
  twin.ask('leave', { crew })
  const name = (who) => row(bo.ask('table', { day, crew }), who).name
  assert.deepEqual([ada, twin, third].map(name), [ADA, ADA + ' (2)', ADA + ' (3)'])
  twin.ask('join', { code: crew })
  assert.equal(name(twin), ADA + ' (2)')
  assert.equal(twin.ask('me').name, ADA, 'by themselves they need none')
})

test('a day that is over can be played for a week, and touches nobody\u2019s table', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  const crew = l.crew(OWLS, ada, bo, cy)
  const [ago, on] = [today - 4, dayName(today - 4)]
  l.set(noon(ago))
  bo.look(looking(ago, 1), on)
  bo.crack(run(ago, 3).actions, on)
  l.set(noon(today))
  const front = ada.ask('daily', { day: on })
  assert.deepEqual([front.over, front.stage, front.seen], [true, 'look', [1, 0]])
  assert.equal(front.from, 2, 'the half that was still unseen')
  // It opens with the chalk that was there on the day, and Mabel's.
  ada.look(looking(ago, 2, 2), on)
  const glass = ada.ask('glass', { day: on })
  assert.deepEqual(
    glass.lines.filter((x) => !x.you).map((x) => [x.name, x.ball]),
    [
      [BO, 0],
      ['Mabel', 0],
      [BO, 1],
      ['Mabel', 1],
    ],
  )
  assert.equal(ada.crack(run(ago, 4).actions, on).ball, 4)
  const kept = ada.ask('daily', { day: on }).crack
  assert.deepEqual([kept.ball, kept.late], [4, true])
  // To the crew it is as if nothing had happened.
  const table = bo.ask('table', { day: on, crew })
  assert.deepEqual([row(table, ada).looked, row(table, ada).ball], [false, null])
  assert.deepEqual(cy.ask('daily', { day: on }).seen, [1, 0])
  const week = ada.ask('week', { day, crew })
  assert.equal(week.members.find((m) => m.id === ada.id).played, 0)
  const back = week.back.find((d) => d.day === on)
  assert.deepEqual([back.stage, back.ball, back.late, back.over], ['done', 4, true, true])
  assert.deepEqual(
    week.back.map((d) => d.day),
    Array.from({ length: 7 }, (_, i) => dayName(today - 1 - i)),
  )
  assert.deepEqual(back.rules, vault(secret, ago).rules)

  // A paper that is old where the player lives is a late one too, if the page says so.
  const yesterday = dayName(today - 1)
  l.set(today * dayLong + 11 * hour)
  cy.look(looking(today - 1, 3), yesterday, true)
  cy.crack(run(today - 1, 0).actions, yesterday, true)
  assert.equal(cy.ask('daily', { day: yesterday }).crack.late, true)
  // It is not over for everybody, so the rest see that Cy has been, and read the chalk.
  const before = row(bo.ask('table', { day: yesterday, crew }), cy)
  assert.deepEqual([before.looked, before.cracked], [true, true])
  assert.deepEqual(bo.ask('daily', { day: yesterday }).seen, [1, 0])
  // And a run begun in time is in time, however late its last ball lands.
  bo.look(looking(today - 1, 4, bo.look([], yesterday).from), yesterday)
  const slow = run(today - 1, 4).actions
  bo.crack(slow.slice(0, 1), yesterday)
  l.set(noon(today) + 6 * hour)
  bo.crack(slow, yesterday)
  assert.equal(row(ada.ask('table', { day: yesterday, crew }), bo).ball, 4)
})

test('the week counts the first four nights each of them played: locks opened, then balls', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  const crew = l.crew(OWLS, ada, bo)
  const monday = today - ((today + 3) % 7)
  assert.equal(new Date(monday * dayLong).getUTCDay(), 1)
  // Ada plays Monday to Friday, and Bo on three nights with gaps between them.
  const plays = [
    [ada, [3, 0, 2, 4, 2]],
    [bo, [undefined, 2, undefined, 0, undefined, 3]],
  ]
  for (let i = 0; i < 6; i++) {
    const [n, on] = [monday + i, dayName(monday + i)]
    l.set(noon(n))
    for (const [who, balls] of plays) {
      if (balls[i] === undefined) continue
      const { from } = who.look([], on)
      who.look(looking(n, i, from), on)
      who.crack(run(n, balls[i]).actions, on)
    }
  }
  l.set(noon(monday + 8))
  const week = ada.ask('week', { day: dayName(monday + 5), crew })
  assert.deepEqual(
    week.days.map((d) => d.day),
    Array.from({ length: 7 }, (_, i) => dayName(monday + i)),
  )
  const sums = (view) => view.members.map((m) => [m.name, m.played, m.opened, m.balls])
  // Friday's two balls are for the crew and for fun.
  assert.deepEqual(sums(week), [
    [ADA, 4, 3, 9],
    [BO, 3, 2, 5],
  ])
  assert.deepEqual(
    sums(bo.ask('week', { day: dayName(monday + 5), crew })),
    sums(week),
    'the same to everybody',
  )
  assert.deepEqual(
    week.days.map((d) => d.rows.map((r) => r.ball)),
    [
      [3, null],
      [0, 2],
      [2, null],
      [4, 0],
      [2, null],
      [null, 3],
      [null, null],
    ],
  )
  // Without a crew it is a week of one's own.
  const alone = ada.ask('week', { day: dayName(monday + 5) })
  assert.deepEqual([alone.crew, sums(alone)], [undefined, [[ADA, 4, 3, 9]]])
  // A night somebody has yet to play says who has been in, and is left out of their sums.
  l.set(noon(monday + 4))
  const open = bo.ask('week', { day: dayName(monday + 4), crew })
  assert.deepEqual(
    open.days.slice(0, 5).map((d) => d.sealed),
    [false, false, false, false, true],
  )
  assert.deepEqual(open.days[4].rows, [
    { id: ada.id, cracked: true },
    { id: bo.id, cracked: false },
  ])
})

test('the week says what the chalk was good for, whatever hour or night somebody went in', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
  const crew = l.crew(OWLS, ada, bo, cy)
  const figures = new Map([ada, bo].map((who) => [who.id, []]))
  const goIn = (who, n, ball) => {
    figures.get(who.id).push(who.ask('glass', { day: dayName(n) }).odds.now)
    who.crack(run(n, ball).actions, dayName(n))
  }
  const [monday, balls] = [today, [3, 2, 2, 4, 2, 3]]
  for (const [i, ball] of balls.entries()) {
    const [n, on] = [monday + i, dayName(monday + i)]
    l.set(n * dayLong + 8 * hour)
    // Ada goes in at once, on next to no chalk. Bo comes when the rest have been, and on
    // the second night he reads the glass and leaves it at that.
    ada.look(looking(n, i, ada.look([], on).from), on)
    goIn(ada, n, ball)
    l.wind(8 * hour)
    for (const [k, who] of [cy, bo].entries()) who.look(looking(n, 10 * k + i, who.look([], on).from), on)
    l.wind(hour)
    if (i !== 1) goIn(bo, n, ball)
  }
  l.set(noon(monday + 6))
  const { members, days } = ada.ask('week', { day: dayName(monday + 6), crew })
  for (const who of [ada, bo]) {
    const [list, sums] = [figures.get(who.id), members.find((m) => m.id === who.id)]
    const first = list.slice(0, 4)
    assert.equal(sums.played, 4)
    assert.equal(sums.chance, Math.round(10 * first.reduce((a, b) => a + b)) / 10, who.name)
    // Every part of it stands in the table of its night, as the glass had it.
    assert.deepEqual(
      days.flatMap(({ rows }) => rows.find((r) => r.id === who.id).chance ?? []),
      list,
    )
  }
  // A night that was only looked at is neither won nor lost.
  assert.deepEqual([members[2].played, members[2].chance], [0, 0])
  // What a run from before it was taken down came to is all that is known of it.
  l.rewrite((record) => {
    for (const d of Object.values(record.days)) delete d.runs[ada.id]?.crack?.chance
  })
  l.reopen()
  const old = ada.ask('week', { day: dayName(monday + 6), crew }).members[0]
  assert.deepEqual([old.opened, old.chance], [4, 4])
})

test('the front page is for everybody, and an invitation says who has looked', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  const crew = l.crew(OWLS, ada, bo)
  const { seed, rules } = vault(secret, today)
  const front = { day, seed, rules, stage: 'look', from: 0, seen: [0, 0], looks: [] }
  assert.deepEqual(l.call('daily', { day }), front)
  ada.look(looking(today))
  bo.look(looking(today, 1, 2))
  assert.deepEqual(l.call('daily', { day }), front, 'nothing of anybody to somebody without a name')
  const { job, looks, ...invited } = l.call('daily', { day, crew })
  const { looks: _, ...rest } = front
  assert.deepEqual(invited, { ...rest, seen: [1, 1], crew: { code: crew, name: OWLS } })
  // Whoever holds one could sit down and read as much. What they lit stays on the glass.
  assert.deepEqual(looks, [
    { id: ada.id, name: ADA, from: 0, at: l.now() },
    { id: bo.id, name: BO, from: 2, at: l.now() },
  ])
  assert.ok(job, 'and what is still to be found, as the crew itself reads it')
  assert.throws(() => l.call('daily', { day, crew: 'AAAAAAAAAA' }), code('crew', 404))
  for (const op of onADay.slice(1))
    assert.throws(() => l.call(op, { day, ...about(op, crew) }), code('token', 403), op)
  // The first look was made without a name. Signed, it is balls 1 and 2, whoever has been there.
  const eve = l.enroll(EVE)
  eve.ask('join', { code: crew })
  assert.equal(eve.look(looking(today, 7)).from, 0)
  assert.equal(eve.ask('daily', { day }).stage, 'glass')
})

test('whoever is done hears where tomorrow is and what it asks for, and not on which board', () => {
  const l = league()
  const [ada] = l.old(ADA)
  ada.look(looking(today))
  assert.equal('next' in ada.ask('daily', { day }), false, 'and nobody before that')
  ada.crack(run(today, 0).actions)
  const { seed, rules } = vault(secret, today + 1)
  assert.deepEqual(ada.ask('daily', { day }).next, { place: seed % 5, blurb: rules.blurb })
  // Told is dealt: it stays as it was said, and still opens at midnight and not before.
  assert.equal(l.record().days[dayName(today + 1)].seed, seed)
  assert.throws(() => ada.ask('daily', { day: dayName(today + 2) }), code('day'))
})

test('the league survives a restart: it loads what it saved', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  const crew = l.crew(OWLS, ada, bo)
  ada.look(looking(today))
  bo.look(looking(today, 1, 2))
  ada.crack(run(today, 2).actions)
  bo.crack(run(today, 0).actions.slice(0, 2))
  l.wind(2 * hour)
  const views = () =>
    [ada, bo].flatMap((who) => [
      who.ask('me'),
      ...['daily', 'glass', 'table', 'week'].map((op) => who.ask(op, { day, ...about(op, crew) })),
    ])
  const before = views()
  const saved = JSON.stringify(l.record())
  l.reopen()
  assert.deepEqual(views(), before)
  assert.equal(JSON.stringify(l.record()), saved, 'reading the record changes nothing in it')
  // New players and new runs carry on from where the record stopped.
  const cy = l.enroll(CY)
  assert.equal(cy.id, bo.id + 1)
  assert.equal(bo.crack(run(today, 0).actions).ball, 0)
  l.reopen()
  assert.equal(bo.ask('daily', { day }).stage, 'done')
  assert.equal(cy.ask('me').name, CY)

  // One from when a bonus room lay behind the lock is brought up to date. The results
  // stand, whoever was still in that room is out, and a run under way goes on.
  const old = l.record()
  old.v = 2
  const theirs = old.days[day].runs
  old.days[day].rules.job.room = 'reels'
  delete old.players[ada.id].paid
  const choose = { type: 'choose', mode: 'reels' }
  Object.assign(theirs[ada.id].crack, { take: 900, actions: [...theirs[ada.id].crack.actions, choose] })
  theirs[ada.id].log = { kind: 'crack', actions: theirs[ada.id].crack.actions }
  const { actions, on } = theirs[bo.id].crack
  delete theirs[bo.id].crack
  theirs[bo.id].log = { kind: 'crack', actions: actions.slice(0, 2), on }
  const mended = createLeague({ now: l.now, load: () => old, save() {} })
  const say = (who, op, body) => mended({ version, op, token: who.token, day, ...body })
  assert.deepEqual(say(ada, 'daily'), ada.ask('daily', { day }))
  assert.equal(say(bo, 'daily').playing.actions.length, 2)
  assert.equal(say(bo, 'play', { kind: 'crack', actions: run(today, 0).actions }).ball, 0)

  // A file that is something else is not taken for an empty league, nor is one of the first form.
  for (const other of [null, [], {}, { v: 1 }, { ...l.record(), v: 1 }, 'league', 7])
    assert.throws(() => createLeague({ load: () => other }), { message: 'That is not a league record.' })
})

test('half a record is refused before anything is saved over the other half', () => {
  const l = league()
  const ada = l.enroll(ADA)
  const crew = l.crew(OWLS, ada)
  ada.look(looking(today))
  ada.crack(run(today, 2).actions)
  const good = JSON.stringify(l.record())
  const open = (record) => createLeague({ load: () => record, save: () => assert.fail('It was saved.') })
  open(JSON.parse(good))
  const mine = (r) => r.days[day].runs[ada.id]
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
    'a day without a lock': (r) => delete r.days[day].rules.job,
    'house rules the game would refuse': (r) => (r.days[day].rules.cups = [1e9]),
    'a day without runs': (r) => delete r.days[day].runs,
    'a run by nobody': (r) => (r.days[day].runs[2] = r.days[day].runs[ada.id]),
    'a half there is not': (r) => (mine(r).from = 1),
    'a look without a time': (r) => delete mine(r).look.at,
    'a look at no table': (r) => delete mine(r).look.crews,
    'a result without a ball': (r) => delete mine(r).crack.ball,
    'a fifth ball': (r) => (mine(r).crack.ball = 5),
    'inputs that are none': (r) => (mine(r).look.actions = [null]),
    'a run under way that is no run': (r) => (mine(r).log = { kind: 'blind', actions: [] }),
    'a run under way on no glass': (r) =>
      (mine(r).log = { kind: 'crack', actions: [], on: { friends: 0 }, glass: [[], []] }),
    'a run under way on chalk by nobody': (r) =>
      (mine(r).log = { kind: 'crack', actions: [], on: { friends: 0 }, glass: [[{ shot: 1 }], [], [], []] }),
    'a result without credits': (r) => delete mine(r).crack.by,
    'a chance that is none': (r) => (mine(r).crack.chance = 7),
    'chalk that nobody can have read': (r) => (mine(r).read = ['Nell']),
    'a late result that is none': (r) => (mine(r).paid = { ball: 2 }),
    'somebody paid by name': (r) => (r.players[ada.id].paid = ['Ottoline']),
    'chalk of a shot there is not': (r) => (mine(r).mabel.lines[2] = [30]),
    'a namesake without a number': (r) => (r.crews[crew].numbers = { [ada.id]: 'two' }),
  }
  for (const [what, spoil] of Object.entries(damage)) {
    const record = JSON.parse(good)
    spoil(record)
    assert.throws(() => open(record), { message: 'That is not a league record.' }, what)
  }
})

test('after a rules change the results stay and the chalk goes', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  const crew = l.crew(OWLS, ada, bo)
  const tomorrow = dayName(today + 1)
  ada.look(looking(today))
  bo.look(looking(today, 1, 2))
  ada.crack(run(today, 3).actions)
  bo.crack(run(today, 0).actions.slice(0, 2))
  ada.ask('daily', { day: tomorrow })
  l.rewrite((record) => {
    record.version = 'pb2'
    for (const on of [day, tomorrow]) record.days[on].rules.blurb = 'As it was then.'
  })
  l.reopen()
  assert.equal(l.record().version, version)
  // Inputs taken under other rules would replay as another run, or as none.
  assert.deepEqual(row(ada.ask('table', { day, crew }), ada).ball, 3)
  assert.deepEqual([ada.ask('glass', { day }).lines, ada.ask('daily', { day }).crack.actions], [[], []])
  const his = bo.ask('daily', { day })
  assert.deepEqual([his.stage, his.playing, his.look], ['glass', undefined, []])
  assert.equal(bo.crack(run(today, 0).actions).ball, 0)
  // A vault nobody has played is dealt again under the rules of now. One that was is what it was.
  assert.deepEqual(
    [day, tomorrow].map((on) => ada.ask('daily', { day: on }).rules.blurb),
    ['As it was then.', vault(secret, today + 1).rules.blurb],
  )
})

test('the record keeps the last 35 days that were played, and no clock sweeps them away', () => {
  const l = league()
  const [ada] = l.old(ADA)
  const crew = l.crew(OWLS, ada)
  ada.look(looking(today))
  ada.crack(run(today, 2).actions)
  const old = l.record().days[day]
  // Ada has played every other day for ten weeks. Two more vaults were dealt and never played.
  const names = Array.from({ length: limits.days + 1 }, (_, i) => dayName(today - 2 * (limits.days + 1 - i)))
  const [gone, stays] = [dayName(today - limits.days - 2), dayName(today - limits.days)]
  l.rewrite((record) => {
    record.days = Object.fromEntries(names.map((on) => [on, old]))
    for (const on of [gone, stays]) record.days[on] = { ...old, runs: {} }
  })
  l.reopen()
  ada.ask('daily', { day })
  assert.deepEqual(Object.keys(l.record().days).sort(), [...names.slice(1), stays, day].sort())

  // One start with the clock a year ahead deals a vault there. It costs nobody a result.
  l.set(noon(today + 365))
  ada.ask('daily', { day: dayName(today + 365) })
  l.set(noon(today))
  assert.ok(names.slice(1).every((on) => l.record().days[on]))
  // It takes a day that was played to push the oldest one out.
  ada.look(looking(today))
  ada.ask('daily', { day: dayName(today + 1) })
  assert.deepEqual(
    [names[1], names[2]].map((on) => on in l.record().days),
    [false, true],
  )
  assert.equal(crew.length, 10)
})

test('hostile shapes are refused in words, and pollute nothing', () => {
  const l = league()
  const [ada] = l.old(ADA)
  const crew = l.crew(OWLS, ada)
  ada.look(looking(today))
  const before = JSON.stringify(l.record())
  const ok = { version, op: 'daily', token: ada.token, day }
  const as = (op, body) => ({ version, op, token: ada.token, ...body })
  const evil = JSON.parse(
    '{"__proto__":{"standin":true,"token":"x"},"constructor":{"prototype":{"polluted":1}}}',
  )
  const crack = (actions) => as('play', { day, kind: 'crack', actions })
  const requests = [
    ...[null, undefined, 0, 7, '', 'hello', true, [], [ok], () => ok, Symbol('x')],
    ...[{}, { op: 'hello' }, { ...ok, version: 'pb2' }, { ...ok, version: [version] }],
    ...['', 'Hello', 'state', 'standin', 'dismiss', 'warm', 'seat', 'toString'].map((op) => ({ ...ok, op })),
    ...['constructor', '__proto__', 7, null, ['daily'], { op: 'daily' }].map((op) => ({ ...ok, op })),
    // Nothing a request says can name the file, the secret or a seed.
    ...[{ path: '/tmp/x.json' }, { LEAGUE_DATA: '/tmp/x' }, { secret: 'mine' }, { seed: 1 }, { id: 1 }].map(
      (extra) => ({ ...ok, ...extra }),
    ),
    ...[{ actions: [] }, { name: ADA }, { code: crew }, { standin: true }, evil].map((extra) => ({
      ...ok,
      ...extra,
    })),
    JSON.parse(`{"version":"${version}","op":"hello","__proto__":{"op":"enroll"}}`),
    // What a prototype would lend a request is not in the request.
    Object.create(ok),
    Object.assign(Object.create({ version, op: 'me' }), { token: ada.token }),
    ...[{ toString: () => ada.token }, [ada.token], 7, true, null].map((token) => ({ ...ok, token })),
    ...[{ toString: () => day }, [day], 20811, true].map((on) => ({ ...ok, day: on })),
    ...[{ toString: () => crew }, [crew], '__proto__', 'constructor', 'CONSTRUCTR', 'HASOWNPROP'].map(
      (other) => as('table', { day, crew: other }),
    ),
    as('join', { code: 'HASOWNPROP' }),
    as('join', { code: { length: 10 } }),
    as('crew', { name: evil }),
    { version, op: 'enroll', name: { toString: () => ADA } },
    crack([{ type: 'constructor' }]),
    crack([{ type: 'drop', lane: 0, rail: 1, constructor: 1 }]),
    crack([evil]),
    crack({ length: 3 }),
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
  assert.deepEqual(ada.ask('me'), { id: ada.id, name: ADA, crews: [{ code: crew, name: OWLS, size: 1 }] })
})

test('stand-ins are flagged in every view, and one call takes them all away', () => {
  const l = league()
  const [ada] = l.old(ADA)
  const crew = l.crew(OWLS, ada)
  const side = l.doors()
  const nell = side.standin('Nell')
  assert.deepEqual(Object.keys(nell), ['id', 'token', 'name'])
  assert.deepEqual(side.standin(' Nell '), nell, 'the same name is the same stand-in')
  const otis = side.standin('Otis')
  const as = (who, op, body) => l.call(op, { token: who.token, ...body })
  // From there on they use the front door like anyone else.
  for (const who of [nell, otis]) as(who, 'join', { code: crew })
  const theirs = as(otis, 'crew', { name: 'Night Shift' }).code
  // A name off the list is for whoever plays for the server. Nobody else can type one.
  assert.throws(() => as(otis, 'crew', { name: '<b>' }), code('name'))
  assert.throws(() => ada.ask('crew', { name: 'Night Shift' }), code('name'))
  // Whoever runs the server may seat one at the other half, before anybody has looked at the first.
  side.seat(nell.id, day, 2)
  as(nell, 'play', { day, kind: 'look', actions: looking(today, 1, 2) })
  side.seat(nell.id, day, 0)
  assert.equal(as(nell, 'daily', { day }).from, 2, 'and never move them')
  ada.look(looking(today))
  as(nell, 'play', { day, kind: 'crack', actions: run(today, 2).actions })
  ada.crack(run(today, 0).actions)

  assert.deepEqual(as(nell, 'me'), {
    id: nell.id,
    name: 'Nell',
    standin: true,
    crews: [{ code: crew, name: OWLS, size: 3 }],
  })
  assert.equal(ada.ask('me').standin, undefined)
  const flags = (rows) => rows.map((r) => [r.name, r.standin])
  const cast = [
    [ADA, undefined],
    ['Nell', true],
    ['Otis', true],
  ]
  assert.deepEqual(flags(ada.ask('table', { day, crew }).rows), cast)
  assert.deepEqual(flags(as(otis, 'table', { day, crew }).rows), cast, 'sealed or not')
  assert.deepEqual(flags(ada.ask('week', { day, crew }).members), cast)
  assert.deepEqual(flags(ada.ask('daily', { day }).looks), [cast[1]])
  assert.ok(ada.ask('glass', { day }).lines.every((x) => x.standin === (x.id === nell.id || undefined)))
  assert.equal(l.record().players[nell.id].standin, true)
  // No request can make a stand-in, or make a player one.
  for (const op of ['standin', 'dismiss', 'seat'])
    assert.throws(() => l.call(op, { name: EVE }), code('invalid'))
  assert.throws(() => side.standin('<b>'), code('name'))

  assert.equal(side.dismiss(), 2)
  assert.equal(side.dismiss(), 0)
  assert.deepEqual(flags(ada.ask('table', { day, crew }).rows), [cast[0]])
  assert.ok(ada.ask('glass', { day }).lines.every((x) => x.you || !x.id))
  assert.throws(() => as(nell, 'me'), code('token', 403))
  assert.throws(() => ada.ask('join', { code: theirs }), code('crew', 404), 'their own crew went with them')
  const record = l.record()
  assert.deepEqual(Object.keys(record.players), [String(ada.id)])
  assert.deepEqual(Object.keys(record.days[day].runs), [String(ada.id)])
  // Asked back, they are new players with nothing to their names.
  assert.notEqual(side.standin('Nell').id, nell.id)
})

test('a run that is under way outlives the stand-ins who chalked for it', () => {
  const l = league()
  const [ada] = l.old(ADA)
  const crew = l.crew(OWLS, ada)
  const nell = l.doors().standin('Nell')
  const as = (op, body) => l.call(op, { token: nell.token, ...body })
  as('join', { code: crew })
  as('play', { day, kind: 'look', from: 2, actions: looking(today, 1, 2) })
  ada.look(looking(today))
  const opens = run(today, 3).actions
  ada.crack(opens.slice(0, 1))
  const { lines } = ada.ask('glass', { day })
  assert.equal(lines.filter((x) => x.id === nell.id).length, 2)
  assert.equal(l.doors().dismiss(), 1)
  l.reopen()
  // The glass stays as it was at the first ball. Only the name is gone.
  assert.deepEqual(
    ada.ask('glass', { day }).lines,
    lines.map((x) => (x.id === nell.id ? { ...x, name: 'Somebody' } : x)),
  )
  assert.equal(ada.crack(opens).ball, 3)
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

test('the browser client enrols, forms a crew, looks round and plays a verified run', async (t) => {
  const { port, raw, post } = await listen(t, { clock: () => noon(today), league: { secret } })
  const kept = browser(t, port)
  assert.deepEqual(await page.ask('hello', {}), { version, day })
  assert.equal(page.identity(), undefined)
  assert.equal((await page.ask('daily', { day })).stage, 'look', 'the front page is for anybody')
  await assert.rejects(page.mine('me', {}), fault('token', 'Join the league first.'))
  const ada = await page.enroll(ADA)
  assert.deepEqual(Object.keys(ada), ['id', 'token', 'name'])
  assert.deepEqual(page.identity(), ada)
  assert.deepEqual(JSON.parse(kept.get('pb-league')), ada, 'kept under the one key the game knows')
  const { code: crew } = await page.mine('crew', { name: OWLS })
  // Bo is another browser. All that tells them apart here is the token.
  const bo = await page.ask('enroll', { name: BO })
  const his = (op, body) => page.ask(op, { token: bo.token, ...body })
  assert.deepEqual(await his('join', { code: crew }), { code: crew, name: OWLS, size: 2 })

  const look = looking(today)
  const opens = run(today, 2)
  const play = (kind, actions) => page.mine('play', { day, kind, actions })
  assert.deepEqual(await play('look', []), { kind: 'look', from: 0, playing: [] })
  assert.deepEqual(await play('look', look), { kind: 'look', from: 0 })
  assert.equal((await page.mine('glass', { day })).lines.filter((l) => l.you).length, 2)
  assert.deepEqual((await page.mine('ring', { day })).mabel, { lines: [0, 0, 2, 2], works: true })
  assert.deepEqual(await play('crack', opens.actions.slice(0, 1)), {
    kind: 'crack',
    from: 0,
    playing: opens.actions.slice(0, 1),
  })
  assert.deepEqual((await page.mine('daily', { day })).playing, {
    kind: 'crack',
    actions: opens.actions.slice(0, 1),
  })
  const done = { kind: 'crack', from: 0, ball: 2 }
  assert.deepEqual(await play('crack', opens.actions), done)
  assert.deepEqual(await play('crack', opens.actions), done)
  assert.equal((await his('table', { day, crew })).sealed, true)
  await assert.rejects(his('glass', { day }), fault('sealed', 'Look round first.'))
  assert.equal((await page.mine('table', { day, crew })).rows[0].ball, 2)
  assert.equal((await page.mine('week', { day, crew })).back.length, 7)
  assert.deepEqual(await his('leave', { crew }), { left: true })
  assert.deepEqual((await page.mine('me', {})).crews, [{ code: crew, name: OWLS, size: 1 }])
  assert.equal(page.today(new Date(2026, 11, 28, 23, 59)), day, 'the date on the player\u2019s own wall')

  // Forgotten or damaged, the browser is nobody. The league has no copy of a token to give back.
  for (const text of ['{"id":1,"name":"Velvet"', JSON.stringify({ ...ada, token: 'short' }), 'null', '7']) {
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
  assert.equal((await page.mine('me', {})).name, ADA)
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

test('the browser client asks its own site, and takes nobody else\u2019s JSON for the league\u2019s', async (t) => {
  const { port } = await listen(t, { clock: () => noon(today), league: { secret } })
  browser(t, port)
  await page.enroll(ADA)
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
  for (const text of ['{"status":"ok"}', '{}', '[]', 'null', '7', '"day"'])
    for (const op of ['hello', 'enroll', 'me', 'crew', 'join', 'leave', ...onADay, 'evening', 'tomorrow']) {
      globalThis.fetch = async () => new Response(text)
      await assert.rejects(page.ask(op, {}), fault('absent', 'No league here.'), op + ' ' + text)
    }
})

test('a browser that will not keep a new player still plays as them', async (t) => {
  const { port } = await listen(t, { league: { secret } })
  const kept = browser(t, port)
  const old = await page.enroll(ADA)
  const full = () => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
  }
  const { setItem, removeItem } = localStorage
  localStorage.setItem = full
  const fresh = await page.enroll(BO)
  assert.equal(JSON.parse(kept.get('pb-league')).name, ADA, 'the storage still has the old one')
  assert.deepEqual(page.identity(), fresh)
  assert.equal((await page.mine('me', {})).name, BO)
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
  const ada = await post('enroll', { name: ADA })
  assert.ok(ada.token)
  assert.ok((await post('crew', { token: ada.token, name: OWLS })).code)
  for (const [op, body] of [
    ['enroll', { name: BO }],
    ['crew', { token: ada.token, name: HATS }],
    ['join', { token: ada.token, code: 'AAAAAAAAAA' }],
  ])
    assert.deepEqual(await post(op, body), { error: 'Too many new names. Wait a moment.', code: 'busy' }, op)
  assert.equal((await post('me', { token: ada.token })).name, ADA)
  let answer
  for (let i = 0; i < 12; i++) answer = await post('hello')
  assert.deepEqual(answer, { error: 'Too many requests. Wait a moment.', code: 'busy' })
})

test('sixteen people behind one router sit down as a crew and still get a party room', async (t) => {
  // The clock stands still, so nobody is saved by the seconds it takes.
  const { post, raw } = await listen(t, { clock: () => noon(today), league: { secret } })
  const people = []
  for (let i = 0; i < 16; i++) people.push(await post('enroll', { name: ADA }))
  const { code } = await post('crew', { token: people[0].token, name: OWLS })
  for (const [i, { token }] of people.entries())
    if (i) assert.deepEqual(await post('join', { token, code }), { code, name: OWLS, size: i + 1 })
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
    league: { secret, save: () => saves++ > 1 && boom() },
  })
  const ada = await broken.post('enroll', { name: ADA })
  // Both of these change something, and that cannot be saved.
  for (const body of [
    { op: 'daily', token: ada.token, day },
    { op: 'enroll', name: BO },
  ]) {
    const failed = await broken.raw(JSON.stringify({ version, ...body }))
    assert.equal(failed.status, 500, body.op)
    assert.deepEqual(failed.data, { error: 'Something went wrong. Try again.', code: 'server' })
  }
  assert.equal(broken.log.length, 2)
  for (const line of broken.log) {
    assert.match(line, /^League request failed: AssertionError/)
    assert.ok(!line.includes('/secret/path') && !line.includes(secret) && !line.includes('Velvet'))
  }
  assert.equal((await broken.post('me', { token: ada.token })).name, ADA, 'and it still answers')
})

test('a server deals vaults ahead of its players, and one without a league says so', async (t) => {
  const saved = []
  const day0 = noon(today - 1)
  const ahead = await listen(t, {
    clock: () => day0,
    warm: true,
    league: { secret, save: (state) => saved.push(Object.keys(state.days)) },
  })
  for (let i = 0; i < 9000 && saved.at(-1)?.length !== 3; i++) await pause(10)
  assert.deepEqual(saved.at(-1), [dayName(today - 1), day, dayName(today + 1)])
  assert.equal((await ahead.post('hello')).day, dayName(today - 1))
  assert.deepEqual(ahead.log, [])

  // A vault that cannot be dealt is reported and does not take the server along.
  let saves = 0
  const stuck = await listen(t, {
    clock: () => day0,
    warm: true,
    league: { secret, save: () => saves++ && assert.fail('/secret/path') },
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

test('where the league is kept comes from the environment only', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  assert.equal(leaguePath({}), join(root, 'data.nosync', 'league.json'))
  assert.equal(leaguePath({ LEAGUE_DATA: '' }), join(root, 'data.nosync', 'league.json'))
  assert.equal(leaguePath({ LEAGUE_DATA: '/somewhere/else.json' }), '/somewhere/else.json')
  assert.match(readFileSync(join(root, '.gitignore'), 'utf8'), /^\*\.nosync$/m, 'and git never sees it')

  // Nothing a request says moves the file: whatever is sent, one file and its lock are all there is.
  const dir = await folder(t)
  const file = fileStore(join(dir, 'league.json'), { delay: 0 })
  const { post, raw } = await listen(t, { league: { load: file.load, save: file.save } })
  const ada = await post('enroll', { name: ADA })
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
  const serve = () => command(t, { LEAGUE_DATA: path, PARTY_DIST: dir })
  const read = () => JSON.parse(readFileSync(path, 'utf8'))
  const first = await serve()
  // It deals the vaults ahead by itself, before anybody has asked for one.
  for (let i = 0; i < 3000 && !(existsSync(path) && Object.keys(read().days).length); i++) await pause(10)
  assert.ok(Object.keys(read().days).length)
  const on = (await first.post('hello')).day
  const ada = await first.post('enroll', { name: ADA })
  const { code: crew } = await first.post('crew', { token: ada.token, name: OWLS })
  const mine = (server, op, body) => server.post(op, { token: ada.token, day: on, ...body })
  const daily = await mine(first, 'daily')
  // The secret is the server's own, so the runs are made for the vault it dealt.
  const throws = (rules) => stroll(start(daily.seed, undefined, rules), dice(1)).actions
  const { from } = daily
  const look = throws({ ...daily.rules, look: from })
  assert.deepEqual(await mine(first, 'play', { kind: 'look', actions: look }), { kind: 'look', from })
  const done = await mine(first, 'play', { kind: 'crack', actions: throws(daily.rules) })
  assert.ok(done.ball >= 0)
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
  assert.equal(read().days[on].runs[ada.id].crack.ball, done.ball)
  assert.equal(statSync(path).mode & 0o777, 0o600)

  const again = await serve()
  assert.deepEqual(await again.post('me', { token: ada.token }), {
    id: ada.id,
    name: ADA,
    crews: [{ code: crew, name: OWLS, size: 1 }],
  })
  const back = await mine(again, 'daily')
  assert.deepEqual([back.seed, back.rules, back.stage], [daily.seed, daily.rules, 'done'])
  assert.deepEqual([back.crack.ball, back.look], [done.ball, look])
  // Hers are for the balls that nobody in an empty crew has looked at, and never a ball 1 of one's own.
  assert.deepEqual(back.mabel.lines, [0, 0, from ? 0 : 2, 2])
  // So it does when it is told to stop, or its window is closed, right after a change.
  await again.post('enroll', { name: BO })
  await again.stop('SIGTERM')
  const last = await serve()
  await last.post('enroll', { name: CY })
  await last.stop('SIGHUP')
  assert.deepEqual(readdirSync(join(dir, 'kept')), ['league.json'])
  assert.deepEqual(
    Object.values(read().players).map((p) => p.name),
    [ADA, BO, CY],
  )
})

test('a league file that cannot be used costs the league and never the party', async (t) => {
  const dir = await folder(t)
  const kept = {
    'cut.json': '{"v":1,"version":"pb3","sec',
    'other.json': '{}',
    'half.json': `{"v":2,"version":"${version}","secret":"s","serial":1,"players":{},"crews":{}}`,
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
})

/** The stand-ins script at a given time, on a file of its own. */
async function script(t, at) {
  const dir = await folder(t)
  const path = join(dir, 'league.json')
  const setup = join(dir, 'setup.mjs')
  writeFileSync(setup, `Date.now = () => ${at}`)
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
  const serve = (work, time = at) => {
    let record = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined
    const l = createLeague({ now: () => time, secret, load: () => record, save: (state) => (record = state) })
    const answer = work((op, body) => l({ version, op, ...body }), l)
    writeFileSync(path, JSON.stringify(record))
    return answer
  }
  return { path, run, serve }
}

test('npm run standins seats a flagged crew, plays its nights and takes it away again', async (t) => {
  const { path, run, serve } = await script(t, noon(today))
  // Two nights that are long over, on a league whose secret the test knows.
  const days = ['2025-01-02', '2025-01-03']
  serve(() => {})
  const played = await run('--day', days[1], '--days', '2')
  assert.equal(played.status, 0, played.out)
  const crew = /^Crew Night Shift, code ([A-HJ-NP-Z2-9]{10})\./m.exec(played.out)?.[1]
  assert.ok(crew, played.out)
  for (const word of [...days, 'Planner', 'Hasty', 'Copycat', 'day off', 'balls 3 and 4', 'Cracked on ball'])
    assert.ok(played.out.includes(word), word + ' in:\n' + played.out)
  const text = readFileSync(path, 'utf8')
  const record = JSON.parse(text)
  assert.deepEqual(
    Object.values(record.players).map((p) => [p.name, p.standin]),
    ['Nell', 'Otis', 'Pearl', 'Gus', 'Wren', 'Lefty'].map((name) => [name, true]),
  )
  assert.deepEqual(Object.values(record.crews), [
    { code: crew, name: 'Night Shift', members: [1, 2, 3, 4, 5, 6] },
  ])
  const nights = Object.entries(record.days).flatMap(([on, d]) => (Object.keys(d.runs).length ? [on] : []))
  assert.deepEqual(nights, days)
  assert.ok(!existsSync(path + '.lock'), 'and the file is let go')
  serve(
    (ask, l) => {
      const { token } = l.standin('Pearl')
      for (const on of days) {
        const { sealed, rows } = ask('table', { token, day: on, crew })
        assert.ok(!sealed && rows.every((r) => r.standin), on)
        assert.ok(rows.filter((r) => r.ball !== null).length >= 3, on)
        assert.ok(
          rows.some((r) => r.by?.some((id) => id && id !== r.id)),
          'they read each other\u2019s chalk',
        )
      }
    },
    Date.parse(days[1]) + 3 * dayLong,
  )

  // Run again, it finds everybody in and nothing left to play.
  assert.equal((await run('--day', days[1], '--days', '2')).status, 0)
  assert.equal(readFileSync(path, 'utf8'), text)
  // While a server has the league open, the script leaves it alone and says why.
  writeFileSync(path + '.lock', String(process.pid))
  const shut = await run('--remove')
  assert.equal(shut.status, 1)
  assert.match(shut.out, /is open in another server \(process \d+\)\. Stop that one first/)
  rmSync(path + '.lock')
  assert.match((await run('--remove')).out, /^6 stand-ins taken off the record\.$/m)
  const after = JSON.parse(readFileSync(path, 'utf8'))
  assert.deepEqual([after.players, after.crews], [{}, {}])
  assert.ok(Object.values(after.days).every((d) => !Object.keys(d.runs).length))
})

test('stand-ins play tonight in the crew they are given, and latecomers wait for a real player', async (t) => {
  const at = noon(today) + 90 * 60 * 1000
  const { path, run, serve } = await script(t, at)
  const { id, token, crew } = serve((ask) => {
    const { id, token } = ask('enroll', { name: ADA })
    return { id, token, crew: ask('crew', { token, name: OWLS }).code }
  })
  const table = () => serve((ask) => ask('table', { token, day, crew })).rows
  const first = await run('--day', day, '--crew', crew)
  assert.equal(first.status, 0, first.out)
  assert.ok(first.out.startsWith(`Crew ${OWLS}, code ${crew}.`), first.out)
  const [late, others] = [
    ['Nell', 'Pearl'],
    ['Otis', 'Gus', 'Wren', 'Lefty'],
  ]
  const been = (rows, what) => rows.filter((r) => r.standin && r[what]).map((r) => r.name)
  // Everybody on duty has looked round. The late ones have not gone in.
  const [looked, done] = [been(table(), 'looked'), been(table(), 'cracked')]
  assert.ok(looked.length >= 3 && looked.some((name) => late.includes(name)))
  assert.deepEqual(
    done,
    looked.filter((name) => others.includes(name)),
  )
  assert.match(first.out, /^Those who wait go in once a real player has looked round\./m)
  const { crews, days } = JSON.parse(readFileSync(path, 'utf8'))
  assert.deepEqual(Object.keys(crews), [crew], 'and they founded no crew of their own')
  assert.ok(
    Object.values(days[day].runs).every((r) => r.look.at === at),
    'played now, not at noon',
  )

  serve((ask) => ask('play', { token, day, kind: 'look', actions: looking(today, 1) }))
  const second = await run('--day', day, '--crew', crew)
  assert.ok(second.status === 0 && !second.out.includes('Those who wait'), second.out)
  assert.deepEqual(been(table(), 'cracked'), looked)
  const { runs } = JSON.parse(readFileSync(path, 'utf8')).days[day]
  assert.equal(Object.keys(runs).length, looked.length + 1)
  assert.ok(runs[id].look && !runs[id].crack, 'nobody plays for a real player')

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

test('over four weeks each stand-in keeps to their own way', async (t) => {
  const { path, run, serve } = await script(t, noon(today))
  // On a secret of the test's own, so these are the same four weeks every time.
  serve(() => {})
  const played = await run('--day', '2025-02-28', '--days', '28')
  assert.equal(played.status, 0, played.out)
  const { players, days } = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(Object.values(days).filter((d) => Object.keys(d.runs).length).length, 28)
  /** How often they opened it, and with how many balls. */
  const record = (name) => {
    const { id } = Object.values(players).find((p) => p.name === name)
    const cracks = Object.values(days).flatMap(({ runs }) => runs[id]?.crack ?? [])
    const open = cracks.filter((c) => c.ball)
    return { share: open.length / cracks.length, balls: open.reduce((n, c) => n + c.ball, 0) / open.length }
  }
  const all = Object.fromEntries(['Nell', 'Otis', 'Pearl', 'Gus', 'Wren', 'Lefty'].map((n) => [n, record(n)]))
  const say = JSON.stringify(all)
  // The planner opens more than the hasty one, and whoever saves it for the last ball needs the most.
  assert.ok(all.Nell.share > all.Gus.share, say)
  assert.equal(Math.max(...Object.values(all).map((x) => x.balls)), all.Lefty.balls, say)
})
