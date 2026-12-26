import { venues } from './tricks'

// A clip is a real video file: the board on a phone-shaped screen, framed
// like the cabinet, closed by a cartoon iris and a calling card.
export const size = { width: 720, height: 1280 }
export const timing = { fps: 30, body: 9200, end: 2300 } // milliseconds
export const names = ['Midnight Bank', 'Neon Vegas', "Pirate's Cove", 'Area 51', 'The Underworld'] as const

export interface Clip {
  blob: Blob
  name: string
  type: string
}
export interface ClipOptions {
  canvas: HTMLCanvasElement
  title: string
  score: number
  venue: number | string
  audio?: MediaStream
  reduced?: boolean
  /** Artwork already on the page. Defaults to the cabinet's own logo and crew. */
  logo?: HTMLImageElement | HTMLCanvasElement
  bandit?: HTMLImageElement | HTMLCanvasElement
}
export interface Recording {
  frame(): void
  stop(): Promise<Clip>
  cancel(): void
}
export type CardLine = string | readonly [label: string, value: string | number]
export interface CardOptions {
  title: string
  lines: readonly CardLine[]
  score: number
  venue: number | string
  reduced?: boolean
  /** Leaves out the coins, for a heist that had not won any chips yet. */
  plain?: boolean
}
export interface PlayCard {
  canvas: HTMLCanvasElement
  /** Milliseconds from blank paper to the finished receipt. */
  duration: number
  draw(ms: number): void
  play(onFrame?: () => void): Promise<void>
  cancel(): void
}

// ---------------------------------------------------------------- pure helpers

const h264 = ['avc1.42E01F', 'avc1.4D401F', 'avc1.42E01E']
// H.264 in MP4 opens everywhere a phone shares to, so it always goes first.
export function formats(sound: boolean) {
  const list = h264.map((v) => `video/mp4;codecs=${v}${sound ? ',mp4a.40.2' : ''}`)
  if (sound) list.push('video/mp4;codecs=avc1.42E01F,opus')
  for (const v of ['vp9', 'vp8']) list.push(`video/webm;codecs=${v}${sound ? ',opus' : ''}`)
  return [...list, 'video/mp4', 'video/webm']
}
export const pickFormat = (sound: boolean, supported: (type: string) => boolean) =>
  formats(sound).find(supported)

const place = (venue: number | string) => (typeof venue === 'string' ? venue : (names[venue] ?? names[0]))
const palette = (venue: number | string) =>
  venues[typeof venue === 'number' ? venue : names.indexOf(venue as (typeof names)[number])] ?? venues[0]!
const points = (n: number) => Math.round(n).toLocaleString('en-US')

export function clipName(venue: number | string, score: number, type: string) {
  const slug = place(venue)
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return `pin-bandits-${slug || 'heist'}-${Math.round(score)}.${type.includes('mp4') ? 'mp4' : 'webm'}`
}

/**
 * Browsers stream WebM without its length, so players show no timeline. Write
 * the length into the header. Anything unfamiliar is returned untouched.
 */
