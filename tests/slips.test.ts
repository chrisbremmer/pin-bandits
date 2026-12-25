import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import {
  deflectors,
  gateY,
  initPhysics,
  lanes,
  radius,
  schedules,
  shoot,
  type Path,
  type Point,
} from '../src/physics'
import { fit } from '../src/tricks'
import { advance, start } from '../src/rules'
import { aim, aimY, saveAimY } from '../src/aim'
import { gadgets, pays } from '../src/games/kit'
import { asks } from '../src/games/hints'
import {
  arrowSpots,
  chuteSlips,
  cupTag,
  figure,
  nudgeSlips,
  priced,
  rim,
  ringTag,
  type Chances,
  type Slip,
  type Spot,
} from '../src/slips'
import * as job from '../src/job'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'

before(initPhysics)

const cased = reader(table.shots)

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
/** What is printed on a slip: the pay, at the widest the type gets, and each symbol. */
const print = ({ x, y, text, size, type, at = x, signs = [] }: Slip): Box[] => [
  ...(text
    ? [
        {
          what: 'the pay ' + text,
          left: at - type / 2,
          right: at + type / 2,
          // Figures reach from 0.42 of the size over the middle to 0.33 under it, drawn one
          // unit down, and the ring with the sign in it 0.435 either way.
          top: y - 0.435 * size,
          bottom: y + Math.max(0.435 * size, 1 + 0.34 * size),
        },
      ]
    : []),
  ...signs.map((s) => round('symbol ' + s.id, s, s.size / 2)),
]
const clear = (a: Box, b: Box, where: string) =>
  assert.ok(
    a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top,
    `${where}: ${a.what} covers ${b.what}`,
  )
/** A mark as src/board.ts chalks it: the ring with some air round it, and the tag over it. */
const ringed = (at: Spot, tag: Spot = ringTag(at, [])) => [
  round('the ring', at, 28),
  paper('the tag over the ring', { ...tag, w: 78, h: 32 }),
]
const framed = (cup: number, doubled = false) => [
  paper('the frame', { x: ((cup + 0.5) * 600) / 7, y: 689.5, w: 82, h: 55 }),
  paper('the tag over the frame', { ...cupTag(cup, doubled), w: 78, h: 32 }),
]
/** As full as a board gets: every chute wakes something, and a nudge costs one way and pays
 * the other. No four gadgets make more of one drop than the highest of these. */
const full = {
  chutes: [290, 2500, 900, 1350, 130],
  nudge: [-650, 1240],
}
/** A line reaches two symbols at most, and one of them may have the ring. */
const none = lanes.map((): number[] => [])
const under = (more: Partial<Chances>) =>
  chuteSlips({ pays: lanes.map(() => 0), lines: none, lit: [], chosen: 2, ...more })
const drops: Partial<Chances>[] = [none, lanes.map((_, i) => [i]), lanes.map((_, i) => [i, i + 1])].flatMap(
  (lines) => [
    { pays: full.chutes, lines, ringed: 2 },
    { pays: [...full.chutes].reverse(), lines, ringed: 2 },
    { lines, ringed: 2 },
  ],
)

/** How near the middle of a ball comes to a point, drawn from tick to tick as the board does.
 * A portal is a jump and no way past anything. */
const nearest = (frames: Point[], at: Point) =>
  frames.slice(1).reduce((least, b, i) => {
    const a = frames[i],
      [dx, dy] = [b.x - a.x, b.y - a.y],
      long = dx * dx + dy * dy
    if (long > 3600) return least
    const k = long && Math.min(1, Math.max(0, ((at.x - a.x) * dx + (at.y - a.y) * dy) / long))
    return Math.min(least, Math.hypot(a.x + dx * k - at.x, a.y + dy * k - at.y))
  }, Infinity)

