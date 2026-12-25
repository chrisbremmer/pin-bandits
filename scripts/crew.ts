// The people who play the Job in `npm run job`.
//
// Nobody here is told where the ball in hand will land. What they know of a
// location is what a regular picks up there: how each of its thirty drops came
// out on the five layouts that are not on the table. What they read is on the
// screen: the marks, the open doors, the slips on the chutes and the kit. With the
// aim line on, as a job starts, they also see which symbols each chute is sure to
// light above the gate, and still nothing of what comes after it.
import { aim } from '../src/aim'
import { initPhysics } from '../src/physics'
import { advance, atTunnels, start, type Action, type Game, type Mode } from '../src/rules'
import { shoot } from '../src/shot'
import { counts } from '../src/games/setup'
import { gadgets, kitPays, markPay, thumbs, type Family, type Gadget, type Thumb } from '../src/games/kit'
import { allows, jobMet, openDoors, price, twistById, type Twist } from '../src/games/twist'
import { chance, half } from '../src/games/odds'
import * as job from '../src/job'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'
await initPhysics()
/** Dealing a vault reads 120 shots. The table holds every one of them already. */
export const cased = reader(table.shots)

export interface Player {
  name: string
  /** Drops played without looking at a thing, in a hundred. */
  blind: number
  /** What the others go by: nothing but the Drop button, the slips on the chutes,
   * the board alone, the board and what the kit pays on this drop, or the kit's
   * whole route as well. */
  by: 'button' | 'slips' | 'board' | 'kit' | 'route'
  /** Has the aim line on, and reads what it lights. */
  line?: boolean
  /** Reads the kit and never the board. */
  hooded?: boolean
  /** Takes any gadget, and any open door half of the time. */
  green?: boolean
}
export const newcomer: Player = { name: 'Newcomer', blind: 50, by: 'slips', green: true }
export const regular: Player = { name: 'Regular', blind: 20, by: 'kit' }
export const sharp: Player = { name: 'Sharp', blind: 0, by: 'route' }
/** The regular again, who holds the same gadgets and never looks at them. */
export const heedless: Player = { name: 'Regular, kit ignored', blind: 20, by: 'board' }
/** Knows no location at all, and takes the chute whose slip is worth the most, every time:
 * by the number on it alone, or with the symbols the line puts beside it. */
export const counter: Player = { name: 'Highest number', blind: 0, by: 'slips' }
export const follower: Player = { ...counter, name: 'Follows the line', line: true }
/** The regular who does whatever the kit pays best, and never looks at the board. */
export const hooded: Player = { name: 'Regular, board ignored', blind: 20, by: 'kit', hooded: true }
/** Taps Drop, and nothing else. Picks the gadgets that pay the most for that. */
export const thumb: Player = { name: 'Drop button only', blind: 0, by: 'button' }

export type Dice = (n: number) => number
export function dice(seed: number): Dice {
  let s = seed | 0
  return (n) => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
  }
}

// ─────────────── what a location teaches

const range = (n: number) => Array.from({ length: n }, (_, i) => i)
const grips = [-1, 1].flatMap((rail) => [0, -1, 1].map((nudge) => ({ rail, nudge })))
/** The thirty drops: a chute, then a grip on the rail and the nudge. */
const all: Thumb[] = range(5).flatMap((lane) => grips.map((grip) => ({ lane, ...grip })))
const index = (d: Thumb) => d.lane * 6 + grips.findIndex((g) => g.rail === d.rail && g.nudge === d.nudge)
const steps = 4
const shots = range(30 * steps * all.length).map((at) => {
  const { lane, rail, nudge } = all[at % 30]
  return cased(Math.floor(at / 120), Math.floor(at / 30) % steps, lane, rail, nudge)
})
const bits = (ids: number[]) => ids.reduce((mask, id) => mask | (1 << id), 0)
const struck = shots.map((s) => bits(s.hits))
/** What the line of a chute lights. It ends above the rail and the nudge, so all six grips share it. */
const line = range(30 * steps * 5).map((at) =>
  bits(aim(shoot(Math.floor(at / 20), Math.floor(at / 5) % steps, at % 5, 1, 0)).pins.map(({ id }) => id)),
)
const lined = (board: number, step: number, drop: number) =>
  line[(board * steps + step) * 5 + Math.floor(drop / 6)]
