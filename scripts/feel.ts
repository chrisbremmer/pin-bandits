// npm run feel   how one drop handles: today's nudge against the save
//
// Every setup shot of the 30 boards, pushed left and right at each gate. For
// each gate this prints what a push does to the cup, how well a person can
// read it, what three simple players open and score, how long a drop takes on
// screen and whether any ball jams. It chose saveGate in src/physics.ts and
// hover in src/flight.ts.
//
// PB_GATES=592x520,608x700 npm run feel   compares other heights and strengths
// PB_HEISTS=20000 npm run feel            heists per player (default 20000)
import {
  cups,
  fps,
  gateY,
  initPhysics,
  saveGate,
  shift,
  shove,
  simulate,
  type Gate,
  type Path,
} from '../src/physics'
import { aim, aimY } from '../src/aim'
import { Flight, crawl, hover, lead, pace, type Slow } from '../src/flight'
import { titles, unlocked, type Mode } from '../src/rules'
await initPhysics()

const well = 600 / 7
const half = well / 2
const cupAt = (x: number) => Math.max(0, Math.min(6, Math.floor(x / well)))
const bits = (m: number) => m.toString(2).split('1').length - 1
const ids = (m: number) => Array.from({ length: 9 }, (_, i) => i).filter((i) => m & (1 << i))
const mask = (hits: number[]) => hits.reduce((m, i) => m | (1 << i), 0)
const pct = (n: number, of: number) => (of ? Math.round((100 * n) / of) + '%' : '—')
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length
const at = (sorted: number[], q: number) => sorted[Math.floor((sorted.length - 1) * q)]
/** Quarter-second windows in which a ball barely moved for 3/4 second, as in scripts/physics.ts. */
const rests = (p: Path) =>
  [p.frames, ...p.branches.map((b) => b.frames)].reduce((n, f) => {
    for (let i = 90; i < f.length; i += 30)
      if ([30, 60, 90].every((k) => Math.abs(f[i].x - f[i - k].x) + Math.abs(f[i].y - f[i - k].y) < 6)) n++
    return n
  }, 0)
const ticks = (p: Path) =>
  Math.max(p.frames.length - 1, ...p.branches.map((b) => b.start + b.frames.length - 1))

type Shot = { seed: number; step: number; lane: number; rail: number; free: Path; line: number }
const shots: Shot[] = []
const trouble: string[] = []
/** One shot, or nothing if the ball was lost or never came down. */
function fly(s: Omit<Shot, 'free' | 'line'>, nudge: number, gate?: Gate) {
  try {
    const p = simulate(shift(s.seed, s.step), s.lane, s.rail, s.seed, s.step, nudge, gate)
    const name = [s.seed, s.step, s.lane, s.rail, nudge, gate ? gate.y + 'x' + gate.shove : 'printed'].join(
      '/',
    )
    if (rests(p)) trouble.push(name + ' rested and needed the cabinet shake')
    if (ticks(p) > fps * 7) trouble.push(name + ' took ' + (ticks(p) / fps).toFixed(1) + ' s')
    return p
  } catch (e) {
    trouble.push(String(e))
  }
}
const started = performance.now()
for (let seed = 0; seed < 30; seed++)
  for (let step = 0; step < 4; step++)
    for (let lane = 0; lane < 5; lane++)
      for (const rail of [-1, 1]) {
        const free = fly({ seed, step, lane, rail }, 0)
        // A ball left alone falls the same way whatever gate it passes.
        if (free) shots.push({ seed, step, lane, rail, free, line: mask(aim(free).pins.map((p) => p.id)) })
      }

