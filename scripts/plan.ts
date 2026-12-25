// Two people who think all four balls through. scripts/locks.ts measures with the
// planner what planning is worth on a lock, and some of the stand-ins play by them.
import type { Glass, Lock } from '../src/odds'

export const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length

/** Knows the chance of opening from here if every ball goes where it does most for the
 * whole run. A shot nobody has seen is worth what such a shot does on average. `worth`
 * is what it is to them to open it with so many balls. */
export function planner(lock: Lock, glass: Glass, worth = quick) {
  const known = new Map<number, number>()
  const blind = (at: number, ball: number) =>
    mean(lock.blind(at, glass[ball]).map((shot) => value(lock.after(at, ball, shot), ball + 1)))
  const chalked = (at: number, ball: number) => glass[ball].filter((shot) => lock.free(at)[shot])
  function value(at: number, ball: number): number {
    if ((at & lock.whole) === lock.whole) return worth(ball)
    if (ball === 4) return 0
    const key = at * 4 + ball
    let best = known.get(key)
    if (best === undefined) {
      const sure = chalked(at, ball).map((shot) => value(lock.after(at, ball, shot), ball + 1))
      known.set(key, (best = Math.max(blind(at, ball), ...sure)))
    }
    return best
  }
  /** The chalk to follow, or a ball where nobody has been when that is worth more. */
  function next(at: number, ball: number) {
    const best = value(at, ball) - 1e-9
    const good = chalked(at, ball).filter((shot) => value(lock.after(at, ball, shot), ball + 1) >= best)
    return good.length ? good : lock.blind(at, glass[ball])
  }
  /** What the grabber's next ball is worth to a planner. */
  function grabbed(at: number, ball: number) {
    const next = lock.choices(at, ball, glass[ball], 'careful')
    return mean(next.map((shot) => value(lock.after(at, ball, shot), ball + 1)))
  }
  return { value, blind, chalked, next, grabbed }
}
/** A hair less for every ball, so of two sure plans the quicker one wins. */
const quick = (balls: number) => 1 - balls / 1000

const symbols = [1, 2, 4, 8, 16]
/** A plan as somebody would pencil it: the symbol with the fewest lines first, by the
 * one of them that lights the most, and so on. Good, but not always the best there is.
 * `end` is where the run stands once all of it has been thrown. */
export function pencil(lock: Lock, glass: Glass, at: number, from: number) {
  const plan: (number | undefined)[] = []
  let end = at
  for (;;) {
    const lines = glass.flatMap((chalk, ball) => {
      if (ball < from || plan[ball] !== undefined) return []
      const adds = (shot: number) => symbols.filter((bit) => lock.lights[ball][shot] & ~end & bit)
      return chalk.flatMap((shot) => (lock.free(end)[shot] ? [{ ball, shot, adds: adds(shot) }] : []))
    })
    const ways = symbols.map((bit) => lines.filter((l) => l.adds.includes(bit))).filter((l) => l.length)
    if (!ways.length) return { plan, end }
    const fewest = ways.reduce((a, b) => (b.length < a.length ? b : a))
    const best = fewest.reduce((a, b) => (b.adds.length > a.adds.length ? b : a))
    plan[best.ball] = best.shot
    end = lock.after(end, best.ball, best.shot)
  }
}
