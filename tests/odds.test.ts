import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import * as bank from '../src/bank'
import { initPhysics } from '../src/physics'
import { helpText, start, titles, unlocked, type Game, type Mode } from '../src/rules'
import { chance, half, levels, nudge, often, place, plays, rooms, spin } from '../src/games/odds'
import { carats, odds as sockets, sweepOdds } from '../src/games/diamond'
import { chamber, fuseLength, fuseMin, hallTiles, keg, tray, tunnels } from '../src/games/dynamite'
import { strip } from '../src/games/reels'
import { venues } from '../src/tricks'
import { paying } from '../scripts/blind'

// Pictures and styles are the bundler's business. Here one is an empty name.
registerHooks({
  load: (url, context, next) =>
    /\.(webp|css)$/.test(url)
      ? { format: 'module', source: "export default ''", shortCircuit: true }
      : next(url, context),
})
// The icons are drawn by the page. Here one is an empty drawing.
const drawing = { setAttribute() {}, appendChild() {}, outerHTML: '<svg></svg>' }
const documentElement = { style: { setProperty() {} } }
Object.assign(globalThis, { document: { documentElement, createElementNS: () => drawing } })
const { doorOdds, doubler, intro, oddsPanel } = await import('../src/cashier')
const { doors, guide, nudgeOdds } = await import('../src/panels')
before(initPhysics)

const modes = Object.keys(titles) as Mode[]
const everywhere = (look: (mode: Mode, venue: number, tags: number) => void) => {
  for (const mode of modes)
    for (const venue of venues.keys())
      // No four drops at the last location miss every symbol, so it has no odds for that.
      for (let tags = +(venue === 4); tags < 10; tags++) look(mode, venue, tags)
}

test('every room has odds at every location, and they only fall as the need grows', () => {
  assert.ok(plays >= 20000)
  assert.deepEqual(
    [...levels].sort((a, b) => b - a),
    levels,
  )
  const known = new Set<string>()
  everywhere((mode, venue, tags) => {
    const pays = rooms[place(mode, venue, tags)]
    known.add(place(mode, venue, tags))
    assert.equal(pays.length, levels.length)
    assert.equal(chance(mode, venue, tags, 1), levels[0])
    assert.equal(chance(mode, venue, tags, pays.at(-1)! + 1), 0)
    let last = 1
    for (let need = 5; need <= 6500; need += 5) {
      const p = chance(mode, venue, tags, need)
      assert.ok(p <= last, `${mode} ${venue} at ${need}`)
      last = p
    }
    assert.ok(chance(mode, venue, tags, half(mode, venue, tags)) >= 0.5)
    assert.ok(chance(mode, venue, tags, half(mode, venue, tags) + 1) < 0.5)
  })
  assert.deepEqual([...known].sort(), Object.keys(rooms).sort())
})

test('odds are said as a plain fraction, and never as better than they are', () => {
  for (const [p, words] of [
    [1, 'nearly every time'],
    [0.95, 'nearly every time'],
    [0.94, 'about 9 times in 10'],
    [0.89, 'about 4 times in 5'],
    [0.75, 'about 3 times in 4'],
    [2 / 3, 'about 2 times in 3'],
    [0.5, 'about 1 time in 2'],
    [0.499, 'about 2 times in 5'],
    [0.26, 'about 1 time in 4'],
    [1 / 60, 'about 1 time in 60'],
    [0.016, 'less than 1 time in 60'],
  ] as const)
    assert.equal(often(p), words, p + '')
  let last = 0
  for (let p = 0.017; p < 0.95; p += 0.001) {
    const [, top, bottom] = /^about (\d+) times? in (\d+)$/.exec(often(p))!
    const said = Number(top) / Number(bottom),
      words = `${p.toFixed(3)} is said as ${top} in ${bottom}`
    assert.ok(said <= p && p - said <= Math.max(0.1, p * 0.41), words)
    assert.ok(said >= last, words)
    last = said
  }
})

const seed = 7,
  venue = seed % venues.length
const atDoors = (setup: number, tags = [0, 1, 2, 3, 4, 5, 6, 7, 8]): Game => ({
  ...start(seed),
  phase: 'doors',
  setup,
  tags,
})
const vault = (stake: number, more: Partial<bank.Ride> = {}, chips = 1e6): bank.Bank => ({
  ...bank.opening(),
  chips,
  ride: { seed, stake, raised: false, ...more },
})
const text = (html: string) => html.replace(/<[^>]*>/g, '')

