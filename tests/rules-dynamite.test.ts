import test from 'node:test'
import assert from 'node:assert/strict'
import {
  beside,
  boom,
  cash,
  chamber,
  detonator,
  fuseLength,
  haul,
  keg,
  tray,
  tunnels,
} from '../src/games/dynamite'
import { advance, atTunnels, charges, start, type Game } from '../src/rules'

const pick = (g: Game, index: number) => advance(g, { type: 'pick', index })
const crack = (seed: number, order = [0, 1, 2, 3, 4, 5, 6, 7, 8]) => {
  let g = start(seed, 'dynamite')
  for (const i of order) if (!atTunnels(g) && !g.safes[i]) g = pick(g, i)
  return g
}

test('safes shuffle once and kegs take their neighbours with them', () => {
  assert.deepEqual(tray(123, 'dynamite'), tray(123, 'dynamite'))
  assert.notDeepEqual(tray(123, 'wheel'), tray(123, 'dynamite'))
  assert.deepEqual(beside(4), [1, 5, 7, 3])
  assert.deepEqual(beside(0), [1, 3])
  for (let seed = 0; seed < 40; seed++) {
    const tiles = tray(seed, 'dynamite')
    const at = tiles.indexOf(keg)
    const g = pick(start(seed, 'dynamite'), at)
    assert.deepEqual(
      g.safes,
      tiles.map((v, i) => (i === at || beside(at).includes(i) ? v : 0)),
    )
    assert.equal(g.bonus, cash(g.safes))
    assert.equal(charges(g), 2)
  }
})

test('three charges bring the wall down, then each room keeps its promise', () => {
  const fuses = new Set<number>()
  for (let seed = 0; seed < 150; seed++) {
    const g = crack(seed)
    assert.ok(atTunnels(g) && g.phase === 'dynamite')
    assert.throws(() => pick(g, g.safes.indexOf(0)))
    assert.throws(() => advance(g, { type: 'tunnel', room: 3 }))
    assert.throws(() => advance(start(seed, 'dynamite'), { type: 'tunnel', room: 0 }))
    for (let room = 0; room < 3; room++) {
      let t = advance(g, { type: 'tunnel', room })
      assert.deepEqual(t.safes, g.safes, 'rubble stays')
      assert.equal(t.bonus, g.bonus)
      assert.throws(() => advance(t, { type: 'tunnel', room }))
      assert.throws(() => pick(t, 6))
      assert.deepEqual([...chamber(seed, room)].sort(), [...tunnels[room].tiles].sort())
      for (let i = 0; i < tunnels[room].charges; i++) {
        const before = t
        t = pick(t, i)
        if (t.phase !== 'done') assert.throws(() => pick(t, i))
        assert.ok(t.bonus > before.bonus)
      }
      assert.equal(t.phase, 'done')
      assert.equal(t.bonus, haul(t.safes, t.chamber))
      if (tunnels[room].id === 'powder') {
        const open = t.chamber.filter(Boolean).length
        assert.equal(open, fuseLength(seed))
        fuses.add(open)
      }
    }
  }
  assert.deepEqual([...fuses].sort(), [2, 3, 4, 5, 6])
})

test('the detonator triples the whole haul in either order', () => {
  const seed = 9
  const at = chamber(seed, 1).indexOf(detonator)
  const other = (at + 1) % 6
  const gems = advance(crack(seed), { type: 'tunnel', room: 1 })
  const first = pick(pick(gems, at), other),
    last = pick(pick(gems, other), at)
  assert.equal(first.bonus, last.bonus)
  assert.equal(first.bonus, boom * (gems.bonus + chamber(seed, 1)[other]))
})
