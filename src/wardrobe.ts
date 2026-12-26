import { health } from './bank'
import type { Game } from './rules'
import type { Mode } from './games/setup'

// Cosmetics are earned by finishing heists. Nothing here is bought, timed, or
// taken away, and nothing here changes a drop. The store holds what happened;
// ownership is always worked out from it, so there is no list to go stale.
export type OutfitId = 'overalls' | 'showman' | 'pirate' | 'astronaut' | 'imp'
export type TrailId = 'chrome' | 'neon' | 'bubbles' | 'ember' | 'stardust' | 'confetti' | 'gold'

export interface Stats {
  heists: number
  haul: number
  best: number
  tags: number
  wins: number
  /** Finished heists per location, in venue order. */
  venues: number[]
  modes: Mode[]
}
export interface Store {
  v: 1
  outfit: OutfitId
  trail: TrailId
  stats: Stats
  /** Fingerprints of recent finished runs, so a receipt can never pay twice. */
  seen: string[]
}
export interface Item<Id extends string = OutfitId | TrailId> {
  id: Id
  kind: 'outfit' | 'trail'
  name: string
  /** What to do, written so it still reads well once it is done. */
  goal: string
  need: number
  have: (s: Stats) => number
}
export interface Trail extends Item<TrailId> {
  /** One to three hex colours, brightest first. */
  colors: string[]
}
export interface Progress {
  item: Item
  have: number
  need: number
  earned: boolean
}

const free = () => 0
export const allModes: Mode[] = ['getaway', 'reels', 'dynamite', 'diamond', 'wheel', 'motherlode']
const outfit = (id: OutfitId, name: string, goal: string, need: number, have: Item['have']) => ({
  id,
  kind: 'outfit' as const,
  name,
  goal,
  need,
  have,
})
const trail = (
  id: TrailId,
  name: string,
  colors: string[],
  goal: string,
  need: number,
  have: Item['have'],
): Trail => ({ id, kind: 'trail', name, colors, goal, need, have })

export const outfits: Item<OutfitId>[] = [
  outfit('overalls', 'Overalls', 'The working bandit’s uniform', 0, free),
  outfit('showman', 'Showman', 'Finish a heist in Neon Vegas', 1, (s) => s.venues[1]),
  outfit('pirate', 'Captain', 'Haul 3,000 points in all', 3000, (s) => s.haul),
  outfit(
    'astronaut',
    'Astronaut',
    'Finish a heist at every location',
    5,
    (s) => s.venues.filter(Boolean).length,
  ),
  outfit('imp', 'Imp', 'Open the Motherlode', 1, (s) => Number(s.modes.includes('motherlode'))),
]
export const trails: Trail[] = [
  trail('chrome', 'Chrome', ['#ffffff', '#a9d3e0', '#5d8ea3'], 'Standard issue steel', 0, free),
  trail(
    'bubbles',
    'Bubbles',
    ['#e9fffb', '#69e4e6', '#2795bd'],
    'Finish a heist in Pirate’s Cove',
    1,
    (s) => s.venues[2],
  ),
  trail(
    'ember',
    'Ember',
    ['#fff0a3', '#ff8b2b', '#d8310f'],
    'Finish a heist in the Underworld',
    1,
    (s) => s.venues[4],
  ),
  trail('neon', 'Neon', ['#ffe3fb', '#ff4fae', '#35f0ff'], 'Score 1,000 in one heist', 1000, (s) => s.best),
  trail(
    'confetti',
    'Tickets',
    ['#fff0bd', '#ef4a24', '#1bb7a0'],
    'Tag eight symbols in one heist',
    8,
    (s) => s.tags,
  ),
  trail(
    'stardust',
    'Stardust',
    ['#ffffff', '#c9a7ff', '#6d6bea'],
    'Play all six bonuses',
    6,
    (s) => s.modes.length,
  ),
  trail(
    'gold',
    'Gold',
    ['#fff6c4', '#ffc548', '#b9650f'],
    'Beat a friend’s challenge score',
    1,
    (s) => s.wins,
  ),
]
const items: Item[] = [...outfits, ...trails]

const whole = (n: unknown, max = 1e9) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(max, Math.max(0, Math.floor(n))) : 0
const record = (x: unknown): Record<string, unknown> =>
  x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {}
const list = (x: unknown): unknown[] => (Array.isArray(x) ? x : [])

/** Rebuild a store from untrusted text. Anything unreadable falls back to its
 * starting value without discarding the parts that are still good. */
export function loadWardrobe(raw?: string | null): Store {
  let data: Record<string, unknown> = {}
  try {
    data = record(JSON.parse(raw || '{}'))
  } catch {
    /* start fresh */
  }
  const s = record(data.stats)
  const venues = list(s.venues)
  const store: Store = {
    v: 1,
    outfit: 'overalls',
    trail: 'chrome',
    stats: {
      heists: whole(s.heists),
      haul: whole(s.haul),
      best: whole(s.best),
      tags: whole(s.tags, 9),
      wins: whole(s.wins),
      venues: [0, 1, 2, 3, 4].map((i) => whole(venues[i])),
      modes: allModes.filter((m) => list(s.modes).includes(m)),
    },
    seen: list(data.seen)
      .filter((x): x is string => typeof x === 'string' && x.length < 24)
      .slice(-200),
  }
  equip(store, String(data.outfit))
  equip(store, String(data.trail))
  return store
}
/** Whether a stored wardrobe can be read, before anything is written over it. */
export const wardrobeHealth = (raw?: string | null) =>
  health(raw, (x) => !!x.stats && typeof x.stats === 'object')
