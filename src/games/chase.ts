import { draw } from './setup'

export const forks = 3
export const startGap = 2
export const maxGap = 5
/** Points per car length still between you and the patrol car at the end. */
export const escapePay = 40
export const riskOf = 12

export const districts = [
  { name: 'Docks', likes: 'cruise', extra: 30 },
  { name: 'Old Town', likes: 'squeeze', extra: 40 },
  { name: 'Skyway', likes: 'stunt', extra: 60 },
] as const
export type Style = (typeof districts)[number]['likes']

/** Risk is out of twelve, so each route's odds reduce to a plain fraction. */
export const styles: Record<Style, { points: number; risk: number; names: string[]; hazards: string[] }> = {
  cruise: { points: 50, risk: 0, names: ['Quayside', 'Broadway', 'Slow Lane'], hazards: ['', '', ''] },
  squeeze: {
    points: 120,
    risk: 3,
    names: ['Crate Alley', 'Market Row', 'Roadworks'],
    hazards: ['Crates', 'Carts', 'Cones'],
  },
  stunt: {
    points: 240,
    risk: 6,
    names: ['Drawbridge', 'Rail Crossing', 'Broken Span'],
    hazards: ['Bridge up', 'Freight train', 'Missing road'],
  },
}
const orders: Style[][] = [
  ['cruise', 'squeeze', 'stunt'],
  ['cruise', 'stunt', 'squeeze'],
  ['squeeze', 'cruise', 'stunt'],
  ['squeeze', 'stunt', 'cruise'],
  ['stunt', 'cruise', 'squeeze'],
  ['stunt', 'squeeze', 'cruise'],
]

export interface Road {
  style: Style
  name: string
  hazard: string
  points: number
  risk: number
  /** District at the next fork, or -1 at the end of the road. */
  next: number
}
export interface Chase {
  route: number[]
  turbo: boolean
  gap: number
}

/** Everything the player can see at this fork. Each road leads to a different
 * district, and each district pays extra for one style of driving. */
export function traffic(seed: number, route: number[]): { district: number; roads: Road[] } {
  const fork = route.length
  const branch = route.reduce((n, i) => n * 3 + i + 1, 0)
  const district = fork
    ? (districtOf(seed, route.slice(0, -1)) + route[fork - 1] + 1) % 3
    : draw(seed, 'start-road', 0, 0, 3)
  const roads = orders[draw(seed, 'fork', fork, branch, orders.length)].map((style, lane) => {
    const s = styles[style]
    return {
      style,
      name: s.names[district],
      hazard: s.hazards[district],
      risk: s.risk,
      points: s.points + (districts[district].likes === style ? districts[district].extra : 0),
      next: fork === forks - 1 ? -1 : (district + lane + 1) % 3,
    }
  })
  return { district, roads }
}
const districtOf = (seed: number, route: number[]): number =>
  route.reduce((d, lane) => (d + lane + 1) % 3, draw(seed, 'start-road', 0, 0, 3))

/** Drive one road. A crash scores nothing and lets the patrol car gain a car
 * length. It never takes loot. Turbo cannot crash and pulls one length ahead. */
export function drive(seed: number, before: Chase, lane: number) {
  const { roads } = traffic(seed, before.route)
  const road = roads[lane]
  const branch = before.route.reduce((n, i) => n * 3 + i + 1, 0)
  const boosted = before.turbo
  const crash = !boosted && draw(seed, 'crash', before.route.length, branch * 3 + lane, riskOf) < road.risk
  const route = [...before.route, lane]
  let gap = before.gap + Number(boosted) - Number(crash)
  let turbo = road.style === 'cruise'
  const caught = gap <= 0
  const done = caught || route.length === forks
  // A canister you never got to use fires on the home straight.
  if (done && turbo) {
    gap++
    turbo = false
  }
  gap = Math.min(maxGap, gap)
  return {
    road,
    boosted,
    crash,
    caught,
    done,
    points: crash ? 0 : road.points,
    escape: done && !caught ? gap * escapePay : 0,
    state: { route, turbo, gap } as Chase,
  }
}
