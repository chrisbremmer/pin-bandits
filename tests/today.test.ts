import assert from 'node:assert/strict'
import test from 'node:test'
import { initPhysics } from '../src/physics'
import { advance, start, type Action } from '../src/rules'
import { twistById, setupDrops } from '../src/games/twist'
import type { Route, Table, Week } from '../src/league'
import {
  block,
  clock,
  cracked,
  crime,
  everyName,
  look,
  midnight,
  news,
  reached,
  standing,
  stamps,
  step,
  strip,
} from '../src/today/day'
import { chart, credits, doors, drop, lay, word, worth } from '../src/today/intel'

await initPhysics()

const seed = 12345
const shot = (lane: number, rail = 1, nudge = 0): Action => ({
  type: 'drop',
  lane,
  rail,
  ...(nudge ? { nudge } : {}),
})
const finish: Action[] = [
  { type: 'choose', mode: 'getaway' },
  { type: 'volley', wide: true, rail: 1 },
]
const run = (id: number, name: string, kind: 'blind' | 'inside', drops: Action[]): Route => {
  const actions = [...drops, ...finish]
  const g = actions.reduce(advance, start(seed))
  return { id, name, kind, score: g.setup + g.bonus, actions }
}
const lines = [
  { score: 1000, reached: 151, of: 301 },
  { score: 1400, reached: 60, of: 301 },
  { score: 2200, reached: 15, of: 301 },
]
type Played = [id: number, name: string, blind: number | null, inside: number | null]
const table = (rows: Played[], day = '2026-12-24', me = 1): Table => ({
  day,
  crew: { code: 'ABCDEFGHJK', name: 'Quiet Owls' },
  par: 1000,
  crack: 2000,
  sealed: false,
  rows: rows.map(([id, name, blind, inside]) => ({
    id,
    name,
    blind,
    inside,
    you: id === me,
    standin: false,
    scout: 0,
  })),
})

test('the main button follows from where the day stands', () => {
  const at = { signed: true, running: false, stage: 'blind' as const, read: false }
  assert.equal(step({ ...at, signed: false, running: true }), 'sign')
  assert.equal(step(at), 'blind')
  assert.equal(step({ ...at, running: true }), 'resume')
  assert.equal(step({ ...at, stage: 'intel' }), 'read')
  assert.equal(step({ ...at, stage: 'intel', read: true }), 'inside')
  assert.equal(step({ ...at, stage: 'intel', read: true, running: true }), 'resume')
  assert.equal(step({ ...at, stage: 'done', read: true }), 'done')
})

test('a score is named by the highest line it reached', () => {
  assert.deepEqual(
    [999, 1000, 1399, 1400, 2200, 9000].map((s) => reached(s, lines)),
    [-1, 0, 0, 1, 2, 2],
  )
  assert.equal(crime(999, lines), 'Slim Pickings')
  assert.equal(crime(1400, lines), 'Grand Larceny')
})

test('the countdown ends at local midnight, on the nights the clocks change too', () => {
  const zone = process.env.TZ
  try {
    const hours = (y: number, m: number, d: number) => {
      const noon = new Date(y, m, d, 12)
      return (midnight(noon) - noon.getTime()) / 3600000
    }
    process.env.TZ = 'America/Chicago'
    assert.equal(hours(2026, 11, 24), 12)
    const spring = new Date(2026, 2, 8)
    assert.equal((midnight(spring) - spring.getTime()) / 3600000, 23)
    const autumn = new Date(2026, 10, 1)
    assert.equal((midnight(autumn) - autumn.getTime()) / 3600000, 25)
    // The last night of a month and of a year roll over.
    assert.deepEqual(new Date(midnight(new Date(2026, 11, 31, 23, 59))), new Date(2027, 0, 1))
  } finally {
    if (zone === undefined) delete process.env.TZ
    else process.env.TZ = zone
  }
  assert.equal(clock(4 * 3600000 + 5 * 60000), '4h 05m')
  assert.equal(clock(65000), '1:05')
  assert.equal(clock(-5), '0:00')
})

