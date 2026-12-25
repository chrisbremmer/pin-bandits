// What a job adds to a setup drop: two marks to aim at and a kit of gadgets.
// A mark pays for where the ball ends up. A gadget pays for what the thumb did:
// which chute, after which other, how the rail stood and whether the ball was
// nudged. So a gadget can promise its pay before the ball is let go, and a split
// ball, a cannon or a whirlpool changes nothing about it. It also raises both
// marks for that ball, which is the part it leaves to the ball.
// Everything here adds points and nothing multiplies, so a kit can grow to four
// without running away.
import type { Action } from '../rules'
import type { Table } from './twist'

/** What a mark pays by itself, and what every gadget that pays on the same drop
 * adds to it. The sum is printed beside it on the board. */
export const markPay = { symbol: 150, cup: 200, raise: 100 }
/** Gadgets a heist can carry. */
export const kitSize = 4

/** A setup drop as the thumb made it. */
export interface Thumb {
  /** 0 for chute 1. */
  lane: number
  rail: number
  nudge: number
}
/** Chute, footwork and nudge, or a gadget that reads the other three. */
export type Family = 'chute' | 'foot' | 'hand' | 'kit'
export interface Gadget {
  id: string
  name: string
  family: Family
  /** The number on the card. */
  pay: number
  /** The card. Nothing a gadget does is left off it. */
  text: string
  /** Whether a drop earns the pay: the drop, the ones before it, and whether setup ends with it. */
  earns?(now: Thumb, past: Thumb[], last: boolean): boolean
  /** A kit gadget: the families it reads, and how often it pays when that many of them paid on the drop. */
  reads?: Family[]
  times?(paid: number): number
}
const make = (family: Family, name: string, pay: number, text: string, rest: Partial<Gadget>): Gadget => ({
  id: name.toLowerCase().replaceAll(' ', '-'),
  name,
  family,
  pay,
  text: text.replace('#', String(pay)),
  ...rest,
})
const reader = (name: string, pay: number, text: string, reads: Family[], times = (paid: number) => paid) =>
  make('kit', name, pay, text, { reads, times })
/** The chute of the drop before. Compared with nothing, on a first drop, no chute is right. */
const was = (past: Thumb[]) => past.at(-1)?.lane ?? NaN
/** How many chutes over a drop moved, whichever way. */
const moved = (d: Thumb, past: Thumb[]) => Math.abs(d.lane - was(past))
/** A drop that moved, and to one of these. */
const to =
  (...chutes: number[]) =>
  (d: Thumb, past: Thumb[]) =>
    moved(d, past) > 0 && chutes.includes(d.lane + 1)
const nudges = (all: Thumb[]) => all.filter((d) => d.nudge)
const thumbed: Family[] = ['chute', 'foot', 'hand']

