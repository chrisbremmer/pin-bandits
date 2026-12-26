// Inks, brass and enamel. Everything solid is drawn at its collider's own
// position and size; loose ornament is printed flat on the enamel behind it.
import { cups, gateY, lanes, plugR, radius, railHalf, railY, tilt, type Point } from './physics'
import { fit, parts, sensor, solo, venues, type Part } from './tricks'
import worlds from './media/worlds.webp'

export type Ctx = CanvasRenderingContext2D
type Paint = CanvasGradient | CanvasPattern | string
export const width = 600,
  height = 720
export const round = Math.PI * 2
export const brass = ['#6f310f', '#ffcb68', '#fff2ac', '#c67820', '#804009', '#ffc966', '#723505']
const ink = '#150a08'

function gradient(g: CanvasGradient, colors: string[]) {
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c))
  return g
}
export function linear(c: Ctx, x: number, y: number, w: number, h: number, colors: string[]) {
  return gradient(c.createLinearGradient(x, y, x + w, y + h), colors)
}
function radial(c: Ctx, x: number, y: number, r: number, colors: string[]) {
  return gradient(c.createRadialGradient(x, y, 0, x, y, r), colors)
}
export function box(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: Paint,
  stroke?: Paint,
  sw = 1,
) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fillStyle = fill
  c.fill()
  if (stroke) {
    c.lineWidth = sw
    c.strokeStyle = stroke
    c.stroke()
  }
}
export function circle(c: Ctx, x: number, y: number, r: number, fill: Paint, stroke?: Paint, sw = 1) {
  c.beginPath()
  c.arc(x, y, r, 0, round)
  c.fillStyle = fill
  c.fill()
  if (stroke) {
    c.lineWidth = sw
    c.strokeStyle = stroke
    c.stroke()
  }
}
export function ring(c: Ctx, x: number, y: number, r: number, color: Paint, w = 1) {
  c.beginPath()
  c.arc(x, y, Math.max(0, r), 0, round)
  c.lineWidth = w
  c.strokeStyle = color
  c.stroke()
}
export function poly(c: Ctx, points: number[][], fill?: Paint, stroke?: Paint, sw = 1, open = false) {
  c.beginPath()
  for (const [x, y] of points) c.lineTo(x, y)
  if (!open) c.closePath()
  if (fill) {
    c.fillStyle = fill
    c.fill()
  }
  if (stroke) {
    c.lineWidth = sw
    c.strokeStyle = stroke
    c.lineJoin = 'round'
    c.stroke()
  }
}
export function star(c: Ctx, x: number, y: number, r: number, inner: number, n: number, turn = 0) {
  const at: number[][] = []
  for (let j = 0; j < n * 2; j++) {
    const a = turn + (j * Math.PI) / n,
      d = j % 2 ? r * inner : r
    at.push([x + d * Math.sin(a), y - d * Math.cos(a)])
  }
  return at
}
export function glow(c: Ctx, x: number, y: number, r: number, color: string) {
  circle(c, x, y, r, radial(c, x, y, r, [color + 'c5', color + '40', color + '00']))
}
export function label(
  c: Ctx,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  outline = '#00000000',
  weight = 4,
) {
  c.font = 'bold ' + size + 'px "Lilita One", Georgia, serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  c.lineWidth = weight
  c.strokeStyle = outline
  c.strokeText(text, x, y)
  c.fillStyle = color
  c.fillText(text, x, y)
}
function at(c: Ctx, x: number, y: number, turn: number, draw: () => void) {
  c.save()
  c.translate(x, y)
  c.rotate(turn)
  draw()
  c.restore()
}

// ───────────────────────── venue inks

export type Look = {
  edge: string
  back: string
  mid: string
  deep: string
  line: string
  accent: string
  hot: string
  gem: string[]
  emblem: string
  well: string[]
  cup: string
}
const looks: Look[] = [
  {
    edge: '#00b69e',
    back: '#07505a',
    mid: '#072d3d',
    deep: '#021019',
    line: '#6fe3d0',
    accent: '#ffbf48',
    hot: '#ff7a3d',
    gem: ['#58dcc1', '#00645c', '#022e36', '#0fa587'],
    emblem: '#cfffd6',
    well: ['#170d10', '#490e0c', '#140910'],
    cup: '#f7330f',
  },
  {
    edge: '#ff3f9f',
    back: '#5d1360',
    mid: '#2b1250',
    deep: '#0b0620',
    line: '#ff7ac8',
    accent: '#35f9ff',
    hot: '#ff4fa8',
    gem: ['#8ff6ff', '#1477b8', '#101d63', '#37b8f0'],
    emblem: '#e9fdff',
    well: ['#12071f', '#4d0b4d', '#12071f'],
    cup: '#ff2f9a',
  },
  {
    edge: '#3fc6ff',
    back: '#0a6384',
    mid: '#05334c',
    deep: '#02121f',
    line: '#9fe6f2',
    accent: '#ffd95c',
    hot: '#ffb03c',
    gem: ['#ff9a7a', '#b3312b', '#4b0f18', '#e2583f'],
    emblem: '#ffeccb',
    well: ['#0c0d12', '#3a2410', '#0c0d12'],
    cup: '#ff9c33',
  },
  {
    edge: '#86ff5a',
    back: '#125a3c',
    mid: '#06302f',
    deep: '#02100f',
    line: '#b4ff8d',
    accent: '#dc74ff',
    hot: '#b6ff5e',
    gem: ['#e3b2ff', '#7b2fb0', '#2b0d4d', '#a850e6'],
    emblem: '#f4e4ff',
    well: ['#050f0c', '#123c1a', '#050f0c'],
    cup: '#6dff4a',
  },
  {
    edge: '#ff6a25',
    back: '#8a2612',
    mid: '#461021',
    deep: '#14050d',
    line: '#ffa964',
    accent: '#ffe163',
    hot: '#ff7a1f',
    gem: ['#a5fff0', '#0f8f95', '#06343f', '#2fd0c8'],
    emblem: '#f2fff6',
    well: ['#160607', '#64170a', '#160607'],
    cup: '#ff6a12',
  },
]
/** Bonus rounds relight the same machine; Quiet Crack turns it into a blueprint. */
export function look(venue: number, theme: string): Look {
  const base = looks[venue]
  if (theme === 'quiet')
    return { ...base, edge: '#5ab1ff', back: '#14406e', mid: '#0a2748', deep: '#040f20', line: '#a9d8ff' }
  if (theme === 'gold')
    return { ...base, edge: '#ffb52e', back: '#6d4310', mid: '#3a2210', deep: '#120a08', line: '#ffd787' }
  if (theme === 'getaway') return { ...base, edge: '#ff6733', mid: '#2c1a2b', deep: '#0f0810' }
  return base
}

