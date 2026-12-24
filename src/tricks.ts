// Five machines, one cabinet. Every coordinate below is a collider or a sensor
// in the simulation and is also what the renderer draws. Literal numbers only:
// engines may disagree about the last bit of a sine, so none is evaluated here.
import type { Pin, Point } from './physics'

export type Kind = 'split' | 'blast' | 'cannon' | 'portal' | 'vortex' | 'chip' | 'nudge'

/** Something the machine did, at the tick it did it, with the points it scored. */
export type Impact = Point & {
  frame: number
  kind: Kind
  points: number
  /** 0 is the launched ball, 1 and up are split balls (branches[ball - 1]). */
  ball: number
  /** The part that acted, or broke, in parts(venue). */
  part?: number
  /** Where a portal or nudge sends the ball. */
  to?: Point
  /** When a cannon, whirlpool or crater swallowed the ball it fires now. */
  since?: number
  /** The part whose explosion broke this one. */
  by?: number
}
export type Branch = { start: number; frames: Point[]; cup: number; value: number; parent: number }

/** A solid or sensor of the playfield. Bars and boxes carry their own size. */
export type Part = Pin & {
  /** Stable index in the venue, whatever the step leaves in place. */
  n: number
  kind?: Exclude<Kind, 'nudge'>
  /** Fixed ledges: half length and rotation, as the rail. */
  bar?: { half: number; turn: number }
  /** Breakable scenery. A ball or an explosion smashes it for `points`. */
  box?: { w: number; h: number }
  points?: number
  /** Machines that hold a ball and throw it along this velocity. */
  fire?: Point
  hold?: number
  /** Explosion reach in cabinet pixels. */
  reach?: number
  /** Portal twin, or the first rock of the vein leaving a crater. */
  next?: number
  /** A volcano mouth, not a peg. */
  crater?: boolean
  /** Casino chips may be struck this many times. */
  lives?: number
}
export type Zone = {
  x: number
  y: number
  w: number
  h: number
  /** Multiplies the venue's gravity. */
  pull: number
  /** Sideways pull toward the zone's middle, in pixels per second squared. */
  draw?: number
}
export type Venue = {
  name: string
  blurb: string
  ink: string
  dark: string
  light: string
  accent: string
  /** Playfield gravity in cabinet pixels per second squared. */
  gravity: number
  zones: Zone[]
}

export const venues: Venue[] = [
  {
    name: 'Midnight Bank',
    blurb: 'Blast caps blow open walls of deposit boxes. Smash through to the edge cups.',
    ink: '#06444d',
    dark: '#072638',
    light: '#00b69e',
    accent: '#ffbf48',
    gravity: 2200,
    zones: [],
  },
  {
    name: 'Neon Vegas',
    blurb: 'Casino chips kick the ball and a neon marker doubles whichever cup it is over.',
    ink: '#521354',
    dark: '#1e1547',
    light: '#fe449e',
    accent: '#35f9ff',
    gravity: 2200,
    zones: [],
  },
  {
    name: 'Pirate’s Cove',
    blurb: 'Lighter gravity, tilted decks, whirlpools that fling and cannons that fire you across.',
    ink: '#035476',
    dark: '#032637',
    light: '#49d1ff',
    accent: '#ffd95c',
    gravity: 1750,
    zones: [],
  },
  {
    name: 'Area 51',
    blurb: 'Crossed portals, a floating tractor beam and heavy columns that slam the ball down.',
    ink: '#0c4c39',
    dark: '#032735',
    light: '#91ff64',
    accent: '#dc74ff',
    gravity: 1650,
    zones: [
      { x: 208, y: 440, w: 184, h: 180, pull: 0.32, draw: 520 },
      { x: 118, y: 440, w: 72, h: 180, pull: 2.3 },
      { x: 410, y: 440, w: 72, h: 180, pull: 2.3 },
    ],
  },
  {
    name: 'The Underworld',
    blurb: 'Drop into a volcano and the eruption runs down the vein, shattering every rock on it.',
    ink: '#7f2011',
    dark: '#400d21',
    light: '#ff6125',
    accent: '#ffe163',
    gravity: 2400,
    zones: [],
  },
]
export const site = (seed: number) => (seed >>> 0) % venues.length