test('a door says how often it wins chips, then how often it doubles, then what it pays', () => {
  for (const stake of [100, 1000, 10000]) {
    const table = bank.tableFor(stake),
      even = bank.breakEven(table),
      wins = bank.winsAt(stake),
      twice = bank.doubles(table)
    for (const raised of [false, true]) {
      const { ride } = vault(stake, { raised })
      for (const door of modes) {
        const says = (setup: number) => doorOdds(ride, atDoors(setup), door)
        const p = (points: number) => often(chance(door, venue, 9, points))
        assert.equal(says(300), `Wins chips ${p(wins - 300)}`)
        assert.equal(says(even), `Wins chips ${p(wins - even)}`)
        assert.equal(says(wins - 1), 'Wins chips nearly every time')
        assert.equal(says(wins), `Doubles your buy-in ${p(twice - wins)}`)
        assert.equal(says(twice - 1), 'Doubles your buy-in nearly every time')
        for (const score of [twice, twice + 500])
          assert.equal(
            says(score),
            `Pays ${half(door, venue, 9).toLocaleString('en-US')} or more half of the time`,
          )
        assert.equal(doorOdds(null, atDoors(300), door), says(twice))
      }
    }
  }
  // A tagged symbol pays more behind the Getaway, so few tags make worse odds of the same score.
  const { ride } = vault(100)
  for (let tags = 0; tags < 10; tags++) {
    const g = atDoors(400, [0, 1, 2, 3, 4, 5, 6, 7, 8].slice(0, tags))
    const p = chance('getaway', venue, tags, bank.winsAt(100) - 400)
    assert.equal(doorOdds(ride, g, 'getaway'), `Wins chips ${often(p)}`)
    assert.equal(
      doorOdds(null, g, 'getaway'),
      `Pays ${half('getaway', venue, tags)} or more half of the time`,
    )
  }
  assert.ok(half('getaway', venue, 2) < half('getaway', venue, 8))
  // Further from the goal than any play ever paid, a door does not pretend one might.
  const far = { ...atDoors(0), setup: -5000 }
  assert.equal(doorOdds(vault(100).ride, far, 'getaway'), 'Never won chips from here in our count')
})

test('the doors card prints the odds of the open doors only, and practice none', () => {
  const g = atDoors(400, [0, 1, 2])
  const html = doors(g, false, '', (m) => `odds of ${m}`)
  for (const m of modes) assert.equal(html.includes(`odds of ${m}`), unlocked(g.tags).includes(m), m)
  assert.ok(html.includes(`Counted over ${plays.toLocaleString('en-US')} plays of each room`))
  assert.ok(!/class="odds"|Counted/.test(doors(g, true)))
})

test('Double down says what is needed and that doubling never changes how often', () => {
  for (const stake of [100, 1000, 10000]) {
    const wins = bank.winsAt(stake)
    const behind = text(doubler(vault(stake), atDoors(400)))
    const best = Math.max(...modes.map((m) => chance(m, venue, 9, wins - 400)))
    assert.ok(behind.startsWith(`${wins - 400} more points win chips.`), behind)
    assert.ok(
      behind.includes(`double the payout. Your best door wins ${often(best)}, doubled or not.`),
      behind,
    )
    // Only an open door can be the best one.
    const alone = text(doubler(vault(stake), atDoors(400, [0])))
    assert.ok(alone.includes(`wins ${often(chance('getaway', venue, 1, wins - 400))},`), alone)
    assert.ok(text(doubler(vault(stake), atDoors(wins - 1))).startsWith('1 more point wins chips.'))
    const ahead = text(doubler(vault(stake), atDoors(wins)))
    assert.ok(ahead.startsWith('You are ahead. This heist cannot lose.'), ahead)
    assert.ok(!ahead.includes('best door'), ahead)
    const short = text(doubler(vault(stake, {}, stake - 1), atDoors(400)))
    assert.ok(short.includes(`Needs ${bank.chips(stake)} more chips`) && !short.includes('best door'), short)
    const raised = text(doubler(vault(stake, { raised: true }), atDoors(400)))
    assert.ok(raised.includes(`${wins - 400} more points win chips.`) && raised.includes('riding'), raised)
    for (const says of [behind, ahead, short, raised]) assert.doesNotMatch(says, /back|need(s)? .* more to/i)
  }
  assert.ok(text(doubler(vault(100), { ...atDoors(0), setup: -9000 })).includes('No door won from here'))
  assert.equal(doubler(bank.opening(), atDoors(400)), '')
})

