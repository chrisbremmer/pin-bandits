// The Job: five vaults, one at each location, cracked in a row with a kit that
// grows by a gadget a vault. Everything follows from the job's seed, its tier
// and the player's inputs, so a job can be replayed here and, one day, checked
// by a server. Nothing in this file touches the page, the bank or a clock.
import { advance, start, type Action, type Game } from './rules'
import { draw } from './games/setup'
import { gadget, gadgets, kitSize, read } from './games/kit'
import { allows, setupDrops, twistById, type Twist } from './games/twist'
import { shoot, type Shoot } from './shot'

export const stops = 5
/** The alarm that ends the job. */
export const alarms = 3
/** Gadget cards offered after a cracked vault. */
export const offered = 3

export interface Tier {
  id: string
  name: string
  /** One line for the card a player picks it from. */
  blurb: string
  /** What the cleared job is stamped. */
  stamp: string
  /** What each vault has to score, first stop to last, before its location
   * and its contract move it. */
  targets: number[]
}
// Set with `npm run job`, never by feel. See the tables it prints. The odds of a
// miss climb from stop to stop, so the way in is the easiest vault and the last
// door the hardest.
export const tiers: Tier[] = [
  {
    id: 'apprentice',
    name: 'Apprentice Scale',
    blurb: 'Low targets. The place to learn the marks.',
    stamp: 'Paid',
    targets: [950, 1050, 1250, 1350, 1550],
  },
  {
    id: 'journeyman',
    name: 'Journeyman Scale',
    blurb: 'Honest targets for a steady hand.',
    stamp: 'Paid in full',
    targets: [1150, 1300, 1500, 1600, 1800],
  },
  {
    id: 'master',
    name: 'Master Scale',
    blurb: 'For somebody who knows every board.',
    stamp: 'Paid with interest',
    targets: [1400, 1600, 1800, 1950, 2150],
  },
]

/** Contracts for the third and fifth vaults: the catalogue's twists that move
 * the best line on the most boards. Burned Bridges is left out because a mark
 * could not be promised on its last drops, when most chutes are boarded up. */
export const contracts = [
  'dead-centre',
  'crooked-floor',
  'wrecking-crew',
  'cut-the-power',
  'steady-hands',
  'demolition-night',
]
/** What a contract adds to its vault's target, so that none is the easy draw. */
export const lean: Record<string, number> = {
  'dead-centre': -150,
  'crooked-floor': 0,
  'wrecking-crew': 150,
  'cut-the-power': 0,
  'steady-hands': 50,
  'demolition-night': -50,
}
/** Percent a location moves a target, in venue order: Neon Vegas scores low and
 * the Underworld high, and a job must not be won or lost on where it ends. */
export const pitch = [4, -8, 0, -3, 11]
const plain = { id: 'no-contract', name: 'No Contract', blurb: 'The vault as it was built.' }

/** The numbers 0 to n - 1 in an order drawn from the seed, every order as likely as the next. */
function shuffled(seed: number, stream: string, turn: number, n: number) {
  const all = Array.from({ length: n }, (_, i) => i)
  for (let i = n - 1; i > 0; i--) {
    const j = draw(seed, stream, turn, i, i + 1)
    ;[all[i], all[j]] = [all[j], all[i]]
  }
  return all
}

export interface Stop {
  venue: number
  target: number
  contract?: Twist
}
/** The five stops of a job: where each is, what it has to score and the contract it carries. */
export function tour(seed: number, tier: number): Stop[] {
  const rules = shuffled(seed, 'contract', 0, contracts.length).slice(0, 2)
  // Dead Centre takes the most off a target. The last door should not look the smaller for it.
  if (contracts[rules[1]] === 'dead-centre') rules.reverse()
  const order = shuffled(seed, 'tour', 0, stops)
  // The Underworld is a stop on the way, never the last door of the night.
  const deep = order.indexOf(4)
  if (deep === stops - 1) {
    const earlier = draw(seed, 'tour', 1, 0, stops - 1)
    ;[order[deep], order[earlier]] = [order[earlier], order[deep]]
  }
  return order.map((venue, i) => {
    const id = i === 2 ? contracts[rules[0]] : i === 4 ? contracts[rules[1]] : ''
    // To the nearest 50, like every other figure on the sheet.
    const target =
      Math.round((tiers[tier].targets[i] * (100 + pitch[venue])) / 5000 + (lean[id] ?? 0) / 50) * 50
    return id ? { venue, target, contract: twistById(id)! } : { venue, target }
  })
}

