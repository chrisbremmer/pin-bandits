// The clock and score ledger of a drop, without any drawing. The board feeds it
// elapsed milliseconds and performs whatever it returns, so a slow phone and a
// fast desktop hear, see and count the same events in the same order.
import { fps, hop, type Path, type Pin, type Point } from './physics'
import { gildPay } from './games/gild'
import { ripple, site, type Impact, type Kind } from './tricks'

export type FX = {
  kind: 'launch' | 'peg' | 'tag' | 'cup' | 'gate' | 'mark' | Kind
  x: number
  y: number
  points: number
  /** Launched balls and their split balls, numbered in volley order. */
  ball: number
  /** Set when a skip settles the remaining events at once. */
  skipped?: boolean
}
export type Cue = FX & {
  /** Simulation tick on the shared board clock. */
  time: number
  pin?: Pin
  impact?: Impact
  cup?: number
  /** The neon marker doubled this cup, or a golden ball found the gilded one. */
  doubled?: boolean
  gilded?: boolean
}
export type Run = {
  frames: Point[]
  /** Board tick of frames[0]. */
  start: number
  cup: number
  value: number
  /** Which path, and which ball of it. Zero is the launched one. */
  path: number
  child: number
}
export type Scene = {
  seed: number
  step: number
  /** Phase of the pegboard: 'setup' tags, anything else scores locks. */
  theme: string
  tags: number[]
  hits: number[]
  gold: number
  /** A twist's prices. Left out, everything pays as printed. */
  cups?: number[]
  tag?: number[]
  machines?: number
  percent?: number
}

/** Every ball of a play in a stable order. */
export function runs(paths: Path[], venue: number): Run[] {
  return paths.flatMap((p, path) => {
    const start = path * ripple(venue)
    return [
      { frames: p.frames, start, cup: p.cup, value: p.value, path, child: 0 },
      ...p.branches.map((b, i) => ({ ...b, start: start + b.start, path, child: i + 1 })),
    ]
  })
}

const order = { launch: 0, contact: 1, act: 2, gate: 3, cup: 4 }
/** Scored events in the one order everybody sees. Their points add up to the
 * pins, pockets and golden cup that the rules award for the same shots. */
export function cues(paths: Path[], scene: Scene): Cue[] {
  const balls = runs(paths, site(scene.seed))
  const list: (Cue & { rank: number })[] = []
  for (const [ball, r] of balls.entries()) {
    const { x, y } = r.frames[0]
    if (!r.child) list.push({ kind: 'launch', time: r.start, x, y, points: 0, ball, rank: order.launch })
    const end = r.frames[r.frames.length - 1]
    const time = r.start + r.frames.length - 1
    list.push({ kind: 'cup', time, x: end.x, y: end.y, points: r.value, ball, cup: r.cup, rank: order.cup })
  }
  for (const [path, p] of paths.entries()) {
    const first = balls.findIndex((r) => r.path === path)
    const { start } = balls[first]
    for (const c of p.contacts)
      list.push({
        kind: 'peg',
        time: start + c.frame,
        x: c.x,
        y: c.y,
        points: 0,
        ball: first + c.ball,
        pin: c.pin,
        rank: order.contact,
      })
    for (const e of p.triggers)
      list.push({
        kind: e.kind,
        time: start + e.frame,
        x: e.x,
        y: e.y,
        points: e.points * (scene.machines ?? 1),
        ball: first + e.ball,
        impact: e,
        rank: e.kind === 'nudge' ? order.gate + 0.5 : order.act,
      })
    if (p.gate) {
      const { x, y } = p.frames[p.gate]
      list.push({ kind: 'gate', time: start + p.gate, x, y, points: 0, ball: first, rank: order.gate })
    }
  }
  // Array sort is stable, so simultaneous events keep the engine's order.
  list.sort((a, b) => a.time - b.time || a.ball - b.ball || a.rank - b.rank)
  const setup = scene.theme === 'setup'
  const seen = new Set(setup ? scene.tags : scene.hits)
  // A twist reprices first hits during setup. Locks keep their printed pay.
  const tag = (id: number) => (setup ? scene.tag?.[Math.floor(id / 3)] : undefined) ?? 20
  // Every award of a bonus game is at its door's rate. Halves carry over to
  // the next award, so the flags add up to what the rules pay.
  let sum = 0
  const paid = (n: number) => {
    const before = Math.floor((sum * (scene.percent ?? 100)) / 100)
    sum += n
    return Math.floor((sum * (scene.percent ?? 100)) / 100) - before
  }
  return list.map(({ rank, ...cue }) => {
    if (cue.kind === 'peg' && cue.pin!.id >= 0 && !seen.has(cue.pin!.id)) {
      seen.add(cue.pin!.id)
      const points = !setup && scene.tags.includes(cue.pin!.id) ? 50 : tag(cue.pin!.id)
      return { ...cue, kind: 'tag', points: paid(points) }
    }
    if (cue.kind === 'cup') {
      const face = [100, 50, 20, 10, 20, 50, 100][cue.cup!]
      // Golden balls are the launched ones. Balls they split into are steel.
      const gilded = cue.cup === scene.gold && !balls[cue.ball].child
      const extra = gilded ? gildPay[scene.gold] : 0
      // A twisted cup keeps the neon marker's doubling, at its own value.
      const own = scene.cups ? (cue.points / face) * scene.cups[cue.cup!] : cue.points
      return { ...cue, doubled: cue.points > face, gilded, points: paid(own + extra) }
    }
    return { ...cue, points: paid(cue.points) }
  })
}