// Tuned with `npm run job`. Nothing here pays a thumb that stays where it is, so a
// player has to look at the board to be paid twice. A gadget belongs in the box when
// less than half of what it is worth to somebody who plays for it comes by accident
// to somebody who does not. The first two are easy on purpose. See the gate in that report.
export const gadgets: Gadget[] = [
  make('chute', 'Pair of Gloves', 230, 'Moving to chute 1 or 5 pays #.', { earns: to(1, 5) }),
  make('chute', 'Knee Pads', 180, 'Moving to chute 2 or 4 pays #.', { earns: to(2, 4) }),
  make('chute', 'Plumb Bob', 360, 'Moving to chute 3 pays #.', { earns: to(3) }),
  make('foot', 'Right Boot', 290, 'One chute right of your last drop pays #.', {
    earns: (d, past) => d.lane === was(past) + 1,
  }),
  make('foot', 'Left Boot', 290, 'One chute left of your last drop pays #.', {
    earns: (d, past) => d.lane === was(past) - 1,
  }),
  make('foot', 'Side Step', 170, 'Either chute next to your last one pays #.', {
    earns: (d, past) => moved(d, past) === 1,
  }),
  make('foot', 'Skipping Rope', 190, 'Skipping over one chute pays #.', {
    earns: (d, past) => moved(d, past) === 2,
  }),
  make('foot', 'Long Rope', 230, 'Moving three chutes or more pays #. Chute 3 is too near to all.', {
    earns: (d, past) => moved(d, past) >= 3,
  }),
  make('foot', 'Hand Mirror', 240, 'The chute opposite your last one pays #. Chute 3 has no opposite.', {
    earns: (d, past) => d.lane === 4 - was(past) && d.lane !== 2,
  }),
  make('foot', 'Return Ticket', 260, 'Coming back to a chute you have left pays #.', {
    earns: (d, past) => moved(d, past) > 0 && past.some((e) => e.lane === d.lane),
  }),
  make('foot', 'Floor Plan', 720, 'A different chute on every drop pays # on the last.', {
    earns: (d, past, last) => last && new Set([...past, d].map((e) => e.lane)).size > past.length,
  }),
  make('hand', 'Door Shim', 90, 'Rail and nudge the same way pays #.', {
    earns: (d) => !!d.nudge && d.rail === d.nudge,
  }),
  make('hand', 'Crow Bar', 90, 'Rail one way and nudge the other pays #.', {
    earns: (d) => !!d.nudge && d.rail === -d.nudge,
  }),
  make('hand', 'Metronome', 160, 'A nudge the other way from your last one pays #.', {
    earns: (d, past) => !!d.nudge && d.nudge === -(nudges(past).at(-1)?.nudge ?? 0),
  }),
  make('hand', 'Rubber Mallet', 530, 'Exactly one nudge in the vault pays # on the last drop.', {
    earns: (d, past, last) => last && nudges([...past, d]).length === 1,
  }),
  // These five read the fifteen above and never each other, so the order of a kit changes nothing.
  reader('Ring of Keys', 60, 'Every chute, footwork or nudge gadget that pays adds #.', thumbed),
  reader(
    'Matched Set',
    170,
    'Two or more chute, footwork or nudge gadgets paying on one drop add #.',
    thumbed,
    (paid) => Number(paid > 1),
  ),
  reader('Oil Can', 130, 'Your chute gadgets pay # more.', ['chute']),
  reader('Dance Card', 110, 'Your footwork gadgets pay # more.', ['foot']),
  reader('Strong Arm', 60, 'Your nudge gadgets pay # more.', ['hand']),
]
export const gadget = (id: string) => gadgets.find((g) => g.id === id)
/** Two cards that are each other's mirror image. Which of them is heads or tails, not a choice. */
export const twins = [
  ['right-boot', 'left-boot'],
  ['door-shim', 'crow-bar'],
]

/** What each gadget of a kit pays for one drop, in the kit's order. */
export function pays(kit: string[], now: Thumb, past: Thumb[], last: boolean): number[] {
  const cards = kit.map((id) => gadget(id)!)
  const paid = cards.filter((g) => g.earns?.(now, past, last))
  return cards.map((g) =>
    g.reads
      ? g.pay * g.times!(paid.filter((p) => g.reads!.includes(p.family)).length)
      : paid.includes(g)
        ? g.pay
        : 0,
  )
}

/** The heist on the table, as far as a gadget can see it. */
export type Heist = Table & { actions: Action[] }
type Drop = Extract<Action, { type: 'drop' }>
const thumb = ({ lane, rail, nudge = 0 }: Drop): Thumb => ({ lane, rail, nudge })
/** The setup drops made so far. Nothing else can come before them. */
export const thumbs = (g: Heist) => (g.actions.slice(0, g.landed.length) as Drop[]).map(thumb)
/** What each gadget in hand pays if the next setup drop is this one. */
export const kitPays = (g: Heist, now: Thumb) =>
  pays(g.twist?.kit ?? [], now, thumbs(g), g.landed.length === (g.twist?.drops ?? 4) - 1)

/** What the gadgets that pay on a drop add to both marks, for that ball alone. */
export const raised = (paid: number[]) => markPay.raise * paid.filter(Boolean).length

/** Ledger lines a job adds to one setup drop: the marks, then the kit in the
 * order it was picked. The rules award each as its own event. */
export function extras(
  before: Heist,
  after: Heist & { paths: { cup: number; hits: number[]; branches: { cup: number }[] }[] },
): [label: string, points: number][] {
  const { marks, kit } = after.twist ?? {}
  if (!marks && !kit) return []
  const step = before.landed.length,
    ball = after.paths[0],
    [symbol, cup] = marks?.[step] ?? [-1, -1]
  const paid = kitPays(before, thumb(after.actions[step] as Drop)),
    more = raised(paid)
  return [
    ['Marked symbol', ball.hits.includes(symbol) ? markPay.symbol + more : 0],
    // A ball that split off lands in full view, so its cup counts like any other.
    ['Marked cup', [ball, ...ball.branches].some((b) => b.cup === cup) ? markPay.cup + more : 0],
    ...paid.map((points, i): [string, number] => [gadget(kit![i])!.name, points]),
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
