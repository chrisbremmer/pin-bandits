import type { Game } from './rules'

// Play-money bookkeeping. Chips are never sold, sent or cashed out, and never
// reach the rules: a heist scores the same whatever anybody staked on it.

export const start = 1000
export const bust = 50
export const rescue = 500
export const stakes = [
  50, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000, 250000, 1000000,
] as const

/** Break points of [score, multiplier], joined by straight lines. */
export interface Table {
  id: 'alley' | 'floor' | 'roller'
  name: string
  from: number
  pays: [number, number][]
}
export const tables: Table[] = [
  {
    id: 'alley',
    name: 'Back Alley',
    from: 0,
    pays: [
      [300, 0],
      [500, 0.5],
      [750, 1],
      [1100, 2],
      [1650, 3],
      [2300, 4.5],
      [3000, 7],
      [4000, 12],
      [6000, 20],
    ],
  },
  {
    id: 'floor',
    name: 'Main Floor',
    from: 500,
    pays: [
      [400, 0],
      [600, 0.5],
      [800, 1],
      [1150, 2],
      [1700, 3.25],
      [2600, 5.5],
      [3200, 8],
      [4000, 16],
      [6000, 40],
    ],
  },
  {
    id: 'roller',
    name: 'High Roller',
    from: 5000,
    pays: [
      [500, 0],
      [700, 0.5],
      [850, 1],
      [1200, 2],
      [1800, 3.75],
      [2900, 7],
      [3400, 10],
      [4200, 20],
      [6000, 75],
    ],
  },
]
export const tableFor = (stake: number) => [...tables].reverse().find((t) => stake >= t.from)!

/** Payout per chip staked, rounded down to hundredths so receipts add up. */
export function multiplier(table: Table, score: number): number {
  const { pays } = table
  if (score <= pays[0][0]) return 0
  for (let i = 1; i < pays.length; i++) {
    const [x, y] = pays[i],
      [px, py] = pays[i - 1]
    if (score <= x) return Math.floor((py + ((y - py) * (score - px)) / (x - px)) * 100 + 1e-6) / 100
  }
  return pays.at(-1)![1]
}
export const breakEven = (table: Table) => table.pays.find(([, m]) => m >= 1)![0]
/** The score that doubles the buy-in. */
export const doubles = (table: Table) => table.pays.find(([, m]) => m >= 2)![0]
export const payout = (stake: number, score: number) =>
  Math.floor((stake * Math.round(multiplier(tableFor(stake), score) * 100)) / 100)

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary'
export interface Ware {
  id: string
  kind: 'ball' | 'finish'
  name: string
  rarity: Rarity
  /** Fixed price at the Fence. Zero comes with the cabinet. */
  price: number
}
export const wares: Ware[] = [
  { id: 'ball-chrome', kind: 'ball', name: 'Chrome', rarity: 'common', price: 0 },
  { id: 'ball-brass', kind: 'ball', name: 'Brass', rarity: 'common', price: 2500 },
  { id: 'ball-marble', kind: 'ball', name: 'Cat’s Eye', rarity: 'rare', price: 8000 },
  { id: 'ball-eight', kind: 'ball', name: 'Eight Ball', rarity: 'rare', price: 8000 },
  { id: 'ball-bomb', kind: 'ball', name: 'Lit Bomb', rarity: 'epic', price: 30000 },
  { id: 'ball-eye', kind: 'ball', name: 'Private Eye', rarity: 'epic', price: 30000 },
  { id: 'ball-moon', kind: 'ball', name: 'Harvest Moon', rarity: 'epic', price: 40000 },
  { id: 'ball-diamond', kind: 'ball', name: 'The Big Rock', rarity: 'legendary', price: 250000 },
  { id: 'finish-brass', kind: 'finish', name: 'Bank Brass', rarity: 'common', price: 0 },
  { id: 'finish-copper', kind: 'finish', name: 'Still Copper', rarity: 'common', price: 3000 },
  { id: 'finish-silver', kind: 'finish', name: 'Table Silver', rarity: 'rare', price: 10000 },
  { id: 'finish-jade', kind: 'finish', name: 'Jade Dragon', rarity: 'rare', price: 12000 },
  { id: 'finish-gunmetal', kind: 'finish', name: 'Gunmetal', rarity: 'epic', price: 35000 },
  { id: 'finish-ruby', kind: 'finish', name: 'Ruby Heist', rarity: 'epic', price: 45000 },
  { id: 'finish-midas', kind: 'finish', name: 'Midas', rarity: 'legendary', price: 300000 },
]

