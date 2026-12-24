// Run with node --import tsx scripts/physics.ts. PHYSICS.md holds this output
// followed by hand-measured browser results.
// Every shot of every board: 6 schedules × 5 venues, and each fresh replay.
import { cups, fps, initPhysics, schedules, shift, shoot, simulate, type Path } from '../src/physics'
import { site, venues } from '../src/tricks'
import { unlocked } from '../src/games/setup'
import { settle } from '../src/games/getaway'
import { goldPaid } from '../src/games/gild'
import { isDeepStrictEqual } from 'node:util'
import { arch, version } from 'node:process'

await initPhysics()
const say = (...lines: string[]) => console.log(lines.join('\n') + '\n')
const bits = (m: number) => m.toString(2).split('1').length - 1
const ids = (m: number) => Array.from({ length: 9 }, (_, i) => i).filter((i) => m & (1 << i))
const mask = (p: Path) => p.hits.reduce((m, i) => m | (1 << i), 0)
const at = (sorted: number[], q: number) => sorted[Math.floor((sorted.length - 1) * q)]
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length
const percent = (n: number) => Math.round(100 * n) + '%'
const ordered = (list: number[]) => [...list].sort((a, b) => a - b)
const seconds = (p: Path) =>
  Math.max(p.frames.length - 1, ...p.branches.map((b) => b.start + b.frames.length - 1)) / fps
/** Quarter-second windows in which a ball barely moved for 3/4 second. */
const rests = (p: Path) =>
  [p.frames, ...p.branches.map((b) => b.frames)].reduce((n, f) => {
    for (let i = 90; i < f.length; i += 30)
      if ([30, 60, 90].every((k) => Math.abs(f[i].x - f[i - k].x) + Math.abs(f[i].y - f[i - k].y) < 6)) n++
    return n
  }, 0)

const all: Path[] = []
let resting = 0
const perVenue = venues.map(() => ({
  setup: [] as Path[],
  volley: [] as Path[],
  rail: [0, 0],
  nudge: [0, 0],
  scores: [] as number[],
}))
const boards: string[] = []
const favourites = Array(10).fill(0)
const bonus: string[] = []
const same = (a: Path, b: Path) => a.cup === b.cup && a.tricks === b.tricks && a.hits.join() === b.hits.join()

for (let seed = 0; seed < 30; seed++) {
  const v = perVenue[site(seed)]
  const shots = schedules[0].map((_, step) =>
    Array.from({ length: 10 }, (_, j) =>
      (step < 4 ? [0, -1, 1] : [0]).map((n) => shoot(seed, step, j >> 1, j % 2 ? 1 : -1, n)),
    ),
  )
  let hit = 0,
    cup = 0
  for (const [step, row] of shots.entries())
    for (const [j, options] of row.entries())
      for (const [k, p] of options.entries()) {
        const n = [0, -1, 1][k]
        if (!isDeepStrictEqual(p, simulate(shift(seed, step), j >> 1, j % 2 ? 1 : -1, seed, step, n)))
          throw Error('Replay drift ' + [seed, step, j, n])
        all.push(p)
        if (rests(p)) resting++
        if (step >= 4) {
          if (step > 6) v.volley.push(p)
          continue
        }
        v.setup.push(p)
        if (!n) {
          hit |= mask(p)
          cup |= 1 << p.cup
          if (j % 2) v.rail[Number(!same(p, row[j - 1][0]))]++
        } else v.nudge[Number(!same(p, options[0]))]++
      }
  // Every ordered set of four unnudged drops.
  const open = new Map<string, number>()
  const scores: number[] = []
  const repeat = Array(10).fill(0)
  let best = 0
  for (let code = 0; code < 10000; code++) {
    let tags = 0,
      points = 0
    const drops = [0, 1, 2, 3].map((i) => Math.floor(code / 10 ** i) % 10)
    drops.forEach((j, step) => {
      const p = shots[step][j][0]
      points += cups[p.cup] + p.tricks + 20 * bits(mask(p) & ~tags)
      tags |= mask(p)
    })
    scores.push(points)
    best = Math.max(best, points)
    if (new Set(drops).size === 1) repeat[drops[0]] = points
    for (const door of unlocked(ids(tags))) open.set(door, (open.get(door) ?? 0) + 1)
  }
  favourites[repeat.indexOf(Math.max(...repeat))]++
  // The best four drops when each may also be nudged.
  let reach = new Map([[0, 0]])
  for (const row of shots.slice(0, 4)) {
    const next = new Map<number, number>()
    for (const [tags, points] of reach)
      for (const p of row.flat()) {
        const both = tags | mask(p)
        const sum = points + cups[p.cup] + p.tricks + 20 * bits(mask(p) & ~tags)
        next.set(both, Math.max(next.get(both) ?? 0, sum))
      }
    reach = next
  }
  v.scores.push(...scores)
  const sorted = ordered(scores)
  boards.push(
    `| ${seed} | ${venues[site(seed)].name} | ${bits(hit)} / ${bits(cup)} | ` +
      ['reels', 'dynamite', 'diamond', 'wheel', 'motherlode'].map((d) => open.get(d) ?? 0).join(' | ') +
      ` | ${at(sorted, 0.1)} / ${at(sorted, 0.5)} / ${at(sorted, 0.9)} | ${best} | ${Math.max(...repeat)} | ${Math.max(...reach.values())} |`,
  )
  const tags = [0, 1, 3, 5, 7]
  const quiet: number[] = []
  for (const a of shots[4])
    for (const b of shots[5])
      for (const c of shots[6]) {
        let hits: number[] = [],
          points = 0
        for (const [p] of [a, b, c]) {
          const s = settle([p], 'quiet', tags, hits)
          points += s.points
          hits = s.hits
        }
        quiet.push(points)
      }
  const pick = (step: number, line: number[], side: number) =>
    line.map((lane) => shots[step][lane * 2 + side][0])
  const volley = [
    [0, 2, 4],
    [1, 2, 3],
  ].flatMap((line) => [0, 1].map((side) => settle(pick(7, line, side), 'volley', tags).points))
  const gold = [0, 1].flatMap((side) => {
    const balls = pick(8, [0, 1, 2, 3, 4], side)
    const landed = balls.map((p) => p.cup)
    return cups.map((_, g) => settle(balls, 'volley', tags).points + goldPaid(landed, g))
  })
  bonus.push(
    `| ${seed} | ${venues[site(seed)].name} | ${Math.round(mean(quiet))} / ${Math.max(...quiet)} | ${Math.round(mean(volley))} / ${Math.max(...volley)} | ${Math.round(mean(gold))} / ${Math.max(...gold)} |`,
  )
}