let atlas: HTMLImageElement | undefined, skyline: HTMLImageElement | undefined
/** Missing artwork only costs the etching behind the pegs. */
export async function loadArt() {
  const load = (src: string) =>
    new Promise<HTMLImageElement | undefined>((resolve) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => resolve(undefined)
      image.src = src
    })
  ;[atlas, skyline] = await Promise.all([load(worlds), load('/city.webp')])
}

// ───────────────────────── enamel

export function surface(scale: number, w = width, h = height) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(w * scale)
  canvas.height = Math.ceil(h * scale)
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  return ctx
}
let stipple: HTMLCanvasElement | undefined
function grain() {
  if (stipple) return stipple
  const dot = surface(1, 24, 24)
  for (let y = 0; y < 24; y += 3)
    for (let x = (y % 2) * 1.5; x < 24; x += 3) {
      dot.fillStyle = (x + y) % 4 < 2 ? '#00000020' : '#ffffff09'
      dot.fillRect(x, y, 1, 1)
    }
  return (stipple = dot.canvas)
}
/** A window onto the venue, printed into the top of the enamel. */
function etching(c: Ctx, venue: number, l: Look, theme: string) {
  const image = venue ? atlas : skyline
  if (!image || theme === 'quiet') return
  const h = 400
  const sheet = surface(1.5, width, h)
  const W = image.naturalWidth,
    H = image.naturalHeight
  if (venue) {
    const col = (venue - 1) % 2,
      row = venue > 2 ? 1 : 0
    // Each cell keeps its picture in the upper three quarters.
    const sw = W * 0.425
    sheet.drawImage(image, col * (W / 2) + W * 0.0375, row * (H / 2) + 2, sw, H * 0.4, 0, 0, width, h)
  } else sheet.drawImage(image, W * 0.52, 0, W * 0.46, H * 0.62, 0, 0, width, h)
  sheet.globalCompositeOperation = 'destination-in'
  sheet.fillStyle = linear(sheet, 0, 0, 0, h, ['#000c', '#000b', '#0007', '#0003', '#0001', '#0000'])
  sheet.fillRect(0, 0, width, h)
  c.save()
  c.globalAlpha = theme === 'setup' ? 0.5 : 0.3
  c.drawImage(sheet.canvas, 0, 0, width, h)
  c.restore()
  // Knock the picture back so nickel and brass stay the brightest things.
  c.fillStyle = linear(c, 0, 0, 0, h, [l.deep + '55', l.deep + '55', l.deep + '00'])
  c.fillRect(0, 0, width, h)
}
function halftone(c: Ctx, color: string) {
  c.fillStyle = color
  c.beginPath()
  for (let y = 4; y < height; y += 8)
    for (let x = (y / 8) % 2 >= 1 ? 4 : 8; x < width; x += 8) {
      const d = Math.hypot((x - 300) / 300, (y - 350) / 370)
      const r = Math.min(3.1, (d - 0.62) * 4.4)
      if (r > 0.35) {
        c.moveTo(x + r, y)
        c.arc(x, y, r, 0, round)
      }
    }
  c.fill()
}
const motifs = [
  // A vault door as big as the board: dial ticks, spokes and bolts.
  (c: Ctx, l: Look) => {
    const x = 300,
      y = 372
    for (const [r, w] of [
      [268, 2],
      [258, 7],
      [214, 1.5],
      [150, 5],
      [140, 1.5],
    ])
      ring(c, x, y, r, l.line, w)
    for (let j = 0; j < 100; j++)
      at(c, x, y, (j * round) / 100, () => {
        c.fillStyle = l.line
        c.fillRect(-0.8, -212, 1.6, j % 10 ? 9 : 22)
      })
    for (let j = 0; j < 10; j++)
      at(c, x, y, (j * round) / 10, () => label(c, String(j * 10), 0, -176, 21, l.line))
    for (let j = 0; j < 20; j++) {
      const a = (j * round) / 20
      ring(c, x + 236 * Math.cos(a), y + 236 * Math.sin(a), 8, l.line, 2)
    }
    for (let j = 0; j < 5; j++)
      at(c, x, y, (j * round) / 5, () => {
        poly(
          c,
          [
            [-7, -30],
            [-5, -124],
            [5, -124],
            [7, -30],
          ],
          undefined,
          l.line,
          2,
        )
        ring(c, 0, -130, 9, l.line, 3)
      })
    ring(c, x, y, 30, l.line, 4)
  },
  // Searchlights, a marquee sunburst and the four suits.
  (c: Ctx, l: Look) => {
    for (let j = -9; j <= 9; j++) {
      const a = (j * Math.PI) / 19,
        b = a + Math.PI / 38
      c.globalAlpha = 0.09
      poly(
        c,
        [
          [300, 640],
          [300 + 900 * Math.sin(a), 640 - 900 * Math.cos(a)],
          [300 + 900 * Math.sin(b), 640 - 900 * Math.cos(b)],
        ],
        j % 2 ? l.line : l.accent,
      )
    }
    c.globalAlpha = 0.55
    for (const [r, n] of [
      [150, 23],
      [232, 35],
      [318, 47],
      [404, 59],
    ]) {
      ring(c, 300, 640, r - 7, l.line, 1)
      ring(c, 300, 640, r + 7, l.line, 1)
      for (let j = 0; j <= n; j++) {
        const a = Math.PI + (j * Math.PI) / n
        circle(c, 300 + r * Math.cos(a), 640 + r * Math.sin(a), 2.6, j % 2 ? '#ffd27a' : l.accent)
      }
    }
    c.globalAlpha = 0.28
    c.strokeStyle = l.accent
    c.lineWidth = 3
    const suit = (x: number, y: number, s: number, draw: () => void) => {
      c.save()
      c.translate(x, y)
      c.scale(s, s)
      c.lineWidth = 3 / s
      c.beginPath()
      draw()
      c.stroke()
      c.restore()
    }
    suit(66, 520, 1, () => {
      c.moveTo(0, 30)
      c.bezierCurveTo(-52, -8, -24, -40, 0, -14)
      c.bezierCurveTo(24, -40, 52, -8, 0, 30)
    })
    suit(534, 520, 1, () => {
      for (const [x, y] of [
        [0, -36],
        [26, 0],
        [0, 36],
        [-26, 0],
      ])
        c.lineTo(x, y)
      c.closePath()
    })
  },
  // A chart: rhumb lines from a compass rose, soundings and swell.
  (c: Ctx, l: Look) => {
    const x = 300,
      y = 408
    c.globalAlpha = 0.5
    for (let j = 0; j < 32; j++)
      at(c, x, y, (j * round) / 32, () => {
        c.fillStyle = l.line
        c.fillRect(-0.5, -620, j % 4 ? 0.7 : 1.5, 500)
      })
    c.globalAlpha = 0.8
    for (const r of [122, 116, 84]) ring(c, x, y, r, l.line, r === 116 ? 3 : 1.2)
    for (const [n, r, w] of [
      [8, 104, 15],
      [4, 148, 22],
    ])
      for (let j = 0; j < n; j++)
        at(c, x, y, (j * round) / n + (n === 8 ? Math.PI / 8 : 0), () => {
          poly(
            c,
            [
              [0, -r],
              [w, -w],
              [0, 0],
            ],
            l.line + '99',
            l.line,
            1,
          )
          poly(
            c,
            [
              [0, -r],
              [-w, -w],
              [0, 0],
            ],
            '#0000',
            l.line,
            1,
          )
        })
    c.globalAlpha = 0.42
    c.strokeStyle = l.line
    c.lineWidth = 1.6
    for (let row = 0; row < 7; row++)
      for (let k = -1; k < 14; k++) {
        const wx = k * 46 + (row % 2) * 23,
          wy = 512 + row * 21
        for (const r of [21, 13]) {
          c.beginPath()
          c.arc(wx, wy, r, Math.PI * 1.08, Math.PI * 1.92)
          c.stroke()
        }
      }
  },
  // Radar sweep over crop circles, with a star chart.
  (c: Ctx, l: Look) => {
    const x = 300,
      y = 372
    c.globalAlpha = 0.6
    for (const r of [62, 122, 178, 236, 292]) {
      ring(c, x, y, r, l.line, r === 178 ? 4 : 1.2)
      if (r > 100)
        for (let j = 0; j < 6; j++) {
          const a = (j * round) / 6 + r / 90
          ring(c, x + r * Math.cos(a), y + r * Math.sin(a), 13, l.line, 1.6)
          ring(c, x + r * Math.cos(a), y + r * Math.sin(a), 6, l.line, 1)
        }
    }
    for (let j = 0; j < 72; j++)
      at(c, x, y, (j * round) / 72, () => {
        c.fillStyle = l.line
        c.fillRect(-0.6, -304, 1.2, j % 6 ? 6 : 14)
      })
    c.globalAlpha = 0.7
    let before: number[] | undefined
    for (const p of [
      [40, 640],
      [86, 604],
      [150, 618],
      [188, 570],
    ]) {
      circle(c, p[0], p[1], 2.4, l.accent)
      if (before) poly(c, [before, p], undefined, l.accent, 0.8, true)
      before = p
    }
    before = undefined
    for (const p of [
      [560, 640],
      [520, 610],
      [548, 570],
      [470, 590],
    ]) {
      circle(c, p[0], p[1], 2.4, l.accent)
      if (before) poly(c, [before, p], undefined, l.accent, 0.8, true)
      before = p
    }
  },
  // Strata split by lava, burning up from the cups.
  (c: Ctx, l: Look) => {
    let salt = 7
    const wild = () => (salt = (salt * 16807) % 2147483647) / 2147483647
    for (let layer = 0; layer < 6; layer++) {
      const y = 292 + layer * 62
      const edge: number[][] = []
      for (let x = -10; x <= 620; x += 26) edge.push([x, y + (wild() - 0.5) * 34 + Math.abs(x - 300) * -0.11])
      c.globalAlpha = 0.34
      poly(c, [...edge, [620, 760], [-10, 760]], layer % 2 ? '#2b0710' : '#5a1512')
      c.globalAlpha = 0.6
      poly(c, edge, undefined, layer % 2 ? '#ff8a3a' : '#22060c', layer % 2 ? 2 : 4, true)
      c.globalAlpha = 0.3
      for (const [x, yy] of edge)
        for (let k = 0; k < 3; k++)
          poly(
            c,
            [
              [x + k * 7, yy + 8],
              [x + k * 7 - 8, yy + 26],
            ],
            undefined,
            l.line,
            1,
            true,
          )
    }
  },
]