test('a ball whose edge touches the ring round a mark has struck it, and one that stays clear has not', () => {
  let struck = 0,
    close = 0
  // Every shot of four drops on a board of each location, past every symbol the ring can hang on.
  for (let seed = 0; seed < 5; seed++)
    for (let step = 0; step < 4; step++)
      for (const lane of [0, 1, 2, 3, 4])
        for (const rail of [-1, 1])
          for (const nudge of [0, -1, 1]) {
            const shot: Path = shoot(seed, step, lane, rail, nudge)
            for (const pin of fit(seed, step).filter((p) => p.id >= 0)) {
              const gap = Math.min(...[shot, ...shot.branches].map((b) => nearest(b.frames, pin))) - radius,
                where = `board ${seed}, drop ${step + 1}, chute ${lane + 1}, ${rail}, ${nudge}, symbol ${pin.id}`
              if (shot.hits.includes(pin.id)) {
                struck++
                // An eighth of a unit is a tenth of a pixel on a phone.
                assert.ok(gap <= rim(pin) + 0.125, `${where} is struck from ${gap - rim(pin)} off the ring`)
              } else {
                close += Number(gap < rim(pin) + 6)
                assert.ok(gap > rim(pin), `${where} is on the ring by ${rim(pin) - gap} and pays nothing`)
              }
            }
          }
  assert.ok(struck > 800 && close > 100, `${struck} struck, ${close} went close by`)
})

test('on all five locations the slips stay off the numbers, the ball, the gold pins, the marks and each other', () => {
  const pins = schedules
    .flat()
    .flatMap((delta) => deflectors(delta).map((pin) => round('a gold pin', pin, 9.5)))
  // Below the brass, and so below the number on it.
  const brass = lanes.map((x) => paper('a chute', { x, y: 16.5, w: 66, h: 63 }))
  const marks = [
    // Over the neon marker as well.
    ...[0, 1, 2, 3, 4, 5, 6].flatMap((cup) => [...framed(cup), ...framed(cup, true)]),
    ...[0, 1, 2, 3, 4].flatMap((venue) =>
      [0, 1, 2, 3].flatMap((step) =>
        fit(venue, step)
          .filter((p) => p.id >= 0)
          .flatMap((pin) => ringed(pin)),
      ),
    ),
  ]
  const apart = (slips: Box[], others: Box[], where: string) => {
    for (const s of slips) {
      assert.ok(s.left >= 0 && s.right <= 600, s.what + ' is on the glass')
      for (const other of [...others, ...slips]) if (other !== s) clear(s, other, where)
    }
  }
  for (const drop of drops) {
    const slips = under(drop),
      where = JSON.stringify(drop)
    assert.equal(slips.length, drop.pays || drop.lines![0].length ? 5 : 0)
    apart(slips.map(slip), [...brass, ...marks], where)
    // The ball waits in any of the five. It and the pins are drawn over the
    // paper, so it is the print that has to keep clear of them.
    for (const s of slips)
      for (const [i, one] of print(s).entries()) {
        assert.ok(one.left >= s.x - s.w / 2 + 1.5 && one.right <= s.x + s.w / 2 - 1.5, where)
        for (const x of lanes) clear(one, round('the ball', { x, y: 46 }, radius), where)
        for (const pin of pins) clear(one, pin, where)
        for (const other of print(s).slice(i + 1)) clear(one, other, where)
      }
  }
  for (const nudge of [full.nudge, [...full.nudge].reverse()]) {
    const walls = nudgeSlips({ ...full, nudge }).map(slip)
    assert.equal(walls.length, 2)
    apart(walls, [...pins, ...marks, ...under(drops[4]).map(slip)], 'on the walls')
  }
})

/** The cap of an arrow's key as src/board.ts draws it, with its shade. */
const cap = ({ x, y }: Spot): Box => ({
  what: 'the cap of a key',
  left: x - 16,
  right: x + 16,
  top: y - 15,
  bottom: y + 18,
})

