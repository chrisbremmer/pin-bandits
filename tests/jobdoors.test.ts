import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { shoot, using } from '../src/shot'
import { allows } from '../src/games/twist'
import { chance, getawayHere } from '../src/games/jobodds'
import * as job from '../src/job'
import { reader } from '../worker/shots'

// What the Getaway pays is worked out for the board it stands behind. The measured table
// of all rooms knows only how often one pays somewhere.
const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
before(initPhysics)

let s = 11
const R = (n: number) => {
  s = (Math.imul(s, 1664525) + 1013904223) >>> 0
  return Math.floor((s / 4294967296) * n)
}
/** A vault of a job, played to its doors by somebody who throws anywhere. */
function doors(v: job.Vault) {
  let g = start(v.seed, undefined, v.twist)
  while (g.phase === 'setup') {
    const a: Action = { type: 'drop', lane: R(5), rail: R(2) ? 1 : -1 }
    if (allows(g, a.lane, 0, a.rail)) g = advance(g, a)
  }
  return g
}
/** Every way through the Getaway, one by one. */
function* ways(g: Game): Generator<Game> {
  const on = (type: string): Action[] =>
    type === 'chase'
      ? [0, 1, 2].map((lane) => ({ type: 'steer', lane }))
      : [0, 1, 2, 3, 4].flatMap((lane) => [-1, 1].map((rail) => ({ type: 'drop', lane, rail })))
  function* to(at: Game, moves: Action[]): Generator<Game> {
    if (at.phase === 'done') yield at
    else for (const a of moves) yield* to(advance(at, a), moves)
  }
  const door = advance(g, { type: 'choose', mode: 'getaway' })
  for (const wide of [true, false])
    for (const rail of [-1, 1]) yield advance(door, { type: 'volley', wide, rail })
  for (const type of ['quiet', 'chase'] as const) yield* to(advance(door, { type }), on(type))
}

test('the most a Getaway can pay is known before it is opened, and one point more is never', () => {
  for (const seed of [5, 26, 34]) {
    const g = doors(job.vault(job.open(seed, 2), cased))
    const all = [...ways(g)].map((h) => h.bonus),
      most = Math.max(...all)
    // Four volleys, a thousand quiet cracks, and as many drives as nobody is caught on.
    assert.ok(all.length > 1004, all.length + '')
    const { chance, half } = getawayHere(g, cased)
    assert.ok(chance(most) > 0, 'seed ' + seed)
    assert.equal(chance(most + 1), 0, 'seed ' + seed)
    assert.ok(Math.abs(chance(0) - 1) < 1e-9)
    // And what it pays half of the time is so on this board, not on the average of all.
    assert.ok(chance(half) >= 0.5 && chance(half + 1) < 0.5, 'seed ' + seed)
    // Asking leaves the shots of the game itself as they were.
    assert.ok(shoot(g.seed, 0, 2, 1).frames.length > 0)
  }
})

test('taken over many boards, what each Getaway pays is what the measured table says of them all', () => {
  const needs = [100, 150, 200, 250, 300]
  const boards = 240
  const [seen, said] = [needs.map(() => 0), needs.map(() => 0)]
  for (let i = 0; i < boards; i++) {
    const v = job.deal(1 + R(2 ** 30), 0, i % 2 ? 2 : 0, 0, [], cased),
      g = using(cased, () => doors(v))
    const here = getawayHere(g, cased)
    needs.forEach((need, k) => {
      seen[k] += here.chance(need) / boards
      said[k] += chance('getaway', v.venue, v.twist, need) / boards
    })
  }
  needs.forEach((need, k) =>
    assert.ok(
      Math.abs(seen[k] - said[k]) < 0.06,
      [need, seen[k].toFixed(3), 'against', said[k].toFixed(3)].join(' '),
    ),
  )
})
