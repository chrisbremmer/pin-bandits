// A twist is one heist's house rules. The pegs, the machines and every shot
// stay exactly as simulated: a twist only changes what things pay and what the
// house allows, so a regular has to aim somewhere new on a board they know.
import { counts, cups as faces, titles, unlocked, type Mode } from './setup'
import type { settle } from './getaway'
import type { Physics } from '../shot'
import { gadget, kitSize } from './kit'

/** One contract, paid once, on the setup drop that meets it. */
export type Job =
  /** Tag this many different symbols. */
  | { kind: 'tags'; count: number; pay: number }
  /** Complete a column: 0 moons, 1 stars, 2 bolts. */
  | { kind: 'set'; symbol: number; pay: number }
  /** Land the launched ball in any of these cups, this many times. */
  | { kind: 'cups'; cups: number[]; count: number; pay: number }
  /** Reach this setup score. */
  | { kind: 'score'; score: number; pay: number }
  /** Light all of these symbols, in any order: a lock that opens by a picture. The
   * drop that lights the last of them ends the heist, whatever drops are left, and
   * no door comes after it. Opening it is the point, so it need not pay. */
  | { kind: 'picture'; want: number[]; pay?: number }

export interface Twist {
  /** Lowercase letters, digits and dashes. Results and links name a twist by it. */
  id: string
  /** Two or three words for the vault door. */
  name: string
  /** One line a player can act on. */
  blurb: string
  /** Face values of the seven cups, wherever a ball lands on the pegboard. */
  cups?: number[]
  /** Those cup values are for setup alone. The bonus games print and pay the usual ones. */
  setupCups?: boolean
  /** First hit on a symbol during setup: moons, stars, bolts. Printed as 20 each. */
  tag?: number[]
  /** Multiplies everything the machines pay. */
  machines?: number
  /** Setup drops, three or four. */
  drops?: number
  /** Nudges for the whole setup. Printed as one per drop. */
  nudges?: number
  /** Each chute may be used once during setup. */
  once?: boolean
  /** The tilt is stuck for the whole setup: -1 left, 1 right. */
  rail?: number
  /** Nobody can go by anybody else on the first drop. Only for a picture that a crew
   * looks round first: none of its looks shows that drop. */
  own?: boolean
  /** A look round, and no heist: two drops from this one on, 0 or 2, or 1 or 2 where the
   * first is everybody's own. The board is the one those drops always have, and no door
   * opens after them. */
  look?: number
  /** The chute the watchman sits at. It is shut for the whole setup. */
  watch?: number
  /** Every award behind these doors, or behind all of them, at this percentage. */
  bonus?: { percent: number; modes?: Mode[] }
  /** The Getaway's own percentage. It is the one door that nobody has to open. */
  getaway?: number
  /** Doors bricked up for this heist. Never the Getaway. */
  shut?: Mode[]
  job?: Job
  /** For each setup drop, the symbol and the cup that pay extra: [symbol, cup]. */
  marks?: number[][]
  /** Gadgets carried into the heist, by id. Each adds points to a setup drop. */
  kit?: string[]
  /** What a vault of the Job has to score. As long as its drops are short of it, no
   * machine opens: see `openDoors`. */
  owed?: number
}

/** What a twist reads off the heist on the table. */
export type Table = {
  twist: Twist | null
  phase: string
  setup: number
  tags: number[]
  /** Setup so far: nudges spent, chutes used, the cup each launched ball found. */
  nudged: number
  chutes: number[]
  landed: number[]
  physics?: Physics
}

/** The two looks there are at a picture, by the drop they start at. */
export const halves = (twist: Pick<Twist, 'own'>) => (twist.own ? [1, 2] : [0, 2])
/** The drops of a setup, counted from the first one the board has. */
export const setupDrops = (twist: Twist | null) =>
  twist?.look === undefined ? (twist?.drops ?? 4) : twist.look + 2
/** Saves in a heist. A push that always works is a choice only while there are
 * fewer of them than drops, and where one cup is worth more than the next. */
export const saves = 2
const level = (t: Twist | null) =>
  !!t?.cups?.every((n) => n === t.cups![0]) && t.job?.kind !== 'cups' && !t.marks
export const nudgesLeft = (g: Pick<Table, 'twist' | 'nudged' | 'physics'>) =>
  Math.min(g.twist?.nudges ?? setupDrops(g.twist), g.physics ? (level(g.twist) ? 0 : saves) : Infinity) -
  g.nudged
export const chuteShut = (g: Table, lane: number) =>
  g.phase === 'setup' && (g.twist?.watch === lane || (!!g.twist?.once && g.chutes.includes(lane)))
