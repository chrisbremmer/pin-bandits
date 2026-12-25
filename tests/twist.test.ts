import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics, shoot, type Path } from '../src/physics'
import { supply } from '../src/shot'
import { advance, start, unlocked, type Action, type Game, type Mode } from '../src/rules'
import { decode, encode, replay, version } from '../src/challenge'
import { cups as faces, draw } from '../src/games/setup'
import { gildPay } from '../src/games/gild'
import { cues } from '../src/flight'
import { dice, stroll } from '../src/moves'
import {
  checkTwist,
  chuteShut,
  jobProgress,
  nudgesLeft,
  onBoard,
  openDoors,
  price,
  rate,
  setupDrops,
  twistById,
  twists,
  type Twist,
} from '../src/games/twist'
import { best, usual } from '../scripts/aim'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'
import { fields, frames, ledger, moves, options, type Recorded } from './untwisted'
import recorded from './untwisted.json'

before(initPhysics)

const book = recorded as unknown as Recorded
const twist = (extra: Partial<Twist> = {}): Twist => ({
  id: 'test',
  name: 'Test Twist',
  blurb: 'A rule for the tests.',
  ...extra,
})
const drop = (lane: number, rail = 1, nudge = 0): Action => ({ type: 'drop', lane, rail, nudge })
const choose = (mode: Mode): Action => ({ type: 'choose', mode })
const volley = (wide: boolean, rail: number): Action => ({ type: 'volley', wide, rail })
const play = (g: Game, ...actions: Action[]) => actions.reduce(advance, g)
/** Seven values no two of which, doubled or not, could be mistaken for another. */
const odd = [7, 11, 13, 17, 19, 23, 29]
const sum = (list: { points: number }[]) => list.reduce((n, e) => n + e.points, 0)
/** What one input paid, line by line. The latest input unless another is named. */
const paid = (g: Game, action = g.actions.length - 1) =>
  Object.fromEntries(g.events.filter((e) => e.action === action).map((e) => [e.label, e.points]))
const illegal = (g: Game, a: Action) => assert.throws(() => advance(g, a), /^Error: Invalid heist action$/)

type Fake = {
  cup?: number
  /** The neon marker was over the launched ball's cup. */
  double?: boolean
  hits?: number[]
  /** Split balls: the cup each found, and whether the marker was over it. */
  branches?: [cup: number, double?: boolean][]
  /** Points of each machine the ball set off. */
  machines?: number[]
}
/** A ball with exactly the detail the physics reports for one. */
function ball(f: Fake): Path {
  const cup = f.cup ?? 3
  const value = faces[cup] * (f.double ? 2 : 1)
  const branches = (f.branches ?? []).map(([at, twice]) => ({
    start: 0,
    frames: [],
    cup: at,
    value: faces[at] * (twice ? 2 : 1),
    parent: 0,
  }))
  const triggers = (f.machines ?? []).map((points) => ({
    x: 0,
    y: 0,
    frame: 0,
    kind: 'chip' as const,
    points,
    ball: 0,
  }))
  const tricks = value - faces[cup] + sum(triggers) + branches.reduce((n, b) => n + b.value, 0)
  return { cup, value, tricks, hits: f.hits ?? [], gate: 0, frames: [], contacts: [], branches, triggers }
}
/** Play with shots made to order, then hand the physics its job back. */
function rigged(shot: (lane: number, rail: number) => Fake, run: () => void) {
  supply((_seed, _step, lane, rail) => ball(shot(lane, rail)))
  try {
    run()
  } finally {
    supply(shoot)
  }
}

test('a heist without a twist is, byte for byte, what it was before twists', () => {
  assert.equal(book.version, version, 'record tests/untwisted.json again with the new rules version')
  const plain = twist()
  let shots = 0
  for (const [code, was, legal] of book.runs) {
    const g = decode(code)
    assert.equal(g.twist, null)
    assert.equal(encode(g), code)
    const list = frames(g.seed, undefined, g.actions)
    assert.equal(ledger(list), was, code + ' ledger')
    assert.equal(moves(list), legal, code + ' legal moves')
    // The detail a twist prices from adds up to the printed game on every real shot.
    for (const p of list.flatMap((frame) => frame.paths)) {
      assert.deepEqual(price(plain, p), { face: faces[p.cup], tricks: p.tricks })
      shots++
    }
  }
  assert.ok(shots > 500)
  for (const [seed, mode, actions, was, legal] of book.practice) {
    const list = frames(seed, mode, actions)
    assert.equal(list.at(-1)!.phase, 'done')
    assert.equal(ledger(list), was, [seed, mode] + ' ledger')
    assert.equal(moves(list), legal, [seed, mode] + ' legal moves')
  }
  assert.ok(book.runs.length >= 90 && book.practice.length >= 12)
  // The record names every field it compares. What twists added is named
  // here, and is at rest in a game that has none.
  assert.deepEqual(
    Object.keys(start(0)).filter((k) => k !== 'paths'),
    [...fields, 'twist', 'nudged', 'chutes', 'landed'],
  )
  for (const g of [start(0), start(0, undefined, null), start(0, 'reels')]) {
    const { twist: house, nudged, chutes, landed } = g
    assert.deepEqual({ house, nudged, chutes, landed }, { house: null, nudged: 0, chutes: [], landed: [] })
  }
  assert.deepEqual(onBoard(start(0)), {
    cups: undefined,
    tag: undefined,
    machines: undefined,
    shut: [],
    last: false,
  })
})

