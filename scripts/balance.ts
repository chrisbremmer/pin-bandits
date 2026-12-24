// npm run balance          print the report
// npm run balance -- --write   replace BALANCE.md with the report
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { initPhysics, schedules } from '../src/physics'
import { venues } from '../src/tricks'
import {
  advance,
  atTunnels,
  physical,
  start,
  titles,
  unlocked,
  type Action,
  type Game,
  type Mode,
} from '../src/rules'
import { counts, draw } from '../src/games/setup'
import { payline, strip } from '../src/games/reels'
import { beside, cash } from '../src/games/dynamite'
import { traffic, escapePay, riskOf } from '../src/games/chase'
import { rings } from '../src/games/wheel'
import { encode, decode, maxHash } from '../src/challenge'

const began = performance.now()
const venueNames = ['Midnight Bank', 'Neon Vegas', "Pirate's Cove", 'Area 51', 'The Underworld']
const boards = venues.length * schedules.length
const perBoard = Number(process.env.PB_SETUPS ?? 1200)
await initPhysics()

type Route = Mode | 'quiet' | 'chase'
const names: Record<Route, string> = {
  getaway: 'Getaway volley',
  quiet: 'Quiet Crack',
  chase: 'Police Pursuit',
  wheel: titles.wheel,
  reels: titles.reels,
  dynamite: titles.dynamite,
  diamond: titles.diamond,
  motherlode: titles.motherlode,
}
const routes = Object.keys(names) as Route[]
type Policy = 'casual' | 'sharp'
type Choose = (stream: string, size: number) => number

const shots = [0, 1, 2, 3, 4].flatMap((lane) =>
  [-1, 1].map((rail) => ({ type: 'drop', lane, rail }) as const),
)
const volleys = [false, true].flatMap((wide) =>
  [-1, 1].map((rail) => ({ type: 'volley', wide, rail }) as const),
)
/** The best option for somebody who has already learned this exact board. */
function best(g: Game, options: Action[]) {
  let top = options[0],
    points = -1
  for (const a of options) {
    const n = advance(g, a).bonus
    if (n > points) [top, points] = [a, n]
  }
  return top
}

// Expected first-drop pay for one cell held at one position, cascades ignored.
const share = Object.fromEntries(
  'MSBW'.split('').map((s) => [s, [...strip].filter((x) => x === s).length / 10]),
)
const cell = new Map<string, number>()
for (const symbol of ['M', 'S', 'B', 'W', '?'])
  for (let col = 0; col < 5; col++) {
    let value = 0
    const walk = (row: string[], p: number) => {
      if (row.length === 5) return void (value += p * payline(row).points)
      if (row.length === col && symbol !== '?') return walk([...row, symbol], p)
      for (const s in share) walk([...row, s], p * share[s])
    }
    walk([], 1)
    cell.set(symbol + col, value)
  }
function sharpHold(g: Game) {
  const gain = [0, 1, 2, 3, 4].map((c) =>
    g.reels.reduce((n, row) => n + cell.get(row[c] + c)! - cell.get('?0')!, 0),
  )
  const top = Math.max(...gain)
  return top > 0 ? gain.indexOf(top) : -1
}
function sharpRoad(g: Game) {
  const { roads } = traffic(g.seed, g.chase.route)
  const last = g.chase.route.length === 2
  const value = roads.map((r) => {
    const risk = g.chase.turbo ? 0 : r.risk / riskOf
    // A canister is worth about one safe stunt later, or one length at the end.
    return r.points * (1 - risk) - risk * escapePay + (r.style === 'cruise' ? (last ? escapePay : 150) : 0)
  })
  return value.indexOf(Math.max(...value))
}

