// What the chalk on the glass says about a lock, and a player's own pencil on
// top of it. Nothing here picks, sorts or adds up: which line to follow is the
// whole of the game, and it is the player's.
import type { Chalk } from '../league'
import { allows, nudgesLeft } from '../games/twist'
import type { Game } from '../rules'

/** At most one line pencilled in for each of the four balls. */
export type Plan = (Chalk | undefined)[]
export const word = (l: Pick<Chalk, 'ball' | 'lane' | 'rail' | 'nudge'>) =>
  [l.ball, l.lane, l.rail, l.nudge].join('/')
export const wanted = (g: Pick<Game, 'twist'>) => (g.twist?.job?.kind === 'picture' ? g.twist.job.want : [])

/** Two lines the house would not let one player follow in one run. */
function clash(g: Game, a: Chalk, b: Chalk) {
  if (g.twist?.once && a.lane === b.lane) return true
  return !!a.nudge && !!b.nudge && nudgesLeft(g) < 2
}
/** Whether a line can still be followed after the balls thrown so far. */
export const open = (g: Game, l: Chalk) => l.ball >= g.step && allows(g, l.lane, l.nudge, l.rail)
/** Pencils a line in for its ball, or rubs it out if it was there. Whatever it
 * makes impossible for another ball is rubbed out with it. */
export function pencil(g: Game, plan: Plan, l: Chalk): Plan {
  const on = plan[l.ball]
  if (on && word(on) === word(l)) return plan.map((k) => (k === on ? undefined : k))
  return Array.from({ length: 4 }, (_, ball) => {
    const k = plan[ball]
    return ball === l.ball ? l : k && clash(g, k, l) ? undefined : k
  })
}
/** The plan as far as it can still be followed. */
export const live = (g: Game, plan: Plan): Plan => plan.map((l) => (l && open(g, l) ? l : undefined))

/** One of the nine places on the lock plate. */
export interface Cell {
  id: number
  want: boolean
  /** `lit` for good, in `pencil` if the plan is followed, `seen` where some chalk
   * lights it, `blank` where nobody has found it yet. */
  state: 'lit' | 'pencil' | 'seen' | 'blank'
  /** The balls that light it: the plan's, or every one with chalk that does. */
  balls: number[]
}
/** The plate, by symbol. A symbol still missing says on which of the balls left
 * somebody has lit it. */
export function plate(g: Game, lines: Chalk[], plan: Plan): Cell[] {
  const want = wanted(g)
  const drawn = live(g, plan)
  return Array.from({ length: 9 }, (_, id) => {
    const by = (list: (Chalk | undefined)[]) => [
      ...new Set(list.flatMap((l) => (l?.lit.includes(id) ? [l.ball] : []))),
    ]
    const pencilled = by(drawn)
    const seen = by(lines.filter((l) => open(g, l))).sort()
    const [state, balls]: [Cell['state'], number[]] = g.tags.includes(id)
      ? ['lit', []]
      : pencilled.length
        ? ['pencil', pencilled.slice(0, 1)]
        : seen.length
          ? ['seen', seen]
          : ['blank', []]
    return { id, want: want.includes(id), state, balls }
  })
}