test('twisted cups pay the launched ball, its split balls and the neon marker, from real shots', () => {
  // Neon Vegas, first drop: the marker doubles the launched ball in cup 2 and
  // the ball it split off in cup 3, past 20 points of chips and one bolt.
  const vegas = drop(3, -1, 1)
  const p = shoot(11, 0, 3, -1, 1)
  assert.deepEqual(
    [p.cup, p.value, p.branches.map((b) => [b.cup, b.value]), sum(p.triggers), p.hits, p.tricks],
    [1, 100, [[2, 40]], 20, [6], 110],
  )
  assert.deepEqual(paid(advance(start(11), vegas)), { Tags: 20, Cup: 50, 'Trick shots': 110 })
  const g = advance(start(11, undefined, twist({ cups: odd })), vegas)
  assert.deepEqual(paid(g), { Tags: 20, Cup: 11, 'Trick shots': 11 + 20 + 2 * 13 })
  assert.equal(g.setup, 20 + 11 + 57)
  const all = twist({ cups: odd, tag: [1, 2, 5], machines: 3 })
  const priced = advance(start(11, undefined, all), vegas)
  assert.deepEqual(paid(priced), { Tags: 5, Cup: 11, 'Trick shots': 11 + 3 * 20 + 2 * 13 })
  // The board counts up the same prices that the rules settle.
  const scene = { seed: 11, step: 0, theme: 'setup', tags: [], hits: [], gold: -1 }
  assert.equal(sum(cues([p], scene)), 180)
  assert.equal(sum(cues([p], { ...scene, ...onBoard(start(11, undefined, all)) })), priced.setup)

  // Midnight Bank: a split ball and 25 points of machines, no marker.
  const bank = shoot(0, 0, 0, -1)
  assert.deepEqual(
    [bank.cup, bank.value, bank.branches.map((b) => [b.cup, b.value]), sum(bank.triggers), bank.hits],
    [1, 50, [[2, 20]], 25, [0, 4, 2, 5]],
  )
  assert.deepEqual(paid(advance(start(0, undefined, twist({ cups: odd })), drop(0, -1))), {
    Tags: 80,
    Cup: 11,
    'Trick shots': 25 + 13,
  })
  // Cups that pay nothing leave no cup line at all.
  const empty = twist({ cups: [0, 0, 0, 0, 0, 0, 0] })
  assert.deepEqual(paid(advance(start(0, undefined, empty), drop(0, -1))), { Tags: 80, 'Trick shots': 25 })

  // A real volley: cups and machines at the twist's prices, locks as printed.
  const table = start(11, 'getaway', all)
  const after = advance(table, volley(true, 1))
  const usual = advance(start(11, 'getaway'), volley(true, 1))
  assert.equal(
    paid(after).Cups,
    after.paths.reduce((n, path) => n + odd[path.cup], 0),
  )
  assert.equal(paid(after).Locks, paid(usual).Locks)
  assert.equal(
    sum(cues(after.paths, { ...scene, step: 7, theme: 'getaway', tags: table.tags, ...onBoard(table) })),
    after.bonus - (paid(after)['All three symbols'] ?? 0),
  )
})

test('twisted cups pay on every pegboard phase', () => {
  const t = twist({ cups: odd })
  // Each ball lands under its chute. The right rail doubles it, as the marker
  // would, and chute 5 always splits a ball into the doubled corner.
  rigged(
    (lane, rail) => ({ cup: lane, double: rail === 1, branches: lane === 4 ? [[6, true]] : [] }),
    () => {
      assert.deepEqual(paid(advance(start(5, undefined, t), drop(2, 1))), { Cup: 13, 'Trick shots': 13 })
      assert.deepEqual(paid(advance(start(5, undefined, t), drop(4, -1))), { Cup: 19, 'Trick shots': 2 * 29 })
      const quiet = play(start(5, 'getaway', t), { type: 'quiet' }, drop(0, -1))
      assert.deepEqual(paid(quiet), { Cup: 7 })
      const wide = advance(start(5, 'getaway', t), volley(true, -1))
      assert.deepEqual(paid(wide), { Cups: 7 + 13 + 19, 'Trick shots': 2 * 29 })
      const tight = advance(start(5, 'getaway', t), volley(false, 1))
      assert.deepEqual(paid(tight), { Cups: 11 + 13 + 17, 'Trick shots': 11 + 13 + 17 })
      const gold = play(start(5, 'motherlode', t), { type: 'spin' }, { type: 'gild', cup: 2 })
      assert.deepEqual(paid(advance(gold, volley(true, -1))), {
        Cups: 7 + 11 + 13 + 17 + 19,
        'Trick shots': 2 * 29,
        'Golden cup': gildPay[2],
      })
      // The printed game, through the same shots.
      assert.deepEqual(paid(advance(start(5), drop(4, -1))), { Cup: 20, 'Trick shots': 200 })
      assert.deepEqual(paid(advance(start(5, 'getaway'), volley(false, 1))), {
        Cups: 50 + 20 + 10,
        'Trick shots': 50 + 20 + 10,
      })
    },
  )
})

