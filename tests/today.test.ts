import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { initPhysics, shoot } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { lockRules, pictures, type House } from '../src/lock'
import { dice } from '../src/moves'
import { lockOf, shotAt, shots, type Shot } from '../src/odds'
import {
  Fault,
  type Chalk,
  type Daily,
  type Glass,
  type Member,
  type Result,
  type Table,
  type Week,
} from '../src/league'
import { nightly } from '../src/payroll'
import { supply } from '../src/shot'
import { reader } from '../worker/shots'
import shotTable from '../worker/shots.json'
import {
  beat,
  bid,
  brag,
  clock,
  credit,
  dateline,
  errand,
  everybody,
  inside,
  led,
  line,
  look,
  midnight,
  newest,
  news,
  orders,
  overnight,
  owing,
  par,
  plea,
  ranked,
  shotOf,
  stamps,
  step,
  tally,
  thanks,
  unfound,
  list,
  the,
  wanting,
} from '../src/today/day'
import {
  aimed,
  ends,
  live,
  open,
  pencil,
  plate,
  pressed,
  spoilt,
  wanted,
  word,
  type Plan,
  blocks,
} from '../src/today/glass'
import type { End, Paper } from '../src/today/panels'
import { courier, find, further, over, put, without, type Run } from '../src/today/runs'

// Pictures and styles are the bundler's business. Here one is an empty name.
registerHooks({
  load: (url, context, next) =>
    /\.(webp|css)$/.test(url)
      ? { format: 'module', source: "export default ''", shortCircuit: true }
      : next(url, context),
})
// The icons are drawn by the page. Here one is an empty drawing.
const drawing = { setAttribute() {}, appendChild() {}, outerHTML: '<svg></svg>' }
Object.assign(globalThis, { document: { createElementNS: () => drawing } })
const page = await import('../src/today/panels')
const { chips, clipping, controls, frontPage, leavePanel, lookBack, offer, rubbedOut, tabs } = page
const { stroke } = await import('../src/today/opening')
const { vault } = (await import(String('../server/league.mjs'))) as {
  vault: (secret: string, night: number) => Pick<Daily, 'seed' | 'rules'>
}
await initPhysics()

// Board 21 is one of Neon Vegas's. The top row is symbols 0, 3 and 6.
const seed = 21
const row = pictures.findIndex((p) => p.name === 'top row')
const rules = (house: House = 'none') => lockRules(row, house)
const lock = lockOf(seed, rules())
/** Somebody's chalk: what the shot lights is what the board says it does. */
function chalk(id: number, ball: number, { lane, rail, nudge }: Shot, name = 'Dot'): Chalk {
  const mask =
    lock.lights[ball][shots.findIndex((s) => s.lane === lane && s.rail === rail && s.nudge === nudge)]
  const lit = lock.want.filter((_, i) => mask & (1 << i))
  return { id, name, ball, lane, rail, nudge, lit }
}
/** The first shot on a ball that lights just this much of the picture. */
function lights(ball: number, want: number[], more: (s: Shot) => boolean = () => true) {
  const found = shots.find((s) => more(s) && JSON.stringify(chalk(0, ball, s).lit) === JSON.stringify(want))
  assert.ok(found, `ball ${ball} can light ${want}`)
  return found
}
const down =
  (...lanes: number[]) =>
  (s: Shot) =>
    lanes.includes(s.lane)
const drop = ({ lane, rail, nudge }: Shot): Action => ({ type: 'drop', lane, rail, nudge })
const begin = (house: House = 'none') => start(seed, undefined, rules(house))
const cells = (g: Game, lines: Chalk[], plan: Plan = []) =>
  plate(g, lines, plan)
    .filter((c) => c.want)
    .map((c) => [c.state, ...c.balls.map((b) => b + 1), ...c.taken.map((b) => `(${b + 1})`)].join(' '))
/** What a page says, without its tags. */
const text = (html: string) =>
  html
    .replace(/<svg.*?<\/svg>/gs, '')
    .replace(/<[^>]*>/g, ' ')
    .replaceAll('\u00a0', ' ')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,])/g, '$1')
    .trim()

// ---- The glass -----------------------------------------------------------------
test('the script everybody loads holds no pattern that Safari before 16.4 cannot read', () => {
  // One lookbehind, in any corner of the game, and the page never starts there.
  const folder = new URL('../src/', import.meta.url)
  const files = readdirSync(folder, { recursive: true }).map(String)
  const code = files.filter((name) => name.endsWith('.ts'))
  assert.ok(code.length > 40)
  const found = code.filter((name) => /\(\?<[=!]/.test(readFileSync(new URL(name, folder), 'utf8')))
  assert.deepEqual(found, [])
})

test('a night’s blurb is its picture, and its second rule where it has one', () => {
  const plate = (house: House) => text(page.lockPlate(rules(house), page.bare(rules(house)), false, ''))
  assert.match(plate('none'), /Light the top row$/)
  assert.match(plate('nudge'), /Light the top row One nudge in all\.$/)
})

test('under each symbol the plate says on which of the balls left somebody has lit it', () => {
  const nothing = lights(0, [])
  const moon = lights(1, [0])
  const star = lights(3, [3])
  const last = lights(3, [6])
  const glass = [chalk(2, 0, nothing), chalk(2, 1, moon), chalk(3, 3, star), chalk(4, 3, last)]
  assert.deepEqual(cells(begin(), glass), ['seen 2', 'seen 4', 'seen 4'])
  assert.deepEqual(cells(begin(), glass.slice(0, 3)), ['seen 2', 'seen 4', 'blank'])
  // Six symbols are none of tonight's business.
  assert.deepEqual(
    plate(begin(), glass, []).flatMap((c) => (c.want ? [c.id] : [])),
    [0, 3, 6],
  )
  // A ball that has been thrown can light nothing any more, and what is lit is lit.
  const g = [drop(nothing), drop(moon)].reduce(advance, begin())
  assert.deepEqual(cells(g, glass), ['lit', 'seen 4', 'seen 4'])
})

test('a plan is pencilled in, rubbed out and changed, one line to a ball', () => {
  const g = begin()
  const [moon, star] = [chalk(2, 1, lights(1, [0])), chalk(3, 3, lights(3, [3]))]
  const other = chalk(4, 3, lights(3, [6]))
  const glass = [moon, star, other]
  let plan = pencil(g, [], moon)
  assert.deepEqual(cells(g, glass, plan), ['pencil 2', 'seen 4', 'seen 4'])
  plan = pencil(g, plan, star)
  assert.deepEqual(cells(g, glass, plan).slice(0, 2), ['pencil 2', 'pencil 4'])
  // A second line on a ball takes the place of the first, and a second tap rubs it out.
  plan = pencil(g, plan, other)
  assert.deepEqual(
    plan.map((l) => l && word(l)),
    [undefined, word(moon), undefined, word(other)],
  )
  plan = pencil(g, plan, other)
  assert.equal(plan[3], undefined)
  // The plan outlives the balls before it, and a ball thrown takes its own line along.
  const later = [drop(lights(0, [])), drop(moon)].reduce(advance, g)
  assert.deepEqual(
    live(later, pencil(g, plan, star)).map((l) => l?.id),
    [undefined, undefined, undefined, 3],
  )
})

test('a plan never holds what the house would not let one player throw', () => {
  const g = begin()
  const first = chalk(2, 0, { lane: 2, rail: 1, nudge: 0 })
  const same = chalk(3, 2, { lane: 2, rail: -1, nudge: 0 })
  const apart = chalk(3, 3, { lane: 4, rail: -1, nudge: 0 })
  let plan = pencil(g, pencil(g, [], first), apart)
  plan = pencil(g, plan, same)
  assert.deepEqual(
    plan.map((l) => l?.lane),
    [undefined, undefined, 2, 4],
    'the chute is asked for once',
  )
  assert.equal(open(advance(g, drop(same)), first), false, 'and is shut once it has been used')
  assert.equal(rubbedOut(same, [first]), 'Ball 1 rubbed out: each chute works once.')

  const [left, right] = [chalk(2, 0, { ...first, nudge: -1 }), chalk(2, 1, { ...apart, nudge: 1 })]
  const nudge = begin('nudge')
  plan = pencil(nudge, pencil(nudge, [], left), right)
  assert.deepEqual(
    plan.map((l) => l?.nudge),
    [undefined, 1, undefined, undefined],
    'there is one nudge',
  )
  assert.equal(rubbedOut(right, [left]), 'Ball 1 rubbed out: there is one nudge.')
  // On another night two nudges are in nobody's way.
  plan = pencil(g, pencil(g, [], left), right)
  assert.deepEqual(
    plan.map((l) => l?.nudge),
    [-1, 1, undefined, undefined],
  )
})

test('the plate keeps up with the plan: a ball with other work to do is struck out', () => {
  const g = begin()
  // The moon has only ever been lit by ball 1, and so has the bolt.
  const [moon, bolt] = [chalk(2, 0, lights(0, [0])), chalk(3, 0, lights(0, [6]))]
  assert.deepEqual(cells(g, [moon, bolt]), ['seen 1', 'blank', 'seen 1'])
  assert.deepEqual(cells(g, [moon, bolt], pencil(g, [], bolt)), ['seen (1)', 'blank', 'pencil 1'])
  // So is a ball whose chute the plan has given to another one.
  const star = chalk(4, 1, lights(1, [3], down(1)))
  const again = chalk(4, 2, lights(2, [0], down(1)))
  assert.deepEqual(cells(g, [star, again], pencil(g, [], star)), ['seen (3)', 'pencil 2', 'blank'])
  const html = page.lockPlate(rules(), plate(g, [moon, bolt], pencil(g, [], bolt)), true, '')
  assert.match(html, /<s>1<\/s>/)
  assert.match(html, /aria-label="[^"]*top moon chalked on ball 1, which your plan leaves no room for/)
})

test('a question mark is a symbol that no chalk lights, and no other', () => {
  // The first ball lights nothing, down the chute that the star's chalk needs.
  const dud = lights(0, [])
  const moon = chalk(2, 0, lights(0, [0]))
  const star = chalk(3, 1, lights(1, [3], down(dud.lane)))
  assert.deepEqual(cells(begin(), [moon, star]), ['seen 1', 'seen 2', 'blank'])
  const g = advance(begin(), drop(dud))
  assert.deepEqual(cells(g, [moon, star]), ['gone (1)', 'gone (2)', 'blank'])
  const html = page.lock(plate(g, [moon, star], []), true)
  assert.match(html, /top moon chalked on ball 1, which cannot be had now/)
  assert.match(html, /top star chalked on ball 2, which cannot be had now, top bolt not chalked yet/)
  assert.equal(text(html), '1 2 ?')
})

test('a plan says on which ball it opens the lock, and thrown for real it does', () => {
  const g = begin()
  const [moon, star, bolt] = [
    chalk(2, 0, lights(0, [0], down(0))),
    chalk(3, 1, lights(1, [3], down(1))),
    chalk(4, 3, lights(3, [6], down(3))),
  ]
  assert.equal(ends(g, []), 0)
  assert.equal(ends(g, [moon, star]), 0, 'two of three is no way in')
  assert.equal(ends(g, [moon, star, undefined, bolt]), 4)
  // A ball thrown is thrown, whatever had been planned for it.
  const wide = advance(g, drop(lights(0, [])))
  assert.equal(ends(wide, [moon, star, undefined, bolt]), 0)
  // And then on the real boards: ten nights, and a hundred plans for each.
  let some = 0
  for (let night = 0; night < 10; night++) {
    const { seed, rules } = vault('today-test', 20800 + night)
    const lock = lockOf(seed, rules)
    let dice = night + 1
    const R = (n: number) => ((dice = (dice * 48271) % 2147483647), dice % n)
    const glass = [0, 1, 2, 3].flatMap((ball) =>
      Array.from({ length: 5 }, (_, id): Chalk => {
        const k = R(shots.length)
        const lit = lock.want.filter((_, i) => lock.lights[ball][k] & (1 << i))
        return { id, name: 'Dot', ball, ...shots[k], lit }
      }),
    )
    for (let k = 0; k < 100; k++) {
      let g = start(seed, undefined, rules)
      let plan: Plan = []
      for (let n = 0; n < 6; n++) {
        const l = glass[R(glass.length)]
        if (open(g, l) && plan[l.ball] !== l) plan = pencil(g, plan, l)
      }
      const ball = ends(g, plan)
      const blank = [0, 1, 2, 3].some((i) => i < ball && !plan[i])
      while (g.phase !== 'done') {
        const l = live(g, plan)[g.step]
        // A ball without a line goes down a chute that the plan has no use for.
        const free = shots.find(
          (s) =>
            !s.nudge && open(g, { ...glass[0], ...s, ball: g.step }) && !plan.some((l) => l?.lane === s.lane),
        )!
        g = advance(g, drop(l ?? free))
      }
      const opened = wanted(g).every((id) => g.tags.includes(id)) ? g.landed.length : 0
      if (!ball) continue
      some++
      // One thrown away may light something by luck, and then it opens sooner.
      if (blank) assert.ok(opened && opened <= ball)
      else assert.equal(opened, ball)
    }
  }
  assert.ok(some > 40, String(some))
})

/** The glass of one night, dealt at random: `size` lines on every ball that has any. Where
 * ball 1 is everybody's own there are none on it. */
function dealt(night: number, R: (n: number) => number, size = (_ball: number) => 3) {
  const { seed, rules } = vault('today-test', 20800 + night)
  const lock = lockOf(seed, rules)
  const lines = [0, 1, 2, 3].flatMap((ball) => {
    const some = new Set<number>()
    const many = rules.own && !ball ? 0 : size(ball)
    while (some.size < many) {
      const shot = R(shots.length)
      if (lock.free(0)[shot]) some.add(shot)
    }
    return [...some].map((shot, id): Chalk => {
      const lit = lock.want.filter((_, i) => lock.lights[ball][shot] & (1 << i))
      return { id, name: 'Dot', ball, ...shots[shot], lit }
    })
  })
  const glass = [0, 1, 2, 3].map((ball) => lines.filter((l) => l.ball === ball).map(shotAt))
  return { g: start(seed, undefined, rules), lock, lines, glass }
}

