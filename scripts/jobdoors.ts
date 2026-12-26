// npm run jobdoors             how often each room pays what a vault still needs
// npm run jobdoors -- wheel    measure only the rooms whose name starts like this
// npm run jobdoors -- --write  replace src/games/jobodds.json with what was measured
//
// What was not measured stays in the table digit for digit.
//
// The doors of a job print these odds, so they are measured and never felt.
// Every room is played by somebody with no plan: each choice a room offers is
// as likely as the next. The Getaway holds three heists behind one door, and
// this player takes its volley half of the time and else one of the other two.
import { writeFileSync } from 'node:fs'
import { initPhysics } from '../src/physics'
import { advance, atTunnels, start, titles, type Action, type Game, type Mode } from '../src/rules'
import { venues } from '../src/tricks'
import { motherlodeTags } from '../src/games/setup'
import { cupsAt, twistById, type Twist } from '../src/games/twist'
import { rings } from '../src/games/wheel'
import { contracts, getaway } from '../src/job'
import * as odds from '../src/games/jobodds'
import table from '../src/games/jobodds.json' with { type: 'json' }
const { levels, place, reaches } = odds
await initPhysics()

const before: Record<string, odds.Pays> = table.rooms
const only = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? ''
if (!Object.keys(before).some((key) => key.startsWith(only))) throw Error('No room is called ' + only)
const plays = Number(process.env.PB_PLAYS ?? odds.plays)
// The doors say one number of plays for every room.
if (only && plays !== odds.plays) throw Error(`The other rooms were played ${odds.plays} times`)
const seed = 20261225
let s = seed
function R(n: number) {
  s = (s + 0x6d2b79f5) | 0
  let t = Math.imul(s ^ (s >>> 15), 1 | s)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
}
const side = () => (R(2) ? 1 : -1)
function next(g: Game): Action {
  switch (g.phase) {
    case 'getaway': {
      const way = R(4)
      return way > 1 ? { type: 'volley', wide: !!R(2), rail: side() } : { type: way ? 'quiet' : 'chase' }
    }
    case 'gold':
      return { type: 'volley', wide: true, rail: side() }
    case 'quiet':
      return { type: 'drop', lane: R(5), rail: side() }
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
const symbols = [0, 1, 2, 3, 4, 5, 6, 7, 8]
/** The tags of somebody who has just opened the Motherlode. */
function seven() {
  const tags = [...symbols]
  while (tags.length > motherlodeTags) tags.splice(R(tags.length), 1)
  return tags
}
/** What one room pays at printed rates, on a random board at this location. */
function room(mode: Mode, venue: number, twist: Twist | null) {
  const { cups, machines } = twist ?? {}
  const prices = twist && { id: twist.id, name: twist.name, blurb: twist.blurb, cups, machines }
  let g: Game = start(R(2 ** 29) * 5 + venue, undefined, prices)
  // A symbol tagged on the way there pays more as a lock on the pegs behind the door.
  if (mode === 'getaway')
    while (g.phase === 'setup') g = advance(g, { type: 'drop', lane: R(5), rail: side() })
  const tags = mode === 'getaway' ? g.tags : mode === 'motherlode' ? seven() : symbols
  g = advance({ ...g, phase: 'doors', tags }, { type: 'choose', mode })
  while (g.phase !== 'done') g = advance(g, next(g))
  return g.bonus
}

/** A room by the sums it pays, each with the share of plays that reach it. One that hardly
 * ever comes is left out, and whoever needs it reads the chance of the next one up: at most
 * half of one play in a hundred too little, and never too much. */
function bySum(paid: Map<number, number>, whole: number) {
  const held: number[][] = []
  let reached = 0
  for (const [sum, n] of [...paid].sort(([a], [b]) => b - a)) {
    reached += n
    if (reached === whole || reached - (held[0]?.[1] ?? 0) >= whole / 200) held.unshift([sum, reached])
  }
  return held.map(([sum, n]) => [sum, Math.floor((n / whole) * 1e4) / 1e4])
}
/** What the Big Score pays. Every wedge of a ring is as likely as the next, so the rings are
 * worked out, and only the two rooms behind a wedge are played. */
function bigScore() {
  // Luck of its own: the rooms after it get the same as ever.
  const luck = s
  s = seed
  const whole = rings.reduce((n, ring) => n * ring.length, plays),
    paid = new Map<number, number>()
  const pay = (sum: number, n: number) => paid.set(sum, (paid.get(sum) ?? 0) + n)
  /** One play of the room behind a wedge of the outer wheel. */
  function open(wedge: number) {
    let g: Game
    do g = advance(start(R(2 ** 30), 'wheel'), { type: 'wheel' })
    while (g.rings[0] !== wedge)
    while (g.phase !== 'done') g = advance(g, next(g))
    return g.bonus
  }
  function turn(ring: number, pot: number, n: number) {
    const part = n / rings[ring].length
    for (const [i, { add, times, key, child }] of rings[ring].entries())
      if (child) for (let k = 0; k < plays; k++) pay(open(i), part / plays)
      else if (key) turn(ring + 1, pot * times + add, part)
      else pay(pot * times + add, part)
  }
  turn(0, 0, whole)
  s = luck
  return bySum(paid, whole)
}

const rooms: Record<string, odds.Pays> = {}
const modes = Object.keys(titles) as Mode[]
const priced = contracts.map((id) => twistById(id)!).filter((t) => cupsAt(t, true) || t.machines)
for (const mode of modes)
  for (const venue of venues.keys())
    for (const twist of [null, ...priced]) {
      const key = place(mode, venue, twist)
      if (rooms[key]) continue
      if (!key.startsWith(only)) {
        rooms[key] = before[key]
        continue
      }
      const pays = Array.from({ length: plays }, () => room(mode, venue, twist)).sort((a, b) => b - a)
      const line = levels.map((level) => pays[Math.ceil(level * plays) - 1])
      // A room that pays in lumps pays nothing between two of them, and a line there says of the
      // next one that it comes more often than it does. Everything is paid in fives, so it is at
      // its worst 5 above a sum. No door may say a chance much better than it is.
      const over = pays.map((_, i) => reaches(line, (pays[i + 1] ?? 0) + 5) - (i + 1) / plays)
      if (mode === 'wheel') rooms[key] = bigScore()
      else if (Math.max(...over) > 0.03) {
        const paid = new Map<number, number>()
        for (const n of pays) paid.set(n, (paid.get(n) ?? 0) + 1)
        rooms[key] = bySum(paid, plays)
      } else rooms[key] = line
    }

if (process.argv.includes('--write')) {
  writeFileSync('src/games/jobodds.json', JSON.stringify({ plays, levels, rooms }) + '\n')
  console.log('src/games/jobodds.json rewritten. Run npm run format.')
}

// Is a door worth having opened? Against the Getaway, which nobody has to open.
const need = [200, 400, 600, 800, 1000, 1200]
const pct = (n: number) => (100 * n).toFixed(n && n < 0.1 ? 1 : 0) + '%'
const typical = (mode: Mode, points: number) =>
  venues.reduce((sum, _, v) => sum + reaches(rooms[place(mode, v, null)], points), 0) / venues.length
console.log(`${plays} plays a room. How often each pays at least this much, all locations taken together:\n`)
console.log(`| Room | ${need.map((n) => n + '+').join(' | ')} |`)
console.log('|---|' + '---:|'.repeat(need.length))
for (const mode of modes)
  console.log(`| ${titles[mode]} | ${need.map((n) => pct(typical(mode, n))).join(' | ')} |`)
console.log(
  `| ${titles.getaway} on a job, at ${getaway}% | ${need.map((n) => pct(typical('getaway', (n * 100) / getaway))).join(' | ')} |`,
)
