import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics } from '../src/physics'
import { start } from '../src/rules'
import { decode, encode, version } from '../src/challenge'
import { fields, frames, ledger, moves, type Recorded } from './untwisted'
import recorded from './untwisted.json'

before(initPhysics)

test('a heist without a twist is, byte for byte, what it was before twists', () => {
  const book = recorded as unknown as Recorded
  assert.equal(book.version, version, 'record tests/untwisted.json again with the new rules version')
  for (const [code, was, legal] of book.runs) {
    const g = decode(code)
    assert.equal(encode(g), code)
    const list = frames(g.seed, undefined, g.actions)
    assert.equal(ledger(list), was, code + ' ledger')
    assert.equal(moves(list), legal, code + ' legal moves')
  }
  for (const [seed, mode, actions, was, legal] of book.practice) {
    const list = frames(seed, mode, actions)
    assert.equal(list.at(-1)!.phase, 'done')
    assert.equal(ledger(list), was, [seed, mode] + ' ledger')
    assert.equal(moves(list), legal, [seed, mode] + ' legal moves')
  }
  assert.ok(book.runs.length >= 90 && book.practice.length >= 12)
  // The record names every field it compares, so a new one cannot hide in it.
  assert.deepEqual(
    Object.keys(start(0)).filter((k) => k !== 'paths'),
    [...fields],
  )
})
