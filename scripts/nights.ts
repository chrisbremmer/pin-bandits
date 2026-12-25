// npm run nights          how a night's job plays for the people in scripts/crew.ts
// npm run nights -- fit   the three sums that come nearest to its goals, and how they play
// npm run nights -- lines what they would send to a chat, to be read one after the other
//
// A night's job is three vaults, one go that counts and one set of sums for everybody.
// What friends compare is how many names each of them paid, and then the alarms it
// cost. So the sums are right when people who play alike still come home with different
// results, when somebody new pays a name on nearly every night, and when the third name
// is news for everybody else. Every night here is the job of a date, the same for all
// of them, with the aim line on, as a job starts. After any change to what a board, a
// mark or a gadget pays, run the fit and write its sums in src/job.ts.
import { draw } from '../src/games/setup'
import * as job from '../src/job'
import * as told from '../src/night'
import { titles } from '../src/rules'
import * as crew from './crew'
import type { Player } from './crew'
import { rings } from './fit'

const { cased, dice, heist, take } = crew

const nights = Number(process.env.PB_NIGHTS ?? 1000)
const { tonight } = job
const scale = job.scales[tonight]
const stops = job.stopsOn(tonight)
const upTo = (count: number) => Array.from({ length: count }, (_, i) => i)
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
const share = <T>(list: T[], is: (one: T, i: number) => boolean) =>
  list.reduce((count, one, i) => count + Number(is(one, i)), 0) / list.length
/** The jobs of so many dates in a row. */
const seeds = upTo(nights).map((night) => draw(20800 + night, 'tonight', 0, 0, 0x100000000))
/** Somebody's luck on one deal of a vault. It hangs on nothing that came before, so a
 * vault goes the same way whatever the sums of the others are. */
const luck = (who: number, night: number, stop: number, attempt: number) =>
  dice(20261225 + 7919 * night + 104729 * who + 15485863 * (job.alarms * stop + attempt))
/** The gadget somebody takes after a vault. */
const pick = (p: Player, who: number, night: number, s: job.Sheet) =>
  take(p, s, luck(who, night, stops + s.stop, 0))

const lined = (p: Player): Player => ({ ...p, line: true })
const [newcomer, regular, sharp] = [crew.newcomer, crew.regular, crew.sharp].map(lined)
/** Four more who play badly on purpose. See `npm run job`. */
const others = [crew.heedless, crew.hooded, crew.thumb, crew.follower].map(lined)

const pct = (x: number) => Math.round(100 * x) + '%'
const n = (points: number) => Math.round(points).toLocaleString('en-US')
const say = (text: string) => console.log('\n' + text + '\n')
/** The first column is words, the rest figures. */
function table(head: string[], rows: string[][]) {
  const row = (cells: string[]) => console.log('| ' + cells.join(' | ') + ' |')
  row(head)
  console.log('|' + head.map((_, i) => (i ? '---:|' : '---|')).join(''))
  rows.forEach(row)
}

// ─────────────── the goals

/** What a set of sums comes to, as shares of the nights. */
interface Score {
  first: number
  second: number
  newcomers: number
  regulars: number
  sharps: number
  clean: number
  apart: number
}
// No three sums meet all seven of these. Eleven thousand sets were tried on 3,000 nights: where a
// newcomer cracks all three on 10 nights in 100, a regular does on about 70, and where a regular
// comes down to 65 a newcomer is at 8. A thousand nights, which is what this plays, are good to
// one or two in a hundred, so a goal that is missed by less than that is not worth new sums.
/** Whose goals are kept when not all can be met, and how much more a night outside them counts. */
const newcomers: (keyof Score)[] = ['first', 'second', 'newcomers']
const firm = 10
const goals: [of: keyof Score, words: string, from: number, to: number][] = [
  // More than that, and the first vault is a gift that nobody else has to play for.
  ['first', 'A newcomer pays at least one name on 90 to 97 nights in 100', 0.9, 0.97],
  ['second', 'A newcomer pays two or more on at least half of them', 0.5, 1],
  ['newcomers', 'A newcomer pays all three on 10 to 20', 0.1, 0.2],
  ['regulars', 'A regular pays all three on 50 to 65', 0.5, 0.65],
  ['sharps', 'A sharp player pays all three on 85 to 95', 0.85, 0.95],
  ['clean', 'A sharp player does it without an alarm on 35 to 50', 0.35, 0.5],
  ['apart', 'Two regulars come home with different results on at least 60', 0.6, 1],
]
/** How far a share is outside its goal, in nights of a hundred. */
const outside = (x: number, from: number, to: number) => 100 * Math.max(0, from - x, x - to)
const verdict = (score: Score) =>
  goals.map(([of, words, from, to]) => [
    words,
    // To a tenth, or one that is only just outside would look as if it were in.
    (100 * score[of]).toFixed(1) + '%',
    outside(score[of], from, to) ? '**no**' : 'yes',
  ])

