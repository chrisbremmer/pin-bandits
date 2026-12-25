import test from 'node:test'
import assert from 'node:assert/strict'
import { deflectors, gateY, lanes, radius, schedules } from '../src/physics'
import { fit } from '../src/tricks'
import { arrowSpots, chuteSlips, cupTag, nudgeSlips, type Slip, type Spot } from '../src/slips'

/** Everything a slip must stay off, as boxes in board units, with their outlines. */
interface Box {
  what: string
  left: number
  right: number
  top: number
  bottom: number
}
const round = (what: string, { x, y }: Spot, r: number): Box => ({
  what,
  left: x - r,
  right: x + r,
  top: y - r,
  bottom: y + r,
})
const paper = (what: string, { x, y, w, h }: Spot & { w: number; h: number }): Box => ({
  what,
  left: x - w / 2 - 1.5,
  right: x + w / 2 + 1.5,
  top: y - h / 2 - 1.5,
  bottom: y + h / 2 + 1.5,
})
const slip = (s: Slip) => paper(`the slip ${s.text} at ${s.x}, ${s.y}`, s)
const clear = (a: Box, b: Box, where: string) =>
  assert.ok(
    a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
    `${where}: ${a.what} covers ${b.what}`,
  )
/** A mark as src/board.ts chalks it: the ring at its widest, and the tag over it. */
const ringed = (at: Spot) => [
  round('the ring', at, 28),
  paper('the tag over the ring', { x: at.x, y: at.y - 60, w: 78, h: 32 }),
]
const framed = (cup: number, doubled = false) => [
  paper('the frame', { x: ((cup + 0.5) * 600) / 7, y: 689.5, w: 82, h: 55 }),
  paper('the tag over the frame', { ...cupTag(cup, doubled), w: 78, h: 32 }),
]
/** As full as a board gets: every chute pays, and a nudge costs one way and pays
 * the other. No four gadgets pay more than the highest of these on one drop. */
const full = { chutes: [280, 1460, 70, 100, 280], nudge: [-980, 960] }

test('on all five locations the slips stay off the ball, the gold pins, the marks and each other', () => {
  for (const nudge of [full.nudge, [...full.nudge].reverse()])
    for (let chosen = 0; chosen < lanes.length; chosen++) {
      const top = chuteSlips(full, chosen).map(slip),
        walls = nudgeSlips({ ...full, nudge }).map(slip)
      assert.deepEqual([top.length, walls.length], [5, 2])
      const pins = schedules
        .flat()
        .flatMap((delta) => deflectors(delta).map((pin) => round('a gold pin', pin, 9.5)))
      const always = [
        round('the ball', { x: lanes[chosen], y: 46 }, radius),
        ...pins,
        // Over the neon marker as well.
        ...[0, 1, 2, 3, 4, 5, 6].flatMap((cup) => [...framed(cup), ...framed(cup, true)]),
      ]
      for (const s of [...top, ...walls]) {
        assert.ok(s.left >= 0 && s.right <= 600, s.what + ' is on the glass')
        for (const other of always) clear(s, other, `chute ${chosen + 1}`)
        for (const other of [...top, ...walls]) if (other !== s) clear(s, other, `chute ${chosen + 1}`)
      }
      for (let venue = 0; venue < 5; venue++)
        for (let step = 0; step < 4; step++)
          for (const pin of fit(venue, step).filter((p) => p.id >= 0))
            for (const mark of ringed(pin))
              for (const s of [...top, ...walls]) clear(s, mark, `location ${venue + 1}`)
    }
})

test('over the arrows a nudge’s slips stay off the ball and off the mark it is aimed at', () => {
  let over = 0,
    wall = 0
  for (let venue = 0; venue < 5; venue++)
    for (const pin of fit(venue, 0).filter((p) => p.id >= 0))
      for (let y = 60; y <= gateY; y += 5)
        for (let x = radius; x <= 600 - radius; x += 11) {
          const spots = arrowSpots({ x, y })
          const slips = nudgeSlips(full, spots, pin)
          assert.equal(slips.length, 2)
          for (const s of slips) {
            assert.ok(slip(s).top >= 0, slip(s).what + ' is on the glass')
            clear(slip(s), round('the ball', { x, y }, radius), `location ${venue + 1}`)
            for (const mark of ringed(pin)) clear(slip(s), mark, `location ${venue + 1}`)
            if (s.y === gateY + 35) wall++
            else over++
          }
        }
  // The arrow is where the player looks, so the wall is the exception.
  assert.ok(over > 8 * wall, `${over} over an arrow, ${wall} on a wall`)
})

