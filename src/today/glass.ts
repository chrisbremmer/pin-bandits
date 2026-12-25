// What the chalk on the glass says about a lock, and a player's own pencil on
// top of it. Which line to follow is the whole of the game, and it is the player's.
// One thing here picks a line: a ball that has none in the plan is aimed by the rule
// that the printed chance goes by, so nobody has to aim to get what a button says.
import type { Chalk, Throw } from '../league'
import { allows, chuteShut, nudgesLeft } from '../games/twist'
import { lazily, lockOf, shotAt, shots } from '../odds'
import type { Game } from '../rules'

/** At most one line pencilled in for each of the four balls. */
export type Plan = (Chalk | undefined)[]
export const word = (l: Pick<Chalk, 'ball' | 'lane' | 'rail' | 'nudge'>) =>
  [l.ball, l.lane, l.rail, l.nudge].join('/')
export const wanted = (g: Pick<Game, 'twist'>) => (g.twist?.job?.kind === 'picture' ? g.twist.job.want : [])
/** Whether ball 1 is this player's own tonight. Whoever goes back for a vault finds chalk
 * on it, and then it is a ball like the others. */
export const yours = (g: Pick<Game, 'twist'>, lines: Chalk[]) => !!g.twist?.own && !lines.some((l) => !l.ball)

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

// ---- Whoever only presses Drop -------------------------------------------------
/** Tonight's lock with this chalk on it, as the odds know it. */
function known(g: Game, lines: Chalk[]) {
  const lock = lockOf(g.seed, g.twist!, lazily(g.seed, g.twist!, lines))
  const glass = [0, 1, 2, 3].map((ball) => lines.filter((l) => l.ball === ball).map(shotAt))
  return { lock, glass }
}
/** Where a run stands, as the odds count it. */
const stands = (g: Game, lock: ReturnType<typeof lockOf>) =>
  g.actions.reduce(
    (at, a, ball) => (a.type === 'drop' ? lock.after(at, ball, shotAt({ ...a, nudge: a.nudge ?? 0 })) : at),
    0,
  )
const places = (plan: Plan) => [0, 1, 2, 3].map((ball) => plan[ball] && shotAt(plan[ball]))
/** Where Drop is set for the ball that is next, and the chalk it goes down there. */
export interface Aim extends Throw {
  line?: Chalk
}
/** Where that is as long as nobody touches it, by the rule in src/odds.ts. `lot` picks one
 * of the shots that nobody has seen, where no chalk helps, and `own` passes the chalk over
 * for a player who has rubbed theirs out. */
export function aimed(g: Game, lines: Chalk[], plan: Plan, lot: (size: number) => number, own = false): Aim {
  const { lock, glass } = known(g, lines)
  const may = lock[own ? 'unseen' : 'button'](stands(g, lock), g.step, glass, places(plan))
  const shot = may[lot(may.length)]
  return { ...shots[shot], line: lines.find((l) => l.ball === g.step && shotAt(l) === shot) }
}
/** Whether the next ball would shut a chute that the chalk still needs to open the lock for
 * certain, if somebody points it down this one. */
export function blocks(g: Game, lines: Chalk[], plan: Plan, to: Pick<Throw, 'lane' | 'rail'>) {
  const { lock, glass } = known(g, lines)
  return lock.blocks(stands(g, lock), g.step, shotAt({ ...to, nudge: 0 }), glass, places(plan))
}
/** What comes of a run in which nobody touches anything but Drop, from its first ball on:
 * how often it opens, and on which ball where all of it goes down lines of chalk. The
 * league has printed the first for a glass with no plan on it. */
export function pressed(g: Game, lines: Chalk[], plan: Plan, printed?: number) {
  const { lock, glass } = known(g, lines)
  const open = printed ?? lock.run(glass, 'button', places(plan)).open
  let [at, ball] = [0, 0]
  while (ball < 4 && (at & lock.whole) !== lock.whole) {
    const next = lock.button(at, ball, glass, places(plan))
    if (next.length > 1) return { open, ball: 0 }
    at = lock.after(at, ball++, next[0])
  }
  return { open, ball: (at & lock.whole) === lock.whole ? ball : 0 }
}
/** Why the next line of the plan should not go by itself, or nothing: a ball that went
 * another way has shut its chute, spent its nudge or lit all that it was there for. One
 * that was never to light anything is as good as it was. */
export function spoilt(g: Game, plan: Plan) {
  const l = plan[g.step]
  if (!l) return ''
  if (chuteShut(g, l.lane)) return 'its chute is shut'
  if (!open(g, l)) return 'the one nudge is spent'
  const before = plan.slice(0, g.step).flatMap((k) => k?.lit ?? [])
  const adds = (lit: number[]) => l.lit.some((id) => !lit.includes(id))
  if (adds(before) && !adds(g.tags)) return 'what it lights is lit already'
  // The last ball may have cost a later one its line. Where nothing else lights what that was
  // there for, it is something to think about now, while there are balls to do it with.
  const last = g.actions.at(-1)
  if (last?.type !== 'drop') return ''
  const then = { ...g, chutes: g.chutes.slice(0, -1), nudged: g.nudged - (last.nudge ? 1 : 0) }
  const left = [...g.tags, ...live(g, plan).flatMap((k) => k?.lit ?? [])]
  const lost = plan.find((k) => k && open(then, k) && !open(g, k) && k.lit.some((id) => !left.includes(id)))
  return lost ? `ball ${lost.ball + 1} has lost its ${chuteShut(g, lost.lane) ? 'chute' : 'nudge'}` : ''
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
