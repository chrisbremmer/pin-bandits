// The aim line: the part of a drop that can be known before it is made. A ball
// falls the same way from its chute whatever the rail or the nudge, until it
// reaches one of them, so that much of its real flight can be chalked on the
// board. The rest of the fall is for watching.
import { gateY, type Path, type Pin, type Point } from './physics'

/** Chalk stops at the printed gate, where a nudge may bend the fall. */
export const aimY = gateY
/** On the save nothing bends it before the cups. So the chalk runs on to the top
 * of the middle symbols, or most last drops would have none left to ring. */
export const saveAimY = 325
export type Aim = {
  /** The launched ball tick by tick, from the chute to its first tick on or below the line. */
  line: Point[]
  /** Symbols it strikes on the way, in order. */
  pins: Pin[]
}
/** What to chalk for a shot. Cut from the flight itself, so it cannot disagree with it. */
export function aim(p: Path, y = aimY): Aim {
  const end = p.frames.findIndex((q) => q.y >= y)
  const pins: Pin[] = []
  for (const c of p.contacts)
    if (c.ball === 0 && c.frame <= end && c.pin.id >= 0 && !pins.some((q) => q.id === c.pin.id))
      pins.push(c.pin)
  return { line: p.frames.slice(0, end + 1), pins }
}
