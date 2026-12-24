import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics, shoot } from '../src/physics'
import { decode, replay } from '../src/challenge'
import { cues, Flight, type Cue, type FlightOptions } from '../src/flight'
import { settle } from '../src/games/getaway'
import { gildPay, goldPaid } from '../src/games/gild'
import { advance, start } from '../src/rules'

const line = (c: Cue) => [c.kind, c.ball, c.points, c.x, c.y].join(':')
const scene = (seed: number, step: number, theme = 'setup') => ({
  seed,
  step,
  theme,
  tags: [0, 4, 8],
  hits: [],
  gold: theme === 'gold' ? 5 : -1,
})
const variant = (seed: number, step: number, lane: number, rail: number) => (way: -1 | 1) =>
  shoot(seed, step, lane, rail, way)
/** Fly at a display rate, optionally nudging once the offer has stood a while. */
function fly(flight: Flight, ms: (i: number) => number, way?: -1 | 1, wait = 400) {
  const log: string[] = []
  let offered = 0,
    total = 0
  for (let i = 0; !flight.done; i++) {
    assert.ok(i < 20000)
    const dt = ms(i)
    for (const c of flight.tick(dt)) log.push(line(c))
    total += dt
    if (flight.offered) offered += dt
    if (way && offered >= wait) flight.nudge(way)
  }
  return { log, offered, total }
}
const rates: ((i: number) => number)[] = [
  () => 1000 / 30,
  () => 1000 / 60,
  () => 1000 / 120,
  (i) => [16, 65, 3, 41, 8][i % 5],
]

test('30 / 60 / 120 Hz and a stuttering display perform one ledger in one order', async () => {
  await initPhysics()
  for (let seed = 0; seed < 5; seed++)
    for (const [step, lanes, theme] of [
      [0, [1], 'setup'],
      [2, [3], 'setup'],
      [7, [0, 2, 4], 'getaway'],
      [8, [0, 1, 2, 3, 4], 'gold'],
    ] as const) {
      const paths = lanes.map((lane) => shoot(seed, step, lane, 1))
      const s = scene(seed, step, theme)
      const expected = cues(paths, s).map(line)
      for (const opts of [{}, { slow: true }, { reduced: true }] as FlightOptions[])
        for (const ms of rates) assert.deepEqual(fly(new Flight(paths, s, opts), ms).log, expected)
      // Skipping part way settles the remainder without repeats.
      const cut = new Flight(paths, s)
      const log = Array.from({ length: 60 }, () => cut.tick(16)).flat()
      const rest = cut.finish()
      assert.ok(rest.every((c) => c.skipped))
      assert.deepEqual([...log, ...rest].map(line), expected)
      assert.deepEqual(cut.finish(), [])
      const shown = cues(paths, s).reduce((n, c) => n + c.points, 0)
      const paid = settle(paths, theme === 'setup' ? 'setup' : 'volley', s.tags, s.hits)
      const golden = goldPaid(
        paths.map((p) => p.cup),
        s.gold,
      )
      assert.equal(shown, paid.pins + paid.pockets + golden)
    }
})

test('a golden volley shows exactly what advance() awards for it', async () => {
  await initPhysics()
  let several = 0,
    steel = 0
  for (let seed = 0; seed < 30; seed++) {
    const poured = advance(start(seed, 'motherlode'), { type: 'spin' })
    for (let cup = 0; cup < 7; cup++)
      for (const rail of [-1, 1]) {
        const before = advance(poured, { type: 'gild', cup })
        const after = advance(before, { type: 'volley', wide: true, rail })
        const won = after.events.slice(before.events.length)
        // The set bonus belongs to the whole volley, not to a moment on the glass.
        const paid = won.filter((e) => e.label !== 'All three symbols').reduce((n, e) => n + e.points, 0)
        const list = cues(after.paths, { ...before, theme: before.phase })
        assert.equal(
          list.reduce((n, c) => n + c.points, 0),
          paid,
          [seed, cup, rail].join('/'),
        )
        const golden = list.filter((c) => c.gilded)
        assert.equal(golden.length * gildPay[cup], won.find((e) => e.label === 'Golden cup')?.points ?? 0)
        for (const c of golden) assert.ok(c.points > gildPay[cup])
        if (golden.length > 1) several++
        steel += list.filter((c) => c.kind === 'cup' && c.cup === cup && !c.gilded).length
      }
  }
  assert.ok(several > 10 && steel > 10)
})

test('a nudge replaces only what comes after the gate, at any frame rate', async () => {
  await initPhysics()
  for (let seed = 0; seed < 5; seed++)
    for (const way of [-1, 1] as const) {
      const p = shoot(seed, 1, 2, 1)
      const s = scene(seed, 1)
      const expected = cues([shoot(seed, 1, 2, 1, way)], s).map(line)
      for (const ms of rates) {
        const flight = new Flight([p], s, { live: true, variant: variant(seed, 1, 2, 1) })
        const { log } = fly(flight, ms, way)
        assert.equal(flight.chosen, way)
        assert.deepEqual(log, expected)
        assert.ok(log.some((l) => l.startsWith('nudge')))
      }
    }
})

test('the nudge window is long enough for a thumb, then passes without a penalty', async () => {
  await initPhysics()
  for (let seed = 0; seed < 30; seed++)
    for (const reduced of [false, true]) {
      const p = shoot(seed, 0, seed % 5, 1)
      const flight = new Flight([p], scene(seed, 0), {
        live: true,
        reduced,
        variant: variant(seed, 0, seed % 5, 1),
      })
      const { offered, log } = fly(flight, () => 1000 / 60)
      assert.ok(offered >= 1150 && offered <= 1600, 'window ' + offered)
      assert.equal(flight.chosen, 0)
      assert.deepEqual(log, cues([p], scene(seed, 0)).map(line))
    }
})

test('one nudge per live drop, and only before the gate', async () => {
  await initPhysics()
  const p = shoot(0, 0, 2, 1)
  const make = (live: boolean) => new Flight([p], scene(0, 0), { live, variant: variant(0, 0, 2, 1) })
  assert.equal(make(false).nudge(1), false)
  const flight = make(true)
  while (!flight.offered) flight.tick(16)
  assert.equal(flight.nudge(-1), true)
  assert.equal(flight.offered, false)
  assert.equal(flight.nudge(1), false)
  assert.equal(flight.chosen, -1)
  // The kick follows within a quarter second of the thumb.
  let ms = 0
  while (!flight.tick(8).some((c) => c.kind === 'nudge')) ms += 8
  assert.ok(ms < 250, 'kick after ' + ms)
  const late = make(true)
  while (late.t < p.gate) late.tick(4)
  assert.equal(late.nudge(1), false)
  // A skip keeps the choice made so far.
  const skipped = make(true)
  skipped.tick(100)
  assert.equal(skipped.nudge(1), true)
  skipped.finish()
  assert.equal(skipped.chosen, 1)
})

test('a decoded challenge performs the points on its receipt', async () => {
  await initPhysics()
  const history = replay(decode('#pb3.0.2363akz'))
  let shown = 0
  history.slice(1).forEach((after, i) => {
    const before = history[i]
    if (!after.paths.length) return
    const s = { ...before, theme: before.phase, gold: after.gold }
    shown += cues(after.paths, s).reduce((n, c) => n + c.points, 0)
  })
  const receipt = history.at(-1)!.events.filter((e) => /Tags|Locks|Cup|Trick|Golden/.test(e.label))
  assert.equal(
    shown,
    receipt.reduce((n, e) => n + e.points, 0),
  )
})
