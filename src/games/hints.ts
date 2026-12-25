// What a kit asks for before the ball is let go: the tags on the board and the
// rail, the tokens on the plate and the cards worth offering. The rules never
// read this file. It asks the function they pay from, so nothing here can
// promise what a drop does not pay.
import { gadget, kitPays, thumbs, type Gadget, type Heist, type Thumb } from './kit'
import { allows, setupDrops } from './twist'
import type { Game } from '../rules'

const lanes = [0, 1, 2, 3, 4]
const sum = (all: number[]) => all.reduce((n, points) => n + points, 0)

/** What the kit pays for the drop as it is set and for each way to set it
 * otherwise. This drop only: the plan for the vault is the player's. */
export function asks(g: Heist, { lane, rail }: Pick<Thumb, 'lane' | 'rail'>) {
  const pay = (lane: number, rail: number, nudge = 0) =>
    g.phase === 'setup' && allows(g, lane, nudge) ? sum(kitPays(g, { lane, rail, nudge })) : 0
  const flat = pay(lane, rail)
  const gain = (way: number) => (allows(g, lane, way) ? pay(lane, rail, way) - flat : 0)
  // The rail is set before anybody can nudge, so each side counts with the nudge
  // that suits it best, against the drop as it is set: who does what the slip says
  // gets that much more. Where the other side would do as well, the rail is not the point.
  const side = (to: number) => {
    const { points, nudge } = [0, -1, 1]
      .map((nudge) => ({ points: pay(lane, to, nudge), nudge }))
      .reduce((a, b) => (b.points > a.points ? b : a))
    return points > Math.max(flat, pay(lane, -to, nudge))
      ? { points: points - flat, nudge }
      : { points: 0, nudge: 0 }
  }
  return {
    /** From each chute, with the rail as it stands and no nudge. */
    chutes: lanes.map((lane) => pay(lane, rail)),
    /** What the rail to the left and to the right would add, and the nudge it takes. */
    rail: [side(-1), side(1)],
    /** What a nudge to the left and one to the right would add, or take away. */
    nudge: [gain(-1), gain(1)],
  }
}

/** What each gadget in hand paid on the input just settled, read back off the ledger. */
export const kitPaid = (g: Pick<Game, 'twist' | 'events' | 'actions'>) =>
  (g.twist?.kit ?? []).map((id) =>
    sum(
      g.events
        .filter((e) => e.action === g.actions.length - 1 && e.label === gadget(id)!.name)
        .map((e) => e.points),
    ),
  )

/** The heist one drop further on, as far as a gadget can see it. */
const after = (g: Heist, d: Thumb): Heist => ({
  ...g,
  nudged: g.nudged + Math.abs(d.nudge),
  chutes: [...g.chutes, d.lane],
  landed: [...g.landed, 0],
  actions: [...g.actions, { type: 'drop', ...d }],
})
/** Whether any drop still to come can pay all of these cards at once. Only what
 * they look at is tried: one that watches the hands does not mind the chute. */
function possible(g: Heist, cards: Gadget[]): boolean {
  const left = setupDrops(g.twist) - g.landed.length
  if (left < 1) return false
  const hands = cards.some((c) => c.family === 'hand'),
    feet = cards.some((c) => c.family !== 'hand')
  const past = thumbs(g)
  for (const lane of feet ? lanes : lanes.filter((n) => !g.chutes.includes(n)).slice(0, 1))
    for (const rail of hands ? [-1, 1] : [1])
      for (const nudge of hands ? [0, -1, 1] : [0]) {
        if (!allows(g, lane, nudge)) continue
        const d = { lane, rail, nudge }
        if (cards.every((c) => c.earns!(d, past, left === 1)) || possible(after(g, d), cards)) return true
      }
  return false
}
/** The gadgets of a kit that can still pay on this vault. The rest have been put
 * to sleep, by tonight's contract or by a drop already made. */
export function awake(g: Heist): Gadget[] {
  const kit = (g.twist?.kit ?? []).map((id) => gadget(id)!)
  const thumbed = kit.filter((c) => c.earns && possible(g, [c]))
  return kit.filter((c) => {
    if (!c.reads) return thumbed.includes(c)
    const food = thumbed.filter((o) => c.reads!.includes(o.family))
    // One that takes two at a time needs two that can pay on the same drop.
    return c.times!(1)
      ? food.length > 0
      : food.some((a, i) => food.slice(i + 1).some((b) => possible(g, [a, b])))
  })
}

/** What a kit gadget reads in a kit. */
export const food = (card: Gadget, kit: string[]) =>
  kit.map((id) => gadget(id)!).filter((c) => card.reads?.includes(c.family))
const known = new Map<string, boolean>()
/** Whether a card is any use to somebody who holds this kit. Only a gadget that reads
 * others can fail to be: it needs something to read. */
export function useful(card: Gadget, kit: string[]) {
  if (!card.reads) return true
  const key = [card.id, ...kit].join()
  let fine = known.get(key)
  if (fine === undefined) {
    const bench = { phase: 'setup', setup: 0, tags: [], nudged: 0, chutes: [], landed: [], actions: [] }
    const twist = { id: 'bench', name: 'A Bench', blurb: 'A bench.', kit: [...kit, card.id] }
    fine = awake({ ...bench, twist }).includes(card)
    known.set(key, fine)
  }
  return fine
}
