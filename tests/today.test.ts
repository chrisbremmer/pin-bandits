import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { lockRules, pictures, type House } from '../src/lock'
import { lockOf, shots, type Shot } from '../src/odds'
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
import {
  aftermath,
  beat,
  brag,
  clock,
  credit,
  dateline,
  errand,
  everybody,
  inside,
  line,
  look,
  midnight,
  newest,
  news,
  orders,
  owing,
  par,
  ranked,
  stamps,
  step,
  tally,
  unfound,
} from '../src/today/day'
import { ends, live, open, pencil, plate, wanted, word, type Plan } from '../src/today/glass'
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

test('a question mark is a symbol that nobody has lit, and no other', () => {
  // The first ball lights nothing, down the chute that the star's chalk needs.
  const dud = lights(0, [])
  const moon = chalk(2, 0, lights(0, [0]))
  const star = chalk(3, 1, lights(1, [3], down(dud.lane)))
  assert.deepEqual(cells(begin(), [moon, star]), ['seen 1', 'seen 2', 'blank'])
  const g = advance(begin(), drop(dud))
  assert.deepEqual(cells(g, [moon, star]), ['gone (1)', 'gone (2)', 'blank'])
  const html = page.lock(plate(g, [moon, star], []), true)
  assert.match(html, /top moon chalked on ball 1, which cannot be had now/)
  assert.match(html, /top star chalked on ball 2, which cannot be had now, top bolt not found yet/)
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

test('a chip says who threw a shot and what it lights, and says no points', () => {
  const moon = { ...chalk(2, 1, lights(1, [0])), standin: true as const }
  const again = chalk(3, 2, lights(2, [0]))
  const g = begin()
  const under = chips({ game: g, lines: [moon, again], plan: [], crew: [2, 3], at: 1 })
  assert.match(under, /aria-label="Dot, stand-in: lights top moon"/)
  assert.ok(!under.includes(word(again)), 'chalk hangs on its own ball')
  assert.doesNotMatch(text(under), /\d/, 'and says no points')
  assert.match(
    text(chips({ game: g, lines: [moon], plan: [], crew: [2], at: 3 })),
    /Nobody has seen this ball/,
  )
  // Mabel's are nobody's advice. The glass says so, and so does the question mark.
  const hers = chalk(0, 1, lights(1, [0]), 'Mabel')
  const rung = chips({ game: g, lines: [hers], plan: [], crew: [], at: 1 })
  assert.match(text(rung), /Mabel at random/)
  assert.match(rung, /aria-label="Mabel, at random: lights top moon"/)
  assert.match(text(page.guidePanel(day)), /Mabel works at .* picked at random\. They are not advice\./)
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

test('Drop says whose chalk it goes down, and when it is in the way of the plan', () => {
  const g = begin()
  const l = chalk(2, 0, lights(0, [0]))
  const says = (more: Partial<Parameters<typeof controls>[0]>) =>
    text(controls({ game: g, rail: 1, beat: false, seen: true, ...more }))
  assert.equal(says({ follow: l }), 'Rail Drop on Dot’s chalk')
  assert.equal(says({ follow: { ...l, standin: true } }), 'Rail Drop on Dot’s chalk (stand-in)')
  assert.equal(says({ follow: { ...l, you: true } }), 'Rail Drop on your own chalk')
  assert.equal(says({}), 'Rail Drop without chalk')
  assert.equal(says({ seen: false }), 'Rail Drop')
  assert.equal(says({ needed: 2 }), 'Rail Drop ball 3 needs this chute')
  // Pointed by hand it can run down somebody's chalk all the same, and the league will say so.
  assert.equal(says({ along: l }), 'Rail Drop on Dot’s chalk')
  assert.doesNotMatch(controls({ game: g, rail: 1, beat: false, seen: true, along: l }), /follow/)
  assert.equal(says({ along: l, needed: 2 }), 'Rail Drop ball 3 needs this chute')
  // A line that lights only what is lit is a ball wasted, and nobody has to find out.
  const past = advance(g, drop(lights(0, [0], down(0))))
  assert.equal(
    says({ game: past, follow: chalk(2, 1, lights(1, [0])) }),
    'Rail Drop on Dot’s chalk, nothing new',
  )
  // While the plan plays itself there is a way to stop it.
  assert.match(controls({ game: g, rail: 1, beat: true, seen: true, follow: l }), /today:hold/)
})

test('both buttons say what the glass can do, and nothing that was not measured', () => {
  const says = (odds: Glass['odds'], plan?: number) => {
    const [, now, later] = /Crack it now (.*) Come back later (.*) How is that measured\?/.exec(
      text(offer({ odds }, plan)),
    )!
    return [now, later]
  }
  const more = { friends: 3, open: 0.8, shorter: 0.4 }
  const nothing = 'nothing more to wait for'
  // No certain way: the measured figures, now and later.
  assert.deepEqual(says({ now: 0.42, sure: 0, friends: more }), [
    'opens about 4 times in 10',
    'about 8 times in 10 once three more have looked',
  ])
  assert.deepEqual(says({ now: 0.42, sure: 0, mabel: { ...more, open: 0.61 }, friends: more }), [
    'opens about 4 times in 10',
    'about 6 times in 10 once Mabel rings, 8 once three more have looked',
  ])
  assert.deepEqual(says({ now: 0.8, sure: 0, friends: more }), [
    'opens about 8 times in 10',
    'about the same once three more have looked',
  ])
  assert.deepEqual(says({ now: 0.8, sure: 0 }), ['opens about 8 times in 10', nothing])
  assert.equal(
    says({ now: 0.7, sure: 0, friends: { ...more, open: 0.97 } })[1],
    'nearly every time once three more have looked',
  )
  assert.equal(
    says({ now: 0.6, sure: 0, mabel: { ...more, open: 0.97 }, friends: { ...more, friends: 1 } })[1],
    'nearly every time once Mabel rings, about 8 times in 10 once one more has looked',
  )
  // One night's friends can make the choice harder, and that is said as well.
  assert.equal(
    says({ now: 0.92, sure: 0, friends: more })[1],
    'about 8 times in 10 once three more have looked',
  )
  // A certain way says in how many balls, and never by which lines. It has to be found, so
  // the figure for somebody who does not look for it is there as well.
  assert.deepEqual(says({ now: 0.44, sure: 3, friends: more }), [
    'the chalk can open it in three balls. Without a plan: about 4 times in 10',
    'once three more have looked, a shorter way about 4 times in 10',
  ])
  // However small the figure is, it is the reason to wait or not to.
  assert.equal(
    says({ now: 0.7, sure: 3, friends: { ...more, shorter: 0.24 } })[1],
    'once three more have looked, a shorter way about 2 times in 10',
  )
  assert.equal(
    says({ now: 0.7, sure: 2, friends: { ...more, shorter: 0 } })[1],
    'once three more have looked, a shorter way hardly ever',
  )
  assert.equal(says({ now: 0.7, sure: 2 })[1], nothing)
  assert.equal(
    says({ now: 0.7, sure: 3, mabel: { ...more, friends: 0 } })[1],
    'once Mabel rings, a shorter way about 4 times in 10',
  )
  // A player's own plan goes before either, and so does one that comes to nothing.
  assert.equal(says({ now: 0.7, sure: 3, friends: more }, 3)[0], 'your plan opens it on ball 3')
  assert.equal(says({ now: 0.7, sure: 0 }, 0)[0], 'your plan does not open it')
  // And neither hides that there is a better one on the glass.
  assert.equal(
    says({ now: 0.7, sure: 3, friends: more }, 4)[0],
    'your plan opens it on ball 4. The chalk can do it in three balls',
  )
  assert.equal(says({ now: 0.7, sure: 3 }, 0)[0], 'your plan does not open it. The chalk can, in three balls')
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
      [moth, went(0)],
      [{ id: 5, name: 'Lefty', standin: true }, went(2, [1, 2])],
    ]),
  }
  assert.deepEqual(news(seen, now, 1, hour), [
    'Dot (stand-in) cracked it on ball 2, with two balls on your chalk.',
    'Lefty (stand-in) cracked it on ball 2, down your line.',
  ])
  assert.deepEqual(news(look(now), now, 1, hour), [], 'and tells it once')
  // Nobody is held up for a vault that held, least of all as the work of the reader's chalk.
  const held = { daily: done, table: table([[moth, went(0, [1, 1, null, null])]]) }
  assert.deepEqual(news(seen, held, 1, hour), [])
})

test('Mabel is news once, before the run, and with what she really brought', () => {
  const ring = (lines: number[], more: Partial<Daily> = {}) => ({
    daily: daily({ mabel: { rung: true, at: 0, lines }, ...more }),
  })
  const seen = look({ daily: daily({ mabel: { rung: false, at: 9 } }) })
  const says = (lines: number[]) => news(seen, ring(lines), 1, hour).map((x) => x.replaceAll('\u00a0', ' '))
  assert.deepEqual(says([0, 0, 2, 1]), [
    'Mabel has rung from the telephone exchange, with two shots for ball 3 and one for ball 4. She picks them at random.',
  ])
  assert.deepEqual(says([0, 1, 0, 0]), [
    'Mabel has rung from the telephone exchange, with one shot for ball 2. She picks them at random.',
  ])
  assert.deepEqual(news(seen, { daily: daily() }, 1, hour), [], 'nothing to bring is nothing to tell')
  assert.deepEqual(news(look(ring([2, 2, 0, 0])), ring([2, 2, 0, 0]), 1, hour), [])
  const done = { stage: 'done' as const, crack: { ...went(3), actions: [] } }
  assert.deepEqual(news(seen, ring([2, 2, 0, 0], done), 1, hour), [], 'her shots are no use any more')
})

test('before a look the paper says what is still to be found, by symbol and never by ball', () => {
  const says = (more: Partial<Daily>) => errand(daily({ looks: [], ...more }), 'the Owls')
  assert.equal(says({ seen: [0, 0] }), 'Nobody has looked yet. You would be the first.')
  assert.equal(
    says({ seen: [1, 0], job: { missing: [0] } }),
    'One of the Owls has looked. Nobody has shown a way to the moon yet.',
  )
  assert.equal(
    says({ seen: [2, 1], job: { missing: [0, 6] } }),
    'Three of the Owls have looked. Nobody has shown a way to the moon or the bolt yet.',
  )
  assert.equal(
    says({ seen: [1, 0], job: { missing: [0, 3, 6] } }),
    'One of the Owls has looked. Nobody has shown a way to any of it yet.',
  )
  assert.equal(
    says({ seen: [2, 2], job: { way: 'shorter' } }),
    'Every symbol has been found. Nobody has shown a way in fewer balls yet.',
  )
  assert.equal(
    says({ seen: [2, 2], job: { way: 'any' } }),
    'Every symbol has been found. Nobody has shown a way to light them all yet.',
  )
  // To somebody who has yet to see one, a way means nothing.
  assert.equal(
    errand(daily({ seen: [2, 2], looks: [], job: { way: 'shorter' } }), 'the Owls', true),
    'Four of the Owls have looked.',
  )
  // Friends have names.
  const looks = [dot, moth].map((who) => ({ ...who, from: 0 as const, at: 0 }))
  assert.equal(says({ seen: [2, 0], looks }), 'Dot (stand-in) and Velvet Moth have looked.')
  // Nothing left to do is no reason to say that there is.
  assert.equal(says({ seen: [2, 2], job: {} }), 'Four of the Owls have looked.')
  assert.equal(says({ seen: [2, 2] }), 'Four of the Owls have looked.')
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
    'Nobody’s chalk could open it. You did.',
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
  // One played after its night was over cannot pass for that night's.
  assert.equal(
    line({ day, ball: 2, late: true, url }),
    'Pin Bandits, Mon 28 Dec: cracked on ball 2, late. https://game.example/#today',
  )
  // Not the picture, not a symbol and not a way in.
  const words = [...pictures.map((p) => p.name), 'moon', 'star', 'bolt', 'chute', 'chalk', 'reels', 'wheel']
  for (const ball of [0, 1, 2, 3, 4])
    for (const sure of [undefined, 0, 2, 4])
      for (const word of words)
        assert.ok(!line({ day, ball, sure, crew: 'Quiet Owls', url }).toLowerCase().includes(word), word)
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
  founded: false,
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
  assert.match(says({ glass: glass() }), /this lock opens about 4 times in 10\./)
  assert.match(
    says({ glass: glass({ sure: 3 }) }),
    /The chalk can open this lock in three balls\. It does not say with which lines\. Without a plan: about 4 times in 10\./,
  )
  assert.match(
    says({ glass: glass({ sure: 3 }), was: { now: 0.4, sure: 0 } }),
    /in three balls\. It does not say with which lines\. .* It was about 4 times in 10 when you left\./,
  )
  // A plan that opens it goes before that, and is not told that it does not know the lines.
  const planned = says({ glass: glass({ sure: 2 }), plan: 3 })
  assert.match(planned, /Your plan opens this lock on ball 3\. The chalk can do it in two balls\./)
  assert.doesNotMatch(planned, /which lines|Without a plan/)
  assert.doesNotMatch(says({ glass: glass({ sure: 3 }), plan: 3 }), /The chalk can/)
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
  assert.match(first, /Mabel, at the telephone exchange/)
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
  const seat = { crew: { code: crew.code, name: 'Night Shift' }, looks: [] }
  const demo = { now: 0, over: false, crew: seat.crew }
  const newcomer = says({ me: 0, week: undefined, crew: undefined, demo }, seat)
  assert.match(newcomer, /One of the Night Shift \(stand-ins\) has looked\./)
  assert.match(newcomer, /The stand-ins are played by this computer\./)
  assert.match(says({}), /Dot \(stand-in\) has looked\./)
  const looks = [{ ...moth, from: 0 as const, at: 0 }]
  assert.match(says({}, { looks }), /Velvet Moth has looked\./)
  // Whoever sits in two crews has friends in both, and the paper is about one of them.
  assert.match(says({ several: true }, { looks: [] }), /One of your friends has looked\./)
  // The crew's table counts everybody who had been, and calls none of them a friend.
  assert.doesNotMatch(text(done(went(3))), /from \w+ friends?/)
  assert.match(text(done(went(3))), /You Ball 3 from one other/)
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
    /Dot \(stand-in\) has been in\. How it went stays sealed until you have\./,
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
  const again = done(held, { old: true }, {}, { state: 'in', problem: '', again: went(0, [1, 1, 1, 1]) })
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

test('whoever is done sees who else is, in order, and nobody is named who is not in yet', () => {
  const lefty = { id: 5, name: 'Lefty', standin: true as const }
  const at = (friends: number, sure?: number, by: Result['by'] = [null]) =>
    went(3, by, { on: { friends, mabel: true }, sure })
  const rows: Parameters<typeof table>[0] = [
    [dot, went(2, [1])],
    [moth, undefined],
    [lefty, at(3, 4)],
  ]
  const html = done(went(3), { table: table(rows, at(3, 3)) })
  assert.ok(!html.includes('Velvet Moth'))
  assert.equal(html.match(/<tr/g)?.length, 4, 'and there is no empty row for them either')
  assert.match(html, /Dot <small class="si">stand-in<\/small>/)
  assert.match(html, /one ball on yours/)
  // Three balls each. The one whose chalk could promise less did more of it alone.
  const names = [...html.matchAll(/<th scope="row">(\w+)/g)].map((m) => m[1])
  assert.deepEqual(names, ['Dot', 'Lefty', 'You'])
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
  assert.match(text(late), /You Ball 3 from one other Velvet Moth Late does not count/)
  const own = done(went(3), { old: true }, { crack: { ...went(3), actions: [], late: true } })
  assert.match(text(own), /Played late\. Nobody else sees how it went, and it does not count in the week\./)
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
  assert.doesNotMatch(done(went(0), { news }), /See it on the glass/)
  assert.match(done(went(3), { openings }), />See how it was opened</)
  assert.match(done(went(0)), />See the glass again</)
})

test('a crew of any size leaves room on the page', () => {
  const crowd = Array.from({ length: 12 }, (_, i) => ({ id: i + 2, name: 'Owl ' + i }))
  assert.equal(everybody(crowd.slice(0, 3)), 'Owl 0, Owl 1 and Owl 2')
  assert.equal(everybody(crowd), 'Owl 0, Owl 1 and ten others')
  assert.equal(
    everybody(crowd.slice(0, 5).map((p) => ({ ...p, standin: true }))),
    'Owl 0, Owl 1 and three others (stand-ins)',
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
  const g = begin()
  const back = { game: g, crew: [2], plan: [], back: {} }
  assert.match(text(chips({ ...back, lines: [{ ...shot, also: undefined }], at: 1 })), /Dot’s own stand-in/)
  assert.match(text(chips({ ...back, lines: [{ ...shot, ...me, also: undefined }], at: 1 })), /Your own/)
  assert.match(text(chips({ ...back, lines: [], at: 0 })), /Nobody needed this ball/)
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
  // A picture with two moons has to say which.
  const arrow = lockRules(
    pictures.findIndex((p) => p.name === 'right arrow'),
    'none',
  )
  assert.equal(page.foundIt([2], arrow), 'You found the bottom moon. Nobody else had shown a way to it.')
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

test('the morning after says what friends made of the night, and leads back to a vault that held', () => {
  const lefty = { id: 5, name: 'Lefty', standin: true as const }
  const eve = {
    day: '2026-12-27',
    runs: [
      { ...moth, ...went(3, [1, null, 1]) },
      { ...dot, ...went(2, [1, 2]) },
      { ...lefty, ...went(2, [null, null]) },
      { id: 6, name: 'Quiet Fox', ...went(0, [1, 1, 1, 1]) },
    ],
  }
  const says =
    'Dot and Lefty (stand-ins) cracked it on ball 2 and Velvet Moth on ball 3. Three of the balls went down your chalk.'
  assert.equal(aftermath(eve.runs, 1, true), says)
  assert.equal(aftermath(eve.runs.slice(3), 1, true), 'Nobody else got in.')
  // Nobody is named for a vault that held, and one of one's own is no reason to say it of others.
  assert.equal(aftermath(eve.runs.slice(3), 1, false), '')
  assert.equal(aftermath([], 1, true), '')
  const back = (more: Partial<Week['back'][number]>) => [
    { day: eve.day, seed, rules: rules(), stage: 'done' as const, ball: 0, ...more },
  ]
  const front = (w: Partial<Week>) =>
    frontPage(paper({ step: 'look', daily: daily({ stage: 'look' }), week: week({ eve, ...w }) }))
  const held = front({ back: back({}) })
  assert.match(
    text(held),
    RegExp('Last night Your vault held. Now everybody’s chalk is on it. ' + 'Dot and Lefty'),
  )
  assert.match(held, /data-cmd="today:issue:2026-12-27"[^>]*>Go back for it</)
  assert.equal(held.match(/red main/g)?.length, 1, 'tonight’s goes first')
  // Paid by now, or never held: nothing to go back for.
  for (const more of [{ ball: 3 }, { paid: 2 }])
    assert.doesNotMatch(front({ back: back(more) }), /Your vault held|Go back for it/)
  assert.doesNotMatch(front({ back: back({ ball: 3 }), eve: { ...eve, runs: [] } }), /Last night/)
  assert.doesNotMatch(front({ back: back({ day: '2026-12-26' }) }), /Last night/, 'not of the night before')
})

test('news opens the glass on the ball it is about', () => {
  const seen = look({ daily: daily() })
  const late = { ...moth, from: 0 as const, at: 0 }
  assert.equal(newest(seen, { daily: daily({ looks: [...daily().looks, late] }) }), 0)
  assert.equal(newest(look({ daily: daily({ looks: [] }) }), { daily: daily() }), 2)
  assert.equal(newest(seen, { daily: daily() }), undefined)
  assert.equal(newest({ ...seen, day: '2026-12-27' }, { daily: daily() }), undefined)
  const rung = { rung: true as const, at: 0, lines: [0, 0, 0, 2] }
  assert.equal(newest(seen, { daily: daily({ mabel: rung }) }), 3)
  const over = daily({ stage: 'done', crack: { ...went(3), actions: [] } })
  const now = { daily: over, table: table([[dot, went(2)]]) }
  assert.equal(newest(look({ daily: over, table: table([]) }), now), 1)
  assert.equal(newest(look(now), now), undefined)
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
  assert.match(frontPage(paper()), /<details class="quit"><summary>Leave this crew<\/summary>.*today:quit/)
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