export function withDuration(file: Uint8Array, ms: number): Uint8Array {
  const id = (at: number) => {
    const n = Math.clz32(file[at]!) - 23
    let v = 0
    for (let i = 0; i < n; i++) v = v * 256 + file[at + i]!
    return n > 0 && n < 5 ? { v, n } : undefined
  }
  const length = (at: number) => {
    const n = Math.clz32(file[at]!) - 23
    if (n < 1 || n > 8) return
    let v = file[at]! & (0xff >> n),
      open = v === 0xff >> n
    for (let i = 1; i < n; i++) {
      v = v * 256 + file[at + i]!
      open &&= file[at + i] === 0xff
    }
    return { v, n, open }
  }
  const child = (from: number, to: number, want: number) => {
    for (let at = from; at < to;) {
      const a = id(at),
        b = a && length(at + a.n)
      if (!a || !b) return
      const body = at + a.n + b.n
      if (a.v === want) return { at, size: at + a.n, body, end: b.open ? to : body + b.v, ...b }
      if (b.open) return
      at = body + b.v
    }
    return
  }
  const segment = child(0, file.length, 0x18538067)
  const info = segment && child(segment.body, segment.end, 0x1549a966)
  if (!info || info.open || info.end > file.length) return file
  const scaled = child(info.body, info.end, 0x2ad7b1)
  let scale = scaled ? 0 : 1e6
  if (scaled) for (let i = scaled.body; i < scaled.end; i++) scale = scale * 256 + file[i]!
  const value = (ms * 1e6) / scale
  const known = child(info.body, info.end, 0x4489)
  if (known) {
    const copy = file.slice(),
      view = new DataView(copy.buffer)
    if (known.v === 8) view.setFloat64(known.body, value)
    else if (known.v === 4) view.setFloat32(known.body, value)
    return copy
  }
  // A seek table would point at the wrong bytes after an insertion.
  if (child(segment.body, info.at, 0x114d9b74)) return file
  const grow = 11
  const resized = (part: { v: number; n: number }) => {
    const out = new Uint8Array(part.n)
    let v = part.v + grow
    if (v >= 2 ** (7 * part.n) - 1) return
    for (let i = part.n - 1; i >= 0; i--, v = Math.floor(v / 256)) out[i] = v % 256
    out[0]! |= 0x80 >> (part.n - 1)
    return out
  }
  const infoSize = resized(info),
    segmentSize = segment.open ? undefined : resized(segment)
  if (!infoSize || (!segment.open && !segmentSize)) return file
  const out = new Uint8Array(file.length + grow)
  out.set(file.subarray(0, info.end))
  out.set([0x44, 0x89, 0x88], info.end)
  new DataView(out.buffer).setFloat64(info.end + 3, value)
  out.set(file.subarray(info.end), info.end + grow)
  out.set(infoSize, info.size)
  if (segmentSize) out.set(segmentSize, segment.size)
  return out
}

// ------------------------------------------------------------------------- ink

type Ink = CanvasRenderingContext2D
type Art = HTMLImageElement | HTMLCanvasElement
const lilita = '"Lilita One", Georgia, serif'
const rye = 'Rye, Georgia, serif'
const barlow = '"Barlow Condensed", "Arial Narrow", sans-serif'
const metal = [
  '#693815',
  '#e0a251',
  '#fff1b8',
  '#b3621c',
  '#ffe197',
  '#874016',
  '#e59439',
  '#ffedb4',
  '#ca7821',
  '#6b3716',
  '#f9c16b',
]
const turn = Math.PI * 2
const ease = (t: number) => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3

