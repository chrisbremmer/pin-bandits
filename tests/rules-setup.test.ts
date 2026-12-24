import test from 'node:test'
import assert from 'node:assert/strict'
import { unlocked } from '../src/games/setup'

test('all 512 tag sets unlock monotonically', () => {
  const counts: Record<string, number> = {}
  for (let mask = 0; mask < 512; mask++) {
    const tags = Array.from({ length: 9 }, (_, i) => i).filter((i) => mask & (1 << i))
    for (const door of unlocked(tags)) {
      counts[door] = (counts[door] ?? 0) + 1
      for (let i = 0; i < 9; i++) assert.ok(unlocked([...tags, i]).includes(door))
    }
  }
  assert.deepEqual(counts, {
    getaway: 512,
    reels: 64,
    diamond: 64,
    dynamite: 64,
    wheel: 343,
    motherlode: 235,
  })
  assert.deepEqual(unlocked([0, 0, 0]), ['getaway'])
})
