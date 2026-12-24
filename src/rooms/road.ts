// The pursuit is drawn, not photographed: one small canvas, flat inks and a
// 1/z road. It only reads the settled outcome and its own clock.
import type { Road } from '../games/chase'

const ink = '#140a10'
interface Look {
  sky: [string, string]
  far: string
  near: string
  ground: string
  road: string
  edge: string
  window: string
}
const looks: Look[] = [
  {
    sky: ['#072a3d', '#1f7f86'],
    far: '#0d3f50',
    near: '#082936',
    ground: '#0c4550',
    road: '#3b4750',
    edge: '#e8a94c',
    window: '#ffd77c',
  },
  {
    sky: ['#2a0f3a', '#b8483b'],
    far: '#5b2450',
    near: '#331133',
    ground: '#5a2a26',
    road: '#4a3a48',
    edge: '#ffc765',
    window: '#ffe08a',
  },
  {
    sky: ['#0b0f3e', '#4a55b8'],
    far: '#1f2a78',
    near: '#121648',
    ground: '#1a1f5a',
    road: '#3a4166',
    edge: '#8fe9ff',
    window: '#aef6ff',
  },
]

export interface Scene {
  district: number
  roads: Road[]
  /** Lane taken, or -1 while the player is still choosing. */
  taken: number
  /** 0 at the fork, 1 when the chosen road runs straight ahead. */
  merge: number
  /** Distance to the hazard, 1 far away, 0 at the bumper, negative behind. */
  ahead: number
  dist: number
  crash: number
  jump: number
  boost: number
  gap: number
  /** Sideways lean while the car swings into its lane. */
  lean: number
}

type Ctx = CanvasRenderingContext2D
const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n))
function shape(c: Ctx, points: number[], fill: string, line = 0.9) {
  c.beginPath()
  for (let i = 0; i < points.length; i += 2) c.lineTo(points[i], points[i + 1])
  c.closePath()
  c.fillStyle = fill
  c.fill()
  if (line) {
    c.lineWidth = line
    c.strokeStyle = ink
    c.stroke()
  }
}
function disc(c: Ctx, x: number, y: number, r: number, fill: string, line = 0.9, ry = r) {
  c.beginPath()
  c.ellipse(x, y, r, ry, 0, 0, Math.PI * 2)
  c.fillStyle = fill
  c.fill()
  if (line) {
    c.lineWidth = line
    c.strokeStyle = ink
    c.stroke()
  }
}
function box(c: Ctx, x: number, y: number, w: number, h: number, fill: string, line = 0.9, r = 0) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fillStyle = fill
  c.fill()
  if (line) {
    c.lineWidth = line
    c.strokeStyle = ink
    c.stroke()
  }
}
const at = (c: Ctx, x: number, y: number, k: number, draw: () => void) => {
  c.save()
  c.translate(x, y)
  c.scale(k, k)
  draw()
  c.restore()
}

