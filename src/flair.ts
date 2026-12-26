import './flair.css'
import vegas from './media/scene-vegas.webp'
import cove from './media/scene-cove.webp'
import area from './media/scene-area.webp'
import under from './media/scene-under.webp'

const ink = '#150a0c'
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))
const still = (el: Element) => {
  const app = el.closest('#app') ?? document.querySelector('#app')
  return app ? app.classList.contains('still') : matchMedia('(prefers-reduced-motion:reduce)').matches
}
const layer = (cls: string, html = '') => {
  const el = document.createElement('div')
  el.className = cls
  el.setAttribute('aria-hidden', 'true')
  el.innerHTML = html
  return el
}

// ---- particles -----------------------------------------------------------
export type Bits = 'coins' | 'sparks' | 'gems' | 'tickets' | 'embers' | 'bubbles' | 'stars'
interface Bit {
  kind: Bits
  x: number
  y: number
  vx: number
  vy: number
  age: number
  life: number
  size: number
  rot: number
  spin: number
  art: number
  hops: number
}
// Fall speed, air drag, seconds to live, size, launch speed.
const matter: Record<Bits, [number, number, number, number, number]> = {
  coins: [1250, 0.4, 1.25, 25, 520],
  sparks: [380, 3.2, 0.5, 21, 540],
  gems: [1050, 0.5, 1.15, 23, 460],
  tickets: [330, 2.6, 1.8, 21, 560],
  embers: [-130, 1.7, 1.2, 15, 210],
  bubbles: [-170, 2.2, 1.35, 19, 190],
  stars: [420, 2, 0.95, 22, 440],
}
const SPRITE = 72
const sprites = new Map<Bits, HTMLCanvasElement[]>()
function draw(paint: (c: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas')
  c.width = c.height = SPRITE
  const x = c.getContext('2d')!
  x.translate(SPRITE / 2, SPRITE / 2)
  x.lineJoin = 'round'
  x.lineCap = 'round'
  paint(x)
  return c
}
/** Printed shadow: ink dots growing towards the lower right of a shape. */
function halftone(c: CanvasRenderingContext2D, r: number, color = ink) {
  c.save()
  c.clip()
  c.fillStyle = color
  for (let y = -r; y <= r; y += 5)
    for (let x = -r + (Math.round(y / 5) % 2 ? 2.5 : 0); x <= r; x += 5) {
      const k = (x + y * 1.2) / r
      if (k <= 0) continue
      c.globalAlpha = 0.5
      c.beginPath()
      c.arc(x, y, Math.min(2.3, k * 1.7), 0, 7)
      c.fill()
    }
  c.restore()
}
function points(c: CanvasRenderingContext2D, n: number, big: number, small: number) {
  c.beginPath()
  for (let i = 0; i < n * 2; i++) {
    const a = (i / n) * Math.PI - Math.PI / 2,
      r = i % 2 ? small : big
    c.lineTo(Math.cos(a) * r, Math.sin(a) * r)
  }
  c.closePath()
}
function outline(c: CanvasRenderingContext2D, fill: string, width = 6) {
  c.strokeStyle = ink
  c.lineWidth = width
  c.stroke()
  c.fillStyle = fill
  c.fill()
}
const painters: Record<Bits, () => HTMLCanvasElement[]> = {
  // Eight steps of a spinning coin with a visible edge.
  coins: () =>
    [1, 0.86, 0.56, 0.2, 0.05, 0.2, 0.56, 0.86].map((w, i) =>
      draw((c) => {
        const edge = (1 - w) * 7 * (i > 4 ? -1 : 1)
        c.beginPath()
        c.ellipse(edge, 0, 27 * w + 2, 27, 0, 0, 7)
        outline(c, '#9a5410')
        c.beginPath()
        c.ellipse(0, 0, 27 * w + 1, 27, 0, 0, 7)
        c.fillStyle = '#ffc63f'
        c.fill()
        if (w < 0.15) return
        halftone(c, 28, '#a14c0a')
        c.scale(w, 1)
        c.beginPath()
        c.arc(0, 0, 20.5, 0, 7)
        c.strokeStyle = '#a3570f'
        c.lineWidth = 3
        c.stroke()
        points(c, 5, 14, 6)
        c.fillStyle = '#fff2b4'
        c.fill()
        c.strokeStyle = '#8a4208'
        c.lineWidth = 2.5
        c.stroke()
        c.beginPath()
        c.arc(0, 0, 23.6, 3.5, 4.6)
        c.strokeStyle = '#fffbe0'
        c.lineWidth = 3.4
        c.stroke()
      }),
    ),
  sparks: () =>
    ['#fff6cf', '#ffc648'].map((f) =>
      draw((c) => {
        c.beginPath()
        c.moveTo(32, 0)
        c.quadraticCurveTo(4, 7, -31, 0)
        c.quadraticCurveTo(4, -7, 32, 0)
        outline(c, f, 6)
      }),
    ),
  gems: () =>
    ['#8fe4ff', '#ff8fb8', '#a9f59b'].map((f) =>
      draw((c) => {
        c.beginPath()
        for (const [x, y] of [
          [-17, -20],
          [17, -20],
          [30, -5],
          [0, 28],
          [-30, -5],
        ])
          c.lineTo(x, y)
        c.closePath()
        outline(c, f, 7)
        halftone(c, 30, '#164a78')
        c.fillStyle = '#ffffffc0'
        c.beginPath()
        for (const [x, y] of [
          [-17, -20],
          [-8, -5],
          [-30, -5],
        ])
          c.lineTo(x, y)
        c.fill()
        c.strokeStyle = ink
        c.lineWidth = 2.4
        c.beginPath()
        for (const [x, y] of [
          [-30, -5],
          [30, -5],
          [17, -20],
          [9, -5],
          [0, 28],
          [-9, -5],
          [0, -20],
          [9, -5],
        ])
          c.lineTo(x, y)
        c.stroke()
      }),
    ),
  tickets: () =>
    ['#ffefc0', '#ef4a24', '#1fb3a0', '#ffc548'].map((f) =>
      draw((c) => {
        c.beginPath()
        c.moveTo(-30, -15)
        c.lineTo(30, -15)
        c.arc(30, 0, 6, -Math.PI / 2, Math.PI / 2, true)
        c.lineTo(30, 15)
        c.lineTo(-30, 15)
        c.arc(-30, 0, 6, Math.PI / 2, -Math.PI / 2, true)
        c.closePath()
        outline(c, f, 6)
        halftone(c, 30)
        c.strokeStyle = ink
        c.globalAlpha = 0.75
        c.lineWidth = 2.4
        c.strokeRect(-17, -9, 34, 18)
        points(c, 5, 7, 3)
        c.fillStyle = ink
        c.fill()
      }),
    ),
  embers: () =>
    ['#ff8a26', '#ff5a1c'].map((f) =>
      draw((c) => {
        c.beginPath()
        c.moveTo(2, -30)
        c.bezierCurveTo(6, -12, 24, -4, 20, 12)
        c.bezierCurveTo(16, 30, -16, 30, -20, 11)
        c.bezierCurveTo(-23, -4, -8, -6, 2, -30)
        outline(c, f, 6)
        c.beginPath()
        c.ellipse(-1, 12, 9, 11, 0, 0, 7)
        c.fillStyle = '#ffe37a'
        c.fill()
      }),
    ),
  bubbles: () => [
    draw((c) => {
      c.beginPath()
      c.arc(0, 0, 25, 0, 7)
      c.fillStyle = '#9ff4f03a'
      c.fill()
      c.strokeStyle = ink
      c.lineWidth = 8
      c.stroke()
      c.strokeStyle = '#bdfcf4'
      c.lineWidth = 4
      c.stroke()
      c.strokeStyle = '#fff'
      c.lineWidth = 5
      c.beginPath()
      c.arc(0, 0, 16, 3.5, 4.5)
      c.stroke()
      c.beginPath()
      c.arc(9, 10, 2.4, 0, 7)
      c.fillStyle = '#fff'
      c.fill()
    }),
  ],
  stars: () =>
    ['#fff3c4', '#ffc548'].map((f) =>
      draw((c) => {
        points(c, 5, 30, 13)
        outline(c, f, 7)
        halftone(c, 30, '#a14c0a')
      }),
    ),
}
const art = (kind: Bits) => {
  if (!sprites.has(kind)) sprites.set(kind, painters[kind]())
  return sprites.get(kind)!
}

const pool: Bit[] = []
const LIMIT = 220
/** One canvas per host. It appears with the first bit and leaves with the last. */
class Swarm {
  canvas = document.createElement('canvas')
  c = this.canvas.getContext('2d')
  bits: Bit[] = []
  frame = 0
  last = 0
  w = 0
  h = 0
  dpr = 1
  constructor(public host: HTMLElement) {
    this.canvas.className = 'flair-bits'
    this.canvas.setAttribute('aria-hidden', 'true')
  }
  open() {
    if (this.canvas.isConnected) return
    this.host.append(this.canvas)
    this.w = this.host.clientWidth
    this.h = this.host.clientHeight
    this.dpr = Math.min(2, devicePixelRatio || 1)
    this.canvas.width = Math.round(this.w * this.dpr)
    this.canvas.height = Math.round(this.h * this.dpr)
  }
  add(kind: Bits, x: number, y: number, vx: number, vy: number, big = 1) {
    if (this.bits.length >= LIMIT || !this.c) return
    const [, , life, size] = matter[kind],
      b = pool.pop() ?? ({} as Bit)
    b.kind = kind
    b.x = x
    b.y = y
    b.vx = vx
    b.vy = vy
    b.age = 0
    b.life = life * (0.75 + Math.random() * 0.5)
    b.size = size * big * (0.72 + Math.random() * 0.5)
    b.rot = Math.random() * 6.28
    b.spin = (Math.random() - 0.5) * 13
    b.art = Math.floor(Math.random() * art(kind).length)
    b.hops = 0
    this.bits.push(b)
    if (!this.frame) {
      this.last = 0
      this.frame = requestAnimationFrame(this.step)
    }
  }
  step = (t: number) => {
    const dt = Math.min(0.04, this.last ? (t - this.last) / 1000 : 0.016),
      c = this.c!,
      { bits, dpr, w, h } = this
    this.last = t
    c.setTransform(1, 0, 0, 1, 0, 0)
    c.clearRect(0, 0, this.canvas.width, this.canvas.height)
    let kept = 0
    for (const b of bits) {
      const [g, drag] = matter[b.kind]
      b.age += dt
      const f = Math.exp(-drag * dt)
      b.vx *= f
      b.vy = b.vy * f + g * dt
      b.x += b.vx * dt
      b.y += b.vy * dt
      b.rot += b.spin * dt
      // Metal lands with a bounce, paper and smoke drift.
      if ((b.kind === 'coins' || b.kind === 'gems') && b.y > h - b.size * 0.4 && b.vy > 0 && b.hops < 2) {
        b.y = h - b.size * 0.4
        b.vy *= -0.42
        b.vx *= 0.7
        b.hops++
      }
      if (b.age >= b.life || b.y > h + 40 || b.x < -40 || b.x > w + 40) {
        pool.push(b)
        continue
      }
      bits[kept++] = b
      const p = b.age / b.life,
        set = art(b.kind)
      let s = (b.size / SPRITE) * Math.min(1, b.age * 14) * (p > 0.72 ? (1 - p) / 0.28 : 1),
        i = b.art,
        sx = 1,
        sy = 1,
        rot = b.rot
      if (b.kind === 'coins') {
        i = Math.floor(b.rot * 1.6 + 80) & 7
        rot = b.spin * 0.04
      } else if (b.kind === 'sparks') {
        rot = Math.atan2(b.vy, b.vx)
        sx = 0.6 + Math.min(1.3, Math.hypot(b.vx, b.vy) / 260)
        sy = 0.9
      } else if (b.kind === 'tickets') {
        sy = Math.cos(b.age * (5 + Math.abs(b.spin)))
        b.x += Math.sin(b.age * 6 + b.spin) * 40 * dt
      } else if (b.kind === 'embers') {
        rot = Math.sin(b.age * 7 + b.spin) * 0.4
        b.x += Math.sin(b.age * 5 + b.spin) * 46 * dt
      } else if (b.kind === 'bubbles') {
        rot = 0
        s *= 1 + Math.sin(b.age * 9 + b.spin) * 0.06
        b.x += Math.sin(b.age * 4 + b.spin) * 30 * dt
      }
      const cos = Math.cos(rot) * s * dpr,
        sin = Math.sin(rot) * s * dpr
      c.setTransform(cos * sx, sin * sx, -sin * sy, cos * sy, b.x * dpr, b.y * dpr)
      c.drawImage(set[i % set.length], -SPRITE / 2, -SPRITE / 2)
    }
    bits.length = kept
    if (kept && this.canvas.isConnected) this.frame = requestAnimationFrame(this.step)
    else this.close()
  }
  close() {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    pool.push(...this.bits)
    this.bits.length = 0
    if (pool.length > LIMIT) pool.length = LIMIT
    this.canvas.remove()
  }
}
const swarms = new WeakMap<HTMLElement, Swarm>()
/** Throw a handful of inked bits from a point given as 0..1 of the host. */
export function burst(
  host: HTMLElement,
  x01: number,
  y01: number,
  kind: Bits,
  { count = 14, power = 1, size = 1 }: { count?: number; power?: number; size?: number } = {},
) {
  if (still(host) || document.hidden) return
  let s = swarms.get(host)
  if (!s) swarms.set(host, (s = new Swarm(host)))
  s.open()
  const lift = kind === 'coins' || kind === 'gems' || kind === 'tickets' ? 0.75 : 0.15
  for (let i = 0; i < count; i++) {
    const a = (i / count + Math.random() / count) * Math.PI * 2,
      v = matter[kind][4] * power * (0.45 + Math.random() * 0.65)
    s.add(kind, x01 * s.w, y01 * s.h, Math.cos(a) * v, Math.sin(a) * v - matter[kind][4] * power * lift, size)
  }
}

// ---- the vault door ------------------------------------------------------
const dots = (id: string) =>
  `<defs><pattern id="${id}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(28)"><circle cx="3.5" cy="3.5" r="2.1" fill="${ink}"/></pattern></defs>`
const round = (n: number, f: (a: number, i: number) => string) =>
  Array.from({ length: n }, (_, i) => f((i / n) * 360, i)).join('')
const svg = (cls: string, body: string) =>
  `<svg class="${cls}" viewBox="-200 -200 400 400" stroke-linejoin="round" stroke-linecap="round">${body}</svg>`
let serial = 0
/** Separate sheets for the frame, bolts, leaf and handwheel, so each one can
 * move on the compositor without repainting the ink. */
function door() {
  const id = 'dots' + serial++
  const rivet = (r: number, a: number) =>
    `<g transform="rotate(${a}) translate(0 ${-r})"><circle r="7.5" fill="${ink}"/><circle r="5.6" fill="#e9a94c"/><circle cx="-1.6" cy="-1.8" r="2" fill="#fff3c0"/></g>`
  const jamb = svg(
    'vd-jamb',
    dots(id) +
      `<path fill-rule="evenodd" d="M0-196a196 196 0 1 0 0 392a196 196 0 1 0 0-392ZM0-150a150 150 0 1 1 0 300a150 150 0 1 1 0-300Z" fill="#c9822f" stroke="${ink}" stroke-width="8"/>
     <circle r="173" fill="none" stroke="#ffdf93" stroke-width="5"/><circle r="186" fill="none" stroke="#8a4614" stroke-width="5"/>
     <path d="M139 139A196 196 0 0 1-139 139L-108 108A152 152 0 0 0 108 108Z" fill="url(#${id})" opacity=".34"/>
     <circle r="151" fill="none" stroke="#5b2809" stroke-width="9"/><circle r="147" fill="none" stroke="${ink}" stroke-width="4"/>` +
      round(16, (a) => rivet(173, a + 11.25)),
  )
  const bolts = svg(
    'vd-bolts',
    round(
      8,
      (a) =>
        `<g transform="rotate(${a})"><rect x="-15" y="-166" width="30" height="58" rx="6" fill="#d8dfda" stroke="${ink}" stroke-width="6"/><path d="M-6-160V-120" stroke="#fff" stroke-width="6"/><path d="M8-160V-120" stroke="#7c8c90" stroke-width="5"/></g>`,
    ),
  )
  const leaf = svg(
    'vd-leaf',
    dots(id + 'b') +
      `<circle r="143" fill="#d8913a" stroke="${ink}" stroke-width="7"/><circle r="134" fill="none" stroke="#fff0b4" stroke-width="4"/>
     <circle r="120" class="vd-enamel" stroke="#5b2809" stroke-width="7"/>
     <circle r="120" fill="none" stroke="${ink}" stroke-width="2.5"/>
     <path d="M85 85A120 120 0 0 1-108 53C-60 104 40 96 85 85Z" fill="url(#${id}b)" opacity=".5"/>
     <path d="M120 0A120 120 0 0 1 20 118C86 88 104 42 120 0Z" fill="url(#${id}b)" opacity=".45"/>
     <circle r="101" fill="none" stroke="#f2b458" stroke-width="5"/><circle r="93" fill="none" stroke="${ink}" stroke-width="2.5"/>` +
      round(
        12,
        (a) =>
          `<path transform="rotate(${a})" d="M0-92V-64" stroke="#f2b458" stroke-width="${a % 90 ? 3 : 7}"/>`,
      ) +
      round(8, (a) => rivet(127, a + 22.5)) +
      `<path d="M-101-44A110 110 0 0 1-44-101" fill="none" stroke="#fff" stroke-opacity=".6" stroke-width="8"/>`,
  )
  const wheel = svg(
    'vd-wheel',
    round(
      5,
      (a) =>
        `<g transform="rotate(${a})"><path d="M0 0V-80" stroke="${ink}" stroke-width="21"/><path d="M0 0V-80" stroke="#efab4b" stroke-width="12"/><path d="M-3 0V-80" stroke="#fff0b8" stroke-width="3.5"/></g>`,
    ) +
      `<circle r="57" fill="none" stroke="${ink}" stroke-width="20"/><circle r="57" fill="none" stroke="#e09437" stroke-width="12"/><circle r="59" fill="none" stroke="#ffe9a4" stroke-width="3"/>` +
      round(
        5,
        (a) =>
          `<g transform="rotate(${a}) translate(0-84)"><circle r="14" fill="#d3301a" stroke="${ink}" stroke-width="6"/><circle cx="-4" cy="-5" r="4" fill="#ffd9b0"/></g>`,
      ) +
      `<circle r="25" fill="#d8913a" stroke="${ink}" stroke-width="7"/><circle r="15" fill="#fff0b4" stroke="#8a4614" stroke-width="4"/>`,
  )
  return { jamb, slab: `<div class="vd-slab">${bolts}${leaf}${wheel}</div>` }
}

/** A heap of coins, bars and stones, stacked back to front. */
function hoard() {
  let pile = ''
  const coin = (x: number, y: number, w = 24, t = 0) =>
    `<g transform="translate(${x} ${y}) rotate(${t})"><path d="M${-w}-2v9a${w} 10 0 0 0 ${w * 2} 0v-9Z" fill="#b5650f" stroke="${ink}" stroke-width="5"/><ellipse rx="${w}" ry="10" cy="-2" fill="#ffd257" stroke="${ink}" stroke-width="4.5"/><ellipse rx="${w * 0.62}" ry="5.4" cy="-2" fill="none" stroke="#b8690f" stroke-width="3"/></g>`
  const gem = (x: number, y: number, fill: string, t: number) =>
    `<g transform="translate(${x} ${y}) rotate(${t})"><path d="M-14-16H14L26-2L0 25L-26-2Z" fill="${fill}" stroke="${ink}" stroke-width="5"/><path d="M-26-2H26M-14-16L-8-2L0 25L8-2L14-16" fill="none" stroke="${ink}" stroke-width="2.5"/><path d="M-13-13L-9-4H-21Z" fill="#fff"/></g>`
  const bar = (x: number, y: number, t: number) =>
    `<g transform="translate(${x} ${y}) rotate(${t})"><path d="M-34 12L-24-12H24L34 12Z" fill="#f4a92e" stroke="${ink}" stroke-width="5"/><path d="M-24-12L-18-22H30L24-12Z" fill="#ffe79a" stroke="${ink}" stroke-width="5"/><path d="M-21 3H20" stroke="#fff3b8" stroke-width="4"/></g>`
  const row = (y: number, half: number, step: number, shift: number) => {
    for (let x = -half; x <= half; x += step) {
      const n = Math.round(x * 7 + y * 13)
      pile += coin(x + shift + (n % 7), y + Math.abs(x) * 0.34 + (n % 5), 23, (n % 9) * 1.6)
    }
  }
  pile += bar(-24, -46, -9) + bar(32, -40, 12) + gem(4, -72, '#8fe4ff', -8)
  row(-24, 60, 36, 0)
  pile += gem(-74, 6, '#ff86ac', -18)
  row(0, 88, 34, 6)
  pile += gem(76, 14, '#a9f59b', 14)
  row(24, 120, 35, -6)
  row(50, 132, 34, 4)
  return svg('fl-pile', `<g transform="translate(0 14) scale(1.2)">${pile}</g>`)
}

// ---- timing and skipping -------------------------------------------------
/** Settles after `ms`, or early on a tap or key. A `solo` scene keeps every tap
 * and key to itself. Otherwise input passes through and only Escape is eaten,
 * so play is never held up. Focus is never moved. */
export function interval(ms: number, solo: boolean) {
  let finish!: (skipped: boolean) => void
  const over = new Promise<boolean>((resolve) => (finish = resolve))
  const eat = (e: Event) => {
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  const key = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || ['Shift', 'Meta', 'Control', 'Alt'].includes(e.key)) return
    if (!solo && !['Escape', 'Enter', ' '].includes(e.key)) return
    if (solo || e.key === 'Escape') eat(e)
    if (!e.repeat) finish(true)
  }
  const press = (e: Event) => {
    if (solo) {
      eat(e)
      // The click that follows this press belongs to the skip, too.
      addEventListener('click', eat, { capture: true, once: true })
      setTimeout(() => removeEventListener('click', eat, true), 450)
    }
    finish(true)
  }
  const timer = setTimeout(() => finish(false), ms)
  addEventListener('keydown', key, true)
  addEventListener('pointerdown', press, true)
  void over.then(() => {
    clearTimeout(timer)
    removeEventListener('keydown', key, true)
    removeEventListener('pointerdown', press, true)
  })
  return { over, finish }
}
/** Runs a timed overlay and takes it away again. */
function perform(el: HTMLElement, ms: number, solo: boolean, out = 140) {
  const { over, finish } = interval(ms, solo)
  const done = over.then(async (skipped) => {
    if (skipped) {
      el.classList.add('flair-out')
      await wait(out)
    }
    el.remove()
  })
  return { done, finish: () => finish(true) }
}

