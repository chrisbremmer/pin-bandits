// What a job adds to a setup drop: two marks to aim at and a kit of gadgets.
// A mark pays for where the ball ends up. A gadget wakes for what the thumb did:
// which chute, after which other, how the rail stood and whether the ball was
// nudged. Awake, it makes both marks of that ball worth more, and pays nothing by
// itself: a ball that strikes neither mark earns nothing from the kit. So what a
// gadget does is up to the aim, and all of it is printed beside the marks before the
// ball is let go. Two of them ask for one thing over the whole vault instead, and
// pay their sum with its last drop, because they leave every chute free.
// Everything here adds points and nothing multiplies, so a kit can grow to four
// without running away.
import type { Action } from '../rules'
import type { Table } from './twist'

/** What each mark pays by itself. What the kit makes of it on a drop is printed beside it. */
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
/** Chute, footwork and nudge, or a gadget that reads the other three. */
export type Family = 'chute' | 'foot' | 'hand' | 'kit'
export interface Gadget {
  id: string
  name: string
  family: Family
  /** The number on the card: what both marks are worth more, or for a whole vault the sum. */
  pay: number
  /** The card. Nothing a gadget does is left off it. */
  text: string
  /** Whether a drop wakes it: the drop, the ones before it, and whether setup ends with it. */
  earns?(now: Thumb, past: Thumb[], last: boolean): boolean
  /** Asks for one thing over the whole vault, and pays outright with the last drop. */
  whole?: true
  /** A kit gadget: the families it reads, and how often it adds its number when that many of them are awake. */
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
const more = ': both marks pay # more.'
export const gadgets: Gadget[] = [
  make('chute', 'Pair of Gloves', 330, 'Move to chute 1 or 5' + more, { earns: to(1, 5) }),
  make('chute', 'Knee Pads', 270, 'Move to chute 2 or 4' + more, { earns: to(2, 4) }),
  make('chute', 'Plumb Bob', 500, 'Move to chute 3' + more, { earns: to(3) }),
  make('foot', 'Right Boot', 450, 'One chute right of your last drop' + more, {
    earns: (d, past) => d.lane === was(past) + 1,
  }),
  make('foot', 'Left Boot', 450, 'One chute left of your last drop' + more, {
    earns: (d, past) => d.lane === was(past) - 1,
  }),
  make('foot', 'Side Step', 290, 'Either chute next to your last one' + more, {
    earns: (d, past) => moved(d, past) === 1,
  }),
  make('foot', 'Skipping Rope', 310, 'Skip over one chute' + more, {
    earns: (d, past) => moved(d, past) === 2,
  }),
  make('foot', 'Long Rope', 370, 'Move three or four chutes over' + more, {
    earns: (d, past) => moved(d, past) >= 3,
  }),
  make('foot', 'Hand Mirror', 390, 'From 1 to 5, from 2 to 4 or back' + more, {
    earns: (d, past) => d.lane === 4 - was(past) && d.lane !== 2,
  }),
  make('foot', 'Return Ticket', 390, 'Come back to a chute you have left' + more, {
    earns: (d, past) => moved(d, past) > 0 && past.some((e) => e.lane === d.lane),
  }),
  make('foot', 'Floor Plan', 620, 'A different chute on every drop pays # with the last ball.', {
    whole: true,
    earns: (d, past, last) => last && new Set([...past, d].map((e) => e.lane)).size > past.length,
  }),
  make('hand', 'Door Shim', 140, 'Rail and nudge the same way' + more, {
    earns: (d) => !!d.nudge && d.rail === d.nudge,
  }),
  make('hand', 'Crow Bar', 130, 'Rail one way, nudge the other' + more, {
    earns: (d) => !!d.nudge && d.rail === -d.nudge,
  }),
  make('hand', 'Metronome', 200, 'Nudge the other way from your last nudge' + more, {
    earns: (d, past) => !!d.nudge && d.nudge === -(nudges(past).at(-1)?.nudge ?? 0),
  }),
  make('hand', 'Rubber Mallet', 490, 'Exactly one nudge in the vault pays # with the last ball.', {
    whole: true,
    earns: (d, past, last) => last && nudges([...past, d]).length === 1,
  }),
  // These five read the fifteen above and never each other, so the order of a kit changes nothing.
  reader('Ring of Keys', 100, 'For each chute, footwork or nudge gadget awake' + more, thumbed),
  reader('Matched Set', 300, 'Two or more chute, footwork or nudge gadgets awake' + more, thumbed, (paid) =>
    Number(paid > 1),
  ),
  reader('Oil Can', 200, 'For each chute gadget awake' + more, ['chute']),
  reader('Dance Card', 180, 'For each footwork gadget awake' + more, ['foot']),
  reader('Strong Arm', 100, 'For each nudge gadget awake' + more, ['hand']),
]
export const gadget = (id: string) => gadgets.find((g) => g.id === id)
/** Two cards that are each other's mirror image. Which of them is heads or tails, not a choice. */
export const twins = [
  ['right-boot', 'left-boot'],
  ['door-shim', 'crow-bar'],
]

/** What each gadget of a kit makes of one drop, in the kit's order: how much more both
 * marks are worth, or for a whole vault what it pays. Asleep it is nothing. */
export function pays(kit: string[], now: Thumb, past: Thumb[], last: boolean): number[] {
  const cards = kit.map((id) => gadget(id)!)
  const paid = cards.filter((g) => g.earns?.(now, past, last))
  return cards.map((g) =>
    g.reads
      ? g.pay * g.times!(paid.filter((p) => !p.whole && g.reads!.includes(p.family)).length)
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
/** The same for the gadgets in hand if the next setup drop is this one. */
export const kitPays = (g: Heist, now: Thumb) =>
  pays(g.twist?.kit ?? [], now, thumbs(g), g.landed.length === (g.twist?.drops ?? 4) - 1)

/** What a drop is worth to a kit: what it pays whatever the ball does, and what it
 * adds to both marks for that ball alone. */
export type Worth = { sure: number; lift: number }
export const halves = (kit: string[], paid: number[]): Worth => {
  let sure = 0,
    lift = 0
  kit.forEach((id, i) => (gadget(id)!.whole ? (sure += paid[i]) : (lift += paid[i])))
  return { sure, lift }
}

/** Ledger lines a job adds to one setup drop: the marks, then the kit in the
 * order it was picked. The rules award each as its own event. A gadget has its line
 * for what it added to the marks this ball struck, so the glass can count them as one. */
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
    ring = ball.hits.includes(symbol),
    // A ball that split off lands in full view, so its cup counts like any other.
    frame = [ball, ...ball.branches].some((b) => b.cup === cup),
    struck = Number(ring) + Number(frame)
  return [
    ['Marked symbol', ring ? markPay.symbol : 0],
    ['Marked cup', frame ? markPay.cup : 0],
    ...paid.map((points, i): [string, number] => {
      const { name, whole } = gadget(kit![i])!
      return [name, whole ? points : points * struck]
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