test('over the arrows a nudge’s slips stay off the ball, the keys and the mark it is aimed at', () => {
  let over = 0,
    wall = 0
  for (let venue = 0; venue < 5; venue++)
    for (const pin of fit(venue, 0).filter((p) => p.id >= 0))
      for (let y = 60; y <= gateY; y += 5)
        for (let x = radius; x <= 600 - radius; x += 11) {
          const spots = arrowSpots({ x, y })
          // Over the symbol, or beside that where a line would end under the tag.
          for (const line of [[], [{ x: pin.x, y: pin.y - 60 }], [{ x: pin.x + 30, y: pin.y - 60 }]]) {
            const tag = ringTag(pin, [line]),
              slips = nudgeSlips(full, spots, { ...pin, tag })
            assert.equal(slips.length, 2)
            for (const s of slips) {
              assert.ok(slip(s).top >= 0, slip(s).what + ' is on the glass')
              clear(slip(s), round('the ball', { x, y }, radius), `location ${venue + 1}`)
              for (const mark of ringed(pin, tag)) clear(slip(s), mark, `location ${venue + 1}`)
              if (s.y === gateY + 35) wall++
              else {
                over++
                for (const at of spots) clear(slip(s), cap(at.cap), `ball at ${x}, ${y}`)
              }
            }
          }
        }
  // The arrow is where the player looks, so the wall is the exception.
  assert.ok(over > 30 * wall, `${over} over an arrow, ${wall} on a wall`)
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
        clear(cap(at.cap), round('the ball', { x, y }, radius), `ball at ${x}, ${y}`)
        assert.ok(arrow.left >= 0 && arrow.right <= 600 && arrow.top >= 0, `ball at ${x}, ${y}`)
        if (at.y === y) beside++
        else over++
      }
    }
  assert.ok(beside > 5 * over && over > 0, `${beside} beside the ball, ${over} over or under it`)
})

test('the most a kit can pay fits on its slip, and no sum is printed smaller than a smaller one', () => {
  const said = (text: string) => Number(text.slice(1).replace(',', ''))
  const read = (slips: Slip[], where: string) => {
    for (const { text, size, type, w } of slips) {
      if (!text) continue
      // The widest figure of the type is 0.62 of its size, a comma 0.31, the ring 0.9, and the edge takes 3.
      const figures = text.replace(/\D/g, '').length,
        commas = text.split(',').length - 1
      assert.ok(type >= size * (0.9 + 0.62 * figures + 0.31 * commas) - 1e-9 && type <= w - 3, where)
      assert.ok(size >= 14, `${where}: ${text} at ${size}`)
      const points = said(text)
      for (const other of slips)
        if (other.text && said(other.text) < points)
          assert.ok(other.size <= size, `${where}: ${text} at ${size}, ${other.text} at ${other.size}`)
    }
  }
  read(nudgeSlips(full), 'the nudges')
  // Two symbols beside a sum of four figures is the most one slip ever carries.
  for (const drop of drops) read(under(drop), JSON.stringify(drop))
  // Where nothing is that tight, the type stays as large as it gets.
  assert.deepEqual(
    under({ pays: [290, 0, 0, 450, 0] }).map((s) => s.size),
    [24, 24],
  )
})

test('no four gadgets make more of a drop than the slips are measured for', () => {
  const ids = gadgets.map((g) => g.id)
  let most = 0
  for (let a = 0; a < ids.length; a++)
    for (let b = a + 1; b < ids.length; b++)
      for (let c = b + 1; c < ids.length; c++)
        for (let d = c + 1; d < ids.length; d++) {
          const kit = [ids[a], ids[b], ids[c], ids[d]]
          // From every chute to every one, back to one used before, nudging the other way.
          for (const from of [0, 1, 2, 3, 4])
            for (const lane of [0, 1, 2, 3, 4]) {
              // Or the last ball of a vault with four chutes and one nudge in it.
              const back = [lane, from].map((at) => ({ lane: at, rail: 1, nudge: -1 })),
                rest = [0, 1, 2, 3, 4].filter((at) => at !== lane && at !== from),
                walk = [...rest.slice(0, 2), from].map((at) => ({ lane: at, rail: 1, nudge: 0 }))
              for (const [past, last] of [
                [back, false],
                [walk, true],
              ] as const) {
                const paid = pays(kit, { lane, rail: 1, nudge: 1 }, [...past], last)
                most = Math.max(
                  most,
                  paid.reduce((a, b) => a + b, 0),
                )
              }
            }
        }
  assert.ok(most > 2000 && most <= Math.max(...full.chutes), String(most))
})

