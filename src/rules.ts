import { drive } from './games/chase'
import { shoot, type Path } from './physics'
import { unlocked, titles, type Mode } from './games/setup'
import { settle } from './games/getaway'
import { spin, tumble,type Cascade } from './games/reels'
import { safePoints, tray } from './games/dynamite'
import { respin } from './games/diamond'
import { wedges, wheel } from './games/wheel'

export { unlocked, titles, wedges, type Mode }

export type Action =
  | { type: 'drop'; lane: number; rail: number; nudge?:number }
 | { type:'chase' } | { type:'steer'; lane:number }
  | { type: 'choose'; mode: Mode }
  | { type: 'quiet' }
  | { type: 'volley'; wide: boolean; rail: number; gold?: number }
  | { type: 'spin'; hold?: number }
  | { type: 'pick'; index: number }
  | { type: 'respin' }
  | { type: 'wheel' }

export type Phase =
  'setup' | 'doors' | 'getaway' | 'quiet' | 'reels' | 'dynamite' | 'diamond' | 'wheel' | 'gold' | 'done' | 'chase'

export interface Game {
  seed: number
  practice: boolean
  phase: Phase
  mode: Mode | null
  setup: number
  bonus: number
  actions: Action[]
  events: { id: number; action: number; label: string; points: number }[]
  step: number
  tags: number[]
  hits: number[]
  paths: Path[]
  gold: number
  reels: string[][]
  lines: number[]
  stages:Cascade[]
  spins: number
  extra: boolean
  picks: number[]
  safes: number[]
  diamonds: number[]
  respins: number
  left: number
  route:number[]
  turbo:boolean
  wedge: number
}

function legal(ok: boolean): asserts ok {
  if (!ok) throw new Error('Invalid heist action')
}

function enter(game: Game, mode: Mode) {
  game.mode = mode
  game.phase = mode === 'motherlode' ? 'reels' : mode
  game.step = 7
}

export function start(seed: number, practice?: Mode): Game {
  legal(Number.isInteger(seed) && seed >= 0 && seed <= 0xffffffff)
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
    lines: [],
    stages:[],
    spins: 0,
    extra: false,
    picks: [],
    safes: Array(9).fill(0),
    diamonds: [0, 0, 0, 0, 40, 0, 0, 0, 0],
    respins: 0,
    left: 3,
    route:[],turbo:false,
    wedge: -1,
  }
  if (practice) {
    legal(Object.hasOwn(titles, practice))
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
  function award(label: string, points: number) {
    if (!points) return
    g.events.push({ id: g.events.length, action: before.actions.length, label, points })
    if (phase === 'setup') g.setup += points
    else g.bonus += points
  }
  switch (a.type) {
    case 'choose':
      legal(phase === 'doors' && unlocked(g.tags).includes(a.mode))
      enter(g, a.mode)
      break
    case 'chase':
      legal(phase==='getaway')
      g.phase='chase'
      break
    case 'steer': {
      legal(phase==='chase' && Number.isInteger(a.lane) && a.lane>=0 && a.lane<3)
      const leg=drive(seed,g.route,a.lane,g.turbo)
      g.route=[...g.route,a.lane]
      g.turbo=leg.turbo
      award('Pursuit · turn '+g.route.length,leg.points)
      if(g.route.length===3)g.phase='done'
      break
    }
    case 'quiet':
      legal(phase === 'getaway')
      g.step = 4
      g.phase = 'quiet'
      break
    case 'drop':
    case 'volley': {
      legal(a.rail === -1 || a.rail === 1)
      if (a.type === 'drop') {
        legal(phase === 'setup' || phase === 'quiet')
        const nudge=a.nudge??0
        legal(nudge===0 || (phase==='setup' && (nudge===-1 || nudge===1)))
        g.paths = [shoot(seed, step, a.lane, a.rail, nudge)]
      } else {
        legal((phase === 'gold' || phase === 'getaway') && typeof a.wide === 'boolean')
        const gold = a.gold ?? -1
        legal(phase === 'gold' ? Number.isInteger(gold) && gold >= 0 && gold < 7 : gold === -1)
        g.gold = gold
        g.paths = (a.wide ? [0, 2, 4] : [1, 2, 3]).map((lane) => shoot(seed, step, lane, a.rail))
      }
      const route = phase === 'setup' || phase === 'quiet' ? phase : 'volley'
      const s = settle(g.paths, route, g.tags, g.hits, g.gold)
      award(phase === 'setup' ? 'Tags' : 'Locks', s.pins)
      award(g.paths.length === 1 ? 'Cup' : 'Cups', s.pockets-s.tricks);award('Trick shots',s.tricks)
      award(phase === 'quiet' ? 'Matching set' : 'All three symbols', s.objective)
      award('Golden cup', s.gilded)
      if (phase === 'setup') {
        g.tags = s.hits
        g.step++
        if (g.step === 4) g.phase = 'doors'
      } else {
        g.hits = s.hits
        if (phase !== 'quiet' || ++g.step === 7) g.phase = 'done'
      }
      break
    }
    case 'spin': {
      legal(phase === 'reels' && mode !== null)
      const hold = a.hold ?? -1
      legal(
        hold === -1 || (mode === 'reels' && g.spins > 0 && Number.isInteger(hold) && hold >= 0 && hold < 5),
      )
      const result = spin(seed, mode, g.spins, g.reels, hold)
      g.stages=tumble(seed,mode,g.spins,result.reels)
      const final=g.stages.at(-1)!
      g.reels=final.grid
      g.lines=final.lines
      g.spins++
      for(const [i,stage] of g.stages.entries()) {
        award(i?'Cascade '+i:'Reels · spin '+g.spins,stage.lines.reduce((sum,n)=>sum+n,0))
      }
      if (mode === 'motherlode') {
        g.phase = 'gold'
        g.step = 8
      } else if (mode === 'wheel') g.phase = 'done'
      else {
        g.extra ||= g.stages.some(stage=>stage.lines.some(p=>p===160||p===320))
        if (g.spins >= (g.extra ? 4 : 3)) g.phase = 'done'
      }
      break
    }
    case 'pick':
      legal(phase === 'dynamite' && mode !== null && Number.isInteger(a.index) && g.safes[a.index] === 0)
      g.safes = g.safes.slice()
      g.safes[a.index] = tray(seed, mode)[a.index]
      g.picks = [...g.picks, a.index]
      if (g.picks.length === (mode === 'wheel' ? 2 : 3)) {
        award(g.safes.includes(2) ? 'Safes ×2' : 'Safes', safePoints(g.safes))
        g.phase = 'done'
      }
      break
    case 'respin': {
      legal(phase === 'diamond')
      const result = respin(seed, g.respins, g.left, g.diamonds)
      g.diamonds = result.diamonds
      g.left = result.remaining
      g.respins++
      if (result.done) {
        award(g.diamonds.every(Boolean) ? 'Full diamond tray' : 'Diamond tray', result.points)
        g.phase = 'done'
      }
      break
    }
    case 'wheel': {
      legal(phase === 'wheel')
      const result = wheel(seed)
      g.wedge = result.wedge
      g.phase = result.phase
      award('Wheel · ' + wedges[g.wedge], result.points)
      break
    }
    default:
      throw new Error('Unknown heist action')
  }
  return g
}
