// npm run locks                  writes server/locks.json: every lock the dealer may deal
// npm run locks -- house own     measures one house rule again and keeps the rest of the file
// npm run locks -- odds 42       plays the nights a league would deal and prints what they do
// npm run locks -- own 60        plays as many nights with a ball of one's own as without
//
// A board is one of 30 (the seed mod 30 fixes its pegs, machines and deflectors)
// and a picture one of those in src/lock.ts. Which of them make a fair lock, and
// under which house rule, is a matter of measurement: src/odds.ts says what is
// asked. Run this again whenever a shot, a picture or a rule for the dealer changes.
import { readFileSync, writeFileSync } from 'node:fs'
import { version } from '../src/challenge'
import { houses, lockRules, pictures, type House } from '../src/lock'
import { dice } from '../src/moves'
import type { Twist } from '../src/games/twist'
import { copied, fair, lockOf, measure, thoughts, type Glass, type Lock } from '../src/odds'
import { supply } from '../src/shot'
import { boards, reader } from '../worker/shots'

const file = new URL('../server/locks.json', import.meta.url)
const table = JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8'))
if (table.version !== version) throw Error('Run npm run shots first.')
supply(reader(table.shots))
const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length

/** Somebody who plans all four balls: the chance of opening from here if every
 * ball goes where it does most for the whole run. A shot nobody has seen is
 * worth what such a shot does on average. */
function planner(lock: Lock, glass: Glass) {
  const known = new Map<number, number>()
  const blind = (at: number, ball: number) =>
    mean(lock.blind(at, glass[ball]).map((shot) => value(lock.after(at, ball, shot), ball + 1)))
  const chalked = (at: number, ball: number) => glass[ball].filter((shot) => lock.free(at)[shot])
  function value(at: number, ball: number): number {
    // A hair less for every ball, so of two sure plans the quicker one wins.
    if ((at & lock.whole) === lock.whole) return 1 - ball / 1000
    if (ball === 4) return 0
    const key = at * 4 + ball
    let best = known.get(key)
    if (best === undefined) {
      const sure = chalked(at, ball).map((shot) => value(lock.after(at, ball, shot), ball + 1))
      known.set(key, (best = Math.max(blind(at, ball), ...sure)))
    }
    return best
  }
  /** What the grabber's next ball is worth to a planner. */
  function grabbed(at: number, ball: number) {
    const next = lock.choices(at, ball, glass[ball], 'careful')
    return mean(next.map((shot) => value(lock.after(at, ball, shot), ball + 1)))
  }
  return { value, blind, chalked, grabbed }
}
/** The chalk a careful player has once `friends` have looked, and Mabel has rung. */
function chalked(lock: Lock, own: number, friends: number, R: (n: number) => number) {
  const glass: Glass = [[], [], [], []]
  lock.chalk(glass, own, lock.look(own, thoughts.careful, R))
  for (let k = 0; k < friends; k++) {
    const from = lock.halves[(lock.halves.indexOf(own) + k + 1) % 2]
    lock.chalk(glass, from, lock.look(from, [1, 1, 2, 4][R(4)], R))
  }
  for (const [ball, hers] of lock.ring(glass, own, R).entries()) glass[ball].push(...hers)
  return glass
}
/** How often that chalk has a certain way in, by the balls it takes, and how often
 * three more friends bring a shorter one. The offer on the glass says so when it is
 * three times in ten or more for the chalk that is there. */
function certain(lock: Lock, friends: number, R: (n: number) => number, times: number) {
  const sum = { ways: [0, 0, 0, 0, 0], shorter: 0 }
  for (let i = 0; i < times; i++) {
    const own = lock.halves[i % 2]
    const glass = chalked(lock, own, friends, R)
    sum.ways[lock.sure(glass)] += 1 / times
    sum.shorter += lock.later(glass, own, { friends: 3 }, R, 20).shorter / times
  }
  return sum
}
/** Plays the plan on many glasses, and counts how it differs from grabbing the
 * chalk that lights the most: on the first ball, on any ball, and by how much. */
