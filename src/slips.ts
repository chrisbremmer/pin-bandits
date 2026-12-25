// Where the paper slips of a kit go on the board, in its own 600 by 720 units.
// Plain arithmetic and no drawing, so that a test can hold every slip against
// the ball, the gold pins and the marks.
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
/** A slip and its middle. */
export interface Slip extends Spot {
  text: string
  w: number
  h: number
  /** Of the type, which shrinks to keep a four-figure sum on its paper. */
  size: number
  /** Worth more than another chute, or a cost. The rest are plain. */
  look: '' | 'best' | 'cost'
}
/** A sign or a figure of the board's type is at most 0.62 of its size wide, and
 * the edge of the paper takes 3. */
const printed = (points: number, w: number) => {
  const text = (points < 0 ? '−' : '+') + Math.abs(points)
  return { text, w, size: Math.min(24, Math.floor((w - 3) / (0.62 * text.length))) }
}

/** One slip for every chute that pays. It hangs between the chute and the gold
 * pin below it, and in the mouth of the chute that holds the ball. The highest
 * stand out, unless every chute pays the same. */
export function chuteSlips({ chutes }: Asks, chosen: number): Slip[] {
  const most = Math.max(...chutes),
    apart = most > Math.min(...chutes)
  return chutes.flatMap((points, i) =>
    points
      ? [
          {
            ...printed(points, 62),
            x: lanes[i],
            y: i === chosen ? 13 : 61,
            h: 28,
            look: apart && points === most ? 'best' : '',
          } as Slip,
        ]
      : [],
  )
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
    return [{ ...at, ...printed(points, 56), h: 30, look: points < 0 ? 'cost' : 'best' } as Slip]
  })
