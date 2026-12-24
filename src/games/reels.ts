import { draw } from './setup'

const strip = 'MSBMBSMWSB'

export function payline(row: string[]) {
  const symbol = row.find((s) => s !== 'W') ?? 'W'
  const miss = row.findIndex((s) => s !== 'W' && s !== symbol)
  const length = miss < 0 ? 5 : miss
  const base = [0, 0, 0, 60, 100, 160][length]
  const points = base * (row.slice(0, length).includes('W') ? 2 : 1)
  return { length, points }
}

export function spin(seed: number, stage: string, turn: number, previous: string[][], hold = -1) {
  const stops = Array.from({ length: 5 }, (_, i) => draw(seed, stage, turn, i, strip.length))
  const reels = [0, 1, 2].map((row) =>
    stops.map((stop, col) => {
      if (col === 2 && stage === 'motherlode') return 'W'
      if (col === hold) return previous[row][col]
      return strip[(stop + row) % strip.length]
    }),
  )
  const awards = reels.map(payline)
  return { reels, lines: awards.map((line) => line.points), five: awards.some((line) => line.length === 5) }
}
