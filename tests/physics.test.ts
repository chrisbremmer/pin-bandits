import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics, shoot, shift, simulate } from '../src/physics'
import { arcs } from './support'
import { fit, multiplier, parts, sweep, venues } from '../src/tricks'

test('each venue is its own machine with nine symbols in their columns', () => {
  const shapes = venues.map((v, venue) => {
    assert.ok(v.name && v.blurb)
    const all = parts(venue)
    assert.ok(all.every((p, n) => p.n === n))
    const gems = all.filter((p) => p.id >= 0)
    assert.deepEqual(gems.map((p) => p.id).sort(), [0, 1, 2, 3, 4, 5, 6, 7, 8])
    for (const p of gems) assert.equal(Math.floor(p.id / 3), p.x < 250 ? 0 : p.x > 350 ? 2 : 1)
    assert.ok(all.some((p) => p.kind === 'split'))
    for (const p of all) if (p.kind === 'portal') assert.equal(all[p.next!].next, p.n)
    return new Set(all.map((p) => p.x + ',' + p.y))
  })
  // Fewer than one part in six shares a spot with any other venue.
  for (const [i, a] of shapes.entries())
    for (const b of shapes.slice(i + 1)) assert.ok([...a].filter((s) => b.has(s)).length < a.size / 6)
})

test('volleys keep only what separate balls can share', () => {
  for (const venue of venues.keys()) {
    assert.ok(fit(venue, 7).every((p) => !p.box && p.kind !== 'split'))
    assert.ok(fit(venue, 8).every((p) => !p.box))
    assert.ok(fit(venue, 5).every((p) => p.kind !== 'split'))
  }
})

test('the neon marker walks cup to cup and turns at both ends', () => {
  for (let step = 0; step < 9; step++) {
    const seen = Array.from({ length: 24 }, (_, i) => multiplier(step, i * sweep))
    assert.equal(new Set(seen).size, 7)
    for (let i = 1; i < seen.length; i++) assert.equal(Math.abs(seen[i] - seen[i - 1]), 1)
    assert.equal(multiplier(step, sweep - 1), seen[0])
  }
})

test('simulation repeats exactly in a fresh world and refuses invalid launch controls', async () => {
  await initPhysics()
  for (let seed = 0; seed < 5; seed++)
    for (const [step, lane, rail, nudge] of [
      [1, 3, -1, 0],
      [2, 1, 1, -1],
      [8, 2, 1, 0],
    ])
      assert.deepEqual(
        simulate(shift(seed, step), lane, rail, seed, step, nudge),
        shoot(seed, step, lane, rail, nudge),
      )
  assert.throws(() => shoot(1, 1, 5, -1))
  assert.throws(() => shoot(1, 1, 2, 0))
  assert.throws(() => shoot(1, 9, 2, 1))
  assert.throws(() => shoot(1, 4, 2, 1, 1))
  assert.throws(() => shoot(1, 1, 2, 1, 2))
})

test('machines throw a ball exactly as printed on the enamel', async () => {
  await initPhysics()
  let thrown = 0
  for (const { p, venue } of arcs()) {
    const balls = [{ start: 0, frames: p.frames }, ...p.branches]
    for (const e of p.triggers) {
      if (e.since === undefined) continue
      const part = parts(venue)[e.part!]
      const { start, frames } = balls[e.ball]
      const [a, b] = [e.frame - start, e.frame - start + 1].map((i) => frames[i])
      // The first tick of flight carries the promised velocity.
      assert.ok(Math.abs((b.x - a.x) * 120 - part.fire!.x) < 45, part.kind + ' ' + (b.x - a.x) * 120)
      assert.ok(Math.abs((b.y - a.y) * 120 - part.fire!.y) < 45, part.kind + ' ' + (b.y - a.y) * 120)
      thrown++
    }
  }
  assert.ok(thrown > 20)
})

test('board zero keeps its nine-symbol opening for the browser journey', async () => {
  await initPhysics()
  const shots = [
    [1, -1],
    [1, 1],
    [3, -1],
    [1, 1],
  ]
  const hits = new Set(shots.flatMap(([lane, rail], step) => shoot(0, step, lane, rail).hits))
  assert.equal(hits.size, 9)
})