test('tags pay by column, and only for a first hit during setup', () => {
  const t = twist({ tag: [60, 5, 0] })
  rigged(
    (lane) => ({ hits: [[0, 3, 6], [0, 1], [4], [8], []][lane] }),
    () => {
      let g = advance(start(5, undefined, t), drop(0))
      assert.equal(paid(g).Tags, 60 + 5 + 0)
      g = advance(g, drop(1))
      assert.equal(paid(g).Tags, 60, 'a symbol tagged twice pays once')
      g = advance(g, drop(3))
      assert.ok(!('Tags' in paid(g)), 'a tag worth nothing leaves no line')
      assert.deepEqual(g.tags, [0, 3, 6, 1, 8])
      // In the bonus games symbols are locks, and keep their printed pay.
      g = play(g, drop(4), choose('getaway'), volley(true, 1))
      assert.equal(paid(g).Locks, 3 * 50 + 20)
      assert.equal(paid(advance(start(5), drop(0))).Tags, 60)
    },
  )
})

test('machines pay their multiple wherever a ball sets them off', () => {
  rigged(
    () => ({ machines: [5, 10] }),
    () => {
      for (const [machines, tricks] of [
        [undefined, 15],
        [1, 15],
        [4, 60],
        [10, 150],
      ] as const) {
        const t = twist({ machines })
        assert.equal(paid(advance(start(5, undefined, t), drop(2)))['Trick shots'], tricks)
        assert.equal(paid(advance(start(5, 'getaway', t), volley(true, 1)))['Trick shots'], 3 * tricks)
      }
      assert.deepEqual(paid(advance(start(5, undefined, twist({ machines: 0 })), drop(2))), { Cup: 10 })
    },
  )
})

test('three drops open the vault a drop early', () => {
  rigged(
    () => ({}),
    () => {
      const short = start(5, undefined, twist({ drops: 3 }))
      assert.equal(setupDrops(short.twist), 3)
      let g = play(short, drop(0), drop(1))
      assert.equal(g.phase, 'setup')
      assert.ok(onBoard(g).last)
      g = advance(g, drop(2))
      assert.equal(g.phase, 'doors')
      assert.equal(g.step, 3)
      illegal(g, drop(3))
      assert.equal(advance(g, choose('getaway')).phase, 'getaway')
      const usual = play(start(5, undefined, twist({ drops: 4 })), drop(0), drop(1), drop(2))
      assert.equal(usual.phase, 'setup')
      assert.equal(advance(usual, drop(2)).phase, 'doors')
      assert.equal(setupDrops(null), 4)
    },
  )
})

test('nudges are counted across the whole setup', () => {
  rigged(
    () => ({}),
    () => {
      let g = start(5, undefined, twist({ nudges: 1 }))
      assert.equal(nudgesLeft(g), 1)
      g = advance(g, drop(0))
      assert.equal(g.nudged, 0, 'a ball left alone spends nothing')
      g = advance(g, drop(1, 1, -1))
      assert.equal(g.nudged, 1)
      assert.equal(nudgesLeft(g), 0)
      illegal(g, drop(2, 1, 1))
      illegal(g, drop(2, -1, -1))
      g = play(g, drop(2), drop(3))
      assert.equal(g.phase, 'doors')
      illegal(start(5, undefined, twist({ nudges: 0 })), drop(0, 1, 1))
      const two = play(start(5, undefined, twist({ nudges: 2 })), drop(0, 1, 1), drop(0, 1, 1))
      illegal(two, drop(0, 1, 1))
      assert.equal(advance(two, drop(0)).step, 3)
      // As printed, every drop has its own.
      for (const t of [undefined, twist(), twist({ drops: 3 }), twist({ nudges: 4 })]) {
        let all = start(5, undefined, t)
        while (all.phase === 'setup') {
          assert.ok(nudgesLeft(all) > 0)
          all = advance(all, drop(0, 1, 1))
        }
        assert.equal(all.nudged, setupDrops(all.twist))
      }
    },
  )
})

test('each chute works once, during setup only', () => {
  rigged(
    () => ({}),
    () => {
      let g = advance(start(5, undefined, twist({ once: true })), drop(2))
      assert.ok(chuteShut(g, 2) && !chuteShut(g, 1))
      illegal(g, drop(2))
      illegal(g, drop(2, -1))
      illegal(g, drop(2, 1, 1))
      g = play(g, drop(0), drop(4))
      assert.deepEqual(g.chutes, [2, 0, 4])
      assert.deepEqual(onBoard(g).shut, [0, 2, 4])
      illegal(g, drop(0))
      g = advance(g, drop(1))
      assert.equal(g.phase, 'doors')
      // The Quiet Crack is not the setup. Every chute is back.
      g = play(g, choose('getaway'), { type: 'quiet' })
      assert.deepEqual(onBoard(g).shut, [])
      g = play(g, drop(2), drop(2), drop(2))
      assert.equal(g.phase, 'done')
      assert.deepEqual(g.chutes, [2, 0, 4, 1])
      // As printed, a chute can be used again and again.
      assert.equal(play(start(5), drop(2), drop(2), drop(2), drop(2)).phase, 'doors')
      assert.equal(play(start(5, undefined, twist({ once: false })), drop(2), drop(2)).step, 2)
    },
  )
})

/** One door played to the end, taking the same turns whatever it pays. */
function walk(seed: number, mode: Mode, t?: Twist) {
  let g = start(seed, mode, t)
  for (let turn = 0; g.phase !== 'done'; turn++) {
    const legal = options(g)
    g = advance(g, legal[draw(seed, 'twist-walk', turn, 0, legal.length)])
  }
  return g
}
/** A printed run's ledger at a door's rate. A multiplying wedge of the wheel
 * is not scaled twice: it works on the pot as scaled so far. */
