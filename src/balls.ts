// The collectible balls. Every design keeps the collider's radius; a hat or a
// fuse may poke out of it. Which ball is played never reaches physics or rules.
import { radius as r } from './physics'
import { circle, light, linear, poly, put, round, stamp, surface, type Ctx } from './board-art'

const ink = '#150a08',
  cream = '#ffedcc'
/** Room around the center for hats, fuses and halos. */
const half = 22

interface Skin {
  /** Behind the ball, never turned. */
  under?: (c: Ctx) => void
  /** Turns as the ball travels. Polished metal has nothing to turn. */
  face?: (c: Ctx) => void
  /** Light falls from the same side however the ball turns. */
  gloss?: (c: Ctx) => void
  /** Slides toward where the ball is heading. */
  iris?: (c: Ctx) => void
  /** Above everything else. */
  top?: (c: Ctx) => void
  /** Swings a little instead of rolling, to keep a face or fuse upright. */
  sways?: boolean
  /** Where the fuse burns. */
  spark?: [number, number]
}

function sphere(c: Ctx, colors: string[]) {
  const g = c.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.08, 0, 0, r)
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
  return g
}
function shadow(c: Ctx) {
  circle(c, 1.5, 4.5, r + 1, '#0007')
}
function halo(c: Ctx, color: string) {
  const g = c.createRadialGradient(0, 0, r * 0.8, 0, 0, 18)
  g.addColorStop(0, color + '90')
  g.addColorStop(1, color + '00')
  c.fillStyle = g
  c.fillRect(-half, -half, half * 2, half * 2)
}
/** Shade on the low side, a pale rim against dark enamel, one hot glint. */
function shine(c: Ctx, shade = '#1a0510', rim = cream) {
  const g = c.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.4, 0, 0, r * 1.05)
  g.addColorStop(0, shade + '00')
  g.addColorStop(0.55, shade + '00')
  g.addColorStop(1, shade + '90')
  circle(c, 0, 0, r, g, rim, 1.3)
  circle(c, -r * 0.42, -r * 0.5, r * 0.2, 'white')
}
function almond(c: Ctx, w: number, h: number) {
  c.beginPath()
  c.moveTo(0, -h)
  c.quadraticCurveTo(w * 2, 0, 0, h)
  c.quadraticCurveTo(-w * 2, 0, 0, -h)
}
function line(c: Ctx, color: string, w: number, draw: () => void) {
  c.beginPath()
  draw()
  c.strokeStyle = color
  c.lineWidth = w
  c.lineCap = 'round'
  c.stroke()
}
function oval(c: Ctx, x: number, y: number, rx: number, ry: number, fill: string, stroke?: string, sw = 1) {
  c.beginPath()
  c.ellipse(x, y, rx, ry, 0, 0, round)
  c.fillStyle = fill
  c.fill()
  if (stroke) {
    c.strokeStyle = stroke
    c.lineWidth = sw
    c.stroke()
  }
}
function star(c: Ctx, x: number, y: number, size: number, color: string, points = 4) {
  const tips = Array.from({ length: points * 2 }, (_, i) => {
    const a = (i * Math.PI) / points,
      d = i % 2 ? size * 0.3 : size
    return [x + Math.sin(a) * d, y - Math.cos(a) * d]
  })
  poly(c, tips, color)
}
const polished = (colors: string[]): Skin => ({
  gloss(c) {
    circle(c, 0, 0, r, sphere(c, colors), cream, 1)
    circle(c, -r * 0.29, -r * 0.35, r * 0.25, 'white')
    circle(c, r * 0.25, r * 0.58, r * 0.1, '#ffc678')
  },
})

const chrome = polished(['#ffffff', '#e0fcff', '#83abc0', '#153654', '#061122', '#7d9ea7', '#ffe2b0'])
/** Launched after the pour. Only these earn the gilded cup, whatever is worn. */
const golden = polished(['#ffffff', '#fff6b8', '#ffd23f', '#c67a0c', '#6b3205', '#e6a22a', '#fff0b0'])

