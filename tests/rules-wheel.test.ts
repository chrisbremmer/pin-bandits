import test from 'node:test'
import assert from 'node:assert/strict'
import { rings, wheel } from '../src/games/wheel'
import { advance, start } from '../src/rules'

test('every wedge on every ring pays and only keys go deeper', () => {
  rings.forEach((ring, depth) =>
    ring.forEach((w) => {
      assert.ok(w.add > 0 || w.times > 1)
      assert.ok(w.times >= 1)
      if (depth === rings.length - 1) assert.ok(!w.key)
      if (depth) assert.ok(!w.child)
    }),
  )
  const seen = rings.map(() => new Set<number>())
  let deepest = 0
  for (let seed = 0; seed < 500; seed++) {
    let g = start(seed, 'wheel')
    while (g.phase === 'wheel') {
      const depth = g.rings.length
      const { wedge, points } = wheel(seed, depth, g.bonus)
      const next = advance(g, { type: 'wheel' })
      assert.equal(next.bonus, (g.bonus + wedge.add) * wedge.times)
      assert.equal(next.bonus - g.bonus, points)
      assert.ok(points > 0)
      assert.equal(next.phase, wedge.child ?? (wedge.key ? 'wheel' : 'done'))
      seen[depth].add(next.rings[depth])
      g = next
    }
    deepest = Math.max(deepest, g.rings.length)
    if (g.phase !== 'done') assert.throws(() => advance(g, { type: 'wheel' }))
  }
  assert.deepEqual(
    seen.map((s) => s.size),
    rings.map((r) => r.length),
  )
  assert.equal(deepest, rings.length)
})
