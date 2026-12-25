// Every effect is painted onto a tape of plain samples, so the exact mix that
// ships can be measured in tests as well as heard in the browser.
//
// heist.mp3 is the original 32 s loop (D minor, 120 bpm) wrapped with 0.2 s of
// its own tail in front and 0.3 s of its own head behind. Any 32 s window then
// loops seamlessly, however much padding a browser leaves on a decoded MP3.
//   concat(loop[31.8..32], loop, loop[0..0.3]) -> lame 96 kb/s
// foley.mp3 is the original 8 s effects reel cut down to its seven usable
// sounds. The 1 kHz test beep that sat at 2.00-2.50 s is gone.

export const loop = { start: 0.1, length: 32 }

// Seconds inside foley.mp3. Each cut keeps 10 ms of air before its first hit.
export const slices = {
  coin: [0, 0.19], // two brass coins, reel 0.015
  knock: [0.26, 0.18], // double wood knock, reel 1.225
  thump: [0.5, 0.31], // heavy latch, reel 2.957
  ratchet: [0.87, 0.55], // 155 Hz toothed wheel, reel 3.987
  clink: [1.47, 0.19], // loose change, reel 4.985
  rubble: [1.72, 1.02], // low blast with debris, reel 5.955
  chime: [2.8, 0.27], // coin on brass, reel 6.984
} as const
export type Slice = keyof typeof slices
export interface Foley {
  data: Float32Array
  rate: number
  shift: number
}
const firstHit = 0.0124
// MP3 decoders disagree about encoder delay, so find the first coin and measure.
export function align(data: Float32Array, rate: number): Foley {
  const end = Math.min(data.length, Math.round(rate * 0.15))
  let at = 0
  while (at < end && Math.abs(data[at]!) < 0.02) at++
  return { data, rate, shift: at < end ? at / rate - firstHit : 0 }
}

type Partial = readonly [ratio: number, gain: number, decay: number]
const wood: Partial[] = [
  [1, 1, 1],
  [2.42, 0.45, 0.5],
  [3.9, 0.16, 0.3],
]
const brass: Partial[] = [
  [1, 1, 1],
  [1.51, 0.5, 0.8],
  [2.13, 0.42, 0.55],
  [2.97, 0.2, 0.35],
]
const celesta: Partial[] = [
  [1, 1, 1],
  [2, 0.18, 0.6],
  [4, 0.13, 0.22],
]
const bell: Partial[] = [
  [0.5, 0.35, 1.3],
  [1, 1, 1],
  [1.2, 0.38, 0.8],
  [2, 0.4, 0.55],
  [2.74, 0.18, 0.35],
]
const organ: Partial[] = [
  [1, 1, 1],
  [2, 0.3, 1],
  [3, 0.12, 1],
]
const horn: Partial[] = [1, 2, 3, 4, 5, 6].map((n) => [n, 1 / n ** 0.8, 1])

export const note = (semitones: number) => 293.665 * 2 ** (semitones / 12) // from D4
const cutoff = 5000