type Spec = Omit<Part, 'n' | 'id' | 'r'> & { id?: number; r?: number }
const mirror = (s: Spec[]): Spec[] =>
  s.flatMap((p) => [
    p,
    {
      ...p,
      x: 600 - p.x,
      ...(p.bar && { bar: { half: p.bar.half, turn: -p.bar.turn } }),
      ...(p.fire && { fire: { x: -p.fire.x, y: p.fire.y } }),
    },
  ])
/** Symbols keep their column in every venue: moons left, stars centre, bolts right. */
const gems = (top: number[], mid: number[], low: number[]): Spec[] =>
  [top, mid, low].flatMap(([side, y, centre], row) => [
    { x: side, y, r: 20, id: row },
    { x: 300, y: centre, r: 20, id: 3 + row },
    { x: 600 - side, y, r: 20, id: 6 + row },
  ])
const pegs = (...xy: [number, number[]][]): Spec[] => xy.flatMap(([y, xs]) => xs.map((x) => ({ x, y })))
const both = (...xy: [number, number[]][]): Spec[] => mirror(pegs(...xy))

const bank: Spec[] = [
  ...gems([114, 189, 189], [114, 336, 336], [114, 581, 581]),
  ...both(
    [140, [83, 145, 207, 269]],
    [189, [52, 176, 238]],
    [238, [83, 145, 207, 269]],
    [287, [52, 176, 238]],
    [336, [52]],
    [388, [52, 110, 168]],
    [440, [173]],
    [532, [83, 145]],
    [581, [52, 176, 238]],
  ),
  ...pegs([483, [300]], [532, [300]]),
  ...mirror([
    { x: 207, y: 336, r: 9, kind: 'split' },
    { x: 186, y: 483, r: 9, kind: 'blast', points: 10, reach: 96 },
    { x: 238, y: 510, r: 9, kind: 'blast', points: 10, reach: 78 },
    ...[26, 78, 130].flatMap((x) =>
      [441, 471].map((y): Spec => ({ x, y, r: 0, kind: 'chip', box: { w: 50, h: 28 }, points: 5 })),
    ),
  ]),
]

const vegas: Spec[] = [
  ...gems([114, 205, 176], [92, 345, 330], [114, 585, 581]),
  // Marquee arches: each row bows up through the middle.
  ...both(
    [154, [52]],
    [146, [110]],
    [139, [170]],
    [135, [230]],
    [206, [56]],
    [190, [176]],
    [182, [238]],
    [262, [84]],
    [246, [146]],
    [226, [262]],
    [306, [48]],
    [290, [116]],
    [280, [238]],
    [334, [152]],
    [326, [206]],
    [402, [52]],
    [392, [118]],
    [388, [168]],
    [458, [40]],
    [506, [66]],
    [520, [186]],
    [548, [240]],
    [556, [130]],
    [552, [40]],
    [592, [182]],
    [592, [240]],
  ),
  ...pegs([133, [300]], [272, [300]]),
  ...mirror([
    { x: 206, y: 250, r: 21, kind: 'chip', points: 5, lives: 3 },
    { x: 124, y: 462, r: 21, kind: 'chip', points: 5, lives: 3 },
    { x: 236, y: 482, r: 9, kind: 'split' },
  ]),
  { x: 300, y: 506, r: 25, kind: 'chip', points: 5, lives: 3 },
]

const cove: Spec[] = [
  ...gems([112, 196, 196], [114, 336, 326], [168, 584, 584]),
  ...both(
    [140, [75, 150, 225]],
    [196, [48, 176, 238]],
    [246, [140, 210, 270]],
    [298, [168, 232]],
    [346, [58, 190]],
    [398, [172]],
    [534, [256]],
    [582, [232]],
  ),
  ...pegs([140, [300]]),
  ...mirror([
    { x: 38, y: 260, r: 6, bar: { half: 41, turn: 0.42 } },
    { x: 78, y: 534, r: 6, bar: { half: 30, turn: -0.36 } },
    { x: 192, y: 480, r: 32, kind: 'vortex', points: 10, hold: 52, fire: { x: 300, y: -120 } },
    { x: 38, y: 428, r: 26, kind: 'cannon', points: 15, hold: 30, fire: { x: 430, y: -700 } },
    { x: 120, y: 430, r: 9, kind: 'split' },
  ]),
]

