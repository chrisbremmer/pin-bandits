// npm run job   how the Job plays for the people in scripts/crew.ts
//
// A job's targets, the tin and the gadgets' pay are set from this report, not by
// feel. It plays whole jobs on every tier through the game's own rules, says
// which of the goals the numbers meet, what the aim line changes, and then shows
// where the alarms trip, where a vault is cracked, what pulls at a drop, what every
// gadget is worth to somebody who reads it and to somebody who does not, and the
// most a kit can pay.
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import type { Game } from '../src/rules'
import { gadget, gadgets, type Gadget } from '../src/games/kit'
import { useful } from '../src/games/hints'
import { twistById } from '../src/games/twist'
import { venues } from '../src/tricks'
import * as desk from '../src/job'
import * as tin from '../src/tin'
import {
  cased,
  counter,
  dice,
  follower,
  heedless,
  heist,
  hooded,
  newcomer,
  read,
  regular,
  sharp,
  spot,
  take,
  thumb,
  trial,
  type Player,
  type Pull,
} from './crew'

const { cracked, stops, tiers } = desk
const jobs = Number(process.env.PB_JOBS ?? 2000)
const people = [newcomer, regular, sharp, heedless, hooded, thumb, counter]
/** The same with the aim line on, where it changes what they do. A job starts with it on. */
const withLine: [without: Player, player: Player][] = [
  ...[newcomer, regular, sharp, heedless].map((p): [Player, Player] => [p, { ...p, line: true }]),
  [counter, follower],
]
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
const paidBy = (g: Game, label: string) => sum(g.events.filter((e) => e.label === label).map((e) => e.points))

/** One heist of a job. Only its figures are kept: a report plays a hundred thousand. */
type Played = {
  stop: number
  venue: number
  contract: string
  target: number
  /** Points when the last ball had settled, and when the room was done. */
  setup: number
  score: number
  marks: number
  kit: number
  /** The kit in hand could have paid the target by itself, down its best route. */
  alone: boolean
  pulls: Pull[]
}
/** One whole job, with every heist it took, every card it showed and everybody the
 * tin paid. The tin carries from job to job. */
function play(p: Player, tier: number, turn: number, books: tin.Books) {
  const roll = dice(20261224 + 7919 * turn)
  let sheet = desk.open((turn * 2654435761) >>> 0, tier)
  const crew = tin.next(books, stops)
  books = tin.sign(books, crew)
  const also: number[] = []
  const heists: Played[] = []
  const offers: { shown: string[]; took: string }[] = []
  while (sheet.state === 'vault' || sheet.state === 'offer') {
    if (sheet.state === 'offer') {
      const took = take(p, sheet, roll)
      offers.push({ shown: desk.offer(sheet), took })
      sheet = desk.pick(sheet, took)
      continue
    }
    const v = desk.vault(sheet, cased)
    const { stop, kit } = sheet
    const { g, pulls } = heist(p, v, roll),
      { nudges, watch } = spot(v)
    heists.push({
      stop,
      venue: v.venue,
      contract: v.contract?.id ?? '',
      target: v.target,
      setup: g.setup,
      score: g.setup + g.bonus,
      marks: paidBy(g, 'Marked symbol') + paidBy(g, 'Marked cup'),
      kit: sum(kit.map((id) => paidBy(g, gadget(id)!.name))),
      alone: read(kit, nudges, watch).route(0, 0) >= v.target,
      pulls,
    })
    sheet = desk.settle(sheet, g, cased)
    const e = sheet.log.at(-1)!
    if (!cracked(e)) continue
    const paid = tin.pay(books, crew, crew[stop], e.score - e.target)
    books = paid.books
    also.push(paid.also.length)
  }
  return { sheet, heists, offers, also, books }
}
function runs(p: Player, tier: number) {
  let books = tin.blank()
  return Array.from({ length: jobs }, (_, turn) => {
    const run = play(p, tier, turn, books)
    books = run.books
    return run
  })
}
type Runs = ReturnType<typeof runs>
const avg = (list: number[]) => sum(list) / (list.length || 1)
const share = <T>(list: T[], is: (one: T) => boolean) => avg(list.map((one) => Number(is(one))))
const cleared = (all: Runs) => share(all, (r) => r.sheet.state === 'done')
/** A tier for everybody, and what those who see the aim line finish there. */
const everybody = (tier: number) => ({
  plain: people.map((p) => runs(p, tier)),
  lined: withLine.map(([, p]) => cleared(runs(p, tier))),
})
// This takes minutes, so each tier is played in a thread of its own while the gate is worked out in this one.
if (!isMainThread) {
  parentPort!.postMessage(everybody(workerData))
  process.exit()
}
const playing = Promise.all(
  tiers.map(
    (_, tier) =>
      new Promise<ReturnType<typeof everybody>>((done, fail) => {
        const thread = new Worker(new URL(import.meta.url), { workerData: tier })
        thread.once('message', done).once('error', fail)
      }),
  ),
)

