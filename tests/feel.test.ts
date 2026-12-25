import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { cupY, gateY, initPhysics, lanes, radius, saveGate, shoot, type Path } from '../src/physics'
import { supply } from '../src/shot'
import { advance, start, type Action, type Game, type Mode, type Physics } from '../src/rules'
import { decode, encode, replay, version } from '../src/challenge'
import { draw } from '../src/games/setup'
import { aim, aimY } from '../src/aim'
import { Flight, hover, type Slow } from '../src/flight'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'
import { fields, frames, ledger, moves, options, type Recorded } from './untwisted'
import recorded from './untwisted.json'

before(initPhysics)

const book = recorded as unknown as Recorded
const drop = (lane: number, rail = 1, nudge = 0): Action => ({ type: 'drop', lane, rail, nudge })
const sum = (list: { points: number }[]) => list.reduce((n, e) => n + e.points, 0)
/** Freeze a checkpoint and everything it holds, except the physics' own paths. */
function freeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value
  Object.freeze(value)
  for (const [k, v] of Object.entries(value)) if (k !== 'paths') freeze(v)
  return value
}
const bare = (g: Game) => ({ ...g, paths: g.paths.length })
/** One whole heist on the save, each input drawn from the legal ones and
 * nothing it is handed allowed to change. */
function heist(seed: number): Game[] {
  let g = freeze(start(seed, undefined, null, 'save'))
  const list = [g]
  for (let turn = 0; g.phase !== 'done'; turn++) {
    assert.ok(turn < 48)
    const legal = options(g)
    const was = structuredClone(bare(g))
    const next = freeze(advance(g, freeze({ ...legal[draw(seed, 'feel', turn, 0, legal.length)] })))
    assert.deepEqual(bare(g), was)
    assert.equal(next.physics, 'save')
    list.push((g = next))
  }
  return list
}
/** One setup shot of every board at every step, across all chutes and both rails. */
const sample = Array.from({ length: 120 }, (_, i) => {
  const seed = i >> 2,
    step = i & 3
  return { seed, step, lane: (seed + step) % 5, rail: (seed + step) % 2 ? 1 : -1 }
})
const needsPhysics = /^Error: The save needs real physics\. This server only looks shots up\.$/
const noCode = /^Error: A heist on other physics has no challenge code$/

test('with no physics option a heist is, byte for byte, the printed one', () => {
  assert.equal(book.version, version, 'record tests/untwisted.json again with the new rules version')
  // Naming no physics is the same as leaving the argument out.
  const play = (seed: number, actions: Action[], none?: null, mode?: Mode) => {
    const list = [start(seed, mode, null, none)]
    for (const a of actions) list.push(advance(list.at(-1)!, a))
    assert.ok(list.every((g) => !('physics' in g)))
    return list
  }
  for (const [code, was, legal] of book.runs) {
    const g = decode(code)
    assert.ok(!('physics' in g))
    assert.equal(encode(g), code)
    for (const list of [
      frames(g.seed, undefined, g.actions),
      play(g.seed, g.actions),
      play(g.seed, g.actions, null),
    ]) {
      assert.equal(ledger(list), was, code + ' ledger')
      assert.equal(moves(list), legal, code + ' legal moves')
    }
    assert.deepEqual(replay(g).map(bare), frames(g.seed, undefined, g.actions).map(bare))
  }
  for (const [seed, mode, actions, was, legal] of book.practice)
    for (const list of [frames(seed, mode, actions), play(seed, actions, null, mode)]) {
      assert.equal(ledger(list), was, [seed, mode] + ' ledger')
      assert.equal(moves(list), legal, [seed, mode] + ' legal moves')
    }
  // The option is one more field, and only on a heist that asked for it.
  const keys = [...fields, 'paths', 'twist', 'nudged', 'chutes', 'landed'].sort()
  assert.deepEqual(Object.keys(start(0)).sort(), keys)
  assert.deepEqual(Object.keys(start(0, undefined, null, null)).sort(), keys)
  assert.deepEqual(Object.keys(start(0, undefined, null, 'save')).sort(), [...keys, 'physics'].sort())
  // The printed nudge is where it was, and the shot cache hands out the same shots.
  for (const { seed, step, lane, rail } of sample.slice(0, 20)) {
    const p = shoot(seed, step, lane, rail, 1)
    assert.equal(shoot(seed, step, lane, rail, 1, undefined), p)
    assert.ok(p.frames[p.gate].y >= gateY && p.frames[p.gate - 1].y < gateY)
    assert.equal(p.triggers.find((t) => t.kind === 'nudge')!.frame, p.gate)
  }
  assert.throws(() => start(0, undefined, null, 'moon' as Physics), /^Error: Unknown physics$/)
  assert.throws(() => shoot(0, 0, 0, 1, 0, 'moon' as Physics), /^RangeError: Invalid shot$/)
})