/** Exactly what the crate screen prints. Rolls use these numbers directly. */
export const odds: Record<Rarity, number> = { common: 60, rare: 27, epic: 10, legendary: 3 }
/** Chips in a crate, as multiples of `unit`. */
export const purse: Record<Rarity, number> = { common: 2, rare: 6, epic: 20, legendary: 100 }
export interface Prize {
  rarity: Rarity
  ware?: Ware
  chips: number
}
export const heistsPerCrate = 3
/** A payout this large hands over a crate on the spot. */
export const crateMultiplier = 5

/** Seven stops, then round again. Missed days cost nothing. */
export const ladder: { units: number; crate?: boolean }[] = [
  { units: 2 },
  { units: 3 },
  { units: 0, crate: true },
  { units: 4 },
  { units: 5 },
  { units: 6 },
  { units: 10, crate: true },
]

export interface Ride {
  seed: number
  stake: number
  raised: boolean
}
export interface Bank {
  v: 1
  chips: number
  peak: number
  stake: number
  ride: Ride | null
  heists: number
  won: number
  best: number
  biggest: number
  meter: number
  crates: number
  owned: string[]
  ball: string
  finish: string
  daily: { day: string; rung: number }
  /** Boards already played for chips. Knowing the vault would be cheating. */
  seen: number[]
  /** Party antes by match: chips still owed to the crew, or settled. */
  antes: Record<string, number | 'paid'>
}
const memory = 400
const free = wares.filter((w) => !w.price).map((w) => w.id)
export const opening = (): Bank => ({
  v: 1,
  chips: start,
  peak: start,
  stake: 100,
  ride: null,
  heists: 0,
  won: 0,
  best: 0,
  biggest: 0,
  meter: 0,
  crates: 1,
  owned: [...free],
  ball: 'ball-chrome',
  finish: 'finish-brass',
  daily: { day: '', rung: 0 },
  seen: [],
  antes: {},
})

export type Health = 'empty' | 'ok' | 'broken' | 'newer'
/** Whether a stored text can be read, before anything is written over it. */
export function health(
  raw: string | null | undefined,
  sound = (x: Record<string, unknown>) => x.v === 1 && Number.isSafeInteger(x.chips) && Number(x.chips) >= 0,
): Health {
  if (!raw) return 'empty'
  try {
    const x = JSON.parse(raw)
    return typeof x?.v === 'number' && x.v > 1 ? 'newer' : x && sound(x) ? 'ok' : 'broken'
  } catch {
    return 'broken'
  }
}
export function load(raw?: string | null): Bank {
  const fresh = opening()
  let x: Partial<Bank>
  try {
    x = JSON.parse(raw ?? '')
  } catch {
    return fresh
  }
  if (!x || typeof x !== 'object' || x.v !== 1) return fresh
  const whole = (n: unknown, fallback: number, max = Number.MAX_SAFE_INTEGER) =>
    typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max ? n : fallback
  const owned = [
    ...new Set([...free, ...(Array.isArray(x.owned) ? x.owned : []).filter((id) => find(String(id)))]),
  ]
  const wear = (id: unknown, kind: Ware['kind'], fallback: string) =>
    typeof id === 'string' && owned.includes(id) && find(id)?.kind === kind ? id : fallback
  const seed = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 0xffffffff
  const ride = x.ride
  return {
    v: 1,
    chips: whole(x.chips, fresh.chips),
    peak: Math.max(whole(x.peak, fresh.peak), whole(x.chips, fresh.chips)),
    stake: stakes.includes(x.stake as never) ? x.stake! : fresh.stake,
    ride:
      ride && seed(ride.seed) && stakes.includes(ride.stake as never)
        ? { seed: ride.seed, stake: ride.stake, raised: ride.raised === true }
        : null,
    heists: whole(x.heists, 0),
    won: whole(x.won, 0),
    best: typeof x.best === 'number' && x.best >= 0 && x.best < 1000 ? x.best : 0,
    biggest: whole(x.biggest, 0),
    meter: whole(x.meter, 0, heistsPerCrate - 1),
    crates: whole(x.crates, 0, 9999),
    owned,
    ball: wear(x.ball, 'ball', fresh.ball),
    finish: wear(x.finish, 'finish', fresh.finish),
    daily: {
      day: typeof x.daily?.day === 'string' ? x.daily.day.slice(0, 10) : '',
      rung: whole(x.daily?.rung, 0),
    },
    seen: (Array.isArray(x.seen) ? x.seen : []).filter(seed).slice(-memory),
    antes: Object.fromEntries(
      Object.entries(x.antes && typeof x.antes === 'object' ? x.antes : {})
        .filter(([, v]) => v === 'paid' || (Number.isSafeInteger(v) && (v as number) >= 0))
        .slice(-50),
    ),
  }
}
export const dump = (b: Bank) => JSON.stringify(b)
export const find = (id: string) => wares.find((w) => w.id === id)