function sheet(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}
function blend(c: Ink, x: number, y: number, w: number, h: number, colors: string[]) {
  const g = c.createLinearGradient(x, y, x + w, y + h)
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color))
  return g
}
function plate(c: Ink, x: number, y: number, w: number, h: number, r: number, fill: Ink['fillStyle']) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fillStyle = fill
  c.fill()
}
// Brass rail with an inked edge on both sides, as on the cabinet.
function brassFrame(c: Ink, x: number, y: number, w: number, h: number, r: number, thick: number) {
  c.save()
  c.shadowColor = '#000b'
  c.shadowBlur = 26
  c.shadowOffsetY = 12
  plate(c, x - thick - 4, y - thick - 4, w + thick * 2 + 8, h + thick * 2 + 8, r + thick + 4, '#140b08')
  c.restore()
  plate(c, x - thick, y - thick, w + thick * 2, h + thick * 2, r + thick, blend(c, x, y, w, h, metal))
  c.lineWidth = 2
  c.strokeStyle = '#ffecb6'
  c.stroke()
  plate(c, x - 5, y - 5, w + 10, h + 10, r + 5, '#4a1f0a')
  plate(c, x - 2, y - 2, w + 4, h + 4, r + 2, '#ffd88a')
}
function rivet(c: Ink, x: number, y: number, r = 6) {
  c.beginPath()
  c.arc(x, y, r, 0, turn)
  const g = c.createRadialGradient(x - r / 3, y - r / 3, 0, x, y, r)
  g.addColorStop(0, '#fff6cf')
  g.addColorStop(0.5, '#d08a35')
  g.addColorStop(1, '#4a1f0a')
  c.fillStyle = g
  c.fill()
  c.lineWidth = 1.5
  c.strokeStyle = '#2b1309'
  c.stroke()
}
function type(
  c: Ink,
  text: string,
  x: number,
  y: number,
  px: number,
  font: string,
  fill: Ink['fillStyle'],
  o: { max?: number; ink?: string; line?: number; align?: CanvasTextAlign; space?: number } = {},
) {
  c.textAlign = o.align ?? 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  if ('letterSpacing' in c) c.letterSpacing = (o.space ?? 0) + 'px'
  const weight = font === barlow ? '700 ' : '400 '
  c.font = weight + px + 'px ' + font
  const wide = c.measureText(text).width
  if (o.max && wide > o.max) c.font = weight + Math.floor((px * o.max) / wide) + 'px ' + font
  if (o.ink) {
    c.lineWidth = o.line ?? 8
    c.strokeStyle = o.ink
    c.strokeText(text, x, y)
  }
  c.fillStyle = fill
  c.fillText(text, x, y)
  if ('letterSpacing' in c) c.letterSpacing = '0px'
}
let dots: HTMLCanvasElement | undefined
function halftone(c: Ink, w: number, h: number, color: string, alpha: number) {
  if (!dots) {
    dots = sheet(8, 8)
    const d = dots.getContext('2d')!
    d.fillStyle = '#000'
    for (const [x, y] of [
      [2, 2],
      [6, 6],
    ] as const) {
      d.beginPath()
      d.arc(x, y, 1.5, 0, turn)
      d.fill()
    }
  }
  const layer = sheet(w, h),
    l = layer.getContext('2d')!
  l.fillStyle = l.createPattern(dots, 'repeat')!
  l.fillRect(0, 0, w, h)
  l.globalCompositeOperation = 'source-in'
  l.fillStyle = color
  l.fillRect(0, 0, w, h)
  c.save()
  c.globalAlpha = alpha
  c.drawImage(layer, 0, 0)
  c.restore()
}
function sunburst(c: Ink, x: number, y: number, reach: number, color: string, angle = 0, rays = 18) {
  c.fillStyle = color
  c.beginPath()
  for (let i = 0; i < rays; i++) {
    const a = angle + (i * turn) / rays
    c.moveTo(x, y)
    c.arc(x, y, reach, a, a + turn / rays / 2)
    c.closePath()
  }
  c.fill()
}
function poster(venue: number | string, w: number, h: number, x: number, y: number) {
  const canvas = sheet(w, h),
    c = canvas.getContext('2d')!,
    { ink, dark, light } = palette(venue)
  const g = c.createRadialGradient(x, y, 0, x, y, h * 0.75)
  g.addColorStop(0, ink)
  g.addColorStop(0.55, dark)
  g.addColorStop(1, '#050b16')
  c.fillStyle = g
  c.fillRect(0, 0, w, h)
  sunburst(c, x, y, h * 1.2, light + '1c')
  halftone(c, w, h, '#020812', 0.5)
  const fade = c.createRadialGradient(x, y, w * 0.3, x, y, h * 0.8)
  fade.addColorStop(0, '#02081200')
  fade.addColorStop(1, '#020812dd')
  c.fillStyle = fade
  c.fillRect(0, 0, w, h)
  return canvas
}
// Only artwork that has loaded and may be read back can go into a video.
function usable(art: Art | null | undefined): Art | undefined {
  if (!art) return
  const wide = 'naturalWidth' in art ? art.complete && art.naturalWidth : art.width
  if (!wide) return
  try {
    const c = sheet(1, 1).getContext('2d')!
    c.drawImage(art, 0, 0, 1, 1)
    c.getImageData(0, 0, 1, 1)
    return art
  } catch {
    return
  }
}
function fit(c: Ink, art: Art, x: number, y: number, w: number, h: number) {
  const aw = 'naturalWidth' in art ? art.naturalWidth : art.width,
    ah = 'naturalHeight' in art ? art.naturalHeight : art.height,
    k = Math.min(w / aw, h / ah)
  c.imageSmoothingQuality = 'high'
  c.drawImage(art, x + (w - aw * k) / 2, y + (h - ah * k) / 2, aw * k, ah * k)
}
function wordmark(c: Ink, logo: Art | undefined, x: number, y: number, w: number, h: number) {
  if (logo) return fit(c, logo, x, y, w, h)
  c.save()
  c.translate(x + w / 2, y + h / 2)
  c.rotate(-0.09)
  for (const [text, dy] of [
    ['PIN', -h * 0.21],
    ['BANDITS', h * 0.2],
  ] as const) {
    type(c, text, 5, dy + 6, h * 0.42, lilita, '#d8392b', { ink: '#0a1324', line: 18, max: w * 0.9 })
    type(c, text, 0, dy, h * 0.42, lilita, '#fff0bd', { max: w * 0.9 })
  }
  c.restore()
}
// The cabinet's ivory number reels.
function reels(c: Ink, text: string, x: number, y: number, max: number, height: number, comma = '#ffcf7d') {
  const cells = [...text]
  const width = (d: string) => (/\d/.test(d) ? 0.68 : 0.3)
  let unit = height
  const total = () => cells.reduce((s, d) => s + unit * width(d) + 5, -5)
  if (total() > max) unit *= max / total()
  let at = x - total() / 2
  for (const d of cells) {
    const w = unit * width(d)
    if (/\d/.test(d)) {
      plate(c, at - 2, y - unit / 2 - 2, w + 4, unit + 4, 9, '#2b1309')
      const drum = blend(c, 0, y - unit / 2, 0, unit, ['#8f764f', '#fff3cf', '#fffbe9', '#f3dcaa', '#7c6240'])
      plate(c, at, y - unit / 2, w, unit, 7, drum)
      type(c, d, at + w / 2, y + unit * 0.03, unit * 0.74, rye, '#201109')
    } else type(c, d, at + w / 2, y + unit * 0.16, unit * 0.7, rye, comma)
    at += w + 5
  }
}
function ribbon(c: Ink, text: string, x: number, y: number, w: number, px: number) {
  const h = px * 1.55
  c.save()
  c.translate(x, y)
  c.shadowColor = '#0009'
  c.shadowOffsetY = 7
  c.fillStyle = '#7d1712'
  for (const s of [-1, 1]) {
    c.beginPath()
    c.moveTo(s * (w / 2 - 34), -h / 2 + 14)
    c.lineTo(s * (w / 2 + 36), -h / 2 + 14)
    c.lineTo(s * (w / 2 + 14), 14)
    c.lineTo(s * (w / 2 + 36), h / 2 + 14)
    c.lineTo(s * (w / 2 - 34), h / 2 + 14)
    c.fill()
  }
  plate(c, -w / 2, -h / 2, w, h, 8, blend(c, 0, -h / 2, 0, h, ['#f05a3e', '#d3301f', '#a81d15']))
  c.shadowColor = 'transparent'
  c.lineWidth = 3
  c.strokeStyle = '#ffcf7d'
  c.strokeRect(-w / 2 + 8, -h / 2 + 7, w - 16, h - 14)
  type(c, text, 0, 3, px, lilita, '#fff0bd', { ink: '#4a0c08', line: 7, max: w - 50 })
  c.restore()
}
// Marquee bulbs walk slowly: each lamp swells and fades once in 1.8 s.
function bulbs(c: Ink, spots: readonly (readonly [number, number])[], ms: number, still: boolean) {
  spots.forEach(([x, y], i) => {
    const lit = still ? 0.8 : 0.55 + 0.45 * Math.cos(turn * (ms / 1800 - i / 6))
    c.beginPath()
    c.arc(x, y, 5.5, 0, turn)
    c.fillStyle = '#5b2a0c'
    c.fill()
    c.globalAlpha = 0.3 + 0.7 * lit
    c.beginPath()
    c.arc(x, y, 4.2, 0, turn)
    c.fillStyle = '#fff3bf'
    c.fill()
    c.globalAlpha = 0.28 * lit
    c.beginPath()
    c.arc(x, y, 10, 0, turn)
    c.fillStyle = '#ffc44d'
    c.fill()
    c.globalAlpha = 1
  })
}