test('whoever only presses Drop opens the lock as often as the button says', (t) => {
  // It takes every shot of many boards, so they are looked up.
  supply(reader(shotTable.shots))
  t.after(() => supply(shoot))
  const R = dice(11)
  // The nights on which ball 1 is everybody's own by themselves, and all the others.
  const sums = [0, 1].map(() => ({ nights: 0, said: 0, open: 0, blind: 0 }))
  const times = 400
  for (let night = 0; night < 60; night++) {
    // On some nights nobody has been at one of the balls.
    const { g: first, lock, lines, glass } = dealt(night, R, (ball) => (ball === night % 7 ? 0 : 1 + R(3)))
    // Every other night a line or two is pencilled in.
    let plan: Plan = []
    if (night % 2)
      for (const l of [lines[R(lines.length)], lines[R(lines.length)]]) plan = pencil(first, plan, l)
    const { open: said, ball } = pressed(first, lines, plan)
    assert.equal(
      said,
      lock.run(
        glass,
        'button',
        [0, 1, 2, 3].map((i) => plan[i] && shotAt(plan[i])),
      ).open,
      'the page and the league work it out alike',
    )
    let open = 0
    for (let i = 0; i < times; i++) {
      let g = first
      while (g.phase !== 'done') {
        const { line, ...shot } = aimed(g, lines, plan, R)
        // A line goes down as it was thrown. A ball without one has no nudge that nobody asked for.
        if (line) assert.equal(word({ ...shot, ball: g.step }), word(line))
        else assert.equal(shot.nudge, 0)
        g = advance(g, drop(shot))
      }
      const opened = wanted(g).every((id) => g.tags.includes(id))
      open += opened ? 1 / times : 0
      if (ball) assert.deepEqual([opened, g.landed.length], [true, ball], 'and on the ball it says')
    }
    assert.ok(Math.abs(open - said) < 0.1, `night ${night}: ${open} and ${said}`)
    const sum = sums[Number(!!first.twist!.own)]
    sum.nights++
    sum.said += said
    sum.open += open
    if (said > 0.01 && said < 0.99) sum.blind++
  }
  for (const { nights, said, open, blind } of sums) {
    assert.ok(nights > 14 && blind > 9, 'some of them had to throw a ball of their own')
    assert.ok(Math.abs(said - open) / nights < 0.01, `${said / nights} and ${open / nights}`)
  }
})

test('a ball 1 of your own is set on no line and in no chute of the plan, and the plan holds', (t) => {
  supply(reader(shotTable.shots))
  t.after(() => supply(shoot))
  const R = dice(7)
  let [works, lost] = [0, 0]
  for (let night = 0; night < 90; night++) {
    const { g, lock, lines } = dealt(night, R, () => 5)
    if (!g.twist!.own) continue
    for (let k = 0; k < 40; k++) {
      let plan: Plan = []
      for (let n = 0; n < 6; n++) {
        const l = lines[R(lines.length)]
        if (plan[l.ball] !== l) plan = pencil(g, plan, l)
      }
      const taken = plan.flatMap((l) => (l ? [l.lane] : []))
      const free = shots.filter((s) => !s.nudge && lock.free(0)[shotAt(s)] && !taken.includes(s.lane))
      // Drawn by lot from what is left for it, and none of that is anybody's. It leaves the
      // quickest sure way that the plan and the chalk have together.
      const { line, ...any } = aimed(g, lines, plan, (n) => (assert.ok(n && n <= free.length), R(n)))
      assert.equal(line, undefined)
      assert.ok(free.some((s) => shotAt(s) === shotAt(any)))
      const on = [0, 1, 2, 3].map((ball) =>
        (plan[ball] ? [plan[ball]] : lines.filter((l) => l.ball === ball)).map(shotAt),
      )
      const way = lock.sure(on, 0, 1)
      const left = lock.sure(on, lock.after(0, 0, shotAt(any)), 1)
      assert.ok(!way || (left && left <= way), `${way} before it, and ${left} after`)
      assert.equal(blocks(g, lines, plan, any), false)
      // Whatever it lights, the plan opens the lock on the ball it said or sooner.
      const ball = ends(g, plan)
      if (!ball) continue
      works++
      const past = advance(g, drop(any))
      assert.ok(ends(past, plan) && ends(past, plan) <= ball)
      assert.doesNotMatch(spoilt(past, plan), /lost/)
      // Pointed down a chute that a line needs, it stops the plan before that line is next,
      // unless it has done the work of one of them.
      const later = plan.find((l) => l && l.ball > 1)
      if (!plan[1] || !later) continue
      const shut = advance(g, drop({ ...later, nudge: 0 }))
      if (ends(shut, plan)) continue
      assert.match(spoilt(shut, plan), /^ball [34] has lost its chute$|^what it lights is lit already$/)
      lost++
    }
  }
  assert.ok(works > 50 && lost > 20, `${works} and ${lost}`)
})

test('a ball that nobody pencilled in is set on the line that lights the most', () => {
  const g = begin()
  const R = dice(1)
  const [moon, star] = [chalk(2, 0, lights(0, [0], down(1))), chalk(3, 0, lights(0, [3]))]
  const wide = chalk(4, 0, lights(0, []))
  const both = { ...chalk(5, 0, lights(0, [6], down(4))), lit: [0, 6] }
  const on = (lines: Chalk[], plan: Plan = [], at = g) => aimed(at, lines, plan, R).line?.name
  const named = (l: Chalk, name: string) => ({ ...l, name })
  const [Nell, Otis, Pearl, Gus] = [
    named(moon, 'Nell'),
    named(star, 'Otis'),
    named(wide, 'Pearl'),
    named(both, 'Gus'),
  ]
  assert.equal(on([Pearl, Nell, Otis]), 'Nell', 'the first in the row wins a tie')
  assert.equal(on([Pearl, Otis, Nell]), 'Otis')
  assert.equal(on([Nell, Otis, Gus]), 'Gus')
  // A line the plan needs later stays free if another one helps, and even if none does.
  const later = chalk(6, 2, { lane: 4, rail: 1, nudge: 0 })
  assert.equal(on([Nell, Gus], [undefined, undefined, later]), 'Nell')
  assert.equal(on([Gus], [undefined, undefined, later]), undefined)
  // Nobody helps: a chute of the player's own, and nobody has thrown that yet.
  for (let i = 0; i < 40; i++) {
    const shot = aimed(g, [Pearl], [], R)
    assert.deepEqual([shot.line, shot.nudge], [undefined, 0])
    assert.notEqual(word({ ...shot, ball: 0 }), word(Pearl))
  }
  // Whoever rubs the name out gets the same, however good the line is.
  assert.equal(aimed(g, [Nell, Otis], [], R, true).line, undefined)
  // What a ball has lit is no reason to light it again.
  const past = advance(g, drop(moon))
  const [again, other] = [chalk(2, 1, lights(1, [0])), chalk(3, 1, lights(1, [3], down(2)))]
  assert.equal(aimed(past, [again, other], [], R).line?.id, 3)
  assert.equal(aimed(past, [again], [], R).line, undefined)
})

test('a plan stops where a ball of another kind has changed what its next line is good for', () => {
  const g = begin()
  const [moon, star] = [chalk(2, 0, lights(0, [0], down(0))), chalk(3, 1, lights(1, [3], down(1)))]
  const plan = [moon, star]
  assert.equal(spoilt(advance(g, drop(moon)), plan), '', 'all went as it was pencilled')
  assert.equal(spoilt(advance(g, drop(lights(0, []))), [undefined, star]), '')
  assert.equal(spoilt(advance(g, drop(lights(0, [0], down(1)))), [undefined, star]), 'its chute is shut')
  assert.equal(spoilt(advance(g, drop(lights(0, [3]))), [undefined, star]), 'what it lights is lit already')
  // A line that was never to light anything is as good as it was.
  const wide = chalk(4, 1, lights(1, []))
  assert.equal(spoilt(advance(g, drop(moon)), [moon, wide]), '')
  assert.equal(spoilt(advance(g, drop(moon)), [moon]), '', 'and nothing is asked of a ball without one')
  const nudge = begin('nudge')
  const pushed = chalk(3, 1, { lane: 4, rail: 1, nudge: 1 })
  const spent = drop({ lane: 0, rail: 1, nudge: -1 })
  assert.equal(spoilt(advance(nudge, spent), [undefined, pushed]), 'the one nudge is spent')
  // A line further on that the last ball has cost its chute or the nudge stops the plan as well,
  // while there are balls left to do something about it.
  const again = chalk(3, 1, lights(1, [0]))
  const [left, right] = [3, 4].map((lane) => chalk(4, 3, lights(3, [6], down(lane))))
  const shuts = drop(lights(0, [3], down(3)))
  assert.equal(spoilt(advance(g, shuts), [undefined, again, undefined, left]), 'ball 4 has lost its chute')
  assert.equal(spoilt(advance(g, drop(lights(0, []))), [undefined, again, undefined, left]), '')
  assert.equal(
    spoilt(advance(nudge, drop({ ...lights(0, []), nudge: 1 })), [
      undefined,
      again,
      undefined,
      { ...left, nudge: 1 },
    ]),
    'ball 4 has lost its nudge',
  )
  // That is said once, and the next ball after it goes by itself.
  const third = chalk(5, 2, { lane: 4, rail: 1, nudge: 0 })
  assert.equal(spoilt([shuts, drop(again)].reduce(advance, g), [undefined, again, third, left]), '')
  // It is no loss where that ball has lit what the line was for, or where another line does.
  assert.equal(spoilt(advance(g, drop(lights(0, [6], down(4)))), [undefined, again, undefined, right]), '')
  const both = { ...again, lit: [0, 6] }
  assert.equal(spoilt(advance(g, shuts), [undefined, both, undefined, left]), '')
})

test('the four tabs say what each ball adds, and never the same symbol twice', () => {
  const moon = chalk(2, 1, lights(1, [0]))
  const again = chalk(3, 2, lights(2, [0]))
  const g = begin()
  const said = (plan: Plan) =>
    [
      ...tabs({ game: g, at: 0, lit: [], plan, lines: [moon, again], crew: [2, 3] }).matchAll(
        /aria-label="(Ball[^"]*)"/g,
      ),
    ].map((m) => m[1])
  assert.deepEqual(said([]), ['Ball 1, next', 'Ball 2, chalk on it: 1', 'Ball 3, chalk on it: 1', 'Ball 4'])
  assert.deepEqual(said([undefined, moon, again]), [
    'Ball 1, next',
    'Ball 2, pencilled in to light top moon',
    'Ball 3, pencilled in to light nothing new',
    'Ball 4',
  ])
})

test('where ball 1 is your own its tab, its glass, the plate and the help say so', () => {
  const own = begin('own')
  const lines = [chalk(2, 1, lights(1, [0])), chalk(2, 2, lights(2, [0]))]
  const strip = (game: Game, o: Partial<Parameters<typeof tabs>[0]> = {}) =>
    [
      ...tabs({ game, at: 0, lit: [], lines, crew: [2], ...o }).matchAll(
        /aria-label="(Ball[^"]*)".*?<span>(.*?)<\/span>/g,
      ),
    ].map((m) => [m[1], text(m[2])])
  assert.deepEqual(strip(own)[0], ['Ball 1, your own, next', 'yours'])
  assert.deepEqual(strip(own)[1], ['Ball 2, chalk on it: 1', ''])
  assert.deepEqual(strip(begin())[0], ['Ball 1, next', ''])
  // A look round starts after it, and it says why.
  const look = start(seed, undefined, { ...rules('own'), look: 1 })
  assert.deepEqual(
    strip(look, { from: 1, lines: [] }).map(([says]) => says),
    ['Ball 1, your own', 'Ball 2, next', 'Ball 3', 'Ball 4'],
  )
  // Nobody's chalk is on it, and there is one thing to know before it is thrown.
  const under = (game: Game, more: Partial<Parameters<typeof chips>[0]> = {}) =>
    text(chips({ game, lines, plan: [], crew: [2], at: 0, ...more }))
  assert.equal(under(own), 'This one is your own. Leave the other balls their chutes.')
  const [two, three] = [1, 3].map((lane, i) => chalk(2, i + 1, { lane, rail: 1, nudge: 0 }))
  assert.equal(under(own, { plan: [undefined, two] }), 'This one is your own. Your plan needs chute 2.')
  assert.equal(
    under(own, { plan: [undefined, two, three] }),
    'This one is your own. Your plan needs chutes 2 and 4.',
  )
  assert.equal(under(begin()), 'No chalk on this ball yet.')
  assert.equal(under(own, { back: {} }), 'This one was your own.')
  // What anybody threw is shown once a run is over, and from then on it is chalk like any other.
  const first = chalk(2, 0, lights(0, [0]))
  assert.equal(strip(own, { lines: [first] })[0][0], 'Ball 1, next, chalk on it: 1')
  const plateSays = (house: House, shown?: boolean) =>
    text(page.lockPlate(rules(house), page.bare(rules(house)), false, '', shown))
  assert.equal(plateSays('own'), 'Light the top row Ball 1 is your own.', 'on the one line there is for it')
  assert.equal(plateSays('own', true), 'Light the top row Ball 1 was everybody’s own.')
  assert.equal(plateSays('left', true), plateSays('left'))
  // Every night's help has a sentence on it, and that night's says which balls a look is at.
  for (const house of [undefined, true])
    assert.match(text(page.guidePanel(day, house)), /On some nights ball 1 is your own/)
  assert.match(text(page.guidePanel(day)), /Two free balls: 1 and 2, or 3 and 4\./)
  assert.match(text(page.guidePanel(day, true)), /Two free balls: 2 and 3, or 3 and 4\./)
  assert.match(text(page.measuredPanel(day, true)), /The way works whatever your ball lights, as long as/)
  assert.match(
    text(page.measuredPanel(day, true)),
    /set by lot .* stays out of the chutes .* Plan balls 2 to 4 and/,
  )
  assert.doesNotMatch(text(page.measuredPanel(day)), /ball 1/i)
})