function credit(b: Bank, chips: number) {
  b.chips = Math.min(Number.MAX_SAFE_INTEGER, b.chips + chips)
  b.peak = Math.max(b.peak, b.chips)
}
/** Gifts grow with the player, up to a point, so a crate stays worth opening. */
export const unit = (b: Bank) => Math.min(25000, Math.max(50, Math.floor(b.peak / 2000) * 50))

export const affordable = (b: Bank) => stakes.filter((s) => s <= b.chips)
/** The remembered buy-in, or the largest one this balance still covers. */
export const nextStake = (b: Bank) => (b.stake <= b.chips ? b.stake : (affordable(b).at(-1) ?? 0))
export function step(b: Bank, by: -1 | 1) {
  const list = affordable(b),
    at = list.indexOf(nextStake(b) as never)
  const to = list[Math.max(0, Math.min(list.length - 1, at + by))]
  if (to) b.stake = to
  return nextStake(b)
}

export const playable = (b: Bank, seed: number) => !b.seen.includes(seed) && !b.ride
/** The buy-in leaves the balance with the first ball. */
export function buyIn(b: Bank, seed: number): boolean {
  const stake = nextStake(b)
  if (!stake || !playable(b, seed)) return false
  b.chips -= stake
  b.ride = { seed, stake, raised: false }
  b.seen = [...b.seen, seed].slice(-memory)
  return true
}
export const canRaise = (b: Bank) => !!b.ride && !b.ride.raised && b.chips >= b.ride.stake
/** Once per heist, after four drops: match the buy-in for double the payout. */
export function raise(b: Bank): boolean {
  if (!canRaise(b)) return false
  b.chips -= b.ride!.stake
  b.ride!.raised = true
  return true
}

export interface Receipt {
  stake: number
  raised: boolean
  risked: number
  multiplier: number
  paid: number
  net: number
  crate: boolean
}
/** What a score is worth right now, without settling anything. */
export function quote(ride: Ride, score: number): Receipt {
  const bets = ride.raised ? 2 : 1
  const paid = payout(ride.stake, score) * bets
  const m = multiplier(tableFor(ride.stake), score)
  const risked = ride.stake * bets
  return {
    stake: ride.stake,
    raised: ride.raised,
    risked,
    multiplier: m,
    paid,
    net: paid - risked,
    crate: m >= crateMultiplier,
  }
}
/** The score already pays back more than it cost. Points only go up, so nothing after it can lose. */
export const ahead = (ride: Pick<Ride, 'stake' | 'raised'>, score: number) =>
  quote({ seed: 0, ...ride }, score).net > 0
/** The lowest score that wins a chip. Payouts round down, so that is a few points past break-even. */
export function winsAt(stake: number) {
  let score = breakEven(tableFor(stake))
  while (payout(stake, score) <= stake) score++
  return score
}
export function settle(b: Bank, g: Game): Receipt | undefined {
  if (!b.ride || g.practice || g.phase !== 'done' || g.seed !== b.ride.seed) return
  const r = quote(b.ride, g.setup + g.bonus)
  b.ride = null
  credit(b, r.paid)
  b.heists++
  if (r.net > 0) b.won++
  b.best = Math.max(b.best, r.multiplier)
  b.biggest = Math.max(b.biggest, r.net)
  if (++b.meter === heistsPerCrate) {
    b.meter = 0
    b.crates++
    r.crate = true
  }
  if (r.multiplier >= crateMultiplier) b.crates++
  return r
}
/** Walking out forfeits the buy-in. The exit dialog says so first. */
export function abandon(b: Bank) {
  b.ride = null
}