test('a slip says how much more the marks pay, a cost looks like one, and nothing is said where nothing changes', () => {
  const looks = (pays: number[], shut?: number[]) => under({ pays, shut }).map((s) => [s.text, s.look])
  // No chute is told to be the best one: the marks have a say in that.
  assert.deepEqual(looks([290, 0, 0, 450, 0]), [
    ['+290', 'up'],
    ['+450', 'up'],
  ])
  // The same from everywhere is no reason to choose, so it is said once, where the ball waits.
  assert.deepEqual(looks([75, 75, 75, 75, 75]), [['+75', 'up']])
  // A chute that is shut wakes nothing, and that is no difference either.
  assert.deepEqual(looks([75, 75, 75, 0, 75], [3]), [['+75', 'up']])
  assert.deepEqual(looks([0, 0, 0, 0, 0]), [])
  const [left, right] = nudgeSlips({ chutes: [], nudge: [-650, 140] })
  assert.deepEqual([left.text, left.look, right.text, right.look], ['−650', 'cost', '+140', 'up'])
  assert.ok(left.x < right.x)
  assert.deepEqual(nudgeSlips({ chutes: [], nudge: [0, 0] }), [])
})

/** What a slip says, short: the pay, then the symbols with an o on the ringed one. */
const said = (s: Slip) => [s.text, ...s.signs!.map((p) => p.id + (p.ringed ? 'o' : ''))].join(' ').trim()

test('each chute has one slip for its pay and the symbols its line lights, and none for neither', () => {
  const slips = under({
    pays: [210, 210, 0, 0, 0],
    lines: [[3, 4], [], [4, 7], [0], [1]],
    // Symbol 1 is lit, so chute 5 has nothing new. Neither is symbol 4, but it has the ring.
    lit: [1, 4],
    ringed: 4,
  })
  assert.deepEqual(
    slips.map((s) => [lanes.indexOf(s.x) + 1, said(s)]),
    [
      [1, '+210 3 4o'],
      [2, '+210'],
      [3, '4o 7'],
      [4, '0'],
    ],
  )
  // All in one row, and a symbol alone hangs in the middle of its chute.
  assert.equal(new Set(slips.map((s) => s.y)).size, 1)
  assert.equal(slips[3].signs![0].x, lanes[3])
  // A chute that is shut says nothing, whatever its line would light.
  assert.deepEqual(under({ pays: [90, 0, 0, 0, 0], lines: [[0], [0], [], [], []], shut: [0, 1] }), [])
})

