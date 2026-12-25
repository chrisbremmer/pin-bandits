// The stand-ins: who they are, how they play and how they keep hours. They use
// the league's front door like anybody else, so what they do is replayed and
// their results are earned. scripts/standins.ts seats them in any league, and
// server/demo.mjs in the demo's.
import type { Calls, Daily, Identity } from '../src/league'
import { dice, stroll } from '../src/moves'
import { lockOf, shotAt, shots, type Player } from '../src/odds'
import { advance, start, type Action } from '../src/rules'

/** Thoughts before a ball while looking round, and how they read the glass. */
export const skills: Record<'Newcomer' | 'Regular' | 'Sharp', { thoughts: number; reads: Player }> = {
  Newcomer: { thoughts: 1, reads: 'casual' },
  Regular: { thoughts: 2, reads: 'careful' },
  Sharp: { thoughts: 4, reads: 'careful' },
}
// `late` ones crack the vault after a real player has looked, so that player's
// chalk can be what they follow. `off` is nights missed in seven: a week goes by
// anybody's first four, so the table should show that gaps are free. Three or
// four come on a night, so an evening's glass still leaves something to decide.
export const cast: { name: string; skill: keyof typeof skills; late?: true; off: number }[] = [
  { name: 'Nell', skill: 'Sharp', off: 2 },
  { name: 'Otis', skill: 'Regular', off: 3 },
  { name: 'Pearl', skill: 'Newcomer', off: 1 },
  { name: 'Gus', skill: 'Regular', late: true, off: 4 },
  { name: 'Dot', skill: 'Sharp', late: true, off: 2 },
  { name: 'Lefty', skill: 'Newcomer', off: 3 },
]
export const home = 'Night Shift'
/** Each takes their own nights off, the same ones however often it is asked. */
export const onDuty = (n: number, seat: number) => (n * 3 + seat * 2) % 7 >= cast[seat].off

export type StandIn = (typeof cast)[number] & Identity & { seat: number }
type Ask = <K extends keyof Calls>(op: K, body: Calls[K][0]) => Calls[K][1]
const drop = (shot: number): Action => ({ type: 'drop', ...shots[shot] })
// Their own dice every night, so a second start of the same night is the same night.
const luck = (d: Daily, who: StandIn, run: number) => dice(d.seed + 7919 * (2 * who.seat + run))

/** Two balls to look round, unless they have been. */
export function look(ask: Ask, who: StandIn, day: string) {
  const at = { token: who.token, day }
  const d = ask('daily', at)
  if (d.stage !== 'look') return
  const { from } = ask('play', { ...at, kind: 'look', actions: [] })
  const thrown = lockOf(d.seed, d.rules).look(from, skills[who.skill].thoughts, luck(d, who, 0))
  ask('play', { ...at, kind: 'look', actions: thrown.map(drop) })
}
/** The run that counts, by the chalk on their glass and then through the room.
 * `follow` is somebody whose chalk they would rather use than anybody else's. */
export function crack(ask: Ask, who: StandIn, day: string, follow?: number) {
  const at = { token: who.token, day }
  const d = ask('daily', at)
  if (d.stage !== 'glass') return
  const lock = lockOf(d.seed, d.rules)
  const { lines } = ask('glass', at)
  const R = luck(d, who, 1)
  let lit = 0
  let g = start(d.seed, undefined, d.rules)
  while (g.phase === 'setup') {
    const ball = g.step
    const chalk = lines.filter((l) => l.ball === ball)
    const theirs = chalk.filter((l) => l.id === follow).map(shotAt)
    const helps = theirs.filter((shot) => lock.free(lit)[shot] && lock.lights[ball][shot] & ~lit)
    const next = helps.length ? helps : lock.choices(lit, ball, chalk.map(shotAt), skills[who.skill].reads)
    const shot = next[R(next.length)]
    lit = lock.after(lit, ball, shot)
    g = advance(g, drop(shot))
  }
  ask('play', { ...at, kind: 'crack', actions: stroll(g, R).actions })
}