const fields = new Map<string, HTMLCanvasElement>()
/** Everything behind the pegs. Expensive, so it is kept per venue and phase.
 * `gate` is the height of the wall marks where a setup drop may be nudged. */
export function field(venue: number, theme: string, scale: number, gate = gateY): HTMLCanvasElement {
  const key = [venue, theme, scale, gate].join()
  const old = fields.get(key)
  if (old) return old
  if (fields.size > 2) fields.clear()
  const c = surface(scale)
  const l = look(venue, theme)
  c.fillStyle = gradient(c.createRadialGradient(300, 300, 30, 300, 330, 470), [
    l.back,
    l.mid,
    l.deep,
    '#01050b',
  ])
  c.fillRect(0, 0, width, height)
  etching(c, venue, l, theme)
  const print = surface(scale)
  motifs[venue](print, l)
  c.globalAlpha = theme === 'quiet' ? 0.36 : 0.17
  c.drawImage(print.canvas, 0, 0, width, height)
  c.globalAlpha = 1
  if (theme === 'quiet') {
    c.fillStyle = '#a9d8ff14'
    for (let i = 0; i <= 36; i++) {
      const w = i % 4 ? 0.7 : 1.6
      c.fillRect(i * 20, 0, w, height)
      c.fillRect(0, i * 20, width, w)
    }
  }
  halftone(c, l.deep + 'a8')
  c.fillStyle = c.createPattern(grain(), 'repeat')!
  c.fillRect(0, 0, width, height)
  glow(c, 300, -10, 300, l.edge)
  // Shadowed inner lip and the gear teeth of the door.
  for (const side of [0, 1]) {
    c.save()
    if (side) {
      c.translate(width, 0)
      c.scale(-1, 1)
    }
    c.fillStyle = linear(c, 0, 0, 46, 0, ['#000c', '#0000'])
    c.fillRect(0, 0, 46, height)
    for (let j = 0; j < 10; j++) {
      const y = 122 + j * 52
      box(c, -12, y, 16, 26, 3, '#301907', linear(c, 0, y, 0, 26, brass), 2)
    }
    c.restore()
  }
  prints(c, venue, theme, l, gate)
  fields.set(key, c.canvas)
  return c.canvas
}
export function forgetFields() {
  fields.clear()
  stamps.clear()
}

