// The kit in sight: a brass token for each gadget, wherever the game shows one, and
// the slips on the rail and the nudge buttons.
// What any of them says comes from src/games/hints.ts.
import {
  createElement,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  BicepsFlexed,
  ChevronsLeftRight,
  ChevronsRight,
  Droplet,
  EqualNot,
  Footprints,
  KeyRound,
  Layers2,
  Metronome,
  RotateCcw,
  type IconNode,
} from 'lucide'
import { gadget, type Family, type Gadget } from './games/kit'
import type { asks } from './games/hints'
import { figure } from './slips'

const drawn = (icon: IconNode) => createElement(icon).outerHTML
/** One short sign a gadget. Drawn where a letter would change with the phone's own fonts. */
const signs: Record<string, string> = {
  'pair-of-gloves': '1·5',
  'knee-pads': '2·4',
  'plumb-bob': '3',
  'right-boot': drawn(ArrowRight),
  'left-boot': drawn(ArrowLeft),
  'side-step': '±1',
  'skipping-rope': '±2',
  'long-rope': '3+',
  'hand-mirror': drawn(ArrowLeftRight),
  'return-ticket': drawn(RotateCcw),
  'floor-plan': drawn(EqualNot),
  'door-shim': drawn(ChevronsRight),
  'crow-bar': drawn(ChevronsLeftRight),
  metronome: drawn(Metronome),
  'rubber-mallet': '1×',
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
  hand: 'Nudge',
  kit: 'Kit',
}
/** What a card is marked with. */
export const kind = (g: Gadget) => families[g.family]
export const token = (g: Gadget, state = '') =>
  `<i class="token ${state}" aria-hidden="true">${signs[g.id]}</i>`

/** What the red ring round a token means. */
export const ends = '<em class="slip cost ends">Ends the plan</em>'
/** The slot on the plate: one token a gadget, lit when it is awake on the drop as it
 * is set, dark when it is not, ringed red when this very drop would be the end of
 * it, with `ends` stuck over the title beside it, and crossed out when nothing can wake it on this vault. */
export function slot(kit: string[], paid: number[], up: Gadget[], lost: Gadget[]) {
  const cards = kit.map((id) => gadget(id)!)
  return `<span class="tokens">${cards
    .map((g, i) => token(g, paid[i] ? 'lit' : lost.includes(g) ? 'risk' : up.includes(g) ? '' : 'asleep'))
    .join('')}</span>`
}
/** The same in words, for the plate's label. */
export const spoken = (kit: string[], paid: number[], up: Gadget[], lost: Gadget[]) =>
  kit
    .map((id) => gadget(id)!)
    .map((g, i) =>
      paid[i]
        ? `${g.name} is awake: both marks pay ${paid[i]} more. `
        : lost.includes(g)
          ? `${g.name} cannot pay on this vault any more after this drop. `
          : up.includes(g)
            ? ''
            : `${g.name} sleeps for the rest of this vault. `,
    )
    .join('')
const lamps = () => [...document.querySelectorAll<HTMLElement>('.jobplate .token')]
/** The drop has changed under the thumb: a nudge has been called. */
export function relight(paid: number[]) {
  lamps().forEach((lamp, i) => {
    lamp.classList.toggle('lit', !!paid[i])
    lamp.classList.remove('risk')
  })
  document.querySelector('.jobplate .ends')?.remove()
  unstick()
}
/** Nothing is left to nudge for once one is called, or once the ball is past the gate. */
export const unstick = () => document.querySelectorAll('.nudges .slip').forEach((slip) => slip.remove())

/** The ring of a mark with a plus or a minus in it, as the slips on the board have it. */
const mark = (less: boolean): IconNode => [
  ['circle', { cx: 12, cy: 12, r: 10, 'stroke-width': 3, 'stroke-dasharray': '4.5 3.35' }],
  ['path', { d: 'M7.5 12h9' + (less ? '' : 'M12 7.5v9'), 'stroke-width': 3 }],
]
/** Slips on the buttons that would wake a gadget: the rail while the drop is being set,
 * the nudge while the ball falls. The sign stands in the ring of a mark, for it is the mark
 * that pays the sum. One that needs a nudge as well shows which way. */
export function slipButtons({ rail, nudge }: ReturnType<typeof asks>) {
  const stick = (id: string, lift: number, then = 0) => {
    const at = document.querySelector(`#controls [data-cmd="${id}"]`),
      says = figure(lift)
    if (!says || !at || at.querySelector('.slip')) return
    const way = then ? drawn(then < 0 ? ArrowLeft : ArrowRight) : ''
    at.insertAdjacentHTML(
      'beforeend',
      `<em class="slip${lift < 0 ? ' cost' : ' raise'}">${drawn(mark(lift < 0))}${says.slice(1)}${way}</em>`,
    )
  }
  for (const [i, id] of ['left', 'right'].entries()) stick(id, rail[i].lift, rail[i].nudge)
  for (const [i, id] of ['nudge:-1', 'nudge:1'].entries()) stick(id, nudge[i])
}