function next(g: Game, policy: Policy, pick: Choose): Action {
  const sharp = policy === 'sharp'
  switch (g.phase) {
    case 'quiet':
      return sharp ? best(g, shots) : shots[pick('shot', shots.length)]
    case 'getaway':
      return sharp ? best(g, volleys) : volleys[pick('shot', volleys.length)]
    case 'gold':
      return sharp ? best(g, volleys.slice(0, 2)) : volleys[pick('shot', 2)]
    case 'gild': {
      if (!sharp) return { type: 'gild', cup: pick('gild', 7) }
      const cups = [0, 1, 2, 3, 4, 5, 6].map((cup) => {
        const poured = advance(g, { type: 'gild', cup })
        return Math.max(...volleys.slice(0, 2).map((v) => advance(poured, v).bonus))
      })
      return { type: 'gild', cup: cups.indexOf(Math.max(...cups)) }
    }
    case 'chase':
      return { type: 'steer', lane: sharp ? sharpRoad(g) : pick('steer', 3) }
    case 'reels': {
      if (!g.spins || g.mode !== 'reels') return { type: 'spin' }
      const hold = sharp ? sharpHold(g) : pick('hold', 6) - 1
      return hold < 0 ? { type: 'spin' } : { type: 'spin', hold }
    }
    case 'wheel':
      return { type: 'wheel' }
    case 'diamond':
      if (!g.offer.length) return { type: 'respin' }
      // Room to grow, then better odds, then value. The Magpie works best last.
      if (sharp) return { type: 'upgrade', tool: [0, 2, 1, 3].find((t) => g.offer.includes(t))! }
      return { type: 'upgrade', tool: g.offer[pick('tool', g.offer.length)] }
    case 'dynamite': {
      if (atTunnels(g))
        return { type: 'tunnel', room: sharp ? (cash(g.safes) > 250 ? 1 : 0) : pick('room', 3) }
      const sealed = (g.tunnel < 0 ? g.safes : g.chamber).flatMap((n, i) => (n ? [] : [i]))
      if (sharp && g.tunnel < 0) {
        const near = (i: number) => beside(i).filter((j) => !g.safes[j]).length
        return { type: 'pick', index: sealed.sort((a, b) => near(b) - near(a))[0] }
      }
      return { type: 'pick', index: sealed[pick('safe', sealed.length)] }
    }
    default:
      throw Error('No policy for ' + g.phase)
  }
}

let longest = 0,
  hashes = 0
function play(g: Game, route: Route, policy: Policy) {
  let turn = 0
  const pick: Choose = (stream, size) => draw(g.seed, 'policy-' + route + stream, turn, 0, size)
  const mode = route === 'quiet' || route === 'chase' ? 'getaway' : route
  g = advance(g, { type: 'choose', mode })
  if (mode !== route) g = advance(g, { type: route as 'quiet' | 'chase' })
  while (g.phase !== 'done') {
    assert.ok(++turn < 20, 'unbounded ' + route)
    const before = g.bonus
    g = advance(g, next(g, policy, pick))
    assert.ok(g.bonus >= before, 'a play took points away')
  }
  assert.equal(
    g.events.reduce((sum, e) => sum + e.points, 0),
    g.setup + g.bonus,
  )
  assert.ok(g.actions.length <= 48)
  longest = Math.max(longest, g.actions.length)
  return g
}

const blank = () => ({
  bonus: [] as number[],
  setup: 0,
  over750: 0,
  over1000: 0,
  wins: 0,
  tied: 0,
  venue: Array.from({ length: venues.length }, () => [0, 0]),
})
const book = {
  casual: new Map(routes.map((r) => [r, blank()])),
  sharp: new Map(routes.map((r) => [r, blank()])),
}
const open = Array.from({ length: venues.length }, () => new Map<Route, number>())
const learned = Array.from({ length: venues.length }, () => new Map<Mode, number>())
const landed = Array.from({ length: 7 }, () => 0)
const reached = rings.map(() => 0)
let runs = 0
const setups = boards * perBoard

function setupRun(seed: number, clever: boolean) {
  let g = start(seed)
  for (let i = 0; i < 4; i++) {
    const options = shots.flatMap((s) => [-1, 0, 1].map((nudge) => ({ ...s, nudge })))
    if (!clever) g = advance(g, options[draw(seed, 'setup-policy', i, 0, options.length)])
    else {
      // Tags first, then new symbols, then points. One drop at a time.
      const scored = options.map((a) => {
        const after = advance(g, a)
        const fresh = counts(after.tags).filter(Boolean).length - counts(g.tags).filter(Boolean).length
        return [after.tags.length * 100 + fresh * 40 + after.setup / 10, after] as const
      })
      g = scored.reduce((a, b) => (b[0] > a[0] ? b : a))[1]
    }
  }
  return g
}

for (let n = 0; n < setups; n++) {
  const seed = n + 1000 * boards
  const venue = seed % venues.length
  const g = setupRun(seed, false)
  const doors = unlocked(g.tags)
  const available: Route[] = [...doors, 'quiet', 'chase']
  for (const route of available) open[venue].set(route, (open[venue].get(route) ?? 0) + 1)
  if (n < boards)
    for (const mode of unlocked(setupRun(seed, true).tags))
      learned[venue].set(mode, (learned[venue].get(mode) ?? 0) + 1)
  for (const policy of ['casual', 'sharp'] as const) {
    const results = available.map((route) => play(g, route, policy))
    const top = Math.max(...results.map((r) => r.bonus))
    const shared = results.filter((r) => r.bonus === top).length > 1
    results.forEach((r, i) => {
      runs++
      const row = book[policy].get(available[i])!
      row.bonus.push(r.bonus)
      row.setup += r.setup
      row.over750 += Number(r.setup + r.bonus > 750)
      row.over1000 += Number(r.setup + r.bonus > 1000)
      row.wins += Number(r.bonus === top && !shared)
      row.tied += Number(r.bonus === top && shared)
      row.venue[venue][0] += r.bonus
      row.venue[venue][1]++
      if (policy === 'casual' && available[i] === 'wheel') r.rings.forEach((_, ring) => reached[ring]++)
      if (policy === 'casual' && available[i] === 'motherlode') r.paths.forEach((p) => landed[p.cup]++)
      if (row.bonus.length % 97 === 1) {
        const hash = encode(r)
        assert.ok(hash.length <= maxHash)
        assert.deepEqual(decode(hash).events, r.events)
        hashes++
      }
    })
  }
}

