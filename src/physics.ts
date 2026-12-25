// Coordinates in cabinet pixels. The display scales this immutable 600×720 world.
import RAPIER from '@dimforge/rapier2d-compat'
import { supply, type Physics } from './shot'
import { fit, multiplier, parts, sensor, site, venues, type Branch, type Impact, type Part } from './tricks'

export type Point = { x: number; y: number }
export type Pin = Point & { r: number; id: number }
export type Contact = Point & {
  frame: number
  pin: Pin
  /** 0 for the launched ball, then branches in order. */
  ball: number
}
export type Path = {
  /** Machine events of every ball in scoring order. */
  triggers: Impact[]
  branches: Branch[]
  /** The tick at which a nudge acts. Zero outside setup. */
  gate: number
  /** Everything beyond the launched ball's face cup value. */
  tricks: number
  /** The launched ball's cup including a neon multiplier. */
  value: number
  cup: number
  /** Symbols struck by any ball, in order. */
  hits: number[]
  frames: Point[]
  contacts: Contact[]
}
export const lanes = [100, 200, 300, 400, 500]
export const cups = [100, 50, 20, 10, 20, 50, 100]
export const radius = 12
export const fps = 120
export const gateY = 300
export const railY = 410
export const tilt = 0.26
export const railHalf = 90
/** Center height of a ball that has dropped between two cup dividers. */
export const cupY = 658
/** Dome of cooled lava that closes a crater. */
export const plugR = 31
/** The cup below a point. */
export const cupAt = (x: number) => Math.max(0, Math.min(6, Math.floor((x * 7) / 600)))
/** Nudges shove the ball this fast, in cabinet pixels per second. */
export const shove = 370
/** Where the one nudge of a setup drop acts. With a shove it kicks the ball that
 * hard. Without one it carries the ball over the divider into the next cup. */
export type Gate = {
  y: number
  shove?: number
  /** The tick whose neon marker pays a carried ball. Left out, the one it lands on. */
  neon?: number
}
/** The save: a nudge taken with the ball in the mouth of a cup. Left alone from
 * there it touches no more symbols and lands in the cup it hangs over. No kick
 * that was tried does what its arrow says even nine times in ten, so this one
 * carries. See `npm run feel`. */
export const saveGate: Gate = { y: 628 }
/** The arc of a carried ball: ticks in the air, and its rise above a straight line. */
export const hop = { ticks: 42, rise: 40 }

let ready: Promise<void> | undefined
export function initPhysics(): Promise<void> {
  return (ready ??= RAPIER.init())
}

// Each position shifts the five top deflector pins together.
// Columns 0–3 setup, 4–6 precision, 7 chase, 8 gold. Chosen by sweep so that
// each works in every venue; see PHYSICS.md before changing one.
export const schedules = [
  [-11, 8, -12, 16, 9, -6, 13, 7, -14],
  [15, -9, 4, -12, 7, -15, 7, 17, -14],
  [-16, 4, -5, 15, 5, -7, 5, -11, 6],
  [5, -3, 18, -5, -12, 15, -6, -7, 6],
  [18, -12, 16, -7, 16, -4, 16, 18, 6],
  [-14, 9, -8, 5, 9, -4, 9, -4, 16],
]
export function shift(seed: number, step: number): number {
  return schedules[(seed >>> 0) % schedules.length][step]
}
export function deflectors(delta: number): Pin[] {
  return lanes.map((x) => ({ x: x + delta, y: 89, r: 8, id: -1 }))
}
/** The rail as a contact. Its art is a bar, so rings and sparks use the ball. */
export const railPin: Pin = { x: 300, y: railY, r: 7, id: -1 }

type Ball = {
  body: RAPIER.RigidBody
  frames: Point[]
  start: number
  parent: number
  cup: number
  value: number
  /** Set while a machine carries the ball. */
  held?: { part: Part; from: number; until: number; x: number; y: number }
}

/** One shot in a fresh world: the ball, whatever it splits into, and the
 * scenery they share. Balls never collide with each other. */
