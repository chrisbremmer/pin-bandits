// npm run job   how the Job plays for three kinds of player
//
// A job's targets and its gadgets' pay are set from this report, not by feel.
// It plays whole jobs on every tier as a newcomer, a regular and a sharp
// player, the same people as the bankroll report, and prints how many jobs
// each finishes, how many people the tin pays, where a vault is cracked, what
// the vaults score stop by stop, what the kit adds, and what every gadget pays
// and how often a sensible player takes it.
import { initPhysics } from '../src/physics'
import { advance, atTunnels, start, type Action, type Game, type Mode } from '../src/rules'
import { counts } from '../src/games/setup'
import { gadgets } from '../src/games/kit'
import { venues } from '../src/tricks'
import {
  chuteShut,
  jobMet,
  jobProgress,
  nudgesLeft,
  openDoors,
  rate,
  setupDrops,
  twistById,
  type Twist,
} from '../src/games/twist'
import {
  contracts,
  cracked,
  offer,
  open,
  pick,
  settle,
  stops,
  tiers,
  tour,
  vault,
  wouldPay,
  type Sheet,
  type Vault,
} from '../src/job'
import { chance, half } from '../src/games/odds'
import * as tin from '../src/tin'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'
await initPhysics()
// Dealing a vault reads 120 shots. The table holds every one of them already.
const cased = reader(table.shots)

let s = 0
function R(n: number) {
  s = (s + 0x6d2b79f5) | 0
  let t = Math.imul(s ^ (s >>> 15), 1 | s)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
}
// The player of scripts/twists.ts: a checkpoint read as points banked plus 25 a
// tag and 20 an open door. At the doors they read what is printed there: the
// one likeliest to pay what the vault still needs, and once it is cracked the
// one that pays the most half of the time.
const behind: Mode[] = ['reels', 'diamond', 'dynamite']
function door(g: Game, venue: number, need: number) {
  const promise = (m: Mode) => (need > 0 ? chance(m, venue, g.twist, need) : half(m, venue, g.twist))
  return openDoors(g.tags, g.twist).reduce((a, b) => (promise(b) > promise(a) ? b : a))
}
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
/** One heist. Skill is how many shots the player can tell apart before dropping.
 * Two cards pay a habit anybody can keep, and whoever carries one keeps it:
 * with Kid Gloves the nudge is left alone, and with Floor Plan the drop goes
 * down a chute not yet used. The shots told apart are drawn from what the
 * habit leaves, so keeping it costs this player nothing. A real sharp player
 * gives up reach for it, and these two cards flatter that column. */
function heist({ seed, twist, venue, target }: Vault, skill: number) {
  const steady = twist.kit?.includes('gloves'),
    planned = twist.kit?.includes('plan')
  let g = start(seed, undefined, twist)
  while (g.phase === 'setup') {
    const free = [0, 1, 2, 3, 4].filter((lane) => !chuteShut(g, lane))
    const unused = planned ? free.filter((lane) => !g.chutes.includes(lane)) : []
    const lanes = unused.length ? unused : free
    let best = g,
      top = -1
    for (let j = 0; j < skill; j++) {
      const shot = { lane: lanes[R(lanes.length)], rail: R(2) ? 1 : -1, nudge: [0, 0, 1, -1][R(4)] }
      const h = advance(g, { type: 'drop', ...shot, nudge: nudgesLeft(g) > 0 && !steady ? shot.nudge : 0 })
      if (worth(h) > top) [best, top] = [h, worth(h)]
    }
    g = best
  }
  const doors = openDoors(g.tags, g.twist)
  // Newcomers take a random open door half of the time.
  const blindly = skill === 1 && R(2)
  g = advance(g, {
    type: 'choose',
    mode: blindly ? doors[R(doors.length)] : door(g, venue, target - g.setup),
  })
  if (g.mode === 'getaway' && R(2)) g = advance(g, { type: 'chase' })
  while (g.phase !== 'done') g = advance(g, next(g))
  return g
}

