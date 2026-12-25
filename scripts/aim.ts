// Perfect aim: every four-drop setup of a board, played out through the real
// rules, with and without a twist. A twist moves the aim when the drops a
// regular already knows by heart stop being the best ones.
import { advance, start, type Game, type Mode } from '../src/rules'
import { allows, jobProgress, openDoors, rate, type Twist } from '../src/games/twist'

/** Casual bonus means from BALANCE.md: what a door is worth before tonight's rate. */
export const mean: Record<Mode, number> = {
  motherlode: 1512,
  reels: 662,
  diamond: 654,
  dynamite: 639,
  wheel: 524,
  getaway: 439,
}
export const doorWorth = (t: Twist | null, m: Mode) => (mean[m] * rate(t, m)) / 100
/** A finished setup: its points, and the average worth of its best open door. */
const haul = (g: Game) => g.setup + Math.max(...openDoors(g.tags, g.twist).map((m) => doorWorth(g.twist, m)))

const shots = [0, 1, 2, 3, 4].flatMap((lane) =>
  [-1, 1].flatMap((rail) => [0, 1, -1].map((nudge) => ({ type: 'drop', lane, rail, nudge }) as const)),
)
/** Every drop the house allows just now. */
export const drops = (g: Game) => shots.filter((a) => allows(g, a.lane, a.nudge))

/** All that the rest of a setup can depend on. Two lines that agree on it have
 * the same future, so only the better one needs following. */
function standing(g: Game) {
  const t = g.twist,
    job = t?.job
  return [
    [...g.tags].sort().join(''),
    t?.nudges === undefined ? '' : g.nudged,
    t?.once ? [...g.chutes].sort().join('') : '',
    job?.kind === 'cups' ? jobProgress(job, g).have : job?.kind === 'score' ? g.setup : '',
  ].join('/')
}

/** The most a perfect setup is worth, and every first drop that leads to it. */
export function best(seed: number, twist: Twist | null) {
  let lines = [{ g: start(seed, undefined, twist), first: new Set<number>() }]
  while (lines[0].g.phase === 'setup') {
    const next = new Map<string, (typeof lines)[number]>()
    for (const { g, first } of lines)
      for (const a of drops(g)) {
        const h = advance(g, a)
        const from = g.step ? first : [shots.indexOf(a)]
        const key = standing(h)
        const old = next.get(key)
        if (!old || h.setup > old.g.setup) next.set(key, { g: h, first: new Set(from) })
        else if (h.setup === old.g.setup) for (const n of from) old.first.add(n)
      }
    lines = [...next.values()]
  }
  const worth = Math.max(...lines.map(({ g }) => haul(g)))
  const top = lines.filter(({ g }) => haul(g) === worth)
  return { worth, first: new Set(top.flatMap(({ first }) => [...first])) }
}

/** What a regular who plays the printed game's best setup gets for it under
 * this twist. Null when the house allows none of those setups. */
export function usual(seed: number, twist: Twist): number | null {
  // The same drops on both tables. One the house forbids leaves no second table.
  let lines: { g: Game; house: Game | null }[] = [{ g: start(seed), house: start(seed, undefined, twist) }]
  const ahead = (a: (typeof lines)[number], b: (typeof lines)[number]) =>
    a.g.setup - b.g.setup || (a.house?.setup ?? 0) - (b.house?.setup ?? 0)
  while (lines[0].g.phase === 'setup') {
    const next = new Map<string, (typeof lines)[number]>()
    for (const { g, house } of lines)
      for (const a of drops(g)) {
        const after = {
          g: advance(g, a),
          // A three-drop heist is over by the fourth.
          house: house?.phase !== 'setup' ? house : allows(house, a.lane, a.nudge) ? advance(house, a) : null,
        }
        const key = standing(after.g) + (after.house ? '|' + standing(after.house) : '')
        const old = next.get(key)
        if (!old || ahead(after, old) > 0) next.set(key, after)
      }
    lines = [...next.values()]
  }
  const worth = Math.max(...lines.map(({ g }) => haul(g)))
  const kept = lines.flatMap(({ g, house }) => (house && haul(g) === worth ? [haul(house)] : []))
  return kept.length ? Math.max(...kept) : null
}