const pct = (n: number) => Math.round(100 * n) + '%'
const n = (points: number) => Math.round(points).toLocaleString('en-US')
const upTo = (count: number) => Array.from({ length: count }, (_, i) => i)
const say = (text: string) => console.log('\n' + text + '\n')
/** The first columns are words, the rest figures. */
function table(words: number, head: string[], rows: string[][]) {
  const row = (cells: string[]) => console.log('| ' + cells.join(' | ') + ' |')
  row(head)
  console.log('|' + head.map((_, i) => (i < words ? '---|' : '---:|')).join(''))
  rows.forEach(row)
}
const every = (cells: (runs: Runs, p: Player, tier: number) => string[]) =>
  tiers.flatMap((tier, t) => people.map((p, i) => [tier.name, p.name, ...cells(played[t][i], p, t)]))
const heads = upTo(stops).map((i) => 'Vault ' + (i + 1))

const finished = (tier: number, p: Player) => cleared(played[tier][people.indexOf(p)])
/** Of the vaults that were cracked, those still short when the last ball settled. */
const inRoom = (runs: Runs) =>
  share(
    runs.flatMap((r) => r.heists.filter((h) => h.score >= h.target)),
    (h) => h.setup < h.target,
  )
/** How often a gadget is taken when it is one of the three shown. */
const taken = (p: Player, id: string) =>
  share(
    played.flatMap((tier) =>
      tier[people.indexOf(p)].flatMap((r) => r.offers.filter((o) => o.shown.includes(id))),
    ),
    (o) => o.took === id,
  )

// What a gadget is worth is measured on vaults without a contract, all thirty
// layouts alike: on its own, or for one that reads the kit, added to kits that
// it can be offered with.
const planner: Player = { ...regular, by: 'route' }
const others = gadgets.filter((g) => !g.reads).map((g) => g.id)
function hosts(g: Gadget): string[][] {
  if (!g.reads) return [[]]
  const roll = dice(gadgets.indexOf(g))
  const kits: string[][] = []
  while (kits.length < 12) {
    const kit = [...new Set(upTo(3).map(() => others[roll(others.length)]))]
    if (kit.length === 3 && useful(g, kit)) kits.push(kit)
  }
  return kits
}
const gate = gadgets.map((g) => {
  const kits = hosts(g),
    vaults = g.reads ? 600 : 6000
  const adds = (p: Player, what: 'points' | 'paid' | 'moved') =>
    avg(kits.map((kit) => trial([p, [...kit, g.id], 4, vaults])[what] - trial([p, kit, 4, vaults])[what]))
  const ignored = adds(heedless, 'paid'),
    aimed = adds(planner, 'points')
  return { g, ignored, aimed, accident: ignored / aimed, moved: adds({ ...planner, blind: 0 }, 'moved') }
})

/** The most that every kit of this many can pay on one vault, the least first, with
 * every nudge allowed or with the one that Steady Hands leaves. */
function largest(size: number) {
  const all: { top: number; kit: string[] }[] = []
  const add = (from: number, kit: string[]) => {
    if (kit.length === size)
      all.push({ top: Math.max(...[4, 1].map((nudges) => read(kit, nudges).route(0, 0))), kit })
    else for (let i = from; i < gadgets.length; i++) add(i + 1, [...kit, gadgets[i].id])
  }
  add(0, [])
  return all.sort((a, b) => a.top - b.top)
}
/** The lowest target each vault can have on a tier. */
const lowest = tiers.map((_, tier) => {
  const tours = upTo(5000).map((seed) => desk.tour(seed, tier))
  return upTo(stops).map((stop) => Math.min(...tours.map((plan) => plan[stop].target)))
})
const kits = upTo(stops - 1).map((i) => largest(i + 1)),
  most = kits.map((all) => all.at(-1)!)
