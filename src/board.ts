import {
  cupAt,
  cups,
  lanes,
  radius,
  railPin,
  saveGate,
  shift,
  shoot,
  type Path,
  type Pin,
  type Point,
} from './physics'
import type { Physics } from './shot'
import { fit, multiplier, parts, sensor, site, solo, sweep, venues, type Part } from './tricks'
import { ball, type Pose } from './balls'
import { gildPay } from './games/gild'
import { breath, cues, Flight, hover, type Cue, type FX, type Run } from './flight'
import { aim, aimY, saveAimY, type Aim } from './aim'
import { circled, lean, saves, stroke } from './chalk'
import { markPay } from './games/kit'
import {
  arrowSpots,
  chuteSlips,
  cupTag,
  priced,
  ringTag,
  figure,
  nudgeSlips,
  rim,
  ringed,
  type Asks,
  type Price,
  type Sign,
  type Slip,
} from './slips'
import {
  arc,
  box,
  brass,
  circle,
  field,
  forgetFields,
  goldPins,
  hardware,
  height,
  husk,
  label,
  light,
  linear,
  loadArt,
  look,
  machine,
  nail,
  poly,
  put,
  ring,
  round,
  shape,
  stamp,
  surface,
  target,
  well,
  width,
  type Ctx,
} from './board-art'

export type { FX }
export interface BoardView {
  seed: number
  step: number
  lanes: number[]
  rail: number
  tags: number[]
  hits: number[]
  gold: number
  theme: string
  reduced: boolean
  /** One to three hex colours of the equipped ball trail. */
  trail?: string[]
  /** Collectible ball worn, by ware id. Anything unknown is chrome. */
  ball?: string
  /** A twist's prices, printed and counted in place of the usual ones. */
  cups?: number[]
  tag?: number[]
  machines?: number
  /** What tonight's door pays, when that is not 100. */
  percent?: number
  /** Chutes the house has closed for this drop. */
  shut?: number[]
  /** The one of them where a watchman sits. */
  watch?: number
  /** What a job's kit pays on this drop, for the slips at the chutes and on the walls. */
  kit?: Asks
  /** Setup ends with this drop, so no next deflector is previewed. */
  last?: boolean
  /** Chalk each chute's first bounces on the glass while one is being picked. */
  aim?: boolean
  /** Between drops, a tap anywhere on the glass picks the chute above it. */
  tap?: boolean
  /** The heist's physics, for the shots the board works out itself. */
  physics?: Physics
  /** Saves left, on a heist that has them. */
  saves?: number
  /** A job's marks for this drop: the symbol and the cup that pay extra. */
  mark?: number[]
  /** Cups that a twist's side job still counts, whatever they pay. */
  wanted?: number[]
  /** The symbols of a picture to light. They wear a brass ring and the rest are dimmed.
   * Nothing on the glass has a price then: what a ball touches is as it was, but only
   * the picture lights up, and no number goes by. */
  want?: number[]
  /** Shots somebody has thrown, chalked on the glass as they went. */
  chalk?: Chalk[]
}
/** One line of chalk, and another stroke for every ball that split off it. The
 * bright one is being followed, so it stays up under its ball. */
export interface Chalk {
  strokes: Point[][]
  color: string
  bright?: boolean
}
/** What the launched ball will pay in the cup to its left, in its own and in the
 * one to its right. At a wall there is no cup on that side. */
export type Offer = [left: number | null, stay: number, right: number | null]
export type PlayOptions = {
  /** Setup drop: the player may nudge once before the gate. */
  live?: boolean
  /** Cinematic slow motion for a replay. */
  slow?: boolean
  onFX?: (fx: FX) => void
  /** The nudge is spent, whichever way it was asked for. */
  /** `glass` is for a tap on the glass, which has no button of its own to answer. */
  onNudge?: (way: -1 | 1, glass: boolean) => void
  /** A save is on offer, or no longer is. */
  onOffer?: (pays?: Offer) => void
  /** After each composited render, for clip recording. */
  onFrame?: (canvas: HTMLCanvasElement) => void
}

type Mote = {
  kind: 'spark' | 'shard' | 'puff' | 'ring' | 'peg'
  x: number
  y: number
  vx: number
  vy: number
  size: number
  spin: number
  color: string
  age: number
  life: number
}
type Note = {
  text: string
  x: number
  y: number
  size: number
  color: string
  age: number
  life: number
  /** A sum that gadgets had a hand in: it is counted up from here, with their names under it. */
  from?: number
  to?: number
  by?: string[]
}
const chalk = '#fffbe8'
/** Why a gadget that was awake has paid nothing. */
const unmarked = 'No mark struck'
const calm = { x: 300, y: 360, zoom: 1 }
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n))
const covers = (r: DOMRect, { clientX: x, clientY: y }: PointerEvent) =>
  x >= r.left && x < r.right && y >= r.top && y < r.bottom