/** Free flight of a thrown ball until just short of the first thing it meets. */
export function arc(p: Part, venue: number, limit = 150): Point[] {
  const g = venues[venue].gravity
  const path: Point[] = []
  for (let t = 0.02, far = 0; t < 0.6 && far < limit; t += 0.02) {
    const x = p.x + p.fire!.x * t,
      y = p.y + p.fire!.y * t + (g * t * t) / 2
    const last = path[path.length - 1] ?? p
    far += Math.hypot(x - last.x, y - last.y)
    if (x < 14 || x > 586) break
    if (
      parts(venue).some(
        (q) => q.n !== p.n && !sensor(q) && !q.bar && Math.hypot(q.x - x, q.y - y) < q.r + radius,
      )
    )
      break
    path.push({ x, y })
  }
  return path
}
/** Flat markings that explain the machines before a ball is launched. */
function prints(c: Ctx, venue: number, theme: string, l: Look, gate: number) {
  const step = { setup: 0, quiet: 4, getaway: 7, gold: 8 }[theme] ?? 0
  const here = fit(venue, step)
  for (const p of here) {
    if (p.fire && !p.crater) {
      const path = arc(p, venue, 128).filter((q) => Math.hypot(q.x - p.x, q.y - p.y) > p.r + 10)
      path.forEach((q, i) => circle(c, q.x, q.y, 2.6, i % 2 ? l.accent + '50' : l.accent + 'd0'))
      const [a, b] = path.slice(-2)
      if (b)
        at(c, b.x, b.y, Math.atan2(b.y - a.y, b.x - a.x), () =>
          poly(
            c,
            [
              [-3, -8],
              [10, 0],
              [-3, 8],
            ],
            l.accent + 'd0',
            ink,
            1,
          ),
        )
    }
    if (p.kind === 'blast' && !p.crater) {
      poly(c, star(c, p.x, p.y, 25, 0.62, 11, 0.2), l.hot + '66', ink + 'aa', 1.5)
      if (solo(step)) {
        c.setLineDash([2, 7])
        c.lineCap = 'round'
        ring(c, p.x, p.y, p.reach!, l.accent + '3c', 2)
        c.setLineDash([])
      }
    }
    if (p.kind === 'split')
      for (const m of [-1, 1])
        at(c, p.x + m * 22, p.y - 3, m > 0 ? -0.5 : Math.PI + 0.5, () =>
          poly(
            c,
            [
              [-6, -3],
              [2, -3],
              [2, -8],
              [12, 0],
              [2, 8],
              [2, 3],
              [-6, 3],
            ],
            l.accent + 'cc',
            ink,
            1.2,
          ),
        )
    if (p.kind === 'portal' && p.next! > p.n) {
      const q = parts(venue)[p.next!]
      const color = pairColor(p)
      c.setLineDash([1, 9])
      c.lineCap = 'round'
      c.beginPath()
      c.moveTo(p.x, p.y)
      c.quadraticCurveTo(300, p.y + (q.y - p.y) / 2 + 34, q.x, q.y)
      c.strokeStyle = color + '90'
      c.lineWidth = 3
      c.stroke()
      c.setLineDash([])
    }
  }
  for (const z of venues[venue].zones) {
    const heavy = z.pull > 1
    const color = heavy ? l.accent : l.edge
    c.fillStyle = linear(c, 0, z.y, 0, z.h, [color + '08', color + (heavy ? '34' : '4a')])
    if (heavy) c.fillRect(z.x, z.y, z.w, z.h)
    else
      poly(
        c,
        [
          [z.x + 34, z.y],
          [z.x + z.w - 34, z.y],
          [z.x + z.w, z.y + z.h],
          [z.x, z.y + z.h],
        ],
        c.fillStyle,
      )
    c.strokeStyle = color + '55'
    c.lineWidth = 1.5
    c.setLineDash([6, 6])
    c.strokeRect(z.x, z.y, z.w, z.h)
    c.setLineDash([])
  }
  if (venue === 4) volcanoes(c)
  if (theme === 'setup')
    for (const m of [-1, 1])
      at(c, 300 + m * 291, gate, m > 0 ? 0 : Math.PI, () => {
        box(c, -7, -15, 18, 30, 4, linear(c, 0, -15, 0, 30, brass), ink, 1.5)
        poly(
          c,
          [
            [-4, -7],
            [5, 0],
            [-4, 7],
          ],
          '#7a1a0c',
          '#fff0b1',
          1,
        )
      })
}
function volcanoes(c: Ctx) {
  const all = parts(4)
  const mouths = all.filter((p) => p.crater)
  // The vein that carries an eruption from mouth to mouth.
  const vein = all.slice(mouths[0].n, mouths[1].n + 1).map((p) => [p.x, p.crater ? p.y + 14 : p.y])
  for (const [w, color] of [
    [13, '#1b0507'],
    [8, '#c5300c'],
    [3, '#ffd04a'],
  ] as const)
    poly(c, vein, undefined, color, w, true)
  for (const { x, y } of mouths) {
    const cone = [
      [x - 24, y - 6],
      [x - 58, y + 60],
      [x - 74, y + 92],
      [x + 74, y + 92],
      [x + 58, y + 60],
      [x + 24, y - 6],
    ]
    poly(c, cone, linear(c, x - 70, 0, 140, 0, ['#5b2318', '#8d3a1f', '#3a1211', '#1d080b']), ink, 3)
    c.save()
    c.clip()
    for (let k = 0; k < 13; k++)
      poly(
        c,
        [
          [x + 8 + k * 6, y - 4],
          [x + 24 + k * 9, y + 92],
        ],
        undefined,
        '#16060a99',
        2.4,
        true,
      )
    for (const m of [-1, 0.2, 1]) {
      c.beginPath()
      c.moveTo(x + m * 14, y - 6)
      c.bezierCurveTo(x + m * 26, y + 26, x + m * 14 - 8, y + 44, x + m * 40, y + 92)
      c.strokeStyle = '#ff7a1f'
      c.lineWidth = 7
      c.stroke()
      c.strokeStyle = '#ffe07a'
      c.lineWidth = 2.4
      c.stroke()
    }
    c.fillStyle = linear(c, 0, y + 30, 0, 62, ['#0000', '#14050d'])
    c.fillRect(x - 80, y + 30, 160, 64)
    c.restore()
  }
}

// ───────────────────────── small castings, rendered once

type Stamp = { canvas: HTMLCanvasElement; half: number }
const stamps = new Map<string, Stamp>()
/** Fetch or cast a picture centered on its origin. */
export function stamp(key: string, half: number, draw: (c: Ctx) => void): Stamp {
  let s = stamps.get(key)
  if (!s) {
    const c = surface(2, half * 2, half * 2)
    c.translate(half, half)
    draw(c)
    stamps.set(key, (s = { canvas: c.canvas, half }))
  }
  return s
}
export function put(c: Ctx, s: Stamp, x: number, y: number, size = 1, turn = 0) {
  const h = s.half * size
  if (turn) {
    c.save()
    c.translate(x, y)
    c.rotate(turn)
    c.drawImage(s.canvas, -h, -h, h * 2, h * 2)
    c.restore()
  } else c.drawImage(s.canvas, x - h, y - h, h * 2, h * 2)
}
/** A pool of light. Draw it with the lighter blend. */
export const light = (color: string) =>
  stamp('light' + color, 64, (c) => {
    c.fillStyle = gradient(c.createRadialGradient(0, 0, 0, 0, 0, 64), [
      color + 'd0',
      color + '70',
      color + '2c',
      color + '0c',
      color + '00',
    ])
    c.fillRect(-64, -64, 128, 128)
  })
