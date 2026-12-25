// How likely a lock is to open, for a player who can read the chalk on the
// glass. The dealer picks locks by these figures and the league prints them, so
// they come from the shots the game really has. For a given glass a chance is
// exact: every ball is followed down every way it can go. Only chalk that is not
// there yet, a friend's, is thrown at random, many times over.
//
// Two players stand in for everybody. The casual one follows any chalk that
// lights something still missing and compares nothing. The careful one follows
// the chalk that lights the most. With nothing to follow the casual one drops a
// ball anywhere, and the careful one down a chute nobody has tried. The dealer
// goes by these two.
//
// The figures on the glass are the button's: what comes of a run in which somebody
// only presses Drop. The page aims by the same function, so the button does what
// is printed on it.
import { allows, halves as looks, type Twist } from './games/twist'
import { shoot } from './shot'

type Dice = (size: number) => number
export interface Shot {
  lane: number
  rail: number
  nudge: number
}
/** The chalk on each of the four balls, as places in `shots`. */
export type Glass = number[][]
/** At most one of them pencilled in for each ball. */
export type Plan = (number | undefined)[]
/** Every way to throw a setup ball. */
export const shots: Shot[] = [0, 1, 2, 3, 4].flatMap((lane) =>
  [-1, 1].flatMap((rail) => [0, 1, -1].map((nudge) => ({ lane, rail, nudge }))),
)
export const shotAt = (s: Shot) => s.lane * 6 + (s.rail > 0 ? 3 : 0) + [0, 1, -1].indexOf(s.nudge)
// A ball nobody aimed is nudged half of the time, one way as often as the other.
const aimless = shots.flatMap((s, i) => (s.nudge ? [i] : [i, i]))

/** Thoughts a player gives a ball while looking round: one is a newcomer's, two a
 * careful player's, four a sharp one's. The best of them is thrown. */
export const thoughts = { casual: 1, careful: 2 }
export type Player = keyof typeof thoughts
/** Whoever goes down the chalk: one of the two, or the button by itself. */
export type Hand = Player | 'button'
/** A friend nobody knows yet: half are newcomers, and one in seven is sharp. */
const friend = (R: Dice) => [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 4, 4, 4][R(20)]

const ones = (m: number): number => (m ? 1 + ones(m & (m - 1)) : 0)
/** Lines Mabel brings a ball up to, when you have not looked at it yourself. */
const phoned = 2

export type Lock = ReturnType<typeof lockOf>
/** What a shot lights of a lock's picture, a bit for every wanted symbol. */
const picked = (rules: Twist, hits: number[]) =>
  (rules.job?.kind === 'picture' ? rules.job.want : []).reduce(
    (m, id, i) => m | (hits.includes(id) ? 1 << i : 0),
    0,
  )
const thrown = (seed: number, rules: Twist, ball: number, { lane, rail, nudge }: Shot) =>
  picked(rules, shoot(seed, ball, lane, rail, nudge).hits)
/** The same for a page, which has no time for all of them. The chalk says what it lights,
 * and any other shot is worked out when somebody asks for it. */
export const lazily = (seed: number, rules: Twist, chalk: (Shot & { ball: number; lit: number[] })[]) =>
  [0, 1, 2, 3].map((ball) => {
    const known: number[] = []
    for (const l of chalk) if (l.ball === ball) known[shotAt(l)] = picked(rules, l.lit)
    return new Proxy(known, {
      get: (_, shot) => (known[Number(shot)] ??= thrown(seed, rules, ball, shots[Number(shot)])),
    })
  })
/** One night's lock, with what each shot lights of its picture. A run on it is one
 * number here: the wanted symbols lit, the chutes used, and whether a nudge is spent. */