function atRate(plain: Game, percent: number) {
  let pot = 0
  return plain.events.flatMap(({ label, points }) => {
    const wedge = /^Wheel · ×(\d)$/.exec(label)
    const scaled = wedge ? pot * (Number(wedge[1]) - 1) : Math.floor((points * percent) / 100)
    pot += scaled
    return scaled ? [[label, scaled]] : []
  })
}
test('a door rate scales every award of its bonus game, rounded down', () => {
  const modes: Mode[] = ['getaway', 'reels', 'dynamite', 'diamond', 'wheel', 'motherlode']
  const named = twist({ bonus: { percent: 50, modes: ['reels', 'wheel'] } })
  const seen = new Set<string>()
  let rounded = 0
  rigged(
    (lane) => ({ cup: lane, hits: [lane, lane + 4], machines: [5] }),
    () => {
      for (const mode of modes)
        for (let seed = 40; seed < 100; seed++) {
          const plain = walk(seed, mode)
          for (const e of plain.events) seen.add(e.label)
          for (const percent of [150, 50, 33, 0, 100, 300]) {
            const g = walk(seed, mode, twist({ bonus: { percent } }))
            assert.deepEqual(g.actions, plain.actions)
            assert.deepEqual(
              g.events.map((e) => [e.label, e.points]),
              atRate(plain, percent),
              [mode, seed, percent].join(' '),
            )
            assert.equal(g.bonus, sum(g.events))
            assert.equal(g.setup, 0)
            if (percent === 33) rounded += Number(sum(g.events) * 100 !== sum(plain.events) * 33)
          }
          // A rate names its doors. The others pay as printed.
          assert.equal(rate(named, mode), mode === 'reels' || mode === 'wheel' ? 50 : 100)
          assert.deepEqual(
            walk(seed, mode, named).events.map((e) => [e.label, e.points]),
            atRate(plain, rate(named, mode)),
          )
        }
      // Setup is never a bonus game.
      const t = twist({ bonus: { percent: 50 } })
      const drops = [drop(0), drop(1), drop(2), drop(3)]
      const setup = play(start(5, undefined, t), ...drops)
      assert.deepEqual(setup.events, play(start(5), ...drops).events)
      const whole = play(setup, choose('getaway'), volley(true, 1))
      const usual = play(start(5), ...drops, choose('getaway'), volley(true, 1))
      assert.equal(whole.setup, usual.setup)
      assert.equal(
        whole.bonus,
        usual.events.filter((e) => e.action === 5).reduce((n, e) => n + Math.floor(e.points / 2), 0),
      )
    },
  )
  assert.ok(rounded > 100, 'rounding down was put to work')
  // Every kind of award was in those runs, multiplying wedges included.
  for (const label of [
    'Locks',
    'Cup',
    'Cups',
    'Trick shots',
    'All three symbols',
    'Matching set',
    'Golden cup',
    'Clean escape',
    'Pursuit · Turbo',
    'Reels · spin 1',
    'Cascade ×2',
    'Front hall',
    'Detonator ×3',
    'Diamond tray',
    'Wheel · +250',
    'Wheel · Reels',
    'Wheel · Safes',
    'Wheel · ×2',
    'Wheel · ×3',
  ])
    assert.ok(seen.has(label), label + ' was paid')
})

test('a bricked-up door stays shut whatever the tags say', () => {
  const t = twist({ shut: ['reels', 'wheel'] })
  rigged(
    () => ({ hits: [0, 1, 2, 3, 6] }),
    () => {
      const g = play(start(5, undefined, t), drop(0), drop(1), drop(2), drop(3))
      assert.deepEqual(unlocked(g.tags), ['getaway', 'reels', 'wheel'])
      assert.deepEqual(openDoors(g.tags, g.twist), ['getaway'])
      illegal(g, choose('reels'))
      illegal(g, choose('wheel'))
      illegal(g, choose('diamond'))
      assert.equal(advance(g, choose('getaway')).phase, 'getaway')
      const plain = play(start(5), drop(0), drop(1), drop(2), drop(3))
      assert.equal(advance(plain, choose('reels')).phase, 'reels')
      assert.deepEqual(openDoors(plain.tags, null), unlocked(plain.tags))
    },
  )
  // Nor can it be walked into for practice.
  assert.throws(() => start(5, 'reels', t), /^Error: Invalid heist action$/)
  assert.equal(start(5, 'dynamite', t).phase, 'dynamite')
})