// ------------------------------------------------------------------- the frame

const board = { x: 50, y: 262, w: 620, h: 744 }
const sign = { x: 354, y: 44, w: 326, h: 146 }
const lamps: [number, number][] = []
for (let i = 0; i <= 10; i++) lamps.push([sign.x + 13 + i * 30, sign.y + 13])
for (let i = 1; i < 5; i++) lamps.push([sign.x + sign.w - 13, sign.y + 13 + i * 30])
for (let i = 10; i >= 0; i--) lamps.push([sign.x + 13 + i * 30, sign.y + sign.h - 13])
for (let i = 4; i > 0; i--) lamps.push([sign.x + 13, sign.y + 13 + i * 30])

function stage(o: ClipOptions, logo: Art | undefined) {
  const { width, height } = size
  const canvas = poster(o.venue, width, height, width / 2, 600),
    c = canvas.getContext('2d')!,
    { ink, dark, light } = palette(o.venue)
  wordmark(c, logo, 22, 14, 318, 206)
  brassFrame(c, sign.x, sign.y, sign.w, sign.h, 12, 9)
  plate(c, sign.x, sign.y, sign.w, sign.h, 12, blend(c, 0, sign.y, 0, sign.h, [ink, dark]))
  type(c, "TONIGHT'S JOB", sign.x + sign.w / 2, sign.y + 46, 25, barlow, light, { space: 5 })
  type(c, place(o.venue), sign.x + sign.w / 2, sign.y + 90, 42, rye, '#fff0bd', {
    max: sign.w - 62,
    ink: '#050b16',
    line: 6,
  })
  brassFrame(c, board.x, board.y, board.w, board.h, 30, 24)
  for (const x of [board.x - 13, board.x + board.w + 13])
    for (const y of [0.12, 0.5, 0.88]) rivet(c, x, board.y + board.h * y)
  for (const y of [board.y - 13, board.y + board.h + 13])
    for (const x of [0.2, 0.5, 0.8]) rivet(c, board.x + board.w * x, y)
  plate(c, board.x, board.y, board.w, board.h, 30, dark)
  // The score plate hangs under the vault.
  brassFrame(c, 74, 1084, 572, 152, 18, 9)
  plate(c, 74, 1084, 572, 152, 18, blend(c, 0, 1084, 0, 152, ['#155162', '#092c3f', '#061b2b']))
  type(c, o.title.toUpperCase(), 360, 1112, 34, barlow, '#ffcf7d', { max: 520, space: 3 })
  reels(c, points(o.score), 360, 1182, 500, 84)
  return canvas
}

