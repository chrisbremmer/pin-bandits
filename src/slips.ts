// Where the paper slips go on the board, and the tag of a framed cup, in the
// board's own 600 by 720 units.
// Plain arithmetic and no drawing, so that a test can hold every slip against
// the numbers, the ball, the gold pins and the marks.
import { gateY, lanes, type Pin } from './physics'
import type { Worth } from './games/kit'

/** How far the ring round a marked symbol is drawn, line and all, from the middle of the
 * symbol: as far as the edge of a ball that has just touched it. The engine calls it a
 * touch from half a unit off the pin. A ball that stays clear of the ring has missed. */
export const rim = (mark: Pin) => mark.r + 0.5

/** What a kit makes of this drop: from each chute, and what a nudge to the left
 * and one to the right would add to it or take away. See `asks` in games/hints. */
export interface Asks {
  chutes: Worth[]
  nudge: Worth[]
  /** What each side of the rail would add, which its own button says. */
  rail: Worth[]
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
/** What a slip says. A sum with a sign is certain. An arrow up is not: it says how far
 * both marks go up, and pays nothing by itself. The board and the buttons draw it. What
 * would be lost for good is said before anything else. */
export const figure = ({ sure, lift }: Worth) =>
  sure < 0 ? '−' + -sure : sure ? '+' + sure + (lift > 0 ? '↑' : '') : lift > 0 ? '↑' + lift : ''
/** A slip and its middle. */
export interface Slip extends Spot {
  text: string
  w: number
  h: number
  /** Of the type, which shrinks to keep a four-figure sum on its paper. */
  size: number
  /** It wakes a gadget, or costs something. The rest are plain. */
  look: '' | 'up' | 'cost'
  /** The middle of the type, where symbols stand beside it. */
  at?: number
  signs?: Sign[]
}
/** A sign or a figure of the board's type is at most 0.62 of its size wide, and so is the arrow. */
const printed = (text: string, room: number) => ({
  text,
  size: text ? Math.min(24, Math.floor(room / (0.62 * text.length))) : 0,
})

/** All that is known of a drop before it is made. */
export interface Chances {
  /** What the kit makes of each chute. */
  pays: Worth[]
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
    apart = new Set(open.map((lane) => figure(pays[lane]))).size > 1
  return open.flatMap((lane) => {
    const says = apart || lane === chosen ? figure(pays[lane]) : '',
      ids = lines[lane].filter((id) => id === ringed || !lit.includes(id))
    if (!says && !ids.length) return []
    // Two symbols share the paper a little closer, so that the figure beside them stays readable.
    const each = ids.length > 1 ? 19 : 24,
      { text, size } = printed(says, 88 - each * ids.length)
    const type = 0.62 * size * text.length,
      w = 6 + type + each * ids.length
    const x = lanes[lane],
      y = 69,
      left = x - w / 2 + 3
    const signs = ids.map((id, i) => {
      return { id, x: left + type + each * (i + 0.5), y, size: each - 3, ringed: id === ringed }
    })
    return [{ x, y, w, h: 28, text, size, at: left + type / 2, look: text ? 'up' : '', signs }]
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
/** The ring round a marked symbol, and the tag above it. */
const hides = (s: Spot, mark: Spot) => Math.abs(s.x - mark.x) < 72 && s.y > mark.y - 95 && s.y < mark.y + 46
/** What a nudge would change, a slip each way: on the wall, under the mark of the
 * gate that closes it, and over the arrow once that is up. It stays on the wall
 * where it would hide the marked symbol from a player who is aiming at it. */
export const nudgeSlips = ({ nudge }: Sums, arrows?: Arrow[], mark?: Spot): Slip[] =>
  nudge.flatMap((worth, i) => {
    const says = figure(worth)
    if (!says) return []
    const wall = { x: i ? 569 : 31, y: gateY + 35 },
      over = arrows?.[i].slip
    const at = over && over.y > 16 && !(mark && hides(over, mark)) ? over : wall
    return [{ ...at, ...printed(says, 53), w: 56, h: 30, look: worth.sure < 0 ? 'cost' : 'up' }]
  })
/** Where the tag of the framed cup hangs, and how far its tip leans to reach that cup.
 * It steps over the neon marker when that stands on the same cup, and off to one side
 * where a symbol would be under it. */
export function cupTag(cup: number, doubled = false) {
  const x = Math.min(558, Math.max(42, ((cup + 0.5) * 600) / 7))
  if (!doubled) return { x, y: 634, lean: 0 }
  const aside = cup % 2 ? (cup < 5 ? 64 : -64) : 0
  return { x: x + aside, y: 600, lean: -aside * 0.75 }
}