/** The top row. A ball meets it above the gate or not at all, and the line goes that far. */
const top = bits([0, 3, 6])
const found = shots.map((s) => bits([s.cup, ...s.branches.map((b) => b.cup)]))
const ids = range(512).map((mask) => range(9).filter((id) => mask & (1 << id)))

/** Remembers what it worked out. One that can be asked for tens of thousands of
 * things forgets them all at so many and starts again. */
function memo<K, V>(work: (key: K) => V, name = (key: K) => String(key), most = Infinity) {
  const known = new Map<string, V>()
  return (key: K) => {
    const id = name(key)
    if (!known.has(id)) {
      if (known.size >= most) known.clear()
      known.set(id, work(key))
    }
    return known.get(id)!
  }
}
const contract = (id: string): Twist => ({
  ...(twistById(id) ?? { id: 'no-contract', name: 'No Contract', blurb: 'None.' }),
  getaway: job.getaway,
})
/** What every shot pays for its cup and its machines under a contract. */
const priced = memo((id: string) =>
  shots.map((s) => {
    const { face, tricks } = price(contract(id), s)
    return face + tricks
  }),
)
/** Four blind drops, over and over at one location: the tags after each. */
const walks = memo((venue: number) => {
  const roll = dice(venue + 1)
  return range(20000).map(() => {
    const board = venue + 5 * roll(6)
    const masks = [0]
    for (let step = 0; step < steps; step++)
      masks.push(masks[step] | struck[(board * steps + step) * 30 + roll(30)])
    return masks
  })
})
/** What the best door pays on average once the drops are done, and with it what a
 * contract about tags pays, from any tags and with so many drops to go. */
const prospects = memo(
  ([venue, id]: [number, string]) => {
    const twist = contract(id)
    const average = memo((mode: Mode) =>
      range(700).reduce((sum, i) => sum + 10 * chance(mode, venue, twist, 10 * i + 10), 0),
    )
    const bank = ids.map((tags) => {
      const met = twist.job && jobMet(twist.job, { tags, setup: 0, landed: [] })
      return (
        Math.max(...openDoors({ tags, twist, setup: 0 }).map(average)) + (met ? (twist.job!.pay ?? 0) : 0)
      )
    })
    return range(steps).map((left) => {
      if (!left) return bank
      const seen = new Map<string, [sum: number, n: number]>()
      for (const masks of walks(venue)) {
        const key = counts(ids[masks[steps - left]]).join()
        const [sum, n] = seen.get(key) ?? [0, 0]
        seen.set(key, [sum + bank[masks[steps]], n + 1])
      }
      return ids.map((tags, mask) => {
        const [sum, n] = seen.get(counts(tags).join()) ?? [bank[mask], 1]
        return sum / n
      })
    })
  },
  (key) => key.join(),
)

/** One vault as these people see it. */
export interface Spot {
  board: number
  contract: string
  marks: number[][]
  /** Nudges the house allows. */
  nudges: number
  /** The chute the watchman sits at. */
  watch?: number
}
export const spot = (v: job.Vault): Spot => ({
  board: v.seed % 30,
  contract: v.contract?.id ?? '',
  marks: v.twist.marks!,
  nudges: v.contract?.nudges ?? steps,
  watch: v.twist.watch,
})
/** What these symbols pay on this drop: each new one, and the one with the ring. Every
 * gadget that pays raises both marks. */
const signs = (at: Spot, step: number, tags: number, mask: number, paying: number) =>
  20 * ids[mask & ~tags].length +
  (mask & (1 << at.marks[step][0]) ? markPay.symbol + paying * markPay.raise : 0)
/** What a shot pays on this drop, kit aside, and the tags it leaves. */
const outcome = (at: Spot, step: number, tags: number, shot: number, paying = 0): [number, number] => [
  priced(at.contract)[shot] +
    signs(at, step, tags, struck[shot], paying) +
    (found[shot] & (1 << at.marks[step][1]) ? markPay.cup + paying * markPay.raise : 0),
  tags | struck[shot],
]
/** The twenty times each drop was seen here before: every ball on the five layouts
 * of the location that are not on the table tonight. */