const all = await playing,
  played = all.map((tier) => tier.plain),
  sighted = all.map((tier) => tier.lined)
const [, regularSees, sharpSees] = sighted[2]

console.log(
  `${n(jobs)} jobs a row, the same jobs for everybody, each vault as it is dealt: its contract, its watchman, and marks that pay more with every gadget that pays. On half of the drops a newcomer does what the slips on the chutes say and on the other half presses anything. A regular knows how each of the thirty drops tends to come out at a location and reads the marks, the doors and the kit, one drop at a time, but plays one drop in five without looking. A regular is never glad to lose a gadget either: what a drop puts to sleep counts against it for half of what it could still have paid on that vault. A sharp player never slips and plans the kit's route over the drops that are left. Four more play badly on purpose. One is the regular who holds the same gadgets and never looks at them. One is the regular who does whatever the kit pays best and never looks at the board: not at a symbol, a mark or the location. One only taps Drop, with the ball and the rail where the page puts them, and picks the gadgets that pay the most for that. The last presses the highest number: they know no location, and drop every ball through the chute whose slip promises the most. With the aim line on, as a job starts, people also see which symbols each chute is sure to light above the gate, and whoever went by the numbers alone then goes by the whole slip. Nobody is told where the ball in hand will land. At the doors everybody takes the one likeliest to pay what is still needed, as printed, but a newcomer takes any open door half of the time. A newcomer takes any gadget, whoever goes by the slips the one that pays them the most, and the others the one they reckon adds the most at the locations ahead.`,
)

say('The goals, in the order that counts when they fight. "About" is within seven points in a hundred.')
const about = (x: number, goal: number) => Math.abs(x - goal) <= 0.07
const [reads, ignores, blinkered] = [regular, heedless, hooded].map((p) => finished(1, p))
const picks = gadgets.map((g) => taken(regular, g.id))
const accidents = gate.map((g) => g.accident)
const atHome = inRoom(played[1][1])
const span = (list: number[]) => `${pct(Math.min(...list))} to ${pct(Math.max(...list))}`
const goals: [string, string, boolean][] = [
  [
    'Apprentice: a newcomer finishes about 3 jobs in 4',
    pct(finished(0, newcomer)),
    about(finished(0, newcomer), 0.75),
  ],
  ['Apprentice: a regular nearly always', pct(finished(0, regular)), finished(0, regular) > 0.95],
  ['Journeyman: a regular about 9 in 10', pct(reads), about(reads, 0.9)],
  ['Journeyman: a newcomer about 1 in 4', pct(finished(1, newcomer)), about(finished(1, newcomer), 0.25)],
  [
    'Master, with the aim line on: a sharp player finishes 85 to 90 jobs in 100',
    pct(sharpSees),
    sharpSees > 0.845 && sharpSees < 0.905,
  ],
  [
    'Master, with the aim line on: a regular finishes 45 to 55',
    pct(regularSees),
    regularSees > 0.445 && regularSees < 0.555,
  ],
  [
    'Reading matters: on Journeyman the regular who ignores the kit finishes at most half as many',
    `${pct(ignores)} against ${pct(reads)}`,
    ignores <= reads / 2,
  ],
  [
    'So does looking: on Journeyman the regular who ignores the board finishes at least 10 in 100 fewer',
    `${pct(blinkered)} against ${pct(reads)}`,
    blinkered <= reads - 0.1,
  ],
  [
    'The highest number is no plan for a Master job: always pressing it finishes at most half as many as a sharp player does',
    `${pct(finished(2, counter))} against ${pct(sharpSees)}`,
    finished(2, counter) <= sharpSees / 2,
  ],
  [
    'Apprentice: a thumb that only taps Drop fails most jobs',
    pct(finished(0, thumb)) + ' finished',
    finished(0, thumb) < 0.25,
  ],
  [
    'No gadget is the pick every time or never: a regular takes each one about 15 to 60% of the time',
    span(picks),
    picks.every((x) => x > 0.13 && x < 0.62),
  ],
  [
    'The room matters: a quarter to a half of the vaults a regular cracks on Journeyman are cracked in it',
    pct(atHome),
    atHome >= 0.25 && atHome <= 0.5,
  ],
  [
    'No kit reaches a Master target by itself where it can first be held',
    `${n(most[3].top)} against ${n(lowest[2][4])} with four gadgets`,
    most.every(({ top }, i) => top < lowest[2][i + 1]),
  ],
  [
    'The gate: less than half of what a gadget is worth comes by accident',
    span(accidents),
    accidents.every((x) => x < 0.5),
  ],
]
table(
  2,
  ['Goal', 'Measured', 'Met'],
  goals.map(([goal, measured, met]) => [goal, measured, met ? 'yes' : '**no**']),
)

