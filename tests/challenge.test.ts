import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics } from '../src/physics'
import { advance, start, unlocked, type Game, type Mode } from '../src/rules'
import { encode, decode, replay } from '../src/challenge'

before(initPhysics)

test('reject truncated, impossible, trailing and obsolete challenges', () => {
  for (const hash of [
    '#pb0.1.0000ak',
    '#pb2.1.a0000k',
    '#pb2.1.0000akk',
    '#pb2.1.0000a',
    '#pb2.01.0000ak',
    '#pb2.zzzzzzz.0000ak',
    '#'.repeat(500),
  ]) {
    assert.throws(() => decode(hash))
    assert.throws(() => decode(hash + 'z'))
  }
  assert.throws(() => encode(start(42)))
  const practice = advance(start(42, 'getaway'), { type: 'volley', wide: true, rail: 1 })
  assert.throws(() => encode(practice))
  assert.deepEqual(replay(practice).at(-1), practice)
})

function finish(g: Game, route: number) {
  if (g.phase === 'getaway' && route === 0) g = advance(g, { type: 'quiet' })
  for (let i = 0; i < 6 && g.phase !== 'done'; i++) {
    switch (g.phase) {
      case 'quiet':
        g = advance(g, { type: 'drop', lane: i, rail: 1 })
        break
      case 'getaway':
        g = advance(g, { type: 'volley', wide: true, rail: -1 })
        break
      case 'gold':
        g = advance(g, { type: 'volley', wide: false, rail: 1, gold: 6 })
        break
      case 'reels':
        g = advance(g, g.spins ? { type: 'spin', hold: 4 } : { type: 'spin' })
        break
      case 'dynamite':
        g = advance(g, { type: 'pick', index: 8 - i })
        break
      case 'diamond':
        g = advance(g, { type: 'respin' })
        break
      case 'wheel':
        g = advance(g, { type: 'wheel' })
        break
      default:
        throw Error('Unexpected phase')
    }
  }
  return g
}

test('exchange every room over URL fragments, including linked routes', () => {
  const played = new Set<Mode>(),
    wedges = new Set<number>()
  let quiet = false
  for (let run = 0; run < 1000; run++) {
    let g = start(0xffffffff - run)
    for (let i = 0; i < 4; i++) {
      const shot = Math.floor(run / 10 ** i) % 10
      g = advance(g, { type: 'drop', lane: shot % 5, rail: shot >= 5 ? 1 : -1 })
    }
    for (const mode of unlocked(g.tags)) {
      if (played.has(mode) && mode !== 'wheel') continue
      const result = finish(advance(g, { type: 'choose', mode }), Number(quiet))
      const url = new URL('https://example.test/' + encode(result))
      assert.ok(url.hash.endsWith('z'))
      assert.throws(() => decode(url.hash.slice(0, -1)))
      const decoded = decode(url.hash)
      assert.deepEqual(decoded.events, result.events)
      assert.equal(decoded.mode, result.mode)
      assert.equal(decoded.setup + decoded.bonus, result.setup + result.bonus)
      assert.equal(replay(decoded).length, result.actions.length + 1)
      if (mode === 'getaway' && !quiet) quiet = true
      else played.add(mode)
      if (mode === 'wheel') wedges.add(result.wedge)
    }
    if (played.size === 6 && wedges.size === 8) break
  }
  assert.equal(played.size, 6)
  assert.equal(wedges.size, 8)
})
