// npm run locks                  writes server/locks.json: every lock the dealer may deal
// npm run locks -- odds 42       plays the nights a league would deal and prints what they do
//
// A board is one of 30 (the seed mod 30 fixes its pegs, machines and deflectors)
// and a picture one of those in src/lock.ts. Which of them make a fair lock, and
// under which house rule, is a matter of measurement: src/odds.ts says what is
// asked. Run this again whenever a shot, a picture or a rule for the dealer changes.
import { readFileSync, writeFileSync } from 'node:fs'
import { version } from '../src/challenge'
import { houses, lockRules, pictures, type House } from '../src/lock'
import { dice } from '../src/moves'
import { lockOf, measure, thoughts, verdict, type Glass, type Lock } from '../src/odds'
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
/** Plays the plan on many glasses, and counts how it differs from grabbing the
 * chalk that lights the most: on the first ball, on any ball, and by how much. */
function parted(lock: Lock, friends: number, R: (n: number) => number, times: number) {
  const sum = { first: 0, any: 0, plan: 0, grab: 0, unseen: 0 }
  for (let i = 0; i < times; i++) {
    const own = i % 2 ? 2 : 0
    const glass: Glass = [[], [], [], []]
    lock.chalk(glass, own, lock.look(own, thoughts.careful, R))
    for (let k = 0; k < friends; k++) {
      const from = (own + 2 * (k + 1)) % 4
      lock.chalk(glass, from, lock.look(from, [1, 1, 2, 4][R(4)], R))
    }
    for (const [ball, hers] of lock.ring(glass, own, R).entries()) glass[ball].push(...hers)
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

if (process.argv[2] === 'odds') {
  const { vault } = (await import(String('../server/league.mjs'))) as {
    vault: (secret: string, n: number) => { seed: number; rules: ReturnType<typeof lockRules>; hard: boolean }
  }
  const nights = Number(process.argv[3] ?? 42)
  const R = dice(20261225)
  const deals = Array.from({ length: nights }, (_, n) => vault('odds', 20812 + n))
  const row = (name: string, list: number[]) => console.log(name.padEnd(58) + mean(list).toFixed(3))
  for (const [title, some] of [
    ['All nights', deals],
    ['The hard ones', deals.filter((d) => d.hard)],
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
            const own = i % 2 ? 2 : 0
            const glass: Glass = [[], [], [], []]
            lock.chalk(glass, own, lock.look(own, thoughts[player], R))
            for (let k = 0; k < friends; k++) {
              const from = (own + 2 * (k + 1)) % 4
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
      console.log(
        `  ${friends} friends: the biggest chalk and the plan part on the first ball ${(100 * mean(list.map((x) => x.first))).toFixed(0)}% of nights, ` +
          `on some ball ${(100 * mean(list.map((x) => x.any))).toFixed(0)}%; grabbing opens ${(100 * mean(list.map((x) => x.grab))).toFixed(0)}%, ` +
          `planning ${(100 * mean(list.map((x) => x.plan))).toFixed(0)}%; balls of a good plan where nobody looked ${(100 * mean(list.map((x) => x.unseen))).toFixed(0)}%`,
      )
    }
  }
} else {
  const kind: Record<string, string[]> = {}
  const hard: string[] = []
  const fair: { list: string[]; any: number; casual: number; careful: number }[] = []
  for (const house of Object.keys(houses) as House[]) {
    kind[house] = []
    for (let board = 0; board < boards; board++)
      for (const picture of pictures.keys()) {
        const lock = lockOf(board, lockRules(picture, house, 'reels'))
        const seed = board * 97 + picture
        const both = (times: number, k: number) =>
          [
            measure(lock, 'casual', dice(seed + k), times),
            measure(lock, 'careful', dice(seed - k), times),
          ] as const
        // Most pairs are hopeless, and that shows at once.
        const rough = both(100, 1)
        if (!verdict(...rough, -0.12)) continue
        // A point to spare, so that other dice come to the same verdict.
        const sums = both(6000, 2)
        const found = verdict(...sums, 0.01)
        if (!found || (found === 'hard' && house !== 'none')) continue
        // A lock on which planning hardly ever beats grabbing is no puzzle.
        const { any } = parted(lock, 1, dice(seed), 1500)
        if (any < 0.2) continue
        const list = found === 'kind' ? kind[house] : hard
        list.push(board + '.' + picture)
        const [casual, careful] = sums.map((both) => mean(both.map((m) => m.open)))
        fair.push({ list, any, casual, careful })
      }
  }
  const line = (list: string[]) => JSON.stringify(list.join(' '))
  writeFileSync(
    file,
    `{\n  "version": "${version}",\n  "kind": {\n` +
      Object.entries(kind)
        .map(([house, list]) => `    "${house}": ${line(list)}`)
        .join(',\n') +
      `\n  },\n  "hard": ${line(hard)}\n}\n`,
  )
  for (const [house, list] of [...Object.entries(kind), ['hard', hard] as const]) {
    const at = (v: number) => list.filter((x) => Number(x.split('.')[0]) % 5 === v)
    const faces = new Set(list.map((x) => x.split('.')[1])).size
    const all = fair.filter((x) => x.list === list)
    const share = (k: 'any' | 'casual' | 'careful') => (100 * mean(all.map((x) => x[k]))).toFixed(0) + '%'
    console.log(
      `${house.padEnd(6)} ${String(list.length).padStart(3)} locks, ${faces} pictures, by place ${[0, 1, 2, 3, 4].map((v) => at(v).length).join(' ')}. ` +
        `Casual ${share('casual')}, careful ${share('careful')}, planning parts from grabbing on ${share('any')} of nights`,
    )
  }
}