// ─────────────── the nights, played

/** What came of a night: the names paid, and the alarms at each vault. The points are
 * those of the vaults that were cracked. */
interface Night {
  paid: number
  rang: number[]
  alarms: number
  vaults: number
  balls: number
  rooms: number
  /** What made each cracked vault, and what each alarm rang behind: the balls, or a door. */
  made: string[]
  behind: string[]
}
function play(p: Player, who: number, night: number): Night & { sheet: job.Sheet } {
  let s = job.open(seeds[night], tonight),
    balls = 0,
    rooms = 0
  const rang = upTo(stops).map(() => 0),
    made: string[] = [],
    behind: string[] = []
  while (s.state === 'vault' || s.state === 'offer') {
    if (s.state === 'offer') {
      s = job.pick(s, pick(p, who, night, s))
      continue
    }
    const v = job.vault(s, cased),
      { g } = heist(p, v, luck(who, night, s.stop, s.attempt)),
      { stop } = s
    s = job.settle(s, g, cased)
    if (job.cracked(s.log.at(-1)!)) {
      balls += g.setup
      rooms += g.bonus
      made.push(g.setup < v.target ? titles[g.mode!] : 'balls')
    } else {
      rang[stop]++
      behind.push(titles[g.mode!])
    }
  }
  const vaults = s.log.length
  return { paid: vaults - s.alarms, rang, alarms: s.alarms, vaults, balls, rooms, made, behind, sheet: s }
}
const differ = (a: Night[], b: Night[]) =>
  share(a, (one, i) => one.paid !== b[i].paid || one.alarms !== b[i].alarms)
const all = (r: Night) => r.paid === stops
const clean = (r: Night) => all(r) && !r.alarms

