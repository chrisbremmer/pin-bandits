import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics, pins, shoot, shift, simulate, schedules } from '../src/physics'

test('every curated shot settles once and each setup offers all nine targets and seven cups', async () => {
  await initPhysics()
  assert.deepEqual(
    pins
      .filter((p) => p.id >= 0)
      .map((p) => p.id)
      .sort(),
    [0, 1, 2, 3, 4, 5, 6, 7, 8],
  )
  for (const seed of schedules.keys()) {
    const hits = new Set<number>(),
      cups = new Set<number>()
    for (let step = 0; step < 9; step++) {
      for (let lane = 0; lane < 5; lane++)
        for (const rail of [-1, 1]) {
          const p = shoot(seed, step, lane, rail)
          assert.ok(p.cup >= 0 && p.cup < 7)
          assert.ok(p.frames.every((pt) => Number.isFinite(pt.x + pt.y)))
          assert.equal(p.frames.filter((pt) => pt.y >= 658).length, 1)
          assert.equal(p.hits.length, new Set(p.hits).size)
          if (step < 4) {
            p.hits.forEach((id) => hits.add(id))
            cups.add(p.cup)
          }
        }
    }
    assert.equal(hits.size, 9, 'targets for seed ' + seed + ' ' + [...hits])
    assert.equal(cups.size, 7, 'cups for seed ' + seed + ' ' + [...cups])
  }
})

test('simulation repeats exactly in a fresh world and refuses invalid launch controls', async () => {
  await initPhysics()
  assert.deepEqual(simulate(shift(123, 1), 3, -1,123,1), shoot(123, 1, 3, -1))
  assert.throws(() => shoot(1, 1, 5, -1))
  assert.throws(() => shoot(1, 1, 2, 0))
  assert.throws(() => shoot(1, 9, 2, 1))
})
