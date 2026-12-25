import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import {
  cupAt,
  cups,
  cupY,
  gateY,
  hop,
  initPhysics,
  lanes,
  radius,
  saveGate,
  shoot,
  type Path,
} from '../src/physics'
import { supply } from '../src/shot'
import { advance, start, type Action, type Game, type Mode, type Physics } from '../src/rules'
import { decode, encode, replay, version } from '../src/challenge'
import { draw } from '../src/games/setup'
import { allows, nudgesLeft, onBoard, saves, twistById, twists } from '../src/games/twist'
import { aim, aimY, saveAimY } from '../src/aim'
import { breath, cues, Flight, hover } from '../src/flight'
import { dice, stroll } from '../src/moves'
import { multiplier } from '../src/tricks'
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
    const legal = options(g).filter(
      (a) => g.phase !== 'setup' || a.type !== 'drop' || allows(g, a.lane, a.nudge ?? 0),
    )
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

test('a heist has two saves, fewer where nudges are rationed, and none where every cup pays the same', () => {
  const begun = start(5, undefined, null, 'save')
  assert.equal(saves, 2)
  assert.equal(nudgesLeft(begun), saves)
  const spent = [drop(1, 1, 1), drop(2), drop(3, 1, -1)].reduce(advance, begun)
  assert.equal(nudgesLeft(spent), 0)
  assert.throws(() => advance(spent, drop(2, 1, 1)), /^Error: Invalid heist action$/)
  assert.equal(advance(spent, drop(2)).phase, 'doors')
  // The printed game still has one a drop.
  assert.equal(nudgesLeft(start(5)), 4)
  const steady = twistById('steady-hands')!
  assert.equal(nudgesLeft(start(5, undefined, steady, 'save')), Math.min(saves, steady.nudges!))
  // A ball hanging over a row of zeros would be a wait with nothing to decide.
  const pockets = twistById('empty-pockets')!
  for (const twist of [pockets, twistById('wrecking-crew')!]) {
    const g = start(5, undefined, twist, 'save')
    assert.equal(nudgesLeft(g), 0, twist.name)
    assert.throws(() => advance(g, drop(2, 1, 1)), /^Error: Invalid heist action$/)
    assert.equal(nudgesLeft(start(5, undefined, twist)), 4)
  }
  // Unless the job is about where a ball lands.
  const job = { kind: 'cups', cups: [0, 6], count: 2, pay: 250 } as const
  assert.equal(nudgesLeft(start(5, undefined, { ...pockets, job: { ...job, cups: [0, 6] } }, 'save')), saves)
})

test('a heist with a twist and the save replays exactly, and is refused wherever either would be', () => {
  let carried = 0
  for (const [i, twist] of twists.entries())
    for (let k = 0; k < 5; k++) {
      const seed = 5 * i + k,
        name = twist.name + ' on ' + seed
      const g = stroll(start(seed, undefined, twist, 'save'), dice(seed))
      const list = replay(g)
      assert.deepEqual(bare(list.at(-1)!), bare(g), name)
      // Its twist, its physics and its inputs say it all, in a file as much as in memory.
      const kept: Game = JSON.parse(JSON.stringify(bare(g)))
      const again = kept.actions.reduce(advance, start(seed, undefined, kept.twist, kept.physics))
      assert.deepEqual(bare(again), bare(g), name)
      // Carried or not, a ball pays on the glass what the rules pay, at the house's prices.
      for (const [at, was] of list.entries()) {
        if (was.phase !== 'setup') break
        const next = list[at + 1]
        const job = next.events.find((e) => e.action === at && e.label === 'Job done')?.points ?? 0
        const shown = sum(cues(next.paths, { ...was, theme: 'setup', ...onBoard(was) }))
        assert.equal(shown + job, next.setup - was.setup, name)
        carried += next.nudged - was.nudged
      }
      assert.throws(() => encode(g), /has no challenge code$/, name)
      // Every save the house deals can be spent, and not one more.
      let spent = start(seed, undefined, twist, 'save')
      while (nudgesLeft(spent)) spent = advance(spent, drop(spent.step, 1, 1))
      assert.equal(spent.phase, 'setup')
      assert.throws(() => advance(spent, drop(spent.step, 1, 1)), /^Error: Invalid heist action$/, name)
    }
  assert.ok(carried > 40, 'saves were used along the way: ' + carried)
  supply(reader(table.shots))
  try {
    for (const twist of twists) {
      assert.throws(() => start(3, undefined, twist, 'save'), needsPhysics)
      assert.equal(start(3, undefined, twist).physics, undefined)
    }
  } finally {
    supply(shoot)
  }
})