/** The hotrod from behind, raccoon at the wheel. Drawn around its rear axle. */
function hotrod(c: Ctx, t: number, boost: number) {
  disc(c, 0, 3.5, 17, '#0007', 0, 3)
  if (boost > 0) {
    const f = 5 + 2 * Math.sin(t * 40) + 5 * boost
    for (const x of [-6, 6]) {
      shape(c, [x - 2.6, 0, x + 2.6, 0, x, f], '#ff7a1a', 0.7)
      shape(c, [x - 1.2, 0, x + 1.2, 0, x, f * 0.6], '#fff3a0', 0)
    }
  }
  // Tail, striped and flapping over the left side.
  const w = Math.sin(t * 7) * 1.6
  c.lineCap = 'round'
  for (const [width, color, dash] of [
    [6.4, ink, []],
    [4.8, '#cfc3ae', []],
    [4.8, '#2c2530', [2.2, 2.6]],
  ] as [number, string, number[]][]) {
    c.beginPath()
    c.moveTo(-7, -11)
    c.bezierCurveTo(-13, -15, -15 + w, -20, -20 + w * 2, -18 - w)
    c.setLineDash(dash)
    c.lineWidth = width
    c.strokeStyle = color
    c.stroke()
  }
  c.setLineDash([])
  c.lineCap = 'butt'
  // Head from behind: round ears, pale cheek ruffs and a flat cap.
  for (const x of [-1, 1]) {
    disc(c, x * 6.4, -24.4, 3.3, '#d8cbb6')
    disc(c, x * 6.4, -24.2, 1.9, '#3a3038', 0)
    shape(c, [x * 6, -20, x * 11, -18.5, x * 8.4, -16.8, x * 10, -14.6, x * 5, -13.6], '#efe4cf', 0.8)
  }
  disc(c, 0, -18.6, 7.6, '#6f655f', 0.9, 6.8)
  shape(c, [-7.4, -20.5, -6.2, -25.4, 0, -27.4, 6.2, -25.4, 7.4, -20.5, 0, -19], '#a3271c', 0.9)
  shape(c, [-7.4, -20.6, 0, -19.1, 7.4, -20.6, 7.2, -22.2, 0, -20.8, -7.2, -22.2], '#5a100e', 0.5)
  disc(c, 0, -27, 1.1, '#f3cd77', 0.6)
  shape(c, [-9.5, -11, -8, -14.6, 8, -14.6, 9.5, -11, 9, -8, -9, -8], '#8a1a17')
  // Fat rear tyres and a chrome tail.
  for (const x of [-17.5, 10]) {
    box(c, x, -9, 7.5, 12.5, '#1c161d', 0.9, 2)
    c.strokeStyle = '#5b525e'
    c.lineWidth = 0.7
    for (let i = 0; i < 4; i++) {
      const y = -7 + ((i * 3 + t * 30) % 10)
      c.beginPath()
      c.moveTo(x + 1, y)
      c.lineTo(x + 6.5, y)
      c.stroke()
    }
  }
  shape(c, [-11.5, 0, -12.5, -8, -9, -12.5, 9, -12.5, 12.5, -8, 11.5, 0], '#dc3420', 1.1)
  shape(c, [-10.5, -8, -8, -11, 8, -11, 10.5, -8], '#ff7a53', 0)
  box(c, -12, -2.6, 24, 3.4, '#f3cd77', 0.9, 1.4)
  box(c, -4.6, -8.4, 9.2, 4.6, '#fff2c8', 0.7, 0.8)
  c.fillStyle = ink
  c.font = '4px "Lilita One"'
  c.textAlign = 'center'
  c.fillText('PB·2', 0, -4.7)
  for (const x of [-8.6, 8.6]) disc(c, x, -6, 1.7, '#ffdf6b', 0.7)
}

/** Patrol car from the front, for the mirror. */
function patrol(c: Ctx, t: number) {
  const red = Math.floor(t * 2.4) % 2 === 0
  shape(c, [-9, -13, -7, -19, 7, -19, 9, -13], '#1d2633')
  shape(c, [-7.6, -13.5, -6, -17.6, 6, -17.6, 7.6, -13.5], '#9fd6e2', 0)
  box(c, -5.5, -22.5, 5.5, 3.6, red ? '#ff4030' : '#7a1c18', 0.8, 1)
  box(c, 0, -22.5, 5.5, 3.6, red ? '#123c78' : '#4aa8ff', 0.8, 1)
  box(c, -13, -13, 26, 10, '#efe8d6', 1, 3)
  box(c, -13, -8, 26, 5, '#1d2633', 0.8, 1.5)
  for (const x of [-9, 9]) disc(c, x, -8.5, 2.7, '#fff6b8', 0.8)
  for (const x of [-5, -2.5, 0, 2.5, 5]) box(c, x - 0.6, -7, 1.2, 3.2, '#cfd7d8', 0)
  for (const x of [-12.5, 7.5]) box(c, x, -3.5, 5, 4, '#15101a', 0.8, 1)
  c.fillStyle = red ? '#ff403022' : '#4aa8ff22'
  c.beginPath()
  c.arc(0, -20, 20, 0, Math.PI * 2)
  c.fill()
}

