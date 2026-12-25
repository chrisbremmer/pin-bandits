// npm run twists   what each twist does to scores, doors and aim
//
// A twist earns its place by moving the aim. This prints, for every twist in
// the catalogue, the heist totals of a casual and a sharp player, how often
// each door stood open when the vault did, and on how many of the 30 boards
// the best first drop is a different one than in the printed game.
import { initPhysics } from '../src/physics'
import { advance, atTunnels, start, titles, type Action, type Game, type Mode } from '../src/rules'
import { counts } from '../src/games/setup'
import {
  chuteShut,
  jobMet,
  jobProgress,
  nudgesLeft,
  openDoors,
  rate,
  twists,
  type Twist,
} from '../src/games/twist'
await initPhysics()

let s = 0
function R(n: number) {
  s = (s + 0x6d2b79f5) | 0
  let t = Math.imul(s ^ (s >>> 15), 1 | s)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
}
// Casual bonus means from BALANCE.md: what a door is worth before tonight's rate.
const mean: Record<Mode, number> = {
  motherlode: 1512,
  reels: 662,
  diamond: 654,
  dynamite: 639,
  wheel: 524,
  getaway: 439,
}
const modes = Object.keys(mean) as Mode[]
const behind: Mode[] = ['reels', 'diamond', 'dynamite']
const doorWorth = (t: Twist | null, m: Mode) => (mean[m] * rate(t, m)) / 100
const pick = (g: Game) =>
  openDoors(g.tags, g.twist).reduce((a, b) => (doorWorth(g.twist, b) > doorWorth(g.twist, a) ? b : a))

/** What a sharp player reads off a checkpoint, as in the bankroll report: the
 * points banked, 25 a tag and 20 an open door. Under a twist a tag is worth
 * what its own door pays tonight, nothing if that door is bricked up, and an
 * unfinished job counts for the share of it that is done. */
function worth(h: Game) {
  const t = h.twist
  const tags = counts(h.tags).reduce(
    (n, c, i) => n + (t?.shut?.includes(behind[i]) ? 0 : (c * 25 * rate(t, behind[i])) / 100),
    0,
  )
  const job = t?.job
  const { have, need } = job ? jobProgress(job, h) : { have: 0, need: 1 }
  const owed = job && !jobMet(job, h) ? (job.pay * have) / need : 0
  return h.setup + tags + 20 * openDoors(h.tags, t).length + owed
}
const drops = (g: Game) =>
  [0, 1, 2, 3, 4]
    .filter((lane) => !chuteShut(g, lane))
    .flatMap((lane) =>
      [-1, 1].flatMap((rail) =>
        (nudgesLeft(g) > 0 ? [0, 1, -1] : [0]).map((nudge): Action => ({ type: 'drop', lane, rail, nudge })),
      ),
    )
function next(g: Game): Action {
  switch (g.phase) {
    case 'getaway':
    case 'gold':
      return { type: 'volley', wide: !!R(2), rail: R(2) ? 1 : -1 }
    case 'gild':
      return { type: 'gild', cup: R(7) }
    case 'chase':
      return { type: 'steer', lane: R(3) }
    case 'reels':
      return { type: 'spin' }
    case 'wheel':
      return { type: 'wheel' }
    case 'diamond':
      return g.offer.length ? { type: 'upgrade', tool: g.offer[R(g.offer.length)] } : { type: 'respin' }
    case 'dynamite': {
      if (atTunnels(g)) return { type: 'tunnel', room: R(3) }
      const sealed = (g.tunnel < 0 ? g.safes : g.chamber).flatMap((n, i) => (n ? [] : [i]))
      return { type: 'pick', index: sealed[R(sealed.length)] }
    }
    default:
      throw Error(g.phase)
  }
}
/** One heist. Skill is how many shots the player can tell apart before
 * dropping: one for a casual player, four for a sharp one. */