/** Ticks of slowed play leading up to the gate. */
export const lead = 62
/** Slowed ticks per real second, roughly 27% of the usual pace. */
export const crawl = 44
/** A slow window: `lead` ticks before the gate, gliding down over the first
 * `ease` of them to `crawl` ticks a second. */
export type Slow = {
  lead: number
  crawl: number
  ease: number
  /** A press counts only while the arrows are up, and they are up as long for every drop. */
  locked?: boolean
  /** How fast a carried ball makes its hop, in ticks a second. */
  hop?: number
  /** The ball slows down, but nothing is on offer. */
  quiet?: boolean
}
const printed: Slow = { lead, crawl, ease: 12 }
/** The save's window: a second and a half, with the ball all but still in the
 * mouth of its cup. By then that cup is certain: three ticks out it was right on
 * all 1,200 setup drops. The hop is as slow in reduced motion, where it is the
 * only sign of what a push did. */
export const hover: Slow = { lead: 3, crawl: 2, ease: 0, locked: true, hop: 120 }
/** Where no push could gain anything there is nothing to ask. The ball draws
 * breath for a third of a second and drops, and no arrow comes up. */
export const breath: Slow = { ...hover, crawl: 9, quiet: true }
const normal = fps * 1.35
const swift = fps * 2.1
export type Pace = {
  t: number
  /** Board tick of the gate, or 0 when nobody may nudge. */
  gate: number
  chosen: number
  /** The player has let the ball fall without waiting for the window to close. */
  kept?: boolean
  slow: boolean
  reduced: boolean
  /** Cinematic replay lingers around these ticks. */
  beats: number[]
  /** The slow window before the gate. Left out, the printed one. */
  window?: Slow
}
/** Whether the player is being offered the nudge right now. */
export const offered = (p: Pace) =>
  p.gate > 0 && !p.chosen && !p.kept && p.t >= p.gate - (p.window ?? printed).lead && p.t < p.gate
/** Simulation ticks per real second. */
export function pace(p: Pace): number {
  const base = p.reduced ? swift : normal
  const w = p.window ?? printed
  if (offered(p)) {
    // Glide into the crawl over the first few ticks.
    const settle = p.reduced || !w.ease ? 1 : Math.min(1, (p.t - p.gate + w.lead) / w.ease)
    return base + (w.crawl - base) * settle
  }
  // A nudge has been called: hurry to the gate so the thumb feels the kick.
  if (p.gate && p.chosen && p.t < p.gate) return base * (p.t > p.gate - w.lead ? 2.2 : 1)
  if (w.hop && p.gate && p.chosen && p.t < p.gate + hop.ticks) return w.hop
  if (p.slow && !p.reduced) {
    let near = 1
    for (const b of p.beats) {
      const d = p.t < b ? (b - p.t) / 34 : (p.t - b) / 26
      near = Math.min(near, d)
    }
    const ease = near * near * (3 - 2 * near)
    return normal * (0.2 + 0.42 * ease)
  }
  return base
}

