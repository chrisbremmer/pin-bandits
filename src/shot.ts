// The rules need to know how a shot ends, not how it is worked out. The game
// and the local server simulate it. A server without physics looks it up.
import type { Path } from './physics'

/** Physics other than the printed game's. The save takes the one nudge of a
 * setup drop just above the cups, in place of the gate. */
export type Physics = 'save'
export type Shoot = (
  seed: number,
  step: number,
  lane: number,
  rail: number,
  nudge?: number,
  physics?: Physics,
) => Path
let source: Shoot | undefined
export function supply(next: Shoot) {
  source = next
}
export const shoot: Shoot = (...shot) => {
  if (!source) throw Error('No source of shots')
  return source(...shot)
}
