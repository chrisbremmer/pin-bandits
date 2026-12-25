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
export function clash(g: Game, a: Chalk, b: Chalk) {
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
/** The ball a plan opens the lock on, or 0 where it does not. It is as good as done:
 * the same shot on the same ball always runs the same way, and a ball without a line
 * takes nothing from it, since there are more chutes than balls. */
export function ends(g: Game, plan: Plan) {
  const lit = new Set(g.tags)
  for (const [ball, l] of live(g, plan).entries()) {
    for (const id of l?.lit ?? []) lit.add(id)
    if (ball >= g.step && wanted(g).every((id) => lit.has(id))) return ball + 1
  }
  return 0
}

/** One of the nine places on the lock plate. */
export interface Cell {
  id: number
  want: boolean
  /** `lit` for good, in `pencil` if the plan is followed, `seen` where some chalk
   * lights it, `gone` where that chalk is used up, `blank` where nobody has lit it yet. */
  state: 'lit' | 'pencil' | 'seen' | 'gone' | 'blank'
  /** The balls that light it: the plan's, or every one with chalk that does. */
  balls: number[]
  /** Balls with chalk that does too, but out of reach: the plan as it stands leaves no room
   * for it, or the ball or its chute has gone. */
  taken: number[]
}
/** The plate, by symbol. A symbol still missing says on which of the balls left
 * somebody has lit it, and on which of those the plan has other business. Where none of
 * the balls left will do, it says on which it could be had. */
export function plate(g: Game, lines: Chalk[], plan: Plan): Cell[] {
  const want = wanted(g)
  const drawn = live(g, plan)
  return Array.from({ length: 9 }, (_, id) => {
    const by = (list: (Chalk | undefined)[]) =>
      [...new Set(list.flatMap((l) => (l?.lit.includes(id) ? [l.ball] : [])))].sort()
    const pencilled = by(drawn)
    const seen = by(lines.filter((l) => open(g, l)))
    const gone = by(lines)
    const room = by(
      lines.filter((l) => open(g, l) && !drawn[l.ball] && !drawn.some((k) => k && clash(g, k, l))),
    )
    const [state, balls]: [Cell['state'], number[]] = g.tags.includes(id)
      ? ['lit', []]
      : pencilled.length
        ? ['pencil', pencilled.slice(0, 1)]
        : seen.length
          ? ['seen', room]
          : [gone.length ? 'gone' : 'blank', []]
    const taken =
      state === 'seen' ? seen.filter((ball) => !room.includes(ball)) : state === 'gone' ? gone : []
    return { id, want: want.includes(id), state, balls, taken }
  })
}
