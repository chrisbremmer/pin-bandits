import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { lockRules, pictures, type House } from '../src/lock'
import { lockOf, shots, type Shot } from '../src/odds'
import type { Chalk, Daily, Result, Table, Week } from '../src/league'
import {
  clock,
  covered,
  credit,
  dateline,
  inside,
  line,
  look,
  midnight,
  news,
  orders,
  owing,
  ranked,
  stamps,
  step,
} from '../src/today/day'
import { live, open, pencil, plate, word, type Plan } from '../src/today/glass'
import type { Paper } from '../src/today/panels'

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
const { chips, clipping, frontPage, heldPanel, openedPanel, tabs } = await import('../src/today/panels')
const { stroke } = await import('../src/today/opening')
await initPhysics()

// Board 21 is one of Neon Vegas's. The top row is symbols 0, 3 and 6.
const seed = 21
const row = pictures.findIndex((p) => p.name === 'top row')
const rules = (house: House = 'none') => lockRules(row, house, 'reels')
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
const drop = ({ lane, rail, nudge }: Shot): Action => ({ type: 'drop', lane, rail, nudge })
const begin = (house: House = 'none') => start(seed, undefined, rules(house))
const cells = (g: Game, lines: Chalk[], plan: Plan = []) =>
  plate(g, lines, plan)
    .filter((c) => c.want)
    .map((c) => [c.state, ...c.balls.map((b) => b + 1)].join(' '))

test('under each symbol the plate says on which of the balls left somebody has lit it', () => {
  const nothing = lights(0, [])
  const moon = lights(1, [0])
  const star = lights(3, [3])
  const glass = [chalk(2, 0, nothing), chalk(2, 1, moon), chalk(3, 3, star), chalk(4, 3, lights(3, [0]))]
  assert.deepEqual(cells(begin(), glass), ['seen 2 4', 'seen 4', 'blank'])
  // Six symbols are none of tonight's business.
  assert.deepEqual(
    plate(begin(), glass, []).flatMap((c) => (c.want ? [c.id] : [])),
    [0, 3, 6],
  )
  // A ball that has been thrown can light nothing any more, and what is lit is lit.
  const g = [drop(nothing), drop(moon)].reduce(advance, begin())
  assert.deepEqual(cells(g, glass), ['lit', 'seen 4', 'blank'])
})

test('a plan is pencilled in, rubbed out and changed, one line to a ball', () => {
  const g = begin()
  const [moon, star] = [chalk(2, 1, lights(1, [0])), chalk(3, 3, lights(3, [3]))]
  const other = chalk(4, 3, lights(3, [0]))
  const glass = [moon, star, other]
  let plan = pencil(g, [], moon)
  assert.deepEqual(cells(g, glass, plan), ['pencil 2', 'seen 4', 'blank'])
  plan = pencil(g, plan, star)
  assert.deepEqual(cells(g, glass, plan), ['pencil 2', 'pencil 4', 'blank'])
  // A second line on a ball takes the place of the first, and a second tap rubs it out.
  plan = pencil(g, plan, other)
  assert.deepEqual(
    plan.map((l) => l && word(l)),
    [undefined, word(moon), undefined, word(other)],
  )
  assert.deepEqual(cells(g, glass, plan), ['pencil 2', 'seen 4', 'blank'])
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
  const once = begin('once')
  const first = chalk(2, 0, { lane: 2, rail: 1, nudge: 0 })
  const same = chalk(3, 2, { lane: 2, rail: -1, nudge: 0 })
  const apart = chalk(3, 3, { lane: 4, rail: -1, nudge: 0 })
  let plan = pencil(once, pencil(once, [], first), apart)
  plan = pencil(once, plan, same)
  assert.deepEqual(
    plan.map((l) => l?.lane),
    [undefined, undefined, 2, 4],
    'the chute is asked for once',
  )
  assert.equal(open(advance(once, drop(same)), first), false, 'and is shut once it has been used')

  const nudge = begin('nudge')
  const [left, right] = [chalk(2, 0, { ...first, nudge: -1 }), chalk(2, 1, { ...first, nudge: 1 })]
  plan = pencil(nudge, pencil(nudge, [], left), right)
  assert.deepEqual(
    plan.map((l) => l?.nudge),
    [undefined, 1, undefined, undefined],
    'there is one nudge',
  )
  // In a plain vault nothing is in the way of anything.
  plan = pencil(begin(), pencil(begin(), [], left), right)
  assert.deepEqual(
    plan.map((l) => l?.nudge),
    [-1, 1, undefined, undefined],
  )
})

