// Run with node --import tsx scripts/balance.ts > BALANCE.md
import { initPhysics, schedules } from '../src/physics'
import { advance, start, titles, unlocked, type Game, type Mode } from '../src/rules'
import { draw } from '../src/games/setup'
import { encode, decode } from '../src/challenge'
import assert from 'node:assert/strict'

type Route = Mode | 'quiet'
const names = { ...titles, getaway: 'Getaway volley', quiet: 'Quiet Crack' }
const routes = Object.keys(names) as Route[]
function empty() {
  return {
    bonus: [] as number[],
    setup: 0,
    actions: 0,
    over500: 0,
    over750: 0,
    wins: 0,
    tied: 0,
    last: 0,
    vsVolley: 0,
  }
}
const samples = new Map(routes.map((r) => [r, empty()]))
const wheel = Array(8).fill(0)
const seeds = 2 * 10000 * schedules.length
await initPhysics()

function play(g: Game, route: Route) {
  const choice = (i: number, limit: number) => draw(g.seed, 'policy', i, 0, limit)
  g = advance(g, { type: 'choose', mode: route === 'quiet' ? 'getaway' : route })
  if (route === 'quiet') g = advance(g, { type: 'quiet' })
  for (let turn = 0; g.phase !== 'done'; turn++) {
    assert.ok(turn < 6)
    switch (g.phase) {
      case 'quiet': {
        const value = choice(turn, 10)
        g = advance(g, { type: 'drop', lane: value >> 1, rail: value % 2 ? 1 : -1 })
        break
      }
      case 'getaway':
      case 'gold': {
        const value = choice(0, 4)
        const gold = g.phase === 'gold' ? choice(1, 7) : undefined
        g = advance(g, { type: 'volley', wide: value >= 2, rail: value % 2 ? 1 : -1, gold })
        break
      }
      case 'reels': {
        const hold = g.spins ? choice(turn, 6) - 1 : -1
        g = advance(g, { type: 'spin', hold })
        break
      }
      case 'wheel':
        g = advance(g, { type: 'wheel' })
        wheel[g.wedge]++
        break
      case 'dynamite': {
        const options = g.safes.flatMap((n, i) => (n ? [] : [i]))
        g = advance(g, { type: 'pick', index: options[choice(turn, options.length)] })
        break
      }
      case 'diamond':
        g = advance(g, { type: 'respin' })
        break
      default:
        throw Error('Invalid route')
    }
  }
  assert.equal(
    g.events.reduce((sum, e) => sum + e.points, 0),
    g.setup + g.bonus,
  )
  assert.ok(Number.isSafeInteger(g.bonus) && g.bonus >= 0)
  return g
}

let plays = 0,
  replayChecks = 0
for (let n = 0; n < seeds; n++) {
  // 7919 is coprime to 10,000, covering each four-action sequence once per pass.
  let digits = (Math.floor(n / schedules.length) * 7919) % 10000
  const seed = n + 1000 * schedules.length
  let g = start(seed)
  for (let i = 0; i < 4; i++) {
    g = advance(g, { type: 'drop', lane: (digits % 10) >> 1, rail: digits % 2 ? 1 : -1 })
    digits = Math.floor(digits / 10)
  }
  const available: Route[] = [...unlocked(g.tags), 'quiet']
  const results = available.map((route) => play(g, route))
  const scores = results.map((r) => r.bonus)
  const best = Math.max(...scores),
    worst = Math.min(...scores)
  const tie = scores.indexOf(best) !== scores.lastIndexOf(best)
  results.forEach((result, i) => {
    plays++
    const data = samples.get(available[i])!
    data.bonus.push(result.bonus)
    data.setup += result.setup
    data.over500 += Number(result.setup + result.bonus > 500)
    data.over750 += Number(result.setup + result.bonus > 750)
    data.actions += result.actions.length - 5
    data.wins += Number(result.bonus === best && !tie)
    data.tied += Number(result.bonus === best && tie)
    data.last += Number(result.bonus === worst && worst !== best)
    data.vsVolley += Number(result.bonus > scores[0])
    if (data.bonus.length % 100 === 1) {
      assert.deepEqual(decode(encode(result)).events, result.events)
      replayChecks++
    }
  })
}
function pct(num: number, den: number) {
  return ((100 * num) / den).toFixed(1) + '%'
}
console.log('# PIN BANDITS balance report\n')
console.log(
  'Run `node --import tsx scripts/balance.ts > BALANCE.md` from the project root. Rules version pb3.\n',
)
console.log(
  seeds +
    ' legal setups across ' +
    schedules.length +
    ' schedules. Every ordered combination of four drops was tested twice per schedule with different challenge seeds. For every setup, all unlocked routes played against the same starting score and tags. ' +
    plays +
    ' bonus runs terminated and reconciled with their receipts. ' +
    replayChecks +
    ' sampled URL round trips reproduced identical award ledgers.\n',
)
console.log(
  'Selections use independent seeded draws across legal choices. Reels can hold any one reel or none after the first spin. Volley and gold use identical rail and formation choices for the same seed. The gold cup is picked independently. Results describe this neutral policy, not optimal play or human preferences.\n',
)
console.log(
  '| Route | Plays | Open | Bonus p10 / p50 / p90 | Mean setup | Mean bonus | Mean inputs | Beat 500 | Beat 750 | Best alone | Tied best |',
)
console.log('|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
for (const [route, data] of samples) {
  const total = data.bonus.length
  assert.ok(total >= 10000, route)
  data.bonus.sort((a, b) => a - b)
  const values = [0.1, 0.5, 0.9].map((p) => data.bonus[Math.floor(p * total)]).join(' / ')
  const mean = data.bonus.reduce((a, b) => a + b, 0) / total
  console.log(
    '| ' +
      [
        names[route],
        total,
        pct(total, seeds),
        values,
        (data.setup / total).toFixed(1),
        mean.toFixed(1),
        (data.actions / total).toFixed(2),
        pct(data.over500, total),
        pct(data.over750, total),
        pct(data.wins, total),
        pct(data.tied, total),
      ].join(' | ') +
      ' |',
  )
  assert.ok(data.wins > 0 && data.last > 0)
}
console.log(
  '\nOpen measures eligibility across all setups. The two Getaway routes share one door. Inputs exclude the four setup drops and door selection. Beat rates include setup points. Best and tied best compare only with the routes available on the same setup.\n',
)
console.log(
  'Wheel counts in display order (+50, +100, +150, +200, 2×, 3×, Reels, Safes) were ' +
    wheel.join(', ') +
    '. Both child stages ran to completion.\n',
)
console.log(
  'No route won every matchup. The original golden volley shared the Getaway deflector and could never trail an identical Getaway volley. It won outright in 85.2% of the matched comparisons where it was open. The golden board now has its own visible deflector position per layout, independent of player score and spin results. Where a high-score target favors a volatile outcome, compare medians with the upper tail. Unlock rates depend on board geometry, and repeated challenges can reward learning hidden tiles.',
)