/** Whether the house lets this setup drop through. */
export const allows = (g: Table, lane: number, nudge: number, rail?: number) =>
  !chuteShut(g, lane) && (!nudge || nudgesLeft(g) > 0) && (!rail || rail === (g.twist?.rail ?? rail))
/** Doors the tags have lit, less any the house bricked up. A lock that opens by a
 * picture has none. */
const lit = ({ tags, twist }: Pick<Table, 'tags' | 'twist'>): Mode[] =>
  twist?.job?.kind === 'picture' ? [] : unlocked(tags).filter((m) => !twist?.shut?.includes(m))
/** The doors behind which a hand decides: it throws, or it picks a safe. */
export const byHand: Mode[] = ['getaway', 'dynamite']
type Stand = Pick<Table, 'tags' | 'twist' | 'setup'>
/** What the drops still have to score before a vault of the Job is paid. Nothing on any other heist. */
export const missing = ({ twist, setup }: Pick<Table, 'twist' | 'setup'>) =>
  Math.max(0, (twist?.owed ?? 0) - setup)
/** Every door that can be opened as the heist stands, and the one place that says so.
 * A sum that is still owed is made by hand or not at all: no wheel, no reel and no gem
 * decides whether somebody is paid. Once it is made, what is behind a door can only add. */
export const openDoors = (g: Stand): Mode[] =>
  missing(g) ? lit(g).filter((m) => byHand.includes(m)) : lit(g)
/** The rest of the lit ones. They open as soon as the sum is made. */
export const waiting = (g: Stand): Mode[] => {
  const open = openDoors(g)
  return lit(g).filter((m) => !open.includes(m))
}
/** A lock that opens by a picture and a look round are not played for points. */
export const unpaid = (twist: Twist | null) => twist?.job?.kind === 'picture' || twist?.look !== undefined
/** What this door's awards pay tonight, in percent. */
export function rate(twist: Twist | null, mode: Mode | null) {
  if (mode === 'getaway' && twist?.getaway !== undefined) return twist.getaway
  const b = twist?.bonus
  return b && mode && (!b.modes || b.modes.includes(mode)) ? b.percent : 100
}
export const scaled = (twist: Twist | null, mode: Mode | null, points: number) =>
  Math.floor((points * rate(twist, mode)) / 100)
/** The twist's cup values where they count: everywhere, or in setup alone. */
export const cupsAt = (twist: Twist | null, bonus: boolean) =>
  bonus && twist?.setupCups ? undefined : twist?.cups
/** What the pegboard prints and counts differently for the heist on the table. */
export const onBoard = (g: Table & { step: number; mode: Mode | null }) => ({
  cups: cupsAt(g.twist, !!g.mode),
  tag: g.twist?.tag,
  machines: g.twist?.machines,
  shut: [0, 1, 2, 3, 4].filter((lane) => chuteShut(g, lane)),
  last: g.phase === 'setup' && g.step === setupDrops(g.twist) - 1,
  ...(g.phase === 'setup' && g.twist?.watch !== undefined && { watch: g.twist.watch }),
  ...(rate(g.twist, g.mode) !== 100 && { percent: rate(g.twist, g.mode) }),
  ...(g.twist?.job?.kind === 'cups' && !jobMet(g.twist.job, g) && { wanted: g.twist.job.cups }),
})

/** A ball as the physics left it: all a twist needs to price it again. */
export interface Shot {
  cup: number
  /** The launched ball's cup at its printed value, doubled under the neon marker. */
  value: number
  branches: { cup: number; value: number }[]
  triggers: { points: number }[]
}
/** How many times over a cup paid its printed value. */
function times(ball: { cup: number; value: number }) {
  const n = ball.value / faces[ball.cup]
  // A shot table that keeps only totals cannot be priced any other way.
  if (!Number.isInteger(n) || n < 1) throw new Error('A twist needs the whole shot')
  return n
}
/** One shot at a twist's prices: the launched ball's cup, then everything else.
 * With nothing changed this is the printed game, cup for cup and trick for trick. */
export function price(twist: Twist, shot: Shot) {
  const cups = twist.cups ?? faces
  const face = cups[shot.cup]
  const tricks =
    (times(shot) - 1) * face +
    (twist.machines ?? 1) * shot.triggers.reduce((n, e) => n + e.points, 0) +
    shot.branches.reduce((n, b) => n + times(b) * cups[b.cup], 0)
  return { face, tricks }
}
/** The pegboard settlement at a twist's prices. What was hit and which
 * objectives were met never change, only what they pay. `tagged` holds the
 * tags before a setup drop, and is null in the bonus games, where symbols are
 * locks and keep their printed pay. */
