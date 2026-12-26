import test from 'node:test'
import assert from 'node:assert/strict'
import * as bank from '../src/bank'
import type { Game } from '../src/rules'

const done = (seed: number, score: number, extra = {}) =>
  ({ seed, phase: 'done', practice: false, setup: 0, bonus: score, ...extra }) as Game

test('payout curves rise, start at zero and hit their printed points', () => {
  for (const t of bank.tables) {
    for (const [score, m] of t.pays) assert.equal(bank.multiplier(t, score), m)
    let last = 0
    for (let n = 0; n < 9000; n += 10) {
      const m = bank.multiplier(t, n)
      assert.ok(m >= last)
      last = m
    }
    assert.equal(bank.multiplier(t, bank.breakEven(t)), 1)
  }
  assert.equal(bank.tableFor(250).id, 'alley')
  assert.equal(bank.tableFor(500).id, 'floor')
  assert.equal(bank.tableFor(5000).id, 'roller')
  for (const t of bank.tables) {
    assert.equal(bank.multiplier(t, bank.breakEven(t)), 1)
    assert.equal(bank.multiplier(t, bank.doubles(t)), 2)
  }
})

test('a heist charges once, pays once and conserves every chip', () => {
  const b = bank.opening()
  assert.ok(bank.buyIn(b, 7))
  assert.equal(b.chips, 900)
  assert.equal(bank.buyIn(b, 7), false)
  assert.equal(bank.buyIn(b, 8), false, 'one heist at a time')
  assert.equal(bank.settle(b, done(8, 9000)), undefined, 'other boards never settle this one')
  assert.equal(bank.settle(b, done(7, 9000, { practice: true })), undefined)
  assert.equal(bank.settle(b, { ...done(7, 9000), phase: 'doors' } as Game), undefined)
  const r = bank.settle(b, done(7, 1650))!
  assert.deepEqual([r.paid, r.net, r.multiplier], [300, 200, 3])
  assert.equal(b.chips, 1200)
  assert.equal(bank.settle(b, done(7, 1650)), undefined)
  assert.equal(bank.playable(b, 7), false, 'a known vault is played for fun')
})

test('doubling costs one more buy-in, once, and doubles the payout', () => {
  const b = bank.opening()
  assert.equal(bank.raise(b), false)
  bank.buyIn(b, 1)
  assert.ok(bank.raise(b))
  assert.equal(bank.raise(b), false)
  assert.equal(b.chips, 800)
  const r = bank.settle(b, done(1, 750))!
  assert.deepEqual([r.risked, r.paid, r.net, b.chips], [200, 200, 0, 1000])
  assert.equal(b.won, 0, 'getting your money back is not a win')
  const poor = { ...bank.opening(), chips: 150 }
  bank.buyIn(poor, 2)
  assert.equal(bank.canRaise(poor), false)
})

test('ahead means chips won, whatever the rounding and the double say', () => {
  for (const stake of bank.stakes) {
    const wins = bank.winsAt(stake)
    for (const raised of [false, true]) {
      assert.equal(bank.ahead({ stake, raised }, bank.breakEven(bank.tableFor(stake))), false)
      assert.equal(bank.ahead({ stake, raised }, wins - 1), false)
      for (let score = wins; score < 9000; score += 7) assert.ok(bank.ahead({ stake, raised }, score))
    }
    // The printed "Win over" is never more than a few points away.
    assert.ok(wins - bank.breakEven(bank.tableFor(stake)) <= 7)
  }
})

test('nobody is ever stuck, and rich players cannot take the rescue', () => {
  const b = { ...bank.opening(), chips: 60, stake: 1000 }
  assert.equal(bank.nextStake(b), 50)
  bank.buyIn(b, 1)
  assert.equal(bank.topUp(b), false, 'not during a heist')
  bank.settle(b, done(1, 0))
  assert.equal(b.chips, 10)
  assert.ok(bank.topUp(b))
  assert.equal(b.chips, bank.rescue)
  assert.equal(bank.topUp(b), false)
})

test('stakes step within the balance', () => {
  const b = { ...bank.opening(), chips: 600, stake: 250 }
  assert.equal(bank.step(b, 1), 500)
  assert.equal(bank.step(b, 1), 500)
  for (let i = 0; i < 5; i++) bank.step(b, -1)
  assert.equal(bank.nextStake(b), 50)
})