const seen = memo((board: number) =>
  all.map((_, drop) =>
    range(30)
      .filter((other) => other !== board && other % 5 === board % 5)
      .flatMap((other) => range(steps).map((step) => (other * steps + step) * 30 + drop)),
  ),
)
const mean = (list: number[]) => list.reduce((sum, n) => sum + n, 0) / list.length
/** What a drop would light on this board if it went as one of those did. With the
 * line on, the top row is no guess: it is tonight's. */
const lights = (board: number, step: number, drop: number, shot: number, line = false) =>
  line ? (struck[shot] & ~top) | lined(board, step, drop) : struck[shot]
/** How often each drop found a cup there. */
const cupRate = memo(
  ([board, id]: [number, number]) =>
    seen(board).map((past) => mean(past.map((shot) => (found[shot] >> id) & 1))),
  (key) => key.join(),
)
/** How often it would light a symbol. */
const rate = memo(
  ([board, step, id, line]: [number, number, number, boolean?]) =>
    seen(board).map((past, drop) =>
      mean(past.map((shot) => (lights(board, step, drop, shot, line) >> id) & 1)),
    ),
  (key) => key.join(),
)
/** What each drop would pay without the marks, and what the doors come to after it. */
const habit = memo(
  ([id, board, step, tags, line]: [string, number, number, number, boolean?]) => {
    const doors = prospects([board % 5, id])[steps - 1 - step]
    return seen(board).map((past, drop) =>
      mean(
        past.map((shot) => {
          const lit = lights(board, step, drop, shot, line)
          return priced(id)[shot] + 20 * ids[lit & ~tags].length + doors[tags | lit]
        }),
      ),
    )
  },
  (key) => key.join(),
)
/** What each of the thirty drops is worth on the board, as somebody who knows the
 * location would put it, with the line or without, and with so many gadgets paying on it. */
function board(p: Player, at: Spot, step: number, tags: number, paying = (_drop: number) => 0): number[] {
  const [symbol, cup] = at.marks[step]
  const ring = rate([at.board, step, symbol, p.line]),
    frame = cupRate([at.board, cup])
  return habit([at.contract, at.board, step, tags, p.line]).map((worth, drop) => {
    const more = paying(drop) * markPay.raise
    return worth + ring[drop] * (markPay.symbol + more) + frame[drop] * (markPay.cup + more)
  })
}

// ─────────────── what a kit asks for

// The chutes of a vault so far, and its grips, are each a node of a tree: node 0
// is the start, and doing k next leads from node n to n * width + 1 + k.
function grow(width: number, thumb: (k: number) => Thumb) {
  const past: Thumb[][] = [[]]
  for (let n = 1; n <= width + width ** 2 + width ** 3; n++)
    past.push([...past[Math.floor((n - 1) / width)], thumb((n - 1) % width)])
  return { width, past, thumb }
}
const chuteTree = grow(5, (lane) => ({ lane, rail: 1, nudge: 0 }))
const gripTree = grow(6, (k) => ({ lane: 0, ...grips[k] }))
type Tree = typeof chuteTree
const child = ({ width }: Tree, node: number, k: number) => node * width + 1 + k
const spent = (past: Thumb[]) => past.filter((d) => d.nudge).length

/** The gadgets that read one family at a time. */
const singles = gadgets.filter((g) => g.reads && g.times!(1))
/** One tree under one kit: what each step pays, how many gadgets pay it and which
 * of those that read one family pay with them, what it costs to put a gadget to
 * sleep, and the most that can still follow. */