/** The moments worth lingering on: the best trick, then the best cup. */
export function highlights(list: Cue[]): Cue[] {
  const top = (some: Cue[]) =>
    some.reduce<Cue | undefined>((a, b) => (a && a.points >= b.points ? a : b), undefined)
  const trick = top(list.filter((c) => c.kind !== 'cup' && (c.points > 0 || c.kind === 'split')))
  const cup = top(list.filter((c) => c.kind === 'cup'))
  return [trick, cup].filter((c): c is Cue => !!c)
}

export type FlightOptions = {
  live?: boolean
  slow?: boolean
  reduced?: boolean
  /** Supplies the nudged variant, identical up to the gate. */
  variant?: (direction: -1 | 1) => Path
  window?: Slow
}
export class Flight {
  t = 0
  chosen: -1 | 0 | 1 = 0
  kept = false
  cues: Cue[]
  balls: Run[]
  beats: Cue[]
  done = false
  /** Ticks after the last event before the board is handed back. */
  readonly tail = 42
  private next = 0

  constructor(
    private paths: Path[],
    private scene: Scene,
    private opts: FlightOptions = {},
  ) {
    this.cues = cues(paths, scene)
    this.balls = runs(paths, site(scene.seed))
    this.beats = highlights(this.cues)
  }
  get gate() {
    return this.opts.live ? this.paths[0].gate : 0
  }
  get end() {
    return this.cues[this.cues.length - 1].time + this.tail
  }
  get window() {
    return this.opts.window ?? printed
  }
  get clock(): Pace {
    return {
      t: this.t,
      gate: this.gate,
      chosen: this.chosen,
      kept: this.kept,
      slow: !!this.opts.slow,
      reduced: !!this.opts.reduced,
      beats: this.beats.map((b) => b.time),
      window: this.opts.window,
    }
  }
  get offered() {
    return !this.window.quiet && offered(this.clock)
  }
  /** Move the clock and return what happened, in order. Long gaps are cut into
   * short slices so the slow window lasts as long at any frame rate. */
  tick(ms: number): Cue[] {
    const from = this.gate - this.window.lead
    for (let left = ms; left > 0 && !this.done; left -= 4) {
      const to = this.t + (pace(this.clock) * Math.min(4, left)) / 1000
      // Three ticks are soon stepped over. Stop at the first, so no drop hangs shorter than another.
      this.t = this.window.locked && this.gate && this.t < from && to > from ? from : to
      if (this.t >= this.end) {
        this.t = this.end
        this.done = true
      }
    }
    return this.drain()
  }
  nudge(direction: -1 | 1): boolean {
    if (!this.gate || this.chosen || this.done || this.t >= this.gate || !this.opts.variant) return false
    // An early press would spend the save blind.
    if (this.window.locked && !this.offered) return false
    const path = this.opts.variant(direction)
    // Nothing answers a push at the wall, so it costs nothing.
    if (!path.triggers.some((t) => t.kind === 'nudge')) return false
    this.paths = [path]
    this.chosen = direction
    this.cues = cues(this.paths, this.scene)
    this.balls = runs(this.paths, site(this.scene.seed))
    this.beats = highlights(this.cues)
    return true
  }
  /** Let a hanging ball fall where it is. */
  keep(): boolean {
    if (!this.window.locked || !this.offered) return false
    return (this.kept = true)
  }
  /** Settle everything that is left, with the nudge chosen so far. */
  finish(): Cue[] {
    this.t = this.end
    this.done = true
    return this.drain().map((c) => ({ ...c, skipped: true }))
  }
  private drain() {
    const from = this.next
    while (this.next < this.cues.length && this.cues[this.next].time <= this.t) this.next++
    return this.cues.slice(from, this.next)
  }
}
