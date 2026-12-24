import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics } from '../src/physics'
import { advance, helpText, physical, start, titles, unlocked, volleyLanes, type Game } from '../src/rules'
import { gildPay } from '../src/games/gild'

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

test('Motherlode runs three acts and pays every ball in the gilded cup', () => {
  let several = false
  for (let seed = 0; seed < 30; seed++) {
    const opening = start(seed, 'motherlode')
    const poured = advance(opening, { type: 'spin' })
    assert.equal(poured.phase, 'gild')
    assert.throws(() => advance(poured, { type: 'volley', wide: true, rail: 1 }))
    assert.throws(() => advance(poured, { type: 'gild', cup: 7 }))
    assert.throws(() => advance(opening, { type: 'gild', cup: 1 }))
    for (let cup = 0; cup < 7; cup++) {
      const gold = advance(poured, { type: 'gild', cup })
      assert.equal(gold.phase, 'gold')
      assert.equal(gold.gold, cup)
      assert.equal(gold.bonus, poured.bonus)
      assert.throws(() => advance(gold, { type: 'quiet' }))
      assert.throws(() => advance(gold, { type: 'gild', cup }))
      assert.throws(() => advance(gold, { type: 'volley', wide: true, rail: 1, gold: (cup + 1) % 7 }))
      const end = advance(gold, { type: 'volley', wide: true, rail: 1 })
      assert.equal(end.paths.length, 5)
      const landed = end.paths.filter((p) => p.cup === cup).length
      several ||= landed > 1
      assert.equal(end.events.find((e) => e.label === 'Golden cup')?.points ?? 0, landed * gildPay[cup])
      receipt(end)
    }
  }
  assert.ok(several)
})

test('volley lanes and pegboard phases have one source', () => {
  assert.deepEqual(volleyLanes('gold', false), [0, 1, 2, 3, 4])
  assert.deepEqual(volleyLanes('getaway', true), [0, 2, 4])
  assert.deepEqual(volleyLanes('getaway', false), [1, 2, 3])
  assert.deepEqual(volleyLanes('gild', true), [])
  for (const phase of ['setup', 'quiet', 'getaway', 'gold'] as const) assert.ok(physical({ phase }))
  for (const phase of ['reels', 'gild', 'chase', 'doors', 'done'] as const) assert.ok(!physical({ phase }))
})

test('Big Score child rooms are capped and pay on top', () => {
  const seen = new Set<string>()
  for (let seed = 0; seed < 100; seed++) {
    let g = advance(start(seed, 'wheel'), { type: 'wheel' })
    const child = g.phase
    seen.add(child)
    if (child === 'reels') {
      assert.throws(() => advance(g, { type: 'spin', hold: 1 }))
      g = advance(g, { type: 'spin' })
      assert.equal(g.extra, 0)
    } else if (child === 'dynamite') {
      g = advance(g, { type: 'pick', index: 2 })
      const next = g.safes.indexOf(0)
      g = advance(g, { type: 'pick', index: next })
      assert.throws(() => advance(g, { type: 'tunnel', room: 0 }))
    }
    while (g.phase === 'wheel') g = advance(g, { type: 'wheel' })
    receipt(g)
  }
  assert.deepEqual([...seen].sort(), ['done', 'dynamite', 'reels', 'wheel'])
})

test('the guide covers every route and quotes the live tables', () => {
  assert.deepEqual(Object.keys(helpText).sort(), [...Object.keys(titles), 'chase', 'quiet'].sort())
  for (const help of Object.values(helpText)) {
    assert.ok(help.key && help.text && help.lines.length >= 3)
    assert.ok(help.lines.every(([a, b]) => a && b && !/undefined|NaN/.test(a + b)))
  }
})