test('the result block says what was hit and never from where', () => {
  const runs = [shot(0), shot(1), shot(2), shot(3)]
  const marks = strip(seed, null, [...runs, ...finish])
  assert.equal([...marks].length, 4)
  // Each mark is the first new symbol that ball tagged.
  let g = start(seed)
  for (const [i, a] of runs.entries()) {
    const had = g.tags.length
    g = advance(g, a)
    const first = g.tags[had]
    assert.equal([...marks][i], first === undefined ? '⬛' : ['🌙', '⭐', '⚡'][Math.floor(first / 3)])
  }
  assert.equal([...strip(seed, twistById('short-fuse')!, [...runs, ...finish])].length, 3)
  const o = {
    day: '2026-12-24',
    place: 'The Underworld',
    strip: marks,
    door: 'getaway' as const,
    blind: 1430,
    lines,
    url: 'http://localhost:4173/#today',
  }
  assert.equal(
    block(o),
    `Pin Bandits · Thu 24 Dec · The Underworld\n${marks} → Getaway\nBlind 1,430, 430 over par · Grand Larceny\nhttp://localhost:4173/#today`,
  )
  const inside = (score: number, done: boolean, open: number) =>
    block({ ...o, blind: 1000, inside: score, crack: 2000, crew: { done, open } })
      .split('\n')
      .slice(2, 4)
  assert.deepEqual(inside(2000, true, 1), [
    'Blind 1,000, on par · Petty Theft',
    'Inside job 2,000 · 🔓 cracked it',
  ])
  assert.equal(inside(1500, true, 0)[1], 'Inside job 1,500 · 🔓 the crew cracked it')
  assert.equal(inside(1500, false, 2)[1], 'Inside job 1,500 · 🔒 not cracked yet')
  assert.equal(inside(1500, false, 0)[1], 'Inside job 1,500 · 🔒 the vault held')
  // The block takes no inputs of a run, so there is nothing in it to leak.
  assert.doesNotMatch(block(o), /chute|rail|nudge/i)
})

test('the map holds every shown shot once, under the name of whoever showed it first', () => {
  const ann = run(1, 'Ann', 'blind', [shot(0), shot(1), shot(2), shot(3)])
  const bob = run(2, 'Bob', 'blind', [shot(0), shot(1, -1), shot(2, 1, 1), shot(3)])
  const again = run(2, 'Bob', 'inside', [shot(0), shot(1), shot(2, 1, 1), shot(4)])
  const lookout = { step: 0, chute: 4, rail: -1, nudge: 1 }
  const known = chart([ann, bob, again], [lookout, { step: 0, chute: 0, rail: 1, nudge: 0 }])
  assert.deepEqual(
    known.map((list) => list.map((k) => word(k) + ' ' + (k.by?.name ?? 'lookout'))),
    [
      ['0/0/1/0 Ann', '0/4/-1/1 lookout'],
      ['1/1/1/0 Ann', '1/1/-1/0 Bob'],
      ['2/2/1/0 Ann', '2/2/1/1 Bob'],
      ['3/3/1/0 Ann', '3/4/1/0 Bob'],
    ],
  )
  // Bob's inside job used two drops Ann showed first. His own do not count.
  assert.deepEqual(
    credits([ann, bob, again], 2).from.map((t) => [t.who.name, t.drops]),
    [['Ann', 2]],
  )
  assert.deepEqual(
    credits([ann, bob, again], 1).to.map((t) => [t.who.name, t.drops]),
    [['Bob', 2]],
  )
  assert.deepEqual(credits([ann, bob], 1), { from: [], to: [] })
  assert.equal(chart([ann], [], setupDrops(twistById('short-fuse')!)).length, 3)
})

