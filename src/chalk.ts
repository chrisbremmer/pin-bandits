// Everything the board draws in chalk while a drop is being aimed: the lines,
// the symbols they will tag, the way the rail throws and the saves left.
import { railHalf, railY, tilt, type Pin, type Point } from './physics'
import { emblem, label, poly, type Ctx } from './board-art'

const chalk = '#fff4d6',
  ink = '#150a08'
/** Lines leave the chute mouth and its waiting ball clear. */
const mouth = 64
/** One chute's line in short chalk strokes that trail off where the knowledge
 * ends. `from` rubs out the ticks a ball has flown. `share` is how much of the
 * line the chalk has reached, for drawing it in. Where a ball rattles between
 * two pins only the first pass is bold, or the strokes would clot. */
export function stroke(c: Ctx, line: Point[], bold: boolean, from = 0, share = 1) {
  const [on, gap, w] = bold ? [11, 7, 4.4] : [5, 9, 2.3]
  const far = [0]
  for (let i = 1; i < line.length; i++)
    far.push(far[i - 1] + Math.hypot(line[i].x - line[i - 1].x, line[i].y - line[i - 1].y))
  const length = far[far.length - 1]
  const marks: Point[] = []
  c.save()
  c.lineCap = c.lineJoin = 'round'
  for (let i = 1, dash = 0; i < line.length; i++) {
    const inked = far[i] % (on + gap) < on && line[i].y > mouth && far[i] <= length * share
    if (inked) dash ||= i
    if (dash && (!inked || i === line.length - 1)) {
      const at = line[dash]
      const heavy = bold && !marks.some((q) => Math.hypot(q.x - at.x, q.y - at.y) < 10)
      if (heavy) marks.push(at)
      c.beginPath()
      for (const q of line.slice(Math.max(dash - 1, from), inked ? i + 1 : i)) c.lineTo(q.x, q.y)
      const fade = Math.min(1, 0.22 + (length - far[i]) / 70)
      if (heavy) {
        c.globalAlpha = 0.5 * fade
        c.strokeStyle = ink
        c.lineWidth = w + 3.4
        c.stroke()
      }
      c.globalAlpha = (heavy ? 1 : 0.5) * fade
      c.strokeStyle = chalk
      c.lineWidth = heavy || !bold ? w : 2.3
      c.stroke()
      dash = 0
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
/** The symbols another chute's line would tag, hung small under its number, so
 * all five can be compared without picking each in turn. */
export function tally(c: Ctx, x: number, pins: Pin[]) {
  for (const [i, pin] of pins.entries()) {
    c.save()
    c.translate(x + (i - (pins.length - 1) / 2) * 27, 66)
    c.scale(0.86, 0.86)
    emblem(c, Math.floor(pin.id / 3), chalk, ink)
    c.restore()
  }
}
/** The rail is below the line, so tilting it moves no chalk up there. This
 * arrow shows what a tilt does change: the way balls roll off it. */
export function lean(c: Ctx, side: number) {
  c.save()
  c.translate(300, railY)
  c.rotate(side * tilt)
  c.scale(side, 1)
  c.lineCap = c.lineJoin = 'round'
  const from = railHalf + 15,
    to = from + 34
  for (const [color, w, k] of [
    [ink, 7.8, 0.45],
    [chalk, 4.4, 1],
  ] as const) {
    c.globalAlpha = k
    poly(
      c,
      [
        [from, -6],
        [to, -6],
      ],
      undefined,
      color,
      w,
      true,
    )
    poly(
      c,
      [
        [to - 11, -16],
        [to, -6],
        [to - 11, 4],
      ],
      undefined,
      color,
      w,
      true,
    )
  }
  c.restore()
}
/** How many saves are left, chalked in the mouth of a cup, where they are taken.
 * With none the next ball will not stop there, so it says that too. */
export function saves(c: Ctx, left: number, x: number) {
  c.save()
  c.globalAlpha = 0.92
  label(c, (left || 'no') + (left === 1 ? ' save' : ' saves'), x, 649, 24, chalk, ink, 5)
  c.restore()
}
