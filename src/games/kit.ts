// What a job adds to a setup drop: two marks to aim at and a kit of gadgets.
// Everything here adds points and nothing multiplies, so a kit can grow to
// four without running away. Any ball of a drop can earn a mark or a gadget,
// and each pays once a drop.
import { counts, unlocked } from './setup'
import type { Table } from './twist'

/** What a mark pays, printed beside it on the board. */
export const markPay = { symbol: 150, cup: 200 }
/** Gadgets a heist can carry. */
export const kitSize = 4

/** One settled setup drop, as a gadget reads it. */
export interface Drop {
  /** Setup ends with this drop. */
  last: boolean
  lane: number
  nudged: boolean
  /** The cup each ball of the drop landed in, the launched one first. */
  cups: number[]
  /** Symbols tagged for the first time on this drop. */
  fresh: number[]
  /** Columns of three this drop finished. */
  sets: number
  /** Marks this drop took: the symbol, the cup. */
  symbol: boolean
  marked: boolean
  /** Chutes used on the drops before. */
  used: number[]
  /** Doors open once it has landed, the Getaway among them. */
  doors: number
  /** Trick points it paid. */
  tricks: number
}
export interface Gadget {
  id: string
  name: string
  /** The number on the card: what it pays each time. */
  pay: number
  /** The card. Nothing a gadget does is left off it. */
  text: string
  /** How many times over a drop earns the pay. */
  times(d: Drop): number
}
const make = (
  id: string,
  name: string,
  pay: number,
  text: string,
  times: (d: Drop) => number | boolean,
): Gadget => ({ id, name, pay, text: text.replace('#', String(pay)), times: (d) => Number(times(d)) })

// Tuned with `npm run job`: a regular player earns about the same from each
// over a vault, the ones that pay aim more for a sharp player and less for a
// newcomer, and the ones that pay a habit the same for everybody who keeps it.
export const gadgets: Gadget[] = [
  make('chalk', 'Chalk Line', 125, 'The marked cup pays # more.', (d) => d.marked),
  make('loupe', 'Jeweller’s Loupe', 100, 'The marked symbol pays # more.', (d) => d.symbol),
  make('birds', 'Two Birds', 450, 'Both marks on one drop pay # more.', (d) => d.symbol && d.marked),
  make('plumb', 'Plumb Bob', 225, 'The middle cup pays # more.', (d) => d.cups.includes(3)),
  make(
    'crowbar',
    'Crowbar',
    90,
    'A corner cup pays # more.',
    (d) => d.cups.includes(0) || d.cups.includes(6),
  ),
  make('set', 'Matched Set', 140, 'Finishing three of a kind pays #.', (d) => d.sets),
  make('keys', 'Ring of Keys', 50, 'After the last drop, each open door pays #, the Getaway too.', (d) =>
    d.last ? d.doors : 0,
  ),
  make(
    'owl',
    'Night Owl',
    75,
    'Each new moon you tag pays # more.',
    (d) => d.fresh.filter((id) => id < 3).length,
  ),
  make('gloves', 'Kid Gloves', 35, 'A drop you do not nudge pays #.', (d) => !d.nudged),
  make(
    'plan',
    'Floor Plan',
    35,
    'A chute not yet used on this vault pays #.',
    (d) => !d.used.includes(d.lane),
  ),
  make('oil', 'Oil Can', 45, 'A drop that scores a trick shot pays #.', (d) => d.tricks > 0),
  make('swag', 'Swag Bag', 25, 'Each new symbol you tag pays # more.', (d) => d.fresh.length),
]
export const gadget = (id: string) => gadgets.find((g) => g.id === id)

/** A setup drop as the rules hold it, before and after. */
type Settled = Table & { paths: { cup: number; hits: number[]; branches: { cup: number }[] }[] }
const sets = (tags: number[]) => counts(tags).filter((n) => n === 3).length
/** The drop the rules have just settled, read the way a gadget needs it. */
export function read(before: Table, after: Settled, tricks: number): Drop {
  const twist = after.twist,
    step = before.landed.length,
    ball = after.paths[0],
    // A ball that split off lands in full view, so its cup counts like any other.
    cups = [ball.cup, ...ball.branches.map((b) => b.cup)]
  const [symbol, cup] = twist?.marks?.[step] ?? [-1, -1]
  return {
    last: step === (twist?.drops ?? 4) - 1,
    lane: after.chutes[step],
    nudged: after.nudged > before.nudged,
    cups,
    fresh: after.tags.filter((id) => !before.tags.includes(id)),
    sets: sets(after.tags) - sets(before.tags),
    symbol: ball.hits.includes(symbol),
    marked: cups.includes(cup),
    used: before.chutes,
    doors: unlocked(after.tags).filter((m) => !twist?.shut?.includes(m)).length,
    tricks,
  }
}
/** Ledger lines a job adds to one setup drop: the marks, then the kit in the
 * order it was picked. The rules award each as its own event. */
export function extras(before: Table, after: Settled, tricks: number): [label: string, points: number][] {
  const twist = after.twist
  if (!twist?.marks && !twist?.kit) return []
  const d = read(before, after, tricks)
  return [
    ['Marked symbol', d.symbol ? markPay.symbol : 0],
    ['Marked cup', d.marked ? markPay.cup : 0],
    ...(twist.kit ?? []).map((id): [string, number] => {
      const g = gadget(id)!
      return [g.name, g.pay * g.times(d)]
    }),
  ]
}
/** A drop paid on several lines of the ledger goes on a banner under its own
 * name, so the banner's figure is never read as one mark's or one gadget's. */
export const dropName = (before: Table & { step: number }) =>
  before.phase === 'setup' && (before.twist?.marks || before.twist?.kit)
    ? 'Drop ' + (before.step + 1)
    : undefined
/** The marks standing on the pegboard for the next setup drop. */
export const marked = (g: Table & { step: number }) => ({
  mark: g.phase === 'setup' ? g.twist?.marks?.[g.step] : undefined,
})