function report() {
  const known = new Map<string, Night[]>()
  /** The nights of one of these people, or of a friend who plays the same way. */
  const run = (p: Player, who = 0) => {
    const key = p.name + who
    if (!known.has(key))
      known.set(
        key,
        seeds.map((_, night) => play(p, who, night)),
      )
    return known.get(key)!
  }
  const mean = (list: Night[], of: (r: Night) => number) => sum(list.map(of)) / list.length

  say(
    `A night's job for ${scale.targets.map(n).join(', ')}: the same ${n(nights)} nights for everybody, with the aim line on.`,
  )
  const short = Math.min(...[newcomer, regular, sharp].map((p) => share(run(p), (r) => r.vaults <= 5)))
  table(
    ['Goal', 'Measured', 'Met'],
    [
      ...verdict({
        first: share(run(newcomer), (r) => r.paid > 0),
        second: share(run(newcomer), (r) => r.paid > 1),
        newcomers: share(run(newcomer), all),
        regulars: share(run(regular), all),
        sharps: share(run(sharp), all),
        clean: share(run(sharp), clean),
        apart: differ(run(regular), run(regular, 1)),
      }),
      [
        'A night is at most five vaults, alarms and all, nine times in ten',
        pct(short),
        short < 0.9 ? '**no**' : 'yes',
      ],
    ],
  )

  say(
    'How the nights go. Four balls a vault, nobody leaves one early, and the points are those of the vaults that were cracked.',
  )
  table(
    [
      'Player',
      'No name',
      'One',
      'Two',
      'All three',
      'without an alarm',
      'Alarms',
      'Vaults',
      'Balls',
      'Points from the balls',
      'from the rooms',
    ],
    [newcomer, regular, sharp, ...others].map((p) => {
      const list = run(p)
      return [
        p.name,
        ...upTo(stops + 1).map((paid) => pct(share(list, (r) => r.paid === paid))),
        pct(share(list, clean)),
        mean(list, (r) => r.alarms).toFixed(1),
        mean(list, (r) => r.vaults).toFixed(1),
        mean(list, (r) => 4 * r.vaults).toFixed(1),
        n(mean(list, (r) => r.balls)),
        n(mean(list, (r) => r.rooms)),
      ]
    }),
  )

  say('What each vault asks: the share of deals that ring an alarm.')
  table(
    ['Player', ...upTo(stops).map((stop) => 'Vault ' + (stop + 1))],
    [newcomer, regular, sharp].map((p) => [
      p.name,
      ...upTo(stops).map((stop) => {
        const rang = sum(run(p).map((r) => r.rang[stop])),
          cracked = run(p).filter((r) => r.paid > stop).length
        return pct(rang / (rang + cracked))
      }),
    ]),
  )

  say(
    'What decides a vault. Of the vaults that were cracked, how many the four balls made alone and how many hung on the last room, and then which door the alarms rang behind.',
  )
  const [hand, blast] = [titles.getaway, titles.dynamite]
  table(
    [
      'Player',
      'Made by the balls',
      'Saved in the ' + hand,
      'Saved in ' + blast,
      'Alarms behind the ' + hand,
      'Behind ' + blast,
      'Behind any other door',
    ],
    [newcomer, regular, sharp].map((p) => {
      const made = run(p).flatMap((r) => r.made),
        behind = run(p).flatMap((r) => r.behind)
      return [
        p.name,
        ...['balls', hand, blast].map((by) => pct(share(made, (x) => x === by))),
        ...[hand, blast].map((by) => pct(share(behind, (x) => x === by))),
        pct(share(behind, (x) => x !== hand && x !== blast)),
      ]
    }),
  )

  say('Two friends on the same nights, and how often they have something to tell each other.')
  table(
    ['Friends', 'Not as many names', 'Different in names or in alarms', 'The first did better'],
    [
      ['Two newcomers', newcomer, newcomer] as const,
      ['Two regulars', regular, regular] as const,
      ['Two sharp players', sharp, sharp] as const,
      ['A newcomer and a regular', newcomer, regular] as const,
      ['A regular and a sharp player', regular, sharp] as const,
    ].map(([who, p, q]) => {
      const [a, b] = [run(p), run(q, 1)]
      return [
        who,
        pct(share(a, (r, i) => r.paid !== b[i].paid)),
        pct(differ(a, b)),
        pct(share(a, (r, i) => r.paid - r.alarms / 10 > b[i].paid - b[i].alarms / 10)),
      ]
    }),
  )
}

// ─────────────── the fit

/** Every sum that is tried for each of the vaults. */
const grid = [
  [400, 1300],
  [700, 2700],
  [1000, 3600],
].map(([from, to]) => upTo((to - from) / 50 + 1).map((i) => from + 50 * i))

