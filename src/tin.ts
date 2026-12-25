// Who a job is worked for, and the tin that everything over a target goes in.
// Workers come round in one fixed order, so a name never says a thing about
// the seed, a score or luck, and nobody comes back before all have had a turn.
import { shift, type Worker } from './payroll'

/** Points that fill the tin. A full tin pays one more person, there and then.
 * Set with `npm run job`. */
export const full = 2000

/** Who has been paid, kept from job to job. By name, so the list can grow. */
export interface Books {
  /** Turns each worker has had: a line on a job sheet, or a full tin. */
  turns: Record<string, number>
  /** Wages each has been paid. */
  paid: Record<string, number>
  /** Points in the tin, always short of a full one. */
  tin: number
}
export const blank = (): Books => ({ turns: {}, paid: {}, tin: 0 })

// The list is grouped by shop. Seven at a time, any five in a row are from five shops.
const line = shift.map((_, i) => shift[(4 + 7 * i) % shift.length])
/** Whether this is somebody on the list. */
export const listed = (name: unknown) => shift.some((w) => w.name === name)
export const worker = (name: string): Worker => {
  const found = shift.find((w) => w.name === name)
  if (!found) throw Error('Not on the payroll')
  return found
}

/** Somebody whose vault held, or whose job was given up. */
export const owed = ({ turns, paid }: Books, name: string) => (turns[name] ?? 0) > (paid[name] ?? 0)

/** The next in line. Whoever is still owed comes before everybody else, so a name
 * that was missed heads the very next sheet. After them the fewest turns first,
 * and of those whoever has been paid the least.
 * Those on tonight's sheet are being seen to already. */
export function next(books: Books, count: number, sheet: string[] = []): string[] {
  const { turns, paid } = books
  const behind = (a: Worker, b: Worker) =>
    Number(owed(books, b.name)) - Number(owed(books, a.name)) ||
    (turns[a.name] ?? 0) - (turns[b.name] ?? 0) ||
    (paid[a.name] ?? 0) - (paid[b.name] ?? 0)
  return line
    .filter((w) => !sheet.includes(w.name))
    .sort(behind)
    .slice(0, count)
    .map((w) => w.name)
}
const more = (all: Record<string, number>, names: string[]) =>
  names.reduce((sum, name) => ({ ...sum, [name]: (sum[name] ?? 0) + 1 }), all)

/** A job is taken on: its five have their turn, whatever comes of it. One still
 * owed has it already, and one wage will settle it. */
export const sign = (books: Books, crew: string[]): Books => ({
  ...books,
  turns: more(
    books.turns,
    crew.filter((name) => !owed(books, name)),
  ),
})

/** A vault is cracked. Its worker is paid, what it took over the target goes in
 * the tin, and every full tin pays the next in line. */
export function pay(books: Books, crew: string[], name: string, over: number) {
  let after = { ...books, paid: more(books.paid, [name]), tin: books.tin + over }
  const also: string[] = []
  while (after.tin >= full) {
    const lucky = next(after, 1, crew)
    after = { ...sign(after, lucky), paid: more(after.paid, lucky), tin: after.tin - full }
    also.push(...lucky)
  }
  return { books: after, also }
}

const whole = (n: unknown) => Number.isInteger(n) && (n as number) >= 0
/** Books as saved, keeping only what still makes sense. */
export function read(saved: unknown): Books {
  const { turns, paid, tin } = Object(saved)
  const known = (all: unknown) =>
    Object.fromEntries(
      shift.flatMap(({ name }) => (whole(Object(all)[name]) ? [[name, Object(all)[name]]] : [])),
    )
  return { turns: known(turns), paid: known(paid), tin: whole(tin) ? tin % full : 0 }
}