function grown(tree: Tree, cards: Gadget[], nudges: number, watch?: number) {
  const { width, past, thumb } = tree
  const each = range(width)
  const readers = cards.filter((g) => singles.includes(g)),
    mine = cards.filter((g) => g.earns)
  const pay = past.map(() => new Array<number>(width).fill(0)),
    count = past.map(() => new Array<number>(width).fill(0)),
    loss = past.map(() => new Array<number>(width).fill(0)),
    read = past.map(() => new Array<number>(width).fill(0)),
    open = past.map((so) =>
      each.map((k) => spent([...so, thumb(k)]) <= nudges && !(tree === chuteTree && k === watch)),
    )
  const best = (points: number[][]) => {
    const top = past.map(() => 0)
    for (let n = past.length - 1; n >= 0; n--)
      top[n] = Math.max(...each.map((k) => (open[n][k] ? points[n][k] + (top[child(tree, n, k)] ?? 0) : 0)))
    return top
  }
  for (const card of mine) {
    const extra = readers.reduce((sum, g) => sum + (g.reads!.includes(card.family) ? g.pay : 0), 0)
    const alone = past.map((so) =>
      each.map((k) => (card.earns!(thumb(k), so, so.length === steps - 1) ? card.pay + extra : 0)),
    )
    const later = best(alone)
    for (const n of past.keys())
      for (const k of each) {
        pay[n][k] += alone[n][k]
        count[n][k] += Number(alone[n][k] > 0)
        if (alone[n][k])
          read[n][k] |= bits(
            readers.filter((g) => g.reads!.includes(card.family)).map((g) => singles.indexOf(g)),
          )
        const rest = each.map((j) => (open[n][j] ? (later[child(tree, n, j)] ?? 0) : 0))
        if (!rest[k]) loss[n][k] += Math.max(...rest)
      }
  }
  // The best step from each node by how many gadgets it pays: none, one, or more.
  const tops = past.map((_, n) =>
    [0, 1, 2].map((many) =>
      Math.max(...each.map((k) => (open[n][k] && Math.min(count[n][k], 2) === many ? pay[n][k] : -Infinity))),
    ),
  )
  return { pay, count, read, loss, open, tops, later: best(pay) }
}
/** Neither tree minds the gadgets that look at the other one, so the same few come
 * up in kit after kit. */
const branch = memo(
  ([tree, cards, nudges, watch]: [Tree, Gadget[], number, number?]) => grown(tree, cards, nudges, watch),
  ([tree, cards, nudges, watch]) => [tree.width, ...cards.map((g) => g.id), nudges, watch].join(),
  1500,
)
/** A kit in the hands of somebody who has read its cards. */
export function read(kit: string[], nudges: number, watch?: number) {
  const cards = gadgets.filter((g) => kit.includes(g.id))
  const look = (at: Family[]) =>
    cards.filter((g) =>
      g.earns ? at.includes(g.family) : singles.includes(g) && g.reads!.some((f) => at.includes(f)),
    )
  const chutes = branch([chuteTree, look(['chute', 'foot']), steps, watch]),
    hands = branch([gripTree, look(['hand']), nudges])
  const pair = cards.reduce((sum, g) => sum + (g.reads && !g.times!(1) ? g.pay : 0), 0)
  const pays = (a: number, b: number, drop: number) => {
    const lane = Math.floor(drop / 6),
      grip = drop % 6
    return (
      chutes.pay[a][lane] +
      hands.pay[b][grip] +
      (pair && chutes.count[a][lane] + hands.count[b][grip] > 1 ? pair : 0)
    )
  }
  const open = (a: number, b: number, drop: number) =>
    chutes.open[a][Math.floor(drop / 6)] && hands.open[b][drop % 6]
  // Without a Matched Set the chutes and the hands never have to agree, and the
  // best of both is the sum. With one, every pair of paths is tried once.
  const joint = new Map<number, number>()
  const route = (a: number, b: number): number => {
    const left = steps - (chuteTree.past[a]?.length ?? steps)
    if (!left) return 0
    if (!pair) return chutes.later[a] + hands.later[b]
    const key = a * 1000 + b
    let top = joint.get(key) ?? 0
    if (top) return top
    if (left === 1) {
      for (const [i, x] of chutes.tops[a].entries())
        for (const [j, y] of hands.tops[b].entries()) top = Math.max(top, x + y + (i + j > 1 ? pair : 0))
      return top
    }
    for (let drop = 0; drop < 30; drop++)
      if (open(a, b, drop)) {
        const on = route(child(chuteTree, a, Math.floor(drop / 6)), child(gripTree, b, drop % 6))
        top = Math.max(top, pays(a, b, drop) + on)
      }
    joint.set(key, top)
    return top
  }
  return {
    pays,
    /** How many gadgets pay on this drop, the ones that read others among them. */
    paying: (a: number, b: number, drop: number) => {
      const lane = Math.floor(drop / 6),
        grip = drop % 6,
        many = chutes.count[a][lane] + hands.count[b][grip]
      return many + ids[chutes.read[a][lane] | hands.read[b][grip]].length + Number(!!pair && many > 1)
    },
    /** The most the kit can still pay on this vault. */
    route,
    open,
    /** What the gadgets this drop puts to sleep could still have paid. */
    loss: (a: number, b: number, drop: number) =>
      chutes.loss[a][Math.floor(drop / 6)] + hands.loss[b][drop % 6],
  }
}
type Kit = ReturnType<typeof read>
const study = memo(
  ([kit, nudges, watch]: [string[], number, number?]) => read(kit, nudges, watch),
  ([kit, nudges, watch]) => [...[...kit].sort(), nudges, watch].join(),
  1500,
)

