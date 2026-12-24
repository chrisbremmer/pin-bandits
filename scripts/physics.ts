// Run with node --import tsx scripts/physics.ts
import { simulate, shift, shoot, schedules, cups, initPhysics, fps, type Path } from '../src/physics'
await initPhysics()
const size = (mask: number) => mask.toString(2).split('1').length - 1
const kinds = [7, 56, 448]
const spread = (m: number) => kinds.every((k) => m & k)
const full = (m: number) => kinds.some((k) => (m & k) === k)
function pack(paths: Path[], volley = false) {
  const mask = paths.flatMap((p) => p.hits).reduce((m, i) => m | (1 << i), 0)
  const value = paths.reduce((v, p) => v + cups[p.cup], 0) + 20 * size(mask)
  const goal = volley ? spread(mask) : full(mask)
  return { mask, value, bonus: value + 100 * Number(goal) }
}
function best(outcomes: ReturnType<typeof pack>[], mask: number) {
  return Math.max(...outcomes.map((o) => o.bonus + 30 * size(o.mask & mask)))
}
for (const seed of schedules.keys()) {
  const rows = schedules[seed].map((_, i) =>
    Array.from({ length: 10 }, (_, j) => shoot(seed, i, j >> 1, j % 2 ? 1 : -1)),
  )
  const masks = new Set<number>()
  const doors = Array(6).fill(0)
  let top = 0
  for (const a of rows[0])
    for (const b of rows[1])
      for (const c of rows[2])
        for (const d of rows[3]) {
          const { mask, value } = pack([a, b, c, d])
          top = Math.max(top, value)
          masks.add(mask)
          const all = spread(mask)
          const open = [7, 448, 56].map((k) => (k & mask) === k).concat(true, all, all && size(mask) >= 5)
          open.forEach((v, i) => (doors[i] += Number(v)))
        }
  const repeated = Math.max(...rows[0].map((_, j) => pack(rows.slice(0, 4).map((row) => row[j])).value))
  const quiet = [],
    volley = []
  for (const a of rows[4]) for (const b of rows[5]) for (const c of rows[6]) quiet.push(pack([a, b, c]))
  for (const line of [
    [0, 2, 4],
    [1, 2, 3],
  ])
    for (let r = 0; r < 2; r++)
      volley.push(
        pack(
          line.map((i) => rows[7][2 * i + r]),
          true,
        ),
      )
  const wins = [0, 0, 0]
  for (const mask of masks) wins[1 + Math.sign(best(volley, mask) - best(quiet, mask))]++
  console.log(
    seed,
    'unlocks',
    doors.join('/'),
    'setup peak, repeat',
    top,
    repeated,
    'quiet/tie/volley wins by mask',
    wins.join('/'),
  )
}
const histogram = Array(7).fill(0)
let min = Infinity,
  max = 0,
  total = 0
const count = 10000
for (let i = 0; i < count; i++) {
  const seed = Math.floor(i / 90) % schedules.length,
    step = Math.floor(i / 10) % 9,
    lane = (i % 10) >> 1,
    rail = i % 2 ? 1 : -1
  const p = simulate(shift(seed, step), lane, rail)
  const ref = shoot(seed, step, lane, rail)
  if (
    p.cup !== ref.cup ||
    p.hits.join() !== ref.hits.join() ||
    p.frames.length !== ref.frames.length ||
    p.frames.some((q, j) => q.x !== ref.frames[j].x || q.y !== ref.frames[j].y)
  )
    throw Error('Replay drift at ' + i)
  const duration = (p.frames.length - 1) / fps
  min = Math.min(min, duration)
  max = Math.max(max, duration)
  total += duration
  histogram[p.cup]++
}
console.log(count, 'shots, cup histogram', histogram, 'duration min/mean/max', min, total / count, max)