export class Tape {
  readonly out: Float32Array
  #seed = 0x9e3779b9
  constructor(
    readonly rate: number,
    seconds: number,
    readonly foley?: Foley,
  ) {
    this.out = new Float32Array(Math.ceil(rate * seconds))
  }
  random() {
    let x = this.#seed
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    this.#seed = x
    return (x >>> 0) / 2 ** 32
  }
  #each(at: number, dur: number, paint: (t: number, index: number) => number) {
    const from = Math.round(at * this.rate),
      count = Math.min(this.out.length - from, Math.round(dur * this.rate))
    for (let i = 0; i < count; i++) {
      const t = i / this.rate
      this.out[from + i]! += paint(t, i) * Math.min(1, (dur - t) / 0.012)
    }
  }
  tone(o: {
    at?: number
    dur: number
    from: number
    to?: number
    gain?: number
    attack?: number
    tau?: number
    partials?: readonly Partial[]
    vibrato?: readonly [hz: number, depth: number]
    tremolo?: readonly [hz: number, depth: number]
  }) {
    const { dur, from, to = from, gain = 1, attack = 0.002, tau = 1e3, vibrato, tremolo } = o
    const partials = (o.partials ?? [[1, 1, 1] as const]).filter(
      ([r]) => r * Math.max(from, to) < cutoff * 1.1,
    )
    const step = (2 * Math.PI) / this.rate,
      glide = (to / from) ** (1 / (dur * this.rate))
    const amps = partials.map(([, a]) => a * gain),
      fades = partials.map(([, , d]) => Math.exp(-1 / (tau * d * this.rate)))
    let phase = 0,
      f = from,
      bend = 1,
      dip = 1
    this.#each(o.at ?? 0, dur, (t, i) => {
      if (i % 32 === 0) {
        if (vibrato) bend = 1 + vibrato[1] * Math.sin(2 * Math.PI * vibrato[0] * t)
        if (tremolo) dip = 1 - tremolo[1] * (0.5 + 0.5 * Math.cos(2 * Math.PI * tremolo[0] * t))
      }
      f *= glide
      phase += f * bend * step
      let v = 0
      for (let p = 0; p < amps.length; p++) {
        if (amps[p]! < 1e-4) continue
        v += amps[p]! * Math.sin(phase * partials[p]![0])
        amps[p]! *= fades[p]!
      }
      return v * dip * Math.min(1, t / attack)
    })
    return this
  }
  // Band-passed noise whose centre can sweep: air, sizzle, dust and drum skin.
  noise(o: {
    at?: number
    dur: number
    from: number
    to?: number
    q?: number
    gain?: number
    attack?: number
    tau?: number
  }) {
    const { dur, from, to = from, q = 1, gain = 1, attack = 0.002, tau = 1e3 } = o
    let low = 0,
      band = 0
    this.#each(o.at ?? 0, dur, (t) => {
      const f = 2 * Math.sin((Math.PI * from * (to / from) ** (t / dur)) / this.rate)
      const high = this.random() * 2 - 1 - low - band / q
      band += f * high
      low += f * band
      return band * gain * Math.min(1, t / attack) * Math.exp(-t / tau)
    })
    return this
  }
  // Muted trumpet: harmonics open with the breath, then close again. The whole
  // harmonic series r^n sin(n x) has a closed form, so a band is cheap to play.
  brass(at: number, dur: number, f: number, gain = 1, wah = 0) {
    let phase = 0,
      r = 0,
      swell = 0,
      bend = 1
    this.#each(at, dur, (t, i) => {
      if (i % 32 === 0) {
        const breath = Math.min(1, (t + 0.001) / 0.035) * Math.min(1, (dur - t) / 0.07)
        const open = breath * (wah ? 0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, t / wah)) : 1)
        bend = 1 - 0.03 * Math.exp(-t / 0.02) + 0.005 * Math.sin(35 * t) * Math.min(1, t / 0.3)
        r = Math.exp(-0.42 / (open + 0.12))
        swell = breath * gain * (0.75 + 0.25 * Math.exp(-t / 0.12)) * 2.2
      }
      phase += (2 * Math.PI * f * bend) / this.rate
      return (swell * r * Math.sin(phase)) / (1 - 2 * r * Math.cos(phase) + r * r)
    })
    return this
  }
  slice(name: Slice, at = 0, gain = 1, speed = 1) {
    if (!this.foley) return this
    const { data, rate, shift } = this.foley
    const [from, length] = slices[name]
    const start = (from + shift) * rate
    this.#each(at, length / speed, (t) => {
      const p = start + t * speed * rate,
        i = Math.floor(p)
      const a = data[i] ?? 0
      return (a + ((data[i + 1] ?? 0) - a) * (p - i)) * gain * 5
    })
    return this
  }
  knock(at: number, f: number, gain = 1, tau = 0.03) {
    this.tone({ at, dur: tau * 6, from: f * 1.06, to: f, gain, tau, partials: wood, attack: 0.001 })
    return this.noise({ at, dur: 0.02, from: f * 3, gain: gain * 0.5, tau: 0.005 })
  }
  chime(at: number, semitones: number, gain = 1, tau = 0.22) {
    return this.tone({ at, dur: tau * 5, from: note(semitones), gain, tau, partials: celesta })
  }
}

