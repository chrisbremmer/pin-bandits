import { counts, cups } from './setup'

export interface Landing {
  cup: number
  hits: number[]
  /** Machines, split balls' cups and neon multipliers. */
  tricks?: number
  branches?: { cup: number }[]
}

/** Shared settlement for setup, volley, precision and the gilded volley.
 * Any ball, launched or split, can find the gilded cup, once. The objective
 * can pay only on a transition to complete. */
export function settle(
  paths: Landing[],
  route: 'setup' | 'quiet' | 'volley',
  tags: number[],
  prior: number[] = [],
  gold = -1,
) {
  const setup = route === 'setup'
  const seen = new Set(setup ? tags : prior)
  let pins = 0
  let pockets = 0
  for (const path of paths) {
    pockets += cups[path.cup]
    for (const id of path.hits) {
      if (seen.has(id)) continue
      seen.add(id)
      pins += !setup && tags.includes(id) ? 50 : 20
    }
  }
  const tricks = paths.reduce((n, p) => n + (p.tricks ?? 0), 0)
  pockets += tricks
  const hits = [...seen]
  const complete = (ids: number[]) =>
    route === 'quiet' ? counts(ids).includes(3) : counts(ids).every(Boolean)
  const objective = !setup && complete(hits) && !complete(prior) ? 100 : 0
  const gilded =
    gold >= 0 && paths.some((p) => p.cup === gold || p.branches?.some((b) => b.cup === gold)) ? 50 : 0
  return { hits, pins, tricks, pockets, objective, gilded, points: pins + pockets + objective + gilded }
}