const value = (p: Path) => cups[p.cup] + p.tricks
type Pushed = {
  gate: Gate
  name: string
  window: Slow
  /** Ticks left before the gate when the arrows have been up for half their time. */
  halfway: number
  left: (Path | undefined)[]
  right: (Path | undefined)[]
}
function push(gate: Gate, name: string, window: Slow): Pushed {
  const side = (way: number) => shots.map((s) => fly(s, way, gate))
  // Walk the window at the pace the board keeps, a millisecond at a time.
  const walk: number[] = []
  for (let t = 0; t < window.lead; t += pace({ ...still, t, gate: window.lead, window }) / 1000) walk.push(t)
  return {
    gate,
    name,
    window,
    halfway: Math.round(window.lead - walk[walk.length >> 1]),
    left: side(-1),
    right: side(1),
  }
}
const still = { chosen: 0, slow: false, reduced: false, beats: [] }
/** Where a ball left alone is `early` ticks before it crosses a gate. */
function crossing(s: Shot, gate: Gate, early = 0) {
  const tick = s.free.frames.findIndex((q) => q.y >= gate.y)
  const x = s.free.frames[Math.max(0, tick - early)].x
  return { tick, x, cup: cupAt(x) }
}
/** One cup over if the ball is within half a cup of that divider, otherwise it
 * stays. Undefined when there is no cup on that side to push into. */
function reading(x: number, way: number) {
  const cup = cupAt(x)
  if (cup + way < 0 || cup + way > 6) return
  const near = (way > 0 ? (cup + 1) * well - x : x - cup * well) < half
  return { near, guess: near ? cup + way : cup }
}
/** How often the rule is right when the ball is read `early` ticks before the gate. */
function readable(g: Pushed, early: number) {
  let read = 0,
    right = 0
  for (const [i, s] of shots.entries())
    for (const [way, list] of [
      [-1, g.left],
      [1, g.right],
    ] as const) {
      const r = reading(crossing(s, g.gate, early).x, way)
      if (!r || !list[i]) continue
      read++
      if (list[i]!.cup === r.guess) right++
    }
  return pct(right, read)
}

function nudgeRow(g: Pushed) {
  let n = 0,
    withPush = 0,
    against = 0,
    same = 0,
    one = 0,
    symbols = 0,
    read = 0,
    right = 0,
    near = 0,
    works = 0,
    backfires = 0,
    far = 0,
    stays = 0,
    under = 0
  for (const [i, s] of shots.entries()) {
    const c = crossing(s, g.gate)
    if (s.free.cup === c.cup) under++
    for (const [way, list] of [
      [-1, g.left],
      [1, g.right],
    ] as const) {
      const p = list[i]
      if (!p) continue
      n++
      const moved = Math.sign(p.cup - s.free.cup) * way
      if (!moved) same++
      else if (moved > 0) withPush++
      else against++
      if (p.cup - s.free.cup === way) one++
      if (mask(p.hits) === mask(s.free.hits)) symbols++
      const r = reading(c.x, way)
      if (!r) continue
      read++
      if (p.cup === r.guess) right++
      if (r.near) {
        near++
        if (p.cup === c.cup + way) works++
        else if ((p.cup - c.cup) * way < 0) backfires++
      } else {
        far++
        if (p.cup === c.cup) stays++
      }
    }
  }
  return [
    g.name,
    pct(withPush, n),
    pct(against, n),
    pct(same, n),
    pct(one, n),
    pct(right, read),
    pct(works, near) + ' / ' + pct(backfires, near),
    pct(stays, far),
    pct(under, shots.length),
    pct(symbols, n),
  ]
}
/** The rule as a person meets it: read when the arrows come up, half way
 * through their time, and at the last moment. */
const readRow = (g: Pushed) => [
  g.name,
  readable(g, g.window.lead),
  readable(g, g.halfway),
  readable(g, 0),
  (g.window.lead / fps).toFixed(2) + ' s',
]

let s = 0
function R(n: number) {
  s = (s + 0x6d2b79f5) | 0
  let t = Math.imul(s ^ (s >>> 15), 1 | s)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
}
const counts = (m: number) => [0, 1, 2].map((c) => bits((m >> (3 * c)) & 7))
/** Knows only that moons hang under chutes 1 and 2, stars under 3 and bolts
 * under 4 and 5: aims at a column with nothing tagged, then at the emptiest. */
