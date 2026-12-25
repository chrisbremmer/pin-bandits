// The name a player signs with, one for tonight's job and today's vault alike. Once the
// league has somebody, theirs is the name it has. Until then it is dealt here, from the
// same lists, and kept.
import { identity } from './league'
import { alias, isAlias, type Roll } from './names'

const store = 'pb-pen'
interface Pen {
  name: string
  /** A line has gone out under it, so friends know this player by it. */
  known?: boolean
}
// Private browsing may refuse to keep anything. This page then goes by this.
let unkept: Pen | undefined
function kept(): Pen | undefined {
  try {
    const { name, known } = Object(JSON.parse(localStorage.getItem(store) ?? 'null'))
    if (isAlias(name)) return { name, known: known === true }
  } catch {
    /* private mode, or damaged storage: no name yet */
  }
  return unkept
}
function keep(pen: Pen) {
  unkept = pen
  try {
    localStorage.setItem(store, JSON.stringify(pen))
  } catch {
    /* it lasts as long as the page */
  }
  return pen.name
}
const dealt: Roll = (size) => Math.floor(Math.random() * size)

/** The name there is, if there is one yet. */
export function penName() {
  const name = identity()?.name
  return isAlias(name) ? name! : kept()?.name
}
/** The name, dealt here and now if it has to be. */
export const signature = (or?: string) => penName() ?? keep({ name: or ?? alias(dealt) })
/** Whether it is theirs for good: the league has it, or a line has gone out under it. */
export const settled = () => !!identity() || !!kept()?.known
/** Another one from the lists, for as long as nobody knows them by this one. */
export const another = (R: Roll = dealt) => (settled() ? signature() : keep({ name: alias(R) }))
/** A line has gone out. */
export const sent = () => void keep({ name: signature(), known: true })
