// What a vault asks for has to be tried on whole vaults: whoever is short takes another
// door than whoever has made it, so a score made for one target says nothing about the
// next. This plays each vault under every target at once, for the two reports that look
// for sums: npm run nights -- fit, and npm run job -- fit, whose scales are fitted here.
import * as job from '../src/job'
import type { Mode } from '../src/rules'
import {
  balls,
  cased,
  dice,
  metronome,
  newcomer,
  regular,
  room,
  sharp,
  take,
  type Dice,
  type Player,
} from './crew'

const upTo = (count: number) => Array.from({ length: count }, (_, i) => i)
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)

/** How often a vault rings before it is cracked, for each of these targets, the least
 * first. The four balls never mind the target, so they are dropped once. The door does,
 * and nothing after it, so between two targets that send somebody through one door all the
 * others go there too. */
export function rings(
  p: Player,
  targets: number[],
  deal: (attempt: number) => job.Vault,
  luck: (attempt: number) => Dice,
) {
  const rang = targets.map(() => 0)
  let left = upTo(targets.length)
  for (let attempt = 0; attempt < job.alarms && left.length; attempt++) {
    const v = deal(attempt),
      roll = luck(attempt)
    let rolled = 0
    const { g } = balls(p, v, (n) => (rolled++, roll(n)))
    // What the balls pay for by themselves is cracked, whatever the room.
    const short = left.filter((i) => targets[i] > g.setup)
    /** The room under one target, with the luck of whoever has just dropped the last ball. */
    const seen = new Map<number, { mode: Mode | null; score: number }>()
    const at = (target: number) => {
      if (!seen.has(target)) {
        const on = luck(attempt)
        for (let i = 0; i < rolled; i++) on(1)
        const owing = { ...g, twist: { ...g.twist!, owed: target } }
        const { mode, setup, bonus } = room(p, { ...v, target }, owing, on)
        seen.set(target, { mode, score: setup + bonus })
      }
      return seen.get(target)!
    }
    const missed: number[] = []
    const judge = (from: number, to: number) => {
      const a = at(targets[short[from]]),
        b = at(targets[short[to]])
      if (a.mode !== b.mode && to - from > 1) {
        const half = (from + to) >> 1
        judge(from, half)
        return judge(half + 1, to)
      }
      for (let i = from; i <= to; i++) if ((i === to ? b : a).score < targets[short[i]]) missed.push(short[i])
    }
    if (short.length) judge(0, short.length - 1)
    for (const i of missed) rang[i]++
    left = missed
  }
  return rang
}

const line = (p: Player): Player => ({ ...p, line: true })
/** Who finishes how many jobs on each of the three scales, the one it is made for first,
 * with the aim line on. The metronome looks at the slips alone and never at the marks. */
const goals: [player: Player, from: number, to: number][][] = [
  [[line(newcomer), 0.75, 0.82]],
  [
    [line(regular), 0.9, 0.95],
    [metronome, 0, 0.5],
  ],
  [
    [line(regular), 0.45, 0.55],
    [line(sharp), 0.85, 0.9],
    [metronome, 0, 0.1],
  ],
]
/** Every sum that is tried, for any vault of a scale. */
const grid = upTo(66).map((i) => 350 + 50 * i)

export function scales(jobs: number) {
  const pct = (x: number) => (100 * x).toFixed(1) + '%'
  for (const [tier, wants] of goals.entries()) {
    const { name, targets } = job.tiers[tier]
    const seeds = upTo(jobs).map((turn) => (turn * 2654435761) >>> 0)
    /** What each vault of each job is owed under every sum. */
    const owed = grid.map((points) => {
      job.tiers[tier].targets = targets.map(() => points)
      return seeds.map((seed) => job.tour(seed, tier).map((stop) => stop.target))
    })
    job.tiers[tier].targets = targets
    // For each player, each vault and each sum: the alarms it rings on every job.
    const books = wants.map(([p]) => {
      const book = targets.map(() => grid.map(() => new Uint8Array(jobs)))
      for (const [turn, seed] of seeds.entries()) {
        const luck = (stop: number, attempt: number) =>
          dice(20261225 + 7919 * turn + 15485863 * ((job.alarms + 1) * stop + attempt))
        let s = { ...job.open(seed, tier), state: 'offer' as job.Sheet['state'] }
        for (const stop of targets.keys()) {
          const { kit } = s
          rings(
            p,
            owed.map((plan) => plan[turn][stop]),
            (attempt) => job.deal(seed, tier, stop, attempt, kit, cased),
            (attempt) => luck(stop, attempt),
          ).forEach((rang, i) => (book[stop][i][turn] = rang))
          if (stop < targets.length - 1)
            s = { ...job.pick(s, take(p, s, luck(stop, job.alarms))), state: 'offer' }
        }
      }
      return book
    })
    const finish = (book: Uint8Array[][], sums: number[]) =>
      seeds.filter((_, turn) => sum(sums.map((i, stop) => book[stop][i][turn])) < job.alarms).length / jobs
    /** On how many jobs a vault rings at all, for the player the scale is made for. */
    const rung = books[0].map((stop) => stop.map((rang) => rang.filter((n) => n > 0).length / jobs))
    // The vaults get harder in even steps, from the first to the last. How hard, and by
    // how much the last is harder than the first, is what is looked for.
    let top: { sums: number[]; shares: number[]; miss: number } | undefined
    for (const first of upTo(40).map((i) => 0.01 * (i + 1)))
      for (const last of upTo(17).map((i) => 2 + i / 2)) {
        const sums = rung.map((odds, stop) => {
          const most = first * (1 + ((last - 1) * stop) / (targets.length - 1))
          return Math.max(0, odds.filter((x) => x <= most).length - 1)
        })
        const shares = books.map((book) => finish(book, sums))
        // To a tenth of the way into a goal, or the next sample would fall out of it again.
        const miss = sum(
          wants.map(([, from, to], i) => {
            const edge = 0.1 * (to - from)
            return Math.max(0, from + edge - shares[i], shares[i] - to + edge)
          }),
        )
        if (!top || miss < top.miss - 1e-9) top = { sums, shares, miss }
      }
    const best = top!
    const row = (cells: string[]) => console.log('| ' + cells.join(' | ') + ' |')
    console.log(`\n${name}: ${best.sums.map((i) => grid[i].toLocaleString('en-US')).join(', ')}\n`)
    row([
      'Player',
      'Goal',
      'With these sums',
      'With those in src/job.ts',
      ...targets.map((_, i) => `Rings at vault ${i + 1}`),
    ])
    console.log('|---|---:|---:|---:|' + targets.map(() => '---:|').join(''))
    const now = targets.map((points) => grid.indexOf(points))
    for (const [i, [p, from, to]] of wants.entries())
      row([
        p.name,
        from ? `${pct(from)} to ${pct(to)}` : `under ${pct(to)}`,
        pct(best.shares[i]),
        pct(finish(books[i], now)),
        ...best.sums.map((at, stop) => pct(books[i][stop][at].filter((n) => n > 0).length / jobs)),
      ])
  }
}