const people = { Newcomer: 1, Regular: 2, Sharp: 4 }
const names = Object.keys(people) as (keyof typeof people)[]
const score = (h: Played) => h.g.setup + h.g.bonus
const paidBy = (g: Game, label: string) =>
  g.events.filter((e) => e.label === label).reduce((n, e) => n + e.points, 0)
type Played = { stop: number; venue: number; contract: string; kit: string[]; target: number; g: Game }
/** Which of the three cards to take, with the vault just cracked still in hand. */
type Taste = (sheet: Sheet, v: Vault, g: Game) => string
/** The books of the player on the table. The tin carries from job to job. */
let books = tin.blank()
/** One whole job, with every heist it took and everybody the tin paid. */
function job(tier: number, skill: number, taste: Taste) {
  let sheet = open(R(2 ** 32), tier)
  const crew = tin.next(books, stops)
  books = tin.sign(books, crew)
  const also: number[] = []
  const heists: Played[] = []
  const offers: { shown: string[]; took: string }[] = []
  let last: [Vault, Game] | undefined
  while (sheet.state === 'vault' || sheet.state === 'offer') {
    if (sheet.state === 'offer') {
      const took = taste(sheet, ...last!)
      offers.push({ shown: offer(sheet), took })
      sheet = pick(sheet, took)
      continue
    }
    const v = vault(sheet, cased)
    const g = heist(v, skill)
    const { stop, kit } = sheet
    heists.push({ stop, venue: v.venue, contract: v.contract?.id ?? '', kit, target: v.target, g })
    last = [v, g]
    sheet = settle(sheet, g, cased)
    const e = sheet.log.at(-1)!
    if (!cracked(e)) continue
    const paid = tin.pay(books, crew, crew[stop], e.score - e.target)
    books = paid.books
    also.push(paid.also.length)
  }
  return { sheet, heists, offers, also }
}

const jobs = Number(process.env.PB_JOBS ?? 2000)
const avg = (list: number[]) => sum(list) / (list.length || 1)
const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
const pct = (n: number) => Math.round(100 * n) + '%'

// First what each gadget pays, measured on kits picked blind, so that a
// gadget's number is not flattered by who chose it or what it was chosen with.
const anyCard: Taste = (sheet) => offer(sheet)[R(3)]
const named = (id: string) => gadgets.find((g) => g.id === id)!.name
const sums = new Map<string, [points: number, heists: number]>()
const note = (key: string, points: number) => {
  const [sum, n] = sums.get(key) ?? [0, 0]
  sums.set(key, [sum + points, n + 1])
}
const paid = (...key: (string | number)[]) => {
  const [sum, n] = sums.get(key.join()) ?? [0, 0]
  return n ? sum / n : 0
}
const blind = Object.fromEntries(
  names.map((name) => {
    s = 20261224
    const runs = Array.from({ length: jobs }, () => job(1, people[name], anyCard))
    for (const h of runs.flatMap((r) => r.heists))
      for (const id of h.kit) {
        const points = paidBy(h.g, named(id))
        note([name, id].join(), points)
        note([name, id, 'under', h.contract].join(), points)
        note([name, id, 'at', h.venue].join(), points)
      }
    return [name, runs]
  }),
)
// A sensible player weighs the two things they have to go on. One is what a
// card has paid people like them over the stops still ahead: under each stop's
// contract, and by as much more or less as it pays at that location. The other
// is what the offer prints on the card, what it would have paid on the vault
// just cracked. One vault is thin evidence, so it counts for a third, and it is
// none at all on a card that pays a habit the player only starts to keep now.
const habits = ['gloves', 'plan']
const sensible =
  (name: string): Taste =>
  (sheet, v, g) => {
    const ahead = tour(sheet.seed, sheet.tier).slice(sheet.stop + 1)
    // Gadgets read setup drops only, so the bonus behind the door can stay out.
    const drops = g.actions.slice(0, setupDrops(v.contract ?? null))
    const known = (id: string) =>
      ahead.reduce(
        (n, at) =>
          n +
          (paid(name, id, 'under', at.contract?.id ?? '') * paid(name, id, 'at', at.venue)) /
            (paid(name, id) || 1),
        0,
      )
    const value = (id: string) =>
      habits.includes(id) ? known(id) : (2 * known(id) + ahead.length * wouldPay(v, drops, id)) / 3
    return offer(sheet).reduce((a, b) => (value(b) > value(a) ? b : a))
  }

