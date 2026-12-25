// The kit in sight: a brass token for each gadget, wherever the game shows one,
// the slips on the rail and the nudge buttons, and the count-up after a drop.
// What any of them says comes from src/games/hints.ts.
import {
  createElement,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  BicepsFlexed,
  Droplet,
  Equal,
  EqualNot,
  Footprints,
  KeyRound,
  Layers2,
  Menu,
  RotateCcw,
  type IconNode,
} from 'lucide'
import { gadget, type Family, type Gadget } from './games/kit'
import type { asks } from './games/hints'

const drawn = (icon: IconNode) => createElement(icon).outerHTML
/** One short sign a gadget. Drawn where a letter would change with the phone's own fonts. */
const signs: Record<string, string> = {
  'left-glove': '1',
  'plumb-bob': '3',
  'right-glove': '5',
  doorstop: drawn(Equal),
  'right-boot': drawn(ArrowRight),
  'left-boot': drawn(ArrowLeft),
  'hand-mirror': drawn(ArrowLeftRight),
  'long-rope': '3+',
  'floor-plan': drawn(EqualNot),
  'return-ticket': drawn(RotateCcw),
  'left-shim': drawn(ArrowDownLeft),
  'right-shim': drawn(ArrowDownRight),
  'kid-gloves': '0',
  'rubber-mallet': '1×',
  'spirit-level': drawn(Menu),
  'ring-of-keys': drawn(KeyRound),
  'matched-set': drawn(Layers2),
  'oil-can': drawn(Droplet),
  'dance-card': drawn(Footprints),
  'strong-arm': drawn(BicepsFlexed),
}
/** What the cards call the four kinds, so that one card can speak of another. */
export const families: Record<Family, string> = {
  chute: 'Chute',
  foot: 'Footwork',
  hand: 'Rail and nudge',
  kit: 'Kit',
}
export const token = (g: Gadget, state = '') =>
  `<i class="token ${state}" aria-hidden="true">${signs[g.id]}</i>`

/** The slot on the plate: one token a gadget, lit when it pays on the drop as it
 * is set, dark when it does not, crossed out when nothing can wake it on this vault. */
export function slot(kit: string[], paid: number[], up: Gadget[]) {
  const cards = kit.map((id) => gadget(id)!)
  return `<span class="tokens">${cards
    .map((g, i) => token(g, paid[i] ? 'lit' : up.includes(g) ? '' : 'asleep'))
    .join('')}</span>`
}
/** The same in words, for the plate's label. */
export const spoken = (kit: string[], paid: number[], up: Gadget[]) =>
  kit
    .map((id) => gadget(id)!)
    .map((g, i) =>
      paid[i]
        ? `${g.name} pays ${paid[i]} on this drop. `
        : up.includes(g)
          ? ''
          : `${g.name} cannot pay again on this vault. `,
    )
    .join('')
const lamps = () => [...document.querySelectorAll<HTMLElement>('.jobplate .token')]
/** The drop has changed under the thumb: a nudge has been called. */
export function relight(paid: number[]) {
  lamps().forEach((lamp, i) => lamp.classList.toggle('lit', !!paid[i]))
  unstick()
}
/** Nothing is left to nudge for once one is called, or once the ball is past the gate. */
export const unstick = () => document.querySelectorAll('.nudges .slip').forEach((slip) => slip.remove())

/** Slips on the buttons that would change what the kit pays: the rail while the
 * drop is being set, the nudge while the ball falls. One that needs a nudge as
 * well shows which way. */
export function slipButtons({ rail, nudge }: ReturnType<typeof asks>) {
  const stick = (id: string, points: number, then = 0) => {
    const at = document.querySelector(`#controls [data-cmd="${id}"]`)
    if (!points || !at || at.querySelector('.slip')) return
    const slip = `${points < 0 ? '−' : '+'}${Math.abs(points)}${then ? drawn(then < 0 ? ArrowLeft : ArrowRight) : ''}`
    at.insertAdjacentHTML('beforeend', `<em class="slip${points < 0 ? ' cost' : ''}">${slip}</em>`)
  }
  for (const [i, id] of ['left', 'right'].entries()) stick(id, Math.max(0, rail[i].points), rail[i].nudge)
  for (const [i, id] of ['nudge:-1', 'nudge:1'].entries()) stick(id, nudge[i])
}

/** Every gadget that paid adds its share, one after the other: its token hops
 * and a slip says how much. Nothing blinks: a slip stays until the last is up,
 * and has no plus, so that four of them stand side by side.
 * Any tap or key, or reduced motion, counts the whole kit at once. */
export function countUp(paid: number[], still: boolean, add: (points: number) => void) {
  const all = lamps(),
    due = paid.flatMap((points, i) => (points ? [i] : []))
  if (!due.length) return undefined
  const one = (i: number) => {
    add(paid[i])
    if (still || !all[i]) return
    all[i].classList.add('hop')
    all[i].insertAdjacentHTML('beforeend', `<em class="slip">${paid[i]}</em>`)
  }
  if (still) {
    due.forEach(one)
    return undefined
  }
  return new Promise<void>((done) => {
    let timer = 0
    const end = () => {
      clearTimeout(timer)
      for (const type of ['pointerdown', 'keydown']) removeEventListener(type, rush, true)
      for (const lamp of all) {
        lamp.classList.remove('hop')
        lamp.querySelector('.slip')?.remove()
      }
      done()
    }
    const rush = () => {
      while (due.length) one(due.shift()!)
      end()
    }
    const next = () => {
      if (!due.length) return end()
      one(due.shift()!)
      timer = window.setTimeout(next, due.length ? 170 : 330)
    }
    for (const type of ['pointerdown', 'keydown']) addEventListener(type, rush, true)
    next()
  })
}