export function nail(venue: number, i = 0): Stamp {
  const tint = venue === 1 ? i % 2 : 0
  return stamp('nail' + venue + tint, 18, (c) => {
    circle(c, 1.2, 4, 7, '#0009')
    if (venue === 1) {
      const color = tint ? '#2ff3ff' : '#ff4fae'
      glow(c, 0, 0, 16, color)
      circle(c, 0, 0, 6, '#1a0b33', color, 2)
      circle(c, 0, 0, 3.2, '#fff')
      circle(c, 0, 0, 2.2, color + '90')
    } else if (venue === 2) {
      circle(c, 0, 0, 6.4, '#3a1c0a')
      circle(
        c,
        0,
        0,
        5.6,
        gradient(c.createRadialGradient(-2, -2.5, 0, 0, 0, 6), ['#fffbe0', '#ffd27a', '#c98228', '#6b360d']),
        '#1c0d05',
        1,
      )
      c.fillStyle = '#5a2c0a'
      c.fillRect(-3, -0.7, 6, 1.4)
    } else if (venue === 3) {
      glow(c, 0, 0, 13, '#7dff5f')
      circle(
        c,
        0,
        0,
        6,
        gradient(c.createRadialGradient(-2, -2.5, 0, 0, 0, 6), ['#ffffff', '#f1ffe6', '#a4e58f', '#1f6b3c']),
        '#03140d',
        1,
      )
      circle(c, -2, -2.4, 1.5, '#fff')
    } else if (venue === 4) {
      glow(c, 0, 3, 13, '#ff5a1c')
      const rock = [0, 1, 2, 3, 4, 5, 6].map((j) => [
        6.4 * Math.sin((j * round) / 7),
        -6.4 * Math.cos((j * round) / 7),
      ])
      poly(c, rock, linear(c, -5, -6, 9, 12, ['#e9d3dc', '#8a6a7c', '#33202f']), '#0b0408', 1.2)
      poly(c, [rock[0], [0.5, 0], rock[2]], '#d8c4cf77')
      c.beginPath()
      c.arc(0, 0, 5.2, 0.5, 2.6)
      c.strokeStyle = '#ff8a2e'
      c.lineWidth = 1.8
      c.stroke()
    } else {
      circle(
        c,
        0,
        0,
        6,
        gradient(c.createRadialGradient(-2, -2.4, 0, 0, 0, 6), [
          '#fff',
          '#d9edf2',
          '#7d9cab',
          '#1b3346',
          '#93aab0',
        ]),
        '#0a1218',
        0.8,
      )
      circle(c, -2, -2.4, 1.5, '#fff')
    }
  })
}

/** The outline of a symbol: a moon, a star or a bolt, about 28 across. */
export function shape(c: Ctx, index: number) {
  c.beginPath()
  if (index === 0) {
    c.moveTo(6, -12)
    c.bezierCurveTo(-18, -16, -18, 16, 3, 13)
    c.quadraticCurveTo(11, 12, 14, 4)
    c.bezierCurveTo(1, 14, -10, -6, 6, -12)
  } else if (index === 1) {
    for (const [x, y] of star(c, 0, 0, 15, 0.47, 5)) c.lineTo(x, y)
  } else {
    for (const [x, y] of [
      [0, -14],
      [10, -14],
      [2, -2],
      [10, -2],
      [-6, 14],
      [-2, 3],
      [-10, 3],
    ])
      c.lineTo(x, y)
  }
  c.closePath()
}
function emblem(c: Ctx, index: number, l: Look) {
  c.save()
  c.shadowColor = '#0009'
  c.shadowOffsetY = 3
  c.fillStyle = l.emblem
  c.strokeStyle = '#ffffffb0'
  c.lineWidth = 1.1
  shape(c, index)
  c.fill()
  c.stroke()
  c.restore()
}
export function target(id: number, tag: boolean, spent: boolean, venue: number): Stamp {
  return stamp(['gem', Math.floor(id / 3), tag, spent, venue].join(), 58, (c) => {
    const l = looks[venue]
    if (tag) glow(c, 0, 0, 56, '#ff452d')
    circle(c, 1, 6, 21, '#000a')
    circle(c, 0, 0, 20, '#512c09', tag ? '#ff5834' : ink, tag ? 5 : 2.5)
    circle(c, 0, 0, 20, linear(c, -20, -20, 40, 40, brass), tag ? '#ffffdc' : '#ffe7ad', tag ? 2 : 1)
    circle(c, 0, 0, 17.5, linear(c, 0, -18, 0, 36, l.gem), '#230f05', 1)
    for (let j = 0; j < 12; j++) {
      c.rotate(round / 12)
      poly(
        c,
        [
          [-5, -16],
          [4, -17],
          [-1, -11],
        ],
        j % 2 ? '#ffffff38' : '#00001a4d',
      )
    }
    emblem(c, Math.floor(id / 3), l)
    if (spent) {
      box(c, -13, 8, 26, 12, 3, '#39191a', '#ffe4a0', 2)
      poly(
        c,
        [
          [-5, 14],
          [-1, 17],
          [6, 10],
        ],
        undefined,
        '#fff',
        2.6,
        true,
      )
    }
  })
}

export const pairColor = (p: Part) =>
  Math.min(p.n, p.next!) % 4 === parts(3).find((q) => q.kind === 'portal')!.n % 4 ? '#e07bff' : '#ffc13d'