test('a chip says who threw a shot and what it lights, and says no points', () => {
  const moon = { ...chalk(2, 1, lights(1, [0])), standin: true as const }
  const again = chalk(3, 2, lights(2, [0]))
  const g = begin()
  const under = chips({ game: g, lines: [moon, again], plan: [], crew: [2, 3], at: 1 })
  assert.match(under, /aria-label="Dot, stand-in: lights top moon"/)
  assert.ok(!under.includes(word(again)), 'chalk hangs on its own ball')
  assert.doesNotMatch(text(under), /\d/, 'and says no points')
  // A dark ball says who gets it, where that is settled, and else only that it is dark.
  const dark = (at: number, more: Partial<Parameters<typeof chips>[0]> = {}) =>
    text(chips({ game: g, lines: [moon], plan: [], crew: [2], at, ...more }))
  const invited = 'No chalk on this ball yet. Whoever looks round next gets it.'
  assert.deepEqual(
    [2, 3].map((at) => dark(at, { next: 2 })),
    [invited, invited],
  )
  assert.equal(dark(3), 'No chalk on this ball yet.')
  assert.equal(dark(3, { next: 0 }), 'No chalk on this ball yet.')
  // Once a vault is done with that is no news of any use, but what became of it is.
  assert.equal(dark(3, { back: { opened: true } }), 'Nobody needed this ball.')
  assert.equal(dark(3, { back: {} }), 'Nobody looked at this ball.')
  // Mabel's are nobody's advice. The glass says so, and so does the question mark.
  const hers = chalk(0, 1, lights(1, [0]), 'Mabel')
  const rung = chips({ game: g, lines: [hers], plan: [], crew: [], at: 1 })
  assert.match(text(rung), /Mabel at random/)
  assert.match(rung, /aria-label="Mabel, at random: lights top moon"/)
  const help = text(page.guidePanel(day))
  assert.match(
    help,
    /nobody’s glass but yours, picked at random and no advice, unless the glass says that she looked them up/,
  )
  // When she rings and what she brings takes two sentences to tell, and no more.
  const rule = /Mabel, at .*?(?= Once your first)/.exec(help)![0]
  assert.equal(rule.match(/[.!?](?= |$)/g)?.length, 2)
  // On a night she has looked them up both of hers say so, and neither says which it is. How
  // many of them work is said once, and not of a run that has begun.
  const pair = [hers, chalk(0, 1, lights(1, []), 'Mabel')]
  const known = chips({ game: g, lines: pair, plan: [], crew: [], at: 1, works: true })
  assert.deepEqual(
    [known.match(/<small class="si">looked up</g)?.length, /random|works/.test(known)],
    [2, false],
  )
  assert.match(page.lookedUp, /On each ball at least one of these works\./)
  assert.match(rule, /which she tries on your first night and after three that held\.$/)
  // Whoever threw the very same shot after them is on it as well.
  const both = { ...again, also: [{ id: 1, name: 'Me', you: true as const }] }
  const two = chips({ game: g, lines: [both], plan: [], crew: [2, 3], at: 2 })
  assert.match(two, /aria-label="Dot and You: lights top moon"/)
  assert.match(text(two), /Dot \+1/)
  // A line that takes a nudge says which way. Whoever points the same chute without it gets
  // another ball.
  const pushed = chalk(
    2,
    1,
    lights(1, [0], (s) => !!s.nudge),
  )
  const on = (house: House) => chips({ game: begin(house), lines: [pushed], plan: [], crew: [2], at: 1 })
  const way = pushed.nudge < 0 ? 'left' : 'right'
  for (const house of ['nudge', 'none'] as const) assert.match(text(on(house)), RegExp('nudge ' + way))
  assert.match(on('none'), RegExp(`lights top moon, with a nudge to the ${way}"`))
  assert.doesNotMatch(text(under), /nudge/)
  // A chute that has been used is shut, and what is lit already is struck out.
  const past = advance(g, drop(lights(0, [0], down(moon.lane))))
  assert.match(chips({ game: past, lines: [moon], plan: [], crew: [2], at: 1 }), /class="chip"[^>]* disabled/)
  assert.match(chips({ game: past, lines: [again], plan: [], crew: [2], at: 2 }), /<em><s>/)
})

test('Drop says whose chalk it goes down, or that it is a shot of your own', () => {
  const g = begin()
  const l = chalk(2, 0, lights(0, [0]))
  const says = (more: Partial<Parameters<typeof controls>[0]>) =>
    text(controls({ game: g, rail: 1, ...more }))
  assert.equal(says({ follow: l }), 'Rail Drop on Dot’s chalk')
  assert.equal(says({ follow: { ...l, standin: true } }), 'Rail Drop on Dot’s chalk (stand-in)')
  assert.equal(says({ follow: { ...l, you: true } }), 'Rail Drop on your own chalk')
  assert.equal(says({ own: 'hand', helps: true }), 'Rail Drop a shot of your own')
  // Where nobody has aimed it the button throws it somewhere, and says no more than that.
  assert.equal(says({ own: 'lot' }), 'Rail Drop no chalk helps: at random')
  assert.equal(says({ own: 'lot', helps: true }), 'Rail Drop no chalk fits: at random')
  assert.equal(says({ own: 'yours' }), 'Rail Drop your own ball: at random')
  assert.equal(says({ own: 'off', helps: true }), 'Rail Drop off the chalk: at random')
  // It says so as well when it is in the way of the plan.
  assert.equal(says({ own: 'hand', needed: 2 }), 'Rail Drop ball 3 needs this chute')
  assert.equal(says({ own: 'hand', needed: 'chalk' }), 'Rail Drop a sure way needs this chute')
  assert.equal(says({ follow: l, needed: 2 }), 'Rail Drop ball 3 needs this chute')
  assert.equal(says({}), 'Rail Drop', 'a look round has no chalk to go by')
  // A line that lights only what is lit is a ball wasted, and nobody has to find out.
  const past = advance(g, drop(lights(0, [0], down(0))))
  assert.equal(
    says({ game: past, follow: chalk(2, 1, lights(1, [0])) }),
    'Rail Drop on Dot’s chalk, nothing new',
  )
  // While the plan plays itself there is a way to stop it, and printing it again starts nothing anew.
  const fuse = controls({ game: g, rail: 1, beat: { ms: 2000, gone: 640.4 }, follow: l })
  assert.match(fuse, /today:hold/)
  assert.match(fuse, /--fuse:2000ms;--gone:-640ms/)
  assert.match(page.hold(true), /aria-pressed="true"/)
})

/** What stands under a button of the offer. */
const under = (html: string) =>
  [...html.matchAll(/<b>(.*?)<\/b><small>(.*?)<\/small>/g)].map(([, name, says]) => name + ': ' + says)

test('the big button says what comes of only pressing Drop, or what the plan does', () => {
  const then = { back: true, says: '' }
  const l = chalk(2, 0, lights(0, [0]))
  const says = (open: number, ball = 0, plan: Plan = [], ends = 0) =>
    under(offer({ drop: { open, ball }, plan, ends, then }))[0]
  assert.equal(says(0.42), 'Crack it now: just drop: about 4 times in 10')
  assert.equal(says(0.97), 'Crack it now: just drop: nearly every time')
  assert.equal(says(0.12), 'Crack it now: just drop: about once in 10')
  assert.equal(says(0.02), 'Crack it now: just drop: hardly ever')
  // What is certain is said as such, and on which ball where that is known too.
  assert.equal(says(1, 4), 'Crack it now: just drop: it opens on ball 4')
  assert.equal(says(1), 'Crack it now: just drop: it opens')
  assert.equal(says(0), 'Crack it now: just drop: it stays shut')
  // The plan is in the player's hand, so it goes before the figure.
  assert.equal(says(1, 2, [l, l], 2), 'Crack it now: your plan opens it on ball 2')
  assert.equal(says(1, 0, [undefined, l], 2), 'Crack it now: your plan opens it by ball 2')
  assert.equal(says(0.42, 0, [l]), 'Crack it now: your plan and just drop: about 4 times in 10')
  assert.equal(says(0, 0, [l]), 'Crack it now: your plan and just drop: it stays shut')
  assert.equal(says(0, 0, [l, l, l, l]), 'Crack it now: this plan cannot open it')
})

test('coming back later is for something, or the button is only the way out', () => {
  const says = (
    odds: Partial<Glass['odds']>,
    friends = 0,
    o: Partial<Parameters<typeof page.coming>[1]> = {},
  ) => {
    const then = page.coming({ odds: { now: 0.42, sure: 0, ...odds }, friends }, { old: false, ...o })
    return under(offer({ drop: { open: 0.42, ball: 0 }, plan: [], ends: 0, then }))[1]
  }
  const later = 'Come back later: '
  const out = 'Back to the paper: '
  /** With one friend in, and with three. */
  const come = (one: number, three: number, shorter = 0.4) => ({
    friends: [
      { friends: 1, open: one, shorter: 0 },
      { friends: 3, open: three, shorter },
    ],
  })
  // Measured the same way as what stands on the other button, up or down.
  assert.equal(says(come(0.61, 0.74)), later + 'about 6 with one friend in, 7 with three')
  assert.equal(says(come(0.61, 0.74), 1), later + 'about 6 with one more friend in, 7 with three')
  assert.equal(
    says({ now: 0.7, ...come(0.81, 0.97) }),
    later + 'about 8 with one friend in, nearly always with three',
  )
  // One night's friends can make the choice harder, and that is said as well.
  assert.equal(says({ now: 0.92, ...come(0.8, 0.8) }), later + 'about 8 with one friend in')
  // A figure that stays what it was is not said twice.
  assert.equal(says(come(0.44, 0.61)), later + 'about 6 with three friends in')
  assert.equal(says(come(0.61, 0.62)), later + 'about 6 with one friend in')
  assert.equal(says(come(0.4, 0.44), 2), later + 'about the same with three more friends in')
  const one = { friends: [{ friends: 1, open: 0.6, shorter: 0 }] }
  assert.equal(says(one), later + 'about 6 with one friend in')
  // Where it stays as it is a shorter way may be worth the wait, if there is any. However
  // small the figure is, it is the reason to wait or not to.
  const waits = (shorter: number) => says({ now: 0.8, sure: 3, ...come(0.8, 0.8, shorter) }, 1)
  const shorter = later + 'with three more friends, a shorter way '
  assert.deepEqual(
    [0.4, 0.2, 0].map(waits),
    ['about 4 times in 10', 'about 2 times in 10', 'hardly ever'].map((x) => shorter + x),
  )
  // Nobody is sent away to wait for nothing.
  assert.equal(says({}, 2), out + 'everybody has been')
  assert.equal(says({}), out + 'nobody else is coming')
  assert.equal(says({}, 2, { old: true }), out + 'that night is over')
  // The evening of a demo has brought everybody who comes.
  const demo = { now: 0, over: true, crew: { code: 'ABCDEFGHJK', name: 'Night Shift' } }
  assert.equal(says(one, 2, { demo }), out + 'everybody has been')
  assert.equal(says(one, 2, { demo: { ...demo, over: false } }), later + 'about 6 with one more friend in')
})

test('the riddle says how far the chalk goes and never which line to take', () => {
  const g = begin()
  const [moon, star] = [chalk(2, 0, lights(0, [0])), chalk(3, 1, lights(1, [3]))]
  const bolt = chalk(4, 3, lights(3, [6]))
  const nothing = chalk(5, 2, lights(2, []))
  const says = (lines: Chalk[], sure = 0, plan: Plan = [], ends = 0, game = g) =>
    text(page.riddle({ game, lines, sure, plan, ends }))
  const tap = ' Tap a name to use that shot.'
  assert.equal(
    says([moon, star, bolt], 3),
    'The chalk can open this lock in three. It does not say with which lines.' + tap,
  )
  // Without a certain way: what is missing, and where nobody has been.
  const not = 'No sure way yet: no chalk '
  assert.equal(says([moon, star]), not + 'lights the bolt, and none is on balls 3 and 4.' + tap)
  assert.equal(says([moon]), not + 'lights the star or the bolt, and none is on balls 2, 3 and 4.' + tap)
  assert.equal(says([moon, star, nothing, chalk(4, 3, lights(3, []))]), not + 'lights the bolt.' + tap)
  assert.equal(says([moon, star, bolt]), not + 'is on ball 3.' + tap)
  assert.equal(says([nothing]), not + 'lights any of it, and none is on balls 1, 2 and 4.' + tap)
  assert.equal(
    says([moon, star, nothing, bolt]),
    'No sure way yet: every symbol has been lit, but not all in one go.' + tap,
  )
  // With a plan it is about the plan: whether it works, whether there is a shorter way,
  // and what four balls that cannot do it leave out.
  const all = [moon, star, nothing, bolt]
  assert.equal(says(all, 3, all, 4), 'Your plan works. The chalk has a shorter way, in three.')
  assert.equal(says(all, 4, all, 4), 'Your plan works, and the chalk has no shorter way.')
  const four = [moon, star, nothing, nothing]
  assert.equal(says(all, 4, four), 'This plan does not light the bolt. The chalk can open this lock in four.')
  assert.equal(says(all, 0, four), 'This plan does not light the bolt. The chalk has no sure way yet.')

  // Where ball 1 is the player's own nobody is missing on it, and three lines are a whole plan.
  const theirs = (lines: Chalk[], sure = 0, plan: Plan = [], ends = 0) =>
    says(lines, sure, plan, ends, begin('own'))
  const more = chalk(2, 2, lights(2, [0]))
  assert.equal(
    theirs([star, more, bolt], 4),
    'The chalk can open this lock in four if ball 1 keeps out of its way.' + tap,
  )
  assert.equal(theirs([star, nothing, bolt]), not + 'lights the moon.' + tap)
  assert.equal(theirs([star, more]), not + 'lights the bolt, and none is on ball 4.' + tap)
  assert.equal(
    theirs([star, more, bolt], 4, [undefined, star, more, bolt], 4),
    'Your plan works as long as ball 1 stays out of its chutes, and the chalk has no shorter way.',
  )
  assert.equal(
    theirs([star, nothing, bolt], 0, [undefined, star, nothing, bolt]),
    'This plan does not light the moon, so ball 1 has to. The chalk has no sure way yet.',
  )
  assert.equal(
    theirs([star, nothing, bolt], 0, [undefined, star, undefined, bolt]),
    not + 'lights the moon.' + tap,
  )
  // Whoever goes back for that vault finds chalk on ball 1, and it is a ball like the others.
  assert.equal(says([moon, star], 0, [], 0, begin('own')), says([moon, star]))
})

// ---- The day ----------------------------------------------------------------------
test('one button follows from where the night stands', () => {
  const at = (x: Parameters<typeof step>[0]) => orders[step(x)]
  assert.equal(at({ stage: 'look' }), 'Look round')
  assert.equal(at({ stage: 'look', playing: 'look' }), 'Back to your look')
  assert.equal(at({ stage: 'look', playing: 'look', unsigned: true }), 'Sign your chalk')
  assert.equal(at({ stage: 'glass' }), 'Read the chalk')
  assert.equal(at({ stage: 'glass', playing: 'crack' }), 'Back to the vault')
  assert.equal(at({ stage: 'done' }), 'Done for today', 'there is no room behind the lock')
  assert.equal(
    at({ stage: 'done', playing: 'crack' }),
    'Back to the vault',
    'but one that held can be gone back for',
  )
  // A run of the other kind in this browser is no reason to go back to it.
  assert.equal(at({ stage: 'glass', playing: 'look' }), 'Read the chalk')
})