// ---- celebrations --------------------------------------------------------
export interface Win {
  points: number
  /** What the sign says where it is no sum of points. */
  sign?: string
  label: string
  tier: 1 | 2 | 3
  reduced?: boolean
  /** What to sit in front of; the cabinet by default. */
  anchor?: HTMLElement | null
}
const ribbon = `<svg class="fl-ribbon" viewBox="0 0 640 170" preserveAspectRatio="none" stroke-linejoin="round">
 <path d="M112 34H8L46 88L8 142H112Z M528 34H632L594 88L632 142H528Z" fill="#a91f10" stroke="${ink}" stroke-width="7"/>
 <path d="M20 44H104V60H31Z M536 44H620L609 60H536Z" fill="#ee5530"/>
 <path d="M76 142L112 158V34L76 22Z M564 142L528 158V34L564 22Z" fill="#5d1007" stroke="${ink}" stroke-width="6"/>
 <path d="M76 14Q320 0 564 14V146Q320 132 76 146Z" fill="url(#fl-brass)" stroke="${ink}" stroke-width="8"/>
 <path d="M90 27Q320 13 550 27M90 133Q320 119 550 133" fill="none" stroke="#7c3a0c" stroke-width="4"/>
 <path d="M90 32Q320 18 550 32" fill="none" stroke="#fffbdd" stroke-width="4"/>
 <path d="M470 9L564 14V146L380 134Z" fill="url(#fl-dots)" opacity=".2"/>
 <defs><linearGradient id="fl-brass" x2="1" y2=".35"><stop stop-color="#d18a35"/><stop offset=".16" stop-color="#ffe6a0"/><stop offset=".34" stop-color="#f2b551"/><stop offset=".52" stop-color="#fff0ba"/><stop offset=".76" stop-color="#eaa445"/><stop offset=".9" stop-color="#ffe19a"/><stop offset="1" stop-color="#b96d22"/></linearGradient>
 <pattern id="fl-dots" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(28)"><circle cx="4" cy="4" r="2.4" fill="${ink}"/></pattern></defs></svg>`
