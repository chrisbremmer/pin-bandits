// How often a room pays what is still needed, counted by playing every room
// thousands of times with no plan at all. `npm run doors -- --write` counts
// again and rewrites src/games/odds.json, which holds what each room pays at
// least as often as each of the levels says.
import type { Mode } from './setup'
import table from './odds.json' with { type: 'json' }

/** Every way to say a chance, best first. */
const words: [number, string][] = [
  [0.95, 'nearly every time'],
  [0.9, 'about 9 times in 10'],
  [0.8, 'about 4 times in 5'],
  [0.75, 'about 3 times in 4'],
  [2 / 3, 'about 2 times in 3'],
  [0.6, 'about 3 times in 5'],
  [0.5, 'about 1 time in 2'],
  [0.4, 'about 2 times in 5'],
  ...[3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 30, 50, 60].map((n): [number, string] => [
    1 / n,
    `about 1 time in ${n}`,
  ]),
]
/** A chance the way a player would say it: a plain fraction, and never a better one than it is. */
export const often = (p: number) => words.find(([q]) => q <= p)?.[1] ?? 'less than 1 time in 60'

export const { plays, spin, nudge } = table
/** One level for each way to say it, and last the best that any play paid. */
export const levels = [...words.map(([p]) => p), 1 / plays]
export const rooms: Record<string, number[]> = table.rooms
/** A room draws its luck from the seed alone, unless it is played on the pegs. There a tagged
 * symbol pays more, so the Getaway, which opens with any number of them, has odds for each. */
export const place = (mode: Mode, venue: number, tags: number) =>
  mode === 'getaway' ? `${mode} ${venue} ${tags}` : mode === 'motherlode' ? `${mode} ${venue}` : mode

/** The best level at which a room pays this much or more, or 0 if no play ever did.
 * Between two levels it is the lower one, so no door says better than was counted. */
export const chance = (mode: Mode, venue: number, tags: number, points: number) =>
  levels[rooms[place(mode, venue, tags)].findIndex((n) => n >= points)] ?? 0
/** What a room pays half of the time, or more. */
export const half = (mode: Mode, venue: number, tags: number) =>
  rooms[place(mode, venue, tags)][levels.indexOf(0.5)]