const day = '2026-12-28'
const crew = { code: 'ABCDEFGHJK', name: 'Quiet Owls' }
const dot = { id: 2, name: 'Dot', standin: true as const }
const moth = { id: 3, name: 'Velvet Moth' }
const daily = (more: Partial<Daily> = {}): Daily => ({
  day,
  seed,
  rules: rules(),
  stage: 'glass',
  from: 0,
  seen: [0, 1],
  looks: [{ ...dot, from: 2, at: Date.UTC(2026, 11, 28, 14, 10) }],
  ...more,
})
const went = (ball: number, by: Result['by'] = [null], more: Partial<Result> = {}): Result => ({
  ball,
  by,
  on: { friends: 1, mabel: true },
  ...more,
})
type Been = Result | { ball: null; late?: true }
const table = (rows: [typeof dot | typeof moth, Been | undefined][], mine: Been = went(3)): Table => ({
  day,
  crew,
  sealed: false,
  rows: [
    { id: 1, name: 'Me', you: true, looked: true, ...mine },
    ...rows.map(([who, r]) => ({ ...who, you: false, looked: true, ...(r ?? { ball: null }) })),
  ],
})
const hour = () => '2:10 pm'

test('the paper tells what changed since it was read, chalk before the run and results after it', () => {
  const before = look({ daily: daily({ looks: [], seen: [0, 0] }) })
  assert.deepEqual(news(undefined, { daily: daily() }, 1, hour), [], 'a first reader has missed nothing')
  assert.deepEqual(news({ ...before, day: '2026-12-27' }, { daily: daily() }, 1, hour), [])
  assert.deepEqual(news(before, { daily: daily() }, 1, hour), [
    'Dot (stand-in) was the first to look at balls 3 and\u00a04. 2:10 pm.',
  ])
  // The latest is told last, and one label does for stand-ins who come together.
  const { looks } = daily()
  const both = { ...looks[0], id: 4, name: 'Nell' }
  const early = { ...moth, from: 0 as const, at: looks[0].at - 60000 }
  assert.deepEqual(news(before, { daily: daily({ looks: [...looks, both, early], from: 2 }) }, 1, hour), [
    'Velvet Moth was the first to look at balls 1 and\u00a02. 2:10 pm.',
    'Dot and Nell (stand-ins) looked at balls 3 and\u00a04. 2:10 pm.',
  ])
  // Where ball 1 is everybody's own the looks start at balls 2 and 3.
  const second = { ...looks[0], from: 1 as const }
  const theirs = daily({ rules: rules('own'), looks: [second], seen: [1, 0], from: 2 })
  // This player has had ball 3 as well, whichever two they were.
  assert.deepEqual(news(before, { daily: theirs }, 1, hour), [
    'Dot (stand-in) looked at balls 2 and\u00a03. 2:10 pm.',
  ])
  // What a friend found is the reason to come back. It goes by symbol, never by ball.
  const finds = [{ ...looks[0], found: [0, 6] }, both]
  assert.deepEqual(news(before, { daily: daily({ looks: finds.slice(0, 1) }) }, 1, hour), [
    'Dot (stand-in) was the first to look at balls 3 and\u00a04, and found the moon and the bolt. 2:10 pm.',
  ])
  assert.deepEqual(news(before, { daily: daily({ looks: finds, from: 2 }) }, 1, hour), [
    'Dot and Nell (stand-ins) looked at balls 3 and\u00a04, and Dot found the moon and the bolt. 2:10 pm.',
  ])
  const done = daily({ stage: 'done', crack: { ...went(3), actions: [] } })
  const seen = look({ daily: done, table: table([[dot, undefined]]) })
  const now = {
    daily: done,
    table: table([
      [dot, went(2, [1, 1])],
      [moth, went(0, [1, null, null, null])],
      [{ id: 5, name: 'Lefty', standin: true }, went(2, [2, 1])],
      [{ id: 6, name: 'Nell' }, went(2, [1, 2])],
    ]),
  }
  // The table says that a vault held. The news says that somebody has been, and where to see it.
  assert.deepEqual(news(seen, now, 1, hour), [
    'Dot (stand-in) cracked it on ball 2, with two balls on your chalk.',
    'Velvet Moth has been in. How it went is in the table.',
    'Lefty (stand-in) cracked it on ball 2, down your line.',
    'Nell cracked it on ball 2, with one ball on your chalk.',
  ])
  assert.deepEqual(news(look(now), now, 1, hour), [], 'and tells it once')
  // The last line is about whoever came last, which is who the glass opens on.
  const order = [1, 6, 5, moth.id, 2].map((id) => ({ id, name: '', ball: 0 }))
  const openings = { day, runs: order, lines: [] }
  assert.deepEqual(
    news(seen, { ...now, openings }, 1, hour).map((x) => x.split(' ')[0]),
    ['Nell', 'Lefty', 'Velvet', 'Dot'],
  )
  assert.match(news(seen, { ...now, openings }, 1, hour)[2], /been in\. Their four balls are on the glass\.$/)
})

test('a friend who goes in first is news, and how it went is not', () => {
  const row = (who: { id: number; name: string }, cracked: boolean) => ({
    ...who,
    you: who.id === 1,
    looked: true,
    cracked,
  })
  const nell = { id: 4, name: 'Nell' }
  const shut = (...been: number[]): Table => ({
    day,
    crew,
    sealed: true,
    rows: [{ id: 1, name: 'Me' }, dot, moth, nell].map((who) => row(who, been.includes(who.id))),
  })
  const { looks } = daily()
  const at = (...been: number[]) => ({ daily: daily({ looks }), table: shut(...been) })
  const until = ' How it went stays sealed until you have had your go.'
  assert.deepEqual(news(look(at()), at(moth.id), 1, hour), ['Velvet Moth has been in.' + until])
  assert.deepEqual(news(look(at(moth.id)), at(moth.id), 1, hour), [], 'and is told once')
  assert.deepEqual(news(look(at(moth.id)), at(moth.id, dot.id, nell.id), 1, hour), [
    'Dot (stand-in) and Nell have been in.' + until,
  ])
  // The front page goes on saying it, but never twice on one page.
  const says = (o: Partial<Paper>) => text(frontPage(paper({ glass: glass(), table: shut(moth.id), ...o })))
  const been = /Velvet Moth has been in\. How it went stays sealed until you have had your go\./g
  assert.equal(says({}).match(been)?.length, 1)
  assert.equal(says({ step: 'look', daily: daily({ stage: 'look' }) }).match(been)?.length, 1)
  assert.equal(says({ news: news(look(at()), at(moth.id), 1, hour) }).match(been)?.length, 1)
  assert.doesNotMatch(says({ table: shut() }), /been in/)
  // Not a word of what came of it.
  assert.doesNotMatch(says({}), /held|cracked|opened/i)
  // Whoever was read about before the run is no news after it.
  const done = daily({ stage: 'done', crack: { ...went(3), actions: [] } })
  const after = { daily: done, table: table([[moth, went(2)]]) }
  assert.deepEqual(news(look(at(moth.id)), after, 1, hour), [])
})

test('the next morning tells what came of last night once the player had left, in two lines', () => {
  const nell = { id: 4, name: 'Nell' }
  const lefty = { id: 5, name: 'Lefty' }
  const open = { stage: 'done' as const, ball: 3 }
  const shut = { stage: 'done' as const, ball: 0 }
  const crack = { stage: 'done' as const, crack: { ...went(3), actions: [] } }
  const seen = look({ daily: daily(crack), table: table([[dot, went(2)]]) })
  const says = (rows: Parameters<typeof table>[0], mine: Parameters<typeof overnight>[3] = open) =>
    overnight(seen, table([[dot, went(2)], ...rows]), 1, mine)
  assert.deepEqual(says([]).lines, [], 'nothing happened, or they had read it')
  assert.deepEqual(says([[moth, undefined]]).lines, [], 'and nobody is missed')
  assert.deepEqual(says([[moth, went(3, [2, null, 1])]]), {
    lines: ['Velvet Moth opened it on ball 3, down your line.'],
    friends: 1,
    who: moth.id,
  })
  // The player's own line first, and then the fewest balls.
  const two: Parameters<typeof table>[0] = [
    [moth, went(2)],
    [nell, went(4, [1, 1, null, 2])],
  ]
  assert.deepEqual(says(two).lines, [
    'Nell opened it on ball 4, with two balls on your chalk.',
    'Velvet Moth opened it on ball 2.',
  ])
  assert.deepEqual(says([...two, [lefty, went(0)]]).lines, [
    'Nell opened it on ball 4, with two balls on your chalk.',
    'Velvet Moth and Lefty have been in too.',
  ])
  // A friend's vault that held is told as a visit, and only where it can be looked at.
  assert.deepEqual(says([[moth, went(0)]]).lines, [
    'Velvet Moth has been in too. Their four balls are on the glass.',
  ])
  assert.deepEqual(says([[moth, went(0)]], shut).lines, [
    'The vault is still shut, and you can go back for it.',
  ])
  assert.deepEqual(says([[moth, went(3)]], shut), {
    lines: ['Velvet Moth opened it on ball 3.', 'Yours is still shut, and you can go back for it.'],
    friends: 1,
    who: 0,
  })
  assert.deepEqual(says([], { ...shut, paid: 2 }).lines, [], 'nor is one that was opened late')
  // Somebody who only read that a friend had been in is told how it went.
  const [me, ...rest] = table([[dot, went(2)]]).rows.map(({ id, name, you, looked }) => ({
    ...{ id, name, you, looked },
    cracked: !you,
  }))
  const before = look({ daily: daily(), table: { day, crew, sealed: true, rows: [me, ...rest] } })
  assert.deepEqual(overnight(before, table([[dot, went(2)]]), 1, open).lines, [
    'Dot (stand-in) opened it on ball 2.',
  ])
  // Whoever has not had their go can still have it. They were promised not to hear how it went.
  const been: Parameters<typeof table>[0] = [
    [dot, went(2)],
    [moth, went(3)],
    [nell, went(0)],
    [lefty, undefined],
  ]
  for (const mine of [{ stage: 'glass' as const }, { stage: 'look' as const }, undefined]) {
    assert.deepEqual(overnight(before, table(been, { ball: null }), 1, mine), {
      lines: ['Velvet Moth and Nell have been in. How it went stays sealed until you have had your go.'],
      friends: 2,
      who: 0,
    })
    assert.deepEqual(overnight(before, table([[dot, went(2)]], { ball: null }), 1, mine).lines, [])
    assert.deepEqual(overnight(before, undefined, 1, mine).lines, [])
  }
  // The paper prints it over everything else, and calls a night before last by its day.
  const eve = { day: '2026-12-27', ...says([[moth, went(3)]]) }
  assert.match(
    text(frontPage(paper({ eve }))),
    /^Sunday|The Evening Racket Last night Velvet Moth opened it on ball 3\. See it on the glass Today/,
  )
  assert.match(text(frontPage(paper({ eve: { ...eve, day: '2026-12-25' } }))), /Friday night Velvet Moth/)
  assert.doesNotMatch(frontPage(paper({ eve: { ...eve, who: 0 } })), /today:eve/)
})

test('Mabel is news once, before the run, and with what she really brought', () => {
  const ring = (lines: number[], more: Partial<Daily> = {}) => ({
    daily: daily({ mabel: { lines }, ...more }),
  })
  const seen = look({ daily: daily() })
  const says = (lines: number[]) => news(seen, ring(lines), 1, hour).map((x) => x.replaceAll('\u00a0', ' '))
  assert.deepEqual(says([0, 0, 2, 1]), [
    'Mabel has rung from the telephone exchange, with two shots for ball 3 and one for ball 4. She picks them at random.',
  ])
  assert.deepEqual(says([0, 1, 0, 0]), [
    'Mabel has rung from the telephone exchange, with one shot for ball 2. She picks them at random.',
  ])
  const found = { daily: daily({ mabel: { lines: [0, 0, 2, 2], works: true } }) }
  assert.match(
    news(seen, found, 1, hour)[0],
    /two for ball.4\. She looked them up: at least one on each ball works\.$/,
  )
  assert.deepEqual(news(seen, { daily: daily() }, 1, hour), [], 'nothing to bring is nothing to tell')
  assert.deepEqual(news(look(ring([2, 2, 0, 0])), ring([2, 2, 0, 0]), 1, hour), [])
  const done = { stage: 'done' as const, crack: { ...went(3), actions: [] } }
  assert.deepEqual(news(seen, ring([2, 2, 0, 0], done), 1, hour), [], 'her shots are no use any more')
})

test('on a night that Mabel leaves to friends no page has a word of her', () => {
  const quiet = (more: Partial<Daily> = {}, next?: Glass['next']) => ({
    daily: daily({ looks: [], ...more }),
    glass: { ...glass({ friends: [{ friends: 1, open: 0.6, shorter: 0 }] }), next },
  })
  const [first, later] = [quiet({}, 2), quiet({ looks: daily().looks })]
  const asks = (at: typeof first, fresh = false) =>
    plea(at, { me: { id: 1, name: 'Me' }, crew: crew.name, fresh, url: '#today' })
  const card = { day, thrown: [], found: [], name: 'Me', signed: true, state: 'in' as const, problem: '' }
  const pages = [
    leavePanel({ ...card, crew, daily: first.daily, line: asks(first, true) }),
    chips({ game: begin(), lines: [], plan: [], crew: [], at: 2, next: 2 }),
    offer({
      drop: { open: 0.4, ball: 0 },
      plan: [],
      ends: 0,
      then: page.coming(first.glass, { old: false }),
    }),
    frontPage(paper({ ...first, line: asks(first) })),
    frontPage(paper({ ...later, news: news(look(first), later, 1, hour), line: asks(later) })),
  ]
  assert.match(text(pages[4]), /Since you left Dot \(stand-in\) was the first to look/)
  for (const html of pages) assert.doesNotMatch(html, /Mabel|telephone/)
  // Somebody back after weeks hears how it goes again, and it promises them no call.
  const back = frontPage(
    paper({ step: 'look', week: week({ back: [] }), daily: daily({ stage: 'look', looks: [] }) }),
  )
  assert.match(
    text(back),
    /You would be the first\..* On your first night Mabel, at the telephone exchange, rings/,
  )
})

