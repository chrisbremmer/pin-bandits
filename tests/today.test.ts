import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { lockRules, pictures, type House } from '../src/lock'
import { lockOf, shots, type Shot } from '../src/odds'
import { Fault, type Chalk, type Daily, type Glass, type Result, type Table, type Week } from '../src/league'
import { nightly } from '../src/payroll'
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
  news,
  orders,
  overnight,
  owing,
  plea,
  ranked,
  shotOf,
  stamps,
  step,
  tally,
  thanks,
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
  // A dark ball says who gets it, where that is settled, and else only that it is dark.
  const dark = (at: number, more: Partial<Parameters<typeof chips>[0]> = {}) =>
    text(chips({ game: g, lines: [moon], plan: [], crew: [2], at, ...more }))
  const invited = 'Nobody has thrown this ball yet. Whoever looks round next gets it.'
  assert.deepEqual(
    [2, 3].map((at) => dark(at, { next: 2 })),
    [invited, invited],
  )
  assert.equal(dark(3), 'Nobody has thrown this ball yet.')
  assert.equal(dark(3, { next: 0 }), 'Nobody has thrown this ball yet.')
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
    /Mabel, at the telephone exchange, .* picked at random, so they are no advice, except on/,
  )
  // When she rings and what she brings takes two sentences to tell, and no more.
  const rule = /Mabel, at .*?(?= The chalk stays)/.exec(help)![0]
  assert.equal(rule.match(/[.!?](?= |$)/g)?.length, 2)
  // On a night she has looked them up both of hers say so, and neither says which it is.
  const pair = [hers, chalk(0, 1, lights(1, []), 'Mabel')]
  const known = chips({ game: g, lines: pair, plan: [], crew: [], at: 1, works: true })
  assert.deepEqual(
    [known.match(/<small class="si">1 of 2 works</g)?.length, /random/.test(known)],
    [2, false],
  )
  assert.match(rule, /three that held: then she looks them up .* one of her two on each ball works\.$/)
  // Whoever threw the very same shot after them is on it as well.
  const both = { ...again, also: [{ id: 1, name: 'Me', you: true as const }] }
  const two = chips({ game: g, lines: [both], plan: [], crew: [2, 3], at: 2 })
  assert.match(two, /aria-label="Dot and You: lights top moon"/)
  assert.match(text(two), /Dot \+1/)
  // On a night with one nudge a line that takes it says so, and on another it does not.
  const pushed = chalk(
    2,
    1,
    lights(1, [0], (s) => !!s.nudge),
  )
  const on = (house: House) => chips({ game: begin(house), lines: [pushed], plan: [], crew: [2], at: 1 })
  assert.match(text(on('nudge')), /nudge/)
  assert.doesNotMatch(text(on('none')), /nudge/)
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
  assert.equal(says({ follow: l }), 'Tilt Drop on Dot’s chalk')
  assert.equal(says({ follow: { ...l, you: true } }), 'Tilt Drop on your own chalk')
  assert.equal(says({}), 'Tilt Drop without chalk')
  assert.equal(says({ seen: false }), 'Tilt Drop')
  assert.equal(says({ needed: 2 }), 'Tilt Drop ball 3 needs this chute')
  // A line that lights only what is lit is a ball wasted, and nobody has to find out.
  const past = advance(g, drop(lights(0, [0], down(0))))
  assert.equal(
    says({ game: past, follow: chalk(2, 1, lights(1, [0])) }),
    'Tilt Drop on Dot’s chalk, nothing new',
  )
  // While the plan plays itself there is a way to stop it.
  assert.match(controls({ game: g, rail: 1, beat: true, seen: true, follow: l }), /today:hold/)
})