say(
  'What the aim line changes: the jobs finished without it and with it. The targets of the first two tiers are set without it, for whoever has turned it off, and those of the last with it.',
)
table(
  1,
  ['Player', ...tiers.flatMap((t) => [t.name, 'with the line'])],
  withLine.map(([without, p], i) => [
    p === follower ? `${without.name}, or ${p.name.toLowerCase()}` : p.name,
    ...tiers.flatMap((_, t) => [pct(finished(t, without)), pct(sighted[t][i])]),
  ]),
)

say(
  `How the jobs go without the line. Nobody leaves early: the rest goes in the tin, and every full ${n(tin.full)} pays one more person.`,
)
table(
  3,
  [
    'Tier',
    'Player',
    'Targets',
    'Jobs finished',
    'Alarms a job',
    'Heists a job',
    'Take when finished',
    'Paid from the tin, a job',
  ],
  every((runs, _, t) => {
    const done = runs.filter((r) => r.sheet.state === 'done')
    return [
      tiers[t].targets.join(', '),
      pct(done.length / runs.length),
      avg(runs.map((r) => r.sheet.alarms)).toFixed(2),
      avg(runs.map((r) => r.heists.length)).toFixed(1),
      n(avg(done.map((r) => desk.take(r.sheet)))),
      avg(runs.map((r) => sum(r.also))).toFixed(1),
    ]
  }),
)

say('Where the alarms trip: the share of deals at each vault that miss the target.')
table(
  2,
  ['Tier', 'Player', ...heads],
  every((runs) => {
    const log = runs.flatMap((r) => r.sheet.log)
    const at = (stop: number) => log.filter((e) => e.stop === stop)
    return upTo(stops).map((stop) => pct(share(at(stop), (e) => !cracked(e))))
  }),
)

say(
  'Where a vault is cracked: of the vaults cracked, how many were still short when the last ball settled, and how often a room makes it when it still has to.',
)
table(
  2,
  ['Tier', 'Player', 'Cracked in the room', 'Rooms that make it'],
  every((runs) => {
    const short = runs.flatMap((r) => r.heists.filter((h) => h.setup < h.target))
    return [pct(inRoom(runs)), pct(share(short, (h) => h.score >= h.target))]
  }),
)

say(
  `What a vault scores on ${tiers[1].name}, every deal counted: 10th / 25th / 50th percentile, then what the marks and the kit put into the average vault.`,
)
table(
  1,
  ['Player', ...heads],
  people.flatMap((p, i) => {
    const at = upTo(stops).map((stop) => played[1][i].flatMap((r) => r.heists.filter((h) => h.stop === stop)))
    const of = (all: Played[], what: 'score' | 'marks' | 'kit') => avg(all.map((h) => h[what]))
    const spread = (all: Played[]) => {
      const sorted = all.map((h) => h.score).sort((a, b) => a - b)
      return [0.1, 0.25, 0.5].map((q) => sorted[Math.floor(q * sorted.length)]).join(' / ')
    }
    const kit = (all: Played[]) => `+${n(of(all, 'kit'))} (${pct(of(all, 'kit') / of(all, 'score'))})`
    return [
      [p.name, ...at.map(spread)],
      ['marks', ...at.map((all) => '+' + n(of(all, 'marks')))],
      ['kit', ...at.map((all, stop) => (stop ? kit(all) : '—'))],
    ]
  }),
)