function byColumn(step: number, tags: number) {
  if (step === 0) return R(2) ? 1 : 3
  const c = counts(tags)
  const missing = [0, 1, 2].filter((k) => !c[k])
  const column = missing.length ? missing[R(missing.length)] : c.indexOf(Math.min(...c))
  return column === 1 ? 2 : column * 1.5 + R(2)
}
const players: [string, (board: Shot[], step: number, tags: number) => number][] = [
  ['Random play', () => R(5)],
  ['Knows the chute columns', (_board, step, tags) => byColumn(step, tags)],
  [
    'Follows the line',
    (board, step, tags) => {
      // The chute whose chalk tags most new symbols. A tie goes to the column
      // the player would have aimed at anyway, then to chance.
      const fresh = [0, 1, 2, 3, 4].map((lane) => bits(board[lane * 2].line & ~tags))
      const top = [0, 1, 2, 3, 4].filter((lane) => fresh[lane] === Math.max(...fresh))
      const habit = byColumn(step, tags)
      return top.includes(habit) ? habit : top[R(top.length)]
    },
  ],
]
const doors: Mode[] = ['reels', 'diamond', 'dynamite', 'wheel', 'motherlode']
const heists = Number(process.env.PB_HEISTS ?? 20000)
/** Four drops by one player. `read` says whether a push can be read: if so the
 * player looks half way through the arrows' time and pushes toward a richer cup
 * when the ball is within half a cup of it. If not, the push is left, right or
 * nothing at random, as people do today. */
function play(g: Pushed, pick: (typeof players)[number][1], read: boolean) {
  const open = new Map<Mode, number>()
  let setup = 0,
    tagged = 0
  // The same boards and the same luck for every player and gate.
  s = 20261224
  for (let i = 0; i < heists; i++) {
    const seed = R(30)
    let tags = 0
    for (let step = 0; step < 4; step++) {
      const from = (seed * 4 + step) * 10
      const k = from + pick(shots.slice(from, from + 10), step, tags) * 2 + R(2)
      const c = crossing(shots[k], g.gate, g.halfway)
      const sides = [-1, 1].filter((way) => {
        const r = reading(c.x, way)
        return r?.near && cups[c.cup + way] > cups[c.cup]
      })
      const way = read ? (sides[0] ?? 0) : [0, -1, 1][R(3)]
      const p = (way < 0 ? g.left[k] : way > 0 ? g.right[k] : undefined) ?? shots[k].free
      setup += value(p) + 20 * bits(mask(p.hits) & ~tags)
      tags |= mask(p.hits)
    }
    tagged += bits(tags)
    for (const door of unlocked(ids(tags))) open.set(door, (open.get(door) ?? 0) + 1)
  }
  return [
    Math.round(setup / heists),
    (tagged / heists).toFixed(2),
    ...doors.map((d) => pct(open.get(d) ?? 0, heists)),
  ]
}
/** A drop on screen at 60 frames a second when nobody presses anything, so the
 * slow window runs out: seconds in all, and seconds the arrows are up. */
function screen(g: Pushed) {
  const up: number[] = []
  const list = shots.map((shot) => {
    const p = { ...shot.free, gate: crossing(shot, g.gate).tick }
    const scene = { seed: shot.seed, step: shot.step, theme: 'setup', tags: [], hits: [], gold: -1 }
    const flight = new Flight([p], scene, { live: true, variant: () => p, window: g.window })
    let ms = 0,
      offered = 0
    for (; !flight.done; ms += 1000 / 60) {
      if (flight.offered) offered += 1000 / 60
      flight.tick(1000 / 60)
    }
    up.push(offered / 1000)
    return ms / 1000
  })
  list.sort((a, b) => a - b)
  return [
    g.name,
    [at(list, 0.1), at(list, 0.5), at(list, 0.9)].map((n) => n.toFixed(1)).join(' / '),
    mean(list).toFixed(2),
    mean(up).toFixed(2),
  ]
}
function table(head: string[], rows: (string | number)[][]) {
  console.log('| ' + head.join(' | ') + ' |')
  console.log(
    '|---|' +
      head
        .slice(1)
        .map(() => '---:|')
        .join(''),
  )
  for (const row of rows) console.log('| ' + row.join(' | ') + ' |')
  console.log()
}

