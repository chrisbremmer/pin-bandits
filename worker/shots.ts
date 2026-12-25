// Every shot of every board, worked out ahead of time. A shot depends only on
// the venue (seed mod 5), schedule (seed mod 6), step, chute, rail and nudge.
// `npm run shots` rebuilds shots.json, and the venue tests compare all of it
// with the physics, so the two cannot drift apart.
import { cups } from '../src/games/setup'
import type { Path } from '../src/physics'
import type { Shoot } from '../src/shot'

export const boards = 30
type Ball = Pick<Path, 'cup' | 'value'>
export type Result = Ball & Pick<Path, 'tricks' | 'hits'> & { branches: Ball[] }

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
/** Cup, trick points, then the symbols in the order they were struck. A total
 * is no use to a twist, which prices every ball by itself. So where the cup
 * paid double or the ball split, there follows how many times over the cup
 * paid, then cup and times of each ball that split off. */
export function pack(p: Result) {
  const times = (ball: Ball) => ball.value / cups[ball.cup]
  const balls = times(p) + p.branches.map((b) => `${b.cup}${times(b)}`).join('')
  return [p.cup, p.tricks, p.hits.join(''), ...(balls === '1' ? [] : [balls])].join('.')
}
export function unpack(text: string) {
  const [cup, tricks, hits, balls = '1'] = text.split('.')
  const ball = (cup: string, times: string) => ({
    cup: Number(cup),
    value: cups[Number(cup)] * Number(times),
  })
  const launched = ball(cup, balls[0])
  const branches = (balls.slice(1).match(/../g) ?? []).map(([cup, times]) => ball(cup, times))
  // Whatever the cups did not pay, the machines did.
  const doubled = launched.value - cups[launched.cup]
  const points = branches.reduce((left, b) => left - b.value, Number(tricks) - doubled)
  return {
    ...launched,
    tricks: Number(tricks),
    hits: [...hits].map(Number),
    branches,
    triggers: points ? [{ points }] : [],
  }
}
/** Shots for the rules alone. There is nothing here to draw, so machines and
 * split balls say what they paid and not where or when. */
export function reader(table: string): Shoot {
  const shots = table.split(' ')
  if (shots.length !== boards * 170) throw Error('The shot table is incomplete')
  return (seed, step, lane, rail, nudge, physics) => {
    // The table holds the printed game. It cannot stand in for any other physics.
    if (physics) throw Error('The ' + physics + ' needs real physics. This server only looks shots up.')
    const shot = unpack(shots[place(seed, step, lane, rail, nudge)])
    return { ...shot, gate: 0, frames: [], contacts: [] } as unknown as Path
  }
}
