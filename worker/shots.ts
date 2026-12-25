// Every shot of every board, worked out ahead of time. A shot depends only on
// the venue (seed mod 5), schedule (seed mod 6), step, chute, rail and nudge.
// `npm run shots` rebuilds shots.json, and the venue tests compare all of it
// with the physics, so the two cannot drift apart.
import type { Path } from '../src/physics'
import type { Shoot } from '../src/shot'

export const boards = 30
export type Result = Pick<Path, 'cup' | 'tricks' | 'hits'>

export function place(seed: number, step: number, lane: number, rail: number, nudge = 0) {
  if (
    ![seed, step, lane].every(Number.isInteger) ||
    step < 0 ||
    step > 8 ||
    lane < 0 ||
    lane > 4 ||
    Math.abs(rail) !== 1 ||
    ![0, 1, -1].includes(nudge) ||
    (step >= 4 && nudge)
  )
    throw RangeError('Invalid shot')
  // Three nudges on each of the four setup drops, one on the other five.
  const before = step < 4 ? step * 3 + [0, 1, -1].indexOf(nudge) : 8 + step
  return ((((seed >>> 0) % boards) * 17 + before) * 5 + lane) * 2 + (rail > 0 ? 1 : 0)
}
/** Cup, trick points, then the symbols in the order they were struck. */
export const pack = (p: Result) => p.cup + '.' + p.tricks + '.' + p.hits.join('')
export function unpack(text: string): Result {
  const [cup, tricks, hits] = text.split('.')
  return { cup: Number(cup), tricks: Number(tricks), hits: [...hits].map(Number) }
}
/** Shots for the rules alone. There is nothing here to draw. */
export function reader(table: string): Shoot {
  const shots = table.split(' ')
  if (shots.length !== boards * 170) throw Error('The shot table is incomplete')
  return (seed, step, lane, rail, nudge, physics) => {
    // The table holds the printed game. It cannot stand in for any other physics.
    if (physics) throw Error('The ' + physics + ' needs real physics. This server only looks shots up.')
    return {
      ...unpack(shots[place(seed, step, lane, rail, nudge)]),
      value: 0,
      gate: 0,
      triggers: [],
      branches: [],
      frames: [],
      contacts: [],
    }
  }
}
