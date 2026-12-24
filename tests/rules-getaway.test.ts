import test from 'node:test'
import assert from 'node:assert/strict'
import { settle } from '../src/games/getaway'

test('heist score of 560, shared locks and one-time gilding', () => {
  const setup = settle(
    [3, 2, 1, 0].map((cup, i) => ({ cup, hits: [i] })),
    'setup',
    [],
  )
  const paths = [
    { cup: 2, hits: [0, 3] },
    { cup: 3, hits: [3, 8] },
    { cup: 1, hits: [8] },
  ]
  assert.equal(setup.points, 260)
  const volley = settle(paths, 'volley', setup.hits)
  assert.equal(setup.points + volley.points, 560)
  assert.equal(settle(paths, 'volley', setup.hits, [], 2).points + 120, 470)
  assert.equal(settle([paths[0], paths[0]], 'volley', [], [], 2).gilded, 50)
})

test('quiet objective once, including last-ball completion', () => {
  assert.equal(settle([{ cup: 0, hits: [2] }], 'quiet', [], [0, 1]).objective, 100)
  assert.equal(settle([{ cup: 0, hits: [3, 4, 5] }], 'quiet', [], [0, 1, 2]).objective, 0)
})