test('the four tabs say what each ball adds, and never the same symbol twice', () => {
  const moon = chalk(2, 1, lights(1, [0]))
  const again = chalk(3, 3, lights(3, [0]))
  const g = begin()
  const said = (plan: Plan) =>
    [
      ...tabs({ game: g, at: 0, lit: [], plan, lines: [moon, again], crew: [2, 3] }).matchAll(
        /aria-label="(Ball[^"]*)"/g,
      ),
    ].map((m) => m[1])
  assert.deepEqual(said([]), ['Ball 1, next', 'Ball 2, chalk on it: 1', 'Ball 3', 'Ball 4, chalk on it: 1'])
  assert.deepEqual(said([undefined, moon, undefined, again]), [
    'Ball 1, next',
    'Ball 2, pencilled in to light top moon',
    'Ball 3',
    'Ball 4, pencilled in to light nothing new',
  ])
  const under = chips({ game: g, lines: [{ ...moon, standin: true }, again], plan: [], crew: [2, 3], at: 1 })
  assert.match(under, /aria-label="Dot, stand-in: lights top moon"/)
  assert.ok(!under.includes(word(again)), 'chalk hangs on its own ball')
  assert.doesNotMatch(under.replace(/<[^>]*>/g, ''), /\d/, 'and says no points')
})

