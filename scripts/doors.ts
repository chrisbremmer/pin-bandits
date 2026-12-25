// npm run doors             how often each room pays what a vault still needs
// npm run doors -- --write  replace src/games/odds.json with what was measured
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
import { contracts, getaway } from '../src/job'
import * as odds from '../src/games/odds'
const { levels, place, reaches } = odds
await initPhysics()

const plays = Number(process.env.PB_PLAYS ?? odds.plays)
let s = 20261225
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

const rooms: Record<string, number[]> = {}
const modes = Object.keys(titles) as Mode[]
const priced = contracts.map((id) => twistById(id)!).filter((t) => cupsAt(t, true) || t.machines)
for (const mode of modes)
  for (const venue of venues.keys())
    for (const twist of [null, ...priced]) {
      const key = place(mode, venue, twist)
      if (rooms[key]) continue
      const pays = Array.from({ length: plays }, () => room(mode, venue, twist)).sort((a, b) => b - a)
      rooms[key] = levels.map((level) => pays[Math.ceil(level * plays) - 1])
    }

if (process.argv.includes('--write')) {
  writeFileSync('src/games/odds.json', JSON.stringify({ plays, levels, rooms }) + '\n')
  console.log('src/games/odds.json rewritten. Run npm run format.')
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
