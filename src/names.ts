// Every name another player may ever read. Nobody types one: some of the people
// who play this are children, and a crew is found by a link anybody can pass on.
// A page rolls from these lists and the league takes nothing else.
// Append only. A link to tonight's job names its sender by the places in the first two.
export const first = [
  'Velvet',
  'Midnight',
  'Copper',
  'Quiet',
  'Lucky',
  'Crooked',
  'Silver',
  'Dapper',
  'Smoky',
  'Nimble',
  'Rusty',
  'Dusty',
]
export const second = [
  'Magpie',
  'Fingers',
  'Otter',
  'Hatpin',
  'Walnut',
  'Moth',
  'Fox',
  'Pigeon',
  'Button',
  'Weasel',
  'Lantern',
  'Teacup',
]
const packs = ['Owls', 'Foxes', 'Hats', 'Moths', 'Cats', 'Crows', 'Keys', 'Boots']

export type Roll = (size: number) => number
const pick = (list: string[], R: Roll) => list[R(list.length)]
export const alias = (R: Roll) => pick(first, R) + ' ' + pick(second, R)
export const gang = (R: Roll) => pick(first, R) + ' ' + pick(packs, R)
/** Whether a name came from here, for a player or for a crew. */
const from = (list: string[]) => (name: unknown) => {
  const [a, b, ...rest] = typeof name === 'string' ? name.split(' ') : []
  return !rest.length && first.includes(a) && list.includes(b)
}
export const isAlias = from(second)
export const isGang = from(packs)
