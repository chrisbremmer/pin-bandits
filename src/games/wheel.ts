import { draw } from './setup'

export const wedges = ['+50', '+100', '+150', '+200', '2×', '3×', 'Reels', 'Safes']

export function wheel(seed: number) {
  const wedge = draw(seed, 'wheel', 0, 0, wedges.length)
  const points = [150, 200, 250, 300, 200, 300, 100, 100][wedge]
  const phase = wedge === 6 ? 'reels' : wedge === 7 ? 'dynamite' : 'done'
  return { wedge, points, phase } as const
}