test('before a look the paper says what is still to be found, by symbol and never by ball', () => {
  const looks = [moth, { id: 4, name: 'Nell' }, dot, { id: 5, name: 'Lefty' }, { id: 6, name: 'Finch' }].map(
    (who) => ({ ...who, from: 0 as const, at: 0 }),
  )
  const says = (n: number, job?: Daily['job']) => errand(daily({ looks: looks.slice(0, n), job }))
  assert.equal(says(0), 'Nobody has looked yet. You would be the first.')
  // It names them, or a crew of two would read that one of them has been.
  assert.equal(says(1, { missing: [0] }), 'Velvet Moth has looked. Nobody has shown a way to the moon yet.')
  assert.equal(
    says(3, { missing: [0, 6] }),
    'Velvet Moth, Nell and Dot (stand-in) have looked. Nobody has shown a way to the moon or the bolt yet.',
  )
  assert.equal(
    says(5, { missing: [0, 3, 6] }),
    'Velvet Moth, Nell, Dot (stand-in) and two more have looked. Nobody has shown a way to any of it yet.',
  )
  assert.equal(
    says(2, { way: 'shorter' }),
    'Velvet Moth and Nell have looked. Every symbol has been found. Nobody has shown a way in fewer balls yet.',
  )
  assert.equal(
    says(1, { way: 'any' }),
    'Velvet Moth has looked. Every symbol has been found. Nobody has shown a way to light them all yet.',
  )
  // To somebody who has yet to see one, a way means nothing.
  assert.equal(
    errand(daily({ looks: looks.slice(0, 2), job: { way: 'shorter' } }), true),
    'Velvet Moth and Nell have looked.',
  )
  // Nothing left to do is no reason to say that there is.
  assert.equal(says(2, {}), 'Velvet Moth and Nell have looked.')
  assert.equal(says(2), 'Velvet Moth and Nell have looked.')
  // During the look it follows what the player has just lit.
  const job = { missing: [0, 6] }
  assert.equal(unfound({ job, rules: rules() }, []), ' Nobody has shown a way to the moon or the bolt yet.')
  assert.equal(unfound({ job, rules: rules() }, [6]), ' Nobody has shown a way to the moon yet.')
  assert.equal(unfound({ job, rules: rules() }, [0, 6]), '')
  assert.equal(unfound({ rules: rules() }, []), '')
})

test('it says whose chalk a run went down', () => {
  const rows = table([[dot, undefined]]).rows
  assert.equal(
    credit([2, 1, 2, null], 1, rows),
    'Two balls on Dot’s chalk (stand-in), one on your own and one where nobody had been.',
  )
  assert.equal(credit([0], 1, rows), 'One ball on Mabel’s chalk.')
  assert.equal(credit([null, null], 1, rows), 'Two balls where nobody had been.')
  assert.equal(credit([9], 1, rows), 'One ball on a friend’s chalk.')
  // Where ball 1 is everybody's own it is told by itself, and what follows is about the others.
  assert.equal(
    credit([null, 2, 2, null], 1, rows, true),
    'Ball 1 was your own. Two balls on Dot’s chalk (stand-in) and one where nobody had been.',
  )
  assert.equal(credit([null, 1], 1, rows, true), 'Ball 1 was your own. One ball on your own chalk.')
  assert.equal(credit([null], 1, rows, true), 'Ball 1 was your own, and it was all it took.')
  // Whoever went back for it went down everybody's ball 1.
  assert.equal(credit([2, 1], 1, rows, true), credit([2, 1], 1, rows))
})

test('what beat the glass is said on the card, in the table and in the copied line', () => {
  const url = 'https://game.example/#today'
  const says = (ball: number, sure?: number) => [
    brag({ ball, sure }),
    beat({ ball, sure }),
    /cracked on ball \d(, )?(.*?)\. https/.exec(line({ day, ball, sure, url }))?.[2] ?? '',
  ]
  assert.deepEqual(says(2, 3), [
    'One ball better than the chalk.',
    'one better than the chalk',
    'one better than the glass',
  ])
  assert.deepEqual(says(2, 4), [
    'Two balls better than the chalk.',
    'two better than the chalk',
    'two better than the glass',
  ])
  assert.deepEqual(says(3, 0), [
    'Nobody’s chalk could open it. This run did.',
    'no chalk could open it',
    'when nothing on the glass could open it',
  ])
  // As good as the chalk, worse than it, held, or from before anybody took it down.
  for (const [ball, sure] of [
    [3, 3],
    [4, 3],
    [0, 0],
    [0, 3],
    [3, undefined],
  ])
    assert.deepEqual(says(ball!, sure), ['', '', ''])
})

test('the copied line says how it went and gives nothing away', () => {
  const url = 'https://game.example/#today'
  assert.equal(
    line({ day, ball: 3, crew: 'Quiet Owls', url }),
    'Pin Bandits, Mon 28 Dec: cracked on ball 3. Quiet Owls. https://game.example/#today',
  )
  assert.equal(line({ day, ball: 0, url }), 'Pin Bandits, Mon 28 Dec: held. https://game.example/#today')
  // Friends hear whose chalk it was, and what is new to them is the player's own.
  const rows = table([[dot, undefined]]).rows
  const by = (ids: Result['by']) => thanks(ids, 1, rows)
  assert.equal(
    line({ day, ball: 3, thanks: by([2, null, 2]), crew: 'Quiet Owls', url }),
    'Pin Bandits, Mon 28 Dec: cracked on ball 3, with two balls on Dot’s chalk (stand-in) and one of my own. Quiet Owls. https://game.example/#today',
  )
  assert.equal(by([0, 9]), 'with one ball on Mabel’s chalk and one on a friend’s chalk')
  assert.equal(by([1, null, 2]), 'with one ball on Dot’s chalk (stand-in) and two of my own')
  assert.equal(by([null]), 'with one ball of my own')
  assert.match(line({ day, ball: 0, thanks: by([2, 2, 2, 2]), url }), /: held\. https/, 'nobody is blamed')
  // One played after its night was over cannot pass for that night's.
  assert.equal(
    line({ day, ball: 2, late: true, url }),
    'Pin Bandits, Mon 28 Dec: cracked on ball 2, late. https://game.example/#today',
  )
  // Not the picture, not a symbol and not a way in.
  const words = [...pictures.map((p) => p.name), 'moon', 'star', 'bolt', 'chute', 'reels', 'wheel']
  for (const ball of [0, 1, 2, 3, 4])
    for (const sure of [undefined, 0, 2, 4])
      for (const word of words)
        assert.ok(
          !line({ day, ball, sure, thanks: by([2, 1]), crew: 'Quiet Owls', url })
            .toLowerCase()
            .includes(word),
          word,
        )
})

test('after a look the line for the chat asks for what the night still wants', () => {
  const me = { id: 1, name: 'Copper Fox' }
  const [moon, star] = [lights(0, [0]), lights(1, [3])]
  const mine = [chalk(1, 0, moon), chalk(1, 1, star)]
  const bolt = chalk(moth.id, 3, lights(3, [6]))
  const magpie = { id: 4, name: 'Dapper Magpie', from: 2 as const, at: 2 }
  const moths = { ...moth, from: 2 as const, at: 3 }
  const says = (lines: Chalk[], more: Partial<Daily> = {}, fresh = true, rows?: Table) =>
    plea(
      { daily: daily({ looks: [], ...more }), glass: { ...glass(), lines }, table: rows },
      { me, crew: 'Quiet Owls', fresh, url: '#today' },
    )
  assert.equal(
    says(mine),
    'Copper Fox has the moon and the star. None of us has shown a way to the bolt. #today',
  )
  assert.equal(
    says([chalk(1, 0, lights(0, []))]),
    'Copper Fox has looked. None of us has shown a way to any of it. #today',
  )
  // Whoever had it first has it, and what two of them threw is chalked once for both.
  const also = [{ ...chalk(moth.id, 0, moon), also: [me] }, chalk(1, 1, star)]
  const dark = ' None of us has shown a way to the bolt. #today'
  assert.equal(
    says(also, { looks: [moths], at: 5 }, false),
    'Velvet Moth has the moon, and Copper Fox the star.' + dark,
  )
  assert.equal(says(also, { looks: [moths], at: 1 }), 'Copper Fox has the moon and the star.' + dark)
  assert.equal(
    says([mine[0], chalk(magpie.id, 3, lights(3, [6]))], { looks: [magpie] }),
    'Copper Fox has the moon, and Dapper Magpie the bolt. None of us has shown a way to the star. #today',
  )
  // Not every line of a big crew hangs, and it is no less found for that.
  assert.equal(
    says([mine[0]], { looks: [{ ...magpie, found: [6] }] }),
    'Copper Fox has the moon, and Dapper Magpie the bolt. None of us has shown a way to the star. #today',
  )
  // What Mabel rang in is on nobody else's glass, so a friend would look for it in vain.
  const hers = { ...chalk(0, 3, lights(3, [6])), name: 'Mabel' }
  assert.equal(says([...mine, hers]), says(mine))
  // What somebody had been missing goes to them, with a name under it.
  const all = [...mine, bolt]
  assert.equal(says(all, { looks: [moths], found: [3] }), 'Found your star, Velvet Moth. Copper Fox. #today')
  assert.equal(
    says(mine, { looks: [moths, magpie], found: [0, 3] }),
    'Found your moon and star, Velvet Moth and Dapper Magpie. None of us has shown a way to the bolt. Copper Fox. #today',
  )
  assert.match(
    says(all, { looks: [moths, magpie, daily().looks[0]], found: [3] }),
    /^Found your star, Quiet Owls\./,
  )
  // While whoever looks next gets two balls that nobody has thrown, it is about those.
  const first = (lines: Chalk[], more: Partial<Daily> = {}, next: Glass['next'] = 2) =>
    plea(
      { daily: daily({ looks: [], ...more }), glass: { ...glass(), lines, next } },
      { me, crew: 'Quiet Owls', fresh: true, url: '#today' },
    ).replaceAll('\u00a0', ' ')
  const may = 'Balls 3 and 4 may light the bolt. Who throws them?'
  assert.equal(first(mine), `Copper Fox has the moon and the star. ${may} #today`)
  assert.equal(first([...mine, hers]), first(mine))
  assert.equal(
    first([chalk(1, 0, lights(0, []))]),
    'Copper Fox has looked. Balls 3 and 4 may light the moon, the star or the bolt. Who throws them? #today',
  )
  const early = { ...moth, from: 0 as const, at: 3 }
  assert.equal(
    first(mine, { looks: [early], found: [3] }),
    `Found your star, Velvet Moth. ${may} Copper Fox. #today`,
  )
  // Not once somebody has thrown them, and not to a newcomer, who gets the first two.
  assert.equal(first(mine, { looks: [moths] }), says(mine, { looks: [moths] }))
  assert.equal(first(mine, {}, 0), says(mine))
  // And they may: on the locks that are dealt either half can light every symbol.
  for (let night = 0; night < 10; night++) {
    const dealt = vault('today-test', 20800 + night)
    const { want, lights: does, free, halves } = lockOf(dealt.seed, dealt.rules)
    const may = free(0)
    for (const half of halves)
      for (const i of want.keys())
        assert.ok(
          [half, half + 1].some((ball) => does[ball].some((mask, shot) => may[shot] && mask & (1 << i))),
        )
  }
  // Later on, and with nothing left to find, it is about the lock.
  const lit = 'Every symbol has been found. '
  assert.equal(says(all, { looks: [moths], found: [3] }, false), lit + 'Who opens it first? #today')
  assert.equal(says(all, { looks: [moths] }), lit + 'Who opens it first? #today')
  const shut = (...mates: { cracked: boolean; gone?: true }[]): Table => {
    const rows = mates.map((mate, i) => ({ ...[moth, magpie][i], you: false, looked: true, ...mate }))
    return { day, crew, sealed: true, rows: [{ ...me, you: true, looked: true, cracked: false }, ...rows] }
  }
  const [been, not] = [{ cracked: true }, { cracked: false }]
  const next = lit + 'Who is next? #today'
  assert.equal(says(all, { looks: [moths] }, true, shut(been, not)), next)
  // Once everybody has been in there is nobody left to ask, and only a find is worth a word.
  assert.equal(says(all, { looks: [moths] }, true, shut(been, been)), '')
  assert.equal(says(all, { looks: [moths] }, false, shut(been, { ...not, gone: true })), '')
  assert.match(says(all, { looks: [moths], found: [3] }, true, shut(been)), /^Found your star, Velvet Moth\./)
  // Never a ball that lights something, and never a chute.
  assert.doesNotMatch(says(all) + says(mine), /ball|chute|\d/)
})

const week = (over: Partial<Week> = {}): Week => ({
  crew,
  days: Array.from({ length: 7 }, (_, i) => ({
    day: '2026-12-' + (21 + i),
    sealed: false as const,
    rows: [{ id: 1, ball: null }],
  })),
  members: [],
  last: [],
  back: [],
  ...over,
})
const member = (id: number, played: number, opened: number, balls: number) => ({
  id,
  name: 'P' + id,
  you: id === 1,
  played,
  opened,
  balls,
})

test('a week is seven squares, and a late one is in lighter ink', () => {
  const w = week({ back: [{ day: '2026-12-22', seed, rules: rules(), stage: 'done', ball: 2, late: true }] })
  w.days[0] = { day: '2026-12-21', sealed: false, rows: [{ id: 1, ...went(4) }] }
  w.days[2] = { day: '2026-12-23', sealed: false, rows: [{ id: 1, ...went(0) }] }
  w.days[4] = { day: '2026-12-25', sealed: true, rows: [{ id: 1, cracked: false }] }
  assert.deepEqual(
    stamps(w, 1).map((s) => (s.late ? 'late ' : '') + s.ball),
    ['4', 'late 2', '0', 'null', 'null', 'null', 'null'],
  )
})

test('the crew’s week goes by locks opened, then by fewer balls, and names nobody who did not play', () => {
  const members = [
    member(1, 4, 3, 9),
    member(2, 4, 3, 8),
    member(3, 0, 0, 0),
    member(4, 4, 4, 15),
    member(5, 1, 0, 0),
  ]
  assert.deepEqual(
    ranked(members).map((x) => x.id),
    [4, 2, 1, 5],
  )
})

test('in the crew’s week nobody wins by the chalk they had to go by', () => {
  // The second goes in last of all, or only when the glass is full. The first opens as much
  // on less, and the third opens fewer and is still the furthest ahead of their chalk.
  const members = [
    { ...member(1, 4, 3, 9), chance: 2.1 },
    { ...member(2, 4, 3, 7), chance: 2.9 },
    { ...member(3, 4, 2, 6), chance: 0.8 },
  ]
  const order = (all: typeof members) => ranked(all).map((x) => x.id)
  assert.deepEqual(order(members), [3, 1, 2])
  // A difference that is too small to be printed decides nothing.
  assert.deepEqual(order([members[0], { ...members[1], chance: 2.1000001 }]), [2, 1])
  const html = text(done(went(3), { week: week({ members, last: members }) }))
  assert.match(html, /Name Opened Chalk alone Balls P3 2 of 4 0\.8 6 You 3 of 4 2\.1 9 P2 3 of 4 2\.9 7/)
  assert.match(html, /Whoever beats it by the most comes first\./)
  // An older league does not say what the chalk was good for.
  assert.doesNotMatch(text(done(went(3), { week: week({ members: [member(1, 4, 3, 9)] }) })), /Chalk alone/)
})