/** A machine or breakable, at rest. Animated ones are turned by the caller. */
export function machine(p: Part, venue: number): Stamp {
  const l = looks[venue]
  if (p.crater)
    return stamp('mouth', 34, (c) => {
      c.beginPath()
      c.ellipse(0, -2, 21, 8, 0, 0, round)
      c.fillStyle = radial(c, 0, -2, 21, ['#fffbd0', '#ffd23f', '#ff6a12', '#a81f06'])
      c.fill()
      c.lineWidth = 3
      c.strokeStyle = ink
      c.stroke()
      c.beginPath()
      c.ellipse(0, -2, 21, 8, 0, Math.PI, round)
      c.strokeStyle = '#ffb45e'
      c.lineWidth = 1.5
      c.stroke()
    })
  if (p.kind === 'vortex')
    return stamp('whirl', 46, (c) => {
      // The rim is where it catches: a ball is gone once its middle is over it.
      circle(c, 0, 0, p.r - 1, radial(c, 0, 0, p.r, ['#01060f', '#02283f', '#0c6f93']))
      for (let arm = 0; arm < 3; arm++)
        for (const [w, color] of [
          [7, '#0b4d6b'],
          [4.5, '#7fe3f3'],
          [2, '#ffffff'],
        ] as const) {
          c.beginPath()
          for (let k = 0; k <= 26; k++) {
            const a = (arm * round) / 3 + k * 0.17,
              r = (p.r - 6) * Math.pow(0.925, k)
            c.lineTo(r * Math.cos(a), r * Math.sin(a))
          }
          c.lineWidth = w
          c.lineCap = 'round'
          c.strokeStyle = color
          c.stroke()
        }
      ring(c, 0, 0, p.r - 1, '#aef1ff', 2)
      circle(c, 0, 0, 5, '#000812')
    })
  if (p.kind === 'cannon')
    return stamp('cannon' + (p.x < 300), 58, (c) => {
      // The porthole swallows, the barrel shows precisely where it throws.
      circle(c, 1, 5, 28, '#0009')
      circle(c, 0, 0, 27, linear(c, -26, -26, 52, 52, brass), ink, 2)
      circle(c, 0, 0, 21, '#1a0d08', '#5b2d0c', 2)
      for (let j = 0; j < 8; j++)
        circle(
          c,
          24 * Math.cos((j * round) / 8 + 0.4),
          24 * Math.sin((j * round) / 8 + 0.4),
          1.8,
          '#5b2d0c',
          '#fff0b1',
          0.6,
        )
      c.rotate(Math.atan2(p.fire!.y, p.fire!.x))
      poly(
        c,
        [
          [-15, -12],
          [30, -9.5],
          [30, 9.5],
          [-15, 12],
        ],
        linear(c, 0, -12, 0, 24, ['#151b26', '#8495a8', '#3b4656', '#0b0f17']),
        ink,
        2.5,
      )
      for (const x of [-9, 8]) box(c, x, -12.5, 6, 25, 2, linear(c, 0, -12, 0, 24, brass), ink, 1)
      box(
        c,
        27,
        -13,
        9,
        26,
        3,
        linear(c, 0, -13, 0, 26, ['#1d2532', '#a9b8c6', '#465364', '#0b0f17']),
        ink,
        2,
      )
      circle(c, -16, 0, 5, '#2b3442', ink, 1.5)
    })
  if (p.kind === 'portal')
    return stamp('portal' + pairColor(p), 42, (c) => {
      const color = pairColor(p)
      glow(c, 0, 0, 41, color)
      circle(c, 0, 0, 25, '#04060f', ink, 2)
      ring(c, 0, 0, 25, color, 4)
      ring(c, 0, 0, 25, '#fff', 1.4)
      for (let arm = 0; arm < 5; arm++) {
        c.beginPath()
        for (let k = 0; k <= 14; k++) {
          const a = (arm * round) / 5 + k * 0.16
          c.lineTo((22 - k * 1.45) * Math.cos(a), (22 - k * 1.45) * Math.sin(a))
        }
        c.strokeStyle = color
        c.lineWidth = 3
        c.lineCap = 'round'
        c.stroke()
      }
      // Shape as well as colour pairs them up: studs or arrowheads on the rim.
      for (let j = 0; j < 4; j++)
        at(c, 0, 0, (j * round) / 4, () =>
          color === '#e07bff'
            ? circle(c, 0, -30, 4.6, '#fff', ink, 1.5)
            : poly(
                c,
                [
                  [-6, -27],
                  [0, -36],
                  [6, -27],
                ],
                '#fff',
                ink,
                1.5,
              ),
        )
    })
  if (p.box && venue === 0)
    return stamp('deposit' + p.n, 32, (c) => {
      const { w, h } = p.box!
      box(c, -w / 2, -h / 2, w, h, 3, linear(c, 0, -h / 2, 0, h, ['#f7cf7f', '#b9762a', '#7c430f']), ink, 2)
      box(
        c,
        -w / 2 + 4,
        -h / 2 + 4,
        w - 8,
        h - 8,
        2,
        linear(c, -w / 2, 0, w, 0, ['#8d5a22', '#d79a46', '#8a511b']),
        '#4a240a',
        1.2,
      )
      box(c, -17, -5, 15, 10, 1.5, '#ffeec2', '#4a240a', 1)
      label(c, String(((p.n * 37) % 89) + 10), -9.5, 0.6, 9, '#2a1408')
      circle(c, 11, -1, 4.5, linear(c, 7, -5, 8, 8, brass), '#4a240a', 1)
      circle(c, 11, -2, 1.4, ink)
      c.fillStyle = ink
      c.fillRect(10.3, -2, 1.4, 4.2)
    })
  if (p.box)
    return stamp('rock' + (p.n % 3), 32, (c) => {
      const { w, h } = p.box!,
        x = w / 2,
        y = h / 2
      const cut = 3 + (p.n % 3)
      const rock = [
        [-x + cut, -y],
        [x - 5, -y],
        [x, -y + cut],
        [x, y - 4],
        [x - cut, y],
        [-x + 4, y],
        [-x, y - cut],
        [-x, -y + 5],
      ]
      poly(c, rock, linear(c, -x, -y, w, h, ['#9a6a62', '#5c2d30', '#2b1018']), ink, 2.5)
      poly(c, [rock[0], rock[1], [2, -4], [-8, -2]], '#ffc9a03d')
      const crack = [
        [-x + 1, 3],
        [-7, -1],
        [-1, 5],
        [6, -3],
        [x - 1, 2],
      ]
      poly(c, crack, undefined, '#ff5a12', 4, true)
      poly(c, crack, undefined, '#ffe27a', 1.6, true)
    })
  if (p.kind === 'chip')
    return stamp('chip' + p.r, p.r + 22, (c) => {
      glow(c, 0, 0, p.r + 21, '#ff3f9f')
      circle(c, 1, 6, p.r, '#0009')
      circle(c, 0, 0, p.r, '#d81a70', ink, 2.5)
      for (let j = 0; j < 8; j++)
        at(c, 0, 0, (j * round) / 8, () => {
          c.beginPath()
          c.arc(0, 0, p.r - 1.5, -0.2, 0.2)
          c.arc(0, 0, p.r - 7, 0.2, -0.2, true)
          c.closePath()
          c.fillStyle = '#fff3dc'
          c.fill()
        })
      ring(c, 0, 0, p.r - 1, '#ffd0ea', 1.4)
      circle(c, 0, 0, p.r - 8.5, linear(c, 0, -14, 0, 28, ['#ffeaf5', '#ff72b5', '#a50f55']), '#5e0733', 1.6)
      poly(c, star(c, 0, 0, (p.r - 9) * 0.86, 0.45, 5), '#fff', '#5e0733', 1.2)
    })
  if (p.kind === 'blast' && venue === 4)
    return stamp('ember', 34, (c) => {
      glow(c, 0, 0, 30, '#ff5a12')
      const rock = [0, 1, 2, 3, 4, 5, 6, 7].map((j) => {
        const a = (j * round) / 8 + 0.2
        return [11 * Math.cos(a), 11 * Math.sin(a)]
      })
      poly(c, rock, radial(c, 0, 0, 12, ['#fff6b0', '#ffb01f', '#e23c08', '#6b1408']), ink, 2.4)
      for (const j of [0, 3, 5]) poly(c, [[0, 0], rock[j]], undefined, '#5a1006', 2, true)
      circle(c, -3, -4, 2, '#fff')
    })
  if (p.kind === 'blast')
    return stamp('cap', 30, (c) => {
      glow(c, 0, 0, 24, '#ff3a1c')
      circle(c, 1, 4, 9, '#0009')
      circle(c, 0, 0, 9, linear(c, -9, -9, 18, 18, brass), ink, 1.6)
      circle(
        c,
        0,
        0,
        6.6,
        gradient(c.createRadialGradient(-2, -3, 0, 0, 0, 7), ['#ffc9b0', '#ff4524', '#a11007']),
        '#4d0a05',
        1,
      )
      poly(
        c,
        [
          [1.4, -5],
          [-3, 1],
          [0, 1],
          [-1.4, 5],
          [3.4, -1.4],
          [0.4, -1.4],
        ],
        '#fff2c4',
      )
    })
  // Splitter: a prism that throws a ball each way.
  return stamp('split' + venue, 26, (c) => {
    glow(c, 0, 0, 22, l.accent)
    circle(c, 1, 4, 9, '#0009')
    circle(c, 0, 0, 9, '#fff', ink, 1.6)
    c.beginPath()
    c.arc(0, 0, 7.4, Math.PI / 2, -Math.PI / 2)
    c.fillStyle = l.accent
    c.fill()
    c.beginPath()
    c.arc(0, 0, 7.4, -Math.PI / 2, Math.PI / 2)
    c.fillStyle = '#e8432a'
    c.fill()
    c.fillStyle = ink
    c.fillRect(-1, -8, 2, 16)
    circle(c, -3, -3.4, 1.7, '#fff')
  })
}
/** What stays behind once a machine has been used in this drop. */
export function husk(p: Part, venue: number): Stamp {
  if (p.crater)
    return stamp('plug', 44, (c) => {
      c.beginPath()
      c.arc(0, 8, plugR, Math.PI * 1.2, Math.PI * 1.8)
      c.closePath()
      c.fillStyle = linear(c, 0, -24, 0, 24, ['#7b5a58', '#3a1b20'])
      c.fill()
      c.lineWidth = 2.5
      c.strokeStyle = ink
      c.stroke()
      poly(
        c,
        [
          [-12, -13],
          [-3, -17],
          [3, -12],
          [13, -15],
        ],
        undefined,
        '#ff6a1f',
        2,
        true,
      )
    })
  if (p.kind === 'cannon')
    return stamp('hatch', 34, (c) => {
      circle(c, 0, 0, 27, linear(c, -26, -26, 52, 52, brass), ink, 2)
      circle(c, 0, 0, 21, '#4a2a14', ink, 2)
      for (const y of [-12, -4, 4, 12])
        poly(
          c,
          [
            [-19, y],
            [19, y],
          ],
          undefined,
          '#1f0f06',
          1.6,
          true,
        )
    })
  if (p.kind === 'portal')
    return stamp('shut' + pairColor(p), 34, (c) => {
      circle(c, 0, 0, 25, '#060b10aa', '#46535a', 3)
      poly(
        c,
        [
          [-9, -9],
          [9, 9],
        ],
        undefined,
        '#46535a',
        3,
        true,
      )
      poly(
        c,
        [
          [9, -9],
          [-9, 9],
        ],
        undefined,
        '#46535a',
        3,
        true,
      )
    })
  if (p.kind === 'vortex')
    return stamp('calm', 46, (c) => {
      for (const r of [p.r / 3, (p.r * 2) / 3, p.r - 1]) ring(c, 0, 0, r, '#7fe3f355', 2)
    })
  if (p.kind === 'chip')
    return stamp('dark' + p.r, p.r + 4, (c) => {
      circle(c, 0, 0, p.r, '#3d1838', ink, 2.5)
      ring(c, 0, 0, p.r - 4, '#7d4a72', 3)
      circle(c, 0, 0, p.r - 9, '#26102a', '#7d4a72', 1)
    })
  return stamp('used' + venue, 14, (c) => {
    circle(c, 0, 0, 9, '#2a2f36', ink, 1.6)
    circle(c, 0, 0, 6, '#59646c', '#0008', 1)
  })
}

