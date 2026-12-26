import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics } from '../src/physics'
import { advance, atTunnels, start, titles, type Action, type Game, type Mode } from '../src/rules'
import { twistById, type Twist } from '../src/games/twist'
import { venues } from '../src/tricks'
import { contracts, getaway } from '../src/job'
import { chance, half, levels, often, plays, reaches } from '../src/games/jobodds'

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
      // What it pays half of the time is what the odds say it does, and it is no less than half.
      const evenly = chance(mode, venue, twist, half(mode, venue, twist))
      assert.ok(Math.abs(evenly - 0.5) < 0.02 && evenly > 0.5 - 1e-9, name)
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

test('a room that pays in lumps says of every need the chance of the next sum it pays', () => {
  // Somebody 5 short of 300 needs just what somebody 145 short of 150 more does.
  const pays = [
    [150, 1],
    [300, 0.5],
    [500, 0.2],
  ]
  for (const [need, says] of [
    [0, 1],
    [150, 1],
    [151, 0.5],
    [295, 0.5],
    [300, 0.5],
    [305, 0.2],
    [500, 0.2],
    [501, 0],
  ])
    assert.equal(reaches(pays, need), says, need + '')
  // So it is with the wheel, which pays 500 and then hardly anything before 550.
  for (let need = 505; need <= 550; need += 5)
    assert.equal(chance('wheel', 0, null, need), chance('wheel', 0, null, 550), need + '')
  assert.ok(chance('wheel', 0, null, 500) - chance('wheel', 0, null, 505) > 0.1)
  // Every award there is a multiple of ten, so a rate moves the sums and nothing is lost to rounding.
  const pockets = twistById('empty-pockets')!
  for (let need = 0; need <= 1600; need += 2)
    assert.equal(chance('wheel', 0, pockets, (3 * need) / 2), chance('wheel', 0, null, need), need + '')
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
const dice = (s: number) => (n: number) => {
  s = (Math.imul(s, 1664525) + 1013904223) >>> 0
  return Math.floor((s / 4294967296) * n)
}
const byLuck = ['reels', 'wheel', 'diamond', 'dynamite'] as const
const played = (mode: Mode, rounds: number, R: (n: number) => number, twist?: Twist) =>
  Array.from({ length: rounds }, () => {
    let g = start(R(2 ** 30), mode, twist)
    while (g.phase !== 'done') g = advance(g, turn(g, R))
    return g.bonus
  })
test('the odds a door prints are the odds of its room, played again on other boards', () => {
  const R = dice(7),
    rounds = 2500
  for (const mode of byLuck) {
    const pays = played(mode, rounds, R)
    for (const need of [200, 400, 600, 800, 1000, 1400]) {
      const seen = pays.filter((n) => n >= need).length / rounds
      const said = chance(mode, 0, null, need)
      // Three standard errors, and a little for reading between two levels.
      assert.ok(Math.abs(seen - said) < 0.045, [mode, need, seen, said.toFixed(3)].join(' '))
    }
  }
})

test('at no need, and at no rate, is a chance better than the plays bear out', () => {
  const R = dice(8),
    rounds = 20000
  const nights: [(typeof byLuck)[number], Twist | null][] = [
    ...byLuck.map((mode): [typeof mode, null] => [mode, null]),
    ['wheel', twistById('empty-pockets')!],
    ['dynamite', twistById('demolition-night')!],
  ]
  for (const [mode, twist] of nights) {
    const pays = played(mode, rounds, R, twist ?? undefined).sort((a, b) => a - b)
    // The needs that a score can leave, which go up in fives: a room pays in tens at the least.
    for (let need = 100, below = 0; need <= 1500; need += 5) {
      while (pays[below] < need) below++
      const seen = 1 - below / rounds,
        said = chance(mode, 0, twist, need),
        words = [mode, twist?.id, need, seen, said.toFixed(3)].join(' ')
      // The sums of the wheel are worked out, so there only the luck of these plays is left.
      assert.ok(said - seen < (mode === 'wheel' ? 0.015 : 0.03), words)
      if (mode === 'wheel') assert.ok(seen - said < 0.02, words)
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
