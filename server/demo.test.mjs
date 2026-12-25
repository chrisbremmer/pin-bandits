import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo } from './demo.mjs'
import { createLeague } from './league.mjs'
import { version } from '../src/challenge.ts'
import { twistById } from '../src/games/twist.ts'
import { dice, stroll } from '../src/moves.ts'
import { initPhysics } from '../src/physics.ts'
import { start } from '../src/rules.ts'

await initPhysics()

const minute = 60 * 1000
/** A demo on a record in memory, with a clock the test can turn. */
function living(disk = {}, options = {}) {
  let now = new Date(2026, 11, 24, 9).getTime()
  const file = {
    load: () => (disk.text ? JSON.parse(disk.text) : undefined),
    save: (state) => void (disk.text = JSON.stringify(state)),
  }
  const { record, wrap } = demo(file, { clock: () => now, wait: minute, ...options })
  const league = wrap(createLeague({ secret: 'demo-test', ...record }))
  return { disk, wait: (ms) => (now += ms), ask: (op, body = {}) => league({ version, op, ...body }) }
}
const wander = (d, k) => stroll(start(d.seed, undefined, d.twist && twistById(d.twist)), dice(k)).actions
const been = (rows, kind) => rows.filter((r) => r.standin && r[kind] !== null && r[kind] !== false).length

test('a demo has a living crew, answers a real player and turns the day', () => {
  const d = living()
  const day = '2026-12-24'
  const hello = d.ask('hello')
  assert.equal(hello.demo.crew.name, 'Night Shift')
  const { token, id } = d.ask('enroll', { name: 'Ann' })
  const crew = d.ask('join', { token, code: hello.demo.crew.code }).code
  const seat = { token, crew, day }

  // Six days behind it, and three of the crew in before breakfast. All flagged.
  const week = d.ask('week', seat)
  assert.equal(week.members.filter((m) => m.standin).length, 6)
  assert.ok(week.members.filter((m) => m.standin).every((m) => m.played >= 3))
  assert.equal(week.days.filter((x) => x.rows.some((r) => r.blind)).length, 7)
  const morning = d.ask('table', seat)
  assert.equal(morning.sealed, true)
  assert.equal(been(morning.rows, 'blind'), 3)

  // Nobody else turns up until a real player has been in.
  d.wait(10 * minute)
  assert.equal(been(d.ask('table', seat).rows, 'blind'), 3)
  const vault = d.ask('daily', { token, day })
  assert.equal(d.ask('submit', { token, day, actions: wander(vault, 1) }).kind, 'blind')
  assert.equal(been(d.ask('table', seat).rows, 'blind'), 3)
  d.wait(minute)
  assert.equal(been(d.ask('table', seat).rows, 'blind'), 4)
  assert.equal(been(d.ask('table', seat).rows, 'inside'), 0)
  assert.equal(d.ask('intel', seat).lookouts.ready, true)
  d.wait(minute + 1)
  // The first to come back uses a drop of mine, and I get the scout's mark.
  const after = d.ask('table', seat)
  assert.equal(been(after.rows, 'inside'), 1)
  assert.ok(after.rows.find((r) => r.id === id).scout >= 1)
  d.wait(2 * minute)
  assert.equal(been(d.ask('table', seat).rows, 'inside'), 2)

  // Tomorrow needs a player, keeps yesterday and has a crew of its own.
  assert.throws(() => d.ask('tomorrow'), { code: 'token' })
  assert.deepEqual(d.ask('tomorrow', { token }), { day: '2026-12-25' })
  assert.equal(d.ask('hello').day, '2026-12-25')
  const next = d.ask('week', { token, crew, day: '2026-12-25' })
  assert.ok(next.members.find((m) => m.you).take > 0)
  assert.equal(d.ask('daily', { token, day: '2026-12-25' }).stage, 'blind')
  assert.equal(been(d.ask('table', { token, crew, day: '2026-12-25' }).rows, 'blind'), 3)

  // A restart on the same file is the same demo, on the same day.
  const again = living(d.disk)
  assert.equal(again.ask('hello').day, '2026-12-25')
  assert.equal(again.ask('me', { token }).name, 'Ann')
  const fresh = living(d.disk, { fresh: true })
  assert.equal(fresh.ask('hello').day, day)
  assert.throws(() => fresh.ask('me', { token }), { code: 'token' })
})

test('a demo never plays over a real league, and a real league is no demo', () => {
  let saved = 0
  const file = { load: () => ({ serial: 1, players: {} }), save: () => saved++ }
  for (const fresh of [false, true]) assert.throws(() => demo(file, { fresh }), /not a demo/)
  assert.equal(saved, 0)
  const plain = createLeague({ now: () => Date.UTC(2026, 11, 24, 12), secret: 'plain' })
  assert.equal('demo' in plain({ version, op: 'hello' }), false)
  const { token } = plain({ version, op: 'enroll', name: 'Ann' })
  assert.throws(() => plain({ version, op: 'tomorrow', token }), { code: 'invalid' })
})