test('both buttons say what the glass can do, and nothing that was not measured', () => {
  const says = (odds: Glass['odds'], { plan = 0, friends = 0 } = {}) => {
    const [, now, later] = /Crack it now (.*) Come back later (.*) How is that measured\?/.exec(
      text(offer({ odds, friends }, plan)),
    )!
    return [now, later]
  }
  /** With one friend in, and with three. */
  const come = (one: number, three: number, shorter = 0.4) => [
    { friends: 1, open: one, shorter: 0 },
    { friends: 3, open: three, shorter },
  ]
  const keeps = 'the chalk will still be here'
  // No certain way: the measured figures, now, with one friend in and with three.
  assert.deepEqual(says({ now: 0.42, sure: 0, friends: come(0.61, 0.74) }), [
    'opens about 4 times in 10',
    'about 6 with one friend in, 7 with three',
  ])
  const later = (now: number, one: number, three: number, friends = 0) =>
    says({ now, sure: 0, friends: come(one, three) }, { friends })[1]
  assert.equal(later(0.42, 0.61, 0.74, 1), 'about 6 with one more friend in, 7 with three')
  assert.equal(later(0.7, 0.81, 0.97), 'about 8 with one friend in, nearly always with three')
  // A figure that stays what it was is not said twice.
  assert.equal(later(0.42, 0.44, 0.61), 'about 6 with three friends in')
  assert.equal(later(0.42, 0.61, 0.62), 'about 6 with one friend in')
  assert.equal(later(0.42, 0.4, 0.44, 2), 'about the same with three more friends in')
  // One night's friends can make the choice harder, and that is said as well.
  assert.equal(later(0.92, 0.8, 0.8), 'about 8 with one friend in')
  assert.equal(
    says({ now: 0.42, sure: 0, friends: [{ friends: 1, open: 0.6, shorter: 0 }] })[1],
    'about 6 with one friend in',
  )
  // Where nobody can come any more it says nothing about waiting for them.
  assert.deepEqual(says({ now: 0.8, sure: 0 }), ['opens about 8 times in 10', keeps])
  // A certain way says in how many balls, and never by which lines.
  assert.deepEqual(says({ now: 0.7, sure: 3, friends: come(0.8, 0.8) }, { friends: 1 }), [
    'the chalk can open it in three',
    'with three more friends, a shorter way about 4 times in 10',
  ])
  assert.equal(says({ now: 0.7, sure: 3, friends: come(0.8, 0.8, 0.24) })[1], keeps)
  assert.equal(says({ now: 0.7, sure: 2 })[1], keeps)
  // A player's own plan goes before either.
  const planned = says({ now: 0.7, sure: 3, friends: come(0.8, 0.8) }, { plan: 4 })
  assert.equal(planned[0], 'your plan opens it on ball 4')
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
const table = (rows: [typeof dot | typeof moth, Result | undefined][], mine = went(3)): Table => ({
  day,
  crew,
  sealed: false,
  rows: [
    { id: 1, name: 'Me', you: true, looked: true, ...mine },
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
  assert.deepEqual(overnight(before, table([[dot, went(2)]]), 1, { stage: 'glass' }).lines, [
    'Dot (stand-in) opened it on ball 2.',
  ])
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
    /two for ball.4\. She looked them up: one on each ball works\.$/,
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
    offer(first.glass, 0),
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
  assert.equal(says(1, { missing: [0] }), 'Velvet Moth has looked. Nobody has found the moon yet.')
  assert.equal(
    says(3, { missing: [0, 6] }),
    'Velvet Moth, Nell and Dot (stand-in) have looked. Nobody has found the moon or the bolt yet.',
  )
  assert.equal(
    says(5, { missing: [0, 3, 6] }),
    'Velvet Moth, Nell, Dot (stand-in) and two more have looked. Nobody has found any of it yet.',
  )
  assert.equal(
    says(2, { way: 'shorter' }),
    'Velvet Moth and Nell have looked. Every symbol has been found. A shorter way has not.',
  )
  assert.equal(
    says(1, { way: 'any' }),
    'Velvet Moth has looked. Every symbol has been found. A way to light them all has not.',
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
  assert.equal(unfound({ job, rules: rules() }, []), ' Nobody has found the moon or the bolt yet.')
  assert.equal(unfound({ job, rules: rules() }, [6]), ' Nobody has found the moon yet.')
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
    'The chalk had no way in. You found one.',
    'the chalk had no way in',
    'where the glass had no way in',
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
  assert.equal(says(mine), 'Copper Fox has the moon and the star. Nobody has found the bolt. #today')
  assert.equal(
    says([chalk(1, 0, lights(0, []))]),
    'Copper Fox has looked. Nobody has found any of it. #today',
  )
  // Whoever had it first has it, and what two of them threw is chalked once for both.
  const also = [{ ...chalk(moth.id, 0, moon), also: [me] }, chalk(1, 1, star)]
  const dark = ' Nobody has found the bolt. #today'
  assert.equal(
    says(also, { looks: [moths], at: 5 }, false),
    'Velvet Moth has the moon, and Copper Fox the star.' + dark,
  )
  assert.equal(says(also, { looks: [moths], at: 1 }), 'Copper Fox has the moon and the star.' + dark)
  assert.equal(
    says([mine[0], chalk(magpie.id, 3, lights(3, [6]))], { looks: [magpie] }),
    'Copper Fox has the moon, and Dapper Magpie the bolt. Nobody has found the star. #today',
  )
  // Not every line of a big crew hangs, and it is no less found for that.
  assert.equal(
    says([mine[0]], { looks: [{ ...magpie, found: [6] }] }),
    'Copper Fox has the moon, and Dapper Magpie the bolt. Nobody has found the star. #today',
  )
  // What Mabel rang in is on nobody else's glass, so a friend would look for it in vain.
  const hers = { ...chalk(0, 3, lights(3, [6])), name: 'Mabel' }
  assert.equal(says([...mine, hers]), says(mine))
  // What somebody had been missing goes to them, with a name under it.
  const all = [...mine, bolt]
  assert.equal(says(all, { looks: [moths], found: [3] }), 'Found your star, Velvet Moth. Copper Fox. #today')
  assert.equal(
    says(mine, { looks: [moths, magpie], found: [0, 3] }),
    'Found your moon and star, Velvet Moth and Dapper Magpie. Nobody has found the bolt. Copper Fox. #today',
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
    const { want, lights: does, free } = lockOf(dealt.seed, dealt.rules)
    const may = free(0)
    for (const half of [0, 2])
      for (const i of want.keys())
        assert.ok(
          [half, half + 1].some((ball) => does[ball].some((mask, shot) => may[shot] && mask & (1 << i))),
        )
  }
  // Later on, and with nothing left to find, it is about the lock.
  const lit = 'The whole picture is on the glass. '
  assert.equal(says(all, { looks: [moths], found: [3] }, false), lit + 'Who opens it first? #today')
  assert.equal(says(all, { looks: [moths] }), lit + 'Who opens it first? #today')
  const rows = [{ ...moth, you: false, looked: true, cracked: true }]
  assert.equal(
    says(all, { looks: [moths] }, true, { day, crew, sealed: true, rows }),
    lit + 'Who is next? #today',
  )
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
  assert.match(says({ glass: glass() }), /this lock opens about 4 times in 10\./)
  // While friends may still come it says what for. Here one has been.
  const friends = [
    { friends: 1, open: 0.6, shorter: 0 },
    { friends: 3, open: 0.7, shorter: 0 },
  ]
  assert.match(
    says({ glass: glass({ friends }) }),
    /opens about 4 times in 10, and about 6 with one more friend in, 7 with three\./,
  )
  assert.match(
    says({ glass: glass({ sure: 3 }) }),
    /The chalk can open this lock in three\. It does not say with which lines\./,
  )
  assert.match(
    says({ glass: glass({ sure: 3 }), was: { now: 0.4, sure: 0 } }),
    /in three\. It does not say with which lines\. It was about 4 times in 10 when you left\./,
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
    assert.doesNotMatch(says, /Telegram|better than|no way in/)
  }
})

test('one card ends a night: the stamp, the telegram, whose chalk, the crew and that it is done', () => {
  const next = { place: 2, blurb: 'Light the V.' }
  const html = done(
    went(2, [2, null], { sure: 3 }),
    { line: 'Pin Bandits.' },
    { payroll: 4, next },
    { state: 'in', problem: '' },
  )
  const says = text(html)
  const order = [
    'Cracked on ball 2',
    owing(day).says,
    'Four of the thirty paid so far.',
    'One ball on Dot’s chalk (stand-in) and one where nobody had been. One ball better than the chalk.',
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
  // A second go that holds is nobody's to keep. Its card offers another.
  const again = done(held, { old: true }, {}, { state: 'in', problem: '', again: went(0, [1, 1, 1, 1]) })
  assert.match(text(again), /Four balls on your own\./)
  assert.match(again, /data-cmd="frame:glass"[^>]*>Try it again</)
  // One that opened it pays, in lighter ink, and the night stays what it was.
  const paid = done(held, { old: true }, { paid: { ...went(3, [2, 1, 2]), actions: [] }, payroll: 2 })
  assert.match(paid, /class="verdict late">Cracked on ball 3</)
  assert.match(text(paid), /Telegram .* Two of the thirty paid so far\./)
  assert.match(text(paid), /Paid late\. What the night came to stands\./)
  assert.match(text(paid), /You Held/)
  assert.doesNotMatch(paid, /Go back for it|Try it again/)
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
  assert.equal(says({ opened: false }), 'How it was opened is shown after your second go.')
  assert.equal(says({ opened: true }), 'The wire is down, so this is the chalk alone.')
  // One shot at a time: who threw it, and whether anybody had been there.
  const shot = { ...chalk(2, 1, lights(1, [0])), standin: true as const, also: [me], own: true as const }
  assert.equal(
    says({ runs, shot, opened: true }),
    'Thrown by you, and by Dot (stand-in). Nobody had chalked it.',
  )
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
  assert.match(card([wide, wider]), /They light nothing wanted\. That is worth knowing too\./)
  assert.match(card([moon, star], { found: [0] }), /You found the moon\. Nobody else had\./)
  assert.match(
    card([moon, { ...star, lit: [3, 6] }]),
    /They light the whole picture\. The same two shots will do it again\./,
  )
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
  assert.equal(page.foundIt([0, 6], rules()), 'You found the moon and the bolt. Nobody else had.')
  // A picture with two moons has to say which.
  const arrow = lockRules(
    pictures.findIndex((p) => p.name === 'right arrow'),
    'none',
  )
  assert.equal(page.foundIt([2], arrow), 'You found the bottom moon. Nobody else had.')
})

test('an invitation says what is there, and leaving a crew is asked once and told', () => {
  assert.equal(
    bid('Quiet Owls', { stage: 'glass', from: 0 }, 2),
    'I left chalk on tonight’s vault. Balls 3 and\u00a04 are yours.',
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
  assert.match(monday(last), /How last week ended Name Opened Balls P2 4 of 4 12 You 3 of 4 9/)
  assert.doesNotMatch(monday(last.slice(1)), /How last week ended/)
  assert.doesNotMatch(monday([]), /How last week ended/)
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
