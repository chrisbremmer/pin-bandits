import { draw } from './setup'

/** Fifteen sockets, five to a row. The outer columns start bolted shut. */
export const sockets = 15
export const wing = (i: number) => i % 5 === 0 || i % 5 === 4
export const tools = [
  { id: 'wings', name: 'Side Wings', text: 'Open six more sockets' },
  { id: 'cut', name: 'Fine Cut', text: '+40 on every diamond, now and later' },
  { id: 'loupe', name: 'Lucky Loupe', text: 'Sockets fill 1 in 5, not 1 in 8' },
  { id: 'magpie', name: 'Magpie', text: 'Next diamond sweeps the tray' },
] as const
/** An upgrade is offered before the first respin and again at these counts. */
export const milestones = [1, 5, 9]
export const maxRespins = 7
export const odds = 8
export const loupeOdds = 5
export const lives = 3
export const sweepOdds = 25
export const carats = [10, 20, 20, 30, 40, 60]
export const cutBonus = 40
export const fullBonus = [250, 600]

export interface Tray {
  diamonds: number[]
  tools: number[]
  sweepers: number[]
  left: number
  respins: number
  /** The Magpie upgrade is waiting for its next diamond. */
  magpie: boolean
}

export const emptyTray = (): Tray => ({
  diamonds: Array.from({ length: sockets }, (_, i) => (i === 7 ? 30 : 0)),
  tools: [],
  sweepers: [],
  left: lives,
  respins: 0,
  magpie: false,
})
export const has = (t: { tools: number[] }, id: (typeof tools)[number]['id']) =>
  t.tools.some((n) => tools[n].id === id)
export const usable = (t: { tools: number[] }, i: number) => has(t, 'wings') || !wing(i)
export const count = (t: { diamonds: number[] }) => t.diamonds.filter(Boolean).length
export const isFull = (t: Tray) => t.diamonds.every((n, i) => n > 0 || !usable(t, i))
export const worth = (t: Tray) => t.diamonds.reduce((a, b) => a + b, 0)
export const chance = (t: { tools: number[] }) => (has(t, 'loupe') ? loupeOdds : odds)

/** Upgrades waiting to be chosen, or none. Each tool can be taken once. The
 * Magpie appears from the second offer, when there is a tray worth sweeping. */
export function offers(t: Tray): number[] {
  if (t.tools.length >= milestones.length || count(t) < milestones[t.tools.length] || isFull(t)) return []
  return [0, 1, 2, 3].filter((n) => !t.tools.includes(n) && (n !== 3 || t.tools.length > 0))
}

export function upgrade(t: Tray, tool: number): Tray {
  const next: Tray = { ...t, tools: [...t.tools, tool] }
  const id = tools[tool].id
  if (id === 'cut') next.diamonds = t.diamonds.map((n) => (n ? n + cutBonus : 0))
  if (id === 'magpie') next.magpie = true
  return next
}

export interface Landing {
  index: number
  /** The diamond's own value. */
  value: number
  /** What it swept from the rest of the tray, on top of its own value. */
  sweep: number
}

/** One respin. Diamonds land first, then collectors sweep in socket order.
 * A sweep adds a copy of every other value. Nothing leaves the tray. */
export function respin(seed: number, before: Tray) {
  const landed: Landing[] = []
  const diamonds = [...before.diamonds]
  let magpie = before.magpie
  const collectors: number[] = []
  diamonds.forEach((value, i) => {
    if (value || !usable(before, i) || draw(seed, 'lock', before.respins, i, chance(before))) return
    diamonds[i] =
      carats[draw(seed, 'carat', before.respins, i, carats.length)] + (has(before, 'cut') ? cutBonus : 0)
    landed.push({ index: i, value: diamonds[i], sweep: 0 })
    if (magpie || !draw(seed, 'sweep', before.respins, i, sweepOdds)) collectors.push(i)
    magpie = false
  })
  for (const i of collectors) {
    const sweep = diamonds.reduce((sum, n, j) => (j === i ? sum : sum + n), 0)
    diamonds[i] += sweep
    landed.find((l) => l.index === i)!.sweep = sweep
  }
  const after: Tray = {
    ...before,
    diamonds,
    sweepers: [...before.sweepers, ...collectors],
    left: landed.length ? lives : before.left - 1,
    respins: before.respins + 1,
    magpie,
  }
  const full = isFull(after)
  const done = full || !after.left || after.respins === maxRespins
  const bonus = full ? fullBonus[Number(has(after, 'wings'))] : 0
  return { tray: after, landed, full, done, bonus, points: done ? worth(after) + bonus : 0 }
}