export function reprice(
  twist: Twist,
  s: ReturnType<typeof settle>,
  shots: Shot[],
  tagged: number[] | null,
): ReturnType<typeof settle> {
  let { pins, tricks, pockets } = s
  const cups = cupsAt(twist, !tagged)
  if (cups || twist.machines !== undefined) {
    const paid = shots.map((shot) => price({ ...twist, cups }, shot))
    tricks = paid.reduce((n, p) => n + p.tricks, 0)
    pockets = tricks + paid.reduce((n, p) => n + p.face, 0)
  }
  const tag = twist.tag
  if (tag && tagged)
    pins = s.hits.filter((id) => !tagged.includes(id)).reduce((n, id) => n + tag[Math.floor(id / 3)], 0)
  return { ...s, pins, tricks, pockets, points: pins + pockets + s.objective + s.gilded }
}

/** How far along the contract is. Nothing here can ever go down, so a job is
 * met on exactly one drop and paid there. */
export function jobProgress(job: Job, g: Pick<Table, 'setup' | 'tags' | 'landed'>) {
  switch (job.kind) {
    case 'tags':
      return { have: g.tags.length, need: job.count }
    case 'set':
      return { have: counts(g.tags)[job.symbol], need: 3 }
    case 'cups':
      return { have: g.landed.filter((cup) => job.cups.includes(cup)).length, need: job.count }
    case 'score':
      return { have: g.setup, need: job.score }
    case 'picture':
      return { have: job.want.filter((id) => g.tags.includes(id)).length, need: job.want.length }
  }
}
export function jobMet(job: Job, g: Pick<Table, 'setup' | 'tags' | 'landed'>) {
  const { have, need } = jobProgress(job, g)
  return have >= need
}

// ─────────────── checking

function bad(what: string): never {
  throw new Error('Invalid twist: ' + what)
}
function whole(v: unknown, low: number, high: number, what: string): number {
  if (!Number.isInteger(v) || (v as number) < low || (v as number) > high) bad(what)
  // JSON can spell a negative zero. Nothing downstream should meet one.
  return (v as number) + 0
}
function list<T>(v: unknown, low: number, high: number, what: string, item: (v: unknown) => T): T[] {
  if (!Array.isArray(v)) bad(what)
  const size = whole(v.length, low, high, what)
  const out: T[] = []
  // By index, so a hole is read as a missing value and refused.
  for (let i = 0; i < size; i++) out.push(item(v[i]))
  return out
}
function distinct<T>(all: T[], what: string): T[] {
  if (new Set(all).size < all.length) bad(what)
  return all
}
/** Names and blurbs are printed into the page as they are, so anything that
 * could be markup, a line break or an invisible character is refused here. */
function words(v: unknown, max: number, what: string): string {
  if (typeof v !== 'string' || v.length > max || !/^[^\s\p{C}<>&"]+( [^\s\p{C}<>&"]+)*$/u.test(v)) bad(what)
  return v
}
const door = (v: unknown, what: string): Mode =>
  typeof v === 'string' && Object.hasOwn(titles, v) ? (v as Mode) : bad(what)
/** A plain object with no fields but these. Returns a reader of its own ones:
 * undefined when a field is absent, and the checked value otherwise. */