function crate(c: Ctx, x: number, y: number, s: number) {
  box(c, x - s / 2, y - s, s, s, '#b56a2c', 0.9)
  shape(
    c,
    [
      x - s / 2,
      y - s,
      x - s / 2 + s * 0.2,
      y - s,
      x + s / 2,
      y - s * 0.2,
      x + s / 2,
      y,
      x + s / 2 - s * 0.2,
      y,
      x - s / 2,
      y - s * 0.8,
    ],
    '#dca154',
    0.6,
  )
}
/** Hazards sit on the road at their base line and span about 30 units. */
function hazard(c: Ctx, road: Road, district: number, t: number, spent: boolean) {
  if (road.style === 'cruise') {
    if (spent) return
    // The turbo canister waiting on every easy road.
    const y = -9 - Math.sin(t * 4)
    disc(c, 0, 0, 7, '#0006', 0, 1.6)
    box(c, -4.6, y - 9, 9.2, 15, '#19a79a', 1, 3)
    box(c, -2.4, y - 12.5, 4.8, 4, '#f3cd77', 0.9, 1)
    shape(c, [1.6, y - 7, -3, y, -0.2, y, -1.6, y + 4.6, 3.2, y - 2.2, 0.4, y - 2.2], '#fff3a0', 0.6)
    return
  }
  if (road.style === 'squeeze') {
    if (district === 0) {
      crate(c, -11, 0, 11)
      crate(c, -13, -11, 9)
      crate(c, 12, 0, 10)
    } else if (district === 1) {
      for (const [x, color] of [
        [-11, '#2a8f86'],
        [12, '#c4461f'],
      ] as [number, string][]) {
        disc(c, x - 4, -2, 3, '#7a4a20')
        disc(c, x + 4, -2, 3, '#7a4a20')
        box(c, x - 7, -9, 14, 6, '#a8642c')
        for (const i of [-4, 0, 4]) disc(c, x + i, -10, 2.4, '#ffb52c', 0.7)
        shape(c, [x - 9, -17, x - 6, -21, x + 6, -21, x + 9, -17], color)
        c.fillStyle = '#fff2c8'
        c.fillRect(x - 3, -21, 3, 4)
      }
    } else {
      for (const x of [-15, -8, 9, 15]) {
        box(c, x - 3.4, -1.6, 6.8, 1.8, '#c4461f', 0.7)
        shape(c, [x - 2.6, -1.6, x - 0.7, -11, x + 0.7, -11, x + 2.6, -1.6], '#ff7a2a', 0.8)
        shape(c, [x - 1.9, -5, x - 1.4, -7.5, x + 1.4, -7.5, x + 1.9, -5], '#fff2c8', 0)
      }
      box(c, 3, -15, 12, 6, '#ffc93d', 0.9)
      shape(c, [5, -10, 7, -14, 9, -14, 7, -10, 10, -10, 12, -14, 14, -14, 12, -10], ink, 0)
    }
    return
  }
  if (district === 0) {
    // Raised drawbridge with a gap of black water.
    shape(c, [-19, 0, 19, 0, 17, -4, -17, -4], '#04141d')
    shape(c, [-15, -4, 15, -4, 12, -19, -12, -19], '#6d5a4a', 1.1)
    c.strokeStyle = '#ffd77c'
    c.lineWidth = 1.2
    for (const y of [-8, -12, -16]) {
      c.beginPath()
      c.moveTo(-14 + (-4 - y) * 0.2, y)
      c.lineTo(14 - (-4 - y) * 0.2, y)
      c.stroke()
    }
    for (const x of [-18, 18]) box(c, x - 2, -24, 4, 24, '#a63622')
  } else if (district === 1) {
    // A freight train rolls across the road.
    box(c, -24, -1.6, 48, 1.8, '#5b4a40', 0.6)
    const slide = ((t * 9) % 18) - 9
    c.save()
    c.beginPath()
    c.rect(-24, -20, 48, 21)
    c.clip()
    for (const x of [-36, -18, 0, 18, 36]) {
      box(c, x + slide - 8.4, -15, 16.8, 11, x % 36 ? '#a63622' : '#8d6a2a', 1)
      box(c, x + slide - 6.6, -13, 13.2, 7, '#0003', 0.5)
      for (const w of [-5, 5]) disc(c, x + slide + w, -2.6, 2.4, '#2b2430', 0.8)
    }
    c.restore()
    for (const x of [-22, 22]) {
      box(c, x - 1, -22, 2, 22, '#efe8d6')
      disc(c, x, -21, 2.6, Math.floor(t * 1.6) % 2 ? '#ff4030' : '#6b1a16')
    }
  } else {
    // The span is out. Girders and nothing under them.
    shape(c, [-20, 0, 20, 0, 18, -7, -18, -7], '#05061c')
    shape(c, [-20, 0, -14, -2, -9, 0.5, -3, -2.5, 4, 0.5, 11, -2, 20, 0, 20, 2, -20, 2], '#58618c', 0.9)
    shape(c, [-18, -7, -11, -5.5, -5, -8, 3, -5.5, 9, -8, 18, -7, 17, -9.5, -17, -9.5], '#6d77a8', 0.9)
    c.strokeStyle = '#ff9d3c'
    c.lineWidth = 1.3
    for (const x of [-8, 0, 9]) {
      c.beginPath()
      c.moveTo(x, 0)
      c.quadraticCurveTo(x + 2, -5, x - 1, -8)
      c.stroke()
    }
    box(c, -21, -16, 8, 6, '#ffc93d', 0.9)
    c.fillStyle = ink
    c.font = '6px "Lilita One"'
    c.textAlign = 'center'
    c.fillText('!', -17, -11)
  }
}

