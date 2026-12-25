import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { shoot, using } from '../src/shot'
import { allows, openDoors } from '../src/games/twist'
import { chance, getawayHere } from '../src/games/odds'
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

test('a Getaway that cannot pay what a vault needs is known for one, and one that can is not', () => {
  // 640 of 1,300 with nothing else open, and the most behind the door is 315.
  const v = job.vault(job.open(5, 2), cased)
  let g = start(v.seed, undefined, v.twist),
    r = 5
  while (g.phase === 'setup') {
    r = (r * 1103515245 + 12345) & 0x7fffffff
    g = advance(g, { type: 'drop', lane: r % 5, rail: (r >> 5) & 1 ? 1 : -1 })
  }
  assert.deepEqual([v.target, g.setup, openDoors(g.tags, g.twist)], [1300, 640, ['getaway']])
  const all = [...ways(g)].map((h) => h.bonus)
  assert.deepEqual([all.length, Math.max(...all)], [1029, 315])
  const here = getawayHere(g, cased)
  assert.equal(here(660), 0)
  assert.equal(here(316), 0)
  assert.ok(here(315) > 0)
  assert.ok(Math.abs(here(0) - 1) < 1e-9)
  // Asking leaves the shots of the game itself as they were.
  assert.equal(shoot(v.seed, 0, 2, 1).frames.length > 0, true)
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
      seen[k] += here(need) / boards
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
