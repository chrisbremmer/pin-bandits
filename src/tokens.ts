// The kit in sight: a brass token for each gadget, wherever the game shows one.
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
import type { Family, Gadget } from './games/kit'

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