function finale(o: ClipOptions, logo: Art | undefined, bandit: Art | undefined) {
  const { width, height } = size
  const canvas = poster(o.venue, width, height, width / 2, 470),
    c = canvas.getContext('2d')!
  sunburst(c, 360, 470, 1100, palette(o.venue).light + '14', 0.09)
  wordmark(c, logo, 70, 70, 580, 370)
  type(c, place(o.venue), 360, 486, 44, rye, '#fff0bd', { ink: '#050b16', line: 9, max: 600 })
  brassFrame(c, 60, 556, 600, 236, 24, 14)
  plate(c, 60, 556, 600, 236, 24, blend(c, 0, 556, 0, 236, ['#155162', '#092c3f', '#061b2b']))
  type(c, o.title.toUpperCase(), 360, 600, 42, barlow, '#ffcf7d', { max: 530, space: 4 })
  reels(c, points(o.score), 360, 704, 530, 122)
  if (bandit) fit(c, bandit, 150, 822, 420, 250)
  return canvas
}

// The page's own artwork, already decoded. Looking it up keeps a second copy
// of each picture out of the portable file.
const onPage = (selector: string) => document.querySelector<HTMLImageElement>(selector)

// ------------------------------------------------------------------- recording

export function canRecord() {
  return (
    typeof MediaRecorder !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    'captureStream' in HTMLCanvasElement.prototype &&
    !!pickFormat(false, (t) => MediaRecorder.isTypeSupported(t))
  )
}

