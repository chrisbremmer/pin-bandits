import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics } from '../src/physics'
import { advance, start, unlocked, type Game } from '../src/rules'

before(initPhysics)

function receipt(g: Game) {
  assert.equal(g.phase, 'done')
  assert.throws(() => advance(g, g.actions.at(-1)!))
  assert.equal(
    g.setup + g.bonus,
    g.events.reduce((s, e) => s + e.points, 0),
  )
  assert.equal(new Set(g.events.map((e) => e.id)).size, g.events.length)
}

test('setup waits for four balls and locks out unavailable choices', () => {
  let g = start(42)
  assert.throws(() => advance(g, { type: 'choose', mode: 'getaway' }))
  for (let i = 0; i < 4; i++) {
    assert.equal(g.phase, 'setup')
    g = advance(g, { type: 'drop', lane: 0, rail: 1 })
  }
  assert.equal(g.phase, 'doors')
  if (!unlocked(g.tags).includes('reels')) assert.throws(() => advance(g, { type: 'choose', mode: 'reels' }))
  const choice = advance(g, { type: 'choose', mode: 'getaway' })
  receipt(advance(choice, { type: 'volley', rail: 1, wide: true }))
  let quiet = advance(choice, { type: 'quiet' })
  assert.throws(() => advance(quiet, { type: 'volley', rail: 1, wide: false }))
  for (let i = 0; i < 3; i++) quiet = advance(quiet, { type: 'drop', lane: i, rail: -1 })
  receipt(quiet)
})

test('Motherlode forces wild spin, gild and one volley', () => {
  const initial = start(5, 'motherlode')
  const gold = advance(initial, { type: 'spin' })
  assert.ok(gold.reels.every((row) => row[2] === 'W'))
  assert.equal(gold.phase, 'gold')
  assert.throws(() => advance(gold, { type: 'volley', wide: true, rail: 1 }))
  assert.throws(() => advance(gold, { type: 'quiet' }))
  const volley = advance(gold, { type: 'volley', wide: true, rail: 1, gold: 3 })
  assert.equal(volley.paths.length, 3)
  receipt(volley)
})

test('wheel caps child games and awards once', () => {
  const seen = new Set<number>()
  for (let seed = 0; seed < 100; seed++) {
    let g = advance(start(seed, 'wheel'), { type: 'wheel' })
    seen.add(g.wedge)
    assert.throws(() => advance(g, { type: 'wheel' }))
    if (g.phase === 'reels') {
      assert.throws(() => advance(g, { type: 'spin', hold: 1 }))
      g = advance(g, { type: 'spin' })
      assert.equal(g.extra, false)
    }
    if (g.phase === 'dynamite') {
      g = advance(g, { type: 'pick', index: 2 })
      assert.throws(() => advance(g, { type: 'pick', index: 2 }))
      g = advance(g, { type: 'pick', index: 4 })
    }
    receipt(g)
  }
  assert.equal(seen.size, 8)
})

test('all single-room games terminate within hard limits', () => {
  let sawExtra = false
  for (let seed = 0; seed < 128; seed++) {
    let g = start(seed, 'reels')
    assert.throws(() => advance(g, { type: 'spin', hold: 2 }))
    for (let i = 0; i < 4 && g.phase !== 'done'; i++) g = advance(g, { type: 'spin', hold: i - 1 })
    sawExtra ||= g.extra
    assert.equal(g.spins, g.extra ? 4 : 3)
    receipt(g)
    g = start(seed, 'dynamite')
    for (let i = 0; i < 3; i++) g = advance(g, { type: 'pick', index: i })
    receipt(g)
    g = start(seed, 'diamond')
    for (let i = 0; i < 6 && g.phase !== 'done'; i++) g = advance(g, { type: 'respin' })
    receipt(g)
  }
  assert.ok(sawExtra)
})