export const saveable = (store: Store) => JSON.stringify(store)

export function progress(store: Store): Progress[] {
  return items.map((item) => {
    const have = Math.min(item.need, item.have(store.stats))
    return { item, have, need: item.need, earned: have >= item.need }
  })
}
export const owns = (store: Store, id: string) => progress(store).some((p) => p.item.id === id && p.earned)

/** Wear an outfit or load a trail. False when it is unknown or still locked. */
export function equip(store: Store, id: string): boolean {
  const item = items.find((x) => x.id === id)
  if (!item || !owns(store, id)) return false
  if (item.kind === 'outfit') store.outfit = item.id as OutfitId
  else store.trail = item.id as TrailId
  return true
}
export const trailColors = (store: Store) => trails.find((t) => t.id === store.trail)!.colors

function fingerprint(g: Game) {
  const text = g.seed + JSON.stringify(g.actions)
  let a = 0xdeadbeef,
    b = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36)
}

/** Count one finished heist and return whatever it just earned. Practice,
 * unfinished games and runs already counted leave the store untouched. */
export function recordRun(store: Store, g: Game, opts: { rivalScore?: number } = {}): Item[] {
  if (g.practice || g.phase !== 'done' || !g.mode) return []
  const id = fingerprint(g)
  if (store.seen.includes(id)) return []
  const before = new Set(
    progress(store)
      .filter((p) => p.earned)
      .map((p) => p.item.id),
  )
  const s = store.stats,
    score = g.setup + g.bonus
  store.seen = [...store.seen, id].slice(-200)
  s.heists++
  s.haul += score
  s.best = Math.max(s.best, score)
  s.tags = Math.max(s.tags, new Set(g.tags).size)
  s.venues[(g.seed >>> 0) % s.venues.length]++
  s.modes = allModes.filter((m) => m === g.mode || s.modes.includes(m))
  if (opts.rivalScore !== undefined && score > opts.rivalScore) s.wins++
  return progress(store)
    .filter((p) => p.earned && !before.has(p.item.id))
    .map((p) => p.item)
}

const number = (n: number) => n.toLocaleString('en-US')
const swatch = (colors: string[]) =>
  `<i class="pw-ball" style="--a:${colors[0]};--b:${colors[1] ?? colors[0]};--c:${colors[2] ?? colors.at(-1)}"><s></s><s></s><s></s><s></s><b></b></i>`
const art = (item: Item) =>
  item.kind === 'outfit'
    ? `<i class="pw-art pw-${item.id}"></i>`
    : swatch(trails.find((t) => t.id === item.id)!.colors)

/** The costume rack. Buttons use the dialog's data-cmd convention. */
export function wardrobePanel(store: Store): string {
  const slot = ({ item, have, need, earned }: Progress) => {
    const cmd = (item.kind === 'outfit' ? 'wear:' : 'trail:') + item.id
    const on = store.outfit === item.id || store.trail === item.id
    const foot = earned
      ? `<small>${on ? (item.kind === 'outfit' ? 'Wearing' : 'Loaded') : item.kind === 'outfit' ? 'Wear' : 'Use'}</small>`
      : `<small class="pw-goal">${item.goal}</small><span class="pw-bar"><u style="--p:${have / need}"></u><em>${number(have)} / ${number(need)}</em></span>`
    return `<button type="button" class="pw-slot pw-${item.kind}${on ? ' pw-on' : ''}${earned ? '' : ' pw-locked'}" data-cmd="${cmd}" ${earned ? `aria-pressed="${on}"` : 'disabled'}>${art(item)}<strong>${item.name}</strong>${foot}</button>`
  }
  const all = progress(store)
  const row = (kind: Item['kind']) =>
    all
      .filter((p) => p.item.kind === kind)
      .map(slot)
      .join('')
  const got = all.filter((p) => p.earned).length
  return `<h2>Wardrobe</h2><p class="pw-intro">Earned by playing. ${got} of ${all.length} collected.</p><div class="pw-rack pw-outfits">${row('outfit')}</div><h3>Ball trails</h3><div class="pw-rack pw-trails">${row('trail')}</div>`
}

/** A receipt strip for newly earned items; empty when there are none. */
export function earnedPanel(found: Item[]): string {
  if (!found.length) return ''
  return `<div class="pw-news">${found
    .map((item) => {
      const cmd = (item.kind === 'outfit' ? 'wear:' : 'trail:') + item.id
      return `<button type="button" class="pw-new" data-cmd="${cmd}">${art(item)}<span><small>New ${item.kind === 'outfit' ? 'costume' : 'ball trail'}</small><strong>${item.name}</strong></span><b>${item.kind === 'outfit' ? 'Wear' : 'Use'}</b></button>`
    })
    .join('')}</div>`
}