// ─────────────── four drops

interface Hand {
  step: number
  tags: number
  /** The chutes and the grips so far, as nodes of their trees. */
  a: number
  b: number
  /** The rail stands where the last drop left it. */
  rail: number
}
const opening: Hand = { step: 0, tags: 0, a: 0, b: 0, rail: 1 }
const follow = (h: Hand, drop: number, tags: number): Hand => ({
  step: h.step + 1,
  tags,
  a: child(chuteTree, h.a, Math.floor(drop / 6)),
  b: child(gripTree, h.b, drop % 6),
  rail: all[drop].rail,
})
/** The next drop. The dice fall the same way whatever the kit, so that two kits
 * can be compared on the same luck. */
function choose(p: Player, at: Spot, h: Hand, kit: Kit, roll: Dice): number {
  // The page puts the ball over chute 3, or over the nearest one that is open.
  if (p.by === 'button') return index({ lane: at.watch === 2 ? 1 : 2, rail: 1, nudge: 0 })
  const blind = roll(100) < p.blind
  const nudge = [0, 0, 1, -1][roll(4)]
  const lanes = range(5).filter((lane) => lane !== at.watch)
  let any = index({ lane: lanes[roll(lanes.length)], rail: roll(2) ? 1 : -1, nudge })
  if (!kit.open(h.a, h.b, any)) any = index({ ...all[any], nudge: 0 })
  const which = roll(60)
  if (blind) return any
  if (p.by === 'slips') {
    // The chute with the highest slip, with the rail as it stands and no nudge.
    const slips = lanes.map((lane) => {
      const drop = index({ lane, rail: h.rail, nudge: 0 }),
        on = p.line ? lined(at.board, h.step, drop) : 0
      return kit.pays(h.a, h.b, drop) + signs(at, h.step, h.tags, on, kit.paying(h.a, h.b, drop))
    })
    const top = Math.max(...slips),
      best = lanes.filter((_, i) => slips[i] === top)
    return top ? index({ lane: best[which % best.length], rail: h.rail, nudge: 0 }) : any
  }
  const worths = board(
    p,
    at,
    h.step,
    h.tags,
    p.by === 'board' ? undefined : (drop) => kit.paying(h.a, h.b, drop),
  )
  const chutes = range(5).map(() => -Infinity)
  let best = -1,
    top = -Infinity
  for (let i = 0; i < all.length; i++) {
    // Of drops that are worth the same, whichever the dice point at first.
    const drop = (i * 7 + which) % 30
    if (!kit.open(h.a, h.b, drop)) continue
    let worth = p.hooded ? 0 : worths[drop]
    if (p.by !== 'board') worth += kit.pays(h.a, h.b, drop)
    // One drop at a time, but never glad to lose a gadget for the rest of the vault.
    if (p.by === 'kit') worth -= kit.loss(h.a, h.b, drop) / 2
    if (p.by === 'route') {
      const next = follow(h, drop, 0)
      worth += 0.9 * kit.route(next.a, next.b)
    }
    if (worth > top) [best, top] = [drop, worth]
    const lane = Math.floor(drop / 6)
    chutes[lane] = Math.max(chutes[lane], worth)
  }
  const [first, second] = chutes.sort((a, b) => b - a)
  leads?.push(first - second)
  return best
}
let leads: number[] | undefined
/** Notes for every drop from now on how far the best chute leads the next, as the
 * player who makes it sees them. */
export const watchLeads = (into?: number[]) => (leads = into)