test('the guide says what comes of a nudge, and the first card makes no promise', () => {
  const [yours, other, same] = /about (\d+) .* way, (\d+) .* and (\d+) in/
    .exec(nudgeOdds())!
    .slice(1)
    .map(Number)
  const share = (cups: number[]) => cups.map((n) => (100 * n) / cups.reduce((sum, n) => sum + n))
  const all = share([0, 1, 2].map((i) => nudge.cup.reduce((sum, cups) => sum + cups[i], 0)))
  assert.equal(yours + other + same, 100)
  for (const [i, said] of [yours, other, same].entries()) assert.ok(Math.abs(said - all[i]) <= 1, nudgeOdds())
  // A location where more go the other way is named with its own numbers, and no other is.
  for (const [i, { name }] of venues.entries()) {
    const [mine, theirs] = share(nudge.cup[i]).map(Math.round)
    assert.equal(
      nudgeOdds().includes(`At ${name} it is ${mine} your way and ${theirs} the other.`),
      theirs > mine,
    )
    assert.equal(nudgeOdds().includes(name), theirs > mine)
  }
  assert.ok(guide().includes(nudgeOdds()))
  assert.ok(intro(bank.opening()).includes('It won’t always go your way.'))
})

test('the guide prints every draw a room makes, as the rules draw it', () => {
  const line = (room: keyof typeof helpText, name: string) =>
    helpText[room].lines.find(([label]) => label.startsWith(name))![1]
  // Every stop of a reel is as likely as the next, so its ten places are the odds.
  const symbols = ['M', 'S', 'B', 'W'].map((s) => [...strip].filter((c) => c === s).length)
  assert.ok(line('reels', 'Moon / star').startsWith(`${symbols.join(' / ')} in ${strip.length}`))
  assert.equal(spin, paying())
  assert.equal(line('reels', 'A spin'), often(spin))
  assert.ok(line('diamond', 'Collector').startsWith(`1 in ${sweepOdds}.`))
  assert.equal(line('diamond', 'Chance per'), `1 in ${sockets}`)
  assert.equal((line('diamond', 'Each diamond').match(/\d+/g) ?? []).join(), carats.join())
  assert.equal(
    (line('dynamite', 'Front hall').match(/\d+/g) ?? []).join(),
    hallTiles.filter((n) => n > keg).join(),
  )
  for (let n = 0; n < 300; n++) {
    assert.deepEqual([...tray(n, 'dynamite')].sort(), [...hallTiles].sort())
    for (const i of tunnels.keys()) assert.deepEqual([...chamber(n, i)].sort(), [...tunnels[i].tiles].sort())
  }
  const burns = Array.from({ length: 5000 }, (_, n) => fuseLength(n))
  for (let n = fuseMin; n <= 6; n++)
    assert.ok(Math.abs(burns.filter((b) => b === n).length / burns.length - 1 / 5) < 0.03, n + ' safes')
})

test('the crate odds say what a common crate holds', () => {
  const b = { ...bank.opening(), crates: 1 }
  const says = text(oddsPanel(b))
  const [, one] = /each common piece you do not own 1 time in (\d+), and else 100 chips/.exec(says)!
  const spread = Array.from({ length: 1600 }, (_, i) => bank.openCrate({ ...b }, 0, i / 1600)!)
  for (const ware of bank.wares.filter((w) => w.rarity === 'common' && w.price))
    assert.equal(spread.filter((p) => p.ware?.id === ware.id).length, 1600 / Number(one), ware.id)
  assert.ok(spread.every((p) => p.ware || p.chips === 100))
  // A rarer crate goes evenly over what is missing, and pays only once nothing is.
  const rare = Array.from({ length: 400 }, (_, i) => bank.openCrate({ ...b }, 0.7, i / 400)!)
  for (const ware of bank.wares.filter((w) => w.rarity === 'rare'))
    assert.equal(rare.filter((p) => p.ware === ware).length, 100, ware.id)
  assert.ok(says.includes('100 common, 300 rare, 1,000 epic, 5,000 legendary'))
})
