// Exhaustive audit of one venue. A setup or bonus shot depends only on the
// venue, schedule, step, chute, rail and nudge, so this is every shot there is.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cups, cupY, fps, initPhysics, radius, railPin, schedules, shoot, type Path } from '../src/physics'
import { fit, multiplier, parts, sensor, site, solo, splits, venues, type Part } from '../src/tricks'
import { cues } from '../src/flight'
import { settle } from '../src/games/getaway'
import { unlocked } from '../src/games/setup'
import { price, twists } from '../src/games/twist'
import { version } from '../src/challenge'
import { pack, place, unpack } from '../worker/shots'
import table from '../worker/shots.json'

const bits = (m: number) => m.toString(2).split('1').length - 1
const ids = (m: number) => Array.from({ length: 9 }, (_, i) => i).filter((i) => m & (1 << i))
export const boards = (venue: number) =>
  Array.from({ length: 30 }, (_, seed) => seed).filter((seed) => site(seed) === venue)

export function soundShot(seed: number, step: number, p: Path, name: string) {
  const venue = site(seed)
  const all = parts(venue)
  const balls = [{ start: 0, frames: p.frames, cup: p.cup, value: p.value }, ...p.branches]
  for (const b of balls) {
    assert.ok(
      b.frames.every((q) => Number.isFinite(q.x + q.y) && q.x > 0 && q.x < 600),
      name + ' stays inside',
    )
    assert.equal(
      b.frames.findIndex((q) => q.y >= cupY),
      b.frames.length - 1,
      name + ' lands once',
    )
    const land = b.frames[b.frames.length - 1]
    assert.equal(b.cup, Math.floor((land.x * 7) / 600), name + ' cup')
    const double = venue === 1 && multiplier(step, b.start + b.frames.length - 1) === b.cup
    assert.equal(b.value, cups[b.cup] * (double ? 2 : 1), name + ' value')
  }
  const end = Math.max(...balls.map((b) => b.start + b.frames.length), ...p.triggers.map((t) => t.frame))
  assert.ok(end <= fps * 7, name + ' takes ' + end / fps)
  // Scenery and machines act once a drop, chips as often as their lamps allow.
  const used = new Map<number, number>()
  const gone = new Map<number, number>()
  let last = 0
  for (const e of p.triggers) {
    assert.ok(e.frame >= last, name + ' trigger order')
    last = e.frame
    if (e.kind === 'nudge') continue
    const part = all[e.part!]
    used.set(part.n, (used.get(part.n) ?? 0) + 1)
    assert.ok(used.get(part.n)! <= (part.lives ?? 1), name + ' reuses ' + part.n)
    assert.equal(e.points, part.points ?? 0, name + ' shows what it scores')
    if ((e.kind === 'chip' && !part.lives) || (e.kind === 'blast' && !part.crater && solo(step))) {
      assert.ok(solo(step), name + ' volleys leave scenery alone')
      gone.set(part.n, e.frame)
    }
  }
  const divided = p.triggers.filter((e) => e.kind === 'split')
  assert.deepEqual(
    p.branches.map((b) => b.start),
    divided.map((e) => e.frame),
    name + ' splits when it says',
  )
  if (!splits(step)) assert.equal(p.branches.length, 0)
  p.branches.forEach((b, i) => {
    assert.equal(b.parent, divided[i].ball)
    const mother = balls[b.parent]
    assert.deepEqual(b.frames[0], mother.frames[b.start - mother.start], name + ' splits where the ball was')
  })
  for (const c of p.contacts) {
    const b = balls[c.ball]
    assert.deepEqual({ x: c.x, y: c.y }, b.frames[c.frame - b.start], name + ' credits the right ball')
    const part = c.pin as Part
    assert.ok(c.frame <= (gone.get(part.n) ?? Infinity), name + ' touches broken scenery')
    if (c.pin !== railPin && !part.bar && !part.box)
      assert.ok(Math.hypot(c.x - c.pin.x, c.y - c.pin.y) < c.pin.r + radius + 7, name + ' touches from afar')
  }
  assert.deepEqual(p.hits, [...new Set(p.contacts.filter((c) => c.pin.id >= 0).map((c) => c.pin.id))])
  // The ledger on screen is the ledger in the receipt.
  const scene = { seed, step, theme: step < 4 ? 'setup' : 'quiet', tags: [0, 4, 7], hits: [0], gold: -1 }
  const s = settle([p], step < 4 ? 'setup' : 'quiet', scene.tags, scene.hits)
  const shown = cues([p], scene).reduce((n, c) => n + c.points, 0)
  assert.equal(shown, s.pins + s.pockets, name + ' shown and settled')
}

