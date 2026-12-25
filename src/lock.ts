// Today's lock: some of the nine symbols on the board, and tonight's room
// behind them. The league deals it, the pages name it and draw it.
import type { Mode } from './games/setup'
import type { Twist } from './games/twist'

/** What a lock can ask for, by what a person sees on the glass. Every board has
 * its symbols in the same places: moons down the left, stars down the middle
 * and bolts down the right, counted from the top.
 *
 *     0 3 6
 *     1 4 7
 *     2 5 8
 *
 * New ones go last: the table of locks knows a picture by its place in here. */
export const pictures: { name: string; want: number[] }[] = [
  { name: 'three moons', want: [0, 1, 2] },
  { name: 'three stars', want: [3, 4, 5] },
  { name: 'three bolts', want: [6, 7, 8] },
  { name: 'top row', want: [0, 3, 6] },
  { name: 'middle row', want: [1, 4, 7] },
  { name: 'bottom row', want: [2, 5, 8] },
  { name: 'falling line', want: [0, 4, 8] },
  { name: 'rising line', want: [2, 4, 6] },
  { name: 'V', want: [0, 4, 6] },
  { name: 'deep V', want: [0, 5, 6] },
  { name: 'tent', want: [2, 4, 8] },
  { name: 'tall tent', want: [2, 3, 8] },
  { name: 'right arrow', want: [0, 2, 4] },
  { name: 'long right arrow', want: [0, 2, 7] },
  { name: 'left arrow', want: [4, 6, 8] },
  { name: 'long left arrow', want: [1, 6, 8] },
  { name: 'four corners', want: [0, 2, 6, 8] },
  { name: 'diamond', want: [1, 3, 5, 7] },
  { name: 'top left square', want: [0, 1, 3, 4] },
  { name: 'top right square', want: [3, 4, 6, 7] },
  { name: 'bottom left square', want: [1, 2, 4, 5] },
  { name: 'bottom right square', want: [4, 5, 7, 8] },
]

/** What a house rule may be on a lock: it changes what can be thrown, and never
 * what anything pays or how many balls there are. */
export const houses = {
  none: { line: '', rules: {} },
  once: { line: 'Each chute works once.', rules: { once: true } },
  nudge: { line: 'One nudge for the whole vault.', rules: { nudges: 1 } },
  left: { line: 'The tilt is stuck left.', rules: { rail: -1 } },
  right: { line: 'The tilt is stuck right.', rules: { rail: 1 } },
} satisfies Record<string, { line: string; rules: Partial<Twist> }>
export type House = keyof typeof houses

/** A night's lock as the rules read it. */
export function lockRules(picture: number, house: House, room: Mode): Twist {
  const { name, want } = pictures[picture]
  const { line, rules } = houses[house]
  return {
    id: 'todays-vault',
    name: 'Today’s Vault',
    blurb: ['Light the ' + name + '.', line].filter(Boolean).join(' '),
    ...rules,
    job: { kind: 'picture', want, room },
  }
}