// ---- The paper -----------------------------------------------------------------------
const paper = (more: Partial<Paper> = {}): Paper => ({
  step: 'glass',
  daily: daily(),
  me: 1,
  crew,
  week: week(),
  news: [],
  ball: 1,
  old: false,
  unsent: [],
  over: false,
  now: Date.UTC(2026, 11, 28, 15),
  midnight: Date.UTC(2026, 11, 29),
  notice: '',
  line: '',
  copied: false,
  invite: '',
  ...more,
})
const glass = (odds: Partial<Glass['odds']> = {}): Glass => ({
  day,
  from: 0,
  lines: [],
  friends: 1,
  odds: { now: 0.4, sure: 0, ...odds },
})
/** The paper of a night that is done. */
const done = (r: Result, more: Partial<Paper> = {}, day: Partial<Daily> = {}, end?: End) =>
  clipping(
    paper({
      step: 'done',
      daily: daily({ stage: 'done', crack: { ...r, actions: [] }, ...day }),
      glass: glass(),
      table: table([[dot, went(2)]], r),
      line: line({ ...r, day: daily().day, url: '#today' }),
      ...more,
    }),
    end,
  )

test('a front page has one main button, and tells an old issue from today’s', () => {
  for (const at of ['look', 'looking', 'sign', 'glass', 'cracking'] as const) {
    const html = frontPage(
      paper({ step: at, glass: glass(), daily: daily({ stage: at === 'look' ? 'look' : 'glass' }) }),
    )
    assert.equal(html.match(/red main/g)?.length, 1, at)
    assert.ok(html.includes('Light the top row'), at)
    assert.ok(html.replaceAll('\n', ' ').includes(inside(day)), at)
    // The figures are for whoever has looked. A first page prints none.
    if (at === 'look') assert.doesNotMatch(html, /times in 10/)
  }
  assert.doesNotMatch(frontPage(paper()), /Back issue/)
  assert.match(frontPage(paper({ old: true })), /Back issue · /)
})

test('the front page says what the chalk can do in the words of the glass, and what it was before', () => {
  const says = (o: Partial<Paper>) => text(frontPage(paper(o)))
  assert.match(says({ glass: glass() }), /just dropping opens this lock about 4 times in 10\./)
  // While friends may still come it says what for. Here one has been.
  const friends = [
    { friends: 1, open: 0.6, shorter: 0 },
    { friends: 3, open: 0.7, shorter: 0 },
  ]
  assert.match(
    says({ glass: glass({ friends }) }),
    /opens this lock about 4 times in 10, and about 6 with one more friend in, 7 with three\./,
  )
  assert.match(
    says({ glass: glass({ sure: 3 }) }),
    /The chalk can open this lock in three balls\. It does not say with which lines\. Just dropping opens it about 4 times in 10\./,
  )
  // Where all of it is known, the paper says so as flatly as the button over the glass.
  assert.match(says({ glass: glass({ sure: 4, now: 1 }) }), /which lines\. Just dropping opens it\./)
  assert.match(says({ glass: glass({ sure: 4, now: 0 }) }), /which lines\. Just dropping leaves it shut\./)
  assert.match(
    says({ glass: glass({ sure: 4, now: 0.97 }) }),
    /which lines\. Just dropping opens it nearly every time\./,
  )
  assert.match(
    says({ glass: glass({ sure: 3 }), was: { now: 0.4, sure: 0 } }),
    /in three balls\. It does not say with which lines\. .* It was about 4 times in 10 when you left\./,
  )
  // A plan that opens it goes before that, and is not told that it does not know the lines.
  const planned = says({ glass: glass({ sure: 2 }), plan: 3 })
  assert.match(planned, /Your plan opens this lock on ball 3\. The chalk can do it in two balls\./)
  assert.doesNotMatch(planned, /which lines|[Jj]ust dropping/)
  assert.doesNotMatch(says({ glass: glass({ sure: 3 }), plan: 3 }), /The chalk can/)
  assert.match(
    says({ glass: glass({ sure: 3 }), daily: daily({ rules: rules('own') }) }),
    /in three balls if ball 1 keeps out of its way\. It does not say with which lines\./,
  )
  assert.doesNotMatch(
    says({ glass: glass(), was: { now: 0.41, sure: 0 } }),
    /when you left/,
    'nothing has changed',
  )
})

test('a stranger is told once who is who, how it goes and what the rule is', () => {
  const first = text(
    frontPage(paper({ step: 'look', me: 0, week: undefined, daily: daily({ stage: 'look' }) })),
  )
  assert.match(first, /The Pin Vault Works never paid its night shift/)
  assert.match(first, /each chute works once/)
  assert.match(first, /The same shot on the same ball always runs the same way/)
  assert.match(first, /Mabel, at the telephone exchange, rings with two shots/)
  assert.doesNotMatch(first, /random/, 'on a first night they are not')
  const back = [{ day: '2026-12-27', seed, rules: rules(), stage: 'done' as const, ball: 3 }]
  const later = text(
    frontPage(paper({ step: 'look', week: week({ back }), daily: daily({ stage: 'look' }) })),
  )
  assert.doesNotMatch(later, /never paid its night shift|How it goes/)
  // The question mark says it all again, and nothing of another game's.
  const guide = text(page.guidePanel(day))
  assert.match(guide, /each chute works once/)
  assert.doesNotMatch(guide, /chips|bonus|score|points/i)
})

test('the paper says who has looked, and that stand-ins are no friends', () => {
  const says = (o: Partial<Paper>, d: Partial<Daily> = {}) =>
    text(frontPage(paper({ step: 'look', ...o, daily: daily({ stage: 'look', seen: [1, 0], ...d }) })))
  const seat = { crew: { code: crew.code, name: 'Night Shift' } }
  const demo = { now: 0, over: false, crew: seat.crew }
  const newcomer = says({ me: 0, week: undefined, crew: undefined, demo }, seat)
  assert.match(newcomer, /Dot \(stand-in\) has looked\./)
  assert.match(
    newcomer,
    /There is a seat for you in Night Shift\. The stand-ins are played by this computer\./,
  )
  assert.match(says({}), /Dot \(stand-in\) has looked\./)
  const looks = [{ ...moth, from: 0 as const, at: 0 }]
  assert.match(says({}, { looks }), /Velvet Moth has looked\./)
  // The crew's table counts everybody who had been, and calls none of them a friend.
  assert.doesNotMatch(text(done(went(3))), /from \w+ friends?/)
  assert.match(text(done(went(3))), /You Ball 3 from one other and Mabel/)
  // Who has been in is told, and how it went is not.
  const been = {
    ...table([]),
    sealed: true as const,
    rows: [] as (Member & { looked: boolean; cracked: boolean })[],
  }
  been.rows = [
    { ...dot, you: false, looked: true, cracked: true },
    { ...moth, you: false, looked: true, cracked: false },
  ]
  assert.match(
    says({ table: been }),
    /Dot \(stand-in\) has been in\. How it went stays sealed until you have had your go\./,
  )
  assert.doesNotMatch(says({ table: { ...been, rows: been.rows.slice(1) } }), /been in/)
})

test('another night’s run is offered as what it wants: a ball, or a name', () => {
  const says = (nameless: boolean) => text(frontPage(paper({ left: { day: '2026-12-27', nameless } })))
  assert.match(says(false), /Your run of Sunday 27 December is where you left it\. Finish it/)
  assert.match(
    says(true),
    /Your two balls of Sunday 27 December want a name\. They are kept until you look round again\. Sign for them/,
  )
})

test('a friend’s invitation is offered to somebody who has signed already', () => {
  const host = { code: 'ABCDEFGHJK', name: 'Lucky Owls' }
  for (const html of [frontPage(paper({ host })), done(went(2, [2, 1]), { host })])
    assert.match(html, /data-cmd="today:join"[^>]*>Join Lucky Owls</)
  assert.doesNotMatch(frontPage(paper()), /today:join/)
})

test('a vault that held is told without a word of how near it was', () => {
  const held = went(0, [2, 1, null, null], { sure: 3 })
  const old = { old: true, news: [] }
  for (const html of [done(held), done(held, old), done(held, {}, {}, { state: 'in', problem: '' })]) {
    // Down to the crew's own small print.
    const says = text(html.split('today:copy')[0])
    assert.match(says, /The vault held/)
    assert.doesNotMatch(says, /close|nearly|almost|only|just|short|missing|one more|so near|unlucky/i)
    assert.match(says, new RegExp(owing(day).name + '.*is still owed'))
    assert.doesNotMatch(says, /Telegram|better than|could open it/)
  }
})

test('a vault that held says what stayed dark, and whether the chalk had a way', () => {
  const night = daily()
  const want = wanted({ twist: night.rules })
  const says = (actions: Action[], sure?: number) => wanting(night, { actions, sure })
  const all = list(want.map((id) => the(id, want))).replace('t', 'T')
  assert.equal(says([], 4), all + ' stayed dark, though the chalk could open this lock in four.')
  assert.equal(says([], 0), all + ' stayed dark, and the chalk had no sure way to open this lock.')
  assert.equal(says([]), all + ' stayed dark.')
  // What a ball did light is not among them.
  const lights = (s: (typeof shots)[number]) => shoot(night.seed, 0, s.lane, s.rail, s.nudge).hits
  const shot = shots.find((s) => want.filter((id) => lights(s).includes(id)).length === 1)!
  const left = want.filter((id) => !lights(shot).includes(id))
  const { lane, rail, nudge } = shot
  assert.equal(
    says([{ type: 'drop', lane, rail, nudge }]),
    list(left.map((id) => the(id, want))).replace('t', 'T') + ' stayed dark.',
  )
  assert.match(
    text(done(went(0, [2, 1, null, null], { sure: 3 }))),
    / stayed dark, though the chalk could open/,
  )
  assert.doesNotMatch(text(done(went(2, [2, 1], { sure: 3 }))), /stayed dark/)
})

test('one card ends a night: the stamp, the telegram, whose chalk, the crew and that it is done', () => {
  const next = { place: 2, blurb: 'Light the V.' }
  const html = done(
    went(2, [2, null], { sure: 3 }),
    { line: 'Pin Bandits.' },
    { payroll: 4, next, best: 2 },
    { state: 'in', problem: '' },
  )
  const says = text(html)
  const order = [
    'Cracked on ball 2',
    owing(day).says,
    'Four of the thirty paid so far.',
    'One ball on Dot’s chalk (stand-in) and one where nobody had been. One ball better than the chalk. Nobody can do it in fewer.',
    'Quiet Owls',
    'That’s today done.',
    'Tomorrow: Pirate’s Cove. Light the V.',
    'Pin Bandits.',
  ].map((part) => says.indexOf(part))
  assert.ok(
    order.every((at, i) => at >= 0 && (!i || at > order[i - 1])),
    String(order),
  )
  // No room, no take and nothing with a price.
  assert.doesNotMatch(says, /\bpoints?\b|\btake\b|\bchips\b|reels|wheel|safes|bonus|unlocked/i)
  assert.doesNotMatch(html, /choose:|frame:room/)
  assert.equal(tally(1), 'One of the thirty paid so far.')
  assert.equal(tally(nightly.length), 'All thirty are paid.')
})

test('a vault that held can be gone back for from the next day on, and paid late', () => {
  const held = went(0, [2, 1, null, null])
  const tonight = done(held)
  assert.match(text(tonight), /is still owed .* weeks\. Tomorrow you can go back, with everybody’s chalk\./)
  assert.doesNotMatch(tonight, /Go back for it/)
  const issue = done(held, { old: true })
  assert.equal(issue.match(/red main/g)?.length, 1)
  assert.match(issue, /data-cmd="today:glass"[^>]*>Go back for it</)
  assert.match(text(issue), /Try as often as you like, until Monday 4 January\./, 'seven nights on')
  // The card of the night itself says the same once its night is over.
  const turned = done(held, { old: true }, {}, { state: 'in', problem: '' })
  assert.match(turned, /data-cmd="frame:glass"[^>]*>Go back for it</)
  assert.doesNotMatch(text(turned), /Tomorrow|That’s today done|opens at midnight/)
  // A second go that holds is nobody's to keep. Its card offers another.
  const again = done(
    held,
    { old: true },
    {},
    { state: 'in', problem: '', again: { ...went(0, [1, 1, 1, 1]), actions: [] } },
  )
  assert.match(text(again), /Four balls on your own\./)
  assert.match(again, /data-cmd="frame:glass"[^>]*>Try it again</)
  // One that opened it pays, in lighter ink, and the night stays what it was.
  const paid = done(held, { old: true }, { paid: { ...went(3, [2, 1, 2]), actions: [] }, payroll: 2 })
  assert.match(paid, /class="verdict late">Cracked on ball 3</)
  assert.match(text(paid), /Telegram .* Two of the thirty paid so far\./)
  assert.match(text(paid), /Paid late\. Your week stays as it was\./)
  assert.match(text(paid), /You Held/)
  assert.doesNotMatch(paid, /Go back for it|Try it again/)
})

