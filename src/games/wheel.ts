import { draw } from './setup'

export interface Wedge {
  label: string
  add: number
  /** Multiplies everything the wheel has paid so far. */
  times: number
  key: boolean
  child?: 'reels' | 'dynamite'
}
const plus = (add: number, key = false): Wedge => ({ label: '+' + add, add, times: 1, key })
const by = (times: number, key = false): Wedge => ({ label: '×' + times, add: 0, times, key })
const game = (label: string, child: 'reels' | 'dynamite'): Wedge => ({
  label,
  add: 150,
  times: 1,
  key: false,
  child,
})

/** Outer wheel, middle ring, inner ring. Wedges on one ring are equally wide
 * and equally likely. A key wedge pays and opens the next ring. No wedge on
 * any ring can lower the prize. */
export const rings: Wedge[][] = [
  [
    plus(250, true),
    plus(300),
    plus(200, true),
    game('Reels', 'reels'),
    plus(250, true),
    plus(350),
    plus(200, true),
    game('Safes', 'dynamite'),
  ],
  [plus(200, true), by(2), plus(150, true), plus(300), by(2, true), plus(250)],
  [by(2), plus(500), by(3), plus(400)],
]
export const ringNames = ['Outer wheel', 'Brass ring', 'Ruby heart']

export function wheel(seed: number, ring: number, pot: number) {
  const index = draw(seed, 'wheel', ring, 0, rings[ring].length)
  const wedge = rings[ring][index]
  return {
    index,
    wedge,
    points: wedge.add + pot * (wedge.times - 1),
    phase: wedge.child ?? (wedge.key ? 'wheel' : 'done'),
  } as const
}
