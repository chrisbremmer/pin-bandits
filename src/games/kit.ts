// What a job adds to a setup drop: two marks to aim at and a kit of gadgets.
// A mark pays for where the ball ends up. A gadget pays for what the thumb did:
// which chute, after which other, how the rail stood and whether the ball was
// nudged. So a gadget can promise its pay before the ball is let go, and a split
// ball, a cannon or a whirlpool changes nothing about it.
// Everything here adds points and nothing multiplies, so a kit can grow to four
// without running away.
import type { Action } from '../rules'
import type { Table } from './twist'

/** What a mark pays, printed beside it on the board. */
export const markPay = { symbol: 150, cup: 200 }
/** Gadgets a heist can carry. */
export const kitSize = 4

/** A setup drop as the thumb made it. */
export interface Thumb {
  /** 0 for chute 1. */
  lane: number
  rail: number
  nudge: number
}
/** Chute, footwork, rail and nudge, or a gadget that reads the other three. */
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
const nudges = (all: Thumb[]) => all.filter((d) => d.nudge).length
const thumbed: Family[] = ['chute', 'foot', 'hand']

// Tuned with `npm run job`. A gadget belongs here when less than half of what it
// is worth to somebody who plays for it comes by accident to somebody who does
// not. See the gate in that report.
export const gadgets: Gadget[] = [
  make('chute', 'Left Glove', 210, 'A drop from chute 1 pays #.', { earns: (d) => d.lane === 0 }),
  make('chute', 'Plumb Bob', 170, 'A drop from chute 3 pays #.', { earns: (d) => d.lane === 2 }),
  make('chute', 'Right Glove', 210, 'A drop from chute 5 pays #.', { earns: (d) => d.lane === 4 }),
  make('foot', 'Doorstop', 200, 'The same chute as your last drop pays #.', {
    earns: (d, past) => d.lane === was(past),
  }),
  make('foot', 'Right Boot', 230, 'One chute right of your last drop pays #.', {
    earns: (d, past) => d.lane === was(past) + 1,
  }),
  make('foot', 'Left Boot', 230, 'One chute left of your last drop pays #.', {
    earns: (d, past) => d.lane === was(past) - 1,
  }),
  make('foot', 'Hand Mirror', 210, 'The chute opposite your last one pays #. Chute 3 has no opposite.', {
    earns: (d, past) => d.lane === 4 - was(past) && d.lane !== 2,
  }),
  make('foot', 'Long Rope', 210, 'Moving three chutes or more pays #.', {
    earns: (d, past) => Math.abs(d.lane - was(past)) >= 3,
  }),
  make('foot', 'Floor Plan', 530, 'A different chute on every drop pays # on the last.', {
    earns: (d, past, last) => last && new Set([...past, d].map((e) => e.lane)).size > past.length,
  }),
  make('foot', 'Return Ticket', 420, 'Ending in the chute you began in pays #.', {
    earns: (d, past, last) => last && d.lane === past[0]?.lane,
  }),
  make('hand', 'Left Shim', 140, 'Rail left and nudge left pays #.', {
    earns: (d) => d.rail < 0 && d.nudge < 0,
  }),
  make('hand', 'Right Shim', 140, 'Rail right and nudge right pays #.', {
    earns: (d) => d.rail > 0 && d.nudge > 0,
  }),
  make('hand', 'Kid Gloves', 120, 'Every drop before your first nudge pays #.', {
    earns: (d, past) => !nudges([...past, d]),
  }),
  make('hand', 'Rubber Mallet', 440, 'Exactly one nudge in the vault pays # on the last drop.', {
    earns: (d, past, last) => last && nudges([...past, d]) === 1,
  }),
  make('hand', 'Spirit Level', 160, 'The same rail and nudge as your last drop pays #.', {
    earns: (d, past) => d.rail === past.at(-1)?.rail && d.nudge === past.at(-1)?.nudge,
  }),
  // These five read the fifteen above and never each other, so the order of a kit changes nothing.
  reader('Ring of Keys', 60, 'Every gadget that pays on a drop adds #, kit gadgets aside.', thumbed),
  reader(
    'Matched Set',
    160,
    'Two or more gadgets paying on one drop add #, kit gadgets aside.',
    thumbed,
    (paid) => Number(paid > 1),
  ),
  reader('Oil Can', 110, 'Your chute gadgets pay # more.', ['chute']),
  reader('Dance Card', 130, 'Your footwork gadgets pay # more.', ['foot']),
  reader('Strong Arm', 110, 'Your rail and nudge gadgets pay # more.', ['hand']),
]
export const gadget = (id: string) => gadgets.find((g) => g.id === id)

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
  const paid = kitPays(before, thumb(after.actions[step] as Drop))
  return [
    ['Marked symbol', ball.hits.includes(symbol) ? markPay.symbol : 0],
    // A ball that split off lands in full view, so its cup counts like any other.
    ['Marked cup', [ball, ...ball.branches].some((b) => b.cup === cup) ? markPay.cup : 0],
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