test('one old vault that is still shut is offered in one line, the one that held first', () => {
  const old = (n: number, stage: 'look' | 'glass' | 'done', more: Partial<Week['back'][number]> = {}) => ({
    day: '2026-12-' + n,
    seed,
    rules: rules(),
    stage,
    ...more,
  })
  /** The line itself, and the night it leads to. */
  const offered = (html: string) => {
    const [, to, says] = /class="plain shut" data-cmd="today:issue:([^"]*)"[^>]*>([^<]*)</.exec(html) ?? []
    return says && [text(says), to]
  }
  const held = old(25, 'done', { ball: 0 })
  const back = [old(27, 'look'), old(26, 'done', { ball: 3 }), held, old(21, 'done', { ball: 0 })]
  const front = (back: Week['back'], more: Partial<Paper> = {}) =>
    offered(
      frontPage(paper({ step: 'look', daily: daily({ stage: 'look' }), week: week({ back }), ...more })),
    )
  const last = (back: Week['back'], more: Partial<Paper> = {}, end?: End) =>
    offered(done(went(3), { week: week({ back }), ...more }, {}, end))
  // Before tonight's is done only one that held is worth a word, over the headline.
  assert.deepEqual(front(back), ['Friday’s vault held. Go back for it', '2026-12-25'])
  assert.deepEqual(front([old(27, 'done', { ball: 0 })])?.[0], 'Yesterday’s vault held. Go back for it')
  assert.deepEqual(front([old(21, 'done', { ball: 0 })])?.[0], 'Last Monday’s vault held. Go back for it')
  assert.equal(front(back.slice(0, 2)), undefined, 'one that was missed is no debt')
  assert.equal(front([{ ...held, paid: 2 }]), undefined)
  assert.equal(
    front([held], { left: { day: held.day, nameless: false } }),
    undefined,
    'one that is under way has a line of its own',
  )
  assert.equal(front([held], { old: true }), undefined)
  // After it any that is still shut will do, on the card and on the paper.
  for (const end of [undefined, { state: 'in' as const, problem: '' }]) {
    assert.deepEqual(last(back, {}, end), ['Friday’s vault held. Go back for it', '2026-12-25'])
    assert.deepEqual(last(back.slice(0, 2), {}, end), [
      'Want another? Yesterday’s vault is still shut',
      '2026-12-27',
    ])
  }
  assert.equal(last(back.slice(1, 2)), undefined, 'and with nothing shut there is no line')
  // The stamp of one that held leads there as well, until it is paid.
  const w = week({ back: [{ ...held, day: '2026-12-22' }] })
  w.days[1] = { day: '2026-12-22', sealed: false, rows: [{ id: 1, ...went(0) }] }
  const stamp =
    /<li class="held"[^>]*><button type="button" class="" data-cmd="today:issue:2026-12-22"[^>]*Go back for it"/
  assert.match(done(went(3), { week: w }), stamp)
  w.back[0].paid = 3
  assert.doesNotMatch(done(went(3), { week: w }), stamp)
})

test('whoever is done sees who else is, in order, and then who is still to come', () => {
  const lefty = { id: 5, name: 'Lefty', standin: true as const }
  const at = (friends: number, sure?: number, by: Result['by'] = [null]) =>
    went(3, by, { on: { friends, mabel: true }, sure })
  const rows: Parameters<typeof table>[0] = [
    [dot, went(2, [1])],
    [moth, undefined],
    [lefty, at(3, 4)],
  ]
  const html = done(went(3), { table: table(rows, at(3, 3)) })
  // A name, and nothing beside it: not that they are late, and not that they are missed.
  const due = '<tr class="due"><th scope="row" colspan="3">Velvet Moth </th></tr>'
  assert.ok(html.includes(due + '</tbody>'))
  assert.equal(html.match(/<tr/g)?.length, 5)
  assert.ok(!done(went(3), { table: table(rows), old: true }).includes('Velvet Moth'), 'nor afterwards')
  assert.match(html, /Dot <small class="si">stand-in<\/small>/)
  assert.match(html, /one ball on yours/)
  // Three balls each. The one whose chalk could promise less did more of it alone.
  const names = [...html.matchAll(/<th scope="row"[^>]*>(\w+)/g)].map((m) => m[1])
  assert.deepEqual(names, ['Dot', 'Lefty', 'You', 'Velvet'])
  // Where nothing tells two results apart, a player's own is the one they look for.
  const level = done(went(3), { table: table([[lefty, at(1)]], at(1)) })
  assert.deepEqual(
    [...level.matchAll(/<th scope="row">(\w+)/g)].map((m) => m[1]),
    ['You', 'Lefty'],
  )
  // What tells them apart is said where somebody could wonder.
  const why = /On the same ball, whoever the chalk helped least is first\./
  assert.match(html, why)
  assert.doesNotMatch(done(went(3), { table: table([[dot, went(2)]]) }), why)
  assert.doesNotMatch(done(went(0), { table: table([[dot, went(0)]], went(0)) }), why)
  // Somebody whose night was over has read this glass as well. That is told, and no result.
  const late = done(went(3), { table: table([[moth, { ball: null, late: true }]]) })
  assert.match(text(late), /You Ball 3 from one other and Mabel Velvet Moth Late does not count/)
  const own = done(went(3), { old: true }, { crack: { ...went(3), actions: [], late: true } })
  assert.match(text(own), /Played late\. Nobody else sees how it went, and it does not count in the week\./)
  // Of many who are still to come three are named, and whoever has looked comes first.
  const six = table(Array.from({ length: 6 }, (_, i) => [{ id: i + 2, name: 'Owl ' + i }, undefined]))
  for (const r of six.rows.slice(1, 5)) r.looked = false
  assert.match(text(done(went(3), { table: six })), /You Ball 3 .* Owl 4 Owl 5 Owl 0 and three more That’s/)
})

test('a run the league has not heard of is kept in sight, and every way back is there once', () => {
  const down = done(went(3), {}, {}, { state: 'failed', problem: 'The league did not answer.' })
  assert.match(text(down), /The league did not answer\. Your run is kept in this browser\. Hand it in again/)
  assert.match(down, /data-cmd="frame:retry"/)
  const kept = text(done(went(3), { unsent: [day] }))
  assert.match(kept, /The league has not heard of your run of Monday 28 December yet\./)
  assert.match(
    text(done(went(3), {}, {}, { state: 'other', problem: '' })),
    /done in another tab\. That run stands\./,
  )
  for (const html of [
    done(went(3), { old: true }),
    done(went(0), { old: true }),
    done(went(3), {}, {}, { state: 'in', problem: '' }),
  ]) {
    assert.equal(html.match(/data-cancel/g)?.length, 1, 'Escape has one way to go')
    assert.ok((html.match(/today:front/g)?.length ?? 0) < 2)
  }
})

test('what the others did is news with a way to see it, for whoever may', () => {
  const news = ['Dot (stand-in) opened it on ball 2, down your line.']
  const openings = { day, runs: [], lines: [] }
  assert.match(done(went(3), { news, openings }), /data-cmd="today:glass"[^>]*>See it on the glass</)
  assert.match(done(went(3), { news, openings, about: 2 }), /data-cmd="today:glass:2"[^>]*>See it/)
  assert.doesNotMatch(done(went(0), { news }), /See it on the glass/)
  assert.match(done(went(3), { openings }), />See how it was opened</)
  assert.match(done(went(0)), />See the glass again</)
})

test('what comes in while the card is open stands under everything else on it', () => {
  const just = { lines: ['Dot (stand-in) cracked it on ball 2.'], who: 2 }
  const openings = { day, runs: [], lines: [] }
  for (const end of [undefined, { state: 'in' as const, problem: '' }]) {
    const html = done(went(3), { just, openings }, {}, end)
    const strip = /<div class="news just" role="status">.*$/s.exec(html)![0]
    assert.equal(text(strip), 'Just in Dot (stand-in) cracked it on ball 2. See it on the glass')
    assert.match(strip, /data-cmd="today:glass:2"/)
    assert.equal(html.replace(strip, ''), done(went(3), { openings }, {}, end), 'and changes nothing else')
  }
  assert.doesNotMatch(done(went(0), { just }), /See it on the glass/)
  const many = done(went(3), { just: { lines: ['One.', 'Two.', 'Three.', 'Four.'], who: 2 } })
  assert.match(text(many), /Just in Three more of you have been\. Four\.$/, 'and covers little of it')
})

test('a crew of any size leaves room on the page', () => {
  const crowd = Array.from({ length: 12 }, (_, i) => ({ id: i + 2, name: 'Owl ' + i }))
  assert.equal(everybody(crowd.slice(0, 3)), 'Owl 0, Owl 1 and Owl 2')
  assert.equal(everybody(crowd), 'Owl 0, Owl 1, Owl 2 and nine more')
  assert.equal(
    everybody(crowd.slice(0, 5).map((p) => ({ ...p, standin: true }))),
    'Owl 0, Owl 1, Owl 2 and two more (stand-ins)',
  )
  const runs = [{ id: 1, name: 'Me', you: true as const }, ...crowd].map((p) => ({ ...p, ball: 3 }))
  assert.match(text(lookBack({ runs, opened: true })), /^Opened on ball 3 by you and twelve others\. /)
  // The latest of the news in full, and how much there is besides.
  const says = (n: number) =>
    text(done(went(3), { news: crowd.slice(0, n).map((p) => p.name + ' cracked it.') }))
  assert.match(says(5), /Since you left Owl 0 cracked it\. Owl 1 .* Owl 4 cracked it\./)
  assert.match(says(12), /Since you left Eight more of you have been\. Owl 8 .* Owl 11 cracked it\./)
  assert.doesNotMatch(says(12), /Owl 7/)
})

test('the glass of a night that is done says by whom it was opened, and to whom it is not for yet', () => {
  const nell = { id: 4, name: 'Nell', standin: true as const }
  const me = { id: 1, name: 'Me', you: true as const }
  const runs = [
    { ...me, ball: 3 },
    { ...dot, ball: 3 },
    { ...nell, ball: 3 },
    { ...moth, ball: 2 },
  ]
  const says = (o: Parameters<typeof lookBack>[0]) => text(lookBack(o)).replace(' Back to the paper', '')
  assert.equal(
    says({ runs, opened: true }),
    'Opened on ball 2 by Velvet Moth, on ball 3 by you, and by Dot and Nell (stand-ins).',
  )
  assert.equal(
    says({ opened: false }),
    'Tomorrow you can go back for it, with everybody’s chalk on the glass.',
  )
  assert.equal(
    says({ opened: false, old: true }),
    'That night is over. You can go back for it from the paper.',
  )
  assert.equal(says({ opened: true }), 'The league does not answer, so this is the chalk alone.')
  // One shot at a time: who threw it, and whether anybody had been there.
  const shot = { ...chalk(2, 1, lights(1, [0])), standin: true as const, also: [me], own: true as const }
  assert.equal(
    says({ runs, shot, opened: true }),
    'Thrown by you, and by Dot (stand-in). Nobody had chalked it.',
  )
  // Nobody could have, where ball 1 was everybody's own. The plate over it says that.
  assert.equal(
    says({ runs, shot: { ...shot, ball: 0 }, opened: true, own: true }),
    'Thrown by you, and by Dot (stand-in).',
  )
  assert.equal(says({ runs, shot, opened: true, own: true }), says({ runs, shot, opened: true }))
  const g = begin()
  const back = { game: g, crew: [2], plan: [], back: { opened: true } }
  assert.match(text(chips({ ...back, lines: [{ ...shot, also: undefined }], at: 1 })), /Dot’s own stand-in/)
  assert.match(text(chips({ ...back, lines: [{ ...shot, ...me, also: undefined }], at: 1 })), /Your own/)
  assert.match(text(chips({ ...back, lines: [], at: 0 })), /Nobody needed this ball/)
})

test('a friend is picked out on the glass by name, whoever else threw that shot', () => {
  const me = { id: 1, name: 'Me', you: true as const }
  const both = { ...chalk(1, 1, lights(1, [0])), ...me, also: [moth, dot] }
  const lines = [both, chalk(3, 2, lights(2, [0]), 'Velvet Moth')]
  assert.equal(shotOf(lines, 1, dot.id), both)
  assert.equal(shotOf(lines, 2, dot.id), undefined)
  const theirs = led(both, dot.id)
  assert.deepEqual([theirs.id, theirs.name, theirs.standin, theirs.you], [dot.id, 'Dot', true, undefined])
  assert.deepEqual(theirs.also, [me, moth])
  assert.equal(word(theirs), word(both))
  assert.equal(led(both, 1), both)
  // A lock that did not open is not shown lit. It has what the balls lit, and no more.
  const lit = (ids: number[]) => page.bare(rules(), ids).filter((c) => c.want && c.state === 'lit').length
  assert.deepEqual([[], [0], [0, 3, 6]].map(lit), [0, 1, 3])
  const g = begin()
  const chip = chips({ game: g, crew: [2, 3], plan: [], lines: [theirs], at: 1, back: { pick: word(both) } })
  assert.match(text(chip), /^Dot \+2 stand-in/)
  assert.match(chip, /aria-pressed="true"/)

  // Where it went down the player's own line, the glass says so, as the news did.
  const runs = [
    { ...me, ball: 3 },
    { ...moth, ball: 0 },
  ]
  const says = (o: Partial<Parameters<typeof lookBack>[0]>) => text(lookBack({ runs, opened: true, ...o }))
  assert.match(says({ shot: lines[1], yours: true }), /^Thrown by Velvet Moth, down your line\. Back/)
  // Whoever did not get it open is on the glass all the same, and nobody says more of it.
  assert.match(says({}), /^Opened on ball 3 by you\. Velvet Moth was here too\. Back/)
})

test('two free balls are chalk with a name, and what they found is said once', () => {
  const card = (thrown: Chalk[], more: Partial<Parameters<typeof leavePanel>[0]> = {}) =>
    text(
      leavePanel({
        day,
        daily: daily(),
        thrown,
        found: [],
        name: 'Lucky Otter',
        signed: true,
        crew,
        state: 'in',
        problem: '',
        ...more,
      }),
    )
  const [moon, star] = [chalk(1, 0, lights(0, [0], down(0))), chalk(1, 1, lights(1, [3], down(1)))]
  const [wide, wider] = [chalk(1, 0, lights(0, [])), chalk(1, 1, lights(1, []))]
  assert.match(card([moon, star]), /Ball 1 lights the moon, and ball 2 the star\./)
  assert.match(card([wide, star]), /Ball 2 lights the star\./)
  assert.match(card([wide, wider]), /They light no part of the picture\. That is worth knowing too\./)
  assert.match(card([moon, star], { found: [0] }), /You found the moon\. Nobody else had shown a way to it\./)
  assert.match(
    card([moon, { ...star, lit: [3, 6] }]),
    /They light the whole picture\. The same two shots will do it again\./,
  )
  assert.equal(
    page.foundIt([0, 6], rules()),
    'You found the moon and the bolt. Nobody else had shown a way to them.',
  )
  // It says who can read it, and only once that is so.
  assert.match(card([moon, star]), /Your chalk is on the glass .* Quiet Owls can read it now/)
  for (const state of ['sending', 'failed'] as const)
    assert.doesNotMatch(card([moon, star], { state }), /is on the glass|can read it now/)
  assert.match(
    card([moon, star], { state: 'failed', problem: 'The league did not answer.' }),
    /Your two balls are thrown .* Your two balls are kept in this browser\. Hand it in again/,
  )
  // A look at a night that is over goes on nobody else's glass.
  const late = card([moon, star], { late: true })
  assert.match(late, /That night is over, so nobody else will read it\. You can read everybody’s\./)
  assert.doesNotMatch(late, /can read it now/)
  // Whoever has friends in the crew has a line for them. Whoever has none yet can get some.
  const more = (o: Partial<Parameters<typeof leavePanel>[0]>) => card([moon, star], o)
  assert.match(
    more({ line: 'Who is next?' }),
    /and you can read theirs\. Who is next\? Copy that for your friends$/,
  )
  assert.match(
    more({ line: 'Who is next?', daily: daily({ looks: [] }) }),
    /Read the chalk Quiet Owls can read it now\. Who is next\? Copy that for your friends$/,
    'and nothing of theirs is promised before it is there',
  )
  assert.match(
    more({ invite: 'Two balls are yours.' }),
    /Read the chalk Two balls are yours\. Copy the invitation The link has a seat in Quiet Owls for whoever opens it\.$/,
    'nobody is said to be there who is not',
  )
  assert.match(more({ crew: undefined, solo: true }), /Read the chalk Play with friends It starts a crew/)
  const host = { code: 'ZYXWVUTSRQ', name: 'Midnight Keys' }
  assert.match(more({ crew: undefined, solo: true, host }), /Read the chalk Join Midnight Keys$/)
  // A picture with two moons has to say which.
  const arrow = lockRules(
    pictures.findIndex((p) => p.name === 'right arrow'),
    'none',
  )
  assert.equal(page.foundIt([2], arrow), 'You found the bottom moon. Nobody else had shown a way to it.')
})

