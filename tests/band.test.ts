import test from 'node:test'
import assert from 'node:assert/strict'
import { band, chutes, out, raised } from '../src/games/band'
import { after, awake, lost } from '../src/games/hints'
import { gadget, gadgets, kitPays, markPay, type Heist, type Thumb } from '../src/games/kit'
import { allows, type Twist } from '../src/games/twist'

// What the plate says of the kit before a ball is let go. Every line is held to what the rules
// would pay: this ball, and the one after it.
const lanes = [0, 1, 2, 3, 4]
const plain = (html: string) => html.replace(/<.*?>/g, '')
/** A vault with this kit after these balls, with a watchman at one of the chutes or nobody. */
const table = (kit: string[], past: Thumb[], watch?: number): Heist => ({
  phase: 'setup',
  setup: 0,
  tags: [],
  nudged: past.filter((d) => d.nudge).length,
  chutes: past.map((d) => d.lane),
  landed: past.map(() => 0),
  actions: past.map((d) => ({ type: 'drop', ...d })),
  twist: { id: 'bench', name: 'A Bench', blurb: 'A bench.', kit, watch } as Twist,
})
const sum = (all: number[]) => all.reduce((a, b) => a + b, 0)
/** Every kit of one gadget and a good many of two to four, on vaults that have gone all sorts of ways. */
function* balls(): Generator<{ g: Heist; set: Thumb; says: string; kit: string[] }> {
  let seed = 11
  const one = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const kits = [
    ...gadgets.map((card) => [card.id]),
    ...Array.from({ length: 220 }, () => [
      ...new Set(Array.from({ length: 2 + one(3) }, () => gadgets[one(gadgets.length)].id)),
    ]),
  ]
  for (const kit of kits)
    for (let turn = 0; turn < 60; turn++) {
      const watch = [undefined, ...lanes][one(6)],
        open = lanes.filter((lane) => lane !== watch),
        ball = (): Thumb => ({ lane: open[one(open.length)], rail: one(2) * 2 - 1, nudge: 0 })
      const past = Array.from({ length: turn % 4 }, () => ({ ...ball(), nudge: [0, 0, -1, 1][one(4)] })),
        g = table(kit, past, watch),
        set = ball()
      yield { g, set, kit, says: plain(band(g, set)) }
    }
}
/** The chutes a line names after a word: "chute 1 or 5" is 0 and 4. */
const named = (says: string, before: RegExp) =>
  (says.match(new RegExp(before.source + ' ([\\d, or]+) wakes'))?.[1].match(/\d/g) ?? []).map(
    (c) => Number(c) - 1,
  )

test('the plate says that a ball wakes the kit exactly when it does, and what the marks pay then', () => {
  let lit = 0
  for (const { g, set, says, kit } of balls()) {
    const more = sum(kitPays(g, set))
    assert.equal(/ awake: /.test(says), more > 0, says)
    if (!more) {
      // Nothing that this ball cannot bring has a price on it.
      assert.doesNotMatch(says, /pays? .*\d{2}/, says)
      continue
    }
    lit++
    const [symbol, cup] = says
      .match(/pay ([\d,]+) and ([\d,]+) now\.$/)!
      .slice(1)
      .map((n) => Number(n.replace(',', '')))
    assert.deepEqual([symbol, cup], [markPay.symbol + more, markPay.cup + more], says)
    assert.equal(band(g, set), raised(kit, kitPays(g, set)))
  }
  assert.ok(lit > 1500, lit + '')
})

