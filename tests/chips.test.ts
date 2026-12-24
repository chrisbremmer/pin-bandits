import test from 'node:test'
import assert from 'node:assert/strict'
import { arc, pile, stagger } from '../src/chips'

test('the pile grows with the payout and stays between its limits', () => {
  assert.equal(pile(0), 0)
  assert.equal(pile(-50), 0)
  assert.equal(pile(NaN), 0)
  assert.equal(pile(1), 1)
  assert.equal(pile(2), 2)
  assert.equal(pile(50), 3)
  assert.equal(pile(1000), 10)
  assert.equal(pile(75_000_000), 24)
  let last = 0
  for (let n = 1; n < 1e9; n = Math.ceil(n * 1.7)) {
    assert.ok(pile(n) >= last)
    last = pile(n)
  }
})

test('a chip starts at the receipt, ends on the plate and arcs above both', () => {
  const path = arc(-300, 120, 90)
  assert.deepEqual([path[0].x, path[0].y].map(Math.abs), [0, 0])
  assert.deepEqual([path.at(-1)!.x, path.at(-1)!.y], [-300, 120])
  assert.ok(Math.min(...path.map((p) => p.y)) < 0)
  assert.ok(path.every((p, i) => !i || p.at > path[i - 1].at))
})

test('launches spread over one window', () => {
  assert.deepEqual(stagger(1, 300), [0])
  assert.deepEqual(stagger(4, 300), [0, 100, 200, 300])
  assert.deepEqual(stagger(0, 300), [])
})