/** Pegs, ledges and gems a drop cannot change, plus its controls. */
export function hardware(
  c: Ctx,
  o: {
    venue: number
    step: number
    theme: string
    lanes: number[]
    rail: number
    tags: number[]
    hits: number[]
    gold: number
    delta: number
    /** Draws a waiting ball under each chosen chute. */
    queued: (x: number, y: number) => void
    preview?: number
    /** A twist's cup values, the rate of tonight's door and the chutes it has closed. */
    cups?: number[]
    percent?: number
    shut?: number[]
    /** A picture to light. Nothing else is lit then, and no cup has a price. */
    want?: number[]
    watch?: number
  },
  omit: Set<number>,
) {
  const { venue, theme } = o
  const l = look(venue, theme)
  for (const p of fit(venue, o.step)) {
    if (omit.has(p.n)) continue
    if (p.bar) ledge(c, p, venue)
    else if (p.id >= 0) {
      const lit = o.tags.includes(p.id) && (o.want ?? o.tags).includes(p.id)
      put(c, target(p.id, lit, o.hits.includes(p.id), venue), p.x, p.y)
    } else if (!p.kind) put(c, nail(venue, p.n), p.x, p.y)
  }
  rail(c, o.rail)
  deflect(c, o.delta, o.preview)
  chutes(c, o.lanes, o.delta, l, o.queued, o.shut ?? [])
  if (o.watch !== undefined) lantern(c, lanes[o.watch], 21)
  const paid = (n: number) => Math.floor((n * (o.percent ?? 100)) / 100)
  wells(c, l, o.gold, o.want ? undefined : (o.cups ?? cups).map(paid))
}
function ledge(c: Ctx, p: Part, venue: number) {
  const { half, turn } = p.bar!
  at(c, p.x, p.y, turn, () => {
    const x = -half - p.r,
      w = half * 2 + p.r * 2
    box(c, x + 1, -p.r + 6, w, p.r * 2, p.r, '#0009')
    if (venue === 4) {
      box(
        c,
        x,
        -p.r,
        w,
        p.r * 2,
        p.r,
        linear(c, 0, -p.r, 0, p.r * 2, ['#c9805c', '#6b2f26', '#2a0d12']),
        ink,
        2,
      )
      for (let k = x + 10; k < -x - 6; k += 13)
        poly(
          c,
          [
            [k, -p.r + 1],
            [k + 5, 0],
            [k + 2, p.r - 1],
          ],
          undefined,
          '#1c070b',
          1.6,
          true,
        )
      return
    }
    // A ship's deck plank, lashed at both ends.
    box(c, x, -p.r, w, p.r * 2, 4, linear(c, 0, -p.r, 0, p.r * 2, ['#e8a75a', '#9a5a24', '#4b230c']), ink, 2)
    for (const y of [-2, 1.6])
      poly(
        c,
        [
          [x + 8, y],
          [-x - 8, y + 0.6],
        ],
        undefined,
        '#3a1a08aa',
        0.9,
        true,
      )
    for (const k of [x + 11, -x - 11]) {
      box(c, k - 4, -p.r - 1, 8, p.r * 2 + 2, 2, '#e9d3a0', ink, 1.2)
      poly(
        c,
        [
          [k - 4, -2],
          [k + 4, -5],
        ],
        undefined,
        '#7d5b2c',
        1.2,
        true,
      )
      poly(
        c,
        [
          [k - 4, 3],
          [k + 4, 0],
        ],
        undefined,
        '#7d5b2c',
        1.2,
        true,
      )
    }
  })
}
export function rail(c: Ctx, side: number) {
  at(c, 300, railY, side * tilt, () => {
    const x = -railHalf - 7
    box(c, x + 1, 1, -x * 2, 16, 8, '#000a')
    box(c, x, -7, -x * 2, 14, 7, linear(c, 0, -7, 0, 14, brass), '#170e09', 2)
    box(c, x + 6, -4, -x * 2 - 12, 8, 4, '#653015', '#ffce79')
    for (let i = 1; i <= 3; i++)
      for (const m of [-1, 1])
        poly(
          c,
          [
            [m * i * 23 - 4 * side, -3],
            [m * i * 23 + 3 * side, 0],
            [m * i * 23 - 4 * side, 3],
          ],
          undefined,
          '#fff1a4',
          2,
          true,
        )
    circle(c, 0, 0, 11, linear(c, 0, -11, 0, 22, brass), '#301607', 2)
    circle(c, 0, 0, 6, '#c7862e', '#663100', 2)
  })
}
function deflect(c: Ctx, delta: number, preview?: number) {
  box(c, lanes[0] + delta, 87, 400, 4, 2, '#e3a44c70')
  goldPins(c, delta, preview)
}
/** The five gold pins, and where they stand for the next drop. */
export function goldPins(c: Ctx, delta: number, preview?: number) {
  if (preview !== undefined) {
    c.setLineDash([3, 3])
    for (const x of lanes) circle(c, x + preview, 89, 9, '#fff1', '#fff7bdad', 1.5)
    c.setLineDash([])
  }
  for (const lane of lanes) {
    const x = lane + delta
    circle(c, x, 92, 9, '#000a')
    circle(c, x, 89, 8, linear(c, x - 5, 83, 10, 12, brass), '#fff3c1')
    circle(c, x, 89, 3, '#713215')
  }
}
function chutes(
  c: Ctx,
  chosen: number[],
  delta: number,
  l: Look,
  queued: (x: number, y: number) => void,
  shut: number[],
) {
  for (const [i, x] of lanes.entries()) {
    const on = chosen.includes(i)
    if (on) glow(c, x, 38, 75, '#e18a1b')
    box(c, x - 33, -14, 66, 66, 14, '#0009')
    box(c, x - 33, -15, 66, 63, 13, linear(c, x - 33, 0, 66, 0, brass), '#4b1c07', 2)
    box(
      c,
      x - 28,
      -14,
      56,
      57,
      9,
      linear(c, 0, 0, 0, 43, on ? ['#5c130a', '#ef3b1e', '#8d1606'] : [l.deep, l.mid, l.deep]),
      on ? '#fff0b1' : '#401e08',
      2,
    )
    label(c, '' + (i + 1), x, 18, 26, on ? '#ffffde' : '#f5d498', '#36180b')
    // Boarded over: two planks nailed across the mouth.
    if (shut.includes(i))
      for (const way of [-1, 1]) {
        const plank = [
          [x - 25 * way, -6],
          [x + 25 * way, 42],
        ]
        poly(c, plank, undefined, '#1d0d06', 13, true)
        poly(c, plank, undefined, '#9a6a3a', 8, true)
        for (const [px, py] of plank) circle(c, px, py, 2, '#2a1408')
      }
    if (on) {
      const gap = 43 - Math.sqrt(400 - delta * delta)
      for (let j = 17; j <= gap; j += 7) circle(c, x, 46 + j, 1.9, '#fffac6')
      queued(x, 46)
    }
  }
}
/** The watchman's lantern, hung on the chute where he sits. */
function lantern(c: Ctx, x: number, y: number) {
  glow(c, x, y, 52, '#ffb52e')
  for (const [color, w] of [
    [ink, 5],
    ['#ffcb68', 2],
  ] as const) {
    c.beginPath()
    c.arc(x, y - 15, 8, Math.PI, 0)
    c.lineWidth = w
    c.strokeStyle = color
    c.stroke()
  }
  box(c, x - 10, y - 11, 20, 23, 6, linear(c, x, y - 11, 0, 23, ['#fff6c0', '#ffc93d', '#ee8a1c']), ink, 2)
  circle(c, x, y + 3, 4.5, '#fffdf0')
  for (const [top, wide] of [
    [y - 16, 18],
    [y + 11, 24],
  ])
    box(c, x - wide / 2, top, wide, 6, 2, linear(c, x - wide / 2, 0, wide, 0, brass), ink, 1.5)
}
export const well = width / 7
function plate(c: Ctx, i: number, hot: boolean, value?: number) {
  const x = i * well
  box(c, x + 3, 663, well - 6, 53, 6, linear(c, 0, 663, 0, 53, brass), '#200e09', 2)
  box(
    c,
    x + 9,
    669,
    well - 18,
    41,
    3,
    linear(
      c,
      0,
      669,
      0,
      41,
      hot ? ['#ffcc26', '#fff899', '#ffb300'] : ['#c08a44', '#ffdf9b', '#ffecc4', '#f3cc84', '#aa652b'],
    ),
    '#291106',
    2,
  )
  if (value !== undefined) label(c, String(value), x + well / 2, 691, 31, '#20120d')
}
function wells(c: Ctx, l: Look, gold: number, values?: number[]) {
  box(c, 0, 633, 600, 87, 0, linear(c, 0, 633, 0, 87, l.well))
  for (let i = 0; i < 7; i++) {
    glow(c, (i + 0.5) * well, 675, 54, i === gold ? '#fff644' : l.cup)
    plate(c, i, i === gold, values?.[i])
  }
  for (let i = 1; i < 7; i++) {
    const x = i * well
    box(c, x - 4, 631, 8, 88, 4, linear(c, x - 4, 0, 8, 0, brass), '#402009', 1.5)
  }
}
