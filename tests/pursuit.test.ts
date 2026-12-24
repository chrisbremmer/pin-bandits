import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { drive, escapePay, forks, maxGap, startGap, traffic, type Chase } from '../src/games/chase'
import { decode, encode, replay } from '../src/challenge'
import { advance, type Game } from '../src/rules'
import { initPhysics } from '../src/physics'

before(initPhysics)
const fixture = '#pb3.0.2363akz'

test('each fork offers one road of each style and each road leads somewhere else', () => {
  for (let seed = 0; seed < 60; seed++) {
    const { district, roads } = traffic(seed, [])
    assert.deepEqual(roads.map((r) => r.style).sort(), ['cruise', 'squeeze', 'stunt'])
    assert.equal(new Set(roads.map((r) => r.next)).size, 3)
    assert.ok(district >= 0 && district < 3)
    roads.forEach((road, lane) => assert.equal(traffic(seed, [lane]).district, road.next))
    assert.ok(traffic(seed, [0, 1]).roads.every((r) => r.next === -1))
  }
})

test('turbo cannot crash, crashes only cost distance and odds match the sign', () => {
  const crashes = { cruise: 0, squeeze: 0, stunt: 0 },
    n = 4000
  for (let seed = 0; seed < n; seed++) {
    const at: Chase = { route: [], turbo: false, gap: startGap }
    traffic(seed, []).roads.forEach((road, lane) => {
      const plain = drive(seed, at, lane),
        boosted = drive(seed, { ...at, turbo: true }, lane)
      crashes[road.style] += Number(plain.crash)
      assert.equal(plain.points, plain.crash ? 0 : road.points)
      assert.equal(plain.state.gap, startGap - Number(plain.crash))
      assert.equal(plain.state.turbo, road.style === 'cruise')
      assert.equal(boosted.crash, false)
      assert.equal(boosted.points, road.points)
      assert.equal(boosted.state.gap, startGap + 1)
    })
  }
  assert.equal(crashes.cruise, 0)
  assert.ok(Math.abs(crashes.squeeze / n - 0.25) < 0.03)
  assert.ok(Math.abs(crashes.stunt / n - 0.5) < 0.03)
})

test('every route ends within three forks, by escape or with the loot kept', () => {
  const g = decode(fixture)
  const door = advance(replay(g).at(-2)!, { type: 'chase' })
  assert.throws(() => advance(door, { type: 'steer', lane: 3 }))
  assert.throws(() => advance(door, { type: 'volley', wide: true, rail: 1 }))
  const walk = (at: Game) => {
    if (at.phase === 'done') {
      assert.ok(at.chase.route.length <= forks && at.chase.gap <= maxGap)
      const escape = at.events.find((e) => e.label === 'Clean escape')?.points ?? 0
      assert.equal(escape, Math.max(0, at.chase.gap) * escapePay)
      assert.ok(at.chase.gap > 0 || at.actions.at(-1)!.type === 'steer')
      assert.throws(() => advance(at, { type: 'steer', lane: 0 }))
      const code = encode(at)
      assert.deepEqual(decode(code).events, at.events)
      return
    }
    for (let lane = 0; lane < 3; lane++) {
      const next = advance(at, { type: 'steer', lane })
      assert.ok(next.bonus >= at.bonus)
      walk(next)
    }
  }
  walk(door)
  // A patrol car that catches you ends the chase and takes nothing.
  let caught = false
  for (let seed = 0; seed < 200 && !caught; seed++)
    for (let a = 0; a < 3; a++)
      for (let b = 0; b < 3; b++) {
        const one = drive(seed, { route: [], turbo: false, gap: startGap }, a)
        const two = drive(seed, one.state, b)
        if (!two.caught) continue
        caught = true
        assert.ok(two.done && one.crash && two.crash)
        assert.equal(two.escape, 0)
      }
  assert.ok(caught)
})

test('nudges stay in the action log', () => {
  for (const d of ['!5', '!f']) {
    const url = '#pb3.0.' + d + '363akz'
    assert.equal(encode(decode(url)), url)
  }
})
