// Where the paper slips go on the board, in its own 600 by 720 units.
// Plain arithmetic and no drawing, so that a test can hold every slip against
// the numbers, the ball, the gold pins and the marks.
import { gateY, lanes } from './physics'

/** What a kit pays on this drop: from each chute, and what a nudge to the left
 * and one to the right would add to it or take away. See `asks` in games/hints. */
export interface Asks {
  chutes: number[]
  nudge: number[]
}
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
/** A slip and its middle. */
export interface Slip extends Spot {
  text: string
  w: number
  h: number
  /** Of the type, which shrinks to keep a four-figure sum on its paper. */
  size: number
  /** Worth more than another chute, or a cost. The rest are plain. */
  look: '' | 'best' | 'cost'
  /** The middle of the type, where symbols stand beside it. */
  at?: number
  signs?: Sign[]
}
/** A sign or a figure of the board's type is at most 0.62 of its size wide. */
const printed = (points: number, room: number) => {
  const text = (points < 0 ? '−' : '+') + Math.abs(points)
  return { text, size: Math.min(24, Math.floor(room / (0.62 * text.length))) }
}

/** All that is known of a drop before it is made. */
export interface Chances {
  /** What the kit pays through each chute. */
  pays: number[]
  /** The symbols each chute's line reaches, by number. None while there are no lines. */
  lines: number[][]
  /** Symbols that are lit already. */
  lit: number[]
  /** The symbol with the ring. */
  ringed?: number
  shut?: number[]
}
/** The one slip under each chute: what the kit pays through it and, beside that,
 * the symbols its line lights. The ringed one is there lit or not, for its ring
 * pays both ways. A chute with neither has no slip, and a shut one never has.
 * All five hang in one row between the numbers and the marks. The paper reaches
 * under the waiting ball and the gold pins, and the print keeps to the gap
 * between those. The highest pay stands out, unless every chute pays the same. */
export function chuteSlips({ pays, lines, lit, ringed, shut = [] }: Chances): Slip[] {
  const open = [0, 1, 2, 3, 4].filter((lane) => !shut.includes(lane))
  const most = Math.max(...open.map((lane) => pays[lane])),
    apart = open.some((lane) => pays[lane] < most)
  return open.flatMap((lane) => {
    const points = pays[lane],
      ids = lines[lane].filter((id) => id === ringed || !lit.includes(id))
    if (!points && !ids.length) return []
    const look = points && apart && points === most ? 'best' : ''
    // Two symbols share the paper a little closer, so that the pay beside them stays readable.
    const each = ids.length > 1 ? 19 : 24,
      { text, size } = points ? printed(points, 88 - each * ids.length) : { text: '', size: 0 }
    const type = 0.62 * size * text.length,
      w = 6 + type + each * ids.length
    const x = lanes[lane],
      y = 69,
      left = x - w / 2 + 3
    const signs = ids.map((id, i) => {
      return { id, x: left + type + each * (i + 0.5), y, size: each - 3, ringed: id === ringed }
    })
    return [{ x, y, w, h: 28, text, size, at: left + type / 2, look, signs }]
  })
}
/** The ring round a marked symbol, and the tag above it. */
const hides = (s: Spot, mark: Spot) => Math.abs(s.x - mark.x) < 72 && s.y > mark.y - 95 && s.y < mark.y + 46
/** What a nudge would change, a slip each way: on the wall, under the mark of the
 * gate that closes it, and over the arrow once that is up. It stays on the wall
 * where it would hide the marked symbol from a player who is aiming at it. */
export const nudgeSlips = ({ nudge }: Asks, arrows?: Spot[], mark?: Spot): Slip[] =>
  nudge.flatMap((points, i) => {
    if (!points) return []
    const wall = { x: i ? 569 : 31, y: gateY + 35 },
      over = arrows && { x: arrows[i].x, y: arrows[i].y - 49 }
    const at = over && !(mark && hides(over, mark)) ? over : wall
    return [{ ...at, ...printed(points, 53), w: 56, h: 30, look: points < 0 ? 'cost' : 'best' }]
  })