// Second-order section, run in place.
function biquad(x: Float32Array, b0: number, b1: number, b2: number, a1: number, a2: number) {
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0
  for (let i = 0; i < x.length; i++) {
    const v = x[i]!,
      y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2
    x2 = x1
    x1 = v
    y2 = y1
    y1 = x[i] = y
  }
}
function pass(x: Float32Array, rate: number, f: number, q: number, high = false) {
  const w = (2 * Math.PI * f) / rate,
    c = Math.cos(w),
    alpha = Math.sin(w) / (2 * q),
    a0 = 1 + alpha,
    b = (high ? 1 + c : 1 - c) / a0
  biquad(x, b / 2, high ? -b : b, b / 2, (-2 * c) / a0, (1 - alpha) / a0)
}
// Loudest 100 ms, K-weighted like a broadcast meter, in dB.
export function loudness(data: Float32Array, rate: number) {
  const x = data.slice()
  const w = (2 * Math.PI * 1500) / rate,
    c = Math.cos(w),
    s = Math.sin(w) * Math.SQRT1_2,
    A = 10 ** (4 / 40),
    r = 2 * Math.sqrt(A) * s,
    a0 = A + 1 - (A - 1) * c + r
  biquad(
    x,
    (A * (A + 1 + (A - 1) * c + r)) / a0,
    (-2 * A * (A - 1 + (A + 1) * c)) / a0,
    (A * (A + 1 + (A - 1) * c - r)) / a0,
    (2 * (A - 1 - (A + 1) * c)) / a0,
    (A + 1 - (A - 1) * c - r) / a0,
  )
  pass(x, rate, 38, 0.5, true)
  const size = Math.round(rate * 0.1)
  let sum = 0,
    top = 0
  for (let i = 0; i < x.length; i++) {
    sum += x[i]! ** 2
    if (i >= size) sum -= x[i - size]! ** 2
    top = Math.max(top, sum)
  }
  return 10 * Math.log10(top / size + 1e-12)
}
export const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)

export interface Cue {
  length: number
  level: number // target loudness in dB
  gap: number // seconds before the same cue may sound again
  voices: number
  rank: 0 | 1 | 2 // who survives when the mix is full
  wobble?: number // cosmetic pitch variation
  duck?: readonly [depth: number, hold: number] // music dips under this cue
  paint: (t: Tape) => unknown
}
const quiet = { level: -28, rank: 0, wobble: 0.05 } as const
const solid = { level: -22, rank: 1, voices: 3, gap: 0.05, wobble: 0.025 } as const
const long = { level: -24, rank: 1, voices: 1, gap: 0.35 } as const
const big = { level: -16.5, rank: 2, voices: 2, gap: 0.12 } as const

const sub = (t: Tape, at: number, from: number, to: number, dur: number, gain: number) =>
  t.tone({
    at,
    dur,
    from,
    to,
    gain,
    tau: dur / 3,
    partials: [
      [1, 1, 1],
      [2, 0.35, 0.6],
      [3, 0.16, 0.4],
    ],
  })
// A flivver engine: one soft thud per cylinder.
function putter(t: Tape, dur: number, slow: number, fast: number, gain: number) {
  for (let at = 0, i = 0; at < dur - 0.06; i++) {
    const p = at / dur,
      swell = Math.min(1, at / 0.08 + 0.3) * Math.min(1, (dur - at) / 0.25)
    const f = 88 + p * (fast - slow) * 2.4 + (i % 4 === 0 ? 14 : 0)
    t.tone({ at, dur: 0.06, from: f * 1.5, to: f, gain: gain * swell, tau: 0.022, partials: horn })
    t.noise({ at, dur: 0.05, from: 420 + p * 260, gain: gain * swell * 0.7, tau: 0.014 })
    at += 1 / (slow + (fast - slow) * p)
  }
}