function fit() {
  const { targets } = scale
  /** What each vault of each night is owed under every sum. */
  const owed = grid.map((sums, stop) => {
    const plans = sums.map((points) => {
      scale.targets = targets.map((_, i) => (i === stop ? points : 0))
      return seeds.map((seed) => job.tour(seed, tonight)[stop].target)
    })
    return seeds.map((_, night) => plans.map((plan) => plan[night]))
  })
  // A vault cannot be dealt for nothing, which is what the others were just owed.
  scale.targets = targets
  const people: [Player, number][] = [
    [newcomer, 0],
    [regular, 0],
    [regular, 1],
    [sharp, 0],
  ]
  // For each of them, each vault and each sum: the alarms it rings on every night.
  const books = people.map(([p, who]) => {
    const book = grid.map((sums) => sums.map(() => new Uint8Array(nights)))
    for (let night = 0; night < nights; night++) {
      let s = { ...job.open(seeds[night], tonight), state: 'offer' as job.Sheet['state'] }
      for (let stop = 0; stop < stops; stop++) {
        const { kit } = s
        rings(
          p,
          owed[stop][night],
          (attempt) => job.deal(seeds[night], tonight, stop, attempt, kit, cased),
          (attempt) => luck(who, night, stop, attempt),
        ).forEach((rang, i) => (book[stop][i][night] = rang))
        if (stop < stops - 1) s = { ...job.pick(s, pick(p, who, night, s)), state: 'offer' }
      }
    }
    return book
  })
  /** On how many nights in a hundred a vault rings at all, for the three on average. */
  const rung = grid.map((sums, stop) =>
    sums.map(
      (_, i) => (100 / 3) * sum([0, 1, 3].map((who) => share([...books[who][stop][i]], (r) => r > 0))),
    ),
  )
  /** What a set of sums comes to when so many alarms end the job. */
  function weigh(sums: number[], alarms: number): Score {
    const count = { first: 0, second: 0, newcomers: 0, regulars: 0, sharps: 0, clean: 0, apart: 0 }
    const rows = books.map((book) => sums.map((i, stop) => book[stop][i]))
    const result = (row: Uint8Array[], night: number) => {
      let rang = 0
      for (let stop = 0; stop < stops; stop++) {
        rang += row[stop][night]
        if (rang >= alarms) return 10 * stop + alarms
      }
      return 10 * stops + rang
    }
    for (let night = 0; night < nights; night++) {
      const [fresh, one, two, best] = rows.map((row) => result(row, night))
      count.first += Number(fresh >= 10)
      count.second += Number(fresh >= 20)
      count.newcomers += Number(fresh >= 10 * stops)
      count.regulars += Number(one >= 10 * stops)
      count.sharps += Number(best >= 10 * stops)
      count.clean += Number(best === 10 * stops)
      count.apart += Number(one !== two)
    }
    for (const of of Object.keys(count) as (keyof Score)[]) count[of] /= nights
    return count
  }
  /** The sums that miss the goals by the least. Many come out alike, to a night or two,
   * and of those it should be the ones that get harder in even steps: ten nights more
   * in the steepest step count for as much as one night outside a goal. */
  function best(alarms: number) {
    let top: { sums: number[]; score: Score; misses: number; weight: number } | undefined
    for (const a of grid[0].keys())
      for (const b of grid[1].keys())
        for (const c of grid[2].keys()) {
          if (grid[1][b] < grid[0][a] + 200 || grid[2][c] < grid[1][b] + 200) continue
          const [one, two, three] = [rung[0][a], rung[1][b], rung[2][c]],
            steepest = Math.max(one, two - one, three - two) / 10
          // Working a set out takes the longest, so one that is too steep already is passed over.
          if (top && steepest >= top.weight) continue
          const score = weigh([a, b, c], alarms),
            misses = goals.map(([of, , from, to]) => outside(score[of], from, to)),
            weight = sum(misses.map((x, i) => (newcomers.includes(goals[i][0]) ? firm : 1) * x)) + steepest
          if (!top || weight < top.weight)
            top = { sums: [grid[0][a], grid[1][b], grid[2][c]], score, misses: sum(misses), weight }
        }
    return top!
  }
  const three = best(job.alarms),
    two = best(2)
  for (const [alarms, { sums, score, misses }] of [
    ['three', three],
    ['two', two],
  ] as const) {
    say(
      `With ${alarms} alarms the nearest to the goals is ${sums.map(n).join(', ')}. ${misses ? `It is outside them by ${misses.toFixed(1)} nights in a hundred, all goals together.` : 'It meets them all.'}`,
    )
    table(['Goal', 'Reckoned', 'Met'], verdict(score))
  }
  scale.targets = three.sums
}

// ─────────────── the lines

/** Twenty nights as a chat would have them, from three friends who take turns, and then one
 * after the other from each of them alone. */
function lines() {
  const friends: [Player, string][] = [
    [newcomer, 'Smoky Pigeon'],
    [regular, 'Copper Magpie'],
    [sharp, 'Quiet Fox'],
  ]
  const sent = (at: number, night: number) => {
    const [p, name] = friends[at],
      { sheet } = play(p, 0, night)
    return told.line({ day: told.dated(20800 + night), name, sheet }, true, cased)
  }
  const from = 12
  say('Three friends in turn.')
  for (const i of upTo(20)) console.log(sent(i % 3, from + i))
  for (const [at, [p]] of friends.entries()) {
    say(p.name + ', every night.')
    for (const i of upTo(20)) console.log(sent(at, from + i))
  }
}

const began = performance.now()
if (process.argv.includes('lines')) {
  lines()
  process.exit()
}
if (process.argv.includes('fit')) {
  fit()
  console.error(`fitted in ${Math.round((performance.now() - began) / 1000)} s`)
}
report()
console.error(`${Math.round((performance.now() - began) / 1000)} s in all`)