console.log(
  `${jobs} jobs a row, the same seeds and luck for each. A newcomer tells no shots apart, a regular picks the better of two and a sharp player the best of four, by score plus tag value. At the doors everybody takes the one likeliest to pay what is still needed, as printed, but a newcomer takes any open door half of the time. Nobody leaves early: the rest goes in the tin, and every full ${tin.full.toLocaleString('en-US')} pays one more person. Everybody takes the gadget they value most, two parts what it has paid people like them over the stops still ahead and one part what the card says it would have paid on the vault just cracked (no evidence for a card that pays a habit), and keeps the habit a card pays for: no nudge with Kid Gloves, a new chute with Floor Plan.\n`,
)
console.log(
  '| Tier | Targets | Player | Jobs finished | Alarms a job | Heists a job | Take when finished | Paid from the tin, a job |',
)
console.log('|---|---|---|---:|---:|---:|---:|---:|')
const played = tiers.map((tier, t) =>
  names.map((name) => {
    s = 20261224
    books = tin.blank()
    const runs = Array.from({ length: jobs }, () => job(t, people[name], sensible(name)))
    const done = runs.filter((r) => r.sheet.state === 'done')
    console.log(
      `| ${tier.name} | ${tier.targets.join(', ')} | ${name} | ${pct(done.length / jobs)} | ${avg(runs.map((r) => r.sheet.alarms)).toFixed(2)} | ${avg(runs.map((r) => r.heists.length)).toFixed(1)} | ${Math.round(avg(done.map((r) => r.sheet.log.filter(cracked).reduce((n, e) => n + e.score, 0))))} | ${avg(runs.map((r) => sum(r.also))).toFixed(1)} |`,
    )
    return runs
  }),
)

const heads = Array.from({ length: stops }, (_, i) => 'Stop ' + (i + 1)).join(' | ')
console.log('\nWhere the alarms trip: the share of deals at each stop that miss the target.\n')
console.log(`| Tier | Player | ${heads} |`)
console.log('|---|---|' + '---:|'.repeat(stops))
for (const [t, tier] of tiers.entries())
  for (const [i, name] of names.entries()) {
    const log = played[t][i].flatMap((r) => r.sheet.log)
    const missed = Array.from({ length: stops }, (_, n) =>
      avg(log.filter((e) => e.stop === n).map((e) => Number(!cracked(e)))),
    )
    console.log(`| ${tier.name} | ${name} | ${missed.map(pct).join(' | ')} |`)
  }

console.log(
  '\nWhere a vault is cracked: the share of deals whose target falls on the setup drops, the share that a room cracks, and how often a room does it when it still has to.\n',
)
console.log('| Tier | Player | On the drops | In the room | Rooms that make it |')
console.log('|---|---|---:|---:|---:|')
for (const [t, tier] of tiers.entries())
  for (const [i, name] of names.entries()) {
    const deals = played[t][i].flatMap((r) => r.heists)
    const early = deals.filter((h) => h.g.setup >= h.target).length,
      late = deals.filter((h) => h.g.setup < h.target && score(h) >= h.target).length
    console.log(
      `| ${tier.name} | ${name} | ${pct(early / deals.length)} | ${pct(late / deals.length)} | ${pct(late / (deals.length - early))} |`,
    )
  }

// The scale each kind of player is at home on.
const home = names.map((_, i) => played[i][i])
console.log(
  `\nHow many more people one cracked vault pays from a tin of ${tin.full.toLocaleString('en-US')}, each player on the scale they are at home on.\n`,
)
console.log('| Player | Nobody | One | Two | Three or more |')
console.log('|---|---:|---:|---:|---:|')
for (const [i, name] of names.entries()) {
  const vaults = home[i].flatMap((r) => r.also)
  const share = (is: (n: number) => boolean) => pct(vaults.filter(is).length / vaults.length)
  console.log(
    `| ${name}, ${tiers[i].name} | ${[0, 1, 2].map((k) => share((n) => n === k)).join(' | ')} | ${share((n) => n > 2)} |`,
  )
}

