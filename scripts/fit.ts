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
  door,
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

/** How often a vault rings before it is cracked, for each of these targets. The four balls
 * never mind the target, so they are dropped once. Behind a door it only decides what is
 * enough, so each door is gone through once too, by everybody whose target sends them there. */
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
    /** The luck of whoever has just dropped the last ball. */
    const on = () => {
      const again = luck(attempt)
      for (let i = 0; i < rolled; i++) again(1)
      return again
    }
    const scores = new Map<Mode, number>()
    left = left.filter((i) => {
      const target = targets[i]
      if (g.setup >= target) return false
      const to = { ...v, target },
        owing = { ...g, twist: { ...g.twist!, owed: target } },
        mode = door(p, owing, to, on())
      if (!scores.has(mode)) {
        const { setup, bonus } = room(p, to, owing, on())
        scores.set(mode, setup + bonus)
      }
      return scores.get(mode)! < target
    })
    for (const i of left) rang[i]++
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
    /** What each vault of each job is owed under every sum. The last asks for more than
     * any before it, so each is worked out with nothing owed at the others. */
    const owed = targets.map((_, stop) =>
      grid.map((points) => {
        job.tiers[tier].targets = targets.map((_, i) => (i === stop ? points : 0))
        return seeds.map((seed) => job.tour(seed, tier)[stop].target)
      }),
    )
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
            owed[stop].map((plan) => plan[turn]),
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
    let top: { sums: number[]; shares: number[]; weight: number } | undefined
    for (const first of upTo(40).map((i) => 0.01 * (i + 1)))
      for (const last of upTo(17).map((i) => 2 + i / 2)) {
        const sums = rung.map((odds, stop) => {
          const most = first * (1 + ((last - 1) * stop) / (targets.length - 1))
          return Math.max(0, odds.filter((x) => x <= most).length - 1)
        })
        // A kit can grow faster than the odds, but no vault asks for less than the one before it.
        for (const i of sums.keys()) if (i) sums[i] = Math.max(sums[i], sums[i - 1])
        const shares = books.map((book) => finish(book, sums))
        // To a tenth of the way into a goal, or the next sample would fall out of it again. Where
        // two goals pull apart, each gives way a little before one gives way a lot.
        const miss = Math.hypot(
          ...wants.map(([, from, to], i) => {
            const edge = 0.1 * (to - from)
            return Math.max(0, from + edge - shares[i], shares[i] - to + edge)
          }),
        )
        // Of sums that do as well, the ones without a cliff between two vaults.
        const climb = sums.map((i, stop) => rung[stop][i] - (stop ? rung[stop - 1][sums[stop - 1]] : 0)),
          weight = miss + Math.max(...climb) / 10
        if (!top || weight < top.weight - 1e-9) top = { sums, shares, weight }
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