export function record(o: ClipOptions): Recording {
  if (!canRecord()) throw Error('This browser cannot record video')
  const still = o.reduced ?? matchMedia('(prefers-reduced-motion: reduce)').matches
  const canvas = sheet(size.width, size.height),
    c = canvas.getContext('2d', { alpha: false })!
  const logo = usable(o.logo ?? onPage('img.brand')),
    bandit = usable(o.bandit ?? onPage('img.bandit'))
  let back = stage(o, logo),
    last = finale(o, logo, bandit)
  // Lettering is normally loaded by now. If not, repaint the plates once it is.
  void Promise.all(
    ['400 40px Rye', '400 40px "Lilita One"', '700 40px "Barlow Condensed"'].map((f) =>
      document.fonts.load(f),
    ),
  )
    .then(() => {
      back = stage(o, logo)
      last = finale(o, logo, bandit)
      if (!ending) c.drawImage(back, 0, 0)
    })
    .catch(() => {})

  const began = performance.now()
  let ending = 0,
    drawn = -1e3,
    over = false
  const marquee = (now: number) => {
    c.drawImage(back, sign.x, sign.y, sign.w, sign.h, sign.x, sign.y, sign.w, sign.h)
    bulbs(c, lamps, now - began, still)
  }
  const outro = (now: number) => {
    const t = now - ending,
      reach = 900
    // Iris in to black, then the calling card opens out of it.
    if (t < 420 && !still) {
      const r = reach * (1 - ease(t / 400))
      c.fillStyle = '#04070d'
      c.beginPath()
      c.rect(0, 0, size.width, size.height)
      c.arc(360, 634, r, 0, turn, true)
      c.fill()
      return
    }
    const s = still ? 1e4 : t - 420
    c.fillStyle = '#04070d'
    c.fillRect(0, 0, size.width, size.height)
    c.save()
    c.beginPath()
    c.arc(360, 640, Math.max(1, reach * ease(s / 420)), 0, turn)
    c.clip()
    c.drawImage(last, 0, 0)
    c.restore()
    const pop = ease((s - 300) / 260)
    if (pop > 0) {
      c.save()
      c.translate(360, 1146)
      c.rotate(-0.035)
      c.scale(1 + 0.5 * (1 - pop), 1 + 0.5 * (1 - pop))
      c.globalAlpha = pop
      ribbon(c, 'Your move.', 0, 0, 470, 72)
      c.restore()
    }
  }
  c.drawImage(back, 0, 0)

  const video = canvas.captureStream(timing.fps)
  // Cloned tracks can be stopped here without silencing the game.
  const voices = (o.audio?.getAudioTracks() ?? [])
    .filter((t) => t.readyState === 'live')
    .map((t) => t.clone())
  const tracks = [...video.getVideoTracks(), ...voices]
  const release = () => {
    clearInterval(timer)
    tracks.forEach((t) => t.stop())
  }
  const open = (list: MediaStreamTrack[], sound: boolean) => {
    const mimeType = pickFormat(sound, (t) => MediaRecorder.isTypeSupported(t))
    const made = new MediaRecorder(new MediaStream(list), {
      mimeType,
      videoBitsPerSecond: 5_000_000,
      audioBitsPerSecond: 128_000,
    })
    made.start(1000)
    return made
  }
  let timer: ReturnType<typeof setInterval> | undefined
  let recorder: MediaRecorder
  try {
    try {
      recorder = open(tracks, voices.length > 0)
    } catch (error) {
      if (!voices.length) throw error
      recorder = open(video.getVideoTracks(), false) // a silent clip beats none
    }
  } catch (error) {
    release()
    throw error
  }
  const parts: Blob[] = []
  let accept: (clip: Clip) => void, refuse: (error: unknown) => void
  const done = new Promise<Clip>((yes, no) => {
    accept = yes
    refuse = no
  })
  done.catch(() => {}) // a cancelled clip nobody awaited is not an error
  const quit = (error: unknown) => {
    if (over) return
    over = true
    release()
    if (recorder.state !== 'inactive') recorder.stop()
    refuse(error)
  }
  recorder.ondataavailable = (e) => {
    if (e.data.size) parts.push(e.data)
  }
  recorder.onerror = () => quit(Error('Recording failed'))
  recorder.onstop = async () => {
    if (over) return
    over = true
    release()
    const kind = (recorder.mimeType || parts[0]?.type || 'video/webm').split(';')[0]!
    let blob = new Blob(parts, { type: kind })
    if (!blob.size) return refuse(Error('Recording was empty'))
    try {
      if (kind === 'video/webm') {
        const bytes = withDuration(new Uint8Array(await blob.arrayBuffer()), ended - began)
        blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: kind })
      }
    } catch {
      // The untouched recording still plays.
    }
    accept({ blob, name: clipName(o.venue, o.score, kind), type: kind })
  }
  let ended = began
  const finish = () => {
    if (!ending && !over) ending = performance.now()
  }
  timer = setInterval(() => {
    const now = performance.now()
    if (!ending) {
      if (now - began >= timing.body) finish()
      else if (now - drawn > 60) marquee(now)
      return
    }
    if (now - ending < timing.end) return outro(now)
    clearInterval(timer)
    ended = now
    if (recorder.state !== 'inactive') recorder.stop()
  }, 1000 / timing.fps)

  return {
    // Must run right after the board renders, while its pixels are still there.
    frame() {
      const now = performance.now()
      if (ending || over || now - drawn < 27) return
      drawn = now
      const { width, height } = o.canvas
      if (!width || !height) return
      const k = Math.min(board.w / width, board.h / height),
        w = width * k,
        h = height * k
      c.save()
      c.beginPath()
      c.roundRect(board.x, board.y, board.w, board.h, 28)
      c.clip()
      c.fillStyle = palette(o.venue).dark
      c.fillRect(board.x, board.y, board.w, board.h)
      c.drawImage(o.canvas, board.x + (board.w - w) / 2, board.y + (board.h - h) / 2, w, h)
      c.restore()
      marquee(now)
    },
    stop() {
      finish()
      return done
    },
    cancel() {
      quit(new DOMException('Recording cancelled', 'AbortError'))
    },
  }
}