test('what the plate says would wake a gadget does, on this ball or on the next one', () => {
  const shapes = new Set<string>()
  for (const { g, set, says } of balls()) {
    const wakes = (on: Heist, lane: number, nudge = 0) =>
      allows(on, lane, nudge) && sum(kitPays(on, { ...set, lane, nudge })) > 0
    const here = named(says, /Chute/),
      then = named(says, /Then chute/)
    if (/asleep here/i.test(says)) {
      shapes.add('here')
      assert.ok(here.length && here.every((lane) => wakes(g, lane)), says)
    }
    if (/Then chute/.test(says)) {
      shapes.add('then')
      // It could not be woken from any chute now, and is from these once this ball has gone.
      assert.ok(!lanes.some((lane) => wakes(g, lane)), says)
      assert.ok(then.length && then.every((lane) => wakes(after(g, set), lane)), says)
    }
    const way = says.match(/until you nudge (left|right|this ball)/)?.[1]
    if (way) {
      shapes.add(way)
      for (const nudge of way === 'left' ? [-1] : way === 'right' ? [1] : [-1, 1])
        assert.ok(wakes(g, set.lane, nudge), says)
    }
    const from = says.match(/^(?:You are at|After) chute (\d)/)?.[1]
    if (from) {
      shapes.add(says.slice(0, 5))
      assert.equal(Number(from), set.lane + 1)
      const next = (lane: number) => lanes.some((to) => wakes(after(g, { ...set, lane }), to))
      assert.ok(!next(set.lane), says)
      assert.ok(
        lanes.some((lane) => allows(g, lane, 0) && next(lane)),
        says,
      )
    }
    if (/ is lost if /.test(says)) {
      shapes.add('lost')
      assert.ok(
        lost(g, set).some((card) => says.startsWith(card.name + ' is lost')),
        says,
      )
    }
    if (/can(not)? pay on this vault|is shut on this deal/.test(says)) {
      shapes.add('out')
      assert.deepEqual(awake(g), [], says)
    } else assert.ok(awake(g).length, says)
  }
  assert.deepEqual(
    [...shapes].sort(),
    ['After', 'You a', 'here', 'left', 'lost', 'out', 'right', 'then', 'this ball'].sort(),
  )
})

test('somebody who stands at the chute of their gadget already is told to throw from another first', () => {
  const bob = (past: number[], lane: number, watch?: number) =>
    plain(
      band(
        table(
          ['plumb-bob'],
          past.map((lane) => ({ lane, rail: 1, nudge: 0 })),
          watch,
        ),
        { lane, rail: 1, nudge: 0 },
      ),
    )
  const already = 'You are at chute 3 already. Throw this one from another first.'
  assert.equal(bob([], 2), already)
  assert.equal(bob([2], 2), already)
  assert.equal(bob([], 1), 'Plumb Bob: asleep on ball 1. Then chute 3 wakes it.')
  assert.equal(bob([1], 1), 'Plumb Bob: asleep here. Chute 3 wakes it.')
  assert.equal(bob([1], 2), 'Plumb Bob awake: the marks pay 650 and 700 now.')
  // The watchman at its chute puts it to sleep for the whole deal, and that is what it says.
  for (const lane of [0, 1, 3, 4])
    assert.equal(bob([], lane, 2), 'Chute 3 is shut on this deal. Plumb Bob sleeps.')
  assert.equal(out(gadget('plumb-bob')!, table(['plumb-bob'], [], 2)), 'Chute 3 is shut on this deal.')
  // One that goes by two chutes still has the other.
  assert.deepEqual(chutes(gadget('pair-of-gloves')!), [0, 4])
  assert.equal(
    plain(band(table(['pair-of-gloves'], [], 0), { lane: 1, rail: 1, nudge: 0 })),
    'Pair of Gloves: asleep on ball 1. Then chute 5 wakes it.',
  )
})

test('the two that wait for the last ball say what to keep to until then', () => {
  const says = (id: string, past: Thumb[], set: Thumb) => plain(band(table([id], past), set))
  const ball = (lane: number, nudge = 0): Thumb => ({ lane, rail: 1, nudge })
  assert.equal(
    says('rubber-mallet', [ball(0)], ball(1)),
    'Rubber Mallet: waits for the last ball. Nudge one ball in all.',
  )
  assert.equal(
    says('rubber-mallet', [ball(0), ball(1, 1)], ball(2)),
    'Rubber Mallet: waits for the last ball. No more nudges now.',
  )
  assert.equal(
    says('rubber-mallet', [ball(0, 1), ball(1, 1)], ball(2)),
    'Rubber Mallet cannot pay on this vault any more.',
  )
  assert.equal(
    says('rubber-mallet', [ball(0), ball(1), ball(2)], ball(2)),
    'Rubber Mallet: asleep until you nudge this ball.',
  )
  assert.equal(
    says('floor-plan', [ball(0)], ball(1)),
    'Floor Plan: waits for the last ball. A new chute every time.',
  )
  assert.equal(says('floor-plan', [ball(0)], ball(0)), 'Floor Plan is lost if this one goes down chute 1.')
})

test('no line is longer than a phone has room for', () => {
  let longest = ''
  for (const { says } of balls()) if (says.length > longest.length) longest = says
  assert.ok(longest.length <= 62, longest)
})
