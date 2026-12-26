import type { Page } from '@playwright/test'
import { shoot, type Path } from '../src/physics'
import { supply } from '../src/shot'
import { cups as faces } from '../src/games/setup'
import { settle } from '../src/taps'

/** A spread of setup drops in the two venues with throwing machines. */
export function* arcs(): Generator<{ p: Path; venue: number }> {
  for (const venue of [2, 4])
    for (const seed of [venue, venue + 5, venue + 10])
      for (let step = 0; step < 4; step++)
        for (let lane = 0; lane < 5; lane++) yield { p: shoot(seed, step, lane, 1), venue }
}

export type Fake = {
  cup?: number
  double?: boolean
  hits?: number[]
  branches?: number[]
  machines?: number[]
}
/** A ball with exactly the detail the physics reports for one. */
function ball(f: Fake): Path {
  const cup = f.cup ?? 3
  const value = faces[cup] * (f.double ? 2 : 1)
  const branches = (f.branches ?? []).map((at) => ({
    start: 0,
    frames: [],
    cup: at,
    value: faces[at],
    parent: 0,
  }))
  const triggers = (f.machines ?? []).map((points) => ({
    x: 0,
    y: 0,
    frame: 0,
    kind: 'chip' as const,
    points,
    ball: 0,
  }))
  const tricks =
    value -
    faces[cup] +
    triggers.reduce((n, t) => n + t.points, 0) +
    branches.reduce((n, b) => n + b.value, 0)
  return { cup, value, tricks, hits: f.hits ?? [], gate: 0, frames: [], contacts: [], branches, triggers }
}
/** Play with shots made to order, by setup drop, then hand the physics its job back. */
export function rigged<T>(shot: (step: number, lane: number) => Fake, run: () => T): T {
  supply((_seed, step, lane) => ball(shot(step, lane)))
  try {
    return run()
  } finally {
    supply(shoot)
  }
}
/** A button that has just come up where another was pressed waits for a second look. So do people. */
export const breathe = (page: Page) => page.waitForTimeout(settle + 50)
