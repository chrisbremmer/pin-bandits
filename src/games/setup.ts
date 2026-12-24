export const titles = {
  getaway: 'Getaway',
  reels: 'The Vault Reels',
  dynamite: 'Dynamite',
  diamond: 'Diamond Lock',
  wheel: 'The Big Score',
  motherlode: 'The Motherlode',
}

export type Mode = keyof typeof titles
export const cups = [100, 50, 20, 10, 20, 50, 100]

/** Distinct tags of nine that open the Motherlode. Seven always include one of
 * each type, so this door never opens without the Big Score beside it. */
export const motherlodeTags = 7

export function counts(pins: number[]) {
  const n = [0, 0, 0]
  for (const pin of new Set(pins)) n[Math.floor(pin / 3)]++
  return n
}

export function unlocked(tags: number[]): Mode[] {
  const n = counts(tags)
  const doors: Mode[] = ['getaway']
  if (n[0] === 3) doors.push('reels')
  if (n[1] === 3) doors.push('diamond')
  if (n[2] === 3) doors.push('dynamite')
  if (n.every(Boolean)) {
    doors.push('wheel')
  }
  if (n[0] + n[1] + n[2] >= motherlodeTags) doors.push('motherlode')
  return doors
}

// One deterministic integer draw per named coordinate. Order-independent
// draws prevent a reel hold or animation skip from moving unrelated stops.
export function draw(seed: number, stream: string, turn: number, cell: number, size: number) {
  let h = seed | 0
  for (let i = 0; i < stream.length; i++) h = Math.imul(h ^ stream.charCodeAt(i), 16777619)
  h = Math.imul(h ^ turn, 16777619) ^ cell
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return Math.floor((((h ^ (h >>> 16)) >>> 0) * size) / 4294967296)
}
