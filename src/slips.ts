// Where the paper slips go on the board, and the tag of a framed cup, in the
// board's own 600 by 720 units.
// Plain arithmetic and no drawing, so that a test can hold every slip against
// the numbers, the ball, the gold pins and the marks.
import { gateY, lanes, type Pin } from './physics'

/** How far the ring round a marked symbol is drawn, line and all, from the middle of the
 * symbol: as far as the edge of a ball that has just touched it. The engine calls it a
 * touch from half a unit off the pin. A ball that stays clear of the ring has missed. */
export const rim = (mark: Pin) => mark.r + 0.5

/** What a kit makes of this drop, in points that both marks pay more: from each chute, and
 * what a nudge to the left and one to the right would add to it or take away. See `asks`
 * in games/hints. */
export interface Asks {
  chutes: number[]
  nudge: number[]
  /** What each side of the rail would add, which its own button says. */
  rail: { lift: number }[]
  /** What both marks are worth on top, gadget by gadget: nudged to the left, not nudged,
   * nudged to the right. */
  raise: [name: string, lift: number][][]
  /** Chutes used so far, where the kit minds. */
  used: number[]
}
type Sums = Pick<Asks, 'chutes' | 'nudge'>
export interface Spot {
  x: number
  y: number
}
/** A symbol printed on a slip, by its number on the board. */
export interface Sign extends Spot {
  id: number
  size: number
  /** It has the ring on this drop. */
  ringed: boolean
}
/** What a slip says: how much more both marks pay, or less. A chute or a nudge pays nothing
 * by itself, so the board and the buttons draw the sign in the ring of a mark. */
export const figure = (lift: number) =>
  lift ? (lift > 0 ? '+' : '−') + Math.abs(lift).toLocaleString('en-US') : ''
/** A slip and its middle. */
export interface Slip extends Spot {
  text: string
  w: number
  h: number
  /** Of the type, which shrinks to keep a four-figure sum on its paper. */
  size: number
  /** From the left edge of the ring to the right edge of the last figure. */
  type: number
  /** It wakes a gadget, or costs something. The rest are plain. */
  look: '' | 'up' | 'cost'
  /** The middle of the type, where symbols stand beside it. */
  at?: number
  signs?: Sign[]
}
/** A figure of the board's type is at most 0.62 of its size wide, a comma half of that, and
 * the ring with the sign in it 0.9. */
export const ringed = 0.9
const spread = (text: string) =>
  text ? ringed + [...text.slice(1)].reduce((wide, c) => wide + (c === ',' ? 0.31 : 0.62), 0) : 0
const fits = (text: string, room: number) => (text ? Math.min(24, Math.floor(room / spread(text))) : 0)
/** No sum is printed smaller than a smaller one beside it: each has the size of the
 * tightest slip that says as much or more. */
const sized = <T extends { lift: number; size: number }>(slips: T[]) =>
  slips.map((s) => ({
    ...s,
    size: Math.min(
      ...slips.filter((o) => Math.abs(o.lift) >= Math.abs(s.lift) && o.size).map((o) => o.size),
      24,
    ),
  }))

/** All that is known of a drop before it is made. */
export interface Chances {
  /** How much more both marks pay from each chute. */
  pays: number[]
  /** The symbols each chute's line reaches, by number. None while there are no lines. */
  lines: number[][]
  /** Symbols that are lit already. */
  lit: number[]
  /** The symbol with the ring. */
  ringed?: number
  shut?: number[]
  /** The chute that holds the ball. */
  chosen: number
}
/** The one slip under each chute: what the kit makes of it and, beside that, the
 * symbols its line lights. The ringed one is there lit or not, for its ring pays both
 * ways. A chute with neither has no slip, and a shut one never has. All five hang in
 * one row between the numbers and the marks. The paper reaches under the waiting ball
 * and the gold pins, and the print keeps to the gap between those. No slip shines
 * brighter than another: which chute is best is up to the marks. Where every open chute
 * says the same there is nothing to choose, and the one that holds the ball says it for all. */
export function chuteSlips({ pays, lines, lit, ringed, shut = [], chosen }: Chances): Slip[] {
  const open = [0, 1, 2, 3, 4].filter((lane) => !shut.includes(lane)),
    apart = new Set(open.map((lane) => pays[lane])).size > 1
  const said = open.flatMap((lane) => {
    const lift = apart || lane === chosen ? pays[lane] : 0,
      text = figure(lift),
      ids = lines[lane].filter((id) => id === ringed || !lit.includes(id))
    if (!text && !ids.length) return []
    // Two symbols share the paper a little closer, so that the figure beside them stays readable.
    const each = ids.length < 2 ? 24 : lift > 999 ? 18 : 19
    return [{ lane, lift, text, ids, each, size: fits(text, 88 - each * ids.length) }]
  })
  return sized(said).map(({ lane, text, ids, each, size }) => {
    const type = size * spread(text),
      w = 6 + type + each * ids.length
    const x = lanes[lane],
      y = 69,
      left = x - w / 2 + 3
    const signs = ids.map((id, i) => {
      return { id, x: left + type + each * (i + 0.5), y, size: each - 3, ringed: id === ringed }
    })
    return { x, y, w, h: 28, text, size, type, at: left + type / 2, look: text ? 'up' : '', signs }
  })
}
/** An arrow of a nudge, with the cap of its key and its slip. */
interface Arrow extends Spot {
  cap: Spot
  slip: Spot
}
/** The arrows stand either side of the ball. On the side where a wall leaves no room
 * one slides over the ball, or under it near the top, so that all three are always
 * seen. Its slip hangs over it and its cap under it, and once it has left the side
 * of the ball both keep to the sides that are free. */