/** What some legal shot is sure to reach on a setup drop, whatever was played
 * before it: every nudge may be spent by then, and under a contract whose
 * chutes work once, a chute for each earlier drop is boarded up. */
export function reach(seed: number, step: number, contract?: Twist, shots: Shoot = shoot) {
  const nudges = (contract?.nudges ?? setupDrops(contract ?? null)) > step ? [0, 1, -1] : [0]
  const need = contract?.once ? step + 1 : 1
  const cups = new Map<number, Set<number>>(),
    symbols = new Map<number, Set<number>>()
  const from = (all: Map<number, Set<number>>, what: number, lane: number) =>
    all.set(what, (all.get(what) ?? new Set()).add(lane))
  for (let lane = 0; lane < 5; lane++)
    for (const rail of [-1, 1])
      for (const nudge of nudges) {
        const ball = shots(seed, step, lane, rail, nudge)
        from(cups, ball.cup, lane)
        for (const id of ball.hits) from(symbols, id, lane)
      }
  const sure = (all: Map<number, Set<number>>) =>
    [...all]
      .filter(([, lanes]) => lanes.size >= need)
      .map(([what]) => what)
      .sort((a, b) => a - b)
  return { symbols: sure(symbols), cups: sure(cups) }
}

export interface Vault extends Stop {
  stop: number
  /** The board. A vault dealt again after an alarm gets another. */
  seed: number
  /** The heist's house rules: the contract if it has one, its marks and the kit. */
  twist: Twist
}
/** One vault as dealt. A second or third deal of the same stop is a board not
 * yet seen there: the next of the six deflector schedules, in a shuffled order.
 * Each drop's marks are drawn evenly from what that drop can be sure to reach. */
export function deal(
  seed: number,
  tier: number,
  stop: number,
  attempt: number,
  kit: string[],
  shots: Shoot = shoot,
): Vault {
  const at = tour(seed, tier)[stop]
  const schedule = shuffled(seed, 'schedule', stop, 6)[attempt % 6]
  // The one remainder of 30 that is this location and this schedule.
  const board = draw(seed, 'vault', stop, attempt, 143165576) * 30 + ((6 * at.venue + 25 * schedule) % 30)
  const marks = Array.from({ length: setupDrops(at.contract ?? null) }, (_, step) => {
    const { symbols, cups } = reach(board, step, at.contract, shots)
    if (!symbols.length || !cups.length) throw Error('Nothing to mark on drop ' + (step + 1))
    return [
      symbols[draw(board, 'mark', step, 0, symbols.length)],
      cups[draw(board, 'mark', step, 1, cups.length)],
    ]
  })
  return {
    ...at,
    stop,
    seed: board,
    twist: { ...(at.contract ?? plain), marks, ...(kit.length ? { kit } : {}) },
  }
}

export type Input = Action | { type: 'gadget'; id: string }
/** One finished heist of a job: where, what it scored against what, line by line. */
export interface Entry {
  stop: number
  score: number
  target: number
  lines: [label: string, points: number][]
}
export interface Sheet {
  seed: number
  tier: number
  /** Every input so far. With the seed and the tier it is the whole job. */
  inputs: Input[]
  /** `vault`: a heist is on the table. `offer`: it was cracked and a gadget
   * is owed. `done`: all five are cracked. `off`: the third alarm ended it. */
  state: 'vault' | 'offer' | 'done' | 'off'
  /** The vault on the table or just cracked, and how often it has been dealt again. */
  stop: number
  attempt: number
  alarms: number
  kit: string[]
  /** Every heist finished, cracked or not, in the order played. */
  log: Entry[]
  /** Inputs of the heist on the table: the tail of `inputs`. */
  actions: Action[]
}
export const cracked = (e: Entry) => e.score >= e.target
/** Points from the vaults cracked so far. A missed deal adds nothing. */
export const take = (s: Sheet) => s.log.filter(cracked).reduce((n, e) => n + e.score, 0)