/** Where the board and the kit would each send the ball in hand, and which of them
 * it followed: `quiet` when the kit has no chute in mind, `agree` when both want
 * the same one, and otherwise the one that was obeyed. */
export type Pull = 'quiet' | 'agree' | 'kit' | 'board' | 'neither'
function pull(p: Player, at: Spot, h: Hand, kit: Kit, drop: number): Pull {
  const open = range(30).filter((d) => kit.open(h.a, h.b, d)),
    worths = board(p, at, h.step, h.tags)
  const lane = (d: number) => Math.floor(d / 6)
  const wants = open.map((d) => {
    const next = follow(h, d, 0)
    return kit.pays(h.a, h.b, d) + kit.route(next.a, next.b)
  })
  const top = Math.max(...wants),
    asked = new Set(open.filter((_, i) => wants[i] === top).map(lane)),
    best = lane(open.reduce((a, b) => (worths[b] > worths[a] ? b : a)))
  if (asked.size === new Set(open.map(lane)).size) return 'quiet'
  if (asked.has(best)) return 'agree'
  return asked.has(lane(drop)) ? 'kit' : lane(drop) === best ? 'board' : 'neither'
}

/** The four drops of a vault, priced from the tables. */
function dropsOf(p: Player, at: Spot, kit: Kit, roll: Dice) {
  let hand = opening,
    paid = 0,
    points = 0,
    given = 0,
    moved = 0
  while (hand.step < steps) {
    const drop = choose(p, at, hand, kit, roll)
    const extra = kit.pays(hand.a, hand.b, drop)
    const paying = (d: number) => kit.paying(hand.a, hand.b, d)
    const worths = board(p, at, hand.step, hand.tags).map((worth, d) =>
        Math.floor(d / 6) === at.watch ? -Infinity : worth,
      ),
      best = Math.max(...worths)
    given += best - board(p, at, hand.step, hand.tags, paying)[drop]
    moved += Number(Math.floor(worths.indexOf(best) / 6) !== Math.floor(drop / 6)) / steps
    const shot = (at.board * steps + hand.step) * 30 + drop
    const [more, tags] = outcome(at, hand.step, hand.tags, shot, paying(drop))
    points += more + extra
    paid += extra
    hand = follow(hand, drop, tags)
  }
  return { points, paid, given, moved }
}
/** Vaults without a contract, every layout of every location as often as the next,
 * with the watchman at every chute as often as at the next. */
const bench = memo((n: number) =>
  range(n).map((board) => {
    const roll = dice(board + 1),
      watch = Math.floor(board / 30) % 5
    const marks = range(steps).map((step) => {
      const { symbols, cups } = job.reach(board, step, { ...contract(''), watch }, cased)
      return [symbols[roll(symbols.length)], cups[roll(cups.length)]]
    })
    return { board: board % 30, contract: '', marks, nudges: steps, watch }
  }),
)
/** What a kit does for a player: points on the four drops of a vault, what the kit
 * paid of them, what the player reckons to have given up on the board for it, the
 * marks it raised among it, and the share of drops that left the chute the board
 * alone would have had. */
export type Trial = ReturnType<typeof dropsOf>
/** The same vaults with the same luck, at one location or at all five, for this
 * player with this kit. */
export const trial = memo(
  ([p, kit, nudges, n, venue]: [Player, string[], number, number, number?]): Trial => {
    const runs = bench(n).flatMap((at, i) =>
      venue === undefined || at.board % 5 === venue
        ? [dropsOf(p, { ...at, nudges }, study([kit, nudges, at.watch]), dice(i + 1))]
        : [],
    )
    const each = (of: keyof Trial) => mean(runs.map((r) => r[of]))
    return { points: each('points'), paid: each('paid'), given: each('given'), moved: each('moved') }
  },
  ([p, kit, nudges, n, venue]) =>
    [p.by, p.blind, p.line, p.hooded, ...[...kit].sort(), nudges, n, venue].join(),
)

// ─────────────── a heist, a job

/** At the doors people read what is printed there: the one likeliest to pay what
 * the vault still needs, and once it is cracked the one that pays the most half
 * of the time. A newcomer takes any open door half of the time. */