function skyline(c: Ctx, d: number, shift: number, h: number) {
  const look = looks[d]
  for (const [color, base, step, push] of [
    [look.far, 9, 9, 0.35],
    [look.near, 5, 12, 0.7],
  ] as [string, number, number, number][]) {
    c.fillStyle = color
    c.beginPath()
    c.moveTo(-10, h)
    for (let i = -3; i < 15; i++) {
      const x = i * step + ((shift * push) % step)
      const tall = base + ((i * i * 7 + i * 13 + d * 5 + 60) % 9)
      if (d === 1) {
        c.lineTo(x, h - tall * 0.8)
        c.lineTo(x + step / 2, h - tall * 1.25)
        c.lineTo(x + step, h - tall * 0.8)
      } else if (d === 0 && i % 3 === 0) {
        c.lineTo(x + 1, h - 3)
        c.lineTo(x + 2, h - tall * 1.4)
        c.lineTo(x + step + 5, h - tall * 1.4)
        c.lineTo(x + step + 5, h - tall * 1.4 + 1.5)
        c.lineTo(x + 4, h - tall * 1.4 + 1.5)
        c.lineTo(x + 4, h - 3)
      } else {
        c.lineTo(x, h - tall)
        if (d === 2) c.lineTo(x + step / 2, h - tall - 4)
        c.lineTo(x + step * 0.9, h - tall)
        c.lineTo(x + step * 0.9, h - 3)
      }
    }
    c.lineTo(110, h)
    c.fill()
    if (color !== look.far) continue
    c.fillStyle = look.window
    for (let i = 0; i < 40; i++) {
      const x = ((((i * 37) % 118) + shift * push) % 118) - 8
      c.fillRect(x, h - 2.4 - ((i * 23) % 8), 0.9, 1.3)
    }
  }
}

