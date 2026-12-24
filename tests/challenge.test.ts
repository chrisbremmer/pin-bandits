import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics } from '../src/physics'
import {
  advance,
  atTunnels,
  start,
  unlocked,
  volleyLanes,
  type Action,
  type Game,
  type Mode,
} from '../src/rules'
import { draw } from '../src/games/setup'
import { rings } from '../src/games/wheel'
import { encode, decode, maxHash, replay, version } from '../src/challenge'

before(initPhysics)

test('reject truncated, impossible, trailing and obsolete challenges', () => {
  for (const hash of [
    '#pb0.1.0000ak',
    '#pb3.1.a0000k',
    '#pb3.1.0000akk',
    '#pb3.1.0000a',
    '#pb3.01.0000ak',
    '#pb3.zzzzzzz.0000ak',
    '#pb3.1.0000a!',
    '#pb3.1.0000a!~',
    '#pb3.1.0000aL',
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

test('1.0 links say why they no longer open', () => {
  assert.equal(version, 'pb3')
  assert.throws(() => decode('#pb2.0.2363akz'), /older version/)
  assert.throws(() => decode('#pb9.0.2363akz'), /Update the game/)
})

test('the published fixture still decodes to four drops and a volley', () => {
  const g = decode('#pb3.0.2363akz')
  assert.deepEqual(
    g.actions.map((a) => a.type),
    ['drop', 'drop', 'drop', 'drop', 'choose', 'volley'],
  )
  assert.equal(encode(g), '#pb3.0.2363akz')
})

/** Every legal input at this checkpoint. */
function options(g: Game): Action[] {
  const n = (size: number) => Array.from({ length: size }, (_, i) => i)
  const rails = [-1, 1]
  switch (g.phase) {
    case 'setup':
      return n(5).flatMap((lane) =>
        rails.flatMap((rail) => [-1, 0, 1].map((nudge): Action => ({ type: 'drop', lane, rail, nudge }))),
      )
    case 'quiet':
      return n(5).flatMap((lane) => rails.map((rail): Action => ({ type: 'drop', lane, rail })))
    case 'doors':
      return unlocked(g.tags).map((mode) => ({ type: 'choose', mode }))
    case 'getaway':
    case 'gold': {
      const volleys = [false, true].flatMap((wide) =>
        rails.map((rail): Action => ({ type: 'volley', wide, rail })),
      )
      assert.equal(volleyLanes(g.phase, true).length, g.phase === 'gold' ? 5 : 3)
      return g.phase === 'gold' ? volleys : [...volleys, { type: 'quiet' }, { type: 'chase' }]
    }
    case 'chase':
      return n(3).map((lane) => ({ type: 'steer', lane }))
    case 'reels':
      return g.spins && g.mode === 'reels'
        ? [{ type: 'spin' }, ...n(5).map((hold): Action => ({ type: 'spin', hold }))]
        : [{ type: 'spin' }]
    case 'dynamite':
      if (atTunnels(g)) return n(3).map((room) => ({ type: 'tunnel', room }))
      return (g.tunnel < 0 ? g.safes : g.chamber).flatMap((v, index) => (v ? [] : [{ type: 'pick', index }]))
    case 'diamond':
      return g.offer.length ? g.offer.map((tool) => ({ type: 'upgrade', tool })) : [{ type: 'respin' }]
    case 'wheel':
      return [{ type: 'wheel' }]
    case 'gild':
      return n(7).map((cup) => ({ type: 'gild', cup }))
    case 'done':
      return []
  }
}
const name = (a: Action) => Object.values(a).join('/')

test('every input in every room survives a URL and stays inside the party limits', () => {
  const played = new Set<Mode>(),
    inputs = new Set<string>(),
    depth = new Set<number>()
  let longest = 0,
    widest = 0
  for (let run = 0; run < 2500; run++) {
    // Six boards keep the physics cache warm. The last seed is the largest.
    let g = start(0xffffffff - 30 * run - (run % 6))
    for (let turn = 0; g.phase !== 'done'; turn++) {
      assert.ok(turn < 48)
      const legal = options(g)
      // Visit unseen inputs first so rare branches are always covered.
      const unseen = legal.filter((a) => !inputs.has(name(a)))
      const from = unseen.length && g.phase !== 'setup' ? unseen : legal
      const a = from[draw(run, 'walk', turn, 0, from.length)]
      inputs.add(name(a))
      g = advance(g, a)
    }
    const url = new URL('https://example.test/' + encode(g))
    assert.ok(url.hash.endsWith('z') && url.hash.length <= maxHash)
    const decoded = decode(url.hash)
    assert.deepEqual(decoded.events, g.events)
    assert.equal(decoded.setup + decoded.bonus, g.setup + g.bonus)
    if (run < 60) {
      assert.throws(() => decode(url.hash.slice(0, -1)))
      assert.throws(() => decode(url.hash.slice(0, -2) + 'z'))
      assert.equal(replay(decoded).length, g.actions.length + 1)
    }
    longest = Math.max(longest, g.actions.length)
    widest = Math.max(widest, url.hash.length)
    played.add(g.mode!)
    if (g.mode === 'wheel') depth.add(g.rings.length)
  }
  assert.equal(played.size, 6)
  assert.equal(depth.size, rings.length)
  for (const prefix of ['drop', 'choose', 'volley', 'steer', 'spin', 'pick', 'tunnel', 'upgrade', 'gild'])
    assert.ok([...inputs].some((s) => s.startsWith(prefix)))
  const total = (type: string) => [...inputs].filter((s) => s.startsWith(type + '/')).length
  assert.deepEqual(['steer', 'tunnel', 'upgrade', 'gild', 'pick'].map(total), [3, 3, 4, 7, 9])
  assert.ok(longest <= 20, 'longest run ' + longest)
  assert.ok(widest <= 48, 'longest hash ' + widest)
})
