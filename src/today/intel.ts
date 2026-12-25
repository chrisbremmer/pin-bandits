// What a crew knows about a vault: every setup shot somebody has made or a
// lookout has reported, who showed it first, and what it is worth. Results
// come from the game's own rules and physics, never from a guess, and a shot
// nobody has shown has no entry at all.
import type { Route, Shot } from '../league'
import { advance, start, type Action, type Game, type Mode, type Twist } from '../rules'

type Drop = Extract<Action, { type: 'drop' }>
export interface Known {
  step: number
  chute: number
  rail: number
  nudge: number
  /** Whoever showed it first: the scout. Nobody, for a lookout's report. */
  by?: { id: number; name: string; standin?: boolean }
}
export const word = (k: Pick<Known, 'step' | 'chute' | 'rail' | 'nudge'>) =>
  [k.step, k.chute, k.rail, k.nudge].join('/')
export const drop = (k: Known): Drop => ({ type: 'drop', lane: k.chute, rail: k.rail, nudge: k.nudge })

/** The setup drops of one run, in order. */
function drops(run: Route): Known[] {
  const out: Known[] = []
  for (const [step, a] of run.actions.entries()) {
    if (a.type !== 'drop') break
    out.push({ step, chute: a.lane, rail: a.rail, nudge: a.nudge ?? 0, by: run })
  }
  return out
}
/** Every known shot by drop, each once. Routes come first played first, so the
 * name on a shot is the one the league credits. */
export function chart(routes: Route[], shots: Shot[] = [], count = 4): Known[][] {
  const known = new Map<string, Known>()
  for (const k of [...routes.flatMap(drops), ...shots]) if (!known.has(word(k))) known.set(word(k), k)
  return Array.from({ length: count }, (_, step) => [...known.values()].filter((k) => k.step === step))
}

export interface Worth {
  /** What the drop pays: new tags, cups, machines and a job it finishes. */
  points: number
  /** Symbols it adds to the ones already tagged. */
  tags: number[]
  cup: number
}
/** What a known shot does from this checkpoint, or undefined where the house rules forbid it. */
export function worth(g: Game, k: Known): Worth | undefined {
  try {
    const after = advance(g, drop(k))
    return { points: after.setup - g.setup, tags: after.tags.slice(g.tags.length), cup: after.paths[0].cup }
  } catch {
    return undefined
  }
}
/** One pinned shot per drop. */
export type Plan = (Known | undefined)[]
/** The table as it would stand at drop `upto` if the plan were played from
 * here. A drop with nothing pinned is stepped over, because nobody can say
 * what it will do. */
export function lay(from: Game, plan: Plan, upto: number): Game {
  let g = from
  for (let i = from.step; i < upto; i++) {
    const k = plan[i]
    g = k && worth(g, k) ? advance(g, drop(k)) : { ...g, step: i + 1 }
  }
  return g
}

/** Who scouted the drops of my inside job, and whose inside jobs used drops I
 * showed first. The same count as the league's marks. */
export function credits(routes: Route[], me: number) {
  const scouts = new Map<string, Route>()
  const from = new Map<number, { who: Route; drops: number }>()
  const to = new Map<number, { who: Route; drops: number }>()
  const mark = (tally: typeof from, who: Route) => {
    const row = tally.get(who.id) ?? { who, drops: 0 }
    row.drops++
    tally.set(who.id, row)
  }
  for (const run of routes)
    for (const k of drops(run)) {
      const scout = scouts.get(word(k))
      if (!scout) scouts.set(word(k), run)
      else if (run.kind === 'inside' && scout.id !== run.id) {
        if (run.id === me) mark(from, scout)
        if (scout.id === me) mark(to, run)
      }
    }
  return { from: [...from.values()], to: [...to.values()] }
}

export interface Door {
  mode: Mode
  bonus: number
  who: Route
}
/** The best haul the crew has had behind each door, best first. */
export function doors(seed: number, twist: Twist | null, routes: Route[]): Door[] {
  const best = new Map<Mode, Door>()
  for (const who of routes) {
    const g = who.actions.reduce(advance, start(seed, undefined, twist))
    if (g.bonus > (best.get(g.mode!)?.bonus ?? -1)) best.set(g.mode!, { mode: g.mode!, bonus: g.bonus, who })
  }
  return [...best.values()].sort((a, b) => b.bonus - a.bonus)
}