const lines: string[] = []
const say = (s = '') => lines.push(s)
const pct = (a: number, b: number) => (b ? ((100 * a) / b).toFixed(1) : '0.0') + '%'
const table = (head: string[], rows: (string | number)[][]) => {
  say('| ' + head.join(' | ') + ' |')
  say(
    '|---|' +
      head
        .slice(1)
        .map(() => '---:|')
        .join(''),
  )
  for (const row of rows) say('| ' + row.join(' | ') + ' |')
  say()
}
say('# PIN BANDITS 2.0 balance report\n')
say('Generated by `npm run balance -- --write`. Rules version pb3. Do not edit by hand.\n')
say(
  `${setups} random four-drop setups, ${perBoard} on each of ${boards} boards (${venues.length} venues × ${schedules.length} deflector schedules), with left, right and no nudge equally likely. Every unlocked route then played from the same setup under both policies. All ${runs} bonus runs ended within ${longest} inputs (the party server accepts 48), never lost a point along the way and matched their event ledgers. ${hashes} sampled challenge codes decoded to identical ledgers.\n`,
)
say(
  '**Casual** picks uniformly from the legal inputs. **Sharp** uses only what a room discloses: hold the reel with the best odds, start on the safe with the most neighbours, take turbo before a stunt. On the pegboard Sharp has learned the board and takes the best single shot, which makes it an upper bound rather than a typical player.\n',
)
for (const policy of ['casual', 'sharp'] as const) {
  say(`## ${policy === 'casual' ? 'Casual' : 'Sharp'} play\n`)
  table(
    [
      'Route',
      'Open',
      'Mean',
      'p10 / p50 / p90',
      'p99',
      'Max',
      'Run > 750',
      'Run > 1000',
      'Best route',
      'Tied best',
    ],
    routes.map((route) => {
      const row = book[policy].get(route)!
      const n = row.bonus.length
      assert.ok(n > 200, 'too few runs of ' + route)
      row.bonus.sort((a, b) => a - b)
      const at = (p: number) => row.bonus[Math.floor(p * (n - 1))]
      return [
        names[route],
        pct(n, setups),
        (row.bonus.reduce((a, b) => a + b, 0) / n).toFixed(0),
        [0.1, 0.5, 0.9].map(at).join(' / '),
        at(0.99),
        at(1),
        pct(row.over750, n),
        pct(row.over1000, n),
        pct(row.wins, n),
        pct(row.tied, n),
      ]
    }),
  )
}
say(
  'Mean to Max describe bonus points only. The Run columns add the setup score. Best route compares the routes open on the same setup, given that this one was open. The three Getaway routes share one door that never locks.\n',
)
say('## By venue\n')
say('Mean casual bonus, and in brackets how often a random setup opened the door.\n')
table(
  ['Route', ...venueNames],
  routes.map((route) => [
    names[route],
    ...book.casual
      .get(route)!
      .venue.map(
        ([sum, n], v) =>
          `${n ? (sum / n).toFixed(0) : '—'} (${pct(open[v].get(route) ?? 0, setups / venues.length)})`,
      ),
  ]),
)
say(`Boards out of ${schedules.length} per venue where four one-step-lookahead drops open the door:\n`)
table(
  ['Door', ...venueNames],
  (Object.keys(titles) as Mode[]).map((mode) => [titles[mode], ...learned.map((m) => m.get(mode) ?? 0)]),
)
say('## Inside the rooms\n')
const wheelRuns = reached[0]
say(
  `- The Big Score reached its ${['outer wheel', 'brass ring', 'ruby heart'].map((n, i) => `${n} in ${pct(reached[i], wheelRuns)}`).join(', ')} of games.`,
)
const balls = landed.reduce((a, b) => a + b, 0)
say(`- Golden balls landed in cups 1 to 7 at ${landed.map((n) => pct(n, balls)).join(', ')}.\n`)
say(
  'These figures describe the two policies above, not what people will choose. Board geometry decides how often doors open, so rerun this after any change to physics, schedules or score tables.',
)
const text = lines.join('\n') + '\n'
if (process.argv.includes('--write')) writeFileSync(new URL('../BALANCE.md', import.meta.url), text)
else console.log(text)
console.error(`${runs} runs in ${((performance.now() - began) / 1000).toFixed(1)} s`)