test('what a slip says is what a drop through that chute does, with or without the lines', () => {
  let pays = 0,
    symbols = 0,
    rings = 0
  // Vaults as the Job deals them, on the drop it plays and now and then on the save.
  for (let k = 0; k < 20; k++) {
    const stop = 1 + (k % 4),
      physics = k % 5 ? undefined : 'save'
    const kit = Array.from({ length: stop }, (_, i) => gadgets[(k * 7 + i * 3) % 20])
    const ids = kit.map((card) => card.id)
    const v = job.deal(k * 104729 + 11, k % 3, stop, 0, ids, physics ? shoot : cased, physics)
    const shut = [v.twist.watch!],
      open = [0, 1, 2, 3, 4].filter((lane) => !shut.includes(lane))
    let g = start(v.seed, undefined, v.twist, v.physics)
    while (g.phase === 'setup') {
      const rail = (g.step + k) % 2 ? 1 : -1,
        ringed = v.twist!.marks![g.step][0],
        { chutes } = asks(g, { lane: open[0], rail })
      const lines = lanes.map((_, lane) =>
        aim(shoot(g.seed, g.step, lane, rail, 0, physics), physics ? saveAimY : aimY).pins.map((p) => p.id),
      )
      for (const [lane, x] of lanes.entries()) {
        const bare = under({ pays: chutes, shut, chosen: lane }),
          slip = under({ pays: chutes, lines, lit: g.tags, ringed, shut, chosen: lane }).find(
            (s) => s.x === x,
          )
        // Nothing is promised at the chute where the watchman sits.
        if (shut.includes(lane)) {
          assert.equal(slip, undefined)
          continue
        }
        const [now, ...nudged] = [0, -1, 1].map((nudge) => advance(g, { type: 'drop', lane, rail, nudge }))
        const paid = (h: typeof g, ...labels: string[]) =>
          h.events
            .filter((e) => e.action === g.actions.length && labels.includes(e.label))
            .reduce((n, e) => n + e.points, 0)
        // The kit is on the ledger once for each mark this ball struck, and not at all for none.
        const struck = Number(paid(now, 'Marked symbol') > 0) + Number(paid(now, 'Marked cup') > 0),
          lift = chutes[lane]
        assert.equal(paid(now, ...kit.map((card) => card.name)), lift * struck)
        assert.equal(slip?.text ?? '', figure(lift))
        // Without the lines, on today's drop, the pay is the same and stands alone.
        assert.equal(bare.find((s) => s.x === x)?.text ?? '', slip?.text ?? '')
        pays += Number(lift > 0)
        // Everything new on the line is on the slip, and whichever way the ball is
        // nudged once the line has ended, it is lit and the ring pays.
        const signs = slip?.signs ?? []
        assert.deepEqual(
          signs.map((s) => s.id),
          lines[lane].filter((id) => id === ringed || !g.tags.includes(id)),
        )
        for (const s of signs)
          for (const h of [now, ...nudged]) {
            assert.ok(h.tags.includes(s.id))
            assert.equal(paid(h, 'Marked symbol') > 0, s.ringed || h.paths[0].hits.includes(ringed))
          }
        symbols += signs.length
        rings += signs.filter((s) => s.ringed).length
      }
      g = advance(g, { type: 'drop', lane: open[(g.step * 2 + k) % 4], rail })
    }
  }
  assert.ok(pays > 50 && symbols > 100 && rings > 15, `${pays} pays, ${symbols} symbols, ${rings} rings`)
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

test('the price of a marked symbol never covers the end of the line the ball will take, and hides no symbol', () => {
  let aside = 0,
    still = 0,
    boards = 0
  for (let venue = 0; venue < 5; venue++)
    for (const seed of [venue, venue + 15])
      for (let step = 0; step < 4; step++) {
        const lines = lanes.map((_, lane) => aim(shoot(seed, step, lane, 1, 0)).line),
          symbols = fit(venue, step).filter((p) => p.id >= 0)
        for (const pin of symbols) {
          const tags = lanes.map((_, own) => ringTag(pin, [lines[own], ...lines]))
          boards++
          // It stays where it is from chute to chute, wherever the board has room for that.
          still += Number(new Set(tags.map((t) => t.x)).size === 1)
          for (const [own, tag] of tags.entries()) {
            const where = `board ${seed}, drop ${step + 1}, symbol ${pin.id}, chute ${own + 1}`,
              box = paper('the price', { ...tag, w: 78, h: 32 }),
              end = lines[own].at(-1)!
            aside += Number(!!tag.lean)
            assert.ok(box.left >= 0 && box.right <= 600, where)
            for (const p of lines[own].filter((p) => p.y > end.y - 40))
              clear(box, round('the end of the line', p, 2.5), where)
            for (const other of symbols) if (other !== pin) clear(box, round('a symbol', other, 20), where)
            // The tip points at the ring from outside it.
            assert.ok(Math.abs(tag.x + tag.lean - pin.x) <= 20, where)
          }
        }
      }
  assert.ok(aside > 100 && still > 0.9 * boards, `${aside} aside, ${still} of ${boards} stay put`)
})

test('the larger of the two prices is never the smaller print', () => {
  for (const more of [0, 450, 790, 800, 820, 849, 850, 2050]) {
    const size = priced(150 + more, 200 + more)
    // Four figures and a plus on a tag that is 78 wide.
    assert.ok(0.62 * size * ('+' + (200 + more)).length <= 72 && size >= 22, String(more))
  }
})