test('a job pays once, on the drop that meets it, with a line of its own', () => {
  const done = (g: Game) => g.events.filter((e) => e.label === 'Job done')
  rigged(
    (lane, rail) => ({
      cup: [0, 3, 6, 1, 5][lane],
      hits: [[0, 1], [1, 2, 3], [4, 5], [], [6]][lane],
      branches: rail === -1 ? [[6]] : [],
    }),
    () => {
      // Four different symbols.
      const tags = twist({ job: { kind: 'tags', count: 4, pay: 70 } })
      let g = advance(start(5, undefined, tags), drop(0))
      assert.deepEqual(jobProgress(tags.job!, g), { have: 2, need: 4 })
      assert.deepEqual(done(g), [])
      g = advance(g, drop(1))
      assert.deepEqual(paid(g), { Tags: 40, Cup: 10, 'Job done': 70 })
      assert.deepEqual(g.events.at(-1), { id: g.events.length - 1, action: 1, label: 'Job done', points: 70 })
      assert.equal(g.setup, sum(g.events))
      g = play(g, drop(2), drop(4))
      assert.equal(done(g).length, 1, 'met once, paid once')
      assert.equal(g.setup, sum(g.events))
      // All three of one kind: stars here, whatever happens to the moons.
      const set = twist({ job: { kind: 'set', symbol: 1, pay: 90 } })
      g = play(start(5, undefined, set), drop(0), drop(1))
      assert.deepEqual(done(g), [], 'three moons are not three stars')
      assert.deepEqual(jobProgress(set.job!, g), { have: 1, need: 3 })
      g = advance(g, drop(2))
      assert.equal(paid(g)['Job done'], 90)
      assert.equal(done(advance(g, drop(2))).length, 1)
      // The launched ball in a corner cup, twice. A split ball there does not count.
      const cups = twist({ job: { kind: 'cups', cups: [0, 6], count: 2, pay: 55 } })
      g = play(start(5, undefined, cups), drop(1, -1), drop(0))
      assert.deepEqual(g.landed, [3, 0])
      assert.deepEqual(jobProgress(cups.job!, g), { have: 1, need: 2 })
      g = advance(g, drop(3))
      assert.deepEqual(done(g), [])
      g = advance(g, drop(2))
      assert.deepEqual(g.landed, [3, 0, 1, 6])
      assert.equal(paid(g)['Job done'], 55)
      // A setup score, counted with the drop that reaches it.
      const score = twist({ job: { kind: 'score', score: 150, pay: 45 } })
      g = advance(start(5, undefined, score), drop(3))
      assert.deepEqual(jobProgress(score.job!, g), { have: 50, need: 150 })
      g = advance(g, drop(0))
      assert.deepEqual(paid(g), { Tags: 40, Cup: 100, 'Job done': 45 })
      assert.equal(g.setup, 50 + 140 + 45)
      assert.equal(done(play(g, drop(0), drop(2))).length, 1)
      // A job the crew never finished pays nothing, and nothing after setup can finish it.
      const far = twist({ job: { kind: 'tags', count: 9, pay: 500 } })
      g = play(start(5, undefined, far), drop(0), drop(1), drop(2), drop(4), choose('wheel'))
      assert.equal(g.tags.length, 7)
      assert.deepEqual(done(g), [])
      assert.deepEqual(done(play(start(5, 'getaway', tags), { type: 'quiet' }, drop(0), drop(1))), [])
    },
  )
})

/** Freeze a checkpoint and everything it holds, except the physics' own paths. */
function freeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value
  Object.freeze(value)
  for (const [k, v] of Object.entries(value)) if (k !== 'paths') freeze(v)
  return value
}
const bare = (g: Game) => ({ ...g, paths: g.paths.length })
test('a twisted heist replays from its seed, twist and inputs, and advance changes nothing it is given', () => {
  // A twist that leaves every recorded input legal and reprices nearly all of them.
  const t = twist({
    cups: odd,
    tag: [40, 10, 0],
    machines: 3,
    bonus: { percent: 150 },
    job: { kind: 'tags', count: 4, pay: 150 },
  })
  let jobs = 0
  for (const [code] of book.runs.filter((_, i) => i % 3 === 0)) {
    const printed = decode(code)
    const { seed, actions } = printed
    const given = structuredClone(t)
    let g = freeze(start(seed, undefined, given))
    assert.notEqual(g.twist, given, 'the game keeps a copy of its own')
    // Bending the twist that was handed in bends no heist already begun.
    given.cups![0] = 500
    given.job!.pay = 2000
    const list = [g]
    for (const a of actions) {
      const was = structuredClone(bare(g))
      const input = freeze({ ...a })
      const next = freeze(advance(g, input))
      assert.deepEqual(bare(g), was)
      assert.equal(next.twist, g.twist)
      list.push((g = next))
    }
    assert.deepEqual(g.twist, t)
    assert.equal(g.phase, 'done')
    assert.equal(g.setup + g.bonus, sum(g.events))
    assert.notEqual(g.setup + g.bonus, printed.setup + printed.bonus)
    jobs += g.events.filter((e) => e.label === 'Job done').length
    assert.deepEqual(bare(actions.reduce(advance, start(seed, undefined, t))), bare(g))
    assert.deepEqual(replay(g).map(bare), list.map(bare))
    // A code has no room for house rules, whether the heist is over or not.
    assert.throws(() => encode(g), /^Error: A heist with a twist has no challenge code$/)
    assert.throws(() => encode(list[1]), /^Error: A heist with a twist has no challenge code$/)
    assert.equal(printed.twist, null)
  }
  assert.ok(jobs > 5, 'the job was met along the way')
  // Even a twist that changes nothing is a twist.
  const dull = play(start(5, 'wheel', twist()), { type: 'wheel' })
  assert.throws(() => encode(dull), /^Error: A heist with a twist has no challenge code$/)
})