export function lockOf(
  seed: number,
  rules: Twist,
  lights = [0, 1, 2, 3].map((ball) => shots.map((shot) => thrown(seed, rules, ball, shot))),
) {
  const want = rules.job?.kind === 'picture' ? rules.job.want : []
  const whole = (1 << want.length) - 1
  const halves = looks(rules)
  const open = new Map<number, boolean[]>()
  /** The shots the house still allows. */
  function free(at: number) {
    const used = at >> 5
    let list = open.get(used)
    if (!list) {
      const chutes = [0, 1, 2, 3, 4].filter((lane) => used & (1 << lane))
      const table = {
        twist: rules,
        phase: 'setup',
        setup: 0,
        tags: [],
        landed: [],
        chutes,
        nudged: used >> 5,
      }
      open.set(used, (list = shots.map((s) => allows(table, s.lane, s.nudge, s.rail))))
    }
    return list
  }
  /** The chute and the nudge that a shot uses up, whatever it lights. */
  const took = (shot: number) =>
    (rules.once ? 1 << (5 + shots[shot].lane) : 0) |
    (rules.nudges !== undefined && shots[shot].nudge ? 1 << 10 : 0)
  const after = (at: number, ball: number, shot: number) => at | lights[ball][shot] | took(shot)
  const gain = (at: number, ball: number, shot: number) => ones(lights[ball][shot] & ~at)

  /** A ball thrown where nobody has been: down a chute without chalk, if there is one. */
  function blind(at: number, chalk: number[]) {
    const may = free(at)
    const any = aimless.filter((shot) => may[shot])
    const untried = any.filter((shot) => !chalk.some((c) => shots[c].lane === shots[shot].lane))
    return untried.length ? untried : any
  }
  /** The shots that take no chute and no nudge which a later line of the plan needs. */
  function spare(at: number, ball: number, plan: Plan) {
    const may = free(at)
    const later = plan
      .slice(ball + 1)
      .flatMap((shot) => (shot !== undefined && may[shot] ? [shots[shot]] : []))
    return shots.map(
      (s, shot) =>
        may[shot] &&
        !later.some(
          (l) => (rules.once && l.lane === s.lane) || (rules.nudges !== undefined && !!l.nudge && !!s.nudge),
        ),
    )
  }
  /** What there is to go down on every ball: the plan's own line, or else the chalk. */
  const ahead = (glass: Glass, plan: Plan) =>
    glass.map((lines, ball) => {
      const mine = plan[ball]
      return mine === undefined ? lines : [mine]
    })
  /** Whether a shot takes something that the quickest sure way through the balls after it
   * needs. It is asked of shots that nobody has seen, so what it lights is not counted on. */
  function blocks(at: number, ball: number, shot: number, glass: Glass, plan: Plan = []) {
    const rest = ahead(glass, plan)
    const now = sure(rest, at, ball + 1)
    return !!now && sure(rest, at | took(shot), ball + 1) !== now
  }
  /** A ball that Drop has no chalk for: a shot without a nudge that nobody has thrown on
   * it, while there is one. What it lights nobody knows, but everybody knows which chute it
   * takes. So where the balls after it can open the lock for certain, plan first and then
   * chalk, it stays out of the chutes of the quickest way they have. */
  function unseen(at: number, ball: number, glass: Glass, plan: Plan = []) {
    const may = spare(at, ball, plan)
    const plain = shots.flatMap((s, shot) => (!s.nudge && may[shot] ? [shot] : []))
    const rest = ahead(glass, plan)
    const ends = new Map<number, number>()
    if (sure(rest, at, ball + 1))
      for (const shot of plain) {
        const left = at | took(shot)
        if (!ends.has(left)) ends.set(left, sure(rest, left, ball + 1) || 5)
      }
    const first = Math.min(...ends.values())
    const safe = ends.size ? plain.filter((shot) => ends.get(at | took(shot)) === first) : plain
    const fresh = safe.filter((shot) => !glass[ball].includes(shot))
    return fresh.length ? fresh : safe
  }
  /** Where Drop goes when nobody touches anything, each as likely as the others. A line
   * pencilled in for this ball comes first. Else it is the chalk that lights the most of
   * what is missing, and of two that light as much the first in the row, unless a later
   * line of the plan needs its chute or the nudge. The page aims by this and by nothing else. */
  function button(at: number, ball: number, glass: Glass, plan: Plan = []) {
    const mine = plan[ball]
    if (mine !== undefined && free(at)[mine]) return [mine]
    const may = spare(at, ball, plan)
    let [best, most] = [-1, 0]
    for (const shot of glass[ball])
      if (may[shot] && gain(at, ball, shot) > most) [best, most] = [shot, gain(at, ball, shot)]
    return most ? [best] : unseen(at, ball, glass, plan)
  }
  /** What a player may throw next, each as likely as the others. */
  function choices(at: number, ball: number, glass: Glass, player: Hand, plan?: Plan) {
    if (player === 'button') return button(at, ball, glass, plan)
    const chalk = glass[ball]
    const may = free(at)
    const good = chalk.filter((shot) => may[shot] && gain(at, ball, shot))
    if (!good.length) return blind(at, player === 'careful' ? chalk : [])
    if (player === 'casual') return good
    const most = Math.max(...good.map((shot) => gain(at, ball, shot)))
    return good.filter((shot) => gain(at, ball, shot) === most)
  }
  /** The chance that a run on this glass opens the lock, and that it ends exactly one symbol
   * short. A plan is the button's: it goes down the lines that are pencilled in. */
  function run(glass: Glass, player: Hand, plan?: Plan): { open: number; short: number } {
    const known = new Map<number, [number, number]>()
    const from = (at: number, ball: number): [number, number] => {
      const missing = whole & ~at
      if (!missing) return [1, 0]
      if (ball === 4) return [0, missing & (missing - 1) ? 0 : 1]
      const key = at * 4 + ball
      let sum = known.get(key)
      if (!sum) {
        const next = choices(at, ball, glass, player, plan)
        sum = [0, 0]
        for (const shot of next) {
          const [open, short] = from(after(at, ball, shot), ball + 1)
          sum[0] += open
          sum[1] += short
        }
        // Shared out at the end, so that what is certain comes to 1 and no hair less.
        sum = [sum[0] / next.length, sum[1] / next.length]
        known.set(key, sum)
      }
      return sum
    }
    const [chance, short] = from(0, 0)
    return { open: chance, short }
  }
  /** The fewest balls that light the whole picture for certain by chalk alone: one
   * line a ball, in order, and a ball may also be thrown away, since there are more
   * chutes than balls and the house never asks for a nudge. So a first ball that nobody
   * has chalk for takes nothing from it, whatever it lights, as long as it stays out of the
   * chutes that the lines need. 0 when there is no such way. It counts from any ball of a
   * run on, `from` being where that run stands. */
  function sure(glass: Glass, from = 0, next = 0): number {
    const ways = new Set([from])
    for (let ball = next; ball < 4; ball++) {
      for (const at of [...ways])
        for (const shot of glass[ball])
          if (free(at)[shot] && gain(at, ball, shot)) ways.add(after(at, ball, shot))
      if ([...ways].some((at) => (at & whole) === whole)) return ball + 1
    }
    return 0
  }
  /** Two balls thrown to look round, from the first ball of a half on. */
  function look(from: number, tries: number, R: Dice) {
    let at = 0
    return [from, from + 1].map((ball) => {
      const may = free(at)
      const some = aimless.filter((shot) => may[shot])
      let best = some[R(some.length)]
      for (let k = 1; k < tries; k++) {
        const shot = some[R(some.length)]
        if (gain(at, ball, shot) > gain(at, ball, best)) best = shot
      }
      at = after(at, ball, best)
      return best
    })
  }
  /** Chalk goes on a glass once, however many people throw it. */
  function chalk(glass: Glass, from: number, thrown: number[]) {
    for (const [i, shot] of thrown.entries()) if (!glass[from + i].includes(shot)) glass[from + i].push(shot)
  }
  /** Mabel rings. Her shots are real ones, picked blind and never to help. She
   * makes up two lines on each ball that the player has not looked at and may see. */
  function ring(glass: Glass, own: number, R: Dice) {
    const may = free(0)
    const some = aimless.filter((shot) => may[shot])
    return glass.map((lines, ball) => {
      const hers: number[] = []
      if (ball === own || ball === own + 1 || ball < halves[0]) return hers
      while (lines.length + hers.length < phoned) {
        const shot = some[R(some.length)]
        if (!lines.includes(shot) && !hers.includes(shot)) hers.push(shot)
      }
      return hers
    })
  }
  /** Whether some way through the chalk that lights the whole picture goes down `line` on
   * `ball`, and would be short of it without. */
  function leads(glass: Glass, ball: number, line: number) {
    // A run so far, and what its other balls have lit.
    let ways = [[0, 0]]
    for (const [i, chalk] of glass.entries()) {
      const next = i === ball ? [] : [...ways]
      for (const [at, rest] of ways)
        for (const shot of i === ball ? [line] : chalk)
          if (free(at)[shot] && gain(at, i, shot))
            next.push([after(at, i, shot), i === ball ? rest : rest | lights[i][shot]])
      ways = next
    }
    return ways.some(([at, rest]) => (at & whole) === whole && rest !== whole)
  }
  /** Mabel rings, and this time she has looked them up. One of her two lines on each ball
   * that the player has not looked at is on a way that opens the lock from this glass. The
   * other is picked blind, and so is which comes first. No lines where there is no such way. */
  function lookUp(glass: Glass, own: number, R: Dice) {
    const may = free(0)
    const some = glass.map((lines) => aimless.filter((shot) => may[shot] && !lines.includes(shot)))
    // A ball 1 of the player's own is no more hers to bring than it is a friend's.
    const dark = [0, 1, 2, 3].filter((ball) => ball !== own && ball !== own + 1 && ball >= halves[0])
    // Every choice of one line for each of those balls, and of these the ones that all lead there.
    const sets = dark.reduce<Glass>(
      (all, ball) => {
        const lit = [...new Set(some[ball])].filter((shot) => lights[ball][shot])
        return all.flatMap((hers) => lit.map((shot) => [...hers, shot]))
      },
      [[]],
    )
    const good = sets.filter((hers) => {
      const on = glass.map((lines, ball) => [...lines, ...hers.filter((_, i) => dark[i] === ball)])
      return hers.every((shot, i) => leads(on, dark[i], shot))
    })
    if (!good.length) return
    const works = good[R(good.length)]
    return glass.map((_, ball) => {
      const one = works[dark.indexOf(ball)]
      if (one === undefined) return []
      const others = some[ball].filter((shot) => shot !== one)
      const other = others[R(others.length)]
      return R(2) ? [one, other] : [other, one]
    })
  }
  /** What the glass is like once `friends` more have looked, on average over many
   * tries: how often the lock opens, and how often there is a certain way in fewer
   * balls than there is now, or one where there was none. `looked` counts who has
   * seen each half so far, and the next friend is given the half fewer have, as the
   * league does it. `hers` counts the lines of Mabel's that are up. They hang last,
   * whoever comes after her, and the button goes by the row. */
  function later(
    glass: Glass,
    own: number,
    o: { friends?: number; looked?: number[]; hers?: number[]; player?: Hand },
    R: Dice,
    times = 200,
  ) {
    const sum = { open: 0, shorter: 0 }
    const most = sure(glass) || 5
    const theirs = glass.map((lines, ball) => lines.slice(0, lines.length - (o.hers?.[ball] ?? 0)))
    for (let i = 0; i < times; i++) {
      const next = theirs.map((lines) => [...lines])
      const [a, b] = o.looked ?? halves.map((from) => Number(from === own))
      const looked = [a, b]
      for (let k = 0; k < (o.friends ?? 0); k++) {
        const half = Number(looked[1] < looked[0])
        looked[half]++
        chalk(next, halves[half], look(halves[half], friend(R), R))
      }
      for (const [ball, lines] of glass.entries())
        for (const shot of lines) if (!next[ball].includes(shot)) next[ball].push(shot)
      sum.open += run(next, o.player ?? 'casual').open / times
      sum.shorter += (sure(next) || 5) < most ? 1 / times : 0
    }
    return sum
  }
  return {
    want,
    whole,
    halves,
    lights,
    after,
    free,
    gain,
    blind,
    unseen,
    blocks,
    button,
    choices,
    run,
    sure,
    look,
    chalk,
    ring,
    lookUp,
    later,
  }
}