test('daily gifts come once a day and forgive missed days', () => {
  const b = bank.opening()
  assert.ok(bank.claimDaily(b, '2026-12-24'))
  assert.equal(bank.claimDaily(b, '2026-12-24'), undefined)
  assert.equal(bank.claimDaily(b, '2026-12-23'), undefined, 'winding the clock back')
  assert.ok(bank.claimDaily(b, '2027-03-02'))
  assert.equal(bank.rung(b), 2)
  const crates = b.crates
  assert.ok(bank.claimDaily(b, '2027-03-03')!.crate)
  assert.equal(b.crates, crates + 1)
})

test('crates follow the printed odds and never waste a prize', () => {
  assert.equal(
    Object.values(bank.odds).reduce((a, b) => a + b),
    100,
  )
  const tally: Record<string, number> = {}
  for (let i = 0; i < 10000; i++) {
    const b = bank.opening()
    const p = bank.openCrate(b, i / 10000, ((i * 7919) % 10000) / 10000)!
    tally[p.rarity] = (tally[p.rarity] ?? 0) + 1
    assert.ok(p.ware ? b.owned.includes(p.ware.id) : p.chips > 0)
    assert.equal(b.crates, 0)
  }
  assert.deepEqual(tally, { common: 6000, rare: 2700, epic: 1000, legendary: 300 })
  const full = { ...bank.opening(), owned: bank.wares.map((w) => w.id), crates: 2 }
  assert.ok(bank.openCrate(full, 0.999, 0)!.chips > 0)
  assert.equal(bank.openCrate({ ...full, crates: 0 }), undefined)
})

test('three heists or one huge payout earn a crate', () => {
  const b = { ...bank.opening(), crates: 0 }
  for (let i = 0; i < 3; i++) {
    bank.buyIn(b, i)
    assert.equal(bank.settle(b, done(i, 1100))!.crate, i === 2)
  }
  assert.equal(b.crates, 1)
  bank.buyIn(b, 9)
  assert.ok(bank.settle(b, done(9, 3500))!.crate)
  assert.equal(b.crates, 2)
})

test('the Fence sells at fixed prices, once', () => {
  const b = { ...bank.opening(), chips: 3000 }
  assert.equal(bank.buy(b, 'finish-midas'), false)
  assert.ok(bank.buy(b, 'ball-brass'))
  assert.deepEqual([b.chips, b.ball], [500, 'ball-brass'])
  assert.equal(bank.buy(b, 'ball-brass'), false)
  assert.equal(bank.use(b, 'finish-midas'), false)
  assert.ok(bank.use(b, 'ball-chrome'))
})

test('party antes charge once, pay once and seat short stacks', () => {
  const b = { ...bank.opening(), chips: 80 }
  assert.equal(bank.ante(b, 'ROOM-1', 100), 80)
  assert.equal(bank.ante(b, 'ROOM-1', 100), 0)
  assert.equal(bank.collect(b, 'ROOM-1', 300), 280, 'the crew takes back its 20')
  assert.equal(bank.collect(b, 'ROOM-1', 300), 0)
  assert.equal(bank.collect(b, 'ROOM-2', 300), 0)
  assert.equal(b.chips, 280)
  // A cancelled big match hands back what went in, never more.
  assert.equal(bank.ante(b, 'ROOM-3', 10000), 280)
  assert.equal(bank.collect(b, 'ROOM-3', 10000), 280)
  assert.equal(bank.ante(b, 'ROOM-4', 100), 100)
  assert.equal(bank.collect(b, 'ROOM-4', 0), 0, 'a loss settles too')
  assert.equal(b.chips, 180)
})

test('damaged saves load safely and a save survives a round trip', () => {
  for (const raw of [null, '', '{', '[]', '7', '{"v":2}']) assert.deepEqual(bank.load(raw), bank.opening())
  const b = bank.load(
    '{"v":1,"chips":-5,"stake":3,"owned":["finish-midas","nope",4],"ball":"finish-midas","seen":[1,-1,"x"],"ride":{"seed":1,"stake":77},"antes":{"a":20,"b":"in","c":-4}}',
  )
  assert.deepEqual([b.chips, b.stake, b.ball, b.ride], [1000, 100, 'ball-chrome', null])
  assert.deepEqual([b.seen, b.antes], [[1], { a: 20 }])
  assert.ok(b.owned.includes('finish-midas') && !b.owned.includes('nope'))
  bank.buyIn(b, 5)
  assert.deepEqual(bank.load(bank.dump(b)), b)
})

test('balances print short and never round up', () => {
  assert.deepEqual([999, 12450, 99999, 100000, 1999999, 3100000].map(bank.chips), [
    '999',
    '12,450',
    '99,999',
    '100K',
    '1.99M',
    '3.10M',
  ])
})