test('a heist on the save replays from its seed, option and inputs, and advance changes nothing it is given', () => {
  let nudged = 0,
    apart = 0
  for (let board = 0; board < 30; board++) {
    const seed = board + 30 * (4001 + 17 * board)
    const list = heist(seed)
    const g = list.at(-1)!
    assert.equal(g.setup + g.bonus, sum(g.events))
    // The same seed, option and inputs give the same heist, here and on replay.
    assert.deepEqual(bare(g.actions.reduce(advance, start(seed, undefined, null, 'save'))), bare(g))
    assert.deepEqual(replay(g).map(bare), list.map(bare))
    assert.deepEqual(list.map(bare), heist(seed).map(bare))
    for (const [i, a] of g.actions.entries()) {
      if (a.type !== 'drop') continue
      const { step } = list[i]
      const [path] = list[i + 1].paths
      // Every shot asks for the heist's physics, and gets the shot of that name.
      assert.equal(path, shoot(seed, step, a.lane, a.rail, a.nudge, 'save'))
      if (step < 4 && a.nudge) {
        nudged++
        if (shoot(seed, step, a.lane, a.rail, a.nudge).cup !== path.cup) apart++
      }
    }
    // Only a setup drop has a gate. Every other shot is the printed one.
    for (const step of [4, 7, 8]) assert.equal(shoot(seed, step, 2, 1, 0, 'save'), shoot(seed, step, 2, 1))
  }
  assert.ok(
    nudged > 30 && apart > 10,
    'the save was used, and landed balls where the printed nudge would not',
  )
})

test('the chalk line is the first part of the real flight, whatever the rail, the nudge or the physics', () => {
  let ringed = 0
  for (let seed = 0; seed < 30; seed++)
    for (let step = 0; step < 4; step++)
      for (let lane = 0; lane < 5; lane++) {
        const [left, right] = [-1, 1].map((rail) => shoot(seed, step, lane, rail))
        const a = aim(right)
        // From the chute to the first tick on the line, and not a tick further.
        assert.equal(a.line[0].x, lanes[lane])
        assert.ok(a.line.at(-1)!.y >= aimY && a.line.at(-2)!.y < aimY)
        // The rail hangs below the line, so tilting it moves nothing up here.
        assert.deepEqual(aim(left), a, [seed, step, lane].join('/'))
        for (const p of [left, right]) {
          assert.deepEqual(p.frames.slice(0, a.line.length), a.line)
          for (const pin of a.pins) assert.ok(p.hits.includes(pin.id))
        }
        ringed += a.pins.length
      }
  assert.ok(ringed > 200, 'lines reach symbols')
  for (const { seed, step, lane, rail } of sample) {
    const a = aim(shoot(seed, step, lane, rail))
    for (const physics of [undefined, 'save'] as const)
      for (const nudge of [-1, 0, 1]) {
        const p = shoot(seed, step, lane, rail, nudge, physics)
        assert.deepEqual(aim(p), a, [seed, step, lane, rail, nudge, physics].join('/'))
        assert.deepEqual(p.frames.slice(0, a.line.length), a.line)
        // A ringed symbol is tagged, however the rest of the fall goes.
        for (const pin of a.pins) assert.ok(p.hits.includes(pin.id))
      }
  }
  // Quiet Crack has no gate, and its drops are chalked to the same depth.
  for (let seed = 0; seed < 5; seed++) {
    const p = shoot(seed, 5, seed, 1)
    const a = aim(p)
    assert.ok(a.line.at(-1)!.y >= aimY && a.line.at(-2)!.y < aimY)
    assert.deepEqual(p.frames.slice(0, a.line.length), a.line)
  }
})

test('the save leaves the ball alone until it is just above the cups', () => {
  assert.ok(saveGate.y > gateY + 200 && saveGate.y < cupY - 2 * radius)
  let moved = 0,
    backwards = 0
  for (const { seed, step, lane, rail } of sample) {
    const printed = shoot(seed, step, lane, rail)
    const free = shoot(seed, step, lane, rail, 0, 'save')
    const at = free.gate
    // Left alone it is the printed drop. Only the tick of its gate is later.
    assert.deepEqual({ ...free, gate: 0 }, { ...printed, gate: 0 })
    assert.ok(at > printed.gate)
    assert.ok(free.frames[at].y >= saveGate.y && free.frames[at - 1].y < saveGate.y)
    const until = (p: Path) => ({
      frames: p.frames.slice(0, at + 1),
      contacts: p.contacts.filter((c) => c.frame <= at),
      triggers: p.triggers.filter((t) => t.frame <= at && t.kind !== 'nudge'),
      branches: p.branches
        .filter((b) => b.start <= at)
        .map((b) => ({ start: b.start, frames: b.frames.slice(0, at + 1 - b.start) })),
    })
    for (const way of [-1, 1]) {
      const p = shoot(seed, step, lane, rail, way, 'save')
      // The three outcomes share everything up to the gate, the gate's own tick included.
      assert.equal(p.gate, at)
      assert.deepEqual(until(p), until(free), [seed, step, lane, rail, way].join('/'))
      const kicks = p.triggers.filter((t) => t.kind === 'nudge')
      assert.equal(kicks.length, 1)
      assert.equal(kicks[0].frame, at)
      assert.ok(kicks[0].y >= saveGate.y)
      assert.deepEqual(kicks[0].to, { x: way, y: 0 })
      // The very next tick, the ball has gone the way it was pushed.
      const across = (q: Path) => q.frames[at + 1].x - q.frames[at].x
      assert.equal(Math.sign(across(p) - across(free)), way)
      if (p.cup !== free.cup) moved++
      if ((p.cup - free.cup) * way < 0) backwards++
    }
  }
  assert.ok(moved > 40, 'a push changes the cup often enough to matter: ' + moved)
  assert.ok(backwards < 8, 'and next to never against the arrow: ' + backwards)
})

