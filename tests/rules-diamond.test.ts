import test from 'node:test'
import assert from 'node:assert/strict'
import { respin } from '../src/games/diamond'

test('three misses release the tray, sixth-spin fill includes full award', () => {
  const tray = [30, 70, 0, 0, 40, 0, 0, 0, 0]
  const near = [30, 70, 30, 50, 40, 70, 30, 50, 0]
  let misses = false,
    full = false
  for (let seed = 0; seed < 100; seed++) {
    if ([0, 1, 2].every((i) => respin(seed, i, 3 - i, tray).remaining === 2 - i)) {
      assert.equal(respin(seed, 2, 1, tray).points, 140)
      misses = true
    }
    const final = respin(seed, 5, 1, near)
    assert.ok(final.done)
    if (final.diamonds[8]) {
      assert.equal(final.points, 470 + final.diamonds[8])
      assert.equal(final.remaining, 3)
      full = true
    }
  }
  assert.ok(misses && full)
})