export function open(seed: number, tier: number): Sheet {
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff || !tiers[tier]) throw Error('Invalid job')
  return {
    seed,
    tier,
    inputs: [],
    state: 'vault',
    stop: 0,
    attempt: 0,
    alarms: 0,
    kit: [],
    log: [],
    actions: [],
  }
}
// Dealing reads 120 shots, and the same vault is asked for after every input.
let dealt: [key: string, vault: Vault] | undefined
/** The vault on the table. */
export function vault(s: Sheet, shots: Shoot = shoot): Vault {
  const key = [s.seed, s.tier, s.stop, s.attempt, ...s.kit].join()
  if (dealt?.[0] !== key) dealt = [key, deal(s.seed, s.tier, s.stop, s.attempt, s.kit, shots)]
  return dealt[1]
}
/** The heist on the table, rebuilt from its inputs. */
export function heist(s: Sheet, shots: Shoot = shoot): Game {
  const v = vault(s, shots)
  return s.actions.reduce(advance, start(v.seed, undefined, v.twist))
}
function ledger(g: Game) {
  const sums = new Map<string, number>()
  for (const e of g.events) sums.set(e.label, (sums.get(e.label) ?? 0) + e.points)
  return [...sums]
}
/** The heist on the table as played so far: every input of it, not only the
 * newest, because a nudge rewrites the drop it lands on. A finished heist
 * settles its vault: cracked at the target, an alarm and another deal below it. */
export function act(s: Sheet, actions: Action[], shots: Shoot = shoot): Sheet {
  if (s.state !== 'vault') throw Error('No vault is open')
  const v = vault(s, shots)
  return settle(s, actions.reduce(advance, start(v.seed, undefined, v.twist)), shots)
}
/** The same, for a host that has just played the heist through the rules
 * itself: it hands over the game it holds, and no shot is worked out twice. */
export function settle(s: Sheet, g: Game, shots: Shoot = shoot): Sheet {
  if (s.state !== 'vault') throw Error('No vault is open')
  const v = vault(s, shots)
  if (g.seed !== v.seed) throw Error('Not the vault on the table')
  const actions = g.actions
  const inputs = [...s.inputs.slice(0, s.inputs.length - s.actions.length), ...actions]
  if (g.phase !== 'done') return { ...s, inputs, actions: [...actions] }
  const entry = { stop: s.stop, score: g.setup + g.bonus, target: v.target, lines: ledger(g) }
  const next = { ...s, inputs, actions: [], log: [...s.log, entry] }
  if (cracked(entry)) return { ...next, state: s.stop === stops - 1 ? 'done' : 'offer' }
  return s.alarms + 1 === alarms
    ? { ...next, alarms: alarms, state: 'off' }
    : { ...next, alarms: s.alarms + 1, attempt: s.attempt + 1 }
}
/** The cards on offer after a cracked vault, drawn evenly from the gadgets not yet in the kit. */
export function offer(s: Sheet): string[] {
  const rest = gadgets.map((g) => g.id).filter((id) => !s.kit.includes(id))
  return shuffled(s.seed, 'offer', s.stop, rest.length)
    .slice(0, offered)
    .map((i) => rest[i])
}
/** Take one offered gadget and move on to the next vault. */
export function pick(s: Sheet, id: string): Sheet {
  if (s.state !== 'offer' || !offer(s).includes(id)) throw Error('Not on offer')
  return {
    ...s,
    inputs: [...s.inputs, { type: 'gadget', id }],
    state: 'vault',
    stop: s.stop + 1,
    attempt: 0,
    kit: [...s.kit, id],
  }
}
/** The whole job again from its seed, its tier and what the player did. */
export function replay(seed: number, tier: number, inputs: Input[], shots: Shoot = shoot): Sheet {
  return inputs.reduce(
    (s, input) => (input.type === 'gadget' ? pick(s, input.id) : act(s, [...s.actions, input], shots)),
    open(seed, tier),
  )
}