const skins = new Map<string, Skin>([
  ['ball-chrome', chrome],
  [
    'ball-brass',
    {
      face(c) {
        circle(c, 0, 0, r, sphere(c, ['#ffdc9a', '#d28a3c', '#96501c', '#5c2a0c']))
        c.save()
        c.beginPath()
        c.arc(0, 0, r, 0, round)
        c.clip()
        c.fillStyle = linear(c, 0, -4, 0, 8, ['#fff0b8', '#e6a04a', '#a3571d'])
        c.fillRect(-r, -4, r * 2, 8)
        for (const y of [-4, 4])
          line(c, ink, 1.8, () => {
            c.moveTo(-r, y)
            c.lineTo(r, y)
          })
        c.restore()
        for (const x of [-7, 0, 7]) circle(c, x, 0, 1.7, '#5a2708')
      },
      gloss: (c) => shine(c),
    },
  ],
  [
    'ball-marble',
    {
      face(c) {
        circle(c, 0, 0, r, sphere(c, ['#fbfff0', '#cdf7cf', '#7fdcb4', '#2f9c93']))
        almond(c, 7, 11)
        c.fillStyle = linear(c, -6, 0, 12, 0, ['#ffd23a', '#ff8a1c', '#e2321c'])
        c.fill()
        c.strokeStyle = ink
        c.lineWidth = 1.4
        c.stroke()
        almond(c, 2.4, 9)
        c.fillStyle = ink
        c.fill()
      },
      gloss: (c) => shine(c, '#04302f'),
    },
  ],
  [
    'ball-eight',
    {
      face(c) {
        circle(c, 0, 0, r, sphere(c, ['#5d5f6c', '#24252e', '#0b0b10', '#050507']))
        circle(c, 0, 0, 7.4, '#fffaf0')
        circle(c, 0, -2.5, 1.9, '#fffaf0', ink, 1.9)
        circle(c, 0, 2.4, 2.3, '#fffaf0', ink, 2)
      },
      gloss: (c) => shine(c, '#000000', '#ffffff'),
    },
  ],
  [
    'ball-bomb',
    {
      sways: true,
      spark: [11, -17],
      face(c) {
        for (const [color, w] of [
          [ink, 4.4],
          ['#f0d9a4', 2.2],
        ] as const)
          line(c, color, w, () => {
            c.moveTo(3, -11)
            c.quadraticCurveTo(4, -18, 10.5, -16.5)
          })
        poly(
          c,
          [
            [-1.5, -10],
            [0, -14.5],
            [7, -13],
            [7, -8],
          ],
          '#d9963a',
          ink,
          1.4,
        )
        circle(c, 0, 0, r, sphere(c, ['#7385ad', '#38456a', '#151b33', '#090b18']))
        // Pie-cut eyes, straight out of a 1930s short.
        for (const x of [-3.7, 3.7]) {
          oval(c, x, 0.5, 2.9, 4.6, '#fffaf0', ink, 0.8)
          oval(c, x + 0.5, 1.6, 1.6, 2.6, ink)
        }
        line(c, '#fffaf0', 1.3, () => c.arc(0, 5.2, 3.4, 0.5, Math.PI - 0.5))
        star(c, 11, -17, 5.6, '#ff8a1c', 6)
        star(c, 11, -17, 3.6, '#fff6b0', 6)
      },
      gloss: (c) => shine(c, '#000000', '#ffd9a0'),
    },
  ],
  [
    'ball-eye',
    {
      face(c) {
        circle(c, 0, 0, r, sphere(c, ['#ffffff', '#fffaf0', '#f6e6d2', '#d9a99a']))
        for (const [x, y, u, v] of [
          [-11, 3, -7, 4.5],
          [-9, 7, -6, 6.5],
          [11, 2, 7.5, 4],
          [8.5, 8, 6, 6.5],
        ])
          line(c, '#d8433a', 0.9, () => {
            c.moveTo(x, y)
            c.lineTo(u, v)
          })
      },
      iris(c) {
        circle(c, 0, 0, 5.8, '#18a7a4', ink, 1.5)
        circle(c, 0, 0, 3.1, ink)
        circle(c, -1.7, -1.8, 1.4, 'white')
      },
      gloss(c) {
        const g = c.createRadialGradient(-3, -3, r * 0.4, 0, 0, r)
        g.addColorStop(0.5, '#5a1a2000')
        g.addColorStop(1, '#5a1a2080')
        circle(c, 0, 0, r, g, ink, 1.4)
      },
      top(c) {
        c.save()
        c.rotate(-0.14)
        poly(
          c,
          [
            [-8, -8],
            [-7, -17],
            [-3, -18.5],
            [0, -16.6],
            [3, -18.5],
            [7, -17],
            [8, -8],
          ],
          linear(c, -8, 0, 16, 0, ['#d9a566', '#a86d38', '#6e3f1c']),
          ink,
          1.5,
        )
        poly(
          c,
          [
            [-8, -8.5],
            [-7.6, -12],
            [7.6, -12],
            [8, -8.5],
          ],
          ink,
        )
        oval(c, 0, -7.6, 13.6, 3, '#c48a4c', ink, 1.5)
        c.restore()
      },
      sways: true,
    },
  ],
  [
    'ball-moon',
    {
      sways: true,
      under(c) {
        halo(c, '#ffcf7a')
        shadow(c)
      },
      face(c) {
        circle(c, 0, 0, r, sphere(c, ['#fffbe4', '#ffe9b0', '#ffc46a', '#e07a28']))
        for (const [x, y, s] of [
          [6.5, -7, 2.2],
          [-8.4, 3.5, 1.9],
          [8.8, 3.6, 1.5],
          [0, -9, 1.3],
        ])
          circle(c, x, y, s, '#d9822f', '#a8541a', 0.7)
        for (const x of [-3.6, 3.6]) oval(c, x, -1.6, 1.7, 3, ink)
        line(c, ink, 1.7, () => c.arc(0, 1.8, 5.2, 0.35, Math.PI - 0.35))
      },
      gloss: (c) => shine(c, '#7a2a08'),
    },
  ],
  [
    'ball-diamond',
    {
      under(c) {
        halo(c, '#8fe4ff')
        shadow(c)
      },
      face(c) {
        const at = (i: number, d: number) => [Math.cos((i * round) / 16) * d, Math.sin((i * round) / 16) * d]
        const cut = ['#ffffff', '#58bdf0', '#c9f4ff', '#2a86d1', '#eafcff', '#7fd4f7', '#3a9be0', '#b4ecff']
        for (let i = 0; i < 8; i++) {
          const a = at(i * 2, r + 0.6),
            b = at(i * 2 + 2, r + 0.6),
            m = at(i * 2 + 1, 6.8),
            n = at(i * 2 + 3, 6.8)
          poly(c, [a, b, m], cut[i], '#0d3b66', 0.8)
          poly(c, [b, n, m], cut[(i + 3) % 8], '#0d3b66', 0.8)
        }
        poly(
          c,
          Array.from({ length: 8 }, (_, i) => at(i * 2 + 1, 6.8)),
          linear(c, -6, -6, 12, 12, ['#ffffff', '#c8f4ff', '#8bdcfb']),
          '#0d3b66',
          1,
        )
        poly(
          c,
          Array.from({ length: 8 }, (_, i) => at(i * 2, r + 0.6)),
          undefined,
          '#ffffff',
          1.4,
        )
      },
      gloss: (c) => star(c, -5, -6, 6.5, '#ffffff'),
    },
  ],
])