const bulbs = (n: number) => `<i class="fl-bulbs">${'<u></u>'.repeat(n)}</i>`
const format = (n: number) => '+' + Math.round(n).toLocaleString('en-US')
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

let current: { finish(): void; done: Promise<void> } | undefined
let speaker: HTMLElement | undefined
/** Celebrate points that were really scored. The number shown is exactly
 * `points`; nothing is teased and nothing repeats. */
export async function celebrate({ points, sign, label, tier, reduced, anchor }: Win): Promise<void> {
  current?.finish()
  if (points <= 0 && !sign) return
  const calm = reduced ?? still(document.body)
  const el = layer(`flair fl-${tier}${calm ? ' fl-calm' : ''}`)
  const vault = anchor ?? document.querySelector<HTMLElement>('#vault')
  const box = vault?.getBoundingClientRect()
  if (box?.width) {
    el.style.setProperty('--w', box.width + 'px')
    el.style.setProperty('--x', box.left + box.width / 2 + 'px')
    el.style.setProperty('--y', box.top + 'px')
    el.style.setProperty('--h', box.height + 'px')
  }
  const total = sign ? escape(sign) : format(points),
    name = escape(label)
  const number = `<b class="fl-num" style="--n:${total.length}"><s>${total}</s><span>${total}</span></b>`
  if (tier === 3) {
    const d = door()
    el.innerHTML = `<div class="fl-dim"></div><div class="fl-rays"></div>
     <div class="fl-stage"><div class="fl-door"><div class="fl-hoard">${hoard()}</div>${d.jamb}${d.slab}</div>
     <div class="fl-sign">${bulbs(11)}<span class="fl-label">${name}</span>${number}${bulbs(11)}</div></div>`
  } else
    el.innerHTML = `${tier === 2 ? '<div class="fl-rays"></div>' : ''}<div class="fl-band${label.length > 15 ? ' fl-long' : ''}">${ribbon}<span class="fl-text"><span class="fl-label">${name}</span>${number}</span></div>`
  document.body.append(el)
  // The top layer keeps the moment above an open receipt.
  if (typeof el.showPopover === 'function') {
    el.popover = 'manual'
    el.showPopover()
  }
  if (!speaker?.isConnected) {
    speaker = document.createElement('div')
    speaker.className = 'flair-say'
    speaker.setAttribute('role', 'status')
    document.body.append(speaker)
  }
  speaker.textContent = sign ? `${label} ${sign}` : `${label}, ${points} points`

  const length = calm ? [900, 1100, 1500][tier - 1] : [950, 1500, 2450][tier - 1]
  const run = perform(el, length, tier === 3)
  current = run
  let live = true
  void run.done.then(() => (live = false))
  if (!calm) void perk(el, tier, points, () => live, !sign)
  await run.done
  swarms.get(el)?.close()
  if (current === run) current = undefined
  // It has been said. A screen reader that reads on does not find it under the next card.
  const said = speaker
  setTimeout(() => current || (said.textContent = ''), 4000)
}
async function perk(el: HTMLElement, tier: number, points: number, live: () => boolean, sum: boolean) {
  if (tier === 1) return
  const at = (q: string) => {
    const a = el.querySelector(q)!.getBoundingClientRect()
    return [(a.left + a.width / 2) / innerWidth, (a.top + a.height / 2) / innerHeight] as const
  }
  if (tier === 2) {
    // Coins on show follow the points: one for every ten, within reason.
    const [x, y] = at('.fl-band')
    await wait(130)
    if (live())
      burst(el, x, y, 'coins', { count: Math.min(34, Math.max(12, Math.round(points / 10))), power: 1.05 })
    if (live()) burst(el, x, y, 'stars', { count: 8, power: 1.2 })
    return
  }
  const [x, y] = at('.fl-door')
  const out = el.querySelector('.fl-num span')!
  const from = 700,
    span = 820
  if (sum) out.textContent = format(0)
  let began = 0
  const count = (t: number) => {
    if (!live()) return
    began ||= t
    const p = Math.min(1, Math.max(0, (t - began - from) / span))
    out.textContent = format(points * (1 - (1 - p) ** 3))
    if (p < 1) requestAnimationFrame(count)
  }
  if (sum) requestAnimationFrame(count)
  await wait(640)
  for (let i = 0; i < 4 && live(); i++) {
    burst(el, x, y, 'coins', { count: 13, power: 1.35, size: 1.25 })
    if (i === 0) burst(el, x, y, 'gems', { count: 7, power: 1.3, size: 1.2 })
    shower(el, 9 + Math.min(12, Math.round(points / 100)))
    await wait(170)
  }
  if (live()) burst(el, x, y, 'tickets', { count: 26, power: 1.7, size: 1.2 })
}
function shower(el: HTMLElement, n: number) {
  const s = swarms.get(el)
  if (!s?.canvas.isConnected) return
  for (let i = 0; i < n; i++)
    s.add(
      'coins',
      Math.random() * s.w,
      -20 - Math.random() * 90,
      (Math.random() - 0.5) * 90,
      260 + Math.random() * 240,
      1.2,
    )
}

