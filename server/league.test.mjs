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
import { fileStore, leaguePath, mabelWait, Taken } from './store.mjs'
import * as page from '../src/league.ts'
import { initPhysics, shoot } from '../src/physics.ts'
import { supply } from '../src/shot.ts'
import { version } from '../src/challenge.ts'
import { checkTwist } from '../src/games/twist.ts'
import { dice, stroll } from '../src/moves.ts'
import { lockOf, measure, shotAt, shots } from '../src/odds.ts'
import { advance, start } from '../src/rules.ts'
import { reader } from '../worker/shots.ts'
import table from '../worker/shots.json'

await initPhysics()
// The table of shots is the physics, as the venue tests prove, and takes no time.
supply(reader(table.shots))

const hour = 60 * 60 * 1000
const dayLong = 24 * hour
const secret = 'league-test'
const dayName = (n) => new Date(n * dayLong).toISOString().slice(0, 10)
// A Monday without a house rule, on which a lock can be opened with two balls or more.
const today = Date.parse('2026-12-28') / dayLong
const day = dayName(today)
const noon = (n) => n * dayLong + 12 * hour
const sha = (text) => createHash('sha256').update(text).digest('hex')
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Balls as inputs, each a place in the list of shots. */
const throwing = (...list) => list.map((shot) => ({ type: 'drop', ...shots[shot] }))
/** A look at any two shots the house allows, and a different one for every `k`. */
function looking(n, k = 0, from = 0) {
  const lock = lockOf(vault(secret, n).seed, vault(secret, n).rules)
  return throwing(...lock.look(from, 1, dice(77 + k)))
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
/** Such a run played out, room and all. */
function run(n, ball, k = 0) {
  const { seed, rules } = vault(secret, n)
  return stroll(setup(n, ball, k).reduce(advance, start(seed, undefined, rules)), dice(k))
}

/** A league with a clock the test can set, on a record it can reopen. */
function league({ at = noon(today), ...options } = {}) {
  let now = at
  let disk
  const open = () =>
    createLeague({
      now: () => now,
      secret,
      wait: hour,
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
        ask('play', { day: on, kind, actions, ...(late ? { late } : {}) })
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
const onADay = ['daily', 'play', 'glass', 'ring', 'table', 'week']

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

test('a night is dealt from the secret, alone or in any order, and never like the one before', () => {
  const nights = Array.from({ length: 366 }, (_, i) => vault(secret, today + i))
  const face = (v) => v.rules.job.want.join()
  // Worked out again, backwards and alone, every night is the same night.
  for (let i = 365; i >= 0; i -= 7) assert.deepEqual(vault(secret, today + i), nights[i])
  for (const [i, v] of nights.entries()) {
    assert.ok(Number.isInteger(v.seed) && v.seed >= 0 && v.seed <= 0xffffffff, 'a seed the rules take')
    assert.deepEqual(checkTwist(v.rules), v.rules, 'rules the game takes')
    if (!i) continue
    assert.notEqual(v.seed % 5, nights[i - 1].seed % 5, 'place on ' + dayName(today + i))
    assert.notEqual(face(v), face(nights[i - 1]), 'picture on ' + dayName(today + i))
    assert.notEqual(v.rules.job.room, nights[i - 1].rules.job.room, 'room on ' + dayName(today + i))
  }
  // One hard lock and two house rules in any seven nights running, never on one night.
  const ruled = (v) => v.rules.once || v.rules.nudges !== undefined || v.rules.rail !== undefined
  for (let i = 0; i + 7 <= 366; i++) {
    const week = nights.slice(i, i + 7)
    assert.equal(week.filter((v) => v.hard).length, 1)
    assert.equal(week.filter(ruled).length, 2)
    assert.ok(!week.some((v) => v.hard && ruled(v)))
  }
  // Ten nights running are nine pictures at least, and nearly always ten.
  const tens = Array.from({ length: 357 }, (_, i) => new Set(nights.slice(i, i + 10).map(face)).size)
  assert.ok(Math.min(...tens) >= 9 && tens.filter((n) => n === 10).length > 300, String(Math.min(...tens)))
  assert.equal(new Set(nights.map(face)).size, 22, 'every picture has its night')
  assert.equal(new Set(nights.map((v) => v.seed)).size, 366)
  // Another league has another calendar.
  assert.ok(nights.every((v, i) => vault('another secret', today + i).seed !== v.seed))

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
    const { seed, rules, hard } = vault(secret, n)
    const lock = lockOf(seed, rules)
    const [newcomer, careful] = ['casual', 'careful'].map((who, k) => measure(lock, who, dice(n + k), 1500))
    const on = dayName(n)
    const open = (list) => mean(list.map((m) => m.open))
    for (const m of [...newcomer, ...careful])
      assert.ok(m.short <= m.open + out, `${on}: one short ${m.short} and open ${m.open}`)
    for (const m of newcomer) assert.ok(m.open >= (hard ? 0.4 : 0.5) - out, `${on}: casual ${m.open}`)
    for (const m of careful) assert.ok(m.open >= 0.6 - out, `${on}: careful ${m.open}`)
    assert.ok(open(careful) <= (hard ? 0.85 : 0.9) + out, `${on}: careful ${open(careful)}`)
    assert.ok(mean(careful.map((m) => m.copied)) <= 0.2 + out, `${on}: their own look lights all of it`)
    if (hard) assert.ok(open(newcomer) <= 0.5 + out, `${on}: hard, and casual ${open(newcomer)}`)
    else casual.push(open(newcomer))
    // Three to five symbols, four balls, and no rule about what anything pays.
    assert.ok(rules.job.want.length >= 3 && rules.job.want.length <= 5)
    assert.deepEqual(
      Object.keys(rules).filter((k) => !['id', 'name', 'blurb', 'job', 'once', 'nudges', 'rail'].includes(k)),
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
      return [lockOf(seed, rules).lights, run(n, 0).bonus]
    })
  const looked = sums()
  supply(shoot)
  try {
    assert.deepEqual(sums(), looked, 'and the physics says the same')
    // A table without the shot is this server's fault, and nobody made an illegal move.
    const ada = league().enroll(ADA)
    supply(() => assert.fail('No such shot'))
    assert.throws(() => ada.look(throwing(0, 1)), { message: 'No such shot' })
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

  // The first look anybody ever makes is balls 1 and 2, whoever has seen them.
  eve.ask('join', { code: crew })
  assert.equal(half(eve), 0)
  assert.equal(eve.look(looking(today, 4)).from, 0)
  // Two crews are counted together, and nobody twice.
  const [fay, gil] = l.old('Smoky Lantern', 'Dusty Weasel')
  l.crew(HATS, fay, bo, gil)
  gil.ask('join', { code: crew })
  // Bo has seen balls 3 and 4, and Ada and Eve balls 1 and 2.
  assert.deepEqual([half(fay), half(gil)], [0, 2])
})

test('a look is two balls of that half, once, and counts for nothing', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  const crew = l.crew(OWLS, ada, bo)
  const { seed, rules } = vault(secret, today)
  ada.look(looking(today))
  const mine = looking(today, 5, 2)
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

test('chalk is sealed until a player has looked, and then says who and which symbols', () => {
  const l = league()
  const [ada, bo, cy] = l.old(ADA, BO, CY)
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
  assert.deepEqual(
    di.ask('glass', { day }).lines.map((x) => x.name),
    [DI, DI],
  )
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

test('Mabel rings when the wait is over, and makes up two lines on the balls of the other half', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  l.crew(OWLS, ada, bo)
  ada.look(looking(today))
  const glass = () => ada.ask('glass', { day })
  const hers = (view = glass()) => view.lines.filter((x) => !x.id)
  assert.deepEqual(glass().mabel, { rung: false, at: noon(today) + hour })
  assert.deepEqual([hers(), Object.keys(glass().odds).sort()], [[], ['friends', 'mabel', 'now']])
  l.wind(hour - 1)
  assert.equal(glass().mabel.rung, false)
  l.wind(1)
  const rung = glass()
  assert.deepEqual(rung.mabel, { rung: true, at: noon(today) + hour })
  assert.deepEqual(Object.keys(rung.odds).sort(), ['friends', 'now'])
  assert.deepEqual(
    hers().map((x) => [x.ball, x.name]),
    [2, 2, 3, 3].map((ball) => [ball, 'Mabel']),
  )
  // They are shots the house allows, and different ones.
  assert.equal(new Set(hers().map(shotAt)).size >= 2, true)
  // She says the same after a restart, and a friend who comes later rubs nothing out.
  l.reopen()
  assert.deepEqual(glass(), rung)
  bo.look(looking(today, 8, 2))
  const drawn = (view) => view.lines.map((x) => x.ball + '/' + shotAt(x))
  for (const line of drawn(rung)) assert.ok(drawn(glass()).includes(line), line)
  assert.equal(glass().friends, 1)
  // Bo waits for her as well. Balls 1 and 2 have Ada's chalk on them, so she brings one more to each.
  assert.equal(bo.ask('daily', { day }).mabel.rung, false)
  l.wind(5 * hour)
  assert.deepEqual(bo.ask('daily', { day }).mabel, { rung: true, at: noon(today) + 2 * hour })
  assert.deepEqual(
    hers(bo.ask('glass', { day })).map((x) => x.ball),
    [0, 1],
  )
  assert.equal(glass().mabel.at, rung.mabel.at, 'and one player\u2019s call is not another\u2019s')
})

test('on a first evening and on an old paper Mabel has rung already, and she can be made to', () => {
  const l = league()
  const ada = l.enroll(ADA)
  ada.look(looking(today))
  assert.deepEqual(ada.ask('daily', { day }).mabel, { rung: true, at: noon(today) })
  assert.equal(ada.ask('glass', { day }).lines.filter((x) => !x.id).length, 4)
  ada.look(looking(today - 3), dayName(today - 3))
  assert.equal(ada.ask('daily', { day: dayName(today - 3) }).mabel.rung, true)
  // Another part of the game may have earned her call.
  const [bo] = l.old(BO)
  assert.throws(() => bo.ask('ring', { day }), code('sealed', 403))
  bo.look(looking(today))
  assert.equal(bo.ask('daily', { day }).mabel.rung, false)
  l.wind(1000)
  assert.deepEqual(bo.ask('ring', { day }), { mabel: { rung: true, at: noon(today) + 1000 } })
  const { lines } = bo.ask('glass', { day })
  assert.deepEqual(bo.ask('ring', { day }), { mabel: { rung: true, at: noon(today) + 1000 } }, 'once a day')
  assert.deepEqual(bo.ask('glass', { day }).lines, lines)
  // No wait at all is a wait that is over.
  const quick = league({ wait: 0 })
  const [cy] = quick.old(CY)
  cy.look(looking(today))
  assert.equal(cy.ask('daily', { day }).mabel.rung, true)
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
    assert.equal(odds.now, lock.run(glass, 'casual').open)
    // Played by hand, many times over, as somebody who follows any chalk that helps.
    const R = dice(9)
    let open = 0
    for (let i = 0; i < 20000; i++) {
      let at = 0
      for (let ball = 0; ball < 4 && (at & lock.whole) !== lock.whole; ball++) {
        const good = glass[ball].filter(
          (shot) => lock.free(at)[shot] && lock.lights[ball][shot] & lock.whole & ~at,
        )
        const any = shots.flatMap((s, shot) => (lock.free(at)[shot] ? (s.nudge ? [shot] : [shot, shot]) : []))
        const next = good.length ? good : any
        at = lock.after(at, ball, next[R(next.length)])
      }
      if ((at & lock.whole) === lock.whole) open++
    }
    assert.ok(Math.abs(open / 20000 - odds.now) < 0.015, `${open / 20000} and ${odds.now}`)
    return odds
  }
  const alone = check()
  assert.ok(alone.mabel > alone.now && alone.friends > alone.mabel, JSON.stringify(alone))
  assert.deepEqual(ada.ask('glass', { day }).odds, alone, 'the same glass has the same figures')
  // Bo thinks before he throws, so his chalk is of some use.
  bo.look(throwing(...lock.look(2, 8, dice(5))))
  const two = check()
  assert.ok(two.now > alone.now + 0.05, `${alone.now} and ${two.now}`)
  cy.look([])
  cy.look(looking(today, 2, cy.look([]).from))
  di.look(looking(today, 3, di.look([]).from))
  assert.equal(ada.ask('glass', { day }).friends, 3)
  assert.deepEqual(
    Object.keys(check()),
    ['now', 'mabel'],
    'nothing is said of three friends once there are three',
  )
  l.wind(hour)
  assert.deepEqual(Object.keys(check()), ['now'])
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
  // The result stands when the lock opens, whatever becomes of the room.
  assert.deepEqual(ada.crack(balls), { kind: 'crack', from: 0, playing: balls, ball: 3 })
  assert.equal(ada.ask('daily', { day }).stage, 'done')
  assert.equal(bo.ask('table', { day, crew }).rows[0].cracked, true)
  assert.throws(() => ada.crack([...balls, balls[0]]), code('illegal'), 'the balls left are not thrown')
  const last = { kind: 'crack', from: 0, ball: 3, take: opens.bonus }
  assert.deepEqual(ada.crack(opens.actions), last)
  assert.deepEqual(ada.crack(opens.actions), last, 'an answer that was lost is given again')
  for (const { actions } of [run(today, 2), run(today, 0), run(today, 3, 1)])
    assert.throws(() => ada.crack(actions), { message: 'You have had your go at this one.' })
  const { crack } = ada.ask('daily', { day })
  assert.deepEqual([crack.ball, crack.take, crack.actions], [3, opens.bonus, opens.actions])

  // A lock that holds is a result too, and leaves the way out.
  bo.look(looking(today, 1, bo.look([]).from))
  const held = run(today, 0)
  assert.equal(held.mode, 'getaway')
  assert.deepEqual(bo.crack(held.actions), { kind: 'crack', from: 2, ball: 0, take: held.bonus })
})

test('nothing a page says about a result is believed', () => {
  const l = league()
  const [ada] = l.old(ADA)
  const crew = l.crew(OWLS, ada)
  ada.look(looking(today))
  const before = JSON.stringify(l.record())
  const good = run(today, 4).actions
  const door = good.findIndex((a) => a.type === 'choose')
  const swap = (i, change) => good.map((a, at) => (at === i ? { ...a, ...change } : a))
  const bad = [
    [...good, good.at(-1)],
    Array(limits.actions + 1).fill(good[0]),
    ...[{ lane: 5 }, { lane: -1 }, { lane: 1.5 }, { lane: '1' }, { lane: null }].map((x) => swap(0, x)),
    ...[{ rail: 0 }, { rail: 2 }, { rail: '1' }, { nudge: 2 }, { nudge: true }].map((x) => swap(1, x)),
    // The room is the one on the front page, and nobody is let in by saying so.
    ...['getaway', 'gold', 'vault', 5].map((mode) => swap(door, { mode })),
    // Fields the rules never read would be kept and shown to a whole crew.
    ...[{ ball: 1 }, { cracked: true }, { note: 'hello-crew' }, { lit: 7 }].map((x) => swap(1, x)),
    ...[{ type: 'win' }, { type: 'DROP' }, { type: '' }, { type: 7 }].map((x) => swap(0, x)),
    [good[door], ...good],
    [good[0], good[door]],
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
  for (const extra of [{ ball: 1 }, { take: 99999 }, { result: 'open' }, { half: 2 }, { from: 2 }])
    assert.throws(() => ada.ask('play', { day, kind: 'crack', actions: good, ...extra }), code('invalid'))
  for (const kind of ['blind', 'inside', 'done', '', null, 7, ['crack'], undefined])
    assert.throws(() => ada.ask('play', { day, kind, actions: good }), code('invalid'), String(kind))
  for (const late of [false, 1, 'yes', null])
    assert.throws(() => ada.ask('play', { day, kind: 'crack', actions: good, late }), code('invalid'))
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
  const lane = (a) => ({ ...a, lane: (a.lane + 1) % 5 })
  ada.look([balls[0], lane(balls[1])])
  bo.look([balls[2], lane(balls[3])])
  const { lines } = ada.ask('glass', { day })
  assert.ok(!lines.some((x) => x.ball === 1 && shotAt(x) === shotAt(balls[1])))
  ada.crack([...balls, { type: 'choose', mode: 'getaway' }])
  const { crack } = ada.ask('daily', { day })
  assert.deepEqual(
    [crack.ball, crack.by, crack.on],
    [0, [ada.id, null, bo.id, null], { friends: 1, mabel: false }],
  )
  // Mabel's chalk is hers, and what there was to go by is what there was when the run began.
  const [cy] = l.old(CY)
  const second = { ...lane(balls[1]) }
  cy.look([lane(balls[0]), second])
  cy.ask('ring', { day })
  const hers = cy.ask('glass', { day }).lines.filter((x) => !x.id)
  const down = (ball) => ({ type: 'drop', ...shots[shotAt(hers.find((x) => x.ball === ball))] })
  const mine = [lane(balls[0]), second, down(2), down(3)]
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
      {
        ...sealed.rows[0],
        cracked: undefined,
        ball: 2,
        take: a.bonus,
        by: [null, null],
        on: { friends: 1, mabel: false },
      },
      {
        ...sealed.rows[1],
        cracked: undefined,
        ball: 0,
        take: b.bonus,
        by: [null, null, null, null],
        on: { friends: 1, mabel: false },
      },
      { ...sealed.rows[2], cracked: undefined, ball: null },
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
  ada.crack(run(today, 0).actions)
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
  assert.equal(bo.ask('table', { day: yesterday, crew }).rows.filter((r) => r.looked).length, 0)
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

test('the front page is for everybody, and an invitation says how many have looked', () => {
  const l = league()
  const [ada, bo] = l.old(ADA, BO)
  const crew = l.crew(OWLS, ada, bo)
  const { seed, rules } = vault(secret, today)
  const front = { day, seed, rules, stage: 'look', from: 0, seen: [0, 0], looks: [] }
  assert.deepEqual(l.call('daily', { day }), front)
  ada.look(looking(today))
  bo.look(looking(today, 1, 2))
  assert.deepEqual(l.call('daily', { day }), front, 'nothing of anybody to somebody without a name')
  assert.deepEqual(l.call('daily', { day, crew }), {
    ...front,
    seen: [1, 1],
    crew: { code: crew, name: OWLS },
  })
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
  const { seed, rules, hard } = vault(secret, today + 1)
  assert.deepEqual(ada.ask('daily', { day }).next, {
    place: seed % 5,
    blurb: rules.blurb,
    ...(hard ? { hard } : {}),
  })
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
    for (const on of [day, tomorrow]) record.days[on].hard = 'then'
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
    [ada.ask('daily', { day }).hard, ada.ask('daily', { day: tomorrow }).hard],
    [true, vault(secret, today + 1).hard || undefined],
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
  assert.ok(ada.ask('glass', { day }).lines.every((x) => x.you))
  assert.throws(() => as(nell, 'me'), code('token', 403))
  assert.throws(() => ada.ask('join', { code: theirs }), code('crew', 404), 'their own crew went with them')
  const record = l.record()
  assert.deepEqual(Object.keys(record.players), [String(ada.id)])
  assert.deepEqual(Object.keys(record.days[day].runs), [String(ada.id)])
  // Asked back, they are new players with nothing to their names.
  assert.notEqual(side.standin('Nell').id, nell.id)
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
  assert.deepEqual((await page.mine('ring', { day })).mabel, { rung: true, at: noon(today) })
  assert.deepEqual(await play('crack', opens.actions.slice(0, 1)), {
    kind: 'crack',
    from: 0,
    playing: opens.actions.slice(0, 1),
  })
  assert.deepEqual((await page.mine('daily', { day })).playing, {
    kind: 'crack',
    actions: opens.actions.slice(0, 1),
  })
  const done = { kind: 'crack', from: 0, ball: 2, take: opens.bonus }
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

test('where the league is kept and how long Mabel takes come from the environment only', async (t) => {
  const root = fileURLToPath(new URL('..', import.meta.url))
  assert.equal(leaguePath({}), join(root, 'data.nosync', 'league.json'))
  assert.equal(leaguePath({ LEAGUE_DATA: '' }), join(root, 'data.nosync', 'league.json'))
  assert.equal(leaguePath({ LEAGUE_DATA: '/somewhere/else.json' }), '/somewhere/else.json')
  assert.match(readFileSync(join(root, '.gitignore'), 'utf8'), /^\*\.nosync$/m, 'and git never sees it')
  assert.equal(mabelWait({}), undefined)
  assert.equal(mabelWait({ LEAGUE_MABEL_MINUTES: '' }), undefined)
  assert.equal(mabelWait({ LEAGUE_MABEL_MINUTES: '0' }), 0)
  assert.equal(mabelWait({ LEAGUE_MABEL_MINUTES: '180' }), 3 * hour)
  assert.equal(mabelWait({ LEAGUE_MABEL_MINUTES: '0.5' }), 30 * 1000)
  for (const bad of ['-1', 'soon', '1e9', 'NaN', 'Infinity'])
    assert.throws(() => mabelWait({ LEAGUE_MABEL_MINUTES: bad }), /LEAGUE_MABEL_MINUTES/, bad)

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
  const serve = () => command(t, { LEAGUE_DATA: path, LEAGUE_MABEL_MINUTES: '0', PARTY_DIST: dir })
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
  const look = throws({ ...daily.rules, look: 0 })
  assert.deepEqual(await mine(first, 'play', { kind: 'look', actions: look }), { kind: 'look', from: 0 })
  const done = await mine(first, 'play', { kind: 'crack', actions: throws(daily.rules) })
  assert.ok(done.ball >= 0 && done.take >= 0)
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
  assert.deepEqual([back.crack.ball, back.crack.take, back.look], [done.ball, done.take, look])
  assert.equal(back.mabel.rung, true)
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
  // A setting nobody can read is a slip at the keyboard, so that one stops the server and says why.
  await assert.rejects(
    command(t, { LEAGUE_DATA: join(dir, 'new.json'), LEAGUE_MABEL_MINUTES: 'soon' }),
    /The party server stopped: LEAGUE_MABEL_MINUTES is a number of minutes[^\n]+\n$/,
  )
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
  for (const word of [...days, 'Newcomer', 'Regular', 'Sharp', 'day off', 'balls 3 and 4', 'Cracked on ball'])
    assert.ok(played.out.includes(word), word + ' in:\n' + played.out)
  const text = readFileSync(path, 'utf8')
  const record = JSON.parse(text)
  assert.deepEqual(
    Object.values(record.players).map((p) => [p.name, p.standin]),
    ['Nell', 'Otis', 'Pearl', 'Gus', 'Dot', 'Lefty'].map((name) => [name, true]),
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
    ['Gus', 'Dot'],
    ['Nell', 'Otis', 'Pearl', 'Lefty'],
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

test('over four weeks the sharper stand-ins open more', async (t) => {
  const { path, run, serve } = await script(t, noon(today))
  // On a secret of the test's own, so these are the same four weeks every time.
  serve(() => {})
  const played = await run('--day', '2025-02-28', '--days', '28')
  assert.equal(played.status, 0, played.out)
  const { players, days } = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(Object.values(days).filter((d) => Object.keys(d.runs).length).length, 28)
  /** How often they opened it, and with how many balls. */
  const record = (...names) => {
    const ids = Object.values(players).flatMap((p) => (names.includes(p.name) ? [p.id] : []))
    const cracks = Object.values(days).flatMap(({ runs }) => ids.flatMap((id) => runs[id]?.crack ?? []))
    const open = cracks.filter((c) => c.ball)
    return { share: open.length / cracks.length, balls: open.reduce((n, c) => n + c.ball, 0) / open.length }
  }
  const [sharp, fresh] = [record('Nell', 'Dot'), record('Pearl', 'Lefty')]
  assert.ok(sharp.share > fresh.share, JSON.stringify({ sharp, fresh }))
  assert.ok(sharp.balls < fresh.balls, JSON.stringify({ sharp, fresh }))
})
