// Every legal input at a checkpoint, and a player who takes any of them. The
// league's stand-ins and the tests need heists that nobody at a screen steered,
// under whatever twist is on the table.
import { advance, atTunnels, type Action, type Game } from './rules'
import { chuteShut, nudgesLeft, openDoors } from './games/twist'

const n = (size: number) => Array.from({ length: size }, (_, i) => i)
const rails = [-1, 1]

/** The fields each input may carry. The rules read no others, so a server
 * that keeps runs can refuse whatever else a client packed in. */
export const carries: { [T in Action['type']]: Exclude<keyof Extract<Action, { type: T }>, 'type'>[] } = {
  drop: ['lane', 'rail', 'nudge'],
  choose: ['mode'],
  quiet: [],
  chase: [],
  steer: ['lane'],
  volley: ['wide', 'rail', 'gold'],
  spin: ['hold'],
  pick: ['index'],
  tunnel: ['room'],
  upgrade: ['tool'],
  respin: [],
  wheel: [],
  gild: ['cup'],
}

/** Every input the rules accept here, the house rules of a twist included. */
export function options(g: Game): Action[] {
  switch (g.phase) {
    case 'setup': {
      const nudges = nudgesLeft(g) > 0 ? [0, -1, 1] : [0]
      return n(5)
        .filter((lane) => !chuteShut(g, lane))
        .flatMap((lane) =>
          rails
            .filter((rail) => rail === (g.twist?.rail ?? rail))
            .flatMap((rail) => nudges.map((nudge): Action => ({ type: 'drop', lane, rail, nudge }))),
        )
    }
    case 'quiet':
      return n(5).flatMap((lane) => rails.map((rail): Action => ({ type: 'drop', lane, rail })))
    case 'doors':
      return openDoors(g.tags, g.twist).map((mode) => ({ type: 'choose', mode }))
    case 'getaway':
    case 'gold': {
      const volleys = [false, true].flatMap((wide) =>
        rails.map((rail): Action => ({ type: 'volley', wide, rail })),
      )
      return g.phase === 'gold' ? volleys : [...volleys, { type: 'quiet' }, { type: 'chase' }]
    }
    case 'chase':
      return n(3).map((lane) => ({ type: 'steer', lane }))
    case 'reels':
      return g.spins && g.mode === 'reels'
        ? [{ type: 'spin' }, ...n(5).map((hold): Action => ({ type: 'spin', hold }))]
        : [{ type: 'spin' }]
    case 'dynamite':
      if (atTunnels(g)) return n(3).map((room) => ({ type: 'tunnel', room }))
      return (g.tunnel < 0 ? g.safes : g.chamber).flatMap((v, index) => (v ? [] : [{ type: 'pick', index }]))
    case 'diamond':
      return g.offer.length ? g.offer.map((tool) => ({ type: 'upgrade', tool })) : [{ type: 'respin' }]
    case 'wheel':
      return [{ type: 'wheel' }]
    case 'gild':
      return n(7).map((cup) => ({ type: 'gild', cup }))
    case 'done':
      return []
  }
}

/** A small seeded generator. `R(n)` is a whole number below n. */
export function dice(seed: number) {
  let s = seed | 0
  return (size: number) => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * size)
  }
}

/** Plays a heist out from here, taking any legal input at every step. */
export function stroll(g: Game, R: (size: number) => number): Game {
  while (g.phase !== 'done') {
    const open = options(g)
    g = advance(g, open[R(open.length)])
  }
  return g
}