function door(p: Player, g: Game, v: job.Vault, roll: Dice): Mode {
  const doors = openDoors(g),
    need = v.target - g.setup
  if (p.green && roll(2)) return doors[roll(doors.length)]
  const promise = (m: Mode) => (need > 0 ? chance(m, v.venue, g.twist, need) : half(m, v.venue, g.twist))
  return doors.reduce((a, b) => (promise(b) > promise(a) ? b : a))
}
/** Nobody has a plan for the rooms. */
function inside(g: Game, roll: Dice): Action {
  switch (g.phase) {
    case 'getaway':
    case 'gold':
      return { type: 'volley', wide: !!roll(2), rail: roll(2) ? 1 : -1 }
    case 'gild':
      return { type: 'gild', cup: roll(7) }
    case 'chase':
      return { type: 'steer', lane: roll(3) }
    case 'reels':
      return { type: 'spin' }
    case 'wheel':
      return { type: 'wheel' }
    case 'diamond':
      return g.offer.length ? { type: 'upgrade', tool: g.offer[roll(g.offer.length)] } : { type: 'respin' }
    case 'dynamite': {
      if (atTunnels(g)) return { type: 'tunnel', room: roll(3) }
      const sealed = (g.tunnel < 0 ? g.safes : g.chamber).flatMap((n, i) => (n ? [] : [i]))
      return { type: 'pick', index: sealed[roll(sealed.length)] }
    }
    default:
      throw Error(g.phase)
  }
}
/** One heist through the game's own rules, and what pulled at each of its drops. */
export function heist(p: Player, v: job.Vault, roll: Dice): { g: Game; pulls: Pull[] } {
  let g = start(v.seed, undefined, v.twist),
    hand = opening
  const at = spot(v),
    ids = v.twist.kit ?? [],
    kit = study([ids, at.nudges, at.watch]),
    pulls: Pull[] = []
  while (g.phase === 'setup') {
    const drop = choose(p, at, hand, kit, roll)
    const { lane, rail, nudge } = all[drop]
    if (!allows(g, lane, nudge)) throw Error('A drop the house does not allow')
    const extra = kit.pays(hand.a, hand.b, drop)
    // The tables above price drops for the report. Here they answer to the rules.
    if (extra !== kitPays(g, all[drop]).reduce((a, b) => a + b, 0))
      throw Error('The report reads a gadget wrong: ' + ids + ' after ' + JSON.stringify(thumbs(g)))
    const shot = (at.board * steps + hand.step) * 30 + drop
    const [points, tags] = outcome(at, hand.step, hand.tags, shot, kit.paying(hand.a, hand.b, drop))
    const next = advance(g, { type: 'drop', lane, rail, nudge })
    const contracted = next.events.slice(g.events.length).find((e) => e.label === 'Job done')?.points ?? 0
    if (next.setup - g.setup !== points + extra + contracted) throw Error('The report prices a drop wrong')
    pulls.push(pull(p, at, hand, kit, drop))
    hand = follow(hand, drop, tags)
    g = next
  }
  g = advance(g, { type: 'choose', mode: door(p, g, v, roll) })
  if (g.mode === 'getaway' && roll(2)) g = advance(g, { type: 'chase' })
  while (g.phase !== 'done') g = advance(g, inside(g, roll))
  return { g, pulls }
}
/** The gadget that adds the most to the kit in hand at the locations still ahead,
 * by the player's own reckoning: what it would pay, less what would be given up on
 * the board for it, which nobody can tell from a line. A newcomer takes any of the three. */
export function take(p: Player, s: job.Sheet, roll: Dice): string {
  const cards = job.offer(s),
    any = cards[roll(cards.length)]
  if (p.green) return any
  // Whoever never looks at one of the two still picks like the regular they are.
  const by = p.by === 'board' || p.hooded ? { ...regular, line: p.line } : p
  const ahead = job.tour(s.seed, s.tier).slice(s.stop + 1)
  const adds = memo((id: string) =>
    ahead.reduce((sum, { venue, contract }) => {
      const { paid, given } = trial([by, [...s.kit, id], contract?.nudges ?? steps, 300, venue])
      return sum + paid - (['slips', 'button'].includes(p.by) ? 0 : given)
    }, 0),
  )
  return cards.reduce((a, b) => (adds(b) > adds(a) ? b : a))
}