const time = ordered(all.map(seconds))
say(
  '# Testing the vault',
  '',
  'Everything up to the browser section is the output of `node --import tsx scripts/physics.ts`. The same rules run as tests in `tests/boards.ts`.',
  '',
  `Node ${version} on ${arch}, Rapier 2D 0.21.0. A shot is a fresh world stepped at ${fps} Hz. It depends only on the venue (seed mod 5), deflector schedule (seed mod 6), step, chute, rail and nudge, so seeds 0 to 29 hold every shot the game can make.`,
  '',
  '## All shots',
  '',
  `${all.length.toLocaleString('en')} distinct shots were simulated twice and matched on every tick, contact, trigger and award. None was left unresolved. Counting the last split ball and the last eruption, flights took ${time[0].toFixed(2)} / ${at(time, 0.5).toFixed(2)} / ${at(time, 0.95).toFixed(2)} / ${time[time.length - 1].toFixed(2)} simulated seconds at minimum, median, 95th percentile and maximum. The display runs 1.35× faster than that, apart from the nudge window. In ${resting} of them a ball rested for three quarters of a second and needed the cabinet shake.`,
)
const kinds = ['split', 'blast', 'chip', 'cannon', 'vortex', 'portal'] as const
say(
  '## Venues',
  '',
  'Setup shots, with and without a nudge. *Rail* and *nudge* give the share of otherwise identical drops whose cup, symbols or trick points change. Machine columns are events per drop; *chip* counts casino chips and broken scenery.',
  '',
  '| Venue | Cups, left to right | Rail | Nudge | Balls | ' +
    kinds.join(' | ') +
    ' | Trick points p50 / p90 / max |',
  '|---|---|---:|---:|---:|' + kinds.map(() => '---:').join('|') + '|---:|',
  ...perVenue.map((v, i) => {
    const n = v.setup.length
    const slots = Array(7).fill(0)
    for (const p of v.setup) for (const b of [p, ...p.branches]) slots[b.cup]++
    const tricks = ordered(v.setup.map((p) => p.tricks))
    const events = kinds.map(
      (k) =>
        v.setup.reduce(
          (m, p) => m + p.triggers.filter((t) => t.kind === k && (k !== 'chip' || t.points)).length,
          0,
        ) / n,
    )
    return `| ${venues[i].name} | ${slots.join(' ')} | ${percent(v.rail[1] / (v.rail[0] + v.rail[1]))} | ${percent(v.nudge[1] / (v.nudge[0] + v.nudge[1]))} | ${(mean(v.setup.map((p) => p.branches.length)) + 1).toFixed(2)} | ${events.map((e) => e.toFixed(2)).join(' | ')} | ${at(tricks, 0.5)} / ${at(tricks, 0.9)} / ${tricks[tricks.length - 1]} |`
  }),
)
const every = ordered(perVenue.flatMap((v) => v.scores))
say(
  '## Setup boards',
  '',
  'Every ordered set of four unnudged drops, 10,000 a board. *Symbols / cups* are reachable without a nudge. Door columns count the setups that open each one; Getaway is always open. *Repeat* is the best score from playing one chute and rail four times. *Best nudged* allows a nudge on each drop.',
  '',
  `Across all boards the setup score is ${[0.05, 0.25, 0.5, 0.75, 0.95].map((q) => at(every, q)).join(' / ')} at the 5th, 25th, 50th, 75th and 95th percentiles, with a mean of ${Math.round(mean(every))} and a maximum of ${every[every.length - 1]}.`,
  '',
  `The best shot to repeat changes with the board. Counts of boards by chute and rail (1 left, 1 right, 2 left …): ${favourites.join(' ')}.`,
  '',
  '| Seed | Venue | Symbols / cups | Reels | Dynamite | Diamond | Wheel | Motherlode | Score p10 / p50 / p90 | Best | Repeat | Best nudged |',
  '|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ...boards,
)
say(
  '## Bonus rounds',
  '',
  'Mean / best points on the sample tag pattern used by practice (five tags). Quiet Crack covers all 1,000 sequences, the Getaway volley its four launches, and the golden volley five balls with every rail and gilded cup.',
  '',
  '| Seed | Venue | Quiet Crack | Getaway volley | Golden volley |',
  '|---:|---|---:|---:|---:|',
  ...bonus,
)