const listed = table.shots.split(' ')
/** The hosted table has this shot, and every twist can price it from there. */
function inTable(p: Path, name: string, ...shot: Parameters<typeof place>) {
  const line = listed[place(...shot)]
  assert.equal(line, pack(p), name + ' in the table')
  for (const t of twists) assert.deepEqual(price(t, unpack(line)), price(t, p), name + ' under ' + t.name)
}
export function audit(venue: number) {
  test(venues[venue].name + ': solids leave room for a ball', () => {
    for (const step of [0, 4, 7, 8]) {
      const here = fit(venue, step).filter((p) => !p.bar && !p.box && !sensor(p))
      for (const p of here)
        for (const q of here) {
          if (p.n >= q.n) continue
          const gap = Math.hypot(p.x - q.x, p.y - q.y) - p.r - q.r
          assert.ok(gap >= 7, [step, p.n, q.n, gap].join(' '))
        }
    }
  })
  test(venues[venue].name + ': every shot is sound and every board is playable', async () => {
    await initPhysics()
    for (const seed of boards(venue)) {
      let hit = 0,
        landed = 0,
        rail = 0,
        nudged = 0
      let masks = new Set([0])
      // Highest setup score by tag set, and for one shot repeated four times.
      let top = new Map([[0, 0]])
      const repeat = Array.from({ length: 10 }, () => ({ mask: 0, score: 0 }))
      for (let step = 0; step < 9; step++) {
        const free: { mask: number; score: number }[] = []
        for (let lane = 0; lane < 5; lane++) {
          const pair = [-1, 1].map((side) => {
            const name = [seed, step, lane, side].join('/')
            const p = shoot(seed, step, lane, side)
            soundShot(seed, step, p, name)
            inTable(p, name, seed, step, lane, side)
            if (step >= 4) return ''
            assert.ok(p.gate > 0, name + ' gate')
            const mask = p.hits.reduce((m, i) => m | (1 << i), 0)
            hit |= mask
            landed |= 1 << p.cup
            free.push({ mask, score: cups[p.cup] + p.tricks })
            for (const way of [-1, 1]) {
              const q = shoot(seed, step, lane, side, way)
              soundShot(seed, step, q, name + '/' + way)
              inTable(q, name, seed, step, lane, side, way)
              assert.equal(q.gate, p.gate)
              assert.deepEqual(
                q.frames.slice(0, p.gate + 1),
                p.frames.slice(0, p.gate + 1),
                name + ' same fall',
              )
              if (q.cup !== p.cup || q.tricks !== p.tricks || q.hits.join() !== p.hits.join()) nudged++
            }
            return [p.cup, p.tricks, p.hits].join()
          })
          if (step < 4 && pair[0] !== pair[1]) rail++
        }
        if (step >= 4) continue
        const next = new Map<number, number>()
        for (const [mask, score] of top)
          for (const f of free) {
            const both = mask | f.mask
            next.set(both, Math.max(next.get(both) ?? 0, score + f.score + 20 * bits(f.mask & ~mask)))
          }
        top = next
        masks = new Set(next.keys())
        free.forEach((f, i) => {
          repeat[i].score += f.score + 20 * bits(f.mask & ~repeat[i].mask)
          repeat[i].mask |= f.mask
        })
      }
      const at = 'board ' + seed
      assert.equal(bits(hit), 9, at + ' symbols without a nudge')
      assert.equal(bits(landed), 7, at + ' cups without a nudge')
      const doors = new Set([...masks].flatMap((m) => unlocked(ids(m))))
      assert.equal(doors.size, 6, at + ' doors ' + [...doors])
      assert.ok(rail >= 6, at + ' rail matters in ' + rail + ' of 20')
      assert.ok(nudged >= 48, at + ' nudge matters in ' + nudged + ' of 80')
      const best = Math.max(...top.values()),
        same = Math.max(...repeat.map((r) => r.score))
      assert.ok(same <= best * 0.85, at + ' repeating scores ' + same + ' of ' + best)
    }
    assert.equal(schedules.length * boards(venue).length, 36)
    assert.equal(table.version, version, 'run npm run shots after changing the physics')
  })
}
