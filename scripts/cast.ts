// The stand-ins: who they are, how they play and how they keep hours. They use
// the league's front door like anybody else, so what they do is replayed and
// their results are earned. scripts/standins.ts seats them in any league, and
// server/demo.mjs in the demo's.
import type { Calls, Daily, Identity } from '../src/league'
import { dice } from '../src/moves'
import { lockOf, shotAt, shots, type Glass, type Lock } from '../src/odds'
import { advance, start, type Action } from '../src/rules'
import { pencil, planner } from './plan'

/** Where a run stands, the chalk they took in, and what a friend of theirs threw. */
interface Run {
  lock: Lock
  glass: Glass
  friend: Glass
  at: number
  ball: number
}
// Everybody plays in a way of their own, the same one every night, so a crew gets to
// know its people. A way gives the shots they might throw next, each as likely as the
// others. Nobody knows what a shot does before somebody has thrown it.
export const ways = {
  /** Pencils in all the balls that are left, and then throws. */
  Planner({ lock, glass, at, ball }) {
    const { plan, end } = pencil(lock, glass, at, ball)
    if (plan[ball] !== undefined) return [plan[ball]]
    // A ball the plan has no use for goes down a chute it can spare.
    const blind = lock.blind(at, glass[ball])
    const spare = blind.filter((shot) => lock.free(end)[shot])
    return spare.length ? spare : blind
  },
  /** Takes the biggest chalk there is, whatever that leaves for later. */
  Grabber: ({ lock, glass, at, ball }) => lock.choices(at, ball, glass[ball], 'careful'),
  /** Goes down a friend's chalk wherever it helps. */
  Copycat({ lock, glass, friend, at, ball }) {
    const helps = friend[ball].filter((shot) => lock.free(at)[shot] && lock.lights[ball][shot] & ~at)
    return helps.length ? helps : lock.choices(at, ball, glass[ball], 'casual')
  },
  /** Is there first and goes in at once, by the little chalk there is. */
  Hasty: ({ lock, glass, at, ball }) => lock.choices(at, ball, glass[ball], 'casual'),
  /** Throws where nobody has been, while the chalk leaves a fair way in after that. */
  Scout({ lock, glass, at, ball }) {
    const { value, next } = planner(lock, glass)
    // Nobody knows what such a ball will light, so it is counted as if it lit nothing.
    const left = (shot: number) =>
      value(lock.after(at, ball, shot) & ~(lock.lights[ball][shot] & ~at), ball + 1)
    const fresh = lock.blind(at, glass[ball]).filter((shot) => !glass[ball].includes(shot))
    const most = Math.max(...fresh.map(left))
    return most < 0.3 * value(at, ball) ? next(at, ball) : fresh.filter((shot) => left(shot) === most)
  },
  /** Saves it for the very last ball, or tries to. */
  Showman: ({ lock, glass, at, ball }) => planner(lock, glass, (balls) => Number(balls === 4)).next(at, ball),
} satisfies Record<string, (run: Run) => number[]>

// `thoughts` before a ball while looking round. `late` ones crack the vault after a real
// player has looked, so that player's chalk is there to read. `off` is nights missed in
// seven: a week goes by anybody's first four, so the table should show that gaps are free.
// Five or six come on a night. With fewer, all who open it often finish on the same ball.
export const cast: { name: string; way: keyof typeof ways; thoughts: number; late?: true; off: number }[] = [
  { name: 'Nell', way: 'Planner', thoughts: 2, late: true, off: 1 },
  { name: 'Otis', way: 'Grabber', thoughts: 2, off: 1 },
  { name: 'Pearl', way: 'Copycat', thoughts: 1, late: true, off: 0 },
  { name: 'Gus', way: 'Hasty', thoughts: 2, off: 1 },
  { name: 'Wren', way: 'Scout', thoughts: 1, off: 0 },
  { name: 'Lefty', way: 'Showman', thoughts: 1, off: 0 },
]
export const home = 'Night Shift'
/** Each takes their own nights off, the same ones however often it is asked. */
export const onDuty = (n: number, seat: number) => (n * 3 + seat * 2) % 7 >= cast[seat].off

export type StandIn = (typeof cast)[number] & Identity & { seat: number }
type Ask = <K extends keyof Calls>(op: K, body: Calls[K][0]) => Calls[K][1]
const drop = (shot: number): Action => ({ type: 'drop', ...shots[shot] })
// Their own dice every night, so a second start of the same night is the same night.
const luck = (d: Daily, who: StandIn, run: number) => dice(d.seed + 7919 * (2 * who.seat + run))

/** Who comes on a night, in order. The places turn over, but whoever is hasty is there first. */
export function comers(crowd: StandIn[], n: number) {
  const here = crowd.map((_, i) => crowd[(i + n) % crowd.length]).filter((who) => onDuty(n, who.seat))
  return here.sort((a, b) => Number(b.way === 'Hasty') - Number(a.way === 'Hasty'))
}
/** Two balls to look round, unless they have been. Whoever is hasty then goes straight in. */
export function look(ask: Ask, who: StandIn, day: string) {
  const at = { token: who.token, day }
  const d = ask('daily', at)
  if (d.stage === 'look') {
    const { from } = ask('play', { ...at, kind: 'look', actions: [] })
    const thrown = lockOf(d.seed, d.rules).look(from, who.thoughts, luck(d, who, 0))
    ask('play', { ...at, kind: 'look', actions: thrown.map(drop) })
  }
  if (who.way === 'Hasty') crack(ask, who, day)
}
/** The run that counts, by the chalk on their glass. */
export function crack(ask: Ask, who: StandIn, day: string) {
  const at = { token: who.token, day }
  const d = ask('daily', at)
  if (d.stage !== 'glass') return
  const lock = lockOf(d.seed, d.rules)
  const R = luck(d, who, 1)
  const { lines } = ask('glass', at)
  const chalk = (some: typeof lines): Glass =>
    [0, 1, 2, 3].map((ball) => some.filter((l) => l.ball === ball).map(shotAt))
  // Nobody takes in a whole glass. Three in ten of other people's lines go past them.
  const glass = chalk(lines.filter((l) => l.you || R(10) < 7))
  // The friend is a real player if there is one, and else the first on the glass.
  const friends = lines.filter((l) => l.id && !l.you)
  const mate = friends.find((l) => !l.standin) ?? friends[0]
  const friend = chalk(friends.filter((l) => l.id === mate.id))
  let lit = 0
  let g = start(d.seed, undefined, d.rules)
  while (g.phase === 'setup') {
    const next = ways[who.way]({ lock, glass, friend, at: lit, ball: g.step })
    const shot = next[R(next.length)]
    lit = lock.after(lit, g.step, shot)
    g = advance(g, drop(shot))
  }
  ask('play', { ...at, kind: 'crack', actions: g.actions })
}
