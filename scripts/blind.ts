// Somebody with no plan plays every room: each choice a room offers is as likely
// as the next. The Getaway holds three heists behind one door, and this player
// takes its volley half of the time and else one of the other two.
import { shoot, type Path } from '../src/physics'
import { advance, atTunnels, start, unlocked, type Action, type Game, type Mode } from '../src/rules'
import { settle } from '../src/games/getaway'
import { payline, strip, tumble } from '../src/games/reels'
import { motherlodeTags } from '../src/games/setup'
import { venues } from '../src/tricks'

/** Luck that comes out the same every time it is counted. */
export function dice(s: number) {
  return (n: number) => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
  }
}
type Dice = ReturnType<typeof dice>
const side = (R: Dice) => (R(2) ? 1 : -1)
function next(g: Game, R: Dice): Action {
  switch (g.phase) {
    case 'quiet':
      return { type: 'drop', lane: R(5), rail: side(R) }
    case 'getaway': {
      const way = R(4)
      return way > 1 ? { type: 'volley', wide: !!R(2), rail: side(R) } : { type: way ? 'quiet' : 'chase' }
    }
    case 'gold':
      return { type: 'volley', wide: true, rail: side(R) }
    case 'gild':
      return { type: 'gild', cup: R(7) }
    case 'chase':
      return { type: 'steer', lane: R(3) }
    case 'reels':
      return g.spins && g.mode === 'reels' ? { type: 'spin', hold: R(6) - 1 } : { type: 'spin' }
    case 'wheel':
      return { type: 'wheel' }
    case 'diamond':
      return g.offer.length ? { type: 'upgrade', tool: g.offer[R(g.offer.length)] } : { type: 'respin' }
    case 'dynamite': {
      if (atTunnels(g)) return { type: 'tunnel', room: R(3) }
      const sealed = (g.tunnel < 0 ? g.safes : g.chamber).flatMap((n, i) => (n ? [] : [i]))
      return { type: 'pick', index: sealed[R(sealed.length)] }
    }
    default:
      throw Error(g.phase)
  }
}
/** One way to come to the doors: a board, its tags, and how many ways of dropping lead there. */
type Heist = { board: number; tags: number[]; ways: number }
/** Every way that four drops, nudged or not, can end at a location. */
export function heists(venue: number) {
  const all: Heist[] = []
  // Five locations and six settings of the top pins make thirty different boards.
  for (let board = venue; board < 30; board += venues.length) {
    // A set of tags is nine bits. Every drop adds what it hits.
    let ways = new Map([[0, 1]])
    for (let step = 0; step < 4; step++) {
      const then = new Map<number, number>()
      for (let lane = 0; lane < 5; lane++)
        for (const rail of [-1, 1])
          for (const nudge of [-1, 0, 1]) {
            const hit = shoot(board, step, lane, rail, nudge).hits.reduce((set, id) => set | (1 << id), 0)
            for (const [had, n] of ways) then.set(had | hit, (then.get(had | hit) ?? 0) + n)
          }
      ways = then
    }
    for (const [set, n] of ways)
      all.push({ board, tags: [...Array(9).keys()].filter((id) => set & (1 << id)), ways: n })
  }
  return all
}
/** The heists that a door's odds are counted on. Where a tagged symbol pays more, that is
 * those with this many: any number for the Getaway, and what just opens the Motherlode. */
export const ready = (all: Heist[], mode: Mode, tags: number) =>
  all.filter((h) =>
    mode === 'getaway' || mode === 'motherlode'
      ? h.tags.length === (mode === 'getaway' ? tags : motherlodeTags)
      : unlocked(h.tags).includes(mode),
  )
/** What one room pays after one of these heists, with luck that nobody has seen. */
export function room(mode: Mode, from: Heist[], R: Dice) {
  let at = R(from.reduce((sum, h) => sum + h.ways, 0))
  const { board, tags } = from.find((h) => (at -= h.ways) < 0)!
  let g = advance({ ...start(R(2 ** 27) * 30 + board), phase: 'doors', tags }, { type: 'choose', mode })
  while (g.phase !== 'done') g = advance(g, next(g, R))
  return g.bonus
}

/** The share of first spins that pay, over every way the five reels can stop. */
export function paying() {
  const stops = strip.length,
    all = stops ** 5
  let paid = 0
  for (let at = 0; at < all; at++) {
    const grid = [0, 1, 2].map((row) =>
      [0, 1, 2, 3, 4].map((reel) => strip[(Math.floor(at / stops ** reel) + row) % stops]),
    )
    // Only a wild on the centre line changes what is there before the lines are read.
    const spun = grid[1].includes('W') ? tumble(0, 'reels', 0, grid)[0].grid : grid
    if (spun.some((row) => payline(row).points)) paid++
  }
  return paid / all
}

/** Every setup shot there is, nudged each way, against the same shot left alone: how many
 * end in a cup further that way, further the other way and in the same one at each location,
 * and how many score more, less and the same on a board with no symbol tagged yet. */
export function nudged() {
  const cup = venues.map(() => [0, 0, 0]),
    points = [0, 0, 0]
  const count = (into: number[], more: number) => into[more > 0 ? 0 : more ? 1 : 2]++
  const worth = (p: Path) => settle([p], 'setup', []).points
  for (let seed = 0; seed < 30; seed++)
    for (let step = 0; step < 4; step++)
      for (let lane = 0; lane < 5; lane++)
        for (const rail of [-1, 1])
          for (const way of [-1, 1]) {
            const [was, is] = [0, way].map((nudge) => shoot(seed, step, lane, rail, nudge))
            count(cup[seed % venues.length], (is.cup - was.cup) * way)
            count(points, worth(is) - worth(was))
          }
  return { cup, points }
}