/** `select` is told of a chute that was picked, and whether only by a tap on the glass under it. */
export async function createBoard(host: HTMLElement, select: (lane: number, glass?: boolean) => void) {
  // Letters are printed into the enamel, so wait briefly for their face.
  const face = document.fonts?.load('bold 24px "Lilita One"').catch(() => undefined)
  await Promise.all([loadArt(), Promise.race([face, new Promise((r) => setTimeout(r, 1500))])])
  const canvas = document.createElement('canvas')
  Object.assign(canvas.style, {
    display: 'block',
    width: '100%',
    height: '100%',
    touchAction: 'manipulation',
  })
  canvas.setAttribute('role', 'img')
  const c = canvas.getContext('2d', { alpha: false })!
  host.replaceChildren(canvas)

  let view: BoardView
  let venue = 0
  let scale = 0
  let base = surface(1, 1, 1)
  let paused = false
  let flight: Flight | null = null
  let settle: (() => void) | null = null
  let options: PlayOptions = {}
  // Decorative time. Never read by anything that scores.
  let clock = 0
  let idle = 0

  // What the current drop has used up or broken, taken from fired cues only.
  const spent = new Set<number>()
  const broken = new Set<number>()
  const strikes = new Map<number, number>()
  const flash = new Map<Pin, number>()
  const lit = new Map<number, Pin>()
  let omitted = new Set<number>()
  // Particles are pooled: old motes are overwritten, never reallocated.
  const motes: Mote[] = []
  let slot = 0
  let notes: Note[] = []
  let jolt = { x: 0, y: 0 }
  let camera = { ...calm }
  let offer = 0
  // The cup under the launched ball when its save comes up.
  let mouth = 0
  // From which tick the neon marker waits for that ball, and the tick it stands at.
  let lamp: { from: number; at: number } | undefined
  // Chalk: each chute's shot as far as the aim line, and how much of the
  // chosen one has been drawn in.
  let lines: (Aim & { rail: number })[] = []
  let chalked = ''
  let drawn = 1
  let sketching = 0
  // The marked symbol and the marked cup each pay once a drop, whichever ball
  // takes them and however often one comes back.
  let struck = false
  let framed = false
  /** Balls of this drop that are in a cup. */
  let down = 0
  // The price at the marks as it was and as it is now, and since when, so that it can
  // be seen to change when a gadget wakes.
  let price = { board: '', from: 0, to: 0, at: 0 }
  /** The slips under the chutes, while a ball waits in one of them. */
  let hung: Slip[] | undefined

  // When a ball last came down by itself, and whether the press now on the glass
  // began before that or just after it. Below the chutes such a press was meant
  // for the ball, and is no aim.
  let landed = -1e9
  let late = false

  // Match the five physical chutes with native focusable buttons. Their
  // hit regions extend below the brass to support one-handed phone play.
  const selectors = lanes.map((_, i) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('aria-label', 'Chute ' + (i + 1))
    button.setAttribute('aria-keyshortcuts', String(i + 1))
    Object.assign(button.style, {
      position: 'absolute',
      left: 'calc(50% + ' + (i - 2.5) + ' * max(16.6667%, min(44px, 20%)))',
      top: '0',
      width: 'max(16.6667%, min(44px, 20%))',
      height: '15%',
      minHeight: '44px',
      outlineOffset: '-4px',
      background: 'transparent',
      padding: '0',
      border: 'none',
      borderRadius: '10px',
    })
    button.addEventListener('click', (e) => {
      if (!paused && !flight && view?.lanes.length === 1) select(i)
      if (e.detail) button.blur()
    })
    host.append(button)
    return button
  })

  // Tapping either half of the glass during the slow window nudges that way.
  // A save is asked for by the cup: one next door, or the ball's own. A cup out
  // of reach is no answer, and never stands for a nearer one.
  host.addEventListener('pointerdown', (e) => {
    late = !!flight || performance.now() - landed < 500
    if (paused || !e.isPrimary || e.button > 0) return
    // The chutes let every press through to the glass until the last ball is counted
    // up. The press that hurries the count along finds them back, and picks its own.
    if (!flight && e.target === canvas) {
      const i = selectors.findIndex((b) => !b.disabled && covers(b.getBoundingClientRect(), e))
      if (i >= 0) select(i)
      return
    }
    if (!flight?.offered) return
    const r = canvas.getBoundingClientRect()
    const x = (e.clientX - r.left) / r.width
    const way = saving() ? cupAt(x * width) - mouth : x < 0.5 ? -1 : 1
    if (Math.abs(way) > 1) return
    if (way ? nudge(way < 0 ? -1 : 1, true) : keep()) e.preventDefault()
  })
  const saving = () => view.physics === 'save'
  // The chutes are a long way up from the thumb that drops, so between drops the
  // whole glass can stand for them, each chute for the column under it.
  host.addEventListener('click', (e) => {
    if (e.target !== canvas || late || paused || flight || !view?.tap || view.lanes.length !== 1) return
    const r = canvas.getBoundingClientRect(),
      x = ((e.clientX - r.left) / r.width) * width
    const away = lanes.map((at) => Math.abs(at - x)),
      i = away.indexOf(Math.min(...away))
    if (!selectors[i].disabled) select(i, true)
  })

  // ─────────────── static layer

  function fitScreen() {
    // Avoid a 2x framebuffer for a much smaller phone viewport.
    const need = ((host.clientWidth || 360) * window.devicePixelRatio) / width
    const next = clamp(Math.ceil(need * 4) / 4, 1, 2)
    if (next === scale) return
    scale = next
    canvas.width = width * scale
    canvas.height = height * scale
    base = surface(scale)
    forgetFields()
  }
  function bake(chosen: number[], omit: Set<number>) {
    const { seed, step } = view
    omitted = omit
    base.drawImage(field(venue, view.theme, scale, saving() ? saveGate.y : undefined), 0, 0, width, height)
    hardware(
      base,
      {
        ...view,
        venue,
        lanes: chosen,
        delta: shift(seed, step),
        queued: (x: number, y: number) => ball(base, view.ball, x, y, { gold: view.gold >= 0 }),
        preview: chosen.length ? upcoming() : undefined,
      },
      omit,
    )
  }
  /** Where the gold pins stand for the drop after this one, if it is of the same kind. */
  function upcoming() {
    const { seed, step, last } = view
    return !last && (step < 3 || step === 4 || step === 5) ? shift(seed, step + 1) : undefined
  }
  function reset() {
    spent.clear()
    broken.clear()
    strikes.clear()
    flash.clear()
    lit.clear()
    offer = 0
    struck = false
    framed = false
    down = 0
    camera = { ...calm }
    jolt = { x: 0, y: 0 }
  }

  /** Whether chalk belongs on the glass: one chute to pick, and the option on. */
  const aiming = () => !!view.aim && view.lanes.length === 1
  /** Symbols that are lit, for good on the pegboard and for one ball in a bonus. */
  const glowing = () => (view.theme === 'setup' ? view.tags : view.hits)
  /** Symbols the chosen chute's line will tag that are not tagged yet. */
  const fresh = () => (lines[view.lanes[0]]?.pins ?? []).filter((p) => !glowing().includes(p.id))
  /** Work out the lines for this board. The chosen chute's comes first: it is
   * the very shot a drop will ask for. The others follow a frame apart, so a
   * slow phone never stalls on them. */
  function sketch() {
    cancelAnimationFrame(sketching)
    const { seed, step, rail, physics } = view
    const board = [seed, step, physics].join()
    const depth = saving() ? saveAimY : aimY
    const line = (lane: number) =>
      (lines[lane] = { ...aim(shoot(seed, step, lane, rail, 0, physics), depth), rail })
    if (!chalked.startsWith(board + '/')) lines = []
    if (!aiming()) {
      chalked = ''
      delete canvas.dataset.aim
      return
    }
    const chosen = view.lanes[0]
    if (lines[chosen]?.rail !== rail) line(chosen)
    // A newly picked chute has its line drawn in. Tilting the rail moves nothing up here.
    if (chalked !== board + '/' + chosen) drawn = view.reduced ? 1 : 0
    chalked = board + '/' + chosen
    // For tests and screen readers: the chosen chute, and the symbols ringed for it.
    canvas.dataset.aim = [chosen + 1, ...fresh().map((p) => p.id)].join(' ')
    const next = () => {
      const lane = [0, 1, 2, 3, 4].find((i) => lines[i]?.rail !== rail && !view.shut?.includes(i))
      if (lane === undefined || flight || chalked !== board + '/' + chosen) return
      line(lane)
      hang()
      paint()
      sketching = requestAnimationFrame(next)
    }
    sketching = requestAnimationFrame(next)
  }
  function show(o: BoardView) {
    const moved = !view || view.seed !== o.seed || view.theme !== o.theme
    view = { ...o, lanes: [...o.lanes], tags: [...o.tags], hits: [...o.hits] }
    venue = site(o.seed)
    if (!flight) sketch()
    const from = o.lanes.length
      ? ` Chute ${o.lanes.map((i) => i + 1).join(', ')}, rail ${o.rail === 1 ? 'right' : 'left'},`
      : ''
    const done = o.want
      ? o.want.filter((id) => o.tags.includes(id)).length + ' of ' + o.want.length + ' lit.'
      : o.tags.length + ' tags.'
    const raised = (o.kit?.chutes ?? []).flatMap((more, i) => (more ? `${more} from chute ${i + 1}` : []))
    canvas.setAttribute(
      'aria-label',
      `${venues[venue].name} board.${from} ${done}` +
        (aiming() ? ' The line from this chute tags ' + fresh().length + ' more.' : '') +
        (o.saves !== undefined ? ' Saves left: ' + o.saves + '.' : '') +
        (o.mark
          ? ` A ringed ${['moon', 'star', 'bolt'][Math.floor(o.mark[0] / 3)]} pays ${markPay.symbol + lift()} more, and cup ${o.mark[1] + 1} ${markPay.cup + lift()} more.`
          : '') +
        (o.watch === undefined ? '' : ` The watchman shuts chute ${o.watch + 1}.`) +
        (raised.length ? ` Both marks go up by ${raised.join(', ')}.` : ''),
    )
    selectors.forEach((button, i) => {
      button.disabled = o.lanes.length !== 1 || !!o.shut?.includes(i)
      button.style.pointerEvents = ''
      button.style.cursor = button.disabled ? 'default' : 'pointer'
      button.setAttribute('aria-pressed', String(o.lanes.includes(i)))
    })
    canvas.style.cursor = o.tap && o.lanes.length === 1 ? 'pointer' : ''
    if (flight) return
    if (moved) {
      motes.length = 0
      notes = []
    }
    fitScreen()
    reset()
    hang()
    bake(view.lanes, new Set())
    paint()
    rest()
  }

  // ─────────────── effects

  function mote(
    kind: Mote['kind'],
    x: number,
    y: number,
    vx: number,
    vy: number,
    size: number,
    color: string,
    life: number,
  ) {
    const m = { kind, x, y, vx, vy, size, color, life, age: 0, spin: Math.random() * round }
    if (motes.length < 260) motes.push(m)
    else motes[(slot = (slot + 1) % 260)] = m
  }
  function sparks(x: number, y: number, n: number, color: string, speed = 260, size = 2.4) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * round,
        v = speed * (0.35 + Math.random() * 0.65)
      mote('spark', x, y, Math.cos(a) * v, Math.sin(a) * v - 60, size, color, 0.35 + Math.random() * 0.3)
    }
  }
  function shards(x: number, y: number, n: number, colors: string[]) {
    for (let k = 0; k < n; k++)
      mote(
        'shard',
        x + (Math.random() - 0.5) * 30,
        y + (Math.random() - 0.5) * 16,
        (Math.random() - 0.5) * 340,
        -60 - Math.random() * 240,
        5 + Math.random() * 7,
        colors[k % colors.length],
        0.6 + Math.random() * 0.4,
      )
  }
  function puffs(x: number, y: number, n: number, color: string, vx = 0, vy = -30) {
    for (let k = 0; k < n; k++)
      mote(
        'puff',
        x,
        y,
        vx * Math.random() + (Math.random() - 0.5) * 90,
        vy + (Math.random() - 0.5) * 90,
        12 + Math.random() * 14,
        color,
        0.5 + Math.random() * 0.35,
      )
  }
  function halo(x: number, y: number, size: number, color: string, life = 0.4) {
    mote('ring', x, y, 0, 0, size, color, life)
  }
  function note(
    text: string,
    x: number,
    y: number,
    size: number,
    color = '#fff2bd',
    sum?: Pick<Note, 'from' | 'to' | 'by'>,
  ) {
    // A picture is lit or it is not. No points go up over one.
    if (view.want) return
    // Stack simultaneous awards instead of printing them on each other.
    for (let tries = 0; tries < 6; tries++)
      if (notes.some((n) => n.age < 0.35 && Math.abs(n.x - x) < 46 && Math.abs(n.y - y) < size * 0.9))
        y -= size * 0.95
    const half =
      Math.max(size * text.length, 21 * Math.max(0, ...(sum?.by ?? []).map((name) => name.length))) * 0.32
    notes.push({
      text,
      x: clamp(x, half, width - half),
      y: clamp(y, 70, 650),
      size,
      color,
      age: 0,
      life: sum ? 1.9 : 1,
      ...sum,
    })
    if (notes.length > 24) notes.shift()
  }
  function shake(x: number, y: number) {
    if (!view.reduced) jolt = { x: jolt.x + x, y: jolt.y + y }
  }

  /** Where the ball's rim met a pin. Ledges and the rail are always below it. */
  function touch({ x, y, pin }: Cue): [number, number] {
    if (!pin || pin === railPin || (pin as Part).bar) return [x, y + radius]
    const d = Math.hypot(pin.x - x, pin.y - y) || 1
    return [x + ((pin.x - x) / d) * radius, y + ((pin.y - y) / d) * radius]
  }
  /** The gadgets that are awake on this drop, as it is set or as it was nudged, and what
   * each adds to both marks. */
  const awake = () => view.kit?.raise[1 + (flight?.chosen ?? 0)] ?? []
  const lift = () => awake().reduce((sum, [, more]) => sum + more, 0)
  /** A job's mark pays the moment it is taken. What it pays by itself and what the gadgets
   * made of it go up as one sum, with their names under it. */
  function took(own: number, at: number, low: number, size: number, cue: Partial<Cue> = {}, by = awake()) {
    const { x = at, y = low, ball = 0, skipped } = cue
    const points = own + by.reduce((sum, [, more]) => sum + more, 0)
    // High enough that the points of the cup itself, which rise faster, stay clear of the names.
    if (!skipped && by.length)
      note(figure(points), at, low - 16 - 24 * by.length, size * 1.25, '#ffd23f', {
        from: own,
        to: points,
        by: by.map(([name]) => name),
      })
    else if (!skipped) note('+' + points, at, low, size, chalk)
    options.onFX?.({ kind: 'mark', x, y, points, ball, ...(skipped && { skipped: true }) })
  }
  function perform(cue: Cue, onHit: (id: number) => void) {
    const { x, y, impact, pin } = cue
    // A symbol outside the picture is a pin like any other, and a cup is a cup.
    const kind = cue.kind === 'tag' && view.want && !view.want.includes(pin!.id) ? 'peg' : cue.kind
    const points = view.want ? 0 : cue.points
    const busy = !view.reduced && !cue.skipped
    const l = look(venue, view.theme)
    const part = impact?.part === undefined ? undefined : parts(venue)[impact.part]
    const alone = solo(view.step)
    if (pin && pin !== railPin && !(pin as Part).bar) flash.set(pin, clock)
    if (view.mark && pin?.id === view.mark[0] && !struck) {
      struck = true
      if (busy) halo(pin.x, pin.y, 84, chalk, 0.6)
      took(markPay.symbol, pin.x, pin.y - 80, 36, cue)
    }
    if (view.mark && kind === 'cup' && cue.cup === view.mark[1] && !framed) {
      framed = true
      took(markPay.cup, (cue.cup + 0.5) * well, 588, 38, cue)
    }
    if (kind === 'tag') {
      lit.set(pin!.id, pin!)
      if (busy) {
        halo(pin!.x, pin!.y, 60, '#ffd98a', 0.5)
        sparks(pin!.x, pin!.y, 12, '#ffe39b', 300)
      }
      if (!cue.skipped) note('+' + points, pin!.x, pin!.y - 34, 30)
      onHit(pin!.id)
    } else if (kind === 'peg') {
      if (busy) sparks(...touch(cue), 2, '#fff0c4', 130, 1.6)
    } else if (part) {
      flash.set(part, clock)
      if (kind === 'chip' && !part.lives) broken.add(part.n)
      else if (kind === 'chip') strikes.set(part.n, (strikes.get(part.n) ?? 0) + 1)
      else if (alone) spent.add(part.n)
      if (kind === 'chip' && part.lives && alone && strikes.get(part.n)! >= part.lives) spent.add(part.n)
      if (kind === 'portal' && alone) spent.add(part.next!)
      if (kind === 'blast' && !part.crater && alone) broken.add(part.n)
      if (busy) act(cue, part)
      if (points && !cue.skipped)
        note(
          '+' + points,
          part.x,
          part.y - (part.r || 14) - 12,
          points >= 20 ? 30 : 23,
          points >= 20 ? '#ffd23f' : l.emblem,
        )
    }
    if (busy && kind === 'nudge') {
      const way = impact!.to!.x
      shake(way * 13, 3)
      for (let k = 0; k < 7; k++)
        mote('spark', x - way * 14, y + (k - 3) * 6, -way * (180 + k * 22), 0, 3, '#fff2bd', 0.35)
      halo(x, y, 46, '#ffe08a', 0.35)
    }
    if (busy && kind === 'launch') puffs(x, y + 6, 2, '#ffd98a')
    if (kind === 'cup') {
      // For tests: the cup the launched ball was shown to land in.
      if (!cue.ball) canvas.dataset.cup = String(cue.cup)
      const cx = (cue.cup! + 0.5) * well
      down++
      // A gadget was awake and the last ball is in without a mark. That is said once, where
      // the sum would have gone up, and not how much it would have been.
      if (view.mark && !struck && !framed && awake().length && down === flight?.balls.length) {
        canvas.dataset.none = unmarked
        if (!cue.skipped) note(unmarked, cx, 578, 25, chalk, { by: [] })
      }
      if (!cue.skipped) {
        note(
          '+' + points,
          cx,
          628,
          points >= 100 ? 40 : points >= 50 ? 34 : 28,
          points >= 100 ? '#ffd23f' : '#fff6cf',
        )
        if (cue.doubled) note('×2', cx, 596, 26, l.accent)
      }
      if (busy) {
        const more = !view.want && (cue.gilded || cue.doubled)
        halo(cx, 664, points >= 100 ? 90 : 56, more ? l.accent : '#ffd264', 0.5)
        for (let k = 0; k < 4 + points / 9; k++)
          mote(
            'spark',
            cx + (Math.random() - 0.5) * 50,
            648,
            (Math.random() - 0.5) * 220,
            -160 - Math.random() * (160 + points * 2),
            3.4,
            k % 3 ? '#ffd45e' : '#fff6cf',
            0.6 + Math.random() * 0.4,
          )
      }
    }
    if (kind !== 'peg' || !cue.skipped)
      options.onFX?.({ kind, x, y, points, ball: cue.ball, ...(cue.skipped && { skipped: true }) })
  }
  /** The visible part of a machine going off. */
  function act(cue: Cue, part: Part) {
    const { kind, x, y } = cue
    const l = look(venue, view.theme)
    if (kind === 'split') {
      halo(x, y, 44, '#ffffff', 0.35)
      sparks(x, y, 7, l.accent)
      sparks(x, y, 7, '#ff6a4d')
    } else if (kind === 'blast') {
      halo(x, y, part.crater ? 120 : 84, '#ffb43f', 0.45)
      sparks(x, y, part.crater ? 26 : 16, '#ffd257', part.crater ? 460 : 380, 3.2)
      puffs(x, y, 6, venue === 4 ? '#7c2a18' : '#5c5348')
      if (part.crater)
        for (let k = 0; k < 14; k++)
          mote(
            'spark',
            x,
            y - 8,
            (Math.random() - 0.5) * 190,
            -320 - Math.random() * 380,
            4.5,
            k % 2 ? '#ff7a1f' : '#ffe07a',
            0.9,
          )
      shake((x - 300) / 60, 7)
    } else if (kind === 'chip' && part.lives) {
      halo(x, y, part.r + 34, '#ff6cc0', 0.35)
      sparks(x, y, 6, l.accent, 280)
    } else if (kind === 'chip') {
      if (part.box)
        shards(x, y, 6, venue === 4 ? ['#6b2f33', '#ff8a2e', '#3b1820'] : ['#d79a46', '#8a511b', '#ffeec2'])
      else mote('peg', x, y, (Math.random() - 0.5) * 260, -150 - Math.random() * 130, 1, '', 0.9)
      if (part.box) puffs(x, y, 2, venue === 4 ? '#5c241c' : '#8d7650')
    } else if (kind === 'cannon') {
      const f = part.fire!,
        d = Math.hypot(f.x, f.y),
        mx = x + (f.x / d) * 40,
        my = y + (f.y / d) * 40
      halo(mx, my, 50, '#ffd98a', 0.3)
      puffs(mx, my, 8, '#cbbfae', f.x * 0.3, f.y * 0.2)
      sparks(mx, my, 10, '#ffcf5e', 330, 3)
      shake(-f.x / 70, -f.y / 90)
    } else if (kind === 'portal') {
      const to = cue.impact!.to!
      halo(x, y, 50, '#ffffff', 0.35)
      halo(to.x, to.y, 74, l.accent, 0.5)
      sparks(to.x, to.y, 14, l.accent, 300)
    } else if (kind === 'vortex') {
      halo(x, y, 70, '#aef1ff', 0.45)
      sparks(x, y, 14, '#c9f7ff', 300, 3)
    }
  }
  /** Age decorations by real time. Returns whether anything is still showing. */
  function drift(dt: number) {
    for (let k = motes.length; k--;) {
      const m = motes[k]
      m.age += dt
      if (m.age >= m.life) {
        motes[k] = motes[motes.length - 1]
        motes.pop()
        continue
      }
      m.x += m.vx * dt
      m.y += m.vy * dt
      if (m.kind === 'puff') {
        m.vx *= 1 - 2 * dt
        m.vy *= 1 - 2 * dt
      } else if (m.kind !== 'ring') m.vy += 720 * dt
    }
    for (const n of notes) n.age += dt
    notes = notes.filter((n) => n.age < n.life)
    const still = Math.exp(-dt * 11)
    jolt.x = Math.abs(jolt.x) < 0.2 ? 0 : jolt.x * still
    jolt.y = Math.abs(jolt.y) < 0.2 ? 0 : jolt.y * still
    return motes.length > 0 || notes.length > 0
  }

  // ─────────────── painting

  function where(r: Run, t: number): Point | null {
    const n = t - r.start
    if (n < 0) return r.child ? null : r.frames[0]
    if (n >= r.frames.length - 1) return null
    const i = Math.floor(n),
      a = r.frames[i],
      b = r.frames[i + 1]
    // A portal is a jump, never a streak across the glass.
    if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 40) return a
    return { x: a.x + (b.x - a.x) * (n - i), y: a.y + (b.y - a.y) * (n - i) }
  }
  /** Which way a ball is moving, no longer than one. */
  function heading(r: Run, t: number): Point {
    const a = where(r, t - 2),
      b = where(r, t)
    if (!a || !b) return { x: 0, y: 0.5 }
    const x = b.x - a.x,
      y = b.y - a.y,
      far = Math.max(8, Math.hypot(x, y))
    return { x: x / far, y: y / far }
  }
  /** The machine holding this ball at a tick, if any. */
  function holder(r: Run, ball: number, t: number) {
    const cue = flight!.cues.find(
      (k) =>
        k.ball === ball &&
        k.impact?.since !== undefined &&
        t < k.time &&
        t >= k.time - (k.impact.frame - k.impact.since),
    )
    if (!cue) return
    const length = cue.impact!.frame - cue.impact!.since!
    return { part: parts(venue)[cue.impact!.part!], left: (cue.time - t) / length }
  }
  function colors() {
    const own = view.trail?.length ? view.trail : [look(venue, 'setup').line]
    return own
  }
  const tints = ['#ffcf61', '#94d1ff', '#ff9d7a', '#c6ff8a', '#e6a5ff']

  function zones() {
    for (const z of venues[venue].zones) {
      const heavy = z.pull > 1
      const color = heavy ? '#e39bff' : '#b9ff8f'
      const move = view.reduced ? 0 : (clock * (heavy ? 95 : 26)) % 44
      c.strokeStyle = color
      c.lineCap = 'round'
      for (let k = -1; k < z.h / 44; k++) {
        const y = z.y + k * 44 + move,
          fade = Math.min(1, (y - z.y) / 30, (z.y + z.h - y - 14) / 24)
        if (fade <= 0) continue
        c.globalAlpha = fade * (heavy ? 0.6 : 0.36)
        c.lineWidth = heavy ? 5 : 2.5
        const x = z.x + z.w / 2,
          half = heavy ? 13 : (z.w / 2 - 30) * (0.72 + (0.28 * (y - z.y)) / z.h)
        c.beginPath()
        if (heavy) {
          c.moveTo(x - half, y)
          c.lineTo(x, y + 11)
          c.lineTo(x + half, y)
        } else {
          c.ellipse(x, y, half, 7, 0, 0.15, Math.PI - 0.15)
        }
        c.stroke()
      }
    }
    c.globalAlpha = 1
  }
  function machinery(t: number) {
    for (const p of fit(venue, view.step)) {
      if (!p.kind) {
        if (omitted.has(p.n) && !broken.has(p.n)) put(c, nail(venue, p.n), p.x, p.y)
        continue
      }
      if (broken.has(p.n)) continue
      const since = clock - (flash.get(p) ?? -9)
      const kick = view.reduced ? 0 : Math.max(0, 1 - since / 0.22)
      if (spent.has(p.n)) {
        put(c, husk(p, venue), p.x, p.y)
        if (kick && p.lives) put(c, machine(p, venue), p.x, p.y, 1 + 0.2 * kick)
        continue
      }
      const turn =
        view.reduced || (p.kind !== 'vortex' && p.kind !== 'portal')
          ? 0
          : clock * (p.kind === 'vortex' ? 2.4 : 1.3) * (p.x < 300 ? 1 : -1)
      if (p.kind === 'vortex' && p.x > 300) {
        // Mirror the arms so each pool winds the way it turns.
        c.save()
        c.translate(p.x, p.y)
        c.scale(-1, 1)
        put(c, machine(p, venue), 0, 0, 1, -turn)
        c.restore()
      } else put(c, machine(p, venue), p.x, p.y, 1 + 0.16 * kick, turn)
      if (p.lives && !view.want) {
        const left = p.lives - (alone() ? (strikes.get(p.n) ?? 0) : 0)
        for (let k = 0; k < p.lives; k++)
          circle(c, p.x + (k - 1) * 11, p.y + p.r + 9, 3.4, k < left ? '#fff3a8' : '#3a1238', '#150a08', 1.4)
      }
      if (p.crater) {
        const beat = view.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(clock * 2.6 + p.x)
        c.globalAlpha = 0.35 + 0.25 * beat
        c.globalCompositeOperation = 'lighter'
        put(c, light('#ff7a1f'), p.x, p.y - 8, 0.7)
        c.globalCompositeOperation = 'source-over'
        c.globalAlpha = 1
      }
    }
    if (flight && venue === 4) front(t)
  }
  const alone = () => solo(view.step)
  /** Lava racing along the vein between the rocks it breaks. */
  function front(t: number) {
    for (const cue of flight!.cues) {
      const e = cue.impact
      if (e?.by === undefined || !parts(venue)[e.by].crater) continue
      const left = (cue.time - t) / 9
      if (left <= 0 || left > 1) continue
      const p = parts(venue)[e.part!],
        dir = e.by < p.n ? 1 : -1,
        from = parts(venue)[p.n - dir]
      const x = p.x + (from.x - p.x) * left,
        y = p.y + (from.y - p.y) * left + (from.crater ? 14 * left : 0)
      put(c, light('#ffb02e'), x, y, 0.5)
      circle(c, x, y, 7, '#fff3b0', '#ff5a12', 3)
    }
  }
  /** The tick the neon marker stands at. While a ball hangs for a save, and until
   * it is down, that is where it pays, whichever cup the ball goes to. */
  function neon(t: number) {
    const tick = Math.max(0, Math.ceil(t - 0.0001))
    return flight && lamp && tick >= lamp.from && tick < flight.balls[0].frames.length ? lamp.at : tick
  }
  /** Brass round what a picture asks for, and a shade over what it does not. */
  function picture() {
    if (!view.want) return
    const beat = view.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(clock * 3)
    for (const pin of fit(venue, view.step)) {
      if (pin.id < 0) continue
      if (!view.want.includes(pin.id)) {
        c.globalAlpha = 0.6
        circle(c, pin.x, pin.y, 24, look(venue, 'setup').deep)
        c.globalAlpha = 1
        continue
      }
      const done = view.tags.includes(pin.id) || lit.has(pin.id)
      c.globalCompositeOperation = 'lighter'
      c.globalAlpha = done ? 0.8 : 0.22 + 0.2 * beat
      put(c, light(done ? '#ffb02e' : '#ffe08a'), pin.x, pin.y, done ? 1.1 : 0.95)
      c.globalAlpha = 1
      c.globalCompositeOperation = 'source-over'
      ring(c, pin.x, pin.y, 28, '#1a0d08', 9)
      ring(c, pin.x, pin.y, 28, done ? '#fff3b0' : '#e0a040', 5)
      ring(c, pin.x, pin.y, 29.5, done ? '#ffffff' : '#ffe9b0', 1.4)
    }
  }
  /** The crew's chalk goes on over everything that stands on the board, with a dark
   * edge under it: five places have five colours of glass. */
  function crewChalk() {
    const lines = (view.chalk ?? []).filter((l) => l.bright || !flight)
    for (const { strokes, color, bright } of [...lines].sort(
      (a, b) => Number(!!a.bright) - Number(!!b.bright),
    )) {
      const faint = !bright && lines.some((l) => l.bright)
      const trace = () => {
        c.beginPath()
        for (const line of strokes)
          for (const [i, p] of line.entries()) {
            const from = line[i - 1]
            // A portal is a jump, never a streak across the glass.
            if (from && Math.abs(from.x - p.x) + Math.abs(from.y - p.y) <= 40) c.lineTo(p.x, p.y)
            else c.moveTo(p.x, p.y)
          }
        c.stroke()
      }
      c.lineCap = c.lineJoin = 'round'
      c.globalAlpha = faint ? 0.3 : 0.75
      c.strokeStyle = '#0b0705'
      c.lineWidth = bright ? 13 : 9
      trace()
      c.globalAlpha = faint ? 0.5 : 1
      c.strokeStyle = color
      c.lineWidth = bright ? 7 : 4.5
      trace()
      // The tooth of the glass shows through.
      c.globalAlpha = faint ? 0.15 : 0.32
      c.strokeStyle = '#0b0705'
      c.lineWidth = bright ? 7 : 4.5
      c.lineCap = 'butt'
      c.setLineDash([1.5, 5, 1, 8, 2, 6])
      trace()
      c.setLineDash([])
    }
    c.globalAlpha = 1
  }
  /** The neon marker sits on the cup the scoring clock says it does. */
  function marker(t: number) {
    if (venue !== 1 || view.want) return
    const x = multiplier(view.step, neon(t)) * well
    c.globalCompositeOperation = 'lighter'
    c.globalAlpha = 0.75
    put(c, light('#24e9ff'), x + well / 2, 668, 0.95)
    c.globalAlpha = 1
    c.globalCompositeOperation = 'source-over'
    for (const [w, color] of [
      [9, '#12344f'],
      [5, '#27ecff'],
      [1.8, '#ffffff'],
    ] as const) {
      c.beginPath()
      c.roundRect(x + 4, 664, well - 8, 51, 7)
      c.lineWidth = w
      c.strokeStyle = color
      c.stroke()
    }
    sign(t)
  }
  /** What the marker does, on a plate over its cup. */
  function sign(t: number) {
    const tick = neon(t),
      cup = multiplier(view.step, tick),
      next = multiplier(view.step, tick + sweep),
      left = 1 - (tick % sweep) / sweep
    const mid = (cup + 0.5) * well,
      way = Math.sign(next - cup)
    box(c, mid - 25, 632, 50, 27, 7, '#0d1238', '#27ecff', 2.5)
    label(c, '×2', mid, 646, 23, '#eaffff', '#0a5f8d', 3)
    // Time left on this cup, and where the marker hops next.
    for (let k = 0; k < 4; k++) circle(c, mid - 15 + k * 10, 625, 2.8, k < left * 4 ? '#fff3a8' : '#36204a')
    poly(
      c,
      [
        [mid + way * 31, 639],
        [mid + way * 40, 646],
        [mid + way * 31, 653],
      ],
      '#ffd45e',
      '#150a08',
      1.5,
    )
  }

  /** A job's marks, chalked on the glass: a ring round the symbol and a frame
   * round the cup, each tagged with what it pays. Dashes and white set them
   * apart from the neon marker by shape as well as colour. */
  function marks(t: number) {
    if (!view.mark) return
    const cup = view.mark[1]
    // Another chute, rail or nudge wakes a gadget: both prices jump and turn to brass.
    const more = lift(),
      board = [view.seed, view.step].join()
    if (price.board !== board) price = { board, from: more, to: more, at: -1 }
    else if (price.to !== more) price = { board, from: price.to, to: more, at: clock }
    const roll = view.reduced ? 1 : clamp((clock - price.at) / 0.45, 0, 1),
      now = Math.round(price.from + (more - price.from) * (1 - (1 - roll) ** 3)),
      pop = 1 + (more > price.from ? 0.45 : 0.12) * Math.sin(Math.PI * roll)
    const beat = view.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(clock * 3.4)
    const dashed = (trace: (w: number) => void, edge: number, solid = false) => {
      for (const [w, color] of [
        [edge, '#1a0d08'],
        [4.5, chalk],
      ] as const) {
        c.beginPath()
        trace(w)
        c.setLineDash(solid || w > 5 ? [] : [15, 9])
        c.lineDashOffset = view.reduced ? 0 : -clock * 22
        c.lineWidth = w
        c.strokeStyle = color
        c.stroke()
      }
      c.setLineDash([])
    }
    const size = priced(markPay.symbol + now, markPay.cup + now)
    const tag = (points: number, { x, y, lean }: Price, paper = chalk) => {
      c.save()
      // It grows away from its mark, whose edge it points at.
      c.translate(clamp(x, 39 * pop + 3, width - 39 * pop - 3), y + 26)
      c.scale(pop, pop)
      c.translate(-x, -y - 26)
      poly(
        c,
        [
          [x - 9 + lean / 2, y + 13.6],
          [x + 9 + lean / 2, y + 13.6],
          [x + lean, y + 26.4],
        ],
        paper,
        '#1a0d08',
        2.5,
      )
      box(c, x - 39, y - 16, 78, 32, 9, paper, '#1a0d08', 3)
      label(c, figure(points), x, y + 1, size, '#1a0d08')
      c.restore()
    }
    const pin = marked()
    if (pin) {
      c.globalCompositeOperation = 'lighter'
      c.globalAlpha = 0.3 + 0.25 * beat
      put(c, light('#ffffff'), pin.x, pin.y, 0.85)
      c.globalAlpha = 1
      c.globalCompositeOperation = 'source-over'
      // Nothing of it is drawn past where a ball touches the symbol, so that no ball is
      // ever seen on the ring and gets nothing for it.
      dashed((w) => c.arc(pin.x, pin.y, rim(pin) - w / 2, 0, round), 7, struck)
      // What a mark has paid goes up over it. The price is off the glass by then.
      // It turns to brass where a gadget has raised it and the line runs into it as well. A
      // raised price alone is not a promise.
      const reached = aiming() && lines[view.lanes[0]]?.pins.some((p) => p.id === pin.id)
      if (!struck) tag(markPay.symbol + now, priceAt(pin), more && reached ? '#ffd25e' : chalk)
    }
    const x = cup * well
    dashed(() => c.roundRect(x + 5, 665, well - 10, 49, 7), 9)
    // No line says which cup a ball will go to, so this price stays white.
    if (!framed) tag(markPay.cup + now, cupTag(cup, venue === 1 && multiplier(view.step, neon(t)) === cup))
  }
  /** Where the price of the marked symbol hangs, clear of where the lines end. */
  const priceAt = (pin: Pin) => {
    const own = view.lanes[0]
    const ends = aiming()
      ? [own, ...lanes.keys()].flatMap((lane) => (lines[lane] ? [lines[lane].line] : []))
      : []
    return ringTag(pin, ends)
  }

  /** The symbol with the ring, wherever this drop has it. */
  const marked = () => fit(venue, view.step).find((p) => p.id === view.mark?.[0])
  /** What each chute is worth before the ball is let go, on the slip under it. */
  function hang() {
    hung = chuteSlips({
      pays: view.kit?.chutes ?? lanes.map(() => 0),
      lines: lanes.map((_, lane) => lines[lane]?.pins.map((p) => p.id) ?? []),
      lit: glowing(),
      ringed: view.mark?.[0],
      shut: view.shut,
      chosen: view.lanes[0],
    })
    // For tests: the chute, the pay and the symbols, the ringed one with an o.
    const said = hung.map(({ x, text, signs }) =>
      [lanes.indexOf(x) + 1, text, ...signs!.map((s) => s.id + (s.ringed ? 'o' : ''))].filter(Boolean),
    )
    if (hung.length) canvas.dataset.slips = said.map((s) => s.join(' ')).join(', ')
    else delete canvas.dataset.slips
  }
  /** A slip that raises the marks is chalk white like them, and its plus stands in their
   * dashed ring: it is the mark that pays the sum, not the chute. One that costs something
   * is red, and one with nothing but symbols on it is plain paper. */
  function post(slips: Slip[]) {
    for (const { x, y, w, h, text, size, type, look, at = x, signs = [] } of slips) {
      const paper = look === 'cost' ? '#e9a48c' : text ? chalk : '#d9c79a'
      box(c, x - w / 2, y - h / 2, w, h, 8, paper, '#1a0d08', 3)
      if (text) {
        sum(text[0], at - type / 2 + (size * ringed) / 2, y, size)
        label(c, text.slice(1), at + (size * ringed) / 2, y + 1, size, '#1a0d08')
      }
      signs.forEach(inked)
    }
  }
  /** The ring of a mark with a plus or a minus in it, a little higher than the figures. */
  function sum(sign: string, x: number, y: number, size: number) {
    const r = size * 0.38,
      arm = size * 0.19
    c.setLineDash([(r * round) / 14, (r * round) / 22])
    ring(c, x, y, r, '#1a0d08', size * 0.11)
    c.setLineDash([])
    c.lineWidth = size * 0.12
    c.beginPath()
    c.moveTo(x - arm, y)
    c.lineTo(x + arm, y)
    if (sign === '+') {
      c.moveTo(x, y - arm)
      c.lineTo(x, y + arm)
    }
    c.stroke()
  }
  /** A symbol printed on a slip. The one with the ring on this drop wears it here too. */
  function inked({ x, y, id, size, ringed }: Sign) {
    if (ringed) ring(c, x, y, size / 2 - 1.2, '#1a0d08', 2.4)
    c.save()
    c.translate(x, y)
    const k = (size / 28) * (ringed ? 0.66 : 1)
    c.scale(k, k)
    shape(c, Math.floor(id / 3))
    c.fillStyle = '#1a0d08'
    c.fill()
    c.restore()
  }
  /** A footprint on a chute that has been used, for a kit that minds where it has been. */
  function step(x: number, y: number) {
    c.save()
    c.translate(x, y)
    c.rotate(0.3)
    for (const [dy, rx, ry] of [
      [-4, 5, 7],
      [8, 3.6, 3.6],
    ]) {
      c.beginPath()
      c.ellipse(0, dy, rx, ry, 0, 0, round)
      c.fillStyle = chalk
      c.fill()
      c.lineWidth = 1.5
      c.strokeStyle = '#1a0d08'
      c.stroke()
    }
    c.restore()
  }
  /** The slips under the chutes until the ball is let go. After that what a nudge
   * would change, on the walls until its arrows take over. */
  function slips(t: number) {
    if (hung) for (const lane of view.kit?.used ?? []) step(lanes[lane] + 17, 32)
    if (hung?.length) {
      post(hung)
      // Slid under the gold pins and the waiting ball, which stay in full view.
      c.save()
      c.beginPath()
      for (const { x, y, w, h } of hung) c.rect(x - w / 2 - 4, y - h / 2 - 4, w + 8, h + 8)
      c.clip()
      goldPins(c, shift(view.seed, view.step), upcoming())
      ball(c, view.ball, lanes[view.lanes[0]], 46)
      c.restore()
    }
    if (!view.kit) return
    // The rail's own slips say which nudge they take. One that is wanted either way is said here.
    const early = hung && !view.kit.rail.some((side) => side.lift)
    if (early || (flight && !flight.chosen && !flight.offered && t < flight.gate)) post(nudgeSlips(view.kit))
  }

  function trailOf(r: Run, t: number, tint: string[], count: number) {
    const n = Math.floor(t - r.start)
    if (n < 1) return
    const length = Math.min(n, r.frames.length - 1, count)
    c.lineCap = 'round'
    for (let j = length; j > 0; j -= 2) {
      const a = r.frames[n - j],
        b = r.frames[Math.min(n, n - j + 2)]
      if (!a || !b || Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 60) continue
      const near = 1 - j / (count + 1)
      c.globalAlpha = 0.62 * near
      c.strokeStyle = tint[Math.min(tint.length - 1, Math.floor((1 - near) * tint.length))]
      c.lineWidth = 3 + 15 * near
      c.beginPath()
      c.moveTo(a.x, a.y)
      c.lineTo(b.x, b.y)
      c.stroke()
    }
    c.globalAlpha = 1
  }
  function balls(t: number) {
    const crowd = flight!.balls.length
    const solid = view.reduced ? 0 : crowd > 4 ? 14 : 22
    const spots: { at: Point; tint: string; id?: string; pose: Pose }[] = []
    flight!.balls.forEach((r, i) => {
      const at = where(r, t)
      if (!at) return
      const own = colors()
      const tint = i === 0 ? own : [tints[(i - 1) % tints.length]]
      // In the golden volley the balls that pay are gold and the rest plain.
      const id = view.gold >= 0 ? undefined : view.ball
      const pose: Pose = {
        gold: view.gold >= 0 && !r.child,
        look: heading(r, t),
        turn: view.reduced ? 0 : (at.x - r.frames[0].x) / 26,
        burn: view.reduced ? 0.8 : 0.8 + 0.2 * Math.sin(clock * 9),
      }
      const held = holder(r, i, t)
      if (held && held.part.kind !== 'vortex') {
        const { part, left } = held
        const heat = 1 - left
        if (part.crater) {
          // Sinking into the mouth, then the pressure builds.
          const sink = clamp((1 - left) * 4, 0, 1)
          c.save()
          c.beginPath()
          c.rect(part.x - 22, part.y - 60, 44, 60)
          c.clip()
          ball(c, id, at.x, at.y + sink * 14, pose)
          c.restore()
          c.globalAlpha = heat
          put(c, light('#ffdf6b'), part.x, part.y - 6, 0.5 + heat * 0.7)
          c.globalAlpha = 1
        } else {
          // The fuse burns down to the breech.
          const a = Math.PI * (0.6 + 1.1 * heat) * (part.x < 300 ? 1 : -1)
          const fx = part.x + Math.cos(a) * 31,
            fy = part.y + Math.sin(a) * 31
          put(c, light('#ffb02e'), fx, fy, 0.35)
          circle(c, fx, fy, 3.6, '#fff6c4', '#ff7a1f', 2)
        }
        return
      }
      if (solid) trailOf(r, t, tint, solid)
      if (held) pose.size = 0.72 + 0.28 * held.left
      spots.push({ at, tint: tint[0], id, pose })
    })
    // Balls light the brass around them.
    if (!view.reduced) {
      c.globalCompositeOperation = 'lighter'
      for (const { at, tint } of spots) {
        c.globalAlpha = 0.34
        put(c, light(tint), at.x, at.y, 1.35)
        c.globalAlpha = 0.5
        put(c, light('#ffffff'), at.x, at.y, 0.42)
      }
      c.globalCompositeOperation = 'source-over'
      c.globalAlpha = 1
      c.fillStyle = '#ffffff'
      const pegs = fit(venue, view.step)
      for (const { at } of spots)
        for (const p of pegs) {
          if (p.id >= 0 || p.kind || p.bar || broken.has(p.n)) continue
          const dx = at.x - p.x,
            dy = at.y - p.y,
            d2 = dx * dx + dy * dy
          if (d2 > 8100 || d2 < 1) continue
          const d = Math.sqrt(d2)
          c.globalAlpha = 0.95 * (1 - d / 90)
          c.beginPath()
          c.arc(p.x + (dx / d) * 3.4, p.y + (dy / d) * 3.4, 2.1, 0, round)
          c.fill()
        }
      c.globalAlpha = 1
    }
    for (const { at, id, pose } of spots) ball(c, id, at.x, at.y, pose)
    // Colour bands tell split and volley balls apart without a legend. With a mark on the
    // board they stay inside the ball, whose own edge is what strikes it.
    if (crowd > 1)
      for (const { at, tint, pose } of spots)
        ring(c, at.x, at.y, radius * (pose.size ?? 1) + (view.mark ? -1 : 1.5), tint, 2)
    return spots[0]?.at
  }

  function decorations() {
    for (const [pin, at] of flash) {
      const age = (clock - at) / 0.24
      if (age >= 1) {
        if (!(pin as Part).lives) flash.delete(pin)
        continue
      }
      if (view.reduced) continue
      c.globalAlpha = 1 - age
      ring(c, pin.x, pin.y, (pin.id >= 0 ? pin.r : 6) + 3 + 13 * age, '#ffefc8', 2)
    }
    c.globalAlpha = 1
    c.globalCompositeOperation = 'lighter'
    for (const m of motes) {
      const left = 1 - m.age / m.life
      if (m.kind === 'ring') {
        c.globalAlpha = left * 0.42
        put(c, light(m.color), m.x, m.y, (m.size / 64) * (0.7 + 0.6 * (1 - left)))
        c.globalAlpha = left
        ring(c, m.x, m.y, m.size * (0.25 + 0.75 * (1 - left * left)), m.color, 1 + 4 * left)
      } else if (m.kind === 'spark') {
        c.globalAlpha = Math.min(1, left * 1.6)
        c.strokeStyle = m.color
        c.lineWidth = m.size * (0.4 + 0.6 * left)
        c.lineCap = 'round'
        c.beginPath()
        c.moveTo(m.x, m.y)
        c.lineTo(m.x - m.vx * 0.035, m.y - m.vy * 0.035)
        c.stroke()
      }
    }
    c.globalCompositeOperation = 'source-over'
    for (const m of motes) {
      const left = 1 - m.age / m.life
      if (m.kind === 'puff') {
        c.globalAlpha = left * 0.42
        circle(c, m.x, m.y, m.size * (1.5 - left * 0.7), m.color)
      } else if (m.kind === 'peg') {
        c.globalAlpha = Math.min(1, left * 2)
        put(c, nail(venue), m.x, m.y)
      } else if (m.kind === 'shard') {
        c.globalAlpha = Math.min(1, left * 2.4)
        c.save()
        c.translate(m.x, m.y)
        c.rotate(m.spin + m.age * 9)
        box(c, -m.size / 2, -m.size / 3, m.size, m.size * 0.66, 1, m.color, '#150a08', 1.4)
        c.restore()
      }
    }
    c.globalAlpha = 1
  }
  function awards() {
    for (const n of notes) {
      const k = n.age / n.life
      const pop = view.reduced ? 1 : k < 0.14 ? 0.6 + (k / 0.14) * 0.55 : Math.max(1, 1.15 - (k - 0.14) * 1.4)
      // Counted up over the first half second, and still to be read after it.
      const sum = n.to ?? 0,
        up = view.reduced ? 1 : Math.min(1, n.age / 0.5),
        text = n.from === undefined ? n.text : figure(Math.round(n.from + (sum - n.from) * up))
      c.globalAlpha = Math.min(1, (1 - k) * 2.6)
      c.save()
      c.translate(n.x, n.y - (view.reduced ? 0 : 30 * k))
      c.scale(pop, pop)
      label(c, text, 0, 0, n.size, n.color, '#2a0f08', n.size / 4)
      n.by?.forEach((name, i) => label(c, name, 0, n.size * 0.72 + 21 * i, 21, chalk, '#2a0f08', 6))
      c.restore()
    }
    c.globalAlpha = 1
  }
  /** Chalk on the glass: the chosen chute's line bold with its new symbols
   * ringed, the other four faint. A ball in the air rubs its own line out. */
  function chalkwork(t: number) {
    if (!aiming()) return
    const chosen = view.lanes[0]
    if (flight) {
      if (lines[chosen]) stroke(c, lines[chosen].line, true, Math.floor(t))
      return
    }
    // In the middle cup, or beside it while the neon marker has the middle.
    const spot = venue === 1 && multiplier(view.step, 0) === 3 ? 4.5 : 3.5
    if (view.saves !== undefined) saves(c, view.saves, spot * well)
    lean(c, view.rail)
    lines.forEach((l, lane) => {
      if (lane === chosen || view.shut?.includes(lane)) return
      stroke(c, l.line, false)
    })
    if (!lines[chosen]) return
    stroke(c, lines[chosen].line, true, 0, drawn)
    for (const pin of fresh()) circled(c, pin, drawn)
  }
  /** Big brass arrows either side of the ball while a nudge is on offer. */
  function chevrons(ball: Point) {
    const k = offer
    if (k <= 0) return
    const left = clamp((flight!.gate - flight!.t) / flight!.window.lead, 0, 1)
    // Rest a cool shade over the machine and leave the ball in a clear pool.
    const pool = c.createRadialGradient(ball.x, ball.y, 60, ball.x, ball.y, 330)
    pool.addColorStop(0, '#02081400')
    pool.addColorStop(1, '#02081478')
    c.globalAlpha = k
    c.fillStyle = pool
    c.fillRect(0, 0, width, height)
    ring(c, ball.x, ball.y, 27, '#02081490', 7)
    c.beginPath()
    c.arc(ball.x, ball.y, 27, -Math.PI / 2, -Math.PI / 2 + round * left)
    c.lineWidth = 4
    c.strokeStyle = '#ffe08a'
    c.stroke()
    const sway = view.reduced ? 0 : 5 * Math.sin(clock * 7)
    if (saving())
      for (const way of [-1, 1]) {
        // Over the divider and into the cup it leads to. A wall gets no arrow.
        if (cups[mouth + way] !== undefined)
          put(c, hopping(way), (mouth + (way > 0 ? 1 : 0)) * well + (way * sway) / 2, 631)
      }
    const spots = saving() ? [] : arrowSpots(ball)
    for (const [i, { x, y, cap }] of spots.entries()) {
      const way = i ? 1 : -1
      put(c, arrow(way), x + way * sway, y)
      if (keyboard.matches) put(c, keycap(way), cap.x, cap.y)
    }
    // The slips hang over the arrows at the gate. The save has none there.
    const pin = marked()
    if (view.kit && !saving()) post(nudgeSlips(view.kit, spots, pin && { ...pin, tag: priceAt(pin) }))
    c.globalAlpha = 1
  }
  /** The arrow key that does the same, for players with a keyboard in front of them. */
  const keyboard = matchMedia('(hover: hover) and (pointer: fine)')
  const keycap = (way: number) =>
    stamp('keycap' + way, 24, (g) => {
      const cap = (y: number, fill: string) => {
        g.beginPath()
        g.roundRect(-16, -15 + y, 32, 28, 7)
        g.fillStyle = fill
        g.fill()
      }
      cap(5, '#02081499')
      cap(3, '#7a3a10')
      cap(0, '#fff1cf')
      g.scale(way, 1)
      poly(
        g,
        [
          [-5, -8],
          [7, -1],
          [-5, 6],
        ],
        '#311802',
      )
    })
  const arrow = (way: number) =>
    stamp('arrow' + way, 48, (g) => {
      g.scale(way, 1)
      const shape = [
        [-24, -15],
        [2, -15],
        [2, -32],
        [36, 0],
        [2, 32],
        [2, 15],
        [-24, 15],
      ]
      g.save()
      g.translate(2, 5)
      poly(g, shape, '#0009')
      g.restore()
      poly(g, shape, linear(g, 0, -32, 0, 64, brass), '#150a08', 7)
      poly(g, shape, linear(g, 0, -32, 0, 64, brass))
      const face = [
        [-18, -9],
        [8, -9],
        [8, -19],
        [28, 0],
        [8, 19],
        [8, 9],
        [-18, 9],
      ]
      poly(g, face, linear(g, 0, -18, 0, 36, ['#ff7a55', '#dd2e16', '#8d1606']), '#fff0b1', 1.6)
    })

  /** The save's arrow, from this side of a divider to the middle of the next cup. */
  const hopping = (way: number) =>
    stamp('hopping' + way, 72, (g) => {
      g.scale(way, 1)
      g.lineCap = 'round'
      const curve = (w: number, color: string | CanvasGradient) => {
        g.beginPath()
        g.moveTo(-9, -4)
        g.quadraticCurveTo(6, -46, 43, -10)
        g.lineWidth = w
        g.strokeStyle = color
        g.stroke()
      }
      const head = [
        [20, -8],
        [66, -8],
        [43, 21],
      ]
      const metal = linear(g, 0, -34, 0, 56, brass)
      g.save()
      g.translate(2, 4)
      curve(20, '#0009')
      poly(g, head, '#0009')
      g.restore()
      curve(20, '#150a08')
      poly(g, head, metal, '#150a08', 7)
      curve(14, metal)
      poly(g, head, metal)
      const face = linear(g, 0, -30, 0, 46, ['#ff7a55', '#dd2e16', '#8d1606'])
      curve(7, face)
      poly(
        g,
        [
          [29, -4],
          [57, -4],
          [43, 14],
        ],
        face,
        '#fff0b1',
        1.6,
      )
    })

  function follow(dt: number, ball: Point | undefined) {
    const wide = !options.slow || view.reduced || !flight
    const best = flight?.beats.reduce((n, b) => Math.min(n, Math.abs(b.time - flight!.t)), 1e9) ?? 1e9
    // In a volley the camera watches whichever ball earns the next highlight.
    const ahead = flight?.beats.find((b) => b.time >= flight!.t - 8) ?? flight?.beats.at(-1)
    const star = ahead && flight ? (where(flight.balls[ahead.ball], flight.t) ?? ahead) : ball
    const aim = wide || !star ? calm : { x: star.x, y: star.y, zoom: best < 60 ? 1.62 : 1.34 }
    const k = 1 - Math.exp(-dt * 3.4)
    camera.zoom += (aim.zoom - camera.zoom) * k
    camera.x += (aim.x - camera.x) * k * 1.5
    camera.y += (aim.y - camera.y) * k * 1.5
  }
  function paint() {
    const t = flight?.t ?? 0
    // Lean in by as much as the cabinet is shaken, so no edge shows.
    const z = camera.zoom * (1 + Math.max(Math.abs(jolt.x) / 300, Math.abs(jolt.y) / 360))
    const cx = clamp(camera.x, width / 2 / z, width - width / 2 / z),
      cy = clamp(camera.y, height / 2 / z, height - height / 2 / z)
    c.setTransform(scale, 0, 0, scale, 0, 0)
    c.translate(width / 2 + jolt.x, height / 2 + jolt.y)
    c.scale(z, z)
    c.translate(-cx, -cy)
    c.drawImage(base.canvas, 0, 0, width, height)
    zones()
    machinery(t)
    const setup = view.theme === 'setup'
    for (const pin of lit.values()) {
      const bounce = view.reduced ? 0 : Math.max(0, 1 - (clock - (flash.get(pin) ?? -9)) / 0.3)
      put(
        c,
        target(pin.id, setup || view.tags.includes(pin.id), !setup, venue),
        pin.x,
        pin.y,
        1 + 0.18 * bounce,
      )
    }
    picture()
    chalkwork(t)
    marker(t)
    marks(t)
    slips(t)
    crewChalk()
    if (view.gold >= 0) {
      // Step above the neon marker while it stands on the same cup.
      const y = venue === 1 && multiplier(view.step, Math.ceil(t)) === view.gold ? 607 : 647
      label(c, '+' + gildPay[view.gold], (view.gold + 0.5) * well, y, 25, '#fff3a8', '#5a1a04', 6)
    }
    if (saving()) {
      // Round the ball that hangs, whatever split balls are about, and behind it.
      awards()
      const own = flight && where(flight.balls[0], t)
      if (own) chevrons(own)
      // An arrow leads to the marker's plate, not over it.
      if (venue === 1 && offer > 0) sign(t)
    }
    const ball = flight && balls(t)
    decorations()
    if (!saving()) {
      if (ball) chevrons(ball)
      awards()
    }
    if (options.slow && !view.reduced && flight) {
      // A soft picture-house vignette, fixed to the glass.
      c.setTransform(scale, 0, 0, scale, 0, 0)
      const edge = c.createRadialGradient(300, 360, 250, 300, 360, 480)
      edge.addColorStop(0, '#0000')
      edge.addColorStop(1, '#000a')
      c.globalAlpha = clamp((z - 1) * 3, 0, 1)
      c.fillStyle = edge
      c.fillRect(0, 0, width, height)
      c.globalAlpha = 1
    }
    return ball
  }

  // ─────────────── clocks

  /** Between drops only decorations move, at a third of the frame rate. */
  function rest() {
    cancelAnimationFrame(idle)
    let last = performance.now()
    const loop = (now: number) => {
      if (flight) return
      const dt = now - last
      const lively = motes.length + notes.length > 0 || !!(jolt.x || jolt.y) || (aiming() && drawn < 1)
      const animated =
        !view.reduced && (!!view.mark || !!view.want || fit(venue, view.step).some((p) => sensor(p)))
      if (!lively && !animated) return
      if (dt >= (lively ? 0 : 46)) {
        last = now
        if (!paused && !document.hidden && canvas.offsetParent) {
          clock += Math.min(0.1, dt / 1000)
          drift(Math.min(0.1, dt / 1000))
          drawn = Math.min(1, drawn + dt / 260)
          paint()
        }
      }
      idle = requestAnimationFrame(loop)
    }
    idle = requestAnimationFrame(loop)
  }

  function play(paths: Path[], onHit: (id: number) => void, opts: PlayOptions = {}): Promise<-1 | 0 | 1> {
    settle?.()
    if (!paths.length) return Promise.resolve(0)
    cancelAnimationFrame(idle)
    options = opts
    hung = undefined
    delete canvas.dataset.slips
    delete canvas.dataset.none
    const { seed, step, rail } = view
    const live = !!opts.live && paths.length === 1
    const variant = (way: -1 | 0 | 1) => shoot(seed, step, view.lanes[0], rail, way, view.physics)
    fitScreen()
    reset()
    delete canvas.dataset.cup
    if (paths[0].gate) mouth = cupAt(paths[0].frames[paths[0].gate].x)
    // The marker waits for a ball that may be saved, and in a replay for one that was.
    const saved = live || paths[0].triggers.some((e) => e.kind === 'nudge')
    lamp =
      venue === 1 && saving() && saved
        ? { from: paths[0].gate - hover.lead, at: variant(0).frames.length - 1 }
        : undefined
    // What each way ends in, to the point: the neon marker and the house's prices are in it.
    const pays = (p: Path) => cues([p], view).find((q) => q.kind === 'cup' && !q.ball)!.points
    const side = (way: -1 | 1) => (cups[mouth + way] === undefined ? null : pays(variant(way)))
    const stakes: Offer | undefined = live && saving() ? [side(-1), pays(paths[0]), side(1)] : undefined
    // Worth asking only where a cup next door pays more or counts for the side job.
    const wanted = (i: number) => !!view.wanted?.includes(mouth + i - 1)
    const ask = stakes?.some((n, i) => n !== null && (n > stakes[1] || (wanted(i) && !wanted(1))))
    flight = new Flight(
      paths,
      { ...view, tags: [...view.tags], hits: [...view.hits] },
      {
        live,
        slow: opts.slow,
        reduced: view.reduced,
        variant,
        window: saving() ? (ask ? hover : breath) : undefined,
      },
    )
    // Pegs that any outcome of this drop might break leave the static layer.
    const doomed = new Set<number>()
    for (const p of live ? [...paths, variant(-1), variant(1)] : paths)
      for (const e of p.triggers) if (e.kind === 'chip' && e.part !== undefined) doomed.add(e.part)
    selectors.forEach((button) => {
      button.disabled = true
      button.style.cursor = 'default'
      // Leave the whole glass free for a nudge.
      button.style.pointerEvents = 'none'
    })
    bake([], doomed)
    return new Promise((resolve) => {
      const own = flight!
      let last = performance.now(),
        raf = 0,
        up = false
      function finish() {
        if (flight !== own) return
        cancelAnimationFrame(raf)
        for (const cue of own.finish()) perform(cue, onHit)
        flight = null
        settle = null
        offer = 0
        options = {}
        delete canvas.dataset.nudge
        // That chalk was for the ball just dropped. The next board is chalked afresh.
        lines = []
        chalked = ''
        rest()
        resolve(own.chosen)
      }
      function frame(now: number) {
        if (flight !== own) return
        const ms = clamp(now - last, 0, 65)
        last = now
        if (paused || document.hidden) {
          raf = requestAnimationFrame(frame)
          return
        }
        const dt = ms / 1000
        clock += dt
        // Aged first, so effects born this frame are drawn at full strength.
        drift(dt)
        for (const cue of own.tick(ms)) perform(cue, onHit)
        offer = clamp(offer + (own.offered ? dt : -dt) * 8, 0, 1)
        if (stakes && up !== own.offered) opts.onOffer?.((up = own.offered) ? stakes : undefined)
        const lead = where(own.balls[0], own.t)
        // For tests: how low the ball hangs while a nudge is on offer.
        if (own.offered && lead) canvas.dataset.nudge = String(Math.round(lead.y))
        else delete canvas.dataset.nudge
        follow(dt, lead ?? undefined)
        paint()
        opts.onFrame?.(canvas)
        if (own.done) {
          landed = performance.now()
          finish()
        } else raf = requestAnimationFrame(frame)
      }
      settle = finish
      raf = requestAnimationFrame(frame)
    })
  }
  function nudge(direction: -1 | 1, glass = false): boolean {
    const before = awake(),
      pin = marked()
    if (paused || !flight?.nudge(direction)) return false
    options.onNudge?.(direction, glass)
    // A gadget the nudge wakes raises the symbol this ball has struck already.
    const was = new Map(before),
      woke = awake().flatMap(([name, more]): [string, number][] =>
        more > (was.get(name) ?? 0) ? [[name, more - (was.get(name) ?? 0)]] : [],
      )
    if (struck && pin && woke.length) took(0, pin.x, pin.y - 80, 36, {}, woke)
    return true
  }
  /** Turn a save down, so the ball drops at once. */
  const keep = () => !paused && !!flight?.keep()

  return {
    show,
    play,
    nudge: (direction: -1 | 1) => nudge(direction),
    keep,
    skip() {
      settle?.()
    },
    pause() {
      paused = true
    },
    resume() {
      paused = false
    },
  }
}