export const broke = (b: Bank) => !b.ride && b.chips < bust
/** Free, instant and unlimited. Nobody waits or pays to keep playing. */
export function topUp(b: Bank): boolean {
  if (!broke(b)) return false
  b.chips = rescue
  return true
}

export function today(now = new Date()) {
  const two = (n: number) => String(n).padStart(2, '0')
  return now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate())
}
export const dailyReady = (b: Bank, day = today()) => day > b.daily.day
export const rung = (b: Bank) => b.daily.rung % ladder.length
export function claimDaily(b: Bank, day = today()): { chips: number; crate: boolean } | undefined {
  if (!dailyReady(b, day)) return
  const gift = ladder[rung(b)],
    chips = gift.units * unit(b)
  credit(b, chips)
  if (gift.crate) b.crates++
  b.daily = { day, rung: b.daily.rung + 1 }
  return { chips, crate: !!gift.crate }
}

/** `roll` and `pick` are uniform in [0, 1). An owned set pays its purse. */
export function openCrate(b: Bank, roll = Math.random(), pick = Math.random()): Prize | undefined {
  if (!b.crates) return
  b.crates--
  let n = roll * 100,
    rarity: Rarity = 'legendary'
  for (const r of Object.keys(odds) as Rarity[]) {
    if (n < odds[r]) {
      rarity = r
      break
    }
    n -= odds[r]
  }
  // Commons are mostly pocket money. Everything rarer looks for a new piece.
  const fresh = wares.filter((w) => w.rarity === rarity && !b.owned.includes(w.id))
  const spots = rarity === 'common' ? fresh.length * 4 : fresh.length
  const at = Math.floor(pick * (rarity === 'common' ? 16 : spots))
  if (at < fresh.length) {
    const ware = fresh[at]
    b.owned = [...b.owned, ware.id]
    return { rarity, ware, chips: 0 }
  }
  const chips = purse[rarity] * unit(b)
  credit(b, chips)
  return { rarity, chips }
}

export function buy(b: Bank, id: string): boolean {
  const ware = find(id)
  if (!ware || b.owned.includes(id) || b.chips < ware.price) return false
  b.chips -= ware.price
  b.owned = [...b.owned, id]
  return use(b, id)
}
export function use(b: Bank, id: string): boolean {
  const ware = find(id)
  if (!ware || !b.owned.includes(id)) return false
  b[ware.kind] = id
  return true
}

export const antes = [0, 100, 500, 2500, 10000] as const
/** A short stack still gets a seat. The crew lends the difference. */
export function ante(b: Bank, match: string, amount: number): number {
  if (!amount || match in b.antes) return 0
  const paid = Math.min(b.chips, amount)
  b.chips -= paid
  b.antes = Object.fromEntries([...Object.entries(b.antes), [match, amount - paid]].slice(-50))
  return paid
}
/** Winnings and refunds repay the crew first. Returns the chips received. */
export function collect(b: Bank, match: string, amount: number): number {
  const owed = b.antes[match]
  if (typeof owed !== 'number') return 0
  b.antes = { ...b.antes, [match]: 'paid' }
  const chips = Math.max(0, Math.floor(amount) - owed)
  credit(b, chips)
  return chips
}

/** 1,250 · 48.2K · 3.10M. Never rounds a balance up. */
export function chips(n: number): string {
  if (n < 100000) return Math.floor(n).toLocaleString('en-US')
  for (const [size, mark] of [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ] as const)
    if (n >= size) {
      const x = n / size,
        places = x < 10 ? 2 : x < 100 ? 1 : 0
      return (Math.floor(x * 10 ** places) / 10 ** places).toFixed(places) + mark
    }
  return String(n)
}

/** A run that cannot be restored gives its chips back. */
export function refund(b: Bank) {
  if (!b.ride) return
  b.chips += b.ride.stake * (b.ride.raised ? 2 : 1)
  b.ride = null
}
/** Boards met in party rounds are known boards too. */
export function know(b: Bank, seed: number) {
  if (!b.seen.includes(seed)) b.seen = [...b.seen, seed].slice(-memory)
}