export const cues = {
  click: {
    ...quiet,
    length: 0.12,
    gap: 0.03,
    voices: 2,
    paint: (t) => t.knock(0, 620, 0.8, 0.012).slice('knock', 0, 0.5, 1.5),
  },
  tick: {
    ...quiet,
    length: 0.08,
    gap: 0.03,
    voices: 3,
    paint: (t) => t.knock(0, 780, 1, 0.009).noise({ dur: 0.02, from: 2100, gain: 0.5, tau: 0.004 }),
  },
  peg: {
    ...quiet,
    level: -29,
    length: 0.16,
    gap: 0.034,
    voices: 5,
    wobble: 0.09,
    paint: (t) =>
      t
        .tone({ dur: 0.15, from: 1175, gain: 0.7, tau: 0.028, partials: brass, attack: 0.001 })
        .knock(0, 430, 0.6, 0.012),
  },
  launch: {
    ...solid,
    length: 0.42,
    paint: (t) =>
      t
        .slice('thump', 0, 0.35, 1.25)
        .tone({ dur: 0.3, from: 165, to: 390, gain: 0.5, tau: 0.11, partials: organ, vibrato: [27, 0.05] })
        .noise({ at: 0.02, dur: 0.34, from: 380, to: 1500, gain: 0.55, attack: 0.07, tau: 0.13 }),
  },
  // Successive tags climb the D minor pentatonic, so a good drop plays a tune.
  tag: {
    ...solid,
    length: 0.62,
    wobble: 0,
    voices: 5,
    paint: (t) => t.chime(0, 12, 0.8, 0.15).chime(0.012, 0, 0.35, 0.12).slice('chime', 0, 0.9, 0.92),
  },
  cup: {
    ...solid,
    length: 0.6,
    voices: 5,
    paint: (t) => {
      sub(t, 0, 180, 73.4, 0.3, 0.55)
      t.slice('thump', 0, 0.45).slice('clink', 0.05, 0.9, 0.85).slice('coin', 0.17, 0.5, 0.9)
      t.knock(0.0, 210, 0.7, 0.04)
    },
  },
  gate: {
    ...solid,
    length: 0.4,
    paint: (t) =>
      t
        .slice('knock', 0, 0.6, 0.7)
        .tone({ at: 0.01, dur: 0.34, from: 440, gain: 0.5, tau: 0.075, partials: brass })
        .knock(0.0, 175, 0.7, 0.04),
  },
  nudge: {
    ...solid,
    length: 0.42,
    gap: 0.15,
    paint: (t) => {
      sub(t, 0, 150, 73.4, 0.28, 0.65)
      t.slice('thump', 0, 0.6, 0.85).knock(0.0, 160, 0.9, 0.05).slice('clink', 0.07, 0.5, 0.8)
      t.knock(0.13, 240, 0.35, 0.03)
    },
  },
  split: {
    ...solid,
    length: 0.6,
    paint: (t) =>
      t
        .slice('coin', 0, 0.9, 0.9)
        .chime(0, 7, 0.6, 0.12)
        .chime(0.075, 12, 0.6, 0.14)
        .slice('clink', 0.075, 0.6),
  },
  chip: {
    ...solid,
    length: 0.42,
    paint: (t) => {
      for (const [at, f, g] of [
        [0, 1050, 1],
        [0.055, 1240, 0.8],
        [0.1, 1120, 0.65],
        [0.135, 1310, 0.5],
      ] as const)
        t.knock(at, f, g, 0.014).noise({ at, dur: 0.04, from: 2300, q: 2, gain: g * 0.6, tau: 0.008 })
      t.chime(0.14, 12, 0.3, 0.09)
    },
  },
  blast: {
    ...big,
    level: -18,
    length: 0.75,
    duck: [0.6, 0.12],
    paint: (t) => {
      sub(t, 0, 185, 50, 0.5, 0.95)
      t.slice('rubble', 0, 1.2, 1.25)
        .noise({ dur: 0.45, from: 1500, to: 300, gain: 3, tau: 0.1 })
        .knock(0, 330, 1, 0.05)
    },
  },
  cannon: {
    ...big,
    level: -18,
    length: 0.85,
    duck: [0.6, 0.12],
    paint: (t) => {
      sub(t, 0, 210, 52, 0.4, 1.4)
      t.slice('thump', 0, 0.7, 0.8)
        .noise({ dur: 0.25, from: 900, to: 400, gain: 3, tau: 0.06 })
        .knock(0, 310, 1, 0.05)
      t.noise({ at: 0.09, dur: 0.6, from: 1700, to: 420, q: 2.5, gain: 0.6, attack: 0.08, tau: 0.22 })
    },
  },
  // A theremin, the period's own flying saucer.
  portal: {
    ...solid,
    length: 0.85,
    voices: 2,
    paint: (t) =>
      t
        .tone({
          dur: 0.8,
          from: note(-5),
          to: note(12),
          attack: 0.07,
          tau: 0.42,
          partials: organ,
          vibrato: [6.5, 0.035],
        })
        .tone({
          at: 0.05,
          dur: 0.75,
          from: note(-5) * 1.01,
          to: note(7),
          gain: 0.4,
          attack: 0.1,
          tau: 0.35,
          vibrato: [5.1, 0.03],
        })
        .noise({ dur: 0.7, from: 500, to: 1800, q: 5, gain: 0.25, attack: 0.15, tau: 0.3 }),
  },
  vortex: {
    ...solid,
    length: 0.95,
    voices: 2,
    paint: (t) =>
      t
        .tone({
          dur: 0.9,
          from: note(7),
          to: note(-7),
          attack: 0.05,
          tau: 0.5,
          partials: organ,
          vibrato: [8, 0.045],
          tremolo: [9, 0.6],
        })
        .noise({ dur: 0.9, from: 1500, to: 240, q: 3, gain: 0.7, attack: 0.1, tau: 0.45 }),
  },
  spin: {
    ...long,
    length: 0.9,
    paint: (t) => {
      t.slice('thump', 0, 0.5, 1.1).knock(0, 190, 0.9, 0.04).slice('ratchet', 0.1, 0.22, 0.8)
      for (let i = 0, at = 0.08; at < 0.8; i++, at += Math.max(0.034, 0.085 - i * 0.006))
        t.knock(at, 520 + (i % 3) * 45, 0.5 * Math.min(1, (0.88 - at) * 3), 0.01)
    },
  },
  stop: {
    ...solid,
    length: 0.3,
    paint: (t) => {
      sub(t, 0, 120, 73.4, 0.16, 0.8)
      t.slice('knock', 0, 0.7, 0.8)
        .knock(0, 260, 0.9, 0.03)
        .tone({ dur: 0.2, from: 587, gain: 0.25, tau: 0.04, partials: brass })
    },
  },
  win: {
    ...big,
    level: -19,
    length: 1.25,
    gap: 0.3,
    voices: 1,
    duck: [0.45, 0.45],
    paint: (t) => {
      ;[0, 3, 7, 12, 15].forEach((n, i) =>
        t.chime(i * 0.075, n, 0.8, 0.24).chime(i * 0.075, n - 12, 0.3, 0.2),
      )
      t.slice('coin', 0.02, 0.6)
        .slice('clink', 0.2, 0.7)
        .slice('chime', 0.36, 0.8)
        .slice('coin', 0.5, 0.45, 0.9)
    },
  },
  cascade: {
    ...solid,
    length: 0.7,
    voices: 2,
    paint: (t) => {
      ;[12, 10, 7, 5, 3, 0].forEach((n, i) => t.knock(i * 0.058, note(n), 0.8 - i * 0.05, 0.035))
      t.slice('clink', 0.1, 0.4, 0.9).slice('thump', 0.33, 0.35)
    },
  },
  wild: {
    ...big,
    level: -19,
    length: 0.75,
    gap: 0.25,
    voices: 1,
    duck: [0.55, 0.25],
    paint: (t) => {
      for (const [n, g] of [
        [-5, 0.8],
        [0, 1],
        [3, 0.8],
        [9, 0.7],
      ] as const)
        t.brass(0.01, 0.62, note(n), g, 0.42)
      t.slice('coin', 0, 0.8)
    },
  },
  fuse: {
    ...long,
    level: -28,
    length: 1.1,
    paint: (t) => {
      t.noise({ dur: 1.1, from: 2000, to: 2700, q: 1.4, gain: 0.45, attack: 0.05 })
      for (let i = 0; i < 26; i++)
        t.noise({
          at: 0.03 + t.random() * 0.98,
          dur: 0.03,
          from: 1100 + t.random() * 1500,
          q: 2,
          gain: 0.7 + t.random(),
          tau: 0.006,
        })
    },
  },
  boom: {
    ...big,
    level: -15,
    length: 1.7,
    gap: 0.25,
    duck: [0.25, 0.7],
    paint: (t) => {
      sub(t, 0, 190, 40, 1.2, 1.05)
      t.slice('rubble', 0, 1.6, 0.8).slice('thump', 0, 0.8, 0.7)
      t.noise({ dur: 1.2, from: 1800, to: 240, gain: 4.2, tau: 0.27 }).knock(0, 290, 1.1, 0.07)
      for (let i = 0; i < 9; i++)
        t.knock(0.35 + i * 0.1 + t.random() * 0.06, 180 + t.random() * 320, 0.4 - i * 0.035, 0.025)
    },
  },
  open: {
    ...solid,
    level: -20,
    length: 1.15,
    gap: 0.3,
    voices: 1,
    paint: (t) => {
      sub(t, 0, 110, 55, 0.4, 0.9)
      t.slice('thump', 0, 0.8, 0.8).slice('knock', 0.12, 0.6, 0.65)
      t.tone({
        at: 0.2,
        dur: 0.75,
        from: 88,
        to: 124,
        gain: 0.35,
        attack: 0.15,
        tau: 0.6,
        partials: horn,
        vibrato: [11, 0.05],
        tremolo: [17, 0.7],
      })
      t.noise({ at: 0.18, dur: 0.9, from: 260, to: 900, gain: 0.5, attack: 0.25, tau: 0.4 })
    },
  },
  lock: {
    ...solid,
    length: 0.45,
    paint: (t) => {
      t.slice('knock', 0, 0.8, 0.85).knock(0, 230, 0.8, 0.03)
      t.slice('thump', 0.11, 0.5, 1.1).tone({
        at: 0.115,
        dur: 0.3,
        from: 392,
        gain: 0.45,
        tau: 0.06,
        partials: brass,
      })
    },
  },
  upgrade: {
    ...solid,
    level: -20.5,
    length: 0.85,
    voices: 2,
    paint: (t) =>
      t
        .chime(0, 7, 0.7, 0.14)
        .chime(0.085, 12, 0.7, 0.16)
        .chime(0.17, 15, 0.8, 0.2)
        .slice('chime', 0.17, 0.7)
        .slice('ratchet', 0, 0.07, 1.3),
  },
  // Slide whistle, kept low enough to stay round.
  expand: {
    ...solid,
    length: 0.62,
    voices: 1,
    gap: 0.2,
    paint: (t) =>
      t
        .tone({ dur: 0.48, from: note(-5), to: note(12), attack: 0.03, partials: organ, vibrato: [7, 0.018] })
        .noise({ dur: 0.48, from: 700, to: 1900, q: 4, gain: 0.25, attack: 0.05 })
        .slice('knock', 0.48, 0.8)
        .knock(0.48, 294, 0.9, 0.03),
  },
  wheel: {
    ...long,
    level: -22,
    length: 1.2,
    paint: (t) => {
      t.slice('thump', 0, 0.5, 0.9).noise({
        dur: 0.8,
        from: 300,
        to: 1100,
        gain: 0.7,
        attack: 0.18,
        tau: 0.35,
      })
      for (let i = 0, at = 0.05; at < 1.12; i++, at += 0.03 + i * 0.0032) t.knock(at, 700, 0.55, 0.009)
    },
  },
  ring: {
    ...solid,
    length: 1.25,
    voices: 2,
    paint: (t) => t.tone({ dur: 1.2, from: note(12), tau: 0.3, partials: bell }).knock(0, 600, 0.3, 0.01),
  },
  // Two strokes on a slate, and the tap that begins each.
  chalk: {
    ...solid,
    level: -25,
    length: 0.72,
    voices: 2,
    gap: 0.2,
    paint: (t) => {
      for (const [at, from, to] of [
        [0, 1900, 3300],
        [0.36, 3100, 2000],
      ] as const)
        t.knock(at, 900, 0.5, 0.008).noise({
          at,
          dur: 0.3,
          from,
          to,
          q: 2.4,
          gain: 1,
          attack: 0.02,
          tau: 0.16,
        })
    },
  },
  // The exchange calling: a clapper between two bells.
  phone: {
    ...solid,
    length: 1.25,
    voices: 1,
    gap: 1,
    paint: (t) => {
      for (let i = 0; i < 20; i++)
        t.tone({ at: i * 0.045, dur: 0.3, from: note(i % 2 ? 19 : 16), gain: 0.5, tau: 0.09, partials: bell })
    },
  },
  drive: { ...long, length: 1.1, paint: (t) => putter(t, 1.08, 15, 21, 0.9) },
  // Engine pulls away under an ah-oo-gah.
  turbo: {
    ...big,
    level: -19,
    length: 1.3,
    gap: 0.4,
    voices: 1,
    duck: [0.55, 0.4],
    paint: (t) => {
      putter(t, 1.25, 18, 46, 0.7)
      t.tone({
        at: 0.06,
        dur: 0.2,
        from: 262,
        to: 294,
        gain: 0.35,
        attack: 0.03,
        partials: horn,
        vibrato: [31, 0.02],
      })
      t.tone({
        at: 0.24,
        dur: 0.38,
        from: 294,
        to: 466,
        gain: 0.45,
        attack: 0.02,
        partials: horn,
        vibrato: [31, 0.02],
      })
      t.tone({ at: 0.62, dur: 0.26, from: 440, to: 262, gain: 0.35, attack: 0.01, tau: 0.2, partials: horn })
      t.noise({ at: 0.2, dur: 1, from: 350, to: 1700, gain: 0.6, attack: 0.4, tau: 0.5 })
    },
  },
  crash: {
    ...big,
    length: 1.3,
    gap: 0.3,
    voices: 1,
    duck: [0.45, 0.4],
    paint: (t) => {
      sub(t, 0, 160, 50, 0.4, 1.1)
      t.slice('rubble', 0, 0.9).noise({ dur: 0.35, from: 1900, to: 500, gain: 1.1, tau: 0.08 })
      for (let i = 0; i < 9; i++) {
        const at = 0.03 + i * 0.085 + t.random() * 0.04
        t.tone({
          at,
          dur: 0.2,
          from: 300 + t.random() * 420,
          gain: 0.6 - i * 0.055,
          tau: 0.045,
          partials: brass,
        })
      }
      t.slice('clink', 0.42, 0.6, 0.8).slice('coin', 0.7, 0.45, 0.8)
    },
  },
  gild: {
    ...big,
    level: -20.5,
    length: 1.6,
    gap: 0.3,
    voices: 1,
    duck: [0.55, 0.5],
    paint: (t) => {
      ;[-9, -5, 0, 3, 7, 12, 15].forEach((n, i) => t.chime(i * 0.085, n, 0.7, 0.32))
      t.tone({
        at: 0.1,
        dur: 1.4,
        from: note(3),
        gain: 0.22,
        attack: 0.4,
        tau: 0.6,
        tremolo: [7, 0.7],
        partials: organ,
      })
      t.slice('chime', 0.52, 0.6, 0.85)
    },
  },
  pour: {
    ...long,
    length: 1.7,
    paint: (t) => {
      t.noise({ dur: 1.7, from: 260, to: 520, q: 1.5, gain: 0.9, attack: 0.25, tau: 1.4 })
      t.noise({ dur: 1.7, from: 2300, to: 1500, q: 1.2, gain: 0.16, attack: 0.4, tau: 1 })
      for (let i = 0; i < 20; i++) {
        const f = 170 + t.random() * 260
        t.tone({
          at: 0.08 + i * 0.075 + t.random() * 0.04,
          dur: 0.09,
          from: f,
          to: f * 1.7,
          gain: 0.55,
          attack: 0.012,
          tau: 0.035,
        })
      }
    },
  },
  // F major shares every note with the loop's D minor. It lands on F6, the
  // classic dance-band ending, which is the loop's home chord turned bright.
  fanfare: {
    ...big,
    level: -15.5,
    length: 2.7,
    gap: 1,
    voices: 1,
    duck: [0.18, 2],
    paint: (t) => {
      const chord = (at: number, dur: number, notes: number[], gain: number) =>
        notes.forEach((n) => t.brass(at, dur, note(n), gain))
      chord(0, 0.13, [-9, -2, 3], 0.8)
      chord(0.167, 0.13, [-9, -2, 3], 0.8)
      chord(0.333, 0.13, [-9, -2, 3], 0.85)
      chord(0.5, 0.3, [-9, -5, 3, 7], 1)
      chord(0.833, 0.13, [-7, -4, 3, 8], 0.9)
      chord(1, 1.45, [-21, -9, -5, 0, 3, 10], 1)
      for (const at of [0, 0.5, 1]) sub(t, at, 110, 87.3, 0.5, at === 1 ? 2.2 : 1.2)
      for (let i = 0; i < 6; i++)
        t.noise({ at: 0.75 + i * 0.042, dur: 0.06, from: 900, gain: 0.3 + i * 0.1, tau: 0.02 })
      ;(['coin', 'clink', 'chime', 'coin', 'clink'] as const).forEach((s, i) =>
        t.slice(s, 1.05 + i * 0.13, 0.9, 0.95),
      )
      ;[3, 7, 10, 15].forEach((n, i) => t.chime(1.05 + i * 0.09, n, 0.6, 0.35))
    },
  },
} satisfies Record<string, Cue>
export type CueName = keyof typeof cues
export const isCue = (name: string): name is CueName => Object.hasOwn(cues, name)

export const ceiling = 0.82
export function render(name: CueName, rate: number, foley?: Foley) {
  const cue: Cue = cues[name]
  const tape = new Tape(rate, cue.length, foley)
  cue.paint(tape)
  const x = tape.out
  pass(x, rate, 45, 0.7, true)
  // Fourth-order rolloff keeps the whole set under 6 kHz, like an old horn speaker.
  pass(x, rate, cutoff, 0.54)
  pass(x, rate, cutoff, 1.31)
  const tail = Math.round(rate * 0.02)
  for (let i = 0; i < tail; i++) x[x.length - 1 - i]! *= i / tail
  const gain = Math.min(10 ** ((cue.level - loudness(x, rate)) / 20), ceiling / (peak(x) || 1))
  for (let i = 0; i < x.length; i++) x[i]! *= gain
  return x
}