/** What a lock does to one kind of player with their own two balls and Mabel's on
 * the glass, for each half they may have looked at. */
export interface Measured {
  open: number
  short: number
  /** Their own two balls already light the whole picture. */
  copied: number
}
export function measure(lock: Lock, player: Player, R: Dice, times: number): Measured[] {
  return lock.halves.map((own) => {
    const sum = { open: 0, short: 0, copied: 0 }
    for (let i = 0; i < times; i++) {
      const glass: Glass = [[], [], [], []]
      const thrown = lock.look(own, thoughts[player], R)
      lock.chalk(glass, own, thrown)
      const seen = thrown.reduce((m, shot, k) => m | lock.lights[own + k][shot], 0)
      for (const [ball, hers] of lock.ring(glass, own, R).entries()) glass[ball].push(...hers)
      const { open, short } = lock.run(glass, player)
      sum.open += open / times
      sum.short += short / times
      sum.copied += seen === lock.whole ? 1 / times : 0
    }
    return sum
  })
}

/** What the dealer asks of a lock, whichever half a player was given to look at.
 *  - A casual player opens it at least half of the time: wins are in reach.
 *  - Neither player ends one symbol short more often than the vault opens. A near
 *    miss is a miss, and nobody is to be kept playing by them.
 *  - A careful player opens it between 60 and 90 times in 100, and their own two
 *    balls light all of it 20 times at most, or the run that counts is a copy.
 * There is no hard night. A lock that is harder alone stopped being harder once
 * three friends had looked, so the paper would have warned of nothing. `slack` is
 * room for a measurement by other dice. */
export const fair = (casual: Measured[], careful: Measured[], slack = 0, copies = 0.2) =>
  [...casual, ...careful].every((m) => m.short <= m.open - slack) &&
  casual.every((m) => m.open >= 0.5 + slack) &&
  careful.every((m) => m.open >= 0.6 + slack && m.open <= 0.9 - slack && m.copied <= copies - slack)
/** How often those two balls may light all of it. Where ball 1 is everybody's own no run
 * is a copy: it starts with a throw that nobody has seen, and two known balls after it can
 * open the lock on ball 3 at the earliest. */
export const copied = (rules: Twist) => (rules.own ? 0.35 : 0.2)
