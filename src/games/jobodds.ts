// How often a room pays what is still needed, measured by playing every room
// thousands of times with no plan at all. `npm run jobdoors` measures it again and
// rewrites src/games/jobodds.json, which holds, for each room, what it pays at
// least as often as each of the levels says. A room that pays in lumps is held
// by its sums instead, each with the share of plays that reach it.
import { advance, type Action, type Game } from '../rules'
import { using, type Shoot } from '../shot'
import { cupsAt, rate, type Twist } from './twist'
import type { Mode } from './setup'
import table from './jobodds.json' with { type: 'json' }

/** What a room pays at each of the levels, or its sums with the share that reaches each. */
export type Pays = number[] | number[][]
export const { levels, plays } = table
const rooms: Record<string, Pays> = table.rooms
const inLumps = (pays: Pays): pays is number[][] => Array.isArray(pays[0])
/** A room draws its luck from the seed alone, unless it is played on the pegs.
 * There the location counts, and any contract that prices cups or machines. */
export const place = (mode: Mode, venue: number, twist: Twist | null) =>
  mode === 'getaway' || mode === 'motherlode'
    ? [mode, venue, twist && (cupsAt(twist, true) || twist.machines) ? twist.id : 'printed'].join(' ')
    : mode

/** How often a room pays this much or more, read off what the table holds of it. */
export function reaches(pays: Pays, need: number) {
  // Nothing is paid between two sums, so whoever needs a little more than one needs the next.
  if (inLumps(pays)) return pays.find(([sum]) => sum >= need)?.[1] ?? 0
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
export function half(mode: Mode, venue: number, twist: Twist | null) {
  const pays = rooms[place(mode, venue, twist)],
    evenly = inLumps(pays) ? pays.findLast(([, share]) => share >= 0.5)![0] : pays[levels.indexOf(0.5)]
  return Math.floor((evenly * rate(twist, mode)) / 100)
}

const sides = [-1, 1],
  volleys: Action[] = sides.flatMap((rail) => [
    { type: 'volley', wide: true, rail },
    { type: 'volley', wide: false, rail },
  ]),
  drops: Action[] = sides.flatMap((rail) => [0, 1, 2, 3, 4].map((lane) => ({ type: 'drop', lane, rail }))),
  roads: Action[] = [0, 1, 2].map((lane) => ({ type: 'steer', lane }))
/** How often the Getaway of this very board pays some points or more, for a game at its
 * doors, and what it pays half of the time. No luck is left behind that door once a board
 * is dealt, so every way through it is gone, as often as somebody with no plan goes it: a
 * volley half of the time, and else a quiet crack or a pursuit. Taken over all boards that
 * is the table above. On one it is mostly either a fair chance or none, and nobody should
 * drive off after none. */
export function getawayHere(g: Game, shots: Shoot) {
  const ends: [bonus: number, share: number][] = []
  function go(at: Game, ways: Action[], share: number) {
    if (at.phase === 'done') ends.push([at.bonus, share])
    else for (const a of ways) go(advance(at, a), ways, share / ways.length)
  }
  using(shots, () => {
    const door = advance(g, { type: 'choose', mode: 'getaway' })
    go(door, volleys, 0.5)
    go(advance(door, { type: 'quiet' }), drops, 0.25)
    go(advance(door, { type: 'chase' }), roads, 0.25)
  })
  const chance = (points: number) =>
    ends.reduce((sum, [bonus, share]) => sum + (bonus >= points ? share : 0), 0)
  const paid = [...new Set(ends.map(([bonus]) => bonus))].sort((a, b) => b - a)
  return { chance, half: paid.find((bonus) => chance(bonus) >= 0.5)! }
}

const times: [number, string][] = [
  [0.9, '9 times in 10'],
  [0.8, '4 times in 5'],
  [0.75, '3 times in 4'],
  [2 / 3, '2 times in 3'],
  [0.6, '3 times in 5'],
  [0.5, '1 time in 2'],
  [0.4, '2 times in 5'],
  ...[3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 30, 50, 60].map((n): [number, string] => [1 / n, `1 time in ${n}`]),
]
/** A chance the way a player would say it: a plain fraction, and never a better one than it is. */
export function often(p: number) {
  if (p > 0.95) return 'nearly every time'
  // Shares that were added up may be a hair under the fraction they make.
  const says = times.find(([q]) => q <= p + 1e-9)
  return says ? 'about ' + says[1] : 'less than 1 time in 60'
}