/** The skin worn, or chrome for anything unknown. */
const wear = (id?: string) => (id !== undefined && skins.has(id) ? id : 'ball-chrome')
const layer = (id: string, skin: Skin, name: 'under' | 'face' | 'iris' | 'gloss' | 'top') =>
  stamp(id + name, half, skin[name] ?? shadow)

export interface Pose {
  gold?: boolean
  size?: number
  /** How far it has rolled, in radians. */
  turn?: number
  /** Direction of travel, no longer than one. */
  look?: { x: number; y: number }
  /** Brightness of a lit fuse, 0 to 1. */
  burn?: number
}
const ahead = { x: 0, y: 0.5 }

/** Draw one ball from pictures cast on first use. */
export function ball(c: Ctx, id: string | undefined, x: number, y: number, pose: Pose = {}) {
  const { size = 1, turn = 0, look = ahead, burn = 0 } = pose
  const key = pose.gold ? 'gold' : wear(id),
    skin = pose.gold ? golden : skins.get(key)!
  const angle = skin.sways ? Math.sin(turn) * 0.3 : turn
  put(c, layer(key, skin, 'under'), x, y, size)
  if (skin.face) put(c, layer(key, skin, 'face'), x, y, size, angle)
  if (skin.gloss) put(c, layer(key, skin, 'gloss'), x, y, size)
  if (skin.iris)
    put(c, layer(key, skin, 'iris'), x + look.x * 4.4 * size, y + (2.4 + look.y * 3) * size, size)
  if (skin.top) put(c, layer(key, skin, 'top'), x, y, size, angle)
  if (skin.spark && burn) {
    const [u, v] = skin.spark,
      cos = Math.cos(angle) * size,
      sin = Math.sin(angle) * size
    const blend = c.globalCompositeOperation
    c.globalCompositeOperation = 'lighter'
    put(c, light('#ff9a2e'), x + u * cos - v * sin, y + u * sin + v * cos, size * 0.45 * burn)
    c.globalCompositeOperation = blend
  }
}

const icons = new Map<string, string>()
/** A self-contained picture for shop tiles, drawn by the same routines. */
export function ballIcon(id: string): string {
  const key = wear(id)
  let html = icons.get(key)
  if (!html) {
    const skin = skins.get(key)!
    // Drawn afresh at 192 pixels: the board's castings are too small to enlarge.
    const c = surface(192 / 40, 40, 40)
    c.translate(20, 21.5)
    ;(skin.under ?? shadow)(c)
    skin.face?.(c)
    skin.gloss?.(c)
    if (skin.iris) {
      c.save()
      c.translate(0, 2.4 + ahead.y * 3)
      skin.iris(c)
      c.restore()
    }
    skin.top?.(c)
    html = `<img src="${c.canvas.toDataURL('image/png')}" width="64" height="64" alt="" draggable="false">`
    icons.set(key, html)
  }
  return html
}