function parted(lock: Lock, friends: number, R: (n: number) => number, times: number) {
  const sum = { first: 0, any: 0, plan: 0, grab: 0, unseen: 0 }
  for (let i = 0; i < times; i++) {
    const glass = chalked(lock, lock.halves[i % 2], friends, R)
    const p = planner(lock, glass)
    sum.plan += p.value(0, 0) / times
    sum.grab += lock.run(glass, 'careful').open / times
    let at = 0,
      apart = false,
      unseen = 0,
      ball = 0
    for (; ball < 4 && (at & lock.whole) !== lock.whole; ball++) {
      const best = p.value(at, ball)
      if (best - p.grabbed(at, ball) > 0.02 && !apart) {
        apart = true
        sum.any += 1 / times
        if (!ball) sum.first += 1 / times
      }
      const sure = p
        .chalked(at, ball)
        .find((shot) => p.value(lock.after(at, ball, shot), ball + 1) >= best - 1e-9)
      if (sure === undefined) unseen++
      const next = lock.blind(at, glass[ball])
      at = lock.after(at, ball, sure ?? next[R(next.length)])
    }
    sum.unseen += unseen / ball / times
  }
  return sum
}

/** A run that counts, as the shots that were thrown: by the casual player, or by somebody
 * who plans. Where no line is worth following, a planner takes a chute that the rest of
 * the plan can spare. What such a ball will light nobody knows. */
function thrown(
  lock: Lock,
  glass: Glass,
  plan: ReturnType<typeof planner> | undefined,
  R: (n: number) => number,
) {
  const run: number[] = []
  for (let at = 0; run.length < 4 && (at & lock.whole) !== lock.whole;) {
    const ball = run.length
    let next = lock.choices(at, ball, glass[ball], 'casual')
    if (plan) {
      const best = plan.value(at, ball) - 1e-9
      const worth = (shot: number, lit = 0) => plan.value(lock.after(at, ball, shot) & ~lit, ball + 1)
      next = plan.chalked(at, ball).filter((shot) => worth(shot) >= best)
      if (!next.length) {
        const blind = lock.blind(at, glass[ball])
        const left = blind.map((shot) => worth(shot, lock.lights[ball][shot] & ~at))
        next = blind.filter((_, i) => left[i] >= Math.max(...left) - 1e-9)
      }
    }
    run.push(next[R(next.length)])
    at = lock.after(at, ball, run[ball])
  }
  return run
}
const lit = (lock: Lock, run: number[]) => run.reduce((at, shot, ball) => lock.after(at, ball, shot), 0)
const opens = (lock: Lock, run: number[]) => (lit(lock, run) & lock.whole) === lock.whole

/** The calendar of the league in this script. */
async function dealt(nights: number, some: (rules: Twist) => unknown = () => true) {
  const { vault } = (await import(String('../server/league.mjs'))) as {
    vault: (secret: string, n: number) => { seed: number; rules: Twist }
  }
  const list: ReturnType<typeof vault>[] = []
  for (let n = 20812; list.length < nights; n++) {
    const night = vault('odds', n)
    if (some(night.rules)) list.push(night)
  }
  return list
}

