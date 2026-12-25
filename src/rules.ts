import type { Path } from './physics'
import { shoot, type Physics } from './shot'
import { unlocked, titles, motherlodeTags, type Mode } from './games/setup'
import { settle } from './games/getaway'
import { spin, tumble, lamps, freeSpins, type Cascade } from './games/reels'
import * as dynamite from './games/dynamite'
import * as diamond from './games/diamond'
import * as chase from './games/chase'
import { rings, wheel } from './games/wheel'
import { goldPaid } from './games/gild'
import { helpText, type Help } from './games/help'
import {
  allows,
  checkTwist,
  jobMet,
  openDoors,
  reprice,
  scaled,
  setupDrops,
  unpaid,
  type Twist,
} from './games/twist'
import { extras } from './games/kit'

export { unlocked, titles, motherlodeTags, helpText, type Mode, type Help, type Twist, type Physics }

export type Action =
  | { type: 'drop'; lane: number; rail: number; nudge?: number }
  | { type: 'choose'; mode: Mode }
  | { type: 'quiet' }
  | { type: 'chase' }
  | { type: 'steer'; lane: number }
  // `gold` is optional legacy input. The gilded cup comes from the pour.
  | { type: 'volley'; wide: boolean; rail: number; gold?: number }
  | { type: 'spin'; hold?: number }
  | { type: 'pick'; index: number }
  | { type: 'tunnel'; room: number }
  | { type: 'upgrade'; tool: number }
  | { type: 'respin' }
  | { type: 'wheel' }
  | { type: 'gild'; cup: number }

export type Phase =
  | 'setup'
  | 'doors'
  | 'getaway'
  | 'quiet'
  | 'chase'
  | 'reels'
  | 'dynamite'
  | 'diamond'
  | 'wheel'
  | 'gild'
  | 'gold'
  | 'done'

export interface Game {
  seed: number
  practice: boolean
  phase: Phase
  mode: Mode | null
  setup: number
  bonus: number
  actions: Action[]
  events: { id: number; action: number; label: string; points: number }[]
  /** Column of the physics schedule for the next pegboard shot. */
  step: number
  tags: number[]
  hits: number[]
  paths: Path[]
  /** Gilded cup, or -1 before the pour. */
  gold: number
  reels: string[][]
  /** Every step of the latest spin, first drop to last cascade. */
  stages: Cascade[]
  spins: number
  /** Free spins earned from cascade lamps. */
  extra: number
  lamps: number
  /** Front hall safes. 0 is sealed, 1 a keg, 2 the detonator, else points. */
  safes: number[]
  /** Safes in the chosen room, same encoding. */
  chamber: number[]
  /** Index into dynamite.tunnels, or -1 in the front hall. */
  tunnel: number
  /** Charges used in the current room. */
  picks: number[]
  tray: diamond.Tray
  /** Tools on offer. The player must take one before the next respin. */
  offer: number[]
  chase: chase.Chase
  /** Wedge landed on each ring, outer first. */
  rings: number[]
  /** This heist's house rules, or null for the game as printed. */
  twist: Twist | null
  /** Setup so far: nudges spent, chutes used, the cup each launched ball found. */
  nudged: number
  chutes: number[]
  landed: number[]
  /** Set only on a heist that leaves the printed physics. Every shot asks for it. */
  physics?: Physics
}

/** A move the rules turn down. Any other error is a fault, and no fault of the player's. */
export class Illegal extends Error {}
function legal(ok: boolean, why = 'Invalid heist action'): asserts ok {
  if (!ok) throw new Illegal(why)
}
const within = (n: unknown, size: number): n is number =>
  Number.isInteger(n) && Number(n) >= 0 && Number(n) < size

/** Phases drawn on the pegboard. Every other playable phase is a room. */
const board: Phase[] = ['setup', 'quiet', 'getaway', 'gold']
export const physical = (g: Pick<Game, 'phase'>) => board.includes(g.phase)

/** The one source of launched chutes. The golden volley fires all five. */
export function volleyLanes(phase: Phase, wide: boolean): number[] {
  if (phase === 'gold') return [0, 1, 2, 3, 4]
  if (phase === 'getaway') return wide ? [0, 2, 4] : [1, 2, 3]
  return []
}

/** Charges left in whichever dynamite room the player is standing in. */
export function charges(g: Pick<Game, 'mode' | 'tunnel' | 'picks'>) {
  const total =
    g.tunnel >= 0
      ? dynamite.tunnels[g.tunnel].charges
      : g.mode === 'wheel'
        ? dynamite.wheelCharges
        : dynamite.hallCharges
  return total - g.picks.length
}
/** The wall is down and the player must choose a room. */
export const atTunnels = (g: Game) => g.phase === 'dynamite' && g.tunnel < 0 && charges(g) === 0

