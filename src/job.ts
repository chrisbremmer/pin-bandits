// The Job: five vaults, one at each location, cracked in a row with a kit that
// grows by a gadget a vault. Everything follows from the job's seed, its tier
// and the player's inputs, so a job can be replayed here and, one day, checked
// by a server. Nothing in this file touches the page, the bank or a clock.
import { advance, start, type Action, type Game } from './rules'
import { version } from './challenge'
import { draw } from './games/setup'
import { worth } from './games/diamond'
import { gadget, gadgets, kitSize, read } from './games/kit'
import { allows, nudgesLeft, scaled, setupDrops, twistById, type Twist } from './games/twist'
import { shoot, type Physics, type Shoot } from './shot'

/** Raise the number whenever a saved job would come back as another one: new
 * targets, contracts, gadgets or deals. An older job is then put away whole. */
export const edition = version + '-job2'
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
    targets: [850, 1000, 1150, 1300, 1450],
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
/** What the Getaway pays on a job, in percent. It is always open and cannot be
 * failed, so at the full rate it was a gift in front of every target and beat
 * most doors a player had worked to open. See `npm run doors`. */
export const getaway = 50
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
  const plan: Stop[] = order.map((venue, i) => {
    const id = i === 2 ? contracts[rules[0]] : i === 4 ? contracts[rules[1]] : ''
    // To the nearest 50, like every other figure on the sheet.
    const target =
      Math.round((tiers[tier].targets[i] * (100 + pitch[venue])) / 5000 + (lean[id] ?? 0) / 50) * 50
    return id ? { venue, target, contract: twistById(id)! } : { venue, target }
  })
  // A location and a contract can leave a stop asking less than one before it. Never the last.
  const last = plan[stops - 1]
  last.target = Math.max(last.target, 50 + Math.max(...plan.slice(0, -1).map((at) => at.target)))
  return plan
}

/** What some legal shot is sure to reach on a setup drop, whatever was played
 * before it, though every nudge may be spent by then. */
export function reach(seed: number, step: number, contract?: Twist, shots: Shoot = shoot, physics?: Physics) {
  // The rules know how many nudges a vault has, and a vault always has marks.
  const twist = { ...(contract ?? plain), marks: [] }
  const nudges = nudgesLeft({ twist, nudged: step, physics }) > 0 ? [0, 1, -1] : [0]
  const cups = new Set<number>(),
    symbols = new Set<number>()
  for (let lane = 0; lane < 5; lane++)
    for (const rail of [-1, 1])
      for (const nudge of nudges) {
        const ball = shots(seed, step, lane, rail, nudge, physics)
        cups.add(ball.cup)
        for (const id of ball.hits) symbols.add(id)
      }
  const inOrder = (all: Set<number>) => [...all].sort((a, b) => a - b)
  return { symbols: inOrder(symbols), cups: inOrder(cups) }
}

