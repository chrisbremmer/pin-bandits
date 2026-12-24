import { draw } from './setup'

// Tile markers. Every other number is a cash prize.
export const keg = 1
export const detonator = 2
export const hallTiles = [40, 50, 60, 70, 80, 90, 100, 120, keg]
/** The detonator multiplies the whole haul by this. */
export const boom = 3
export const hallCharges = 3
export const wheelCharges = 2

export const tunnels = [
  { id: 'count', name: 'Counting Room', tiles: [100, 110, 120, 130, 140, 150], charges: 3 },
  { id: 'gems', name: 'Gem Vault', tiles: [60, 70, 80, 90, 130, detonator], charges: 2 },
  { id: 'powder', name: 'Powder Store', tiles: [70, 80, 90, 100, 110, 120], charges: 1 },
] as const
/** The Powder Store fuse always burns through at least this many safes. */
export const fuseMin = 2

function shuffle(tiles: readonly number[], seed: number, stream: string) {
  const out = [...tiles]
  for (let i = out.length - 1; i > 0; i--) {
    const j = draw(seed, stream, 0, i, i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}
export const tray = (seed: number, stage: string) => shuffle(hallTiles, seed, stage + '-tray')
export const chamber = (seed: number, room: number) =>
  shuffle(tunnels[room].tiles, seed, tunnels[room].id + '-chamber')

/** Safes touching this one in the 3 by 3 wall, never diagonally. */
export function beside(index: number) {
  const row = Math.floor(index / 3),
    col = index % 3
  return [
    [row - 1, col],
    [row, col + 1],
    [row + 1, col],
    [row, col - 1],
  ].flatMap(([r, c]) => (r >= 0 && r < 3 && c >= 0 && c < 3 ? [r * 3 + c] : []))
}

/** Safes opened by one charge, in the order they blow. */
export function blastHall(tiles: number[], opened: number[], index: number) {
  if (tiles[index] !== keg) return [index]
  return [index, ...beside(index).filter((i) => !opened[i])]
}

// The six safes sit on one loop: across the top, back along the bottom.
export const fuseLoop = [0, 1, 2, 5, 4, 3]
export const fuseLength = (seed: number) => fuseMin + draw(seed, 'fuse', 0, 0, 7 - fuseMin)
export function blastRoom(seed: number, room: number, index: number) {
  if (tunnels[room].id !== 'powder') return [index]
  const from = fuseLoop.indexOf(index)
  return Array.from({ length: fuseLength(seed) }, (_, i) => fuseLoop[(from + i) % 6])
}

export const cash = (tiles: number[]) => tiles.reduce((sum, n) => sum + (n > detonator ? n : 0), 0)
/** The detonator multiplies the entire haul, front hall included, in any order. */
export function haul(hall: number[], room: number[] = []) {
  return (cash(hall) + cash(room)) * (room.includes(detonator) ? boom : 1)
}
