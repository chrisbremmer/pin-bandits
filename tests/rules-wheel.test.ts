import test from 'node:test'
import assert from 'node:assert/strict'
import { wheel } from '../src/games/wheel'

test('eight wedges have bounded and exclusive payouts', () => {
  const seen = new Set<number>()
  for (let seed = 0; seed < 100; seed++) {
    const { wedge, points, phase } = wheel(seed)
    assert.equal(points, [150, 200, 250, 300, 200, 300, 100, 100][wedge])
    assert.equal(phase, wedge < 6 ? 'done' : wedge === 6 ? 'reels' : 'dynamite')
    seen.add(wedge)
  }
  assert.equal(seen.size, 8)
})