function heist(twist: Twist | null, skill: number) {
  let g = start(R(2 ** 31), undefined, twist)
  while (g.phase === 'setup') {
    const free = [0, 1, 2, 3, 4].filter((lane) => !chuteShut(g, lane))
    let best = g,
      top = -1
    for (let j = 0; j < skill; j++) {
      const shot = { lane: free[R(free.length)], rail: R(2) ? 1 : -1, nudge: [0, 0, 1, -1][R(4)] }
      const h = advance(g, { type: 'drop', ...shot, nudge: nudgesLeft(g) > 0 ? shot.nudge : 0 })
      if (worth(h) > top) [best, top] = [h, worth(h)]
    }
    g = best
  }
  const open = openDoors(g.tags, g.twist)
  // Casual players take a random open door half of the time.
  g = advance(g, { type: 'choose', mode: skill === 1 && R(2) ? open[R(open.length)] : pick(g) })
  if (g.mode === 'getaway' && R(2)) g = advance(g, { type: 'chase' })
  while (g.phase !== 'done') g = advance(g, next(g))
  return { total: g.setup + g.bonus, open }
}
const name = (a: Action) => JSON.stringify(a)
/** Every first drop that is as good as any other on this board. */
function aim(seed: number, twist: Twist | null) {
  const g = start(seed, undefined, twist)
  const scored = drops(g).map((a) => [name(a), worth(advance(g, a))] as const)
  const top = Math.max(...scored.map(([, n]) => n))
  return scored.filter(([, n]) => n === top).map(([a]) => a)
}
/** The whole setup taken one best drop at a time. */
function line(seed: number, twist: Twist | null) {
  let g = start(seed, undefined, twist)
  while (g.phase === 'setup')
    g = drops(g)
      .map((a) => advance(g, a))
      .reduce((a, b) => (worth(b) > worth(a) ? b : a))
  return g.actions.map(name)
}

const heists = Number(process.env.PB_HEISTS ?? 4000)
const boards = Array.from({ length: 30 }, (_, i) => i)
const plain = { aims: boards.map((b) => aim(b, null)), lines: boards.map((b) => line(b, null)) }
function row(twist: Twist | null) {
  const people = [1, 4].map((skill) => {
    // The same boards and the same luck for every twist.
    s = 20261224
    const runs = Array.from({ length: heists }, () => heist(twist, skill))
    const totals = runs.map((r) => r.total).sort((a, b) => a - b)
    return {
      mean: totals.reduce((a, b) => a + b, 0) / heists,
      spread: [0.1, 0.5, 0.9].map((q) => totals[Math.floor(q * heists)]).join(' / '),
      open: (m: Mode) => runs.filter((r) => r.open.includes(m)).length / heists,
    }
  })
  // The aim has moved when no first drop that was best in the printed game is still best.
  const moved = boards.filter((b) => !aim(b, twist).some((a) => plain.aims[b].includes(a))).length
  // A three-drop twist is compared over the drops it has.
  const rerouted = boards.filter((b) => line(b, twist).some((a, i) => a !== plain.lines[b][i])).length
  return { twist, people, moved, rerouted }
}
const base = row(null)
const pct = (n: number) => Math.round(100 * n) + '%'
const shift = (n: number, was: number) =>
  (n >= was ? '+' : '−') + Math.abs(Math.round((100 * n) / was - 100)) + '%'
const doors = modes.filter((m) => m !== 'getaway').reverse()
console.log(
  `${heists} heists a row, the same boards and luck for each. Casual tells no shots apart, Sharp picks the best of four by score plus tag value.\n`,
)
console.log(
  `| Twist | Casual mean | p10 / p50 / p90 | Sharp mean | p10 / p50 / p90 | ${doors.map((m) => titles[m]).join(' | ')} | First drop moves | Route moves |`,
)
console.log('|---|---:|---:|---:|---:|' + doors.map(() => '---:|').join('') + '---:|---:|')
for (const r of [base, ...twists.map(row)]) {
  const [casual, sharp] = r.people
  const than = (p: typeof casual, i: number) =>
    Math.round(p.mean) + (r.twist ? ' (' + shift(p.mean, base.people[i].mean) + ')' : '')
  console.log(
    `| ${r.twist?.name ?? 'No twist'} | ${than(casual, 0)} | ${casual.spread} | ${than(sharp, 1)} | ${sharp.spread} | ${doors
      .map((m) => (r.twist?.shut?.includes(m) ? 'shut' : pct(casual.open(m)) + ' / ' + pct(sharp.open(m))))
      .join(' | ')} | ${r.twist ? r.moved + ' of 30' : '—'} | ${r.twist ? r.rerouted + ' of 30' : '—'} |`,
  )
}
console.log(
  '\nDoors: how often each stood open when the vault did, casual / sharp. First drop moves: boards where no best first drop of the printed game is still a best one. Route moves: boards where the four best drops, taken one at a time, are not the same four.',
)
