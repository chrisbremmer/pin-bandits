import test from 'node:test'
import assert from 'node:assert/strict'
import * as d from '../src/games/diamond'
import { advance, start } from '../src/rules'

test('upgrades wait at the start, five and nine diamonds, once each', () => {
  const fresh = d.emptyTray()
  assert.deepEqual(d.offers(fresh), [0, 1, 2])
  const wings = d.upgrade(fresh, 0)
  assert.deepEqual(d.offers(wings), [])
  const five = { ...wings, diamonds: wings.diamonds.map((n, i) => (i < 5 || n ? 20 : 0)) }
  assert.deepEqual(d.offers(five), [1, 2, 3])
  const cut = d.upgrade(five, 1)
  assert.deepEqual(
    cut.diamonds,
    five.diamonds.map((n) => (n ? n + d.cutBonus : 0)),
  )
  assert.deepEqual(d.offers(cut), [])
  const nine = { ...cut, diamonds: cut.diamonds.map((n, i) => (i < 9 ? n || 20 : n)) }
  assert.deepEqual(d.offers(nine), [2, 3])
  assert.deepEqual(d.offers(d.upgrade(nine, 3)), [])
  const g = start(3, 'diamond')
  assert.throws(() => advance(g, { type: 'respin' }), 'the first upgrade comes first')
  assert.throws(() => advance(g, { type: 'upgrade', tool: 3 }))
  assert.throws(() => advance(advance(g, { type: 'upgrade', tool: 0 }), { type: 'upgrade', tool: 1 }))
})

test('wings open six sockets and nothing lands behind a closed one', () => {
  for (let seed = 0; seed < 300; seed++) {
    let closed = d.emptyTray(),
      open = d.upgrade(d.emptyTray(), 0)
    for (let i = 0; i < d.maxRespins; i++) {
      closed = d.respin(seed, closed).tray
      open = d.respin(seed, open).tray
    }
    assert.ok(closed.diamonds.every((n, i) => !n || !d.wing(i)))
    // The same draw decides a shared socket with or without wings.
    closed.diamonds.forEach((n, i) => n && !closed.sweepers.length && assert.ok(open.diamonds[i]))
  }
})

test('collectors copy the tray, nothing is removed and misses count down', () => {
  let swept = 0,
    missed = 0
  for (let seed = 0; seed < 300; seed++) {
    const tray = { ...d.emptyTray(), magpie: true }
    const r = d.respin(seed, tray)
    if (!r.landed.length) {
      assert.equal(r.tray.left, d.lives - 1)
      assert.ok(r.tray.magpie, 'the magpie waits for a diamond')
      missed++
      continue
    }
    assert.equal(r.tray.left, d.lives)
    assert.equal(r.tray.magpie, false)
    assert.equal(r.tray.sweepers[0], r.landed[0].index)
    if (r.landed.length === 1) {
      assert.equal(r.landed[0].sweep, d.worth(tray))
      assert.equal(d.worth(r.tray), 2 * d.worth(tray) + r.landed[0].value)
      swept++
    }
    tray.diamonds.forEach((n, i) => assert.ok(r.tray.diamonds[i] >= n))
  }
  assert.ok(swept && missed)
})

test('a full tray ends the game at once with its bonus and the cap always holds', () => {
  const near = { ...d.emptyTray(), tools: [2], left: 1, respins: d.maxRespins - 1 }
  near.diamonds = near.diamonds.map((_, i) => (d.wing(i) || i === 6 ? 0 : 20))
  let full = false,
    short = false
  for (let seed = 0; seed < 200; seed++) {
    const r = d.respin(seed, near)
    assert.ok(r.done)
    assert.equal(r.points, d.worth(r.tray) + (r.full ? d.fullBonus[0] : 0))
    full ||= r.full
    short ||= !r.full
  }
  assert.ok(full && short)
  for (let seed = 0; seed < 300; seed++) {
    let g = start(seed, 'diamond')
    while (g.phase !== 'done') {
      const before = g
      g = advance(
        g,
        g.offer.length ? { type: 'upgrade', tool: g.offer[seed % g.offer.length] } : { type: 'respin' },
      )
      assert.ok(d.worth(g.tray) >= d.worth(before.tray))
      assert.ok(g.actions.length <= d.maxRespins + d.milestones.length)
    }
    assert.ok(g.tray.respins <= d.maxRespins)
  }
})
