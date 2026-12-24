import { draw } from './setup'

export function respin(seed: number, used: number, left: number, previous: number[]) {
  const diamonds = previous.map((value, i) => {
    if (value || draw(seed, 'lock', used, i, 8)) return value
    return 30 + 20 * draw(seed, 'carat', used, i, 3)
  })
  const remaining = diamonds.some((n, i) => n !== previous[i]) ? 3 : left - 1
  const full = diamonds.every(Boolean)
  const done = full || !remaining || used + 1 === 6
  const points = done ? diamonds.reduce((sum, n) => sum + n, full ? 100 : 0) : 0
  return { diamonds, remaining, done, points }
}
