import { ahead, quote, type Ride } from './bank'
import type { Mood } from './bandit'
import { titles, type Game } from './rules'

export interface Cheer {
  /** Zero for none, then the ribbon, the ribbon with rays and the open vault. */
  show: 0 | 1 | 2 | 3
  label: string
  /** Chips ride on this heist and it has not won any yet. Points are shown, nothing celebrates. */
  plain: boolean
  mood: Mood
}
// Thresholds follow one action's real award, never how close it came.
export const tier = (n: number) => (n >= 700 ? 3 : n >= 400 ? 2 : n >= 220 ? 1 : 0)

/** How one action is received. Nothing celebrates while the heist could still lose.
 * `ride` is the buy-in on it, or nothing in practice, a rematch or a party. */
export function cheer(before: Game, after: Game, ride?: Pick<Ride, 'stake' | 'raised'> | null): Cheer {
  const score = after.setup + after.bonus,
    added = score - before.setup - before.bonus,
    done = after.phase === 'done',
    size = tier(added)
  const label = done ? titles[after.mode!] : (after.events.at(-1)?.label ?? 'Big haul')
  if (ride && !ahead(ride, score)) {
    const lost = done && quote({ seed: 0, ...ride }, score).net < 0
    return { show: 0, label, plain: true, mood: added && !lost ? 'tag' : 'wince' }
  }
  // The shot that wins the heist gets its moment. The results page is that moment when it is the last one.
  const won = !!ride && !done && !ahead(ride, score - added)
  const show = won && !size ? 1 : size
  return {
    show,
    label: won ? 'You’re ahead!' : label,
    plain: false,
    mood: show > 1 ? 'jackpot' : show || added >= 100 ? 'cheer' : added ? 'tag' : 'wince',
  }
}