test('the hosted shot table referees every twist as the physics would', () => {
  const house = twist({ tag: [30, 0, 10], nudges: 1, once: true, job: { kind: 'tags', count: 1, pay: 40 } })
  assert.deepEqual(paid(advance(start(3, undefined, house), drop(2))), { Tags: 10, Cup: 100, 'Job done': 40 })
  const nights = [house, twist({ cups: odd, machines: 3 }), ...twists]
  const heists = nights.map((t, i) => stroll(start(3, undefined, t), dice(i)))
  supply(reader(table.shots))
  try {
    for (const g of heists) {
      const again = g.actions.reduce(advance, start(3, undefined, g.twist))
      assert.deepEqual(again.events, g.events, g.twist!.name)
    }
  } finally {
    supply(shoot)
  }
  // A table of totals could not say what a cup or a machine paid, and must not guess.
  supply((...shot) => ({ ...shoot(...shot), value: 0 }))
  try {
    for (const priced of [twist({ cups: odd }), twist({ machines: 2 })])
      assert.throws(
        () => advance(start(3, undefined, priced), drop(2)),
        /^Error: A twist needs the whole shot$/,
      )
  } finally {
    supply(shoot)
  }
})

test('checkTwist returns a clean copy of anything well formed', () => {
  const full: Twist = {
    id: 'the-works-2',
    name: 'The Whole Works',
    blurb: 'Everything at once: 100% of it, ×2, and don’t ask.',
    cups: [0, 500, 20, 10, 20, 50, 100],
    tag: [0, 200, 20],
    machines: 10,
    drops: 3,
    nudges: 0,
    once: true,
    bonus: { percent: 300, modes: ['getaway', 'motherlode'] },
    shut: ['reels', 'dynamite', 'diamond', 'wheel'],
    job: { kind: 'cups', cups: [6, 0, 3], count: 3, pay: 2000 },
  }
  const copy = checkTwist(full)
  assert.deepEqual(copy, full)
  assert.notEqual(copy, full)
  for (const k of ['cups', 'tag', 'bonus', 'shut', 'job'] as const) assert.notEqual(copy[k], full[k])
  assert.notEqual(copy.bonus!.modes, full.bonus!.modes)
  // Fields come back in one order, however they went in.
  const shuffled = Object.fromEntries(Object.entries(full).reverse())
  assert.equal(JSON.stringify(checkTwist(shuffled)), JSON.stringify(full))
  assert.equal(JSON.stringify(checkTwist(JSON.parse(JSON.stringify(full)))), JSON.stringify(full))
  assert.deepEqual(Object.keys(checkTwist(twist())), ['id', 'name', 'blurb'])
  assert.deepEqual(checkTwist({ ...twist(), cups: undefined }), twist())
  for (const job of [
    { kind: 'tags', count: 9, pay: 1 },
    { kind: 'set', symbol: 0, pay: 10 },
    { kind: 'cups', cups: [3], count: 4, pay: 10 },
    { kind: 'score', score: 5000, pay: 10 },
  ] as const)
    assert.deepEqual(checkTwist(twist({ job: { ...job } as Twist['job'] })).job, job)
  assert.deepEqual(checkTwist(twist({ bonus: { percent: 0 } })).bonus, { percent: 0 })
  assert.deepEqual(checkTwist(Object.assign(Object.create(null), twist())), twist())
  // JSON can spell a negative zero. The copy holds a plain one.
  assert.ok(
    Object.is(checkTwist(JSON.parse('{"id":"a","name":"A B","blurb":"c","machines":-0}')).machines, 0),
  )
  // Each field is read once: a getter cannot pass the check and then change its mind.
  let reads = 0
  const shifty = {
    ...twist(),
    get machines() {
      return reads++ ? 999 : 2
    },
  }
  assert.equal(checkTwist(shifty).machines, 2)
  assert.equal(reads, 1)
})