function enter(game: Game, mode: Mode) {
  game.mode = mode
  game.phase = mode === 'motherlode' ? 'reels' : mode
  game.step = 7
  if (mode === 'diamond') game.offer = diamond.offers(game.tray)
}

export function start(seed: number, practice?: Mode, twist?: Twist | null, physics?: Physics | null): Game {
  legal(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff)
  legal(physics === undefined || physics === null || physics === 'save', 'Unknown physics')
  const g: Game = {
    seed,
    practice: !!practice,
    phase: 'setup',
    mode: null,
    setup: 0,
    bonus: 0,
    actions: [],
    events: [],
    step: 0,
    tags: [],
    hits: [],
    paths: [],
    gold: -1,
    reels: [],
    stages: [],
    spins: 0,
    extra: 0,
    lamps: 0,
    safes: Array(9).fill(0),
    chamber: Array(6).fill(0),
    tunnel: -1,
    picks: [],
    tray: diamond.emptyTray(),
    offer: [],
    chase: { route: [], turbo: false, gap: chase.startGap },
    rings: [],
    // The game keeps its own checked copy, so nothing outside can bend the rules mid-heist.
    twist: twist === undefined || twist === null ? null : checkTwist(twist),
    nudged: 0,
    chutes: [],
    landed: [],
  }
  // The printed game carries no such field, so its checkpoints are what they always were.
  if (physics) {
    // A picture is dealt and its odds are worked out on the printed drop, for a whole crew at once.
    legal(!unpaid(g.twist))
    g.physics = physics
    // Nothing can stand in for other physics. Ask for a shot now, so a server
    // that only looks shots up turns the heist away at the door.
    shoot(seed, 0, 0, 1, 0, physics)
  }
  g.step = g.twist?.look ?? 0
  if (practice) {
    legal(Object.hasOwn(titles, practice) && !g.twist?.shut?.includes(practice))
    g.tags = [0, 1, 3, 5, 7]
    enter(g, practice)
  }
  return g
}

/** One input produces one immutable checkpoint. Animated reveals and replays
 * read checkpoints, never dispatch a second settlement. */
