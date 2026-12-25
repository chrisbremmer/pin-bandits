// The best moment of the day: the last wanted symbol lights and everything stops
// for it. It is as loud as the game gets, because it is true. The picture draws
// itself where it stands on the glass, and then the door swings.
import { celebrate } from '../flair'
import { height, width } from '../board-art'
import { fit, site } from '../tricks'
import type { Pin, Point } from '../physics'
import { symbol } from './panels'

export const sound = (name: string) => document.dispatchEvent(new CustomEvent('pb-sound', { detail: name }))
const wait = (ms: number) => new Promise((next) => setTimeout(next, ms))
/** Where a symbol belongs. The pins stand a little askew, and by where they really are
 * a neat V came out as a zigzag. */
const at = ({ id }: Pick<Pin, 'id'>): Point => ({ x: Math.floor(id / 3), y: id % 3 })
const far = (a: Pick<Pin, 'id'>, b: Pick<Pin, 'id'>) => Math.hypot(at(a).x - at(b).x, at(a).y - at(b).y)

/** The picture as one stroke: round its middle where it has four corners or more,
 * and through the one between the other two where it has three. */
export function stroke<T extends Pick<Pin, 'id'>>(pins: T[]): T[] {
  if (pins.length > 3) {
    const x = pins.reduce((n, p) => n + at(p).x, 0) / pins.length
    const y = pins.reduce((n, p) => n + at(p).y, 0) / pins.length
    const turn = (p: T) => Math.atan2(at(p).y - y, at(p).x - x)
    const round = [...pins].sort((a, b) => turn(a) - turn(b))
    return [...round, round[0]]
  }
  const uneven = (k: number) => Math.abs(far(pins[k], pins[(k + 1) % 3]) - far(pins[k], pins[(k + 2) % 3]))
  const mid = [0, 1, 2].reduce((best, k) => (uneven(k) < uneven(best) ? k : best))
  return [pins[(mid + 1) % 3], pins[mid], pins[(mid + 2) % 3]]
}

export async function picture(host: HTMLElement, seed: number, ball: number, want: number[], still: boolean) {
  const board = fit(site(seed), ball)
  const line = stroke(want.map((id) => board.find((p) => p.id === id)!))
  const d = 'M' + line.map((p) => p.x + ' ' + p.y).join('L')
  const spark = (p: Pin, i: number) =>
    `<g style="--i:${i}" transform="translate(${p.x} ${p.y})"><g class="pop"><path d="M0-70V-50M0 50V70M-70 0H-50M50 0H70M-49-49L-36-36M36 36L49 49M-49 49L-36 36M36-36L49-49"/><circle r="37"/><g transform="translate(-23 -23) scale(1.92)">${symbol(p.id)}</g></g></g>`
  const el = document.createElement('div')
  el.className = 'picture' + (still ? ' still' : '')
  el.setAttribute('aria-hidden', 'true')
  el.innerHTML = `<svg viewBox="0 0 ${width} ${height}"><rect width="${width}" height="${height}"/><path class="under" pathLength="1" d="${d}"/><path class="over" pathLength="1" d="${d}"/>${line
    .slice(0, want.length)
    .map(spark)
    .join('')}</svg>`
  host.append(el)
  sound('lock')
  for (let i = 0; i < want.length; i++) {
    await wait(still ? 0 : 150)
    sound('tag')
  }
  await wait(still ? 700 : 520)
  return () => el.remove()
}

/** Played on the glass, over the ball that did it. */
export async function opened(o: {
  host: HTMLElement
  seed: number
  /** 0 to 3, the ball in the air. */
  ball: number
  want: number[]
  reduced: boolean
  /** The door is about to swing. */
  swing(): void
}) {
  const clear = await picture(o.host, o.seed, o.ball, o.want, o.reduced)
  o.swing()
  sound('fanfare')
  sound('open')
  await celebrate({
    points: 0,
    sign: 'Ball ' + (o.ball + 1),
    label: 'Cracked on',
    tier: 3,
    reduced: o.reduced,
  })
  clear()
}