test('a plan is priced by the rules, for the table as it would stand', () => {
  const ann = run(1, 'Ann', 'blind', [shot(0), shot(1), shot(2), shot(3)])
  const plan = chart([ann]).map(([k]) => k)
  const real = ann.actions.slice(0, 4).reduce(advance, start(seed))
  assert.equal(lay(start(seed), plan, 4).setup, real.setup)
  assert.deepEqual(lay(start(seed), plan, 4).tags, real.tags)
  let g = start(seed)
  for (const k of plan) {
    const w = worth(g, k!)!
    const after = advance(g, drop(k!))
    assert.equal(w.points, after.setup - g.setup)
    g = after
  }
  // A drop with nothing pinned is stepped over and never guessed at.
  const gap = lay(start(seed), [plan[0], undefined], 2)
  assert.deepEqual([gap.step, gap.setup], [2, advance(start(seed), drop(plan[0]!)).setup])
  const [best] = doors(seed, null, [ann])
  assert.deepEqual([best.mode, best.who.name], ['getaway', 'Ann'])
  assert.equal(best.bonus + real.setup, ann.score)
})

test('coming back says what changed, once, and never about yourself', () => {
  const morning = {
    table: table([
      [1, 'Ann', 900, null],
      [2, 'Bob', null, null],
      [3, 'Cy', 800, null],
    ]),
    used: [],
    lookouts: false,
  }
  assert.deepEqual(news(undefined, morning), [])
  const seen = look(morning)
  assert.deepEqual(news(seen, morning), [])
  const later = {
    table: table([
      [1, 'Ann', 900, 950],
      [2, 'Bob', 700, null],
      [3, 'Cy', 800, 2100],
    ]),
    used: [3],
    lookouts: true,
  }
  assert.deepEqual(news(seen, later), [
    'Your lookouts are back with three shots.',
    'Cy went back in for 2,100, using your route.',
    'Bob went in blind for 700. One more route on the map.',
  ])
  assert.deepEqual(news(look(later), later), [])
  // Yesterday is nothing to compare with.
  assert.deepEqual(news({ ...seen, day: '2026-12-23' }, later), [])
  assert.match(standing(table([[1, 'Ann', 1, null]])), /alone/)
})

test('one inside job on the line cracks it for everybody', () => {
  const day = (inside: number | null) =>
    cracked(
      table([
        [1, 'Ann', 900, 1000],
        [2, 'Bob', 700, inside],
      ]),
    )
  assert.deepEqual([day(2000).done, day(2000).by!.name], [true, 'Bob'])
  assert.deepEqual([day(1999).done, day(1999).open], [false, 0])
  assert.deepEqual([day(null).done, day(null).open], [false, 1])
})

test('a missed day is a plain date and nothing more', () => {
  const row = (blind: number | null, inside: number | null) => ({ id: 1, blind, inside })
  const week = {
    days: [
      { day: '2026-12-21', sealed: true, rows: [{ id: 1, blind: false, inside: false }] },
      { day: '2026-12-22', sealed: false, crack: 2000, rows: [row(900, 2000)] },
      { day: '2026-12-23', sealed: false, crack: 2000, rows: [row(900, 1999)] },
      { day: '2026-12-24', sealed: false, crack: 2000, rows: [row(900, null)] },
    ],
  } as Pick<Week, 'days'> as Week
  assert.deepEqual(
    stamps(week, 1).map((d) => d.stamp),
    ['none', 'cracked', 'held', 'in'],
  )
})

test('an interrupted run goes on from its last input to the same end', () => {
  const all = [shot(4, -1, 1), shot(1), shot(2, 1, -1), shot(3), ...finish]
  const whole = all.reduce(advance, start(seed))
  for (let cut = 0; cut <= all.length; cut++) {
    // The browser keeps the inputs as text, and nothing else.
    const kept: Action[] = JSON.parse(JSON.stringify(all.slice(0, cut)))
    const back = kept.reduce(advance, start(seed))
    assert.deepEqual(all.slice(cut).reduce(advance, back), whole)
  }
})

test('every name on offer fits the league’s rule', () => {
  for (const name of everyName) assert.match(name, /^[A-Z][a-z]+ [A-Z][a-z]+$/)
  assert.ok(everyName.every((name) => name.length <= 16))
  assert.equal(new Set(everyName).size, everyName.length)
})
