// Coordinates in cabinet pixels. The display scales this immutable 600×720 world.
import RAPIER from '@dimforge/rapier2d-compat'

export type Point = { x: number; y: number }
export type Pin = Point & { r: number; id: number }
export type Path = {
  cup: number
  hits: number[]
  frames: Point[]
  contacts: { frame: number; pin: Pin }[]
}
export const lanes = [100, 200, 300, 400, 500]
export const cups = [100, 50, 20, 10, 20, 50, 100]
export const radius = 12
export const fps = 120
export const railY = 410
export const tilt = 0.26
export const railHalf = 78
export const pins: Pin[] = []

for (let row = 0; row < 10; row++) {
  const y = 140 + row * 49
  for (let x = row % 2 ? 52 : 21; x < 600; x += 62) {
    if (x < 30 || x > 570) continue
    const dx = Math.abs(x - 300)
    if (dx < 120 && Math.abs(y - railY) < 40) continue
    if (row === 4 && [114, 300, 486].some((center) => Math.abs(center - x) < 50)) continue
    const isGem = (row === 1 || row === 9) && [114, 300, 486].includes(x)
    pins.push({ x, y, r: isGem ? 20 : 6, id: isGem ? (x - 114) / 62 + (row === 9 ? 2 : 0) : -1 })
  }
}
for (const [i, x] of [114, 300, 486].entries()) pins.push({ x, y: 336, r: 20, id: i * 3 + 1 })

let ready: Promise<void> | undefined
export function initPhysics(): Promise<void> {
  return (ready ??= RAPIER.init())
}

// Each position shifts the five top deflector pins together.
// Columns 0–3 setup, 4–6 precision, 7 chase, 8 gold.
export const schedules = [
  [-16, 7, -11, 6, 10, -10, -18, 3, -16],
  [4, -15, 8, -13, -18, 14, 18, 12, 13],
  [12, -13, 5, -8, 7, -3, 18, -14, 5],
  [-14, 6, -3, 12, -15, 17, 9, 12, 9],
  [-11, 10, -7, 8, 4, -16, 18, -7, 18],
  [5, -4, 14, -16, -3, 11, -16, -4, 16],
]
export function shift(seed: number, step: number): number {
  return schedules[(seed >>> 0) % schedules.length][step]
}
export function deflectors(delta: number): Pin[] {
  return lanes.map((x) => ({ x: x + delta, y: 89, r: 8, id: -1 }))
}

export function simulate(delta: number, lane: number, rail: number): Path {
  const world = new RAPIER.World({ x: 0, y: 2200 })
  world.timestep = 1 / fps
  world.lengthUnit = 32
  const queue = new RAPIER.EventQueue(true)
  try {
    const map = new Map<number, Pin>()
    function anchor(desc: RAPIER.ColliderDesc, pin?: Pin) {
      const obj = world.createCollider(desc.setRestitution(0.51).setFriction(0.09))
      if (pin) map.set(obj.handle, pin)
    }
    const C = RAPIER.ColliderDesc
    for (const p of [...deflectors(delta), ...pins]) anchor(C.ball(p.r).setTranslation(p.x, p.y), p)
    for (const x of [-8, 608]) anchor(C.cuboid(8, 360).setTranslation(x, 360))
    for (let i = 1; i < 7; i++) anchor(C.capsule(32, 4).setTranslation((i * 600) / 7, 667))
    anchor(
      C.capsule(railHalf, 7)
        .setTranslation(300, railY)
        .setRotation(rail * tilt - Math.PI / 2),
    )
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(lanes[lane], 46).setLinvel(0, 80).setCcdEnabled(true),
    )
    const ball = world.createCollider(
      C.ball(radius)
        .setFriction(0.09)
        .setRestitution(0.51)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      body,
    )
    const hits = new Set<number>()
    const frames: Point[] = [body.translation()]
    const contacts: Path['contacts'] = []
    for (let frame = 1; frame <= fps * 8; frame++) {
      world.step(queue)
      const pt = body.translation()
      frames.push(pt)
      queue.drainCollisionEvents((a, b, start) => {
        if (!start) return
        const pin = map.get(a === ball.handle ? b : a)
        if (!pin) return
        if (pin.id >= 0) hits.add(pin.id)
        contacts.push({ frame, pin })
      })
      if (pt.y >= 658) return { cup: Math.floor((pt.x * 7) / 600), hits: [...hits], frames, contacts }
    }
    throw Error('Unresolved drop ' + [delta, lane, rail].join('/'))
  } finally {
    queue.free()
    world.free()
  }
}

// The same physical shot recurs across different boards and rematches.
// No rendering data, tags or timing can change a collider.
const paths = new Map<string, Path>()
export function shoot(seed: number, step: number, lane: number, rail: number): Path {
  if (
    !Number.isInteger(step) ||
    step < 0 ||
    step > 8 ||
    !Number.isInteger(lane) ||
    lane < 0 ||
    lane > 4 ||
    Math.abs(rail) !== 1
  )
    throw RangeError('Invalid shot')
  const delta = shift(seed, step)
  const key = [delta, lane, rail].join('/')
  let path = paths.get(key)
  if (!path) {
    path = simulate(delta, lane, rail)
    paths.set(key, path)
  }
  return path
}