test('the slow window sits on the save, the same for every drop, and a drop takes no longer', () => {
  const windows: number[][] = [[], []]
  for (const { seed, step, lane, rail } of sample.filter((_, i) => i % 4 === 0))
    for (const reduced of [false, true]) {
      const scene = { seed, step, theme: 'setup', tags: [], hits: [], gold: -1 }
      /** Fly untouched at 60 frames a second: when the arrows were up, and how long it all took. */
      const fly = (physics?: Physics, window?: Slow) => {
        const variant = (way: -1 | 1) => shoot(seed, step, lane, rail, way, physics)
        const p = shoot(seed, step, lane, rail, 0, physics)
        const flight = new Flight([p], scene, { live: true, reduced, variant, window })
        let offered = 0,
          total = 0
        const ticks: number[] = []
        for (; !flight.done; total += 1000 / 60) {
          if (flight.offered) {
            offered += 1000 / 60
            ticks.push(flight.t)
          }
          flight.tick(1000 / 60)
        }
        return { p, offered, total, from: ticks[0], to: ticks.at(-1)! }
      }
      const today = fly()
      const save = fly('save', hover)
      // It slows because the ball is a set number of ticks from the line: the
      // un-nudged path alone decides when, and all three outcomes share it.
      assert.ok(save.from >= save.p.gate - hover.lead && save.from < save.p.gate - hover.lead + 5)
      assert.ok(save.to < save.p.gate && save.p.frames[Math.floor(save.from)].y > 400)
      for (const way of [-1, 1] as const)
        assert.equal(shoot(seed, step, lane, rail, way, 'save').gate, save.p.gate)
      assert.ok(today.to < today.p.gate && today.p.frames[Math.ceil(today.to)].y < gateY + 12)
      assert.ok(save.total <= today.total, [seed, step, reduced, save.total, today.total].join('/'))
      windows[+reduced].push(save.offered)
    }
  // Long enough for a thumb, and every drop is given the same: the board's
  // clock steps in, so two windows can differ by a tick of the crawl.
  for (const list of windows) {
    assert.ok(Math.min(...list) >= 900, 'window ' + Math.min(...list))
    assert.ok(
      Math.max(...list) - Math.min(...list) < 1100 / hover.crawl + 17,
      'spread to ' + Math.max(...list),
    )
  }
})

test('a heist on the save has no challenge code and is turned away by the shot table', () => {
  const list = heist(21)
  assert.throws(() => encode(list.at(-1)!), noCode)
  assert.throws(() => encode(list[0]), noCode)
  assert.throws(() => encode(list[1]), noCode)
  // The printed game shares as ever, and a code brings no physics with it.
  const [code] = book.runs[0]
  assert.equal(encode(decode(code)), code)
  assert.equal(decode(code).physics, undefined)

  const begun = start(3, undefined, null, 'save')
  const real = advance(start(3), drop(2))
  const away = [drop(0), drop(1), drop(2), drop(3), { type: 'choose', mode: 'getaway' } as Action].reduce(
    advance,
    begun,
  )
  assert.equal(away.phase, 'getaway')
  supply(reader(table.shots))
  try {
    // The table holds the printed physics and nothing else. It says so at the door,
    assert.throws(() => start(3, undefined, null, 'save'), needsPhysics)
    assert.throws(() => start(3, 'reels', null, 'save'), needsPhysics)
    // and to a heist begun elsewhere, at its drops and at its volleys alike.
    assert.throws(() => advance(begun, drop(2)), needsPhysics)
    assert.throws(() => advance(away, { type: 'volley', wide: true, rail: 1 }), needsPhysics)
    assert.deepEqual(advance(start(3), drop(2)).events, real.events)
  } finally {
    supply(shoot)
  }
  assert.equal(advance(begun, drop(2)).physics, 'save')
})
