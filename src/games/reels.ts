import { draw } from './setup'

// Vault Reels, the Motherlode's wild spin and the Big Score's reel wedge share
// one machine. Every rule below holds in all three.
export const strip = 'MSBMBSMWSB'
export const pays = [0, 0, 0, 20, 30, 60]
/** Each cascade pays more. The machine stops after the last step. */
export const chain = [1, 2, 3, 4]
export const freeSpins = 3
export const lampsPerSpin = 5
export const maxExtra = 2

export type Cascade = {
  /** Symbols as they land, before any wild opens. */
  landed: string[][]
  /** The settled grid that the lines read. */
  grid: string[][]
  /** Reels that a centre-line wild filled on this step. */
  wilds: number[]
  /** Points per line, chain multiplier included. */
  lines: number[]
  /** Winning reels per line, empty when the line missed. */
  wins: number[][]
  mult: number
}

const joker = (s: string) => s === 'W' || s === 'G'

/** A line pays three or more in a row from either end. Five across pays once.
 * A wild stands in for anything and doubles its run once. Gold also stands
 * in for anything, without the double. */
export function payline(row: string[]) {
  const run = (cells: string[]) => {
    const symbol = cells.find((s) => !joker(s))
    const miss = cells.findIndex((s) => !joker(s) && s !== symbol)
    const length = miss < 0 ? 5 : miss
    return { length, points: pays[length] * (cells.slice(0, length).includes('W') ? 2 : 1) }
  }
  const left = run(row),
    right = run([...row].reverse())
  const cells = [0, 1, 2, 3, 4].filter(
    (c) => (left.points && c < left.length) || (right.points && c >= 5 - right.length),
  )
  return { cells, points: left.length === 5 ? left.points : left.points + right.points }
}

/** Raw stops. A held reel keeps the column the player can see, including a
 * column that cascades or a wild rearranged. Other stops never move. */
export function spin(seed: number, stage: string, turn: number, previous: string[][], hold = -1) {
  const stops = Array.from({ length: 5 }, (_, i) => draw(seed, stage, turn, i, strip.length))
  return [0, 1, 2].map((row) =>
    stops.map((stop, col) => {
      if (col === 2 && stage === 'motherlode') return 'G'
      if (col === hold) return previous[row][col]
      return strip[(stop + row) % strip.length]
    }),
  )
}

/** Any wild on the centre line fills its reel, whether it was spun or fell
 * there, so a settled grid never holds an unopened one. Winning symbols then
 * clear, survivors fall and new symbols drop in from coordinates that do not
 * depend on the render clock. The Motherlode's golden centre reel never clears. */
export function tumble(seed: number, stage: string, turn: number, initial: string[][]) {
  let landed = initial.map((row) => [...row])
  const rounds: Cascade[] = []
  for (let level = 0; level < chain.length; level++) {
    const wilds = [0, 1, 2, 3, 4].filter((c) => landed[1][c] === 'W' && landed.some((row) => row[c] !== 'W'))
    const grid = landed.map((row) => row.map((s, c) => (wilds.includes(c) ? 'W' : s)))
    const wins = grid.map(payline)
    const mult = chain[level]
    rounds.push({
      landed,
      grid,
      wilds,
      lines: wins.map((w) => w.points * mult),
      wins: wins.map((w) => w.cells),
      mult,
    })
    if (!wins.some((w) => w.points)) break
    const next = grid.map((row) => [...row])
    for (let c = 0; c < 5; c++) {
      if (stage === 'motherlode' && c === 2) continue
      const kept = grid.flatMap((row, r) => (wins[r].cells.includes(c) ? [] : [row[c]]))
      const missing = 3 - kept.length
      for (let r = 0; r < 3; r++) {
        next[r][c] =
          r < missing
            ? strip[draw(seed, stage + '-fall' + level, turn, c * 3 + r, strip.length)]
            : kept[r - missing]
      }
    }
    landed = next
  }
  return rounds
}

/** Each cascade lights a lamp. A full row of lamps buys a spin, at most twice. */
export function lamps(lit: number, extra: number, cascades: number) {
  let total = lit + cascades
  while (total >= lampsPerSpin && extra < maxExtra) {
    total -= lampsPerSpin
    extra++
  }
  return { lamps: extra === maxExtra ? 0 : total, extra }
}