export const arrowSpots = (ball: Spot): Arrow[] =>
  [-1, 1].map((way) => {
    const [low, high] = way < 0 ? [44, 460] : [140, 556]
    const x = Math.min(high, Math.max(low, ball.x + way * 78)),
      off = Math.min(78, Math.max(0, 4 * (52 - Math.abs(x - ball.x)))),
      // Higher up there is no room over the ball for an arrow and its slip.
      under = ball.y < 144,
      y = ball.y + (under ? off : -off),
      gone = off > 40
    return {
      x,
      y,
      cap: gone ? { x: x - way * 48, y } : { x, y: y + 56 },
      slip: { x, y: gone && under ? y + 49 : y - 49 },
    }
  })
/** A marked symbol, and the middle of the tag with its price. */
export interface Aimed extends Spot {
  tag: Spot
}
/** The ring round a marked symbol, and its tag. */
const hides = (s: Spot, { x, y, tag }: Aimed) =>
  (Math.abs(s.x - x) < 60 && Math.abs(s.y - y) < 46) ||
  (Math.abs(s.x - tag.x) < 72 && Math.abs(s.y - tag.y) < 35)
/** What a nudge would change, a slip each way: on the wall, under the mark of the
 * gate that closes it, and over the arrow once that is up. Where it would hide the
 * marked symbol from a player who is aiming at it, it goes to the far side of the arrow,
 * so that no arrow looks as if it paid nothing, and back to the wall only from there. */
export const nudgeSlips = ({ nudge }: Sums, arrows?: Arrow[], mark?: Aimed): Slip[] =>
  sized(nudge.map((lift) => ({ lift, text: figure(lift), size: fits(figure(lift), 53) }))).flatMap(
    ({ lift, text, size }, i) => {
      if (!text) return []
      const wall = { x: i ? 569 : 31, y: gateY + 35 },
        own = arrows?.[i]
      const at =
        (own ? [own.slip, { x: own.x + (i ? 72 : -72), y: own.y }] : []).find(
          (s) => s.y > 16 && s.x > 30 && s.x < 570 && !(mark && hides(s, mark)),
        ) ?? wall
      return [{ ...at, text, size, type: size * spread(text), w: 56, h: 30, look: lift < 0 ? 'cost' : 'up' }]
    },
  )
/** A price on its tag: the middle of the paper, and how far its tip leans to its mark. */
export interface Price extends Spot {
  lean: number
}
/** How much of the end of a line is read for where the ball will go, and how wide it is drawn. */
const tail = 40,
  chalk = 5
/** Where the tag of a marked symbol hangs: over it, or over it and to one side where the end
 * of a line would be under the paper. That is where a player reads whether the ball will
 * strike. All the lines are kept clear, so that the tag stays put from chute to chute, or
 * at least the first, which is the one the ball will take. */
export function ringTag(mark: Spot, lines: Spot[][]): Price {
  const y = mark.y - 60
  const at = (aside: number) => {
    const x = Math.min(558, Math.max(42, mark.x + aside))
    return { x, y, lean: aside && mark.x + 14 * Math.sign(x - mark.x) - x }
  }
  const clear = ({ x }: Spot, line: Spot[] = []) =>
    line.every(
      (p) =>
        p.y < line.at(-1)!.y - tail ||
        Math.abs(p.x - x) > 39 + chalk ||
        p.y < y - 16 - chalk ||
        p.y > y + 26 + chalk,
    )
  const all = [0, 66, -66, 88, -88, 110, -110].map(at)
  return all.find((t) => lines.every((l) => clear(t, l))) ?? all.find((t) => clear(t, lines[0])) ?? all[0]
}
/** The type of both prices. One of four figures is smaller, so that its tag hides no symbol,
 * and then the other is as well, or the larger sum would be the smaller print. */
export const priced = (...points: number[]) => (Math.max(...points) > 999 ? 22 : 26)
/** Where the tag of the framed cup hangs, and how far its tip leans to reach that cup.
 * It steps over the neon marker when that stands on the same cup, and off to one side
 * where a symbol would be under it. */
export function cupTag(cup: number, doubled = false) {
  const x = Math.min(558, Math.max(42, ((cup + 0.5) * 600) / 7))
  if (!doubled) return { x, y: 634, lean: 0 }
  const aside = cup % 2 ? (cup < 5 ? 64 : -64) : 0
  return { x: x + aside, y: 600, lean: -aside * 0.75 }
}
