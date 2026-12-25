// npm run cracks                  how often crews crack the league's vaults
// npm run cracks -- 52 200        that many vaults and nights on each
//
// The league sets a crack line per vault from its own simulated nights
// (crackOf in server/league.mjs). This plays other nights on the same vaults,
// with other dice and other players, and counts how often the line is reached.
import { setupDrops, twistById, type Twist } from '../src/games/twist'
import { dice, options, sensible, shownBy, stroll } from '../src/moves'
import { initPhysics } from '../src/physics'
import { start, type Action, type Game } from '../src/rules'

const { vault, crackOf } = (await import(String('../server/league.mjs'))) as {
  vault: (secret: string, n: number) => { seed: number; twist: string | null }
  crackOf: (seed: number, twist: Twist | null) => number[]
}
await initPhysics()
const total = (g: Game) => g.setup + g.bonus
const [vaults, nights] = [Number(process.argv[2] ?? 26), Number(process.argv[3] ?? 100)]

/** One night's inside jobs, each with every route so far and three new shots. */
function night(fresh: () => Game, size: number, skill: number, R: (n: number) => number) {
  const runs = Array.from({ length: size }, () => sensible(fresh(), skill, R))
  return runs.slice().map(() => {
    const shown = shownBy(runs)
    for (let k = 0; k < 3; k++) {
      const step = R(setupDrops(fresh().twist))
      const open = options(fresh()) as Extract<Action, { type: 'drop' }>[]
      ;(shown[step] ??= []).push(open[R(open.length)])
    }
    const g = sensible(fresh(), skill, R, shown)
    runs.push(g)
    return total(g)
  })
}

const sizes = [1, 2, 3, 4, 7]
const skills = { Newcomer: 1, Regular: 2, Sharp: 4 }
const cracked = Object.keys(skills).map(() => sizes.map(() => 0))
let random = 0
let work = 0
for (let n = 0; n < vaults; n++) {
  const { seed, twist: id } = vault('cracks', n)
  const twist = id ? twistById(id)! : null
  const fresh = () => start(seed, undefined, twist)
  const since = process.cpuUsage()
  const lines = crackOf(seed, twist)
  work += process.cpuUsage(since).user / 1000
  const R = dice(n * 7919 + 5)
  for (const [k, skill] of Object.values(skills).entries())
    for (const [i, size] of sizes.entries())
      for (let t = 0; t < nights; t++)
        if (Math.max(...night(fresh, size, skill, R)) >= lines[Math.min(size, 4) - 1]) cracked[k][i]++
  for (let t = 0; t < nights; t++) if (total(stroll(fresh(), R)) >= lines[0]) random++
}
const share = (n: number) => (Math.round((100 * n) / (vaults * nights)) + '%').padStart(6)
console.log(`${vaults} vaults, ${nights} nights each. Nights the crew cracked the vault, by crew size:`)
console.log(' '.repeat(10) + sizes.map((n) => String(n).padStart(6)).join(''))
for (const [k, name] of Object.keys(skills).entries())
  console.log(name.padEnd(10) + cracked[k].map(share).join(''))
console.log(`A run nobody steered reaches the lone player's line ${share(random).trim()} of the time.`)
console.log(`Setting one vault's lines took ${Math.round(work / vaults)} ms of processor time.`)