console.log(
  '\nWhether a contract or a location makes a vault the easy draw: the share of deals that miss, each player on the scale they are at home on.\n',
)
console.log('| Vaults | ' + names.map((name, i) => `${name}, ${tiers[i].name}`).join(' | ') + ' |')
console.log('|---|' + '---:|'.repeat(names.length))
const misses = (label: string, which: (h: Played) => boolean) => {
  const missed = home.map((runs) =>
    runs.flatMap((r) => r.heists.filter(which)).map((h) => Number(score(h) < h.target)),
  )
  // Dead Centre is never the last vault's contract.
  if (missed[0].length) console.log(`| ${label} | ${missed.map((all) => pct(avg(all))).join(' | ')} |`)
}
for (const stop of [2, 4])
  for (const id of contracts)
    misses(`Stop ${stop + 1}, ${twistById(id)!.name}`, (h) => h.stop === stop && h.contract === id)
for (const [i, { name }] of venues.entries())
  misses(name + ', no contract', (h) => h.venue === i && !h.contract)

const kitPaid = (h: Played) => h.kit.reduce((n, id) => n + paidBy(h.g, named(id)), 0)
const marksPaid = (h: Played) => paidBy(h.g, 'Marked symbol') + paidBy(h.g, 'Marked cup')
const at = (q: number, sorted: number[]) => sorted[Math.floor(q * sorted.length)] ?? 0
console.log(
  `\nWhat a vault scores at each stop on ${tiers[1].name}, every deal counted: 10th / 25th / 50th percentile, then what the marks and the kit put into the average vault.\n`,
)
console.log(`| Player | ${heads} |`)
console.log('|---|' + '---:|'.repeat(stops))
for (const [i, name] of names.entries()) {
  const all = played[1][i].flatMap((r) => r.heists)
  const stop = (n: number) => all.filter((h) => h.stop === n)
  const spread = (n: number) => {
    const sorted = stop(n)
      .map(score)
      .sort((a, b) => a - b)
    return [0.1, 0.25, 0.5].map((q) => at(q, sorted)).join(' / ')
  }
  const cells = (f: (n: number) => string) => Array.from({ length: stops }, (_, n) => f(n)).join(' | ')
  console.log(`| ${name} | ${cells(spread)} |`)
  console.log(`| marks | ${cells((n) => '+' + Math.round(avg(stop(n).map(marksPaid))))} |`)
  console.log(
    `| kit | ${cells((n) => (n ? '+' + Math.round(avg(stop(n).map(kitPaid))) + ' (' + pct(avg(stop(n).map(kitPaid)) / avg(stop(n).map(score))) + ')' : '—'))} |`,
  )
}

console.log(
  '\nWhat each gadget pays on one vault, on kits picked blind, and how often it is the card taken when it is one of the three shown.\n',
)
console.log(
  '| Gadget | Card | ' +
    names.map((n) => n + ' pay').join(' | ') +
    ' | ' +
    names.map((n) => n + ' takes').join(' | ') +
    ' | All take |',
)
console.log('|---|---|' + '---:|'.repeat(names.length * 2 + 1))
for (const g of gadgets) {
  const pay = names.map((name) => Math.round(paid(name, g.id)))
  const taken = names.map((_, i) => {
    const shown = played.flatMap((tier) =>
      tier[i].flatMap((r) => r.offers.filter((o) => o.shown.includes(g.id))),
    )
    return shown.filter((o) => o.took === g.id).length / (shown.length || 1)
  })
  console.log(
    `| ${g.name} | ${g.text} | ${pay.join(' | ')} | ${taken.map(pct).join(' | ')} | ${pct(avg(taken))} |`,
  )
}
console.log(
  '\nA card is shown with two others drawn evenly from the gadgets not yet held, so one taken a third of the time is taken as often as chance. The last column counts the three kinds of player evenly.',
)