// ---- vault transition ----------------------------------------------------
const cards: Record<string, [string, string]> = {
  setup: ['Crack the vault', '#0c5661'],
  quiet: ['Quiet Crack', '#17553f'],
  getaway: ['The Getaway', '#1d3f78'],
  chase: ['The Pursuit', '#1d3f78'],
  reels: ['The Vault Reels', '#0c5f66'],
  dynamite: ['Dynamite', '#94260f'],
  diamond: ['Diamond Lock', '#0b5b99'],
  wheel: ['The Big Score', '#64347a'],
  motherlode: ['The Motherlode', '#b4730f'],
  gild: ['Gild a cup', '#b4730f'],
  gold: ['The golden volley', '#b4730f'],
}
/** What a rich room throws as its door opens is `bits`: coins only where chips are won.
 * Cover `host` with a shut vault door on the current frame, then open it onto
 * whatever the caller has just put there. Resolves within 900 ms. */
export async function vaultTransition(
  host: HTMLElement,
  phase: string,
  reduced = false,
  bits: Bits = 'coins',
  title?: string,
): Promise<void> {
  host.querySelectorAll(':scope > .vt').forEach((x) => x.remove())
  const [name, tint] = cards[phase] ?? ['Vault open', '#0c5661']
  const rich = ['motherlode', 'gild', 'gold'].includes(phase)
  const d = door()
  const card = `<div class="vt-card"><span>${escape(title ?? name)}</span></div>`
  const el = layer(
    `vt${rich ? ' vt-gold' : ''}${reduced ? ' vt-calm' : ''}`,
    reduced
      ? card
      : `<div class="vt-set"><div class="vt-wall"></div><div class="vt-door">${d.jamb}${d.slab}</div></div>${card}`,
  )
  el.style.setProperty('--tint', tint)
  host.append(el)
  const run = perform(el, reduced ? 700 : 860, true, 90)
  if (rich && !reduced)
    setTimeout(() => el.isConnected && burst(host, 0.5, 0.44, bits, { count: 16, power: 0.9 }), 430)
  await run.done
}

