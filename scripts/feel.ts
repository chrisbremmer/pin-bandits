// npm run feel   how one drop handles: today's nudge against the save
//
// Every setup shot of the 30 boards, pushed left and right at each gate. It
// prints what a push does, what saves are worth, how low the chalk may run,
// what three simple players open and score, and how long a drop takes. It chose
// saveGate in src/physics.ts, hover in src/flight.ts, saveAimY in src/aim.ts and
// saves in src/games/twist.ts.
//
// PB_GATES=592x520,608x700,620 npm run feel   compares other gates with the save.
//                                             A height alone carries the ball.
// PB_HEISTS=20000 npm run feel                heists per player (default 20000)
import {
  cupAt,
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
import { aim, aimY, saveAimY } from '../src/aim'
import { Flight, breath, crawl, hover, lead, type Slow } from '../src/flight'
import { titles, unlocked, type Mode } from '../src/rules'
import { saves } from '../src/games/twist'
await initPhysics()

const bits = (m: number) => m.toString(2).split('1').length - 1
const ids = (m: number) => Array.from({ length: 9 }, (_, i) => i).filter((i) => m & (1 << i))
const mask = (hits: number[]) => hits.reduce((m, i) => m | (1 << i), 0)
const pct = (n: number, of: number) => (of ? Math.round((100 * n) / of) + '%' : '—')
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length
const value = (p: Path) => cups[p.cup] + p.tricks
/** Quarter-second windows in which a ball barely moved for 3/4 second, as in scripts/physics.ts. */
const rests = (p: Path) =>
  [p.frames, ...p.branches.map((b) => b.frames)].reduce((n, f) => {
    for (let i = 90; i < f.length; i += 30)
      if ([30, 60, 90].every((k) => Math.abs(f[i].x - f[i - k].x) + Math.abs(f[i].y - f[i - k].y) < 6)) n++
    return n
  }, 0)
const ticks = (p: Path) =>
  Math.max(p.frames.length - 1, ...p.branches.map((b) => b.start + b.frames.length - 1))
const called = (g: Gate) => 'y=' + g.y + (g.shove ? ', ' + g.shove + ' px/s' : ', carried')

type Shot = { seed: number; step: number; lane: number; rail: number; free: Path }
const shots: Shot[] = []
const trouble: string[] = []
/** One shot. A ball that is lost or never comes down stops the script. */
function fly(s: Omit<Shot, 'free'>, nudge: number, gate?: Gate) {
  const p = simulate(shift(s.seed, s.step), s.lane, s.rail, s.seed, s.step, nudge, gate)
  const name = [s.seed, s.step, s.lane, s.rail, nudge, gate ? called(gate) : 'left alone'].join('/')
  if (rests(p)) trouble.push(name + ' rested and needed the cabinet shake')
  if (ticks(p) > fps * 7) trouble.push(name + ' took ' + (ticks(p) / fps).toFixed(1) + ' s')
  return p
}
const started = performance.now()
// Ten to a board and drop, the rails of a chute side by side.
for (let seed = 0; seed < 30; seed++)
  for (let step = 0; step < 4; step++)
    for (let lane = 0; lane < 5; lane++)
      for (const rail of [-1, 1]) {
        const s = { seed, step, lane, rail }
        // A ball left alone falls the same way whatever gate it passes.
        shots.push({ ...s, free: fly(s, 0) })
      }
type Pushed = { gate: Gate; name: string; window: Slow; left: Path[]; right: Path[] }
const push = (gate: Gate, name: string, window: Slow): Pushed => {
  // A carried ball is paid by the neon marker it would have met left alone, as in shoot().
  const priced = ({ free }: Shot): Gate =>
    gate.shove === undefined ? { ...gate, neon: free.frames.length - 1 } : gate
  return {
    gate,
    name: name + ' (' + called(gate) + ')',
    window,
    left: shots.map((s) => fly(s, -1, priced(s))),
    right: shots.map((s) => fly(s, 1, priced(s))),
  }
}
const crossing = (p: Path, gate: Gate) => p.frames.findIndex((q) => q.y >= gate.y)

function table(head: string[], rows: (string | number)[][]) {
  const line = (cells: (string | number)[]) => console.log('| ' + cells.join(' | ') + ' |')
  line(head)
  console.log('|---|' + '---:|'.repeat(head.length - 1))
  rows.forEach(line)
  console.log()
}

function pushRow(g: Pushed) {
  let n = 0,
    over = 0,
    stays = 0,
    walls = 0,
    dead = 0,
    under = 0,
    symbols = 0
  for (const [i, { free }] of shots.entries()) {
    const { x } = free.frames[Math.max(0, crossing(free, g.gate) - g.window.lead)]
    if (cupAt(x) === free.cup) under++
    for (const [way, p] of [
      [-1, g.left[i]],
      [1, g.right[i]],
    ] as const) {
      if (mask(p.hits) === mask(free.hits)) symbols++
      if (cups[free.cup + way] === undefined) {
        walls++
        if (p.cup === free.cup) dead++
        continue
      }
      n++
      if (p.cup === free.cup + way) over++
      else if (p.cup === free.cup) stays++
    }
  }
  return [
    g.name,
    pct(over, n),
    pct(stays, n),
    pct(n - over - stays, n),
    pct(dead, walls),
    pct(symbols, 2 * shots.length),
    pct(under, shots.length),
  ]
}

let s = 0
function R(n: number) {
  s = (s + 0x6d2b79f5) | 0
  let t = Math.imul(s ^ (s >>> 15), 1 | s)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
}
const heists = Number(process.env.PB_HEISTS ?? 20000)
/** What each drop would gain from its better side, or nothing. */
const gains = (g: Pushed) =>
  shots.map((shot, i) =>
    Math.max(0, value(g.left[i]) - value(shot.free), value(g.right[i]) - value(shot.free)),
  )
/** Points a heist gains from so many saves on random drops, for someone who
 * takes the first gain on offer, someone who holds out for a good one, and
 * someone who knew all four drops beforehand. */
function worth(gain: number[], count: number) {
  // What k saves are still worth with d drops to come: hold out below the difference.
  const V = Array.from({ length: count + 1 }, () => [0, 0, 0, 0, 0])
  for (let d = 1; d <= 4; d++)
    for (let k = 1; k <= count; k++)
      V[k][d] = mean(gain.map((n) => Math.max(V[k][d - 1], n + V[k - 1][d - 1])))
  const sum = [0, 0, 0]
  s = 20261224
  for (let i = 0; i < heists; i++) {
    const seed = R(30)
    const four = [0, 1, 2, 3].map((step) => gain[(seed * 4 + step) * 10 + R(10)])
    const left = [count, count]
    for (const [step, n] of four.entries())
      for (const [who, least] of [1, V[left[1]][3 - step] - V[Math.max(0, left[1] - 1)][3 - step]].entries())
        if (left[who] && n >= Math.max(1, least)) {
          left[who]--
          sum[who] += n
        }
    sum[2] += [...four]
      .sort((a, b) => b - a)
      .slice(0, count)
      .reduce((a, b) => a + b, 0)
  }
  return [count, ...sum.map((n) => '+' + Math.round(n / heists))]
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
/** The symbols chalked for each shot when the line runs down to y. */
const chalked = (y: number) => shots.map((shot) => mask(aim(shot.free, y).pins.map((p) => p.id)))
type Player = (from: number, step: number, tags: number) => number
/** The chute whose chalk tags most new symbols. A tie goes to the column the
 * player would have aimed at anyway, then to chance. */
const follow =
  (line: number[]): Player =>
  (from, step, tags) => {
    const fresh = [0, 1, 2, 3, 4].map((lane) => bits(line[from + lane * 2] & ~tags))
    const top = [0, 1, 2, 3, 4].filter((lane) => fresh[lane] === Math.max(...fresh))
    const habit = byColumn(step, tags)
    return top.includes(habit) ? habit : top[R(top.length)]
  }
const doors: Mode[] = ['reels', 'diamond', 'dynamite', 'wheel', 'motherlode']
/** Four drops by one player. With a number of saves each goes to the first drop
 * that gains by it. Without, the nudge cannot be read, so it is left, right or
 * nothing at random, as people do today. */
function play(g: Pushed, pick: Player, count?: number) {
  const open = new Map<Mode, number>()
  let setup = 0,
    tagged = 0
  // The same boards and the same luck for every player and gate.
  s = 20261224
  for (let i = 0; i < heists; i++) {
    const seed = R(30)
    let tags = 0,
      left = count ?? 0
    for (let step = 0; step < 4; step++) {
      const from = (seed * 4 + step) * 10
      const k = from + pick(from, step, tags) * 2 + R(2)
      const { free } = shots[k]
      let p = [free, g.left[k], g.right[k]][R(3)]
      if (count !== undefined) {
        const best = value(g.left[k]) > value(g.right[k]) ? g.left[k] : g.right[k]
        p = left && value(best) > value(free) ? best : free
        if (p !== free) left--
      }
      setup += value(p) + 20 * bits(mask(p.hits) & ~tags)
      tags |= mask(p.hits)
    }
    tagged += bits(tags)
    for (const door of unlocked(ids(tags))) open.set(door, (open.get(door) ?? 0) + 1)
  }
  return { setup, tagged, open }
}
/** How a line that ends at y helps and what it gives away. */
function chalkRow(g: Pushed, y: number) {
  const line = chalked(y)
  const { open } = play(g, follow(line), 0)
  // The same luck again, counting the boards where no chute rings anything.
  const silent = [0, 0, 0, 0]
  play(
    g,
    (from, step, tags) => {
      if ([0, 1, 2, 3, 4].every((lane) => !(line[from + lane * 2] & ~tags))) silent[step]++
      return follow(line)(from, step, tags)
    },
    0,
  )
  const end = shots.map((shot) => aim(shot.free, y).line)
  const bent = end.filter((l, i) => i % 2 && JSON.stringify(l) !== JSON.stringify(end[i - 1])).length
  const below = shots.filter((shot, i) => cupAt(end[i].at(-1)!.x) === shot.free.cup).length
  return [
    'y=' + y,
    pct(silent[0], heists),
    pct(silent[3], heists),
    pct(open.get('motherlode') ?? 0, heists),
    bent,
    pct(below, shots.length),
  ]
}

/** Mean seconds on screen at 60 frames a second, and seconds the arrows are up.
 * `press` pushes that long after they come up. Without `live` there is no nudge left. */
function screen(g: Pushed, live: boolean, press = Infinity) {
  let ms = 0,
    up = 0
  for (const [i, shot] of shots.entries()) {
    const path = (p: Path) => ({ ...p, gate: crossing(shot.free, g.gate) })
    const scene = { seed: shot.seed, step: shot.step, theme: 'setup', tags: [], hits: [], gold: -1 }
    const variant = (way: -1 | 1) => path(way < 0 ? g.left[i] : g.right[i])
    // As on the glass: where no cup next door pays more, the ball only draws breath.
    const ask = [g.left[i], g.right[i]].some((p) => p.value > shot.free.value)
    const window = g.window === hover && !ask ? breath : g.window
    const flight = new Flight([path(shot.free)], scene, { live, variant, window })
    for (let offered = 0; !flight.done; ms += 1000 / 60) {
      if (flight.offered) {
        offered += 1000 / 60
        up += 1000 / 60
        if (offered >= press) flight.nudge(shot.free.cup < 6 ? 1 : -1)
      }
      flight.tick(1000 / 60)
    }
  }
  return [ms / shots.length / 1000, up / shots.length / 1000]
}
function timeRow(g: Pushed, count: number) {
  const [alone, up] = screen(g, true)
  const [pushed] = screen(g, true, 500)
  const [spent] = screen(g, false)
  const heist = count * pushed + (4 - count) * spent
  return [g.name, ...[up, alone, pushed, spent, heist].map((n) => n.toFixed(2))]
}

const printed: Slow = { lead, crawl, ease: 12 }
const today = push({ y: gateY, shove }, 'Today’s nudge', printed)
const save = push(saveGate, 'The save', hover)
// A kick just above the cups was the first save. The window it had goes with it.
const kicked: Slow = { lead: 16, crawl: 13.5, ease: 4 }
const others = (process.env.PB_GATES ?? '600x600').split(',').map((text) => {
  const [y, strength] = text.split('x').map(Number)
  return push({ y, shove: strength }, strength ? 'A kick' : 'Carried', strength ? kicked : hover)
})
console.log(
  `${shots.length} setup drops on 30 boards, each pushed left and right at ${2 + others.length} gates, in ${Math.round((performance.now() - started) / 1000)} s.\n`,
)
console.log('## Does a push do what its arrow says?\n')
table(
  [
    'Gate',
    'One cup over',
    'Stays in its cup',
    'Further, or the other way',
    'At a wall: changes nothing',
    'Same symbols',
    'Left alone, lands in the cup it was over as the arrows came up',
  ],
  [today, ...others, save].map(pushRow),
)
console.log(
  'All against the same drop left alone. The first three columns are the pushes that had a cup to go to.\n',
)
console.log('## How many saves make a choice?\n')
const gain = gains(save)
table(
  ['Saves a heist', 'Takes the first gain', 'Holds out for a good one', 'Knew all four drops'],
  [1, 2, 3, 4].map((n) => worth(gain, n)),
)
console.log(
  `Setup points a heist gains over leaving every ball alone, on random chutes and rails. The game gives ${saves}.\n`,
)
console.log('## How low may the chalk run?\n')
table(
  [
    'Line ends at',
    'Nothing to ring, first drop',
    'Nothing to ring, last drop',
    titles.motherlode + ', following the line',
    'Lines a tilt would bend',
    'Cup guessed from its end',
  ],
  [aimY, saveAimY, 350, 366].map((y) => chalkRow(save, y)),
)
console.log(
  'The guess is the cup straight below the end of the line. One cup in seven would be right by chance.\n',
)
console.log('## What three players open and score\n')
table(
  ['Gate', 'Player', 'Setup score', 'Tags', ...doors.map((d) => titles[d])],
  (
    [
      [today, aimY, undefined],
      [save, saveAimY, saves],
    ] as const
  ).flatMap(([g, y, count]) =>
    (
      [
        ['Random play', () => R(5)],
        ['Knows the chute columns', (_from, step, tags) => byColumn(step, tags)],
        ['Follows the line', follow(chalked(y))],
      ] as [string, Player][]
    ).map(([name, pick]) => {
      const { setup, tagged, open } = play(g, pick, count)
      return [
        g.name,
        name,
        Math.round(setup / heists),
        (tagged / heists).toFixed(2),
        ...doors.map((d) => pct(open.get(d) ?? 0, heists)),
      ]
    }),
  ),
)
console.log(
  `${heists} heists a row on the same boards with the same luck, rails at random. Nobody can read today’s nudge, so there it is left, right or nothing at random. Each save goes to the first drop that gains by it.\n`,
)
console.log('## Time and trouble\n')
table(
  [
    'Gate',
    'Arrows up',
    'A drop left alone',
    'Pushed after half a second',
    'With no push left',
    'Four drops, every push used',
  ],
  [timeRow(today, 4), timeRow(save, saves)],
)
console.log(
  'Mean seconds on screen, full motion.\n\n' +
    (trouble.length
      ? trouble.length + ' shots in trouble:\n' + trouble.map((t) => '- ' + t).join('\n')
      : 'No ball was lost, left unresolved, rested long enough to need the cabinet shake or took over 7 seconds.'),
)
