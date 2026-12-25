import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics } from '../src/physics'
import { advance, atTunnels, start, titles, type Action, type Game, type Mode } from '../src/rules'
import { twistById, type Twist } from '../src/games/twist'
import { venues } from '../src/tricks'
import { contracts, getaway } from '../src/job'
import { chance, half, levels, often, plays, reaches } from '../src/games/odds'

before(initPhysics)

const modes = Object.keys(titles) as Mode[]
const locked = modes.filter((mode) => mode !== 'getaway')
/** Every heist a job can put behind the doors: no contract, or any of the six. */
const nights: (Twist | null)[] = [null, ...contracts.map((id) => twistById(id)!)]
const everywhere = (look: (venue: number, twist: Twist | null) => void) => {
  for (const venue of venues.keys())
    for (const twist of nights)
      look(venue, { ...(twist ?? { id: 'none', name: 'No Contract', blurb: 'As built.' }), getaway })
}

test('every door has odds at every location and under every contract, and they only fall as the need grows', () => {
  assert.equal(levels[0], 1)
  assert.ok(plays >= 10000)
  everywhere((venue, twist) => {
    for (const mode of modes) {
      const name = [mode, venue, twist?.id].join(' ')
      // Nothing left to need is certain, and no room pays a fortune.
      assert.equal(chance(mode, venue, twist, 0), 1, name)
      assert.equal(chance(mode, venue, twist, 100000), 0, name)
      let last = 1
      for (let need = 0; need <= 3000; need += 10) {
        const p = chance(mode, venue, twist, need)
        assert.ok(p >= 0 && p <= last, name + ' at ' + need)
        last = p
      }
      // What it pays half of the time is what the odds say it does.
      assert.ok(Math.abs(chance(mode, venue, twist, half(mode, venue, twist)) - 0.5) < 0.02, name)
    }
  })
})

test('a rate moves the odds with the awards: at half pay a room has to roll twice as much', () => {
  for (const need of [100, 200, 300, 400]) {
    const night: Twist = { ...twistById('steady-hands')!, getaway: 50 }
    assert.equal(chance('getaway', 2, night, need), chance('getaway', 2, null, 2 * need))
    // Demolition Night triples Dynamite and leaves the wheel alone.
    const shut = twistById('demolition-night')!
    assert.equal(chance('dynamite', 0, shut, 3 * need), chance('dynamite', 0, null, need))
    assert.equal(chance('wheel', 0, shut, need), chance('wheel', 0, null, need))
  }
  // Read straight off the table, and along the line between two of its levels.
  const pays = levels.map((_, i) => 100 * i)
  assert.equal(reaches(pays, 0), 1)
  assert.equal(reaches(pays, 300), levels[3])
  assert.ok(Math.abs(reaches(pays, 250) - (levels[2] + levels[3]) / 2) < 1e-9)
  assert.equal(reaches(pays, 100 * levels.length), 0)
})

test('on a job a door the player had to open usually pays more than the one that is always open', () => {
  everywhere((venue, twist) => {
    for (const mode of locked) {
      if (twist?.shut?.includes(mode)) continue
      assert.ok(half(mode, venue, twist) > half('getaway', venue, twist), mode + ' ' + twist?.id)
      for (const need of [200, 300, 400, 600])
        assert.ok(
          chance(mode, venue, twist, need) >= chance('getaway', venue, twist, need) - 0.02,
          [mode, venue, twist?.id, need].join(' '),
        )
    }
  })
})

/** One turn in a room by somebody with no plan. */
function turn(g: Game, R: (n: number) => number): Action {
  if (g.phase === 'reels') return { type: 'spin', ...(g.spins && { hold: R(6) - 1 }) }
  if (g.phase === 'wheel') return { type: 'wheel' }
  if (g.phase === 'diamond')
    return g.offer.length ? { type: 'upgrade', tool: g.offer[R(g.offer.length)] } : { type: 'respin' }
  if (atTunnels(g)) return { type: 'tunnel', room: R(3) }
  const sealed = (g.tunnel < 0 ? g.safes : g.chamber).flatMap((n, i) => (n ? [] : [i]))
  return { type: 'pick', index: sealed[R(sealed.length)] }
}
test('the odds a door prints are the odds of its room, played again on other boards', () => {
  let s = 7
  const R = (n: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return Math.floor((s / 4294967296) * n)
  }
  const rounds = 2500
  for (const mode of ['reels', 'wheel', 'diamond', 'dynamite'] as const) {
    const pays = Array.from({ length: rounds }, () => {
      let g = start(R(2 ** 30), mode)
      while (g.phase !== 'done') g = advance(g, turn(g, R))
      return g.bonus
    })
    for (const need of [200, 400, 600, 800, 1000, 1400]) {
      const seen = pays.filter((n) => n >= need).length / rounds
      const said = chance(mode, 0, null, need)
      // Three standard errors, and a little for reading between two levels.
      assert.ok(Math.abs(seen - said) < 0.045, [mode, need, seen, said.toFixed(3)].join(' '))
    }
  }
})

test('odds are said as a plain fraction, and never as better than they are', () => {
  for (const [p, words] of [
    [1, 'nearly every time'],
    [0.96, 'nearly every time'],
    [0.9, 'about 9 times in 10'],
    [0.89, 'about 4 times in 5'],
    [0.75, 'about 3 times in 4'],
    [2 / 3, 'about 2 times in 3'],
    [0.52, 'about 1 time in 2'],
    [0.499, 'about 2 times in 5'],
    [0.1 + 0.2 + 0.1, 'about 2 times in 5'],
    [1 / 3 - 1e-12, 'about 1 time in 3'],
    [0.26, 'about 1 time in 4'],
    [0.104, 'about 1 time in 10'],
    [0.02, 'about 1 time in 50'],
    [0.018, 'about 1 time in 60'],
    [0.01, 'less than 1 time in 60'],
    [0, 'less than 1 time in 60'],
  ] as const)
    assert.equal(often(p), words, p + '')
  let last = 0
  for (let p = 0.017; p <= 0.95; p += 0.001) {
    const [, top, bottom] = /^about (\d+) times? in (\d+)$/.exec(often(p))!
    const said = Number(top) / Number(bottom)
    // Never above, never far below, and a better chance is never said to be a worse one.
    const words = `${p.toFixed(3)} is said as ${top} in ${bottom}`
    assert.ok(said <= p + 1e-9 && p - said <= Math.max(0.055, p * 0.41), words)
    assert.ok(said >= last, words)
    last = said
  }
})