// ---- locations -----------------------------------------------------------
interface Place {
  art: string
  ink: string
  dark: string
  light: string
  accent: string
  /** Horizontal focus on tall screens, and how much height the scene takes. */
  focus: number
  tall: number
  /** On wide screens the cabinet hides the middle. How far each half of the
   * scene slides so its landmark shows beside it, in percent of the picture. */
  slide: [number, number]
  fx: string
}
const glow = (x: number, y: number, r: number, color: string, beat: number, late = 0) =>
  `<i class="lt-glow" style="left:${x}%;top:${y}%;width:${r}%;--c:${color};--t:${beat}s;--d:${late}s"></i>`
const specks = (kind: string) =>
  `<i class="lt-specks lt-${kind}"></i><i class="lt-specks lt-${kind} lt-near"></i>`
const places: Place[] = [
  {
    art: '/city.webp',
    ink: '#06444d',
    dark: '#071c33',
    light: '#00b69e',
    accent: '#ffbf48',
    focus: 21,
    tall: 62,
    slide: [0, 0],
    fx:
      glow(27.7, 6.2, 13, '#ffe7ad', 7) +
      glow(17.4, 24, 15, '#ffb84a', 5, -2) +
      glow(62.2, 24, 11, '#ffb84a', 6, -4),
  },
  {
    art: vegas,
    ink: '#521354',
    dark: '#1e1547',
    light: '#fe449e',
    accent: '#35f9ff',
    focus: 42,
    tall: 46,
    slide: [0, 22],
    fx:
      glow(20.5, 32, 25, '#ff5a7a', 3.2) +
      glow(33, 54, 15, '#ffb05a', 4.4, -1) +
      glow(94, 53, 22, '#ffb84a', 5.2, -3),
  },
  {
    art: cove,
    ink: '#035476',
    dark: '#032637',
    light: '#49d1ff',
    accent: '#ffd95c',
    focus: 38,
    tall: 46,
    slide: [7, 29],
    fx:
      glow(11.5, 52, 12, '#ffd257', 3.8) +
      glow(55, 11, 20, '#e6ffe0', 7, -3) +
      '<i class="lt-mist"></i><i class="lt-mist lt-near"></i>',
  },
  {
    art: area,
    ink: '#0c4c39',
    dark: '#032735',
    light: '#91ff64',
    accent: '#dc74ff',
    focus: 39,
    tall: 46,
    slide: [27, 0],
    fx: '<i class="lt-beam"></i>' + glow(41.5, 12, 17, '#d8ff6a', 4) + glow(33, 58, 12, '#d8ff6a', 6, -2),
  },
  {
    art: under,
    ink: '#7f2011',
    dark: '#400d21',
    light: '#ff6125',
    accent: '#ffe163',
    focus: 66,
    tall: 46,
    slide: [19, 15],
    fx:
      glow(69, 14, 34, '#ff8a2a', 3.6) +
      glow(32, 17, 14, '#ff8a2a', 4.8, -2) +
      glow(66, 62, 24, '#ff6a1c', 6, -3),
  },
]
const drift = ['snow', 'glitter', 'glint', 'dust', 'ember']
let latest = 0
/** Dress the whole screen for a location: scenery, light and accent colours.
 * Safe to call on every render; it only works when the location changes. */