test('the arrows of a nudge never cover the ball, along a wall and under the chutes as well', () => {
  let beside = 0,
    over = 0
  for (let x = radius; x <= 600 - radius; x += 3)
    for (let y = 60; y <= gateY; y += 3) {
      const [left, right] = arrowSpots({ x, y })
      assert.ok(left.x < right.x)
      for (const at of [left, right]) {
        // As src/board.ts draws one, outline and all: its head points away from the ball.
        const [tail, head] = [27.5, 39.5]
        const arrow = {
          what: 'an arrow',
          left: at.x - (at === left ? head : tail),
          right: at.x + (at === left ? tail : head),
          top: at.y - 35.5,
          bottom: at.y + 35.5,
        }
        clear(arrow, round('the ball', { x, y }, radius), `ball at ${x}, ${y}`)
        assert.ok(arrow.left >= 0 && arrow.right <= 600 && arrow.top >= 0, `ball at ${x}, ${y}`)
        if (at.y === y) beside++
        else over++
      }
    }
  assert.ok(beside > 5 * over && over > 0, `${beside} beside the ball, ${over} over or under it`)
})

test('the most a kit can pay fits on its slip', () => {
  // The widest sign or figure of the type is 0.62 of its size, the edge takes 3,
  // and a phone shows a board unit as little as 0.6 pixels wide.
  for (const s of [...chuteSlips(full, 2), ...nudgeSlips(full)]) {
    assert.ok(0.62 * s.size * s.text.length <= s.w - 3, `${s.text} at ${s.size} on ${s.w}`)
    assert.ok(s.size >= 19, `${s.text} at ${s.size}`)
  }
})

test('the highest chute stands out, a cost looks like one, and nothing is said where nothing changes', () => {
  const looks = (chutes: number[], shut?: number[]) =>
    chuteSlips({ chutes, nudge: [0, 0] }, 2, shut).map((s) => [s.text, s.look])
  assert.deepEqual(looks([100, 0, 0, 230, 0]), [
    ['+100', ''],
    ['+230', 'best'],
  ])
  assert.deepEqual(looks([130, 0, 0, 0, 130]), [
    ['+130', 'best'],
    ['+130', 'best'],
  ])
  // The same from everywhere is no reason to choose, so it is said once, where the ball waits.
  assert.deepEqual(looks([75, 75, 75, 75, 75]), [['+75', '']])
  // A chute that is shut pays nothing, and that is no difference either.
  assert.deepEqual(looks([75, 75, 75, 0, 75], [3]), [['+75', '']])
  assert.deepEqual(looks([0, 0, 0, 0, 0]), [])
  const [left, right] = nudgeSlips({ chutes: [], nudge: [-75, 175] })
  assert.deepEqual([left.text, left.look, right.text, right.look], ['−75', 'cost', '+175', 'best'])
  assert.ok(left.x < right.x)
  assert.deepEqual(nudgeSlips({ chutes: [], nudge: [0, 0] }), [])
})

test('the tag of a framed cup hides no symbol, over the neon marker either, and its tip reaches the cup', () => {
  for (let venue = 0; venue < 5; venue++)
    for (let step = 0; step < 4; step++)
      for (let cup = 0; cup < 7; cup++)
        for (const doubled of venue === 1 ? [false, true] : [false]) {
          const at = cupTag(cup, doubled)
          for (const pin of fit(venue, step).filter((p) => p.id >= 0))
            clear(
              paper('the tag', { ...at, w: 78, h: 32 }),
              round('a symbol', pin, 20),
              `location ${venue + 1}, cup ${cup + 1}`,
            )
          const tip = at.x + at.lean
          assert.ok(tip > (cup * 600) / 7 && tip < ((cup + 1) * 600) / 7, `the tip over cup ${cup + 1}`)
        }
})
