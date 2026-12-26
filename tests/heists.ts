import { advance, atTunnels, start, unlocked, type Action, type Game, type Mode } from '../src/rules'

/** How many of ten shots each player tells apart before dropping, as in scripts/economy.ts. */
export const people = { newcomer: 1, regular: 2, sharp: 4 }
const rank: Mode[] = ['motherlode', 'reels', 'diamond', 'dynamite', 'wheel', 'getaway']

/** A dealer of whole heists, frame by frame. The same seed always plays the same ones. */
export function crew(s: number) {
  function R(n: number) {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
  }
  function next(g: Game): Action {
    switch (g.phase) {
      case 'getaway':
        if (!R(4)) return { type: 'chase' }
        if (!R(4)) return { type: 'quiet' }
        return { type: 'volley', wide: !!R(2), rail: R(2) ? 1 : -1 }
      case 'gold':
        return { type: 'volley', wide: true, rail: R(2) ? 1 : -1 }
      case 'quiet':
        return { type: 'drop', lane: R(5), rail: R(2) ? 1 : -1 }
      case 'gild':
        return { type: 'gild', cup: R(7) }
      case 'chase':
        return { type: 'steer', lane: R(3) }
      case 'reels':
        return { type: 'spin' }
      case 'wheel':
        return { type: 'wheel' }
      case 'diamond':
        return g.offer.length ? { type: 'upgrade', tool: g.offer[R(g.offer.length)] } : { type: 'respin' }
      case 'dynamite': {
        if (atTunnels(g)) return { type: 'tunnel', room: R(3) }
        const sealed = (g.tunnel < 0 ? g.safes : g.chamber).flatMap((n, i) => (n ? [] : [i]))
        return { type: 'pick', index: sealed[R(sealed.length)] }
      }
      default:
        throw Error(g.phase)
    }
  }
  return function heist(skill: number): Game[] {
    let g = start(R(2 ** 31))
    const frames = [g]
    while (g.phase === 'setup') {
      let best: Game | undefined,
        top = -1
      for (let j = 0; j < skill; j++) {
        const h = advance(g, {
          type: 'drop',
          lane: R(5),
          rail: R(2) ? 1 : -1,
          nudge: [0, 0, 1, -1][R(4)],
        })
        const value = h.setup + 25 * h.tags.length + 20 * unlocked(h.tags).length
        if (value > top) [best, top] = [h, value]
      }
      frames.push((g = best!))
    }
    const open = unlocked(g.tags)
    // Newcomers take a random open door half of the time.
    const mode = skill === 1 && R(2) ? open[R(open.length)] : rank.find((m) => open.includes(m))!
    frames.push((g = advance(g, { type: 'choose', mode })))
    while (g.phase !== 'done') frames.push((g = advance(g, next(g))))
    return frames
  }
}