export function simulate(
  delta: number,
  lane: number,
  railSide: number,
  seed = 0,
  step = 0,
  nudge = 0,
  kick: Gate = { y: gateY, shove },
): Path {
  const venue = site(seed)
  const all = parts(venue)
  const present = fit(venue, step)
  const single = step < 7
  const { gravity, zones } = venues[venue]
  const world = new RAPIER.World({ x: 0, y: gravity })
  world.timestep = 1 / fps
  world.lengthUnit = 32
  const queue = new RAPIER.EventQueue(true)
  const C = RAPIER.ColliderDesc
  // Membership in the high half, filter in the low: balls meet only scenery.
  const ballGroup = (2 << 16) | 1,
    sceneGroup = (1 << 16) | 2
  try {
    const pinOf = new Map<number, Pin>()
    const solids = new Map<number, RAPIER.Collider>()
    const live = new Map<number, Part>()
    const lives = new Map<number, number>()
    function anchor(desc: RAPIER.ColliderDesc, pin?: Pin) {
      const collider = world.createCollider(
        desc.setRestitution(0.51).setFriction(0.09).setCollisionGroups(sceneGroup),
      )
      if (pin) pinOf.set(collider.handle, pin)
      return collider
    }
    for (const p of deflectors(delta)) anchor(C.ball(p.r).setTranslation(p.x, p.y), p)
    for (const p of present) {
      if (p.kind) live.set(p.n, p)
      if (p.lives) lives.set(p.n, p.lives)
      if (sensor(p)) continue
      const desc = p.bar
        ? C.capsule(p.bar.half, p.r).setRotation(p.bar.turn - Math.PI / 2)
        : p.box
          ? C.cuboid(p.box.w / 2, p.box.h / 2)
          : C.ball(p.r)
      solids.set(p.n, anchor(desc.setTranslation(p.x, p.y), p))
    }
    for (const x of [-8, 608]) anchor(C.cuboid(8, 360).setTranslation(x, 360))
    for (let i = 1; i < 7; i++) anchor(C.capsule(32, 4).setTranslation((i * 600) / 7, 667))
    anchor(
      C.capsule(railHalf, 7)
        .setTranslation(300, railY)
        .setRotation(railSide * tilt - Math.PI / 2),
      railPin,
    )

    const balls: Ball[] = []
    const ballOf = new Map<number, number>()
    function launch(at: Point, vx: number, vy: number, start: number, parent: number) {
      const body = world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(at.x, at.y).setLinvel(vx, vy).setCcdEnabled(true),
      )
      const collider = world.createCollider(
        C.ball(radius)
          .setFriction(0.09)
          .setRestitution(0.51)
          .setCollisionGroups(ballGroup)
          .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
        body,
      )
      ballOf.set(collider.handle, balls.length)
      balls.push({ body, frames: [{ x: at.x, y: at.y }], start, parent, cup: -1, value: 0 })
    }
    launch({ x: lanes[lane], y: 46 }, 0, 80, 0, 0)

    const contacts: Contact[] = []
    const triggers: Impact[] = []
    // Explosions and lava travel, so scenery can be due to break later.
    const fuses: { frame: number; part: Part; by: number }[] = []
    const breaking = new Set<number>()
    let gate = 0
    let frame = 0
    // The cup a save is about to carry the launched ball to.
    let lift = -1

    // A spent volcano cools over: its cone is solid until the next drop.
    const cooling: Part[] = []
    function plug() {
      for (let k = 0; k < cooling.length; k++) {
        const { x, y } = cooling[k]
        const clear = balls.every((b) => {
          const at = b.frames[b.frames.length - 1]
          return b.cup >= 0 || (at.x - x) * (at.x - x) + (at.y - y) * (at.y - y) > 58 * 58
        })
        if (!clear) continue
        anchor(C.ball(plugR).setTranslation(x, y + 8), { x, y: y + 8, r: plugR, id: -1 })
        cooling.splice(k--, 1)
      }
    }
    /** A ball is down. */
    function land(ball: Ball, cup: number, tick: number) {
      ball.cup = cup
      ball.value = cups[cup] * (venue === 1 && multiplier(step, tick) === cup ? 2 : 1)
      ball.body.setEnabled(false)
    }
    /** Set a ball down in the middle of a cup. It meets nothing on the way. */
    function carry(ball: Ball, cup: number) {
      const { x, y } = ball.frames.at(-1)!
      const to = ((cup + 0.5) * 600) / 7
      for (let k = 1; k <= hop.ticks; k++) {
        const s = k / hop.ticks
        ball.frames.push({ x: x + (to - x) * s, y: y + (cupY - y) * s - 4 * hop.rise * s * (1 - s) })
      }
      land(ball, cup, kick.neon ?? frame + hop.ticks)
    }
    function remove(n: number) {
      const collider = solids.get(n)
      if (collider) world.removeCollider(collider, true)
      solids.delete(n)
      live.delete(n)
    }
    function light(part: Part, delay: number, by: number) {
      if (breaking.has(part.n) || !(solids.has(part.n) || part.crater)) return
      breaking.add(part.n)
      fuses.push({ frame: frame + delay, part, by })
    }
    function emit(kind: Impact['kind'], ball: number, part: Part, extra: Partial<Impact> = {}) {
      triggers.push({
        frame,
        kind,
        ball,
        part: part.n,
        x: part.x,
        y: part.y,
        points: part.points ?? 0,
        ...extra,
      })
    }
    /** Break nearby scenery outward from an explosion, nearest first. */
    function explode(part: Part) {
      if (!single) return
      const reach = part.reach ?? 0
      for (const q of present) {
        const dx = q.x - part.x,
          dy = q.y - part.y,
          d2 = dx * dx + dy * dy
        if (q.n === part.n || d2 > reach * reach || !(q.box || (!q.kind && q.id < 0 && !q.bar))) continue
        light(q, 3 + Math.floor(d2 / 1100), part.n)
      }
    }
    function erupt(part: Part) {
      if (!single) return
      const dir = part.next! > part.n ? 1 : -1
      let delay = 9
      for (let n = part.n + dir; ; n += dir, delay += 9) {
        const q = all[n]
        if (q.crater && !live.has(q.n)) break
        light(q, delay, part.n)
        if (!q.box) break
      }
    }

    for (frame = 1; frame <= fps * 12; frame++) {
      for (const ball of balls) {
        if (ball.cup >= 0 || !ball.held) continue
        const { part, from, until } = ball.held
        if (frame < until) continue
        // Fire. The throw is the same for every ball, so the art can promise it.
        ball.held = undefined
        ball.body.setTranslation({ x: part.x, y: part.y }, true)
        ball.body.setEnabled(true)
        ball.body.setLinvel(part.fire!, true)
        emit(part.kind!, balls.indexOf(ball), part, { since: from })
        if (part.crater) {
          erupt(part)
          cooling.push(part)
        }
      }
      plug()
      for (const ball of balls) {
        if (ball.cup >= 0 || ball.held || !zones.length) continue
        const at = ball.body.translation()
        const zone = zones.find((z) => at.x >= z.x && at.x < z.x + z.w && at.y >= z.y && at.y < z.y + z.h)
        ball.body.setGravityScale(zone?.pull ?? 1, true)
        const aside = zone ? at.x - zone.x - zone.w / 2 : 0
        // Slack in the middle, so nothing can balance on a point.
        if (zone?.draw && Math.abs(aside) > 36) {
          const v = ball.body.linvel()
          const way = aside < 0 ? 1 : -1
          ball.body.setLinvel({ x: v.x + (way * zone.draw) / fps, y: v.y }, true)
        }
      }
      world.step(queue)

      const struck: { ball: number; pin: Pin }[] = []
      queue.drainCollisionEvents((a, b, started) => {
        if (!started) return
        const ball = ballOf.get(a) ?? ballOf.get(b)
        const pin = pinOf.get(ballOf.has(a) ? b : a)
        if (ball !== undefined && pin) struck.push({ ball, pin })
      })
      // Settle a tick in ball order, whatever order the solver reported.
      const rank = (p: Pin) => (p as Part).n ?? -1
      struck.sort((a, b) => a.ball - b.ball || rank(a.pin) - rank(b.pin))

      const moving = balls.length
      for (let i = 0; i < moving; i++) {
        const ball = balls[i]
        if (ball.cup >= 0) continue
        if (ball.held) {
          const { part, from, until, x, y } = ball.held
          const left = (until - frame) / (until - from)
          // Whirlpools wind the ball in on a shrinking spiral, others swallow it.
          let dx = x * left,
            dy = y * left
          if (part.kind === 'vortex') {
            dx = x
            dy = y
            const way = part.x < 300 ? 1 : -1
            for (let k = from; k < frame; k++) {
              ;[dx, dy] = [(dx * 0.956 - dy * 0.292 * way) * 0.984, (dy * 0.956 + dx * 0.292 * way) * 0.984]
            }
          } else if (frame - from > 6) dx = dy = 0
          ball.frames.push({ x: part.x + dx, y: part.y + dy })
          continue
        }
        const at = ball.body.translation()
        if (!Number.isFinite(at.x + at.y)) throw Error('Lost ball ' + [delta, lane, railSide].join('/'))
        ball.frames.push({ x: at.x, y: at.y })
        if (i === 0 && step < 4 && !gate && at.y >= kick.y) {
          gate = frame
          const next = cupAt(at.x) + nudge
          // Past the first and last cup is only wall, so nothing carries a ball that way.
          if (nudge && (kick.shove !== undefined || cups[next] !== undefined)) {
            if (kick.shove === undefined) lift = next
            else {
              const v = ball.body.linvel()
              ball.body.setLinvel({ x: nudge * kick.shove + v.x * 0.35, y: Math.max(40, v.y * 0.62) }, true)
            }
            triggers.push({
              frame,
              kind: 'nudge',
              ball: 0,
              x: at.x,
              y: at.y,
              points: 0,
              to: { x: nudge, y: 0 },
            })
          }
        }
        // Break perfect symmetry on a balanced peg using a visible, deterministic
        // cabinet shake. This only runs after 3/4 second in the same spot.
        const n = ball.frames.length - 1
        if (
          n > 90 &&
          n % 30 === 0 &&
          [30, 60, 90].every(
            (k) => Math.abs(at.x - ball.frames[n - k].x) + Math.abs(at.y - ball.frames[n - k].y) < 6,
          )
        )
          ball.body.setLinvel({ x: at.x > 300 === (n / 30) % 2 > 0 ? -190 : 190, y: -260 }, true)
      }

      for (const { ball: i, pin } of struck) {
        const ball = balls[i]
        const at = ball.frames.at(-1)!
        contacts.push({ frame, pin, ball: i, x: at.x, y: at.y })
        const part = pin as Part
        if (!part.kind || !live.has(part.n) || breaking.has(part.n)) continue
        const dx = at.x - part.x,
          dy = at.y - part.y,
          far = Math.sqrt(dx * dx + dy * dy) || 1
        if (part.box) {
          // The ball feels the bounce, then the box is gone.
          emit('chip', i, part)
          remove(part.n)
        } else if (part.kind === 'chip') {
          const left = lives.get(part.n)! - 1
          lives.set(part.n, left)
          emit('chip', i, part)
          ball.body.setLinvel({ x: (dx / far) * 390, y: (dy / far) * 390 - 90 }, true)
          if (!left) live.delete(part.n)
        } else if (part.kind === 'blast') {
          emit('blast', i, part)
          ball.body.setLinvel({ x: (dx / far) * 400, y: (dy / far) * 300 - 170 }, true)
          if (single) remove(part.n)
          else live.delete(part.n)
          explode(part)
        } else if (part.kind === 'split') {
          live.delete(part.n)
          const way = at.x < part.x ? -1 : 1
          emit('split', i, part, { x: at.x, y: at.y })
          ball.body.setLinvel({ x: way * 235, y: -190 }, true)
          launch(at, way * -235, -190, frame, i)
        }
      }

      for (let i = 0; i < moving; i++) {
        const ball = balls[i]
        if (ball.cup >= 0 || ball.held) continue
        const at = ball.frames.at(-1)!
        for (const part of present) {
          if (!sensor(part) || !live.has(part.n) || breaking.has(part.n)) continue
          const dx = at.x - part.x,
            dy = at.y - part.y
          // Swallow a ball once its middle is well inside the drawn mouth.
          const mouth = part.r - (part.kind === 'vortex' ? 0 : 6)
          if (dx * dx + dy * dy > mouth * mouth) continue
          live.delete(part.n)
          if (part.kind === 'portal') {
            const twin = all[part.next!]
            live.delete(twin.n)
            const v = ball.body.linvel()
            emit('portal', i, part, { to: { x: twin.x, y: twin.y } })
            ball.body.setTranslation({ x: twin.x, y: twin.y }, true)
            // Leave toward open field with whatever speed the ball brought.
            const speed = Math.max(130, Math.abs(v.x))
            ball.body.setLinvel({ x: twin.x < 300 ? speed : -speed, y: Math.min(v.y, 260) }, true)
          } else {
            ball.held = { part, from: frame, until: frame + part.hold!, x: dx, y: dy }
            ball.body.setEnabled(false)
          }
          break
        }
      }

      for (let k = 0; k < fuses.length; k++) {
        const fuse = fuses[k]
        if (fuse.frame > frame) continue
        fuses.splice(k--, 1)
        const { part, by } = fuse
        if (part.crater) {
          live.delete(part.n)
          cooling.push(part)
          emit('blast', 0, part, { by })
        } else if (solids.has(part.n)) {
          emit('chip', 0, part, { by })
          remove(part.n)
        }
      }

      for (const ball of balls) {
        const at = ball.frames.at(-1)!
        if (ball.cup >= 0 || ball.held || at.y < cupY) continue
        land(ball, cupAt(at.x), frame)
      }
      // Last, so the gate's own tick is the same tick whichever way the ball goes.
      if (lift >= 0) carry(balls[0], lift)
      lift = -1
      if (balls.every((b) => b.cup >= 0) && !fuses.length) {
        const [main, ...children] = balls
        const branches = children.map(({ start, frames, cup, value, parent }) => ({
          start,
          frames,
          cup,
          value,
          parent,
        }))
        return {
          cup: main.cup,
          value: main.value,
          hits: [...new Set(contacts.filter((c) => c.pin.id >= 0).map((c) => c.pin.id))],
          frames: main.frames,
          contacts,
          triggers,
          branches,
          gate,
          tricks:
            main.value -
            cups[main.cup] +
            triggers.reduce((n, e) => n + e.points, 0) +
            branches.reduce((n, b) => n + b.value, 0),
        }
      }
    }
    throw Error('Unresolved drop ' + [seed, step, lane, railSide, nudge].join('/'))
  } finally {
    queue.free()
    world.free()
  }
}

// The same physical shot recurs across different boards and rematches.
// No rendering data, tags or timing can change a collider.
const paths = new Map<string, Path>()
export function shoot(
  seed: number,
  step: number,
  lane: number,
  rail: number,
  nudge = 0,
  physics?: Physics,
): Path {
  if (
    (physics !== undefined && physics !== 'save') ||
    ![-1, 0, 1].includes(nudge) ||
    (step >= 4 && nudge !== 0) ||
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
  // Only a setup drop has a gate, so every other shot is the printed one.
  const saved = physics === 'save' && step < 4
  const key = [site(seed), step, delta, lane, rail, nudge].join('/') + (saved ? '/save' : '')
  let path = paths.get(key)
  if (!path) {
    // The neon marker stands still while a player chooses, so a carried ball is
    // paid by the one it would have met left alone.
    const neon =
      saved && nudge && site(seed) === 1
        ? shoot(seed, step, lane, rail, 0, physics).frames.length - 1
        : undefined
    path = simulate(delta, lane, rail, seed, step, nudge, saved ? { ...saveGate, neon } : undefined)
    paths.set(key, path)
  }
  return path
}
supply(shoot)