export function advance(before: Game, a: Action): Game {
  const { phase, mode, seed, step } = before
  const g: Game = { ...before, paths: [], actions: [...before.actions, { ...a }], events: [...before.events] }
  function award(label: string, points: number, asIs = false) {
    // A twist can boost or dock everything a bonus game pays.
    if (g.twist && phase !== 'setup' && !asIs) points = scaled(g.twist, mode, points)
    if (!points) return
    g.events.push({ id: g.events.length, action: before.actions.length, label, points })
    if (phase === 'setup') g.setup += points
    else g.bonus += points
  }
  switch (a.type) {
    case 'choose':
      legal(phase === 'doors' && openDoors(g.tags, g.twist).includes(a.mode))
      enter(g, a.mode)
      break
    case 'quiet':
      legal(phase === 'getaway')
      g.step = 4
      g.phase = 'quiet'
      break
    case 'chase':
      legal(phase === 'getaway')
      g.phase = 'chase'
      break
    case 'steer': {
      legal(phase === 'chase' && within(a.lane, 3))
      const leg = chase.drive(seed, before.chase, a.lane)
      g.chase = leg.state
      award(leg.boosted ? 'Pursuit · Turbo' : 'Pursuit · ' + leg.road.name, leg.points)
      award('Clean escape', leg.escape)
      if (leg.done) g.phase = 'done'
      break
    }
    case 'drop':
    case 'volley': {
      legal(a.rail === -1 || a.rail === 1)
      if (a.type === 'drop') {
        legal(phase === 'setup' || phase === 'quiet')
        const nudge = a.nudge ?? 0
        legal(nudge === 0 || (phase === 'setup' && (nudge === -1 || nudge === 1)))
        if (phase === 'setup') {
          legal(allows(g, a.lane, nudge, a.rail))
          g.nudged += nudge ? 1 : 0
          g.chutes = [...g.chutes, a.lane]
        }
        g.paths = [shoot(seed, step, a.lane, a.rail, nudge, g.physics)]
      } else {
        legal((phase === 'gold' || phase === 'getaway') && typeof a.wide === 'boolean')
        legal([undefined, -1, g.gold].includes(a.gold))
        g.paths = volleyLanes(phase, a.wide).map((lane) => shoot(seed, step, lane, a.rail, 0, g.physics))
      }
      const route = phase === 'setup' || phase === 'quiet' ? phase : 'volley'
      let s = settle(g.paths, route, g.tags, g.hits)
      if (g.twist) s = reprice(g.twist, s, g.paths, phase === 'setup' ? g.tags : null)
      award(phase === 'setup' ? 'Tags' : 'Locks', s.pins)
      award(g.paths.length === 1 ? 'Cup' : 'Cups', s.pockets - s.tricks)
      award('Trick shots', s.tricks)
      award(phase === 'quiet' ? 'Matching set' : 'All three symbols', s.objective)
      if (phase === 'gold') {
        award(
          'Golden cup',
          goldPaid(
            g.paths.map((p) => p.cup),
            g.gold,
          ),
        )
      }
      if (phase === 'setup') {
        g.tags = s.hits
        g.landed = [...g.landed, g.paths[0].cup]
        // Marks and gadgets, each on its own line of the ledger.
        for (const [label, points] of extras(before, g)) award(label, points)
        const job = g.twist?.job
        const done = !!job && jobMet(job, g)
        if (done && !jobMet(job, before)) award('Job done', job.pay ?? 0)
        g.step++
        const look = g.twist?.look !== undefined
        const picture = job?.kind === 'picture'
        // Nothing comes after a look round or a picture, and a picture that is whole ends
        // the heist with drops to spare. A look always has both of its drops.
        if (g.step === setupDrops(g.twist) || (picture && done && !look))
          g.phase = picture || look ? 'done' : 'doors'
      } else {
        g.hits = s.hits
        if (phase !== 'quiet' || ++g.step === 7) g.phase = 'done'
      }
      break
    }
    case 'spin': {
      legal(phase === 'reels' && mode !== null)
      const hold = a.hold ?? -1
      legal(hold === -1 || (mode === 'reels' && g.spins > 0 && within(hold, 5)))
      g.stages = tumble(seed, mode, g.spins, spin(seed, mode, g.spins, g.reels, hold))
      g.reels = g.stages.at(-1)!.grid
      g.spins++
      for (const [i, stage] of g.stages.entries()) {
        award(
          i ? 'Cascade ×' + stage.mult : 'Reels · spin ' + g.spins,
          stage.lines.reduce((sum, n) => sum + n, 0),
        )
      }
      if (mode === 'motherlode') g.phase = 'gild'
      else if (mode === 'wheel') g.phase = 'done'
      else {
        Object.assign(g, lamps(g.lamps, g.extra, g.stages.length - 1))
        if (g.spins >= freeSpins + g.extra) g.phase = 'done'
      }
      break
    }
    case 'pick': {
      legal(phase === 'dynamite' && mode !== null && charges(g) > 0)
      const hall = g.tunnel < 0
      const tiles = hall ? dynamite.tray(seed, mode) : dynamite.chamber(seed, g.tunnel)
      const sealed = hall ? g.safes : g.chamber
      legal(within(a.index, sealed.length) && sealed[a.index] === 0)
      const blown = hall
        ? dynamite.blastHall(tiles, sealed, a.index)
        : dynamite.blastRoom(seed, g.tunnel, a.index)
      const opened = sealed.map((v, i) => (blown.includes(i) ? tiles[i] : v))
      if (hall) g.safes = opened
      else g.chamber = opened
      g.picks = [...g.picks, a.index]
      const room = hall ? 'Front hall' : dynamite.tunnels[g.tunnel].name
      award(
        tiles[a.index] === dynamite.detonator ? 'Detonator ×' + dynamite.boom : room,
        dynamite.haul(g.safes, g.chamber) - dynamite.haul(before.safes, before.chamber),
      )
      if (!charges(g) && (!hall || mode === 'wheel')) g.phase = 'done'
      break
    }
    case 'tunnel':
      legal(atTunnels(before) && within(a.room, dynamite.tunnels.length))
      g.tunnel = a.room
      g.picks = []
      break
    case 'upgrade':
      legal(phase === 'diamond' && g.offer.includes(a.tool))
      g.tray = diamond.upgrade(g.tray, a.tool)
      g.offer = diamond.offers(g.tray)
      break
    case 'respin': {
      legal(phase === 'diamond' && !g.offer.length)
      const result = diamond.respin(seed, g.tray)
      g.tray = result.tray
      if (result.done) {
        award('Diamond tray', result.points - result.bonus)
        award('Full tray', result.bonus)
        g.phase = 'done'
      } else g.offer = diamond.offers(g.tray)
      break
    }
    case 'wheel': {
      legal(phase === 'wheel' && g.rings.length < rings.length)
      const result = wheel(seed, g.rings.length, g.bonus)
      g.rings = [...g.rings, result.index]
      g.phase = result.phase
      // A multiplying wedge works on a pot that is already at this door's rate.
      award('Wheel · ' + result.wedge.label, result.points, result.wedge.times > 1)
      break
    }
    case 'gild':
      legal(phase === 'gild' && within(a.cup, 7))
      g.gold = a.cup
      g.phase = 'gold'
      g.step = 8
      break
    default:
      throw new Illegal('Unknown heist action')
  }
  return g
}
