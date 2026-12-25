// What a kit asks for before the ball is let go: the tags on the board and the
// rail, the tokens on the plate and the cards worth offering. The rules never
// read this file. It asks the function they pay from, so nothing here can
// promise what a drop does not pay.
import { gadget, halves, kitPays, pays, thumbs, type Gadget, type Heist, type Thumb, type Worth } from './kit'
import { allows, setupDrops } from './twist'
import type { Game } from '../rules'

const lanes = [0, 1, 2, 3, 4]
const sum = (all: number[]) => all.reduce((n, points) => n + points, 0)

const none: Worth = { sure: 0, lift: 0 }
const all = ({ sure, lift }: Worth) => sure + lift
const over = (a: Worth, b: Worth): Worth => ({ sure: a.sure - b.sure, lift: a.lift - b.lift })

/** The gadgets that raise both marks on this drop, and by how much each. */
const raises = (g: Heist, d: Thumb): [name: string, lift: number][] => {
  if (g.phase !== 'setup' || !allows(g, d.lane, d.nudge)) return []
  const paid = kitPays(g, d)
  return (g.twist?.kit ?? []).flatMap((id, i): [string, number][] => {
    const { name, whole } = gadget(id)!
    return paid[i] && !whole ? [[name, paid[i]]] : []
  })
}
/** What the kit makes of the drop as it is set and of each way to set it
 * otherwise. This drop only: the plan for the vault is the player's. */
export function asks(g: Heist, { lane, rail }: Pick<Thumb, 'lane' | 'rail'>) {
  const kit = g.twist?.kit ?? []
  const worth = (lane: number, rail: number, nudge = 0) =>
    g.phase === 'setup' && allows(g, lane, nudge) ? halves(kit, kitPays(g, { lane, rail, nudge })) : none
  const flat = worth(lane, rail)
  const gain = (way: number) => (allows(g, lane, way) ? over(worth(lane, rail, way), flat) : none)
  // The rail is set before anybody can nudge, so each side counts with the nudge
  // that suits it best, against the drop as it is set: who does what the slip says
  // gets that much more. Where the other side would do as well, the rail is not the point.
  const side = (to: number) => {
    const best = [0, -1, 1]
      .map((nudge) => ({ ...worth(lane, to, nudge), nudge }))
      .reduce((a, b) => (all(b) > all(a) ? b : a))
    return all(best) > Math.max(all(flat), all(worth(lane, -to, best.nudge)))
      ? { ...over(best, flat), nudge: best.nudge }
      : { ...none, nudge: 0 }
  }
  return {
    /** From each chute, with the rail as it stands and no nudge. */
    chutes: lanes.map((lane) => worth(lane, rail)),
    /** What the rail to the left and to the right would add, and the nudge it takes. */
    rail: [side(-1), side(1)],
    /** What a nudge to the left and one to the right would add, or take away. */
    nudge: [gain(-1), gain(1)],
    /** What both marks are worth on top, gadget by gadget: with a nudge to the left, with
     * none and with one to the right. */
    raise: [-1, 0, 1].map((way) => raises(g, { lane, rail, nudge: allows(g, lane, way) ? way : 0 })),
    /** The chutes used so far, where the kit minds: a used one is a move back, or the end of a plan. */
    used: awake(g).some((c) => c.family === 'foot') ? lanes.filter((lane) => g.chutes.includes(lane)) : [],
  }
}
/** Whether some way to make this drop wakes a gadget, and so has its slip before the ball is let go. */
export const slipped = ({ chutes, rail, nudge }: ReturnType<typeof asks>) =>
  [...chutes, ...rail, ...nudge].some((worth) => all(worth) > 0)
/** Gadgets that could still pay on this vault and never will again after this drop.
 * One that this very drop pays has not been lost. */
export function lost(g: Heist, d: Thumb): Gadget[] {
  if (g.phase !== 'setup' || !allows(g, d.lane, d.nudge)) return []
  const paid = kitPays(g, d),
    on = after(g, d)
  if (on.landed.length === setupDrops(g.twist)) return []
  const kit = (g.twist?.kit ?? []).map((id) => gadget(id)!),
    up = awake(on)
  return awake(g).filter((c) => !up.includes(c) && !paid[kit.indexOf(c)])
}