export function paint(canvas: HTMLCanvasElement, s: Scene, t: number) {
  const ratio = Math.min(2, devicePixelRatio || 1)
  const w = Math.max(1, Math.round(canvas.clientWidth * ratio)),
    tall = Math.max(1, Math.round(canvas.clientHeight * ratio))
  if (canvas.width !== w || canvas.height !== tall) {
    canvas.width = w
    canvas.height = tall
  }
  const c = canvas.getContext('2d')
  if (!c) return
  const k = w / 100,
    H = tall / k,
    h = H * 0.45
  c.setTransform(k, 0, 0, k, 0, 0)
  c.lineJoin = 'round'
  const look = looks[s.district]
  const sky = c.createLinearGradient(0, 0, 0, h)
  sky.addColorStop(0, look.sky[0])
  sky.addColorStop(1, look.sky[1])
  c.fillStyle = sky
  c.fillRect(0, 0, 100, h)
  const swing = s.taken < 0 ? 0 : (s.taken - 1) * s.merge
  skyline(c, s.district, -swing * 16 - s.dist * 0.6, h + 0.4)
  c.fillStyle = look.ground
  c.fillRect(0, h, 100, H - h)
  // Halftone verge.
  c.fillStyle = '#0002'
  for (let y = h + 2; y < H; y += 2.6)
    for (let x = ((y * 5) % 2.6) - 1; x < 100; x += 2.6) c.fillRect(x, y, 0.9, 0.9)

  // Screen position of a point on branch b at depth z (1 is the bumper).
  const far = 13
  const place = (b: number, z: number) => {
    const size = 1 / z
    const p = clamp((1 - size) / (1 - 1 / far))
    const bend = (b - 1) * 34 - swing * 34
    const open = s.taken >= 0 && b !== s.taken ? s.merge * (b < s.taken ? -60 : 60) : 0
    return { x: 50 + bend * Math.pow(p, 1.7) + open * p, y: H - (H - h) * p, size }
  }
  const zs = Array.from({ length: 22 }, (_, i) => far / (1 + ((far - 1) * i) / 21))
  const order = [0, 1, 2].sort((a, b) => Number(a === s.taken) - Number(b === s.taken))
  for (const b of order) {
    if (s.taken >= 0 && b !== s.taken && s.merge > 0.97) continue
    const left: number[] = [],
      right: number[] = []
    for (const z of zs) {
      const { x, y, size } = place(b, z)
      left.push(x - 40 * size, y)
      right.unshift(x + 40 * size, y)
    }
    const flip = (list: number[]) => {
      const out: number[] = []
      for (let i = list.length - 2; i >= 0; i -= 2) out.push(list[i], list[i + 1])
      return out
    }
    const outline = [...left, ...flip(flip(right))]
    // Right was collected far to near reversed, so walk it back as stored.
    shape(c, outline, look.road, 1.4)
    c.strokeStyle = look.edge
    c.lineWidth = 0.8
    for (const side of [-1, 1]) {
      c.beginPath()
      for (const z of zs) {
        const { x, y, size } = place(b, z)
        c.lineTo(x + side * 36 * size, y)
      }
      c.stroke()
    }
    // Dashes rush towards the bumper.
    for (let n = 0; n < 16; n++) {
      const z0 = 1 + n * 0.9 + (0.9 - (s.dist % 0.9))
      if (z0 > far) break
      const a = place(b, z0),
        e = place(b, z0 + 0.4)
      shape(
        c,
        [a.x - 1.5 * a.size, a.y, a.x + 1.5 * a.size, a.y, e.x + 1.5 * e.size, e.y, e.x - 1.5 * e.size, e.y],
        '#ffeec0',
        0,
      )
    }
  }
  // Lamp posts, bollards and pylons along the road in play.
  const mid = s.taken < 0 ? 1 : s.taken
  for (let n = 9; n >= 0; n--) {
    const z = 1.05 + n * 1.3 + (1.3 - (s.dist % 1.3))
    if (z > far || (s.taken < 0 && z < 3.2 && z > 1.8)) continue
    for (const side of [-1, 1]) {
      const spot = place(s.taken < 0 ? (side < 0 ? 0 : 2) : mid, z)
      at(c, spot.x + side * 47 * spot.size, spot.y, spot.size, () => {
        if (s.district === 0) {
          box(c, -2, -9, 4, 9, '#8a6a43', 1)
          box(c, -2.6, -10.5, 5.2, 2.4, '#e8dcb8', 0.8)
        } else {
          box(c, -1, -34, 2, 34, '#241a26', 0.8)
          shape(c, [-1, -34, -side * 9, -36, -side * 9, -33.5], '#241a26', 0.8)
          disc(c, -side * 9, -33, 2.8, look.window, 0.8)
        }
      })
    }
  }
  // Hazards, far to near. The others leave with their roads.
  for (const b of order) {
    const chosen = b === s.taken
    if (s.taken >= 0 && !chosen && s.merge > 0.9) continue
    const z = chosen ? 1.02 + Math.max(0, s.ahead) * 2.7 : 3.7
    if (chosen && s.ahead <= -0.02 && !(s.crash > 0)) continue
    const spot = place(b, z)
    at(c, spot.x, spot.y - (chosen && s.crash ? 3 : 0), spot.size * 1.9, () =>
      hazard(c, s.roads[b], s.district, t, chosen && s.ahead <= 0),
    )
  }
  // The car.
  const sway = Math.sin(t * 9) * 0.35
  const bump = s.crash > 0 ? Math.sin(Math.min(1, s.crash) * Math.PI) * 5 : 0
  c.save()
  c.translate(50 + s.lean * 9 + sway, H - 4.5 - s.jump * 15 - bump + Math.abs(Math.sin(t * 13)) * 0.5)
  if (s.jump > 0) disc(c, 0, 5 + s.jump * 14, 15 - s.jump * 5, '#0007', 0, 2.4)
  c.rotate(s.lean * 0.16 + (s.crash > 0 ? Math.sin(Math.min(1, s.crash) * 2.4) * 0.42 : 0) - s.jump * 0.05)
  // Smaller at the fork, so the car never hides the road it might take.
  const close = 0.66 + 0.2 * (s.taken < 0 ? 0 : s.merge)
  c.scale(close, close)
  hotrod(c, t, s.boost)
  c.restore()
  if (s.boost > 0) {
    c.strokeStyle = '#fff6cf'
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4,
        r = 34 + ((t * 90 + i * 23) % 30)
      c.lineWidth = 0.6
      c.globalAlpha = 0.6 * s.boost
      c.beginPath()
      c.moveTo(50 + Math.cos(a) * r, h + 6 + Math.sin(a) * r * 0.7)
      c.lineTo(50 + Math.cos(a) * (r + 12), h + 6 + Math.sin(a) * (r + 12) * 0.7)
      c.stroke()
    }
    c.globalAlpha = 1
  }
  mirror(c, s.gap, t)
}

/** Rear-view mirror. The patrol car grows as the gap closes. */
function mirror(c: Ctx, gap: number, t: number) {
  c.save()
  c.translate(50, 1.2)
  box(c, -1.4, -3, 2.8, 5, '#2c2028', 0.8)
  box(c, -20, 1, 40, 14.5, '#e2a44e', 1.2, 6)
  c.beginPath()
  c.roundRect(-18.3, 2.7, 36.6, 11.1, 4.6)
  c.fillStyle = '#122b3d'
  c.fill()
  c.lineWidth = 0.9
  c.strokeStyle = ink
  c.stroke()
  c.clip()
  shape(c, [-1.2, 5.5, 1.2, 5.5, 16, 15, -16, 15], '#38424f', 0)
  const near = clamp(1 - gap / 5.2, 0.1, 1.1)
  const size = 0.16 + near * near * 0.72
  at(c, Math.sin(t * 2.2) * 1.2 * near, 6.6 + size * 11, size, () => patrol(c, t))
  shape(c, [-18, 3, -8, 3, -13, 14, -18, 14], '#ffffff18', 0)
  c.restore()
}