say(
  `What pulls at a drop on ${tiers[1].name}. The kit may have no chute in mind, or want the one the board would have too. When they want different chutes, the last three columns say which was obeyed.`,
)
table(
  2,
  ['Player', 'Vault', 'Kit is quiet', 'They agree', 'They differ', 'then the kit', 'the board', 'neither'],
  [regular, sharp].flatMap((p) =>
    upTo(stops - 1).map((i) => {
      const pulls = played[1][people.indexOf(p)].flatMap((r) =>
        r.heists.filter((h) => h.stop === i + 1).flatMap((h) => h.pulls),
      )
      const apart = pulls.filter((x) => x !== 'quiet' && x !== 'agree')
      const of = (what: Pull, list = pulls) => pct(share(list, (x) => x === what))
      return [
        p.name,
        String(i + 2),
        of('quiet'),
        of('agree'),
        pct(apart.length / pulls.length),
        of('kit', apart),
        of('board', apart),
        of('neither', apart),
      ]
    }),
  ),
)

say(
  'Every gadget on the four drops of a vault: what it adds for a regular who never looks at it, what it adds for the same regular playing for it, how much of that comes by accident, how many more drops leave the chute the board alone would have had, and how often it is the card taken when it is one of the three shown. One that reads the kit is measured in kits of three others that it can read.',
)
table(
  2,
  [
    'Gadget',
    'Card',
    'Ignored',
    'Aimed for',
    'By accident',
    'Moves the chute',
    'Regular takes',
    'Sharp takes',
  ],
  gate.map(({ g, ignored, aimed, accident, moved }) => [
    g.name,
    g.text,
    '+' + n(ignored),
    '+' + n(aimed),
    pct(accident),
    pct(moved),
    pct(taken(regular, g.id)),
    pct(taken(sharp, g.id)),
  ]),
)

say(
  'The most a kit can pay on one vault, over every kit, with every nudge allowed or only one, and how many of all kits could pay the lowest target of a tier by themselves where that many gadgets are first held.',
)
table(
  2,
  ['Gadgets', 'Kit', 'Most it can pay', ...tiers.map((t) => t.name)],
  most.map(({ top, kit }, i) => [
    String(i + 1),
    kit.map((id) => gadget(id)!.name).join(', '),
    n(top),
    ...lowest.map((all) => `${pct(share(kits[i], (k) => k.top >= all[i + 1]))} reach ${n(all[i + 1])}`),
  ]),
)

say(
  'And in whole jobs: how many of the vaults on the table the kit in hand could have cracked by itself, with every drop made for it and not one point from the ball.',
)
table(
  2,
  ['Tier', 'Player', ...heads],
  tiers.flatMap((tier, t) =>
    [regular, sharp].map((p) => {
      const heists = played[t][people.indexOf(p)].flatMap((r) => r.heists)
      return [
        tier.name,
        p.name,
        ...upTo(stops).map((stop) =>
          pct(
            share(
              heists.filter((h) => h.stop === stop),
              (h) => h.alone,
            ),
          ),
        ),
      ]
    }),
  ),
)

// The scale each kind of player is at home on.
const home = tiers.map((_, i) => played[i][i])
say(
  `How many more people one cracked vault pays from a tin of ${n(tin.full)}, each player on the scale they are at home on.`,
)
table(
  1,
  ['Player', 'Nobody', 'One', 'Two', 'Three or more'],
  home.map((runs, i) => {
    const vaults = runs.flatMap((r) => r.also)
    return [
      `${people[i].name}, ${tiers[i].name}`,
      ...[0, 1, 2].map((k) => pct(share(vaults, (x) => x === k))),
      pct(share(vaults, (x) => x > 2)),
    ]
  }),
)

say(
  'Whether a contract or a location makes a vault the easy draw: the share of deals that miss, each player on the scale they are at home on.',
)
const missed = (label: string, which: (h: Played) => boolean) => {
  const deals = home.map((runs) => runs.flatMap((r) => r.heists.filter(which)))
  // Dead Centre is never the last vault's contract.
  return deals[0].length ? [[label, ...deals.map((all) => pct(share(all, (h) => h.score < h.target)))]] : []
}
const under = (stop: number, id: string) =>
  missed(`Vault ${stop + 1}, ${twistById(id)!.name}`, (h) => h.stop === stop && h.contract === id)
table(
  1,
  ['Vaults', ...home.map((_, i) => `${people[i].name}, ${tiers[i].name}`)],
  [
    ...[2, 4].flatMap((stop) => desk.contracts.flatMap((id) => under(stop, id))),
    ...venues.flatMap(({ name }, i) => missed(name + ', no contract', (h) => h.venue === i && !h.contract)),
  ],
)