test('one button follows from where the night stands', () => {
  const at = (x: Parameters<typeof step>[0]) => orders[step(x)]
  assert.equal(at({ stage: 'look' }), 'Look round')
  assert.equal(at({ stage: 'look', playing: 'look' }), 'Back to your look')
  assert.equal(at({ stage: 'look', playing: 'look', unsigned: true }), 'Sign your chalk')
  assert.equal(at({ stage: 'glass' }), 'Read the chalk')
  assert.equal(at({ stage: 'glass', playing: 'crack' }), 'Back to the vault')
  assert.equal(at({ stage: 'done' }), 'Back to the vault', 'the room behind the lock is still to play')
  assert.equal(at({ stage: 'done', settled: true }), 'Done for today')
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
const went = (ball: number, by: Result['by'] = [null]): Result => ({
  ball,
  by,
  on: { friends: 1, mabel: true },
})
const table = (rows: [typeof dot | typeof moth, Result | undefined][]): Table => ({
  day,
  crew,
  sealed: false,
  rows: [
    { id: 1, name: 'Me', you: true, looked: true, ...went(3) },
    ...rows.map(([who, r]) => ({ ...who, you: false, looked: true, ...(r ?? { ball: null as null }) })),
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
  assert.deepEqual(news(look({ daily: daily() }), { daily: daily(), rung: true }, 1, hour), [
    'Mabel has rung, with two shots for each ball you have not seen.',
  ])
  const done = daily({ stage: 'done', crack: { ...went(3), actions: [] } })
  const seen = look({ daily: done, table: table([[dot, undefined]]) })
  const now = {
    daily: done,
    table: table([
      [dot, went(2, [1, 1])],
      [moth, went(0)],
    ]),
  }
  assert.deepEqual(news(seen, now, 1, hour), [
    'Dot (stand-in) cracked it on ball 2, with two balls on your chalk.',
    'Velvet Moth went in, and the vault held.',
  ])
  assert.deepEqual(news(look(now), now, 1, hour), [], 'and tells it once')
})

test('it says who has seen what, and whose chalk a run went down', () => {
  assert.equal(covered([0, 0], 'the Owls'), 'Nobody has looked yet. You would be the first.')
  assert.equal(
    covered([3, 0], 'your crew').replaceAll('\u00a0', ' '),
    'Three of your crew have looked, at balls 1 and 2. Nobody has seen balls 3 and 4.',
  )
  assert.equal(
    covered([1, 2], 'the Owls'),
    'Three of the Owls have looked, and all four balls have been seen.',
  )
  const rows = table([[dot, undefined]]).rows
  assert.equal(
    credit([2, 1, 2, null], 1, rows),
    'Two balls on Dot’s chalk (stand-in), one on your own and one blind.',
  )
  assert.equal(credit([0], 1, rows), 'One ball on Mabel’s chalk.')
  assert.equal(credit([null, null], 1, rows), 'Two balls blind.')
  assert.equal(credit([9], 1, rows), 'One ball on a friend’s chalk.')
})

test('the copied line says how it went and gives nothing away', () => {
  const url = 'https://game.example/#today'
  assert.equal(
    line({ day, ball: 3, crew: 'Quiet Owls', url }),
    'Pin Bandits, Mon 28 Dec: cracked on ball 3. Quiet Owls. https://game.example/#today',
  )
  assert.equal(line({ day, ball: 0, url }), 'Pin Bandits, Mon 28 Dec: held. https://game.example/#today')
  // Not the picture, not a symbol, not the room and not a way in.
  const words = [...pictures.map((p) => p.name), 'moon', 'star', 'bolt', 'chute', 'chalk', 'reels', 'wheel']
  for (const ball of [0, 1, 2, 3, 4])
    for (const word of words)
      assert.ok(!line({ day, ball, crew: 'Quiet Owls', url }).toLowerCase().includes(word), word)
})

const week = (over: Partial<Week> = {}): Week => ({
  crew,
  days: Array.from({ length: 7 }, (_, i) => ({
    day: '2026-12-' + (21 + i),
    sealed: false as const,
    rows: [{ id: 1, ball: null }],
  })),
  members: [],
  back: [],
  ...over,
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
  const m = (id: number, played: number, opened: number, balls: number) => ({
    id,
    name: 'P' + id,
    you: id === 1,
    played,
    opened,
    balls,
  })
  const members = [m(1, 4, 3, 9), m(2, 4, 3, 8), m(3, 0, 0, 0), m(4, 4, 4, 15), m(5, 1, 0, 0)]
  assert.deepEqual(
    ranked(week({ members })).map((x) => x.id),
    [4, 2, 1, 5],
  )
})

const paper = (more: Partial<Paper> = {}): Paper => ({
  step: 'glass',
  daily: daily(),
  me: 1,
  crew,
  week: week(),
  news: [],
  ball: 1,
  old: false,
  over: false,
  now: Date.UTC(2026, 11, 28, 15),
  midnight: Date.UTC(2026, 11, 29),
  demo: false,
  notice: '',
  line: '',
  copied: false,
  invite: '',
  ...more,
})

test('a front page has one main button, and tells an old issue from today’s', () => {
  for (const at of ['look', 'looking', 'sign', 'glass', 'cracking'] as const) {
    const html = frontPage(paper({ step: at, daily: daily({ stage: at === 'look' ? 'look' : 'glass' }) }))
    assert.equal(html.match(/red main/g)?.length, 1, at)
    assert.ok(html.includes('Light the top row'), at)
    assert.ok(html.replaceAll('\n', ' ').includes(inside(day)), at)
    // The figures are for whoever has looked. A first page prints none.
    if (at === 'look') assert.doesNotMatch(html, /times in 10/)
  }
  assert.doesNotMatch(frontPage(paper()), /Back issue/)
  assert.match(frontPage(paper({ old: true })), /Back issue · /)
})

test('a friend’s invitation is offered to somebody who has signed already', () => {
  const host = { code: 'ABCDEFGHJK', name: 'Lucky Owls' }
  const crack = { ...went(2, [2, 1]), take: 120, actions: [] }
  for (const html of [
    frontPage(paper({ host })),
    clipping(paper({ host, step: 'done', daily: daily({ stage: 'done', crack }) })),
  ])
    assert.match(html, /data-cmd="today:join"[^>]*>Join Lucky Owls</)
  assert.doesNotMatch(frontPage(paper()), /today:join/)
})

test('a vault that held is told without a word of how near it was', () => {
  const crack = { ...went(0, [2, 1, null, null]), take: 120, actions: [] }
  const page = paper({ step: 'done', daily: daily({ stage: 'done', crack }), table: table([[dot, went(2)]]) })
  for (const html of [heldPanel(day), clipping(page)]) {
    // Down to the week and the crew's own small print.
    const text = html.split('today:copy')[0].replace(/<[^>]*>/g, ' ')
    assert.match(text, /The vault held/)
    assert.doesNotMatch(text, /close|nearly|almost|only|just|short|missing|one more|so near|unlucky/i)
    assert.match(text, new RegExp(owing(day).name + '.*is still owed'))
    assert.doesNotMatch(text, /Telegram/)
  }
  const opened = openedPanel(day, 2, rules())
  assert.match(opened, /Cracked on ball 2/)
  assert.ok(opened.includes(owing(day).says))
  assert.match(opened, /data-cmd="choose:reels"/)
})

test('whoever is not in yet is a blank line, and nobody is named on it', () => {
  const crack = { ...went(3), take: 90, actions: [] }
  const rows: Parameters<typeof table>[0] = [
    [dot, went(2, [1])],
    [moth, undefined],
  ]
  const html = clipping(paper({ step: 'done', daily: daily({ stage: 'done', crack }), table: table(rows) }))
  assert.ok(!html.includes('Velvet Moth'))
  assert.equal(html.match(/class="room"/g)?.length, 1)
  assert.match(html, /Dot <small class="si">stand-in<\/small>/)
  assert.match(html, /one ball on yours/)
})

test('a picture is drawn in one stroke, without crossing itself', () => {
  const at = (id: number) => ({ x: Math.floor(id / 3) * 200, y: (id % 3) * 200 })
  const drawn = (name: string) => {
    const { want } = pictures.find((p) => p.name === name)!
    return stroke(want.map((id) => ({ ...at(id), id }))).map((p) => p.id)
  }
  assert.deepEqual(drawn('top row').length, 3)
  assert.equal(drawn('V')[1], 4, 'the point of a V is in the middle of its stroke')
  assert.equal(drawn('tent')[1], 4)
  assert.equal(drawn('three moons')[1], 1)
  for (const name of ['four corners', 'diamond', 'top left square']) {
    const round = drawn(name)
    assert.equal(round.length, 5)
    assert.equal(round[0], round[4], name + ' closes')
    // Neighbours on a square share a row or a column, so no diagonal is ever drawn.
    if (name !== 'diamond')
      for (const [i, id] of round.slice(1).entries())
        assert.ok(at(id).x === at(round[i]).x || at(id).y === at(round[i]).y, name)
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