function fields(v: unknown, what: string, known: readonly string[]) {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) bad(what)
  const proto = Object.getPrototypeOf(v)
  if (proto !== Object.prototype && proto !== null) bad(what)
  if (!Object.keys(v).every((k) => known.includes(k))) bad(what + ' has a field it should not')
  // Each field is read once, so a getter cannot show the check one thing and the copy another.
  return <T>(k: string, check: (value: unknown) => T): T | undefined => {
    const value = Object.hasOwn(v, k) ? (v as Record<string, unknown>)[k] : undefined
    return value === undefined ? undefined : check(value)
  }
}
const jobFields = {
  tags: ['count'],
  set: ['symbol'],
  cups: ['cups', 'count'],
  score: ['score'],
  picture: ['want'],
}
function checkJob(v: unknown, drops: number): Job {
  const kind = fields(v, 'job', ['kind', 'pay', ...Object.values(jobFields).flat()])('kind', (k) => k)
  if (typeof kind !== 'string' || !Object.hasOwn(jobFields, kind)) bad('job.kind')
  const get = fields(v, 'job', ['kind', 'pay', ...jobFields[kind as Job['kind']]])
  const some = (k: string, low: number, high: number) => get(k, (n) => whole(n, low, high, 'job.' + k))
  const need = (k: string, low: number, high: number) => some(k, low, high) ?? bad('job.' + k)
  if (kind === 'picture') {
    const want = get('want', (l) =>
      distinct(
        list(l, 1, 9, 'job.want', (n) => whole(n, 0, 8, 'job.want')),
        'job.want',
      ),
    )
    const pay = some('pay', 1, 2000)
    return { kind, want: want ?? bad('job.want'), ...(pay && { pay }) }
  }
  const pay = need('pay', 1, 2000)
  switch (kind as Exclude<Job['kind'], 'picture'>) {
    case 'tags':
      return { kind: 'tags', count: need('count', 1, 9), pay }
    case 'set':
      return { kind: 'set', symbol: need('symbol', 0, 2), pay }
    case 'cups': {
      const cups = get('cups', (l) =>
        distinct(
          list(l, 1, 7, 'job.cups', (n) => whole(n, 0, 6, 'job.cups')),
          'job.cups',
        ),
      )
      // More landings than drops could never be met.
      return { kind: 'cups', cups: cups ?? bad('job.cups'), count: need('count', 1, drops), pay }
    }
    case 'score':
      return { kind: 'score', score: need('score', 1, 5000), pay }
  }
}
/** Twists may arrive from a server or a link. This returns a clean copy with
 * its fields in one fixed order, or throws on anything malformed, unknown or
 * out of range. The rules run every twist through it. */
export function checkTwist(value: unknown): Twist {
  const get = fields(value, 'twist', [
    'id',
    'name',
    'blurb',
    'cups',
    'setupCups',
    'tag',
    'machines',
    'drops',
    'nudges',
    'once',
    'rail',
    'own',
    'look',
    'watch',
    'bonus',
    'getaway',
    'shut',
    'job',
    'marks',
    'kit',
    'owed',
  ])
  const id = get('id', (v) => v)
  if (typeof id !== 'string' || id.length > 24 || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) bad('id')
  const name = get('name', (v) => words(v, 24, 'name')) ?? bad('name')
  if (!/^\S+ \S+( \S+)?$/.test(name)) bad('name')
  const t: Twist = { id, name, blurb: get('blurb', (v) => words(v, 80, 'blurb')) ?? bad('blurb') }
  const put = <K extends keyof Twist>(k: K, check: (v: unknown) => Twist[K]) => {
    const v = get(k, check)
    if (v !== undefined) t[k] = v
  }
  put('cups', (v) => list(v, 7, 7, 'cups', (n) => whole(n, 0, 500, 'cups')))
  put('setupCups', (v) => (typeof v === 'boolean' ? v : bad('setupCups')))
  put('tag', (v) => list(v, 3, 3, 'tag', (n) => whole(n, 0, 200, 'tag')))
  put('machines', (v) => whole(v, 0, 10, 'machines'))
  put('drops', (v) => whole(v, 3, 4, 'drops'))
  put('nudges', (v) => whole(v, 0, 4, 'nudges'))
  put('once', (v) => (typeof v === 'boolean' ? v : bad('once')))
  put('rail', (v) => (v === -1 || v === 1 ? v : bad('rail')))
  put('own', (v) => (typeof v === 'boolean' ? v : bad('own')))
  put('look', (v) => (halves(t).includes(v as number) ? (v as number) + 0 : bad('look')))
  if (t.look !== undefined && t.drops !== undefined) bad('a look round is two drops')
  put('watch', (v) => whole(v, 0, 4, 'watch'))
  put('bonus', (v) => {
    const part = fields(v, 'bonus', ['percent', 'modes'])
    const percent = part('percent', (n) => whole(n, 0, 300, 'bonus.percent')) ?? bad('bonus.percent')
    const modes = part('modes', (l) =>
      distinct(
        list(l, 1, 6, 'bonus.modes', (m) => door(m, 'bonus.modes')),
        'bonus.modes',
      ),
    )
    return modes ? { percent, modes } : { percent }
  })
  put('getaway', (v) => whole(v, 0, 300, 'getaway'))
  put('shut', (v) =>
    distinct(
      list(v, 1, 5, 'shut', (m) => door(m, 'shut')),
      'shut',
    ),
  )
  if (t.shut?.includes('getaway')) bad('the Getaway cannot be shut')
  if (t.shut?.some((m) => t.bonus?.modes?.includes(m))) bad('a shut door has no rate')
  put('job', (v) => checkJob(v, setupDrops(t)))
  // One pair for every setup drop, so no drop is ever left without its marks.
  put('marks', (v) =>
    list(v, setupDrops(t), setupDrops(t), 'marks', (pair) => {
      const [symbol, cup] = list(pair, 2, 2, 'marks', (n) => whole(n, 0, 8, 'marks'))
      return [symbol, whole(cup, 0, 6, 'marks')]
    }),
  )
  put('kit', (v) =>
    distinct(
      list(v, 1, kitSize, 'kit', (id) => (typeof id === 'string' && gadget(id) ? id : bad('kit'))),
      'kit',
    ),
  )
  put('owed', (v) => whole(v, 1, 1e5, 'owed'))
  if (t.job?.kind === 'picture' && t.shut) bad('a picture has no doors')
  if (t.own && t.job?.kind !== 'picture') bad('only a picture has a drop of your own')
  if (unpaid(t) && (t.marks || t.kit || t.owed))
    bad('marks, gadgets and a sum are about points, and nothing here counts them')
  // Half of the gadgets go by the tilt, and their slips would promise what nobody can do.
  if (t.rail && t.kit) bad('gadgets need a tilt that moves')
  return t
}