if (process.argv[2] === 'own') {
  const nights = Number(process.argv[3] ?? 60)
  const share = (n: number, of: number) => (of ? ((100 * n) / of).toFixed(0) + '%' : '-').padStart(5)
  for (const own of [true, false]) {
    const deals = await dealt(nights, (rules) => !!rules.own === own)
    const locks = deals.map((d) => lockOf(d.seed, d.rules))
    const R = dice(20261225)
    /** The glass of each of these players, once all of them have looked and Mabel has rung. */
    const glasses = (lock: Lock, looks: { half: number; thoughts: number }[], many = 1) => {
      const chalk = looks.map(
        ({ half, thoughts }) => [half, lock.look(lock.halves[half], thoughts, R)] as const,
      )
      return looks.slice(0, many).map(({ half }) => {
        const glass: Glass = [[], [], [], []]
        for (const [on, two] of chalk) lock.chalk(glass, lock.halves[on], two)
        for (const [ball, hers] of lock.ring(glass, lock.halves[half], R).entries()) glass[ball].push(...hers)
        return glass
      })
    }
    console.log(`\n${nights} nights ${own ? 'on which ball 1 is your own' : 'of the others'}`)
    console.log(
      '                      opens   on ball 1    2    3    4   a certain way  balls off the chalk  runs with one',
    )
    for (const player of ['casual', 'planning'] as const)
      for (const friends of [0, 1, 3, 7]) {
        const mind = player === 'casual' ? thoughts.casual : thoughts.careful
        const on = [0, 0, 0, 0, 0]
        let [runs, sure, balls, off, any] = [0, 0, 0, 0, 0]
        for (const lock of locks)
          for (let i = 0; i < 100; i++) {
            const others = Array.from({ length: friends }, (_, k) => ({
              half: (i + k + 1) % 2,
              thoughts: [1, 1, 1, 2, 2, 4][R(6)],
            }))
            const [glass] = glasses(lock, [{ half: i % 2, thoughts: mind }, ...others])
            const run = thrown(lock, glass, player === 'casual' ? undefined : planner(lock, glass), R)
            const fresh = run.filter((shot, ball) => !glass[ball].includes(shot)).length
            on[opens(lock, run) ? run.length : 0]++
            runs++
            sure += lock.sure(glass) ? 1 : 0
            balls += run.length
            off += fresh
            any += fresh ? 1 : 0
          }
        console.log(
          `  ${player.padEnd(8)} ${friends} friends  ${share(runs - on[0], runs)}       ${on
            .slice(1)
            .map((n) => share(n, runs))
            .join('')}` +
            `           ${share(sure, runs)}                ${share(off, balls)}          ${share(any, runs)}`,
        )
      }
    // Four friends who have all looked, and go in by the same chalk.
    for (const player of ['casual', 'planning'] as const) {
      let [crews, all, same] = [0, 0, 0]
      for (const lock of locks)
        for (let i = 0; i < 50; i++) {
          const looks = [0, 1, 0, 1].map((half) => ({
            half,
            thoughts: player === 'casual' ? thoughts.casual : thoughts.careful,
          }))
          const ends = glasses(lock, looks, 4).map((glass) => {
            const run = thrown(lock, glass, player === 'casual' ? undefined : planner(lock, glass), R)
            return opens(lock, run) ? run.length : 0
          })
          crews++
          if (!ends.includes(0)) all++
          if (ends[0] && new Set(ends).size === 1) same++
        }
      console.log(
        `  a ${player} crew of four: all of them open it on ${share(all, crews).trim()} of nights, and then all on the same ball ${share(same, all).trim()} of the time`,
      )
    }
  }
} else if (process.argv[2] === 'odds') {
  const nights = Number(process.argv[3] ?? 60)
  const R = dice(20261225)
  const deals = await dealt(nights)
  const row = (name: string, list: number[]) => console.log(name.padEnd(58) + mean(list).toFixed(3))
  const percent = (list: number[]) => (100 * mean(list)).toFixed(0) + '%'
  for (const [title, some] of [
    ['All nights', deals],
    ['No second rule', deals.filter((d) => !d.rules.nudges && !d.rules.rail && !d.rules.own)],
    ['One nudge', deals.filter((d) => d.rules.nudges)],
    ['The tilt is stuck', deals.filter((d) => d.rules.rail)],
    ['Ball 1 is your own', deals.filter((d) => d.rules.own)],
  ] as const) {
    const locks = some.map((d) => lockOf(d.seed, d.rules))
    console.log(`\n${title}: ${locks.length}`)
    for (const player of ['casual', 'careful'] as const) {
      const glasses = (friends: number, mabel: boolean) =>
        locks.map((lock) => {
          let open = 0
          let short = 0
          const times = 400
          for (let i = 0; i < times; i++) {
            const own = lock.halves[i % 2]
            const glass: Glass = [[], [], [], []]
            lock.chalk(glass, own, lock.look(own, thoughts[player], R))
            for (let k = 0; k < friends; k++) {
              const from = lock.halves[(i + k + 1) % 2]
              lock.chalk(glass, from, lock.look(from, [1, 1, 1, 2, 2, 4][R(6)], R))
            }
            if (mabel)
              for (const [ball, hers] of lock.ring(glass, own, R).entries()) glass[ball].push(...hers)
            const chance = lock.run(glass, player)
            open += chance.open / times
            short += chance.short / times
          }
          return { open, short }
        })
      const print = (name: string, list: { open: number; short: number }[]) =>
        console.log(
          `  ${player.padEnd(8)} ${name.padEnd(34)} opens ${(100 * mean(list.map((x) => x.open))).toFixed(0)}% ` +
            `(${(100 * Math.min(...list.map((x) => x.open))).toFixed(0)} to ${(100 * Math.max(...list.map((x) => x.open))).toFixed(0)}), ` +
            `one short ${(100 * mean(list.map((x) => x.short))).toFixed(0)}%`,
        )
      print('own two balls only', glasses(0, false))
      print('and Mabel', glasses(0, true))
      for (const friends of [1, 3, 7])
        print(`and Mabel, ${friends} friend${friends > 1 ? 's' : ''}`, glasses(friends, true))
      row(
        `  ${player.padEnd(8)} own look already lights the picture`,
        locks.flatMap((lock) => measure(lock, player, R, 1000).map((m) => m.copied)),
      )
    }
    for (const friends of [0, 1, 3]) {
      const list = locks.map((lock) => parted(lock, friends, R, 300))
      const part = (k: keyof (typeof list)[number]) => percent(list.map((x) => x[k]))
      console.log(
        `  ${friends} friends: the biggest chalk and the plan part on the first ball ${part('first')} of nights, ` +
          `on some ball ${part('any')}; grabbing opens ${part('grab')}, ` +
          `planning ${part('plan')}; balls of a good plan where nobody looked ${part('unseen')}`,
      )
      const sure = locks.map((lock) => certain(lock, friends, R, 100))
      const [none, , two, three, four] = [0, 1, 2, 3, 4].map((ball) => percent(sure.map((x) => x.ways[ball])))
      console.log(
        `     a certain way in two balls ${two}, in three ${three}, in four ${four}, none ${none}; ` +
          `three more friends bring a shorter one ${percent(sure.map((x) => x.shorter))}`,
      )
    }
  }
} else {
  const only = process.argv[2] === 'house' ? process.argv[3] : undefined
  const kept = JSON.parse(readFileSync(file, 'utf8')).fair
  const found: Record<string, { lock: string; any: number; casual: number; careful: number }[]> = {}
  for (const house of Object.keys(houses) as House[]) {
    if (only && house !== only) continue
    found[house] = []
    for (let board = 0; board < boards; board++)
      for (const picture of pictures.keys()) {
        const lock = lockOf(board, lockRules(picture, house))
        const seed = board * 97 + picture
        const both = (times: number, k: number) =>
          [
            measure(lock, 'casual', dice(seed + k), times),
            measure(lock, 'careful', dice(seed - k), times),
          ] as const
        // Most pairs are hopeless, and that shows at once. Many of the rest show it soon.
        const copies = copied(lockRules(picture, house))
        if (!fair(...both(100, 1), -0.12, copies) || !fair(...both(600, 3), -0.05, copies)) continue
        // A point to spare, so that other dice come to the same verdict.
        const sums = both(6000, 2)
        if (!fair(...sums, 0.01, copies)) continue
        // A lock on which planning hardly ever beats grabbing is no puzzle.
        const { any } = parted(lock, 1, dice(seed), 1500)
        if (any < 0.2) continue
        const [casual, careful] = sums.map((both) => mean(both.map((m) => m.open)))
        found[house].push({ lock: board + '.' + picture, any, casual, careful })
      }
  }
  const lines = Object.keys(houses).map(
    (house) => `    "${house}": ${JSON.stringify(found[house]?.map((x) => x.lock).join(' ') ?? kept[house])}`,
  )
  writeFileSync(file, `{\n  "version": "${version}",\n  "fair": {\n${lines.join(',\n')}\n  }\n}\n`)
  for (const [house, list] of Object.entries(found)) {
    const at = list.map((x) => x.lock.split('.').map(Number))
    const places = [0, 1, 2, 3, 4].map((v) => at.filter(([board]) => board % 5 === v).length)
    const share = (k: 'any' | 'casual' | 'careful') => (100 * mean(list.map((x) => x[k]))).toFixed(0) + '%'
    console.log(
      `${house.padEnd(6)} ${String(list.length).padStart(3)} locks, ${new Set(at.map(([, picture]) => picture)).size} pictures, by place ${places.join(' ')}. ` +
        `Casual ${share('casual')}, careful ${share('careful')}, planning parts from grabbing on ${share('any')} of nights`,
    )
  }
}