// --------------------------------------------------------------- the play card

/** An animated heist receipt for bonus plays that happen away from the board. */
export function playCard(o: CardOptions): PlayCard {
  const still = o.reduced ?? matchMedia('(prefers-reduced-motion: reduce)').matches
  const canvas = sheet(600, 720),
    c = canvas.getContext('2d', { alpha: false })!,
    { light, accent } = palette(o.venue)
  const lines = o.lines.slice(0, 7)
  const step = lines.length > 5 ? 330 : 430
  const listed = 700 + lines.length * step,
    counted = listed + 900,
    duration = counted + 1100
  const back = poster(o.venue, 600, 720, 300, 330)
  const paper = { x: 88, w: 424, h: 590 }
  const row = Math.min(54, 300 / Math.max(1, lines.length))

  function receipt() {
    const page = sheet(paper.w, paper.h),
      p = page.getContext('2d')!
    p.beginPath()
    p.moveTo(0, 0)
    p.lineTo(paper.w, 0)
    p.lineTo(paper.w, paper.h - 14)
    for (let x = paper.w, i = 0; x > 0; x -= 21.2, i++) p.lineTo(x - 21.2, paper.h - (i % 2 ? 14 : 0))
    p.closePath()
    p.fillStyle = blend(p, 0, 0, paper.w, 0, ['#e9d3a0', '#fff3d2', '#fff6dc', '#ecd8a8'])
    p.fill()
    p.clip()
    halftone(p, paper.w, paper.h, '#b98a45', 0.13)
    type(p, 'PIN BANDITS', paper.w / 2, 54, 30, rye, '#2a1710')
    type(p, place(o.venue).toUpperCase(), paper.w / 2, 88, 22, barlow, '#8b3a1f', { space: 4, max: 360 })
    p.fillStyle = '#2a1710'
    p.fillRect(30, 108, paper.w - 60, 3)
    p.fillRect(30, 114, paper.w - 60, 1.5)
    type(p, o.title, paper.w / 2, 145, 40, lilita, '#c22a1c', { max: paper.w - 60 })
    p.setLineDash([4, 7])
    p.strokeStyle = '#2a1710'
    p.lineWidth = 2
    p.beginPath()
    p.moveTo(30, 484)
    p.lineTo(paper.w - 30, 484)
    p.stroke()
    return page
  }
  let page = receipt()
  void Promise.all(
    ['400 40px Rye', '400 40px "Lilita One"', '700 40px "Barlow Condensed"'].map((f) =>
      document.fonts.load(f),
    ),
  )
    .then(() => (page = receipt()))
    .catch(() => {})

  function draw(ms: number) {
    const t = still ? duration : Math.max(0, ms)
    c.drawImage(back, 0, 0)
    sunburst(c, 300, 330, 700, light + '16', still ? 0 : t / 9000)
    // The ledger feeds out of a brass slot in small tugs, one per line.
    const fed = Math.min(1, t / 600) * 0.42 + 0.58 * ease((t - 500) / (listed - 300))
    const tug = still || t > listed ? 0 : Math.sin(t / 24) * 0.8
    const top = 74 - paper.h * (1 - fed)
    c.save()
    c.beginPath()
    c.rect(0, 74, 600, 646)
    c.clip()
    c.shadowColor = '#000a'
    c.shadowBlur = 22
    c.shadowOffsetY = 10
    c.drawImage(page, paper.x + tug, top)
    c.shadowColor = 'transparent'
    lines.forEach((line, i) => {
      const age = t - 640 - i * step
      if (age < 0) return
      const y = top + 196 + i * row,
        [label, value] = typeof line === 'string' ? [line, ''] : line
      const amount = typeof value === 'number' ? points(value) : value
      const hit = 1 + 0.16 * (1 - ease(age / 160))
      c.save()
      c.globalAlpha = Math.min(1, age / 90 + 0.2)
      if (amount) {
        type(c, label, paper.x + 34, y, 31, barlow, '#2a1710', { align: 'left', max: 226 })
        c.translate(paper.x + paper.w - 34, y)
        c.scale(hit, hit)
        type(c, amount, 0, 0, 30, rye, '#8b2415', { align: 'right', max: 128 })
      } else type(c, label, paper.x + paper.w / 2, y, 31, barlow, '#2a1710', { max: paper.w - 68 })
      c.restore()
    })
    const counting = ease((t - listed) / 850)
    if (t >= listed) reels(c, points(o.score * counting), 300, top + 536, 350, 72, '#2a1710')
    c.restore()
    // The slot, drawn last so the paper comes from behind it.
    brassFrame(c, 58, 40, 484, 30, 10, 9)
    plate(c, 58, 40, 484, 30, 8, '#0b0604')
    plate(c, 70, 56, 460, 9, 4, '#000')
    rivet(c, 54, 55, 7)
    rivet(c, 546, 55, 7)
    // Coins hop out as the total lands. They fall once and are gone.
    const burst = (t - counted + 250) / 1000
    if (!still && !o.plain && burst > 0 && burst < 1.3)
      for (let i = 0; i < 18; i++) {
        const a = (i * 2.399) % turn,
          speed = 210 + ((i * 97) % 170)
        const x = 300 + Math.cos(a) * speed * burst,
          y = 560 - (300 + ((i * 53) % 260)) * burst + 720 * burst * burst
        c.save()
        c.translate(x, y)
        c.scale(Math.max(0.12, Math.abs(Math.cos(burst * 5 + i))), 1)
        rivet(c, 0, 0, 13)
        c.fillStyle = accent
        c.fillRect(-2, -6, 4, 12)
        c.restore()
      }
  }
  draw(0)

  let handle: ReturnType<typeof setInterval> | undefined, settle: (() => void) | undefined
  const cancel = () => {
    clearInterval(handle)
    handle = undefined
    settle?.()
    settle = undefined
  }
  return {
    canvas,
    duration,
    draw,
    cancel,
    play(onFrame) {
      cancel()
      return new Promise((resolve) => {
        settle = resolve
        const began = performance.now()
        const tick = () => {
          const ms = performance.now() - began
          draw(ms)
          onFrame?.()
          if (ms >= duration) cancel()
        }
        handle = setInterval(tick, 1000 / timing.fps)
        tick()
      })
    },
  }
}

// --------------------------------------------------------------------- sharing

export function saveClip(clip: Clip) {
  const url = URL.createObjectURL(clip.blob),
    link = document.createElement('a')
  link.href = url
  link.download = clip.name
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
  // Safari reads the file after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Call straight from a tap: phones only open the share sheet for a gesture. */
export async function shareClip(clip: Clip, text: string): Promise<'shared' | 'saved' | 'cancelled'> {
  try {
    const files = [new File([clip.blob], clip.name, { type: clip.type })]
    if (navigator.canShare?.({ files })) {
      await navigator.share({ files, text, title: 'Pin Bandits' })
      return 'shared'
    }
  } catch (error) {
    if ((error as DOMException)?.name === 'AbortError') return 'cancelled'
  }
  saveClip(clip)
  return 'saved'
}