// ─────────────── the catalogue

// Tuned with `npm run twists`. A twist belongs here when it spoils the printed
// game's best setup on at least a third of the 30 boards, by paying more for
// another or by not allowing it, and keeps the mean heist within about 40
// percent of the printed game. A comment marks each exception.
export const twists: Twist[] = [
  {
    id: 'dead-centre',
    name: 'Dead Centre',
    blurb: 'The middle cup pays 150. The corners pay 10.',
    cups: [10, 20, 50, 150, 50, 20, 10],
  },
  {
    id: 'crooked-floor',
    name: 'Crooked Floor',
    blurb: 'Cups pay more to the right, from 0 up to 200.',
    cups: [0, 10, 20, 30, 50, 100, 200],
  },
  {
    id: 'moonshine-run',
    name: 'Moonshine Run',
    blurb: 'Moons pay 60 a tag. Stars and bolts pay 10.',
    tag: [60, 10, 10],
  },
  {
    // Machines alone move too few first drops. Level cups leave nothing else to aim at.
    id: 'wrecking-crew',
    name: 'Wrecking Crew',
    blurb: 'Every cup pays 50. Machines pay five times over.',
    cups: [50, 50, 50, 50, 50, 50, 50],
    machines: 5,
  },
  {
    // A drop fewer changes no single drop, so the tags are priced to.
    id: 'short-fuse',
    name: 'Short Fuse',
    blurb: 'Three drops, not four. Every tag pays 80.',
    tag: [80, 80, 80],
    drops: 3,
  },
  {
    // The route is the point: most boards' best four drops reuse a chute.
    id: 'burned-bridges',
    name: 'Burned Bridges',
    blurb: 'Each chute works once. Pick your order.',
    once: true,
  },
  {
    // The point is which of the drops has to go without.
    id: 'steady-hands',
    name: 'Steady Hands',
    blurb: 'One nudge for the whole heist. Save it.',
    nudges: 1,
  },
  {
    // Any less and the Motherlode is still the better door, so nobody aims at the bolts.
    id: 'demolition-night',
    name: 'Demolition Night',
    blurb: 'No Reels, no Diamond Lock. Dynamite pays 300%.',
    bonus: { percent: 300, modes: ['dynamite'] },
    shut: ['reels', 'diamond'],
  },
  {
    // The best printed setup tags seven for the Motherlode, so the job starts at eight.
    id: 'clean-sweep',
    name: 'Clean Sweep',
    blurb: 'Tag eight different symbols for 500 more.',
    job: { kind: 'tags', count: 8, pay: 500 },
  },
  {
    // Nine boards of 30. The rest already have the bolts on their best line.
    id: 'cut-the-power',
    name: 'Cut the Power',
    blurb: 'Tag all three bolts for 250 more.',
    job: { kind: 'set', symbol: 2, pay: 250 },
  },
  {
    id: 'paint-the-corners',
    name: 'Paint the Corners',
    blurb: 'Land three drops in the corner cups for 400 more.',
    job: { kind: 'cups', cups: [0, 6], count: 3, pay: 400 },
  },
  {
    id: 'empty-pockets',
    name: 'Empty Pockets',
    blurb: 'Cups pay nothing until the vault opens. Every bonus pays 150%.',
    cups: [0, 0, 0, 0, 0, 0, 0],
    setupCups: true,
    bonus: { percent: 150 },
  },
]
export const twistById = (id: string) => twists.find((t) => t.id === id)
