import test from 'node:test'
import assert from 'node:assert/strict'
import { payline, spin } from '../src/games/reels'

test('only matching prefix counts with one wild multiplier', () => {
  for (const [row, score] of Object.entries({
    MWMBS: 120,
    BWWSB: 120,
    WWWWW: 320,
    MWMWM: 320,
    MMWBW: 120,
    MMBSM: 0,
    SSSBW: 60,
    SSSSB: 100,
    BBBBB: 160,
  })) {
    assert.equal(payline([...row]).points, score)
  }
})

test('held reels do not move other stops', () => {
  const first = spin(42, 'reels', 0, [])
  const held = spin(42, 'reels', 1, first.reels, 1)
  const other = spin(42, 'reels', 1, first.reels)
  for (let row = 0; row < 3; row++) {
    other.reels[row][1] = first.reels[row][1]
    assert.deepEqual(held.reels[row], other.reels[row])
  }
  assert.ok(spin(42, 'motherlode', 0, []).reels.every((row) => row[2] === 'W'))
})
