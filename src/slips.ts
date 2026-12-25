// Where the paper slips of a kit go on the board, and the tag of a framed cup, in
// the board's own 600 by 720 units.
// Plain arithmetic and no drawing, so that a test can hold every slip against
// the ball, the gold pins and the marks.
import { gateY, lanes } from './physics'

/** What a kit pays on this drop: from each chute, and what a nudge to the left
 * and one to the right would add to it or take away. See `asks` in games/hints. */
export interface Asks {
  chutes: number[]
  nudge: number[]
  /** What each side of the rail would add, which its own button says. */
  rail: { points: number }[]
  /** What both marks pay on top: nudged to the left, not nudged, nudged to the right. */
  raise: number[]
  /** Chutes used so far, where the kit minds. */
  used: number[]
}
type Sums = Pick<Asks, 'chutes' | 'nudge'>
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
 * stand out. Where every open chute pays the same there is nothing to choose, and
 * the one that holds the ball says it for all. */
export function chuteSlips({ chutes }: Sums, chosen: number, shut: number[] = []): Slip[] {
  const open = chutes.filter((_, i) => !shut.includes(i))
  const most = Math.max(...open),
    apart = most > Math.min(...open)
  return chutes.flatMap((points, i) =>
    points && (apart || i === chosen)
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
/** Where the arrows of a nudge stand: either side of the ball, and on the side where
 * a wall leaves no room over it, or under it near the top, so that it is always seen. */
export const arrowSpots = (ball: Spot): Spot[] =>
  [-1, 1].map((way) => {
    const [low, high] = way < 0 ? [44, 460] : [140, 556]
    const x = Math.min(high, Math.max(low, ball.x + way * 78))
    const off = Math.abs(x - ball.x) > 48 ? 0 : ball.y < 116 ? 78 : -78
    return { x, y: ball.y + off }
  })
/** The ring round a marked symbol, and the tag above it. */
const hides = (s: Spot, mark: Spot) => Math.abs(s.x - mark.x) < 72 && s.y > mark.y - 95 && s.y < mark.y + 46
/** What a nudge would change, a slip each way: on the wall, under the mark of the
 * gate that closes it, and over the arrow once that is up. It stays on the wall
 * where it would hide the marked symbol from a player who is aiming at it. */
export const nudgeSlips = ({ nudge }: Sums, arrows?: Spot[], mark?: Spot): Slip[] =>
  nudge.flatMap((points, i) => {
    if (!points) return []
    const wall = { x: i ? 569 : 31, y: gateY + 35 },
      over = arrows && { x: arrows[i].x, y: arrows[i].y - 49 }
    const at = over && over.y > 16 && !(mark && hides(over, mark)) ? over : wall
    return [{ ...at, ...printed(points, 56), h: 30, look: points < 0 ? 'cost' : 'best' } as Slip]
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
