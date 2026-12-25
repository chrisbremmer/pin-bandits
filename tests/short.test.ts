import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import test, { before } from 'node:test'
import * as job from '../src/job'
import { gadgets } from '../src/games/kit'
import { twistById } from '../src/games/twist'
import { start, type Game } from '../src/rules'
import { supply } from '../src/shot'
import { reader } from '../worker/shots'

const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
before(() => supply(cased))

/** The vault on the table, finished with this many points over its target. */
function finish(s: job.Sheet, over = 0) {
  const v = job.vault(s, cased)
  const g: Game = { ...start(v.seed, undefined, v.twist), phase: 'done', setup: v.target + over }
  return job.settle(s, g, cased)
}
/** Cracks every vault up to this one, and takes the first gadget each time. */
function standing(seed: number, tier: number, stop: number) {
  let s = job.open(seed, tier)
  while (s.stop < stop) {
    s = finish(s)
    s = job.pick(s, job.offer(s)[0])
  }
  return s
}
const seeds = Array.from({ length: 400 }, (_, i) => (i * 2654435761) >>> 0)

// ─────────────── a job of five

/** Jobs written down before a scale could bring its own number of vaults: the locations,
 * the two contracts, the boards of every vault as dealt and dealt again, and the chutes
 * the watchman sat at. */
const recorded: [number, number[], string[], number[][], number[][]][] = [
  [
    1,
    [4, 0, 1, 2, 3],
    ['demolition-night', 'cut-the-power'],
    [
      [975419394, 2368724494, 3490912514],
      [3700878310, 902844375, 2258567670],
      [2771469506, 3509679786, 2080168881],
      [811616102, 3134414517, 3445225447],
      [2542707618, 230644853, 3389264768],
    ],
    [
      [3, 1, 2],
      [0, 4, 3],
      [1, 2, 0],
      [4, 3, 1],
    ],
  ],
  [
    77,
    [1, 3, 4, 0, 2],
    ['steady-hands', 'crooked-floor'],
    [
      [1446949791, 2279773051, 2896758996],
      [2675764503, 160466723, 2784223303],
      [3116201674, 1158761129, 102159949],
      [3343904980, 1972448495, 1651015010],
      [3984993097, 372621392, 829009517],
    ],
    [
      [2, 1, 3],
      [4, 0, 2],
      [1, 3, 4],
      [0, 2, 1],
    ],
  ],
  [
    20261224,
    [0, 3, 2, 4, 1],
    ['dead-centre', 'cut-the-power'],
    [
      [52044120, 2697216015, 4059966220],
      [4226705163, 3069047448, 777538903],
      [3177311292, 3592757527, 566807032],
      [929059319, 3316560354, 742594359],
      [2879230131, 604908956, 1949003411],
    ],
    [
      [1, 3, 2],
      [4, 0, 1],
      [3, 2, 4],
      [0, 1, 3],
    ],
  ],
]
test('a job of five is dealt as it was before a job could be shorter, and a parked one comes back', () => {
  for (const [seed, venues, [third, last], boards, chairs] of recorded)
    for (const [tier, scale] of job.tiers.entries()) {
      assert.equal(job.stopsOn(tier), job.stops)
      const plan = job.tour(seed, tier)
      assert.deepEqual(
        plan.map((at) => at.venue),
        venues,
      )
      assert.deepEqual(
        plan.map((at) => at.contract?.id),
        [undefined, undefined, third, undefined, last],
      )
      for (const [stop, at] of plan.slice(0, -1).entries()) {
        const exact =
          (scale.targets[stop] * (100 + job.pitch[at.venue])) / 100 + (job.lean[at.contract?.id ?? ''] ?? 0)
        assert.ok(at.target % 50 === 0 && Math.abs(at.target - exact) <= 25)
      }
      for (const [stop, deals] of boards.entries())
        for (const [attempt, board] of deals.entries()) {
          const v = job.deal(seed, tier, stop, attempt, [], cased)
          assert.deepEqual([v.seed, v.venue, v.target], [board, venues[stop], plan[stop].target])
          assert.equal(v.twist.watch, stop ? chairs[stop - 1][attempt] : undefined)
        }
      for (let stop = 0; stop < job.stops; stop++) {
        const s = standing(seed, tier, stop)
        assert.deepEqual([s.state, s.stop, s.kit.length], ['vault', stop, stop])
        assert.deepEqual(job.restore(JSON.parse(JSON.stringify(s)), cased), s)
        assert.equal(finish(s).state, stop === 4 ? 'done' : 'offer')
      }
    }
})

// ─────────────── a night's three