const today: Gate = { y: gateY, shove }
const printed: Slow = { lead, crawl, ease: 12 }
const wanted = process.env.PB_GATES?.split(',').map((text) => {
  const [y, strength] = text.split('x').map(Number)
  return { y, shove: strength }
})
const gates = wanted
  ? wanted.map((g) => push(g, 'y=' + g.y + ', ' + g.shove + ' px/s', hover))
  : [
      push(today, 'Today’s nudge (y=' + today.y + ', ' + today.shove + ' px/s)', printed),
      push(saveGate, 'The save (y=' + saveGate.y + ', ' + saveGate.shove + ' px/s)', hover),
    ]
console.log(
  `${shots.length} setup drops on 30 boards, each pushed left and right at every gate: ${shots.length * (1 + 2 * gates.length)} shots in ${Math.round((performance.now() - started) / 1000)} s.\n`,
)
console.log('## What a push does\n')
table(
  [
    'Gate',
    'Cup moves with the push',
    'Against it',
    'Not at all',
    'Exactly one cup with it',
    'Half-a-cup rule is right',
    'Near the divider: goes over / backfires',
    'Far from it: stays',
    'Left alone, lands in the cup it is over',
    'Same symbols',
  ],
  gates.map(nudgeRow),
)
console.log(
  'With, against and not at all compare the cup with the same drop left alone. The half-a-cup rule is read off the ball as it crosses the gate: one cup over if it is within half a cup of the divider on the pushed side, otherwise it stays where it is. Pushes at a wall, with no cup to go to, are left out of the rule columns.\n',
)
console.log('## How early the push can be read\n')
table(
  [
    'Gate',
    'Rule right, read as the arrows come up',
    'Half way through their time',
    'At the last moment',
    'Board time the arrows cover',
  ],
  gates.map(readRow),
)
console.log(
  'The push lands at the gate whenever the thumb comes down, so a person reads the ball earlier than the gate. Half way is by the clock on the wall, not the board’s.\n',
)
console.log('## What three players open and score\n')
table(
  ['Gate', 'Player', 'Setup score', 'Tags', ...doors.map((d) => titles[d])],
  gates.flatMap((g, i) => players.map(([name, pick]) => [g.name, name, ...play(g, pick, !!wanted || i > 0)])),
)
console.log(
  `${heists} heists a row on the same boards with the same luck, rails at random. The line is each chute’s true path down to y=${aimY}, and its follower takes the chute whose line tags most new symbols. ${wanted ? 'Every player' : 'At the save every player'} reads the ball half way through the arrows’ time and pushes toward a richer cup when it is within half a cup of it, and otherwise leaves the ball alone.${wanted ? '' : ' At today’s gate nobody can read the push, so it is left, right or nothing at random.'}\n`,
)
console.log('## Time and trouble\n')
table(
  ['Gate', 'Seconds a drop is on screen, p10 / median / p90', 'Mean', 'Seconds the arrows are up'],
  gates.map(screen),
)
console.log(
  'Measured with the slow window running out untouched, which is the longest a drop can take.\n\n' +
    (trouble.length
      ? trouble.length + ' shots in trouble:\n' + trouble.map((t) => '- ' + t).join('\n')
      : 'No ball was lost, left unresolved, rested long enough to need the cabinet shake or took over 7 seconds.'),
)