/** What a gadget would have added to a heist exactly as it was played: its
 * card, read against every setup drop. An offer can print it as a plain fact. */
export function wouldPay(v: Vault, actions: Action[], id: string) {
  const card = gadget(id)!
  let g = start(v.seed, undefined, v.twist),
    sum = 0
  for (const a of actions) {
    const before = g
    g = advance(g, a)
    if (before.phase !== 'setup') continue
    // Trick points as the rules paid them on this drop, a twist's price included.
    const tricks = g.events.filter((e) => e.action === before.actions.length && e.label === 'Trick shots')
    sum += card.pay * card.times(read(before, g, tricks.length ? tricks[0].points : 0))
  }
  return sum
}

/** The first drop that pays the most on a vault, for a tip that has to be true.
 * Of drops that pay the same, the first in chute order without a nudge. */
export function tip(v: Vault) {
  const g = start(v.seed, undefined, v.twist)
  let best = { lane: 0, rail: -1, nudge: 0, points: -1 }
  for (const nudge of [0, -1, 1])
    for (let lane = 0; lane < 5; lane++)
      for (const rail of [-1, 1]) {
        if (!allows(g, lane, nudge)) continue
        const points = advance(g, { type: 'drop', lane, rail, nudge }).setup
        if (points > best.points) best = { lane, rail, nudge, points }
      }
  return best
}

const whole = (n: unknown, low: number, high: number) =>
  Number.isInteger(n) && (n as number) >= low && (n as number) <= high
/** A ledger line is printed into the page, so one that could be markup is refused. */
const line = (l: unknown) =>
  Array.isArray(l) &&
  l.length === 2 &&
  typeof l[0] === 'string' &&
  /^[^<>&"\p{C}]{1,40}$/u.test(l[0]) &&
  whole(l[1], -1e6, 1e6)
/** A saved job, or nothing if it is not one. The vaults behind it are taken as
 * written and the heist on the table is played again from its inputs, so what
 * comes back is exactly where it was left. */
export function restore(saved: unknown, shots: Shoot = shoot): Sheet | undefined {
  try {
    const s = saved as Sheet
    const ok =
      whole(s.seed, 0, 0xffffffff) &&
      whole(s.tier, 0, tiers.length - 1) &&
      ['vault', 'offer', 'done', 'off'].includes(s.state) &&
      whole(s.stop, 0, stops - 1) &&
      whole(s.attempt, 0, alarms - 1) &&
      whole(s.alarms, 0, alarms) &&
      Array.isArray(s.kit) &&
      s.kit.length <= kitSize &&
      new Set(s.kit).size === s.kit.length &&
      s.kit.every((id) => typeof id === 'string' && gadget(id)) &&
      // One gadget for every vault behind, and the third alarm is the end.
      s.kit.length === s.stop &&
      (s.state !== 'offer' || s.stop < stops - 1) &&
      (s.state !== 'done' || s.stop === stops - 1) &&
      (s.state === 'off') === (s.alarms === alarms) &&
      s.attempt <= s.alarms &&
      Array.isArray(s.inputs) &&
      Array.isArray(s.actions) &&
      Array.isArray(s.log) &&
      s.log.length <= stops + alarms &&
      s.log.every(
        (e) =>
          whole(e.stop, 0, stops - 1) &&
          whole(e.score, 0, 1e6) &&
          whole(e.target, 0, 1e6) &&
          Array.isArray(e.lines) &&
          e.lines.every(line),
      )
    if (!ok) return
    const { seed, tier, inputs, state, stop, attempt, alarms: tripped, kit, log, actions } = s
    const clean: Sheet = { seed, tier, inputs, state, stop, attempt, alarms: tripped, kit, log, actions }
    if (state === 'vault' ? heist(clean, shots).phase === 'done' : actions.length) return
    return clean
  } catch {
    return
  }
}
