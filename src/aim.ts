// The aim line: the part of a drop that can be known before it is made. A ball
// falls the same way from its chute to the printed gate whatever the rail, the
// nudge or the physics, so that much of its real flight can be chalked on the
// board. The rest of the fall is for watching.
import { gateY, type Path, type Pin, type Point } from './physics'
import type { Ctx } from './board-art'

/** Chalk stops at the printed gate, even when the nudge waits lower down. */
export const aimY = gateY
export type Aim = {
  /** The launched ball tick by tick, from the chute to its first tick on or below the line. */
  line: Point[]
  /** Symbols it strikes on the way, in order. */
  pins: Pin[]
}
/** What to chalk for a shot. Cut from the flight itself, so it cannot disagree with it. */
export function aim(p: Path): Aim {
  const end = p.frames.findIndex((q) => q.y >= aimY)
  const pins: Pin[] = []
  for (const c of p.contacts)
    if (c.ball === 0 && c.frame <= end && c.pin.id >= 0 && !pins.some((q) => q.id === c.pin.id))
      pins.push(c.pin)
  return { line: p.frames.slice(0, end + 1), pins }
}

const chalk = '#fff4d6',
  ink = '#150a08'
/** Lines leave the chute mouth and its waiting ball clear. */
const mouth = 64
/** One chute's line in short chalk strokes that trail off where the knowledge
 * ends. `from` rubs out the ticks a ball has flown. `share` is how much of the
 * line the chalk has reached, for drawing it in. */
export function stroke(c: Ctx, line: Point[], bold: boolean, from = 0, share = 1) {
  const [on, gap, w] = bold ? [11, 7, 4.4] : [5, 9, 2.3]
  const far = [0]
  for (let i = 1; i < line.length; i++)
    far.push(far[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y))
  const length = far[far.length - 1]
  c.save()
  c.lineCap = c.lineJoin = 'round'
  for (let i = 1, dash: Point[] = []; i < line.length; i++) {
    const inked = far[i] % (on + gap) < on && i > from && line[i].y > mouth && far[i] <= length * share
    if (inked) dash.push(...(dash.length ? [] : [line[i - 1]]), line[i])
    if (dash.length && (!inked || i === line.length - 1)) {
      c.beginPath()
      dash.forEach((q, k) => (k ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)))
      const fade = Math.min(1, 0.22 + (length - far[i]) / 70)
      if (bold) {
        c.globalAlpha = 0.5 * fade
        c.strokeStyle = ink
        c.lineWidth = w + 3.4
        c.stroke()
      }
      c.globalAlpha = (bold ? 1 : 0.5) * fade
      c.strokeStyle = chalk
      c.lineWidth = w
      c.stroke()
      dash = []
    }
  }
  c.restore()
}
/** A quick chalk circle round a symbol the bold line will tag: two passes that
 * do not quite meet, as a hand draws one. */
export function circled(c: Ctx, pin: Pin, alpha = 1) {
  c.save()
  c.lineCap = 'round'
  c.translate(pin.x, pin.y)
  c.rotate(pin.id * 2.4)
  for (const [color, w, k] of [
    [ink, 6.6, 0.45],
    [chalk, 3.4, 1],
  ] as const) {
    c.strokeStyle = color
    c.globalAlpha = k * alpha
    c.lineWidth = w
    c.beginPath()
    c.ellipse(0, 0, pin.r + 9.5, pin.r + 8, 0, 0.35, 5.5)
    c.stroke()
    c.lineWidth = w * 0.62
    c.beginPath()
    c.ellipse(1, -0.5, pin.r + 11.5, pin.r + 10, 0, 5.1, 7.3)
    c.stroke()
  }
  c.restore()
}