export interface Vault extends Stop {
  stop: number
  /** The board. A vault dealt again after an alarm gets another. */
  seed: number
  /** The heist's house rules: the contract if it has one, its marks and the kit. */
  twist: Twist
  /** The physics it was dealt for, if not the printed ones. Its marks hold on no other. */
  physics?: Physics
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
  physics?: Physics,
): Vault {
  const at = tour(seed, tier)[stop]
  const schedule = shuffled(seed, 'schedule', stop, 6)[attempt % 6]
  // The one remainder of 30 that is this location and this schedule.
  const board = draw(seed, 'vault', stop, attempt, 143165576) * 30 + ((6 * at.venue + 25 * schedule) % 30)
  const marks = Array.from({ length: setupDrops(at.contract ?? null) }, (_, step) => {
    const { symbols, cups } = reach(board, step, at.contract, shots, physics)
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
    twist: { ...(at.contract ?? plain), getaway, marks, ...(kit.length ? { kit } : {}) },
    ...(physics && { physics }),
  }
}

export type Input =
  | Action
  | { type: 'gadget'; id: string }
  /** The target has fallen, and the player takes it and goes. */
  | { type: 'go' }
  /** The vault is lost, and the player calls it off. */
  | { type: 'quit' }
/** One finished heist of a job: where, what it scored against what, line by line. */
export interface Entry {
  stop: number
  score: number
  target: number
  lines: [label: string, points: number][]
}
export interface Sheet {
  /** The edition of the rules it was opened under. */
  edition: string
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
    edition,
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
  return s.actions.reduce(advance, start(v.seed, undefined, v.twist, v.physics))
}
/** What a diamond tray holds before it is banked. Nothing ever leaves a tray. */
const tray = (g: Game) => (g.phase === 'diamond' ? scaled(g.twist, g.mode, worth(g.tray)) : 0)
/** Points nothing can take back any more. The target falls to these alone. */
export const sure = (g: Game) => g.setup + g.bonus + tray(g)
/** Two lines of the rules would say more on this receipt than is so: the job is
 * not done with one contract met, and a vault that held was no clean escape. */
const reads: Record<string, string> = { 'Job done': 'Contract met', 'Clean escape': 'Lead at the escape' }
function ledger(g: Game) {
  const sums = new Map<string, number>()
  for (const e of g.events) {
    const label = reads[e.label] ?? e.label
    sums.set(label, (sums.get(label) ?? 0) + e.points)
  }
  if (tray(g)) sums.set('Diamond tray', tray(g))
  return [...sums]
}
/** The heist on the table as played so far: every input of it, not only the
 * newest, because a nudge rewrites the drop it lands on. A finished heist
 * settles its vault: cracked at the target, an alarm and another deal below it. */
export function act(s: Sheet, actions: Action[], shots: Shoot = shoot): Sheet {
  if (s.state !== 'vault') throw Error('No vault is open')
  const v = vault(s, shots)
  return settle(s, actions.reduce(advance, start(v.seed, undefined, v.twist, v.physics)), shots)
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
  return close(s, v, g, inputs)
}
/** One heist is over: its vault is cracked at the target, and rings an alarm below it. */
function close(s: Sheet, v: Vault, g: Game, inputs: Input[]): Sheet {
  const entry = { stop: s.stop, score: sure(g), target: v.target, lines: ledger(g) }
  const next = { ...s, inputs, actions: [], log: [...s.log, entry] }
  if (cracked(entry)) return { ...next, state: s.stop === stops - 1 ? 'done' : 'offer' }
  return s.alarms + 1 === alarms
    ? { ...next, alarms: alarms, state: 'off' }
    : { ...next, alarms: s.alarms + 1, attempt: s.attempt + 1 }
}
/** From the moment the target falls the player may take what is certain and
 * go. Drops and a room still to come are then left where they are. */
export function go(s: Sheet, shots: Shoot = shoot): Sheet {
  if (s.state !== 'vault') throw Error('No vault is open')
  const v = vault(s, shots),
    g = heist(s, shots)
  if (sure(g) < v.target) throw Error('The target still stands')
  return close(s, v, g, [...s.inputs, { type: 'go' }])
}
/** Call off a vault that is lost. It costs the alarm it would have cost anyway,
 * no more, and only once a ball has been played on it. */
export function quit(s: Sheet, shots: Shoot = shoot): Sheet {
  if (s.state !== 'vault' || !s.actions.length) throw Error('Nothing to call off')
  const v = vault(s, shots),
    g = heist(s, shots)
  if (sure(g) >= v.target) throw Error('The target has fallen')
  return close(s, v, g, [...s.inputs, { type: 'quit' }])
}
/** The cards on offer after a cracked vault. The whole box is shuffled once a
 * job and dealt off the top, so a card passed over does not come back. */
export const offer = (s: Pick<Sheet, 'seed' | 'stop'>) =>
  shuffled(s.seed, 'offer', 0, gadgets.length)
    .slice(s.stop * offered, (s.stop + 1) * offered)
    .map((i) => gadgets[i].id)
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
    (s, input) => {
      switch (input.type) {
        case 'gadget':
          return pick(s, input.id)
        case 'go':
          return go(s, shots)
        case 'quit':
          return quit(s, shots)
        default:
          return act(s, [...s.actions, input], shots)
      }
    },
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
  const g = start(v.seed, undefined, v.twist, v.physics)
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
/** Where a log leaves a job, played through from its first vault, or nothing
 * when its heists do not follow from one another. */
function follow(s: Sheet) {
  const plan = tour(s.seed, s.tier)
  let state: Sheet['state'] = 'vault',
    stop = 0,
    attempt = 0,
    rung = 0
  const on = () => ([state, stop, attempt] = ['vault', stop + 1, 0])
  for (const e of s.log) {
    if (state === 'offer') on()
    if (state !== 'vault' || e.stop !== stop || e.target !== plan[stop].target) return
    if (cracked(e)) state = stop === stops - 1 ? 'done' : 'offer'
    else if (++rung === alarms) state = 'off'
    else attempt++
  }
  // The gadget has been taken, and the next vault has nothing in the log yet.
  if (state === 'offer' && s.state === 'vault') on()
  return { state, stop, attempt, alarms: rung }
}
/** A saved job, or nothing if it is not one. The heists behind it are taken as
 * written, as long as they lead to where it says it stands, and the one on the
 * table is played again from its inputs, so what comes back is exactly where
 * it was left. */
export function restore(saved: unknown, shots: Shoot = shoot): Sheet | undefined {
  try {
    const s = saved as Sheet
    const ok =
      s.edition === edition &&
      whole(s.seed, 0, 0xffffffff) &&
      whole(s.tier, 0, tiers.length - 1) &&
      Array.isArray(s.inputs) &&
      Array.isArray(s.actions) &&
      Array.isArray(s.kit) &&
      Array.isArray(s.log) &&
      s.log.every(
        (e) =>
          whole(e.stop, 0, stops - 1) &&
          whole(e.score, 0, 1e6) &&
          Array.isArray(e.lines) &&
          e.lines.every(line),
      )
    if (!ok) return
    const at = follow(s)
    if (
      !at ||
      at.state !== s.state ||
      at.stop !== s.stop ||
      at.attempt !== s.attempt ||
      at.alarms !== s.alarms ||
      // One gadget for every vault behind, each from the cards that were on offer there.
      s.kit.length !== s.stop ||
      !s.kit.every((id, stop) => offer({ seed: s.seed, stop }).includes(id)) ||
      // The heist on the table is the tail of everything played.
      JSON.stringify(s.inputs.slice(s.inputs.length - s.actions.length)) !== JSON.stringify(s.actions)
    )
      return
    const { seed, tier, inputs, state, stop, attempt, alarms: rung, kit, log, actions } = s
    const clean: Sheet = {
      edition,
      seed,
      tier,
      inputs,
      state,
      stop,
      attempt,
      alarms: rung,
      kit,
      log,
      actions,
    }
    if (state === 'vault' ? heist(clean, shots).phase === 'done' : actions.length) return
    return clean
  } catch {
    return
  }
}
