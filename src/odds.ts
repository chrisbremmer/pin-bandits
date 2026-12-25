// How often a room pays what is still needed, measured by playing every room
// thousands of times with no plan at all. `npm run doors` measures it again and
// rewrites src/odds.json, which holds, for each room, what it pays at least as
// often as each of the levels says.
import { cupsAt, rate, type Twist } from './games/twist'
import type { Mode } from './games/setup'
import table from './odds.json' with { type: 'json' }

export const { levels, plays } = table
const rooms: Record<string, number[]> = table.rooms
/** A room draws its luck from the seed alone, unless it is played on the pegs.
 * There the location counts, and any contract that prices cups or machines. */
export const place = (mode: Mode, venue: number, twist: Twist | null) =>
  mode === 'getaway' || mode === 'motherlode'
    ? [mode, venue, twist && (cupsAt(twist, true) || twist.machines) ? twist.id : 'printed'].join(' ')
    : mode

/** How often a room pays this much or more, read off what it pays at each level. */
export function reaches(pays: number[], need: number) {
  const i = pays.findIndex((n) => n >= need)
  if (i < 0) return 0
  if (!i) return 1
  // Between two levels the curve is near enough a straight line.
  const along = (need - pays[i - 1]) / (pays[i] - pays[i - 1])
  return levels[i - 1] + (levels[i] - levels[i - 1]) * along
}
/** The share of rooms behind a door that pay this much or more tonight. The
 * table is at printed rates, and a rate moves every award alike. */
export const chance = (mode: Mode, venue: number, twist: Twist | null, points: number) =>
  reaches(rooms[place(mode, venue, twist)], (points * 100) / rate(twist, mode))
/** What a door pays half the time, or more. */
export const half = (mode: Mode, venue: number, twist: Twist | null) =>
  Math.floor((rooms[place(mode, venue, twist)][levels.indexOf(0.5)] * rate(twist, mode)) / 100)

const times: [number, string][] = [
  [0.9, '9 times in 10'],
  [0.8, '4 times in 5'],
  [0.75, '3 times in 4'],
  [0.67, '2 times in 3'],
  [0.6, '3 times in 5'],
  [0.5, '1 time in 2'],
  [0.4, '2 times in 5'],
  ...[3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 30, 50].map((n): [number, string] => [1 / n, `1 time in ${n}`]),
]
/** A chance the way a player would say it: the nearest plain fraction. */
export function often(p: number) {
  if (p > 0.95) return 'nearly every time'
  if (p < 0.015) return 'less than 1 time in 60'
  const off = (q: number) => Math.abs(p - q) / Math.sqrt(q * (1 - q))
  return 'about ' + times.reduce((a, b) => (off(b[0]) < off(a[0]) ? b : a))[1]
}