test('checkTwist throws on anything malformed, unknown or out of range', () => {
  const each = <T>(field: keyof Twist, values: T[]): [string, unknown][] =>
    values.map((v) => [field + ' ' + JSON.stringify(v), twist({ [field]: v })])
  const hostile: [string, unknown][] = [
    ['nothing', undefined],
    ['null', null],
    ['a number', 7],
    ['a string', 'dead-centre'],
    ['a list', [twist()]],
    ['a function', () => twist()],
    ['a class instance', Object.assign(new (class Loaded {})(), twist())],
    ['inherited fields', Object.create(twist())],
    ['a date', new Date()],
    ['an unknown field', { ...twist(), payout: 1000000 }],
    ['a prototype key', JSON.parse('{"id":"a","name":"A B","blurb":"c","__proto__":{"cups":[1]}}')],
    ['no id', { name: 'A B', blurb: 'c' }],
    ['no name', { id: 'a', blurb: 'c' }],
    ['no blurb', { id: 'a', name: 'A B' }],
    ...each('id', ['', 'Upper', 'two words', 'a'.repeat(25), '-a', 'a-', 'a--b', 'a_b', 'ä', 7, null, ['a']]),
    ...each('name', [
      'One',
      'One Two Three Four',
      'Two  Spaces',
      ' Leading Space',
      'Trailing Space ',
      'New\nLine',
      'Tab\tStop',
      '<b>Bold Move</b>',
      'Fish & Chips',
      'Say "When"',
      'Zero\u200bWidth Space',
      'Right\u202eLeft Override',
      'Null\u0000 Byte',
      'A Name Far Too Long For It',
      '',
      7,
      ['A', 'B'],
    ]),
    ...each('blurb', [
      '',
      ' ',
      'two\nlines',
      '<img src=x onerror=alert(1)>',
      'this & that',
      'a "quote"',
      'x'.repeat(81),
      7,
      null,
    ]),
    ...each('cups', [
      [1, 2, 3, 4, 5, 6],
      [1, 2, 3, 4, 5, 6, 7, 8],
      [1, 2, 3, 4, 5, 6, 501],
      [1, 2, 3, 4, 5, 6, -1],
      [1, 2, 3, 4, 5, 6, 1.5],
      [1, 2, 3, 4, 5, 6, '7'],
      [1, 2, 3, 4, 5, 6, NaN],
      [1, 2, 3, 4, 5, 6, Infinity],
      [1, 2, 3, 4, 5, 6, null],
      [1, 2, 3, , 5, 6, 7],
      Object.assign([1, 2, 3, 4, 5, 6], { length: 7 }),
      '1234567',
      { 0: 1, 1: 2, 2: 3, 3: 4, 4: 5, 5: 6, 6: 7, length: 7 },
      null,
      7,
    ]),
    ...each('tag', [[20, 20], [20, 20, 20, 20], [20, 20, 201], [20, 20, -1], [20, 20, 0.5], '202020', null]),
    ...each('machines', [-1, 11, 2.5, '2', NaN, null, [2]]),
    ...each('drops', [2, 5, 3.5, '3', 0, null]),
    ...each('nudges', [-1, 5, 1.5, '1', null]),
    ...each('once', [1, 0, 'yes', null, []]),
    ...each('bonus', [
      {},
      { percent: -1 },
      { percent: 301 },
      { percent: 50.5 },
      { percent: '150' },
      { percent: 150, modes: [] },
      { percent: 150, modes: ['vault'] },
      { percent: 150, modes: ['reels', 'reels'] },
      { percent: 150, modes: 'reels' },
      { percent: 150, modes: ['toString'] },
      { percent: 150, doors: ['reels'] },
      { percent: 150, modes: ['getaway', 'reels', 'dynamite', 'diamond', 'wheel', 'motherlode', 'reels'] },
      [150],
      150,
      null,
    ]),
    ...each('shut', [
      [],
      ['getaway'],
      ['reels', 'getaway'],
      ['vault'],
      ['reels', 'reels'],
      ['reels', 'dynamite', 'diamond', 'wheel', 'motherlode', 'getaway'],
      'reels',
      [null],
      null,
    ]),
    ['a shut door with a rate', twist({ shut: ['reels'], bonus: { percent: 150, modes: ['reels'] } })],
    ...each('job', [
      {},
      { kind: 'tags', count: 3 },
      { kind: 'tags', pay: 100 },
      { kind: 'tags', count: 0, pay: 100 },
      { kind: 'tags', count: 10, pay: 100 },
      { kind: 'tags', count: 3, pay: 0 },
      { kind: 'tags', count: 3, pay: 2001 },
      { kind: 'tags', count: 3, pay: 99.5 },
      { kind: 'tags', count: 3, pay: 100, score: 400 },
      { kind: 'tags', count: 3, pay: 100, bribe: 1 },
      { kind: 'set', symbol: 3, pay: 100 },
      { kind: 'set', symbol: -1, pay: 100 },
      { kind: 'set', pay: 100 },
      { kind: 'cups', cups: [], count: 1, pay: 100 },
      { kind: 'cups', cups: [7], count: 1, pay: 100 },
      { kind: 'cups', cups: [0, 0], count: 1, pay: 100 },
      { kind: 'cups', cups: [0, 6], count: 0, pay: 100 },
      { kind: 'cups', cups: [0, 6], count: 5, pay: 100 },
      { kind: 'cups', cups: '06', count: 1, pay: 100 },
      { kind: 'cups', count: 1, pay: 100 },
      { kind: 'score', score: 0, pay: 100 },
      { kind: 'score', score: 5001, pay: 100 },
      { kind: 'score', pay: 100 },
      { kind: 'heist', pay: 100 },
      { kind: 'toString', pay: 100 },
      { kind: 7, pay: 100 },
      [{ kind: 'tags', count: 3, pay: 100 }],
      'tags',
      null,
    ]),
    // Four landings cannot be had in three drops.
    ['an impossible job', twist({ drops: 3, job: { kind: 'cups', cups: [0], count: 4, pay: 100 } })],
  ]
  for (const [name, value] of hostile) {
    assert.throws(() => checkTwist(value), /^Error: Invalid twist: /, name)
    // The rules check for themselves. A bad twist never becomes a heist.
    if (value !== undefined && value !== null)
      assert.throws(() => start(1, undefined, value as Twist), /^Error: Invalid twist: /, name)
  }
})

test('a picture, a look, marks, a kit and the save live side by side where they make sense, and nowhere else', () => {
  const marks = [0, 1, 2, 3].map((n) => [n, n] as [number, number])
  const picture = twist({ job: { kind: 'picture', want: [3, 4, 5] }, once: true })
  const kit = ['pair-of-gloves']
  // A contract is on the plate with marks on the glass and a kit in hand, whatever house it is.
  for (const t of twists.filter((t) => !t.drops)) {
    const both = { ...t, marks, kit }
    assert.deepEqual(checkTwist(both), both, t.id)
    assert.deepEqual(start(7, undefined, both, 'save').twist, both)
  }
  // Nothing is paid behind a picture or while looking round, and no door is there to be shut.
  for (const t of [picture, twist({ look: 0 }), { ...picture, look: 2 as const }]) {
    assert.deepEqual(checkTwist(t), t)
    for (const more of [{ marks: t.look === undefined ? marks : marks.slice(2) }, { kit }])
      assert.throws(() => checkTwist({ ...t, ...more }), /Invalid twist/)
    // The crew's chalk and the odds were measured on the printed drop, so it is dealt on no other.
    assert.throws(() => start(7, undefined, t, 'save'), /^Error: Invalid heist action$/)
    assert.equal(start(7, undefined, t).physics, undefined)
  }
  assert.throws(() => checkTwist({ ...picture, shut: ['reels'] }), /Invalid twist/)
  // A gadget may go by the tilt.
  assert.throws(() => checkTwist(twist({ rail: 1, kit })), /Invalid twist/)
  assert.deepEqual(checkTwist(twist({ rail: 1, marks })), twist({ rail: 1, marks }))
})