/** Whether one gadget reads another. One that pays for the whole vault raises no mark,
 * so there is nothing in it to read. */
const fed = (card: Gadget, by: Gadget) => !by.whole && !!card.reads?.includes(by.family)

/** What each gadget in hand paid outright on the input just settled, read back off the
 * ledger. What the others added is counted up on the glass, with the mark they added it to. */
export const kitPaid = (g: Pick<Game, 'twist' | 'events' | 'actions'>) =>
  (g.twist?.kit ?? []).map((id) =>
    sum(
      g.events
        .filter((e) => e.action === g.actions.length - 1 && gadget(id)!.whole && e.label === gadget(id)!.name)
        .map((e) => e.points),
    ),
  )
/** What each gadget in hand made of the drop just settled, whatever the ball did with it. */
export const woken = (g: Heist) => {
  const all = thumbs(g)
  return pays(g.twist?.kit ?? [], all.at(-1)!, all.slice(0, -1), all.length === setupDrops(g.twist))
}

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
  const past = thumbs(g),
    // An open chute nobody has used is open under every contract.
    open = lanes.filter((lane) => allows(g, lane, 0) && !g.chutes.includes(lane))
  for (const lane of feet ? lanes : open.slice(0, 1))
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
    const food = thumbed.filter((o) => fed(c, o))
    // One that takes two at a time needs two that can pay on the same drop.
    return c.times!(1)
      ? food.length > 0
      : food.some((a, i) => food.slice(i + 1).some((b) => possible(g, [a, b])))
  })
}

/** A vault with nothing on it but a kit. */
const bench = (kit: string[]): Heist => ({
  phase: 'setup',
  setup: 0,
  tags: [],
  nudged: 0,
  chutes: [],
  landed: [],
  actions: [],
  twist: { id: 'bench', name: 'A Bench', blurb: 'A bench.', kit },
})
const known = new Map<string, boolean>()
function once(key: string, work: () => boolean) {
  if (!known.has(key)) known.set(key, work())
  return known.get(key)!
}
/** Whether some drop of a vault pays both. */
const pair = (a: Gadget, b: Gadget) => once('pair ' + [a.id, b.id].sort(), () => possible(bench([]), [a, b]))
/** What a kit gadget has to read in a kit. One that takes two at a time reads only
 * those that can pay on the same drop as another. */
export function food(card: Gadget, kit: string[]) {
  const all = kit.map((id) => gadget(id)!).filter((c) => fed(card, c))
  return !card.reads || card.times!(1) ? all : all.filter((a) => all.some((b) => a !== b && pair(a, b)))
}
/** Whether a card is any use to somebody who holds this kit. Only a gadget that reads
 * others can fail to be: it needs something to read. */
export const useful = (card: Gadget, kit: string[]) =>
  !card.reads || once([card.id, ...kit].join(), () => awake(bench([...kit, card.id])).includes(card))
/** The gadgets of a kit that no vault can pay as well as this one: what wakes the
 * one puts the other to sleep. */
export const fights = (card: Gadget, kit: string[]) =>
  kit
    .map((id) => gadget(id)!)
    .filter((c) => c.earns && card.earns && !once('both ' + [c.id, card.id].sort(), () => both(c, card)))
/** Whether four drops can pay each of the two at least once. */
function both(a: Gadget, b: Gadget, g = bench([]), had = [false, false]): boolean {
  if (had[0] && had[1]) return true
  const last = setupDrops(g.twist) - g.landed.length - 1
  if (last < 0) return false
  const past = thumbs(g),
    hands = a.family === 'hand' || b.family === 'hand',
    feet = a.family !== 'hand' || b.family !== 'hand'
  for (const lane of feet ? lanes : [0])
    for (const nudge of hands ? [0, -1, 1] : [0])
      for (const rail of hands ? [-1, 1] : [1]) {
        const d = { lane, rail, nudge }
        const now = [a, b].map((c, i) => had[i] || c.earns!(d, past, !last))
        if (both(a, b, after(g, d), now)) return true
      }
  return false
}