test('the chalk line is the first part of the real flight, whatever the rail, the nudge or the physics', () => {
  // On the save nothing bends a fall before the cups, so its chalk may run on.
  // It still ends in the upper half of the glass, above the rail.
  assert.ok(aimY === gateY && saveAimY > aimY && saveAimY < 360)
  let ringed = 0,
    told = 0,
    chutes = 0
  for (let seed = 0; seed < 30; seed++)
    for (let step = 0; step < 4; step++)
      for (let lane = 0; lane < 5; lane++) {
        const [left, right] = [-1, 1].map((rail) => shoot(seed, step, lane, rail))
        chutes++
        for (const y of [aimY, saveAimY]) {
          const a = aim(right, y)
          // From the chute to the first tick on the line, and not a tick further.
          assert.equal(a.line[0].x, lanes[lane])
          assert.ok(a.line.at(-1)!.y >= y && a.line.at(-2)!.y < y)
          // The rail hangs below the line, so tilting it moves nothing up here.
          assert.deepEqual(aim(left, y), a, [seed, step, lane].join('/'))
          for (const p of [left, right]) {
            assert.deepEqual(p.frames.slice(0, a.line.length), a.line)
            for (const pin of a.pins) assert.ok(p.hits.includes(pin.id))
          }
          if (y === aimY) ringed += a.pins.length
          else for (const p of [left, right]) if (cupAt(a.line.at(-1)!.x) === p.cup) told++
        }
      }
  assert.ok(ringed > 200, 'lines reach symbols')
  assert.ok(told < 0.4 * 2 * chutes, 'the end of the line gives the cup away: ' + told)
  for (const { seed, step, lane, rail } of sample)
    for (const [physics, y] of [
      [undefined, aimY],
      ['save', saveAimY],
    ] as const) {
      const a = aim(shoot(seed, step, lane, rail), y)
      for (const nudge of [-1, 0, 1]) {
        const p = shoot(seed, step, lane, rail, nudge, physics)
        assert.deepEqual(aim(p, y), a, [seed, step, lane, rail, nudge, physics].join('/'))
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

test('a save carries the ball one cup over, never into the wall, and changes nothing else', () => {
  assert.ok(saveGate.y > gateY + 200 && saveGate.y < cupY - 2 * radius)
  let walls = 0
  for (const { seed, step, lane, rail } of sample) {
    const name = [seed, step, lane, rail].join('/')
    const printed = shoot(seed, step, lane, rail)
    const free = shoot(seed, step, lane, rail, 0, 'save')
    const at = free.gate
    // Left alone it is the printed drop. Only the tick of its gate is later.
    assert.deepEqual({ ...free, gate: 0 }, { ...printed, gate: 0 })
    assert.ok(free.frames[at].y >= saveGate.y && free.frames[at - 1].y < saveGate.y)
    // From the moment the arrows come up it hangs over the cup it will land in,
    // with every symbol it is going to touch behind it.
    for (let t = at - hover.lead; t <= at; t++) assert.equal(cupAt(free.frames[t].x), free.cup, name)
    assert.ok(free.contacts.every((c) => c.ball || c.pin.id < 0 || c.frame < at - hover.lead))
    const until = (p: Path) => ({
      frames: p.frames.slice(0, at + 1),
      contacts: p.contacts.filter((c) => c.frame <= at),
      triggers: p.triggers.filter((t) => t.kind !== 'nudge'),
      branches: p.branches,
    })
    for (const way of [-1, 1]) {
      const p = shoot(seed, step, lane, rail, way, 'save')
      const pushes = p.triggers.filter((t) => t.kind === 'nudge')
      if (cups[free.cup + way] === undefined) {
        walls++
        assert.deepEqual(p, free, name + ' pushed at the wall')
        continue
      }
      assert.equal(p.cup, free.cup + way, name)
      // Same symbols, same machines, same split balls, and the same fall up to
      // the push, its own tick included.
      assert.equal(p.gate, at)
      assert.deepEqual(until(p), until(free), name)
      assert.deepEqual(p.hits, free.hits)
      assert.deepEqual(
        pushes.map((t) => [t.frame, t.to]),
        [[at, { x: way, y: 0 }]],
      )
      // One hop, down into the middle of the cup.
      assert.equal(p.frames.length - 1 - at, hop.ticks)
      assert.ok(Math.abs(p.frames.at(-1)!.x - ((p.cup + 0.5) * 600) / 7) < 1e-9)
    }
  }
  assert.ok(walls > 20, 'some of them hung by a wall: ' + walls)
})

test('in Vegas one cup pays double whichever way a hanging ball goes', () => {
  let near = 0,
    stepped = 0
  for (const seed of [1, 6, 11, 16, 21, 26])
    for (let step = 0; step < 4; step++)
      for (let lane = 0; lane < 5; lane++) {
        const rail = (seed + step + lane) % 2 ? 1 : -1
        const free = shoot(seed, step, lane, rail, 0, 'save')
        // The one a ball left alone would have met, as in the printed game.
        const lit = multiplier(step, free.frames.length - 1)
        for (const way of [-1, 0, 1]) {
          const p = shoot(seed, step, lane, rail, way, 'save')
          assert.equal(p.value, cups[p.cup] * (p.cup === lit ? 2 : 1), [seed, step, lane, way].join('/'))
          assert.equal(p.tricks - (p.value - cups[p.cup]), free.tricks - (free.value - cups[free.cup]))
          if (p.cup === lit) near++
          if (multiplier(step, p.frames.length - 1) !== lit) stepped++
        }
      }
  assert.ok(near > 30, 'cups paid double: ' + near)
  assert.ok(stepped > 60, 'pushes during which the marker would have stepped on: ' + stepped)
})

test('the save hangs as long on every drop and takes only a press it can answer', () => {
  const frame = 1000 / 60
  const waits: number[] = []
  for (const { seed, step, lane, rail } of sample.filter((_, i) => i % 4 === 0))
    for (const reduced of [false, true]) {
      const name = [seed, step, lane, rail, reduced].join('/')
      const scene = { seed, step, theme: 'setup', tags: [], hits: [], gold: -1 }
      const free = shoot(seed, step, lane, rail, 0, 'save')
      const variant = (way: -1 | 1) => shoot(seed, step, lane, rail, way, 'save')
      const flight = () => new Flight([free], scene, { live: true, reduced, variant, window: hover })
      /** Fly on until the arrows are up, or gone again. */
      const until = (f: Flight, up: boolean) => {
        let ms = 0
        for (; !f.done && f.offered !== up; ms += frame) f.tick(frame)
        return ms
      }
      // The arrows come up a set number of ticks above the cups, for every drop
      // alike, and stay up as long whatever is under the ball.
      const alone = flight()
      until(alone, true)
      assert.ok(alone.t >= free.gate - hover.lead && alone.t < free.gate - hover.lead + 0.1, name)
      waits.push(until(alone, false))
      // A press before them is not taken, and not held against the player.
      const early = flight()
      for (let i = 0; i < 20; i++) early.tick(frame)
      assert.equal(early.nudge(1), false)
      assert.equal(early.keep(), false)
      until(early, true)
      assert.equal(early.offered, true)
      // Nor is one at the wall. The other side is still on offer.
      const way = cups[free.cup + 1] === undefined ? -1 : 1
      if (cups[free.cup - way] === undefined) assert.equal(early.nudge(way === 1 ? -1 : 1), false)
      assert.equal(early.nudge(way), true)
      assert.equal(early.nudge(way), false)
      // The hop takes a third of a second, long enough to see in reduced motion too.
      let ms = 0
      for (; early.t < free.gate + hop.ticks; ms += frame) early.tick(frame)
      assert.ok(ms > 330 && ms < 420, name + ' hopped in ' + ms)
      early.finish()
      assert.equal(early.cues.find((q) => q.kind === 'cup' && !q.ball)!.cup, free.cup + way)
      // Letting go drops the ball at once, into the cup it hangs over.
      const kept = flight()
      until(kept, true)
      assert.equal(kept.keep(), true)
      assert.equal(kept.offered, false)
      ms = 0
      for (; kept.t < free.frames.length - 1; ms += frame) kept.tick(frame)
      assert.ok(ms < 200, name + ' fell in ' + ms)
      assert.equal(kept.chosen, 0)
      // With no save left nothing hangs, and the drop is as short as today's.
      const plain = (gate: Path) => new Flight([gate], scene, { live: false, reduced, window: hover })
      const [spent, today] = [free, shoot(seed, step, lane, rail)].map((p) => until(plain(p), true))
      assert.equal(spent, today)
    }
  assert.ok(Math.min(...waits) > 1450 && Math.max(...waits) < 1550, waits.join())
})

test('where there is nothing to choose a ball draws breath, and no press is taken or spent', () => {
  const frame = 1000 / 60
  for (const { seed, step, lane, rail } of sample.filter((_, i) => i % 9 === 0))
    for (const reduced of [false, true]) {
      const name = [seed, step, lane, rail, reduced].join('/')
      const scene = { seed, step, theme: 'setup', tags: [], hits: [], gold: -1 }
      const free = shoot(seed, step, lane, rail, 0, 'save')
      const variant = (way: -1 | 1) => shoot(seed, step, lane, rail, way, 'save')
      const flight = (window: typeof hover) =>
        new Flight([free], scene, { live: true, reduced, variant, window })
      const fall = (f: Flight, press?: () => void) => {
        let ms = 0
        for (; f.t < free.frames.length - 1; ms += frame) {
          f.tick(frame)
          press?.()
        }
        return ms
      }
      const quiet = flight(breath)
      const ms = fall(quiet, () =>
        assert.deepEqual(
          [quiet.offered, quiet.nudge(-1), quiet.nudge(1), quiet.keep()],
          [false, false, false, false],
        ),
      )
      assert.equal(quiet.chosen, 0)
      // A third of a second over its cup, where a choice gets a second and a half.
      const saved = fall(flight(hover)) - ms
      assert.ok(saved > 1130 && saved < 1200, name + ' saved ' + saved)
    }
  // A side job makes a cup worth asking about at any price, until it is met.
  const corners = twistById('paint-the-corners')!
  const g = start(5, undefined, corners, 'save')
  assert.deepEqual(onBoard(g).wanted, [0, 6])
  assert.deepEqual(onBoard({ ...g, landed: [6, 0] }).wanted, [0, 6])
  assert.ok(!('wanted' in onBoard({ ...g, landed: [6, 0, 6] })))
  assert.ok(!('wanted' in onBoard(start(5, undefined, twistById('clean-sweep')!, 'save'))))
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