test('the catalogue: twelve twists, each well formed and one of a kind', () => {
  assert.equal(twists.length, 12)
  assert.equal(new Set(twists.map((t) => t.id)).size, 12)
  assert.equal(new Set(twists.map((t) => t.name)).size, 12)
  assert.equal(new Set(twists.map((t) => t.blurb)).size, 12)
  for (const t of twists) {
    // Written exactly as the check would hand it back.
    assert.equal(JSON.stringify(checkTwist(t)), JSON.stringify(t), t.id)
    assert.equal(twistById(t.id), t)
    assert.equal(start(7, undefined, t).twist!.id, t.id)
    assert.match(t.blurb, /\.$/)
  }
  assert.equal(twistById('nope'), undefined)
  assert.equal(twistById('toString'), undefined)
  const some = (what: string, has: (t: Twist) => unknown) => assert.ok(twists.some(has), what)
  some(
    'money in the centre cups',
    (t) => t.cups && t.cups[3] === Math.max(...t.cups) && t.cups[3] > t.cups[0],
  )
  some('money on one side', (t) => t.cups && t.cups[6] > t.cups[3] && t.cups[3] > t.cups[0])
  some('one symbol worth having', (t) => t.tag && Math.max(...t.tag) >= 3 * Math.min(...t.tag))
  some('machines', (t) => (t.machines ?? 1) > 1)
  some('three drops', (t) => t.drops === 3)
  some('each chute once', (t) => t.once)
  some('one nudge for the heist', (t) => t.nudges === 1)
  some('shut doors and a boosted one', (t) => t.shut && t.bonus?.modes && t.bonus.percent > 100)
  assert.ok(twists.filter((t) => t.job).length >= 3)
})

test('every twist in the catalogue spoils a setup that a regular knows by heart', () => {
  // Six boards, every location: at least two must need a new plan, by paying
  // more for another setup or by not allowing the old one.
  for (const t of twists) {
    const spoilt = [0, 1, 2, 3, 4, 5].filter((seed) => {
      const old = usual(seed, t)
      return old === null || old < best(seed, t).worth
    })
    assert.ok(spoilt.length >= 2, `${t.name} leaves the best setup alone on all but ${spoilt.length} boards`)
  }
  // A twist that spells out the printed game spoils nothing.
  const same = twist({ cups: [...faces], tag: [20, 20, 20], nudges: 4 })
  assert.equal(usual(3, same), best(3, null).worth)
  assert.deepEqual(best(3, same), best(3, null))
})

test('cup values for setup alone leave the bonus games theirs', () => {
  const t = twist({ cups: odd, setupCups: true })
  rigged(
    (lane) => ({ cup: lane, branches: lane === 4 ? [[6]] : [] }),
    () => {
      assert.deepEqual(paid(advance(start(5, undefined, t), drop(4))), { Cup: 19, 'Trick shots': 29 })
      assert.deepEqual(paid(advance(start(5, 'getaway', t), volley(true, 1))), {
        Cups: 100 + 20 + 20,
        'Trick shots': 100,
      })
    },
  )
  // The board prints the twist's cups until a door is chosen, then the usual ones.
  const doors = play(start(5, undefined, t), drop(0), drop(1), drop(2), drop(3))
  assert.deepEqual([doors.phase, onBoard(doors).cups], ['doors', odd])
  assert.equal(onBoard(advance(doors, choose('getaway'))).cups, undefined)
})

test('Empty Pockets boosts all of the Getaway, and the board counts up what it pays', () => {
  const t = twistById('empty-pockets')!
  const boost = t.bonus!.percent
  const run = (g: Game, ...actions: Action[]) => play(g, ...actions).events.map((e) => [e.label, e.points])
  const quiet: Action[] = [{ type: 'quiet' }, drop(0), drop(2, -1), drop(4)]
  const chase: Action[] = [{ type: 'chase' }]
  for (let seed = 0; seed < 10; seed++) {
    for (const actions of [
      [volley(true, 1)],
      [volley(false, -1)],
      quiet,
      [...chase, { type: 'steer', lane: 1 }],
    ])
      assert.deepEqual(
        run(start(seed, 'getaway', t), ...(actions as Action[])),
        run(start(seed, 'getaway'), ...(actions as Action[])).map(([label, n]) => [
          label,
          Math.floor((Number(n) * boost) / 100),
        ]),
      )
    const table = start(seed, 'getaway', t)
    const after = advance(table, volley(true, 1))
    const scene = { seed, step: table.step, theme: 'getaway', tags: table.tags, hits: [], gold: -1 }
    assert.equal(
      sum(cues(after.paths, { ...scene, ...onBoard(table) })),
      after.bonus - (paid(after)['All three symbols'] ?? 0),
    )
  }
})