// Crop circles around the parked saucer. Radii 122, 178, 236, 292 from (300, 372).
const area: Spec[] = [
  ...gems([112, 196, 178], [104, 336, 318], [114, 584, 584]),
  ...pegs([133, [300]], [232, [300]]),
  ...both(
    [140, [225]],
    [160, [150]],
    [150, [70]],
    [212, [40]],
    [186, [236]],
    [208, [178]],
    [246, [128]],
    [242, [240]],
    [282, [64]],
    [274, [190]],
    [286, [128]],
    [296, [244]],
    [344, [190]],
    [340, [44]],
    [398, [168]],
    [474, [214]],
    [520, [214]],
    [562, [58]],
    [566, [214]],
    [608, [214]],
  ),
  ...mirror([{ x: 154, y: 462, r: 9, kind: 'split' }]),
  { x: 66, y: 418, r: 25, kind: 'portal', points: 10, next: 1 },
  { x: 534, y: 500, r: 25, kind: 'portal', points: 10, next: -1 },
  { x: 534, y: 418, r: 25, kind: 'portal', points: 10, next: 1 },
  { x: 66, y: 500, r: 25, kind: 'portal', points: 10, next: -1 },
]

const under: Spec[] = [
  ...gems([114, 196, 180], [114, 330, 322], [47, 575, 584]),
  ...both(
    [142, [60, 128, 196, 264]],
    [196, [52, 178, 240]],
    [248, [84, 146, 260]],
    [292, [48, 252]],
    [348, [50, 170]],
    [392, [44, 104]],
    [458, [66]],
    [510, [36]],
    [588, [120, 180, 240]],
  ),
  ...pegs([232, [300]]),
  ...mirror([
    { x: 206, y: 306, r: 11, kind: 'blast', points: 10, reach: 74 },
    // The cone: two slopes with a mouth between them.
    { x: 123, y: 498, r: 6, bar: { half: 40, turn: -1.1 } },
    { x: 207, y: 498, r: 6, bar: { half: 40, turn: 1.1 } },
  ]),
  // One fire stair splits the ball. Its twin is plain obsidian.
  { x: 164, y: 404, r: 9, kind: 'split' },
  { x: 436, y: 404 },
  {
    x: 165,
    y: 470,
    r: 19,
    kind: 'blast',
    points: 20,
    crater: true,
    hold: 34,
    fire: { x: 210, y: -930 },
    next: 1,
  },
  ...[244, 281, 319, 356].map((x, i): Spec => ({
    x,
    y: i % 3 ? 492 : 506,
    r: 0,
    kind: 'chip',
    box: { w: 34, h: 30 },
    points: 5,
  })),
  {
    x: 435,
    y: 470,
    r: 19,
    kind: 'blast',
    points: 20,
    crater: true,
    hold: 34,
    fire: { x: -210, y: -930 },
    next: -1,
  },
]

const venueParts = [bank, vegas, cove, area, under].map((specs) =>
  specs.map((s, n): Part => ({ r: 6, id: -1, ...s, n, ...(s.next && { next: n + s.next }) })),
)
/** Every part of a venue, including those a step removes. Index equals `n`. */
export const parts = (venue: number): Part[] => venueParts[venue]

/** Swallows a passing ball instead of deflecting it. */
export const sensor = (p: Part) =>
  p.kind === 'cannon' || p.kind === 'vortex' || p.kind === 'portal' || !!p.crater

/** Balls of one volley are separate shots, so nothing a volley ball meets may
 * depend on another: boxes and rocks were cleared out beforehand, blast caps
 * kick without breaking pegs. Splitters are live in setup and the finale. */
export const solo = (step: number) => step < 7
export const splits = (step: number) => step < 4 || step === 8
const fits = venueParts.map((all) =>
  [true, false].flatMap((single) =>
    [true, false].map((split) =>
      all
        .filter((p) => single || !p.box)
        .map((p) => (p.kind === 'split' && !split ? { ...p, r: 6, kind: undefined } : p)),
    ),
  ),
)
/** The parts in place for a step, exactly as simulated and drawn. */
export const fit = (venue: number, step: number): Part[] =>
  fits[venue][(solo(step) ? 0 : 2) + (splits(step) ? 0 : 1)]

/** Volley launches ripple across the chutes, except in Vegas where one marker
 * clock must hold for every ball. */
export const ripple = (venue: number) => (venue === 1 ? 0 : 14)

export const sweep = 66
/** The cup under the Vegas marker. It bounces end to end on the ball's 120 Hz clock. */
export function multiplier(step: number, frame: number): number {
  const beat = (step * 5 + 3 + Math.floor(frame / sweep)) % 12
  return beat < 7 ? beat : 12 - beat
}
