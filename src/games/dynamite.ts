import { draw } from './setup'

export function tray(seed: number, stage: string) {
  const tiles = [40, 50, 60, 70, 80, 90, 100, 120, 2]
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = draw(seed, stage + '-tray', 0, i, i + 1)
    ;[tiles[i], tiles[j]] = [tiles[j], tiles[i]]
  }
  return tiles
}

export function safePoints(tiles: number[]) {
  const subtotal = tiles.reduce((sum, n) => (n === 2 ? sum : sum + n), 0)
  return tiles.includes(2) ? subtotal * 2 : subtotal
}