test('an address goes on the page as text, whatever is in it', () => {
  const link = 'http://host/&nbsp;Free&nbsp;chips<b>#today'
  const here = frontPage(paper({ line: 'Who throws them? ' + link, invite: 'Come in. ' + link }))
  assert.equal(here.match(/&#38;nbsp;Free&#38;nbsp;chips&#60;b&#62;#today/g)?.length, 2)
  assert.ok(!here.includes('&nbsp;Free'))
})

test('an invitation says what is there, and leaving a crew is asked once and told', () => {
  assert.equal(
    bid('Quiet Owls', { stage: 'glass', from: 0 }, 2),
    'I left chalk on tonight’s vault. Whoever comes next gets balls 3 and\u00a04.',
  )
  // Nobody is sent to the balls that have been looked at, and nothing is promised unseen.
  for (const theirs of [2, undefined] as const)
    assert.match(bid('Quiet Owls', { stage: 'done', from: 2 }, theirs), /Two balls are yours\.$/)
  assert.doesNotMatch(bid('Quiet Owls', { stage: 'look', from: 0 }, 2), /I left/)
  const html = (o: Partial<Paper>) => frontPage(paper({ invite: 'Come in.', ...o }))
  const says = (o: Partial<Paper>) => text(html(o))
  // It lies open for as long as nobody has come.
  assert.match(html({ alone: true }), /<details class="more" open><summary>Quiet Owls/)
  assert.match(html({}), /<details class="more" ><summary>Quiet Owls/)
  assert.match(says({}), /Come in\. Copy the invitation .* Leave this crew$/)
  assert.match(says({ quitting: true }), /Leave Quiet Owls\? The link above brings you back\. Stay Leave$/)
  assert.match(says({ quitting: true, alone: true }), /Nobody else is in it, so it closes\. Stay Leave$/)
  assert.match(
    says({ crew: undefined, quit: 'Quiet Owls' }),
    /A crew You have left Quiet Owls\. .* Start a crew$/,
  )
})

test('a week shows its days, and a new one opens with how the last one ended, for whoever was in it', () => {
  const w = week({ members: [member(1, 1, 1, 3)] })
  w.days[0] = { day: '2026-12-21', sealed: false, rows: [{ id: 1, ...went(3) }] }
  const html = done(went(3), { week: w })
  // The ball that did it has a line of its own, or the date would read as one.
  assert.match(html, /aria-label="Monday 21 December: Cracked on ball 3"><small>Mon 21<\/small><b>3<\/b>/)
  assert.match(html, /aria-label="Tuesday 22 December"><small>Tue 22<\/small><b><\/b>/)
  const last = [member(1, 4, 3, 9), member(2, 4, 4, 12)]
  const monday = (last: Week['last']) =>
    text(frontPage(paper({ step: 'look', daily: daily({ stage: 'look' }), week: week({ last }) })))
  assert.match(
    monday(last),
    /How last week ended P2 led the crew\. Name Opened Balls P2 4 of 4 12 You 3 of 4 9/,
  )
  assert.match(monday([member(1, 4, 4, 9), last[1]]), /You led the crew\./)
  assert.doesNotMatch(
    monday(last.slice(0, 1)),
    /led the crew/,
    'with nobody else in it there is nobody to lead',
  )
  assert.doesNotMatch(monday(last.slice(1)), /How last week ended/)
  assert.doesNotMatch(monday([]), /How last week ended/)
})

test('news opens the glass on the ball it is about', () => {
  const seen = look({ daily: daily() })
  const late = { ...moth, from: 0 as const, at: 0 }
  assert.equal(newest(seen, { daily: daily({ looks: [...daily().looks, late] }) }), 0)
  assert.equal(newest(look({ daily: daily({ looks: [] }) }), { daily: daily() }), 2)
  assert.equal(newest(seen, { daily: daily() }), undefined)
  assert.equal(newest({ ...seen, day: '2026-12-27' }, { daily: daily() }), undefined)
  assert.equal(newest(seen, { daily: daily({ mabel: { lines: [0, 0, 0, 2] } }) }), 3)
  const over = daily({ stage: 'done', crack: { ...went(3), actions: [] } })
  // Once the player has been it is about a friend, and that friend's own balls say where.
  assert.equal(newest(seen, { daily: { ...over, looks: [...over.looks, late] } }), undefined)
})

test('how few balls it takes is for whoever has had their go', () => {
  assert.equal(par(3, 2), 'It can be done in two balls.')
  assert.equal(par(0, 1), 'It can be done in one ball.')
  assert.equal(par(2, 2), 'Nobody can do it in fewer.')
  assert.equal(par(3), '', 'an older league does not say')
})

test('everybody a player has paid can be read again, the last one first', () => {
  const html = frontPage(paper({ week: week({ paid: [4, 0] }) }))
  assert.match(
    text(html),
    RegExp(`Your telegrams Two of the thirty paid so far. ${nightly[0].name}, .* ${nightly[4].name}, `),
  )
  assert.ok(html.includes(nightly[4].says))
  assert.doesNotMatch(frontPage(paper({ week: week({ paid: [] }) })), /Your telegrams/)
})

test('a drawer with something in it to play is open once tonight’s is done', () => {
  const back = (ball?: number) => [{ day: '2026-12-27', seed, rules: rules(), stage: 'done' as const, ball }]
  const open = /<details class="more" open><summary>Back issues/
  assert.match(done(went(3), { week: week({ back: back(0) }) }), open)
  assert.doesNotMatch(done(went(3), { week: week({ back: back(2) }) }), open)
  assert.doesNotMatch(frontPage(paper({ week: week({ back: back(0) }) })), open)
  // A crew is not left by a slip of the thumb.
  assert.match(frontPage(paper()), /data-cmd="today:quit"/)
  assert.doesNotMatch(frontPage(paper()), /today:quit:yes/)
  assert.match(frontPage(paper({ quitting: true })), /today:quit:no.*today:quit:yes/)
})

test('a picture is drawn in one stroke, without crossing itself', () => {
  const drawn = (name: string) => {
    const { want } = pictures.find((p) => p.name === name)!
    return stroke(want.map((id) => ({ id }))).map((p) => p.id)
  }
  assert.deepEqual(drawn('top row').length, 3)
  assert.equal(drawn('V')[1], 4, 'the point of a V is in the middle of its stroke')
  assert.equal(drawn('tent')[1], 4)
  assert.equal(drawn('three moons')[1], 1)
  // An arrow has its point in the middle as well, on every board.
  assert.deepEqual(
    ['right arrow', 'long right arrow', 'left arrow', 'long left arrow'].map((name) => drawn(name)[1]),
    [4, 7, 4, 1],
  )
  // And an elbow turns where it bends.
  assert.deepEqual(
    ['top left elbow', 'top right elbow', 'bottom left elbow', 'bottom right elbow'].map(
      (name) => drawn(name)[1],
    ),
    [0, 6, 2, 8],
  )
  for (const name of ['four corners', 'diamond', 'top left square']) {
    const round = drawn(name)
    assert.equal(round.length, 5)
    assert.equal(round[0], round[4], name + ' closes')
    // Neighbours on a square share a row or a column, so no diagonal is ever drawn.
    const at = (id: number) => [Math.floor(id / 3), id % 3]
    if (name !== 'diamond')
      for (const [i, id] of round.slice(1).entries())
        assert.ok(at(id)[0] === at(round[i])[0] || at(id)[1] === at(round[i])[1], name)
  }
})

test('the clock counts to a local midnight, and a date is a date in any zone', () => {
  const now = new Date(2026, 11, 28, 23, 59, 30)
  assert.equal(midnight(now) - now.getTime(), 30000)
  assert.deepEqual(
    [clock(30000), clock(61000), clock(3 * 3600000 + 120000), clock(-5)],
    ['0:30', '1:01', '3h 02m', '0:00'],
  )
  assert.equal(dateline('2026-12-28'), 'Monday 28 December')
  assert.notEqual(owing('2026-12-28').name, owing('2026-12-29').name)
})

// ---- Runs on their way to the league ------------------------------------------------------
const shot = (lane: number): Action => ({ type: 'drop', lane, rail: 1 })
const run = (day: string, balls: number, more: Partial<Run> = {}): Run => ({
  who: 'me',
  day,
  seed,
  kind: 'crack',
  from: 0,
  actions: Array.from({ length: balls }, (_, i) => shot(i)),
  ...more,
})
/** A browser with some runs in it, and a league that says what it is told to. */
function mail(...first: Run[]) {
  let runs = first
  const said: string[] = []
  const ended: string[] = []
  let answer = async (r: Run): Promise<{ playing?: Action[] }> => (over(r) ? {} : { playing: r.actions })
  const post = courier({
    runs: () => runs,
    send(r) {
      said.push(`${r.day} ${r.actions.length}${r.air ? ' in the air' : ''}`)
      return answer(r)
    },
    done(r, fault) {
      ended.push(r.day + (fault ? ' ' + fault.code : ''))
      runs = without(runs, r)
    },
  })
  return {
    post,
    said,
    ended,
    runs: () => runs,
    put: (r: Run) => (runs = put(runs, r)),
    says: (next: typeof answer) => (answer = next),
  }
}
const fails = (code: string) => async () => {
  throw new Fault('No.', code)
}

test('every run that waits is handed in, the oldest night first, and none is given up for another', async () => {
  const m = mail(run('2026-12-26', 4, { ball: 0 }), run('2026-12-27', 3, { ball: 3 }), run('2026-12-28', 1))
  m.says(fails('offline'))
  const fault = await m.post.push(run('2026-12-28', 1))
  assert.equal(fault?.code, 'offline')
  assert.equal(m.said.length, 1, 'nobody there would take the next one either')
  assert.equal(m.runs().length, 3)
  assert.ok(m.post.waiting())
  // It is up again.
  m.says(async (r) => (over(r) ? {} : { playing: r.actions }))
  assert.equal(await m.post.push(), undefined)
  assert.deepEqual(m.said.slice(1), ['2026-12-26 4', '2026-12-27 3', '2026-12-28 1'])
  assert.deepEqual(m.ended, ['2026-12-26', '2026-12-27'])
  assert.deepEqual(
    m.runs().map((r) => r.day),
    ['2026-12-28'],
    'one that is not over stays',
  )
  assert.equal(m.post.waiting(), false)
  await m.post.push()
  assert.equal(m.said.length, 4, 'and nothing is said twice')
})

test('of two tabs the one with more of the run leads, and a finished second go leads nobody', () => {
  const [one, flying, two] = [run(day, 1), run(day, 2, { air: true }), run(day, 2)]
  assert.ok(further(flying, one))
  assert.ok(further(two, flying))
  for (const [a, b] of [
    [one, one],
    [one, flying],
    [flying, two],
  ])
    assert.equal(further(a, b), false)
  // A look or a run that counts is taken once, so its end is where another tab goes too.
  assert.ok(further(run(day, 4, { ball: 0 }), run(day, 3)))
  assert.ok(further(run(day, 4, { again: true }), run(day, 1, { again: true })))
  assert.equal(further(run(day, 4, { again: true, ball: 0 }), run(day, 1, { again: true })), false)
})

test('a ball is heard of as it leaves its chute, and again when it has come to rest', async () => {
  const flying = run(day, 2, { air: true })
  const m = mail(flying)
  let land = () => {}
  m.says(async (r) => {
    if (r.air)
      await new Promise<void>((next) => {
        land = next
      })
    return over(r) ? {} : { playing: r.actions }
  })
  const first = m.post.push(flying)
  assert.ok(m.post.busy())
  // It lands, and opens the lock, while the league is still answering.
  m.put(run(day, 2, { ball: 2 }))
  const second = m.post.push(flying)
  land()
  assert.deepEqual([await first, await second], [undefined, undefined])
  assert.deepEqual(m.said, [`${day} 2 in the air`, `${day} 2`], 'one at a time, each as far as it had got')
  assert.deepEqual(m.ended, [day])
  assert.equal(find(m.runs(), flying), undefined)
})

test('a run the league has another way is let go, and the others still go out', async () => {
  const [mine, other] = [run('2026-12-27', 4, { ball: 4 }), run(day, 2)]
  const m = mail(mine, other)
  m.says(async (r) => {
    if (r.day !== day) throw new Fault('That run is in already.', 'counted')
    return { playing: r.actions }
  })
  assert.equal((await m.post.push(mine))?.code, 'counted')
  assert.deepEqual(m.ended, ['2026-12-27 counted'])
  assert.deepEqual(m.runs(), [other])
  // Another tab has thrown one more. Going on from here would be a second try at it.
  m.put(run(day, 3))
  m.says(async () => ({ playing: [shot(0), shot(1), shot(2), shot(3)] }))
  assert.equal((await m.post.push(other))?.code, 'diverged')
  assert.deepEqual(m.runs(), [])
})

test('trouble at the league loses nothing', async () => {
  const mine = run(day, 4, { ball: 4 })
  for (const code of ['offline', 'server', 'busy', 'token', 'absent', 'version']) {
    const m = mail(mine)
    m.says(fails(code))
    assert.equal((await m.post.push(mine))?.code, code)
    assert.deepEqual([m.runs().length, m.ended.length], [1, 0], code)
    assert.ok(m.post.waiting(), code)
  }
})