export function lights(app: HTMLElement, venue: number): void {
  const v = ((Math.trunc(venue) % places.length) + places.length) % places.length
  if (app.dataset.venue === String(v) && app.querySelector(':scope > .lights')) return
  const p = places[v]
  app.dataset.venue = String(v)
  for (const [k, c] of Object.entries({ ink: p.ink, dark: p.dark, light: p.light, accent: p.accent }))
    app.style.setProperty('--venue-' + k, c)
  const el = layer(
    'lights',
    [0, 1]
      .map(
        (i) =>
          `<div class="lt-half"><div class="lt-scene" style="--slide:${p.slide[i] / (i ? 100 : -100)}"><img alt="" draggable="false">${p.fx}</div></div>`,
      )
      .join('') + `${specks(drift[v])}<div class="lt-shade"></div>`,
  )
  el.style.setProperty('--focus', String(p.focus / 100))
  el.style.setProperty('--tall', String(p.tall))
  const ticket = ++latest
  const pictures = [...el.querySelectorAll('img')]
  for (const img of pictures) img.src = p.art
  // Keep the old scene until the new one can be drawn in a single frame.
  void Promise.all(pictures.map((img) => img.decode()))
    .catch(() => {})
    .then(() => {
      if (ticket !== latest) return
      const old = [...app.querySelectorAll<HTMLElement>(':scope > .lights')]
      app.prepend(el)
      if (!old.length || app.classList.contains('still')) return old.forEach((x) => x.remove())
      app.insertBefore(el, old.at(-1)!.nextSibling)
      el.classList.add('lt-in')
      setTimeout(() => {
        old.forEach((x) => x.remove())
        el.classList.remove('lt-in')
      }, 720)
    })
}