test('a night’s job is three vaults at three places, with one house rule and one set of sums', () => {
  // It stands behind the three on the start card, and is not one of them.
  assert.equal(job.tiers.length, job.tonight)
  assert.deepEqual(job.scales.slice(0, job.tonight), job.tiers)
  const scale = job.scales[job.tonight]
  assert.equal(job.stopsOn(job.tonight), 3)
  assert.ok(scale.targets.every((sum, i) => sum % 50 === 0 && sum > (scale.targets[i - 1] ?? 0)))
  assert.equal(new Set(job.scales.flatMap((t) => [t.id, t.name, t.stamp])).size, 3 * job.scales.length)

  const places = [0, 0, 0, 0, 0],
    doors = [0, 0, 0, 0, 0],
    rules = new Set<string>()
  for (const seed of seeds) {
    const plan = job.tour(seed, job.tonight)
    assert.deepEqual(job.tour(seed, job.tonight), plan)
    assert.equal(plan.length, 3)
    assert.equal(new Set(plan.map((at) => at.venue)).size, 3)
    for (const at of plan) places[at.venue]++
    doors[plan[2].venue]++
    // The rule is the last vault's, and never the one that takes the most off its sum.
    assert.deepEqual(
      plan.map((at) => !!at.contract),
      [false, false, true],
    )
    assert.ok(job.contracts.includes(plan[2].contract!.id) && plan[2].contract!.id !== 'dead-centre')
    assert.deepEqual(plan[2].contract, twistById(plan[2].contract!.id))
    rules.add(plan[2].contract!.id)
    // The last door asks for the most.
    assert.ok(plan.every((at) => at.target % 50 === 0))
    assert.ok(plan[2].target > Math.max(plan[0].target, plan[1].target))
    // Nobody sits at the first vault, and at the others he does.
    assert.deepEqual(
      [0, 1, 2].map((stop) => job.deal(seed, job.tonight, stop, 0, [], cased).twist.watch !== undefined),
      [false, true, true],
    )
  }
  // Every place comes up, and any but the Underworld can be the last door.
  assert.ok(places.every((times) => times > 0.5 * seeds.length))
  assert.equal(doors[4], 0)
  assert.ok(doors.slice(0, 4).every((times) => times > 0.18 * seeds.length))
  assert.equal(rules.size, job.contracts.length - 1)
})

test('a night’s job offers a gadget after the first and after the second vault, and ends with the third', () => {
  for (const seed of seeds.slice(0, 25)) {
    let s = job.open(seed, job.tonight)
    for (let stop = 0; stop < 3; stop++) {
      assert.deepEqual(job.restore(JSON.parse(JSON.stringify(s)), cased), s)
      s = finish(s, 100)
      assert.deepEqual([s.stop, s.state], [stop, stop < 2 ? 'offer' : 'done'])
      assert.deepEqual(job.restore(JSON.parse(JSON.stringify(s)), cased), s)
      if (stop === 2) break
      const cards = job.offer(s)
      assert.equal(new Set(cards).size, job.offered)
      assert.ok(cards.every((id) => gadgets.some((g) => g.id === id)))
      s = job.pick(s, cards[1])
    }
    assert.equal(s.kit.length, 2)
    assert.deepEqual([s.log.length, s.alarms], [3, 0])
    // It is over: nothing can be played, picked or taken any more.
    assert.throws(() => job.act(s, [], cased), /No vault is open/)
    assert.throws(() => job.pick(s, job.offer(s)[0]), /Not on offer/)
    // A fourth vault is no part of it, and three are not the whole of a job of five.
    assert.equal(job.restore({ ...s, log: [...s.log, { ...s.log[2], stop: 3 }] }, cased), undefined)
    for (const tier of [0, 1, 2]) assert.equal(job.restore({ ...s, tier }, cased), undefined)
  }
})

test('the third alarm ends a night’s job too, wherever the alarms rang', () => {
  for (const alarms of [
    [3, 0, 0],
    [0, 3, 0],
    [0, 0, 3],
    [1, 1, 1],
    [0, 2, 1],
  ]) {
    let s = job.open(2026, job.tonight)
    for (const [stop, rings] of alarms.entries()) {
      for (let i = 0; i < rings && s.state === 'vault'; i++) {
        assert.equal(s.attempt, i)
        s = finish(s, -50)
        assert.deepEqual(job.restore(JSON.parse(JSON.stringify(s)), cased), s)
      }
      if (s.state === 'off') break
      s = finish(s)
      assert.equal(s.stop, stop)
      if (s.state === 'offer') s = job.pick(s, job.offer(s)[0])
    }
    assert.deepEqual([s.state, s.alarms], ['off', job.alarms])
    // Three vaults and three alarms are never more than five vaults played.
    assert.ok(s.log.length <= 5)
  }
})
