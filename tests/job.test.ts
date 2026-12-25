import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics, shoot, type Path } from '../src/physics'
import { supply } from '../src/shot'
import { advance, start, type Action, type Game } from '../src/rules'
import { cups as faces } from '../src/games/setup'
import { dropName, gadget, gadgets, kitSize, marked, markPay } from '../src/games/kit'
import { allows, checkTwist, openDoors, twistById, twists, type Twist } from '../src/games/twist'
import * as job from '../src/job'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'

before(initPhysics)

/** Every shot of every board, worked out ahead: dealing reads 120 of them. */
const cased = reader(table.shots)
const twist = (extra: Partial<Twist> = {}): Twist => ({
  id: 'test',
  name: 'Test Twist',
  blurb: 'A rule for the tests.',
  ...extra,
})
const drop = (lane: number, rail = 1, nudge = 0): Action => ({ type: 'drop', lane, rail, nudge })
const play = (g: Game, ...actions: Action[]) => actions.reduce(advance, g)
const total = (g: Game) => g.setup + g.bonus
/** What one input paid, line by line. The latest input unless another is named. */
const paid = (g: Game, action = g.actions.length - 1) =>
  Object.fromEntries(g.events.filter((e) => e.action === action).map((e) => [e.label, e.points]))
/** Everything one line of the ledger paid over a heist. */
const line = (g: Game, label: string) =>
  g.events.filter((e) => e.label === label).reduce((n, e) => n + e.points, 0)
const extra = ['Marked symbol', 'Marked cup', ...gadgets.map((g) => g.name)]

type Fake = { cup?: number; double?: boolean; hits?: number[]; branches?: number[]; machines?: number[] }
/** A ball with exactly the detail the physics reports for one. */
function ball(f: Fake): Path {
  const cup = f.cup ?? 3
  const value = faces[cup] * (f.double ? 2 : 1)
  const branches = (f.branches ?? []).map((at) => ({
    start: 0,
    frames: [],
    cup: at,
    value: faces[at],
    parent: 0,
  }))
  const triggers = (f.machines ?? []).map((points) => ({
    x: 0,
    y: 0,
    frame: 0,
    kind: 'chip' as const,
    points,
    ball: 0,
  }))
  const tricks =
    value -
    faces[cup] +
    triggers.reduce((n, t) => n + t.points, 0) +
    branches.reduce((n, b) => n + b.value, 0)
  return { cup, value, tricks, hits: f.hits ?? [], gate: 0, frames: [], contacts: [], branches, triggers }
}
/** Play with shots made to order, by setup drop, then hand the physics its job back. */
function rigged<T>(shot: (step: number, lane: number) => Fake, run: () => T): T {
  supply((_seed, step, lane) => ball(shot(step, lane)))
  try {
    return run()
  } finally {
    supply(shoot)
  }
}

// ─────────────── marks and gadgets, inside the rules

test('marks, a kit and a rate for the Getaway are checked like every other house rule', () => {
  const marks = [
    [0, 0],
    [8, 6],
    [4, 3],
    [2, 5],
  ]
  const clean = checkTwist(twist({ getaway: 50, marks, kit: ['chalk', 'swag'] }))
  assert.deepEqual(clean, twist({ getaway: 50, marks, kit: ['chalk', 'swag'] }))
  assert.notEqual(clean.marks, marks)
  // Fields keep their fixed order after the catalogue's own.
  assert.deepEqual(
    Object.keys(checkTwist({ kit: ['owl'], marks, getaway: 0, blurb: 'c', name: 'A B', id: 'a', drops: 4 })),
    ['id', 'name', 'blurb', 'drops', 'getaway', 'marks', 'kit'],
  )
  // A pair for every setup drop: three when the twist plays three.
  assert.deepEqual(checkTwist(twist({ drops: 3, marks: marks.slice(1) })).marks, marks.slice(1))
  assert.deepEqual(
    checkTwist(twist({ kit: gadgets.slice(0, kitSize).map((g) => g.id) })).kit?.length,
    kitSize,
  )
  const bad: [string, Partial<Twist> | Record<string, unknown>][] = [
    ['three pairs for four drops', { marks: marks.slice(1) }],
    ['four pairs for three drops', { drops: 3, marks }],
    ['five pairs', { marks: [...marks, [0, 0]] }],
    ['no pairs', { marks: [] }],
    ['a pair of three', { marks: [[0, 0, 0], ...marks.slice(1)] }],
    ['a pair of one', { marks: [[0], ...marks.slice(1)] }],
    ['a tenth symbol', { marks: [[9, 0], ...marks.slice(1)] }],
    ['an eighth cup', { marks: [[0, 7], ...marks.slice(1)] }],
    ['a negative symbol', { marks: [[-1, 0], ...marks.slice(1)] }],
    ['half a cup', { marks: [[0, 1.5], ...marks.slice(1)] }],
    ['a symbol by name', { marks: [['moon', 0], ...marks.slice(1)] }],
    ['marks that are not a list', { marks: { 0: [0, 0] } }],
    ['an empty kit', { kit: [] }],
    ['a kit of five', { kit: gadgets.slice(0, kitSize + 1).map((g) => g.id) }],
    ['a gadget nobody made', { kit: ['skeleton-key'] }],
    ['the same gadget twice', { kit: ['swag', 'swag'] }],
    ['a gadget by number', { kit: [0] }],
    ['a kit that is not a list', { kit: 'swag' }],
    ['an inherited name', { kit: ['constructor'] }],
    ['a Getaway that costs points', { getaway: -50 }],
    ['a Getaway past any bonus', { getaway: 301 }],
    ['half a percent', { getaway: 50.5 }],
    ['a rate in words', { getaway: '50' }],
  ]
  for (const [what, fields] of bad) assert.throws(() => checkTwist(twist(fields as Partial<Twist>)), what)
  // No twist of the catalogue carries any of the three.
  for (const t of twists) assert.ok(!('marks' in t) && !('kit' in t) && !('getaway' in t), t.id)
  // The rules run a job's twist through the same check as any other.
  assert.throws(() => start(0, undefined, twist({ kit: ['skeleton-key'] })))
})

test('a mark pays its printed bonus on the drop it stands on, each on a line of its own', () => {
  assert.deepEqual(markPay, { symbol: 150, cup: 200 })
  const marks = [
    [4, 2],
    [4, 2],
    [0, 6],
    [8, 0],
  ]
  const shots: Fake[] = [
    { cup: 2, hits: [4] },
    { cup: 5, hits: [4, 1] },
    { cup: 6, hits: [3] },
    { cup: 1, hits: [7] },
  ]
  rigged(
    (step) => shots[step],
    () => {
      let plain = start(1, undefined, twist()),
        g = start(1, undefined, twist({ marks }))
      const added: Record<string, number>[] = [
        { 'Marked symbol': 150, 'Marked cup': 200 },
        // Struck again on a later drop, a marked symbol pays again. The cup was missed.
        { 'Marked symbol': 150 },
        { 'Marked cup': 200 },
        {},
      ]
      for (const [step, more] of added.entries()) {
        assert.deepEqual(marked(g), { mark: marks[step] })
        plain = advance(plain, drop(step))
        g = advance(g, drop(step))
        // The printed game's own lines first, untouched, then the marks.
        assert.deepEqual(paid(g), { ...paid(plain), ...more })
        assert.deepEqual(Object.keys(paid(g)).slice(-Object.keys(more).length || 99), Object.keys(more))
      }
      assert.equal(total(g) - total(plain), 700)
      assert.equal(g.phase, 'doors')
      assert.deepEqual(marked(g), { mark: undefined })
      assert.equal(
        total(g),
        g.events.reduce((n, e) => n + e.points, 0),
      )
    },
  )
  assert.deepEqual(marked(start(1)), { mark: undefined })
})

test('any ball of a drop takes the framed cup, the one that split off like the one launched, once a drop', () => {
  const marks = [0, 1, 2, 3].map(() => [8, 2])
  const shots: Fake[] = [
    // The second ball alone, with the first beside the frame.
    { cup: 3, branches: [2], hits: [8] },
    // Every ball of the drop.
    { cup: 2, branches: [2, 2] },
    // Two came down next to it.
    { cup: 5, branches: [1, 3] },
    { cup: 2, branches: [0] },
  ]
  const kit = ['chalk', 'birds', 'plumb', 'crowbar']
  rigged(
    (step) => shots[step],
    () => {
      const g = play(start(1, undefined, twist({ marks, kit })), drop(0), drop(1), drop(2), drop(3))
      const pays = [0, 1, 2, 3].map((action) =>
        Object.fromEntries(Object.entries(paid(g, action)).filter(([label]) => extra.includes(label))),
      )
      assert.deepEqual(pays, [
        { 'Marked symbol': 150, 'Marked cup': 200, 'Chalk Line': 125, 'Two Birds': 450, 'Plumb Bob': 225 },
        { 'Marked cup': 200, 'Chalk Line': 125 },
        { 'Plumb Bob': 225 },
        { 'Marked cup': 200, 'Chalk Line': 125, Crowbar: 90 },
      ])
    },
  )
  // Boards where only the ball that split off finds the frame, with the real physics.
  for (const [seed, tier, stop, lane, rail, nudge] of [
    [316969044, 0, 0, 1, 1, 0],
    [2390701457, 0, 0, 2, -1, 0],
    [7, 0, 0, 0, -1, 0],
    [11, 0, 0, 1, -1, 1],
  ]) {
    const v = job.deal(seed, tier, stop, 0, [], cased)
    const g = advance(start(v.seed, undefined, v.twist), drop(lane, rail, nudge))
    const cup = v.twist.marks![0][1]
    assert.notEqual(g.landed[0], cup)
    assert.ok(g.paths[0].branches.some((b) => b.cup === cup))
    assert.equal(paid(g)['Marked cup'], 200, 'job ' + seed)
  }
})

test('no card pays for the cup or the symbol beside the one it names', () => {
  /** The lines a job adds to one drop, with the fourth cup from the left framed out of the way. */
  const lines = (shot: Fake, kit: string[]) =>
    rigged(
      () => shot,
      () =>
        Object.keys(
          paid(play(start(1, undefined, twist({ marks: Array(4).fill([4, 2]), kit })), drop(0, 1, 1))),
        ).filter((label) => extra.includes(label)),
    )
  for (let cup = 0; cup < 7; cup++)
    assert.deepEqual(
      lines({ cup }, ['chalk', 'plumb', 'crowbar', 'birds']),
      [
        cup === 2 && 'Marked cup',
        cup === 2 && 'Chalk Line',
        cup === 3 && 'Plumb Bob',
        (cup === 0 || cup === 6) && 'Crowbar',
      ].filter(Boolean),
      'cup ' + (cup + 1),
    )
  for (let id = 0; id < 9; id++)
    assert.deepEqual(
      lines({ cup: 1, hits: [id] }, ['loupe', 'owl', 'swag', 'set']),
      [id === 4 && 'Marked symbol', id === 4 && 'Jeweller’s Loupe', id < 3 && 'Night Owl', 'Swag Bag'].filter(
        Boolean,
      ),
      'symbol ' + id,
    )
  // Neither mark is both marks, and a nudged drop with nothing to show for it pays no habit but the chute's.
  assert.deepEqual(lines({ cup: 2 }, ['birds']), ['Marked cup'])
  assert.deepEqual(lines({ cup: 1, hits: [4] }, ['birds']), ['Marked symbol'])
  assert.deepEqual(lines({ cup: 1 }, ['gloves', 'plan', 'oil', 'keys']), ['Floor Plan'])
})

test('a job’s Getaway pays half whichever of its three heists is played, and no other door is touched', () => {
  assert.equal(job.getaway, 50)
  const half = twist({ getaway: job.getaway })
  const ways: Action[][] = [
    [{ type: 'volley', wide: true, rail: 1 }],
    [{ type: 'quiet' }, drop(1), drop(3)],
    [{ type: 'chase' }, ...[0, 1, 2].map((lane): Action => ({ type: 'steer', lane }))],
  ]
  for (const seed of [40, 41, 42, 43, 44])
    for (const way of ways) {
      const awards = (rules?: Twist) =>
        play(start(seed, 'getaway', rules), ...way).events.map((e) => [e.label, e.points] as const)
      const halved = awards().flatMap(([label, points]) =>
        points > 1 ? [[label, Math.floor(points / 2)] as const] : [],
      )
      assert.deepEqual(awards(half), halved)
      // It stands over whatever a contract pays behind its doors.
      assert.deepEqual(awards(twist({ getaway: 50, bonus: { percent: 300 } })), halved)
    }
  const spun = (rules?: Twist) =>
    play(start(9, 'wheel', rules), { type: 'wheel' }).events.map((e) => [e.label, e.points])
  assert.deepEqual(spun(half), spun())
  assert.deepEqual(
    spun(twist({ getaway: 50, bonus: { percent: 300 } })),
    spun(twist({ bonus: { percent: 300 } })),
  )
})

/** Four drops for each gadget, and how many times over its card is earned on them. */
const cases: Record<string, { marks?: number[][]; shots?: Fake[]; drops?: Action[]; times: number }> = {
  chalk: {
    marks: [
      [8, 1],
      [8, 2],
      [8, 1],
      [8, 4],
    ],
    shots: [{ cup: 1 }, { cup: 1 }, { cup: 1 }, { cup: 0 }],
    times: 2,
  },
  loupe: {
    marks: [
      [0, 6],
      [1, 6],
      [2, 6],
      [3, 6],
    ],
    shots: [{ hits: [5] }, { hits: [1] }, { hits: [2, 7] }, { hits: [3] }],
    times: 3,
  },
  birds: {
    marks: [
      [0, 1],
      [1, 1],
      [2, 1],
      [3, 1],
    ],
    // Both, the symbol alone, the cup alone, both.
    shots: [{ cup: 1, hits: [0] }, { cup: 3, hits: [1] }, { cup: 1 }, { cup: 1, hits: [3, 4] }],
    times: 2,
  },
  plumb: { shots: [{ cup: 3 }, { cup: 2 }, { cup: 3 }, { cup: 4 }], times: 2 },
  crowbar: { shots: [{ cup: 0 }, { cup: 6 }, { cup: 5 }, { cup: 1 }], times: 2 },
  // The second drop finishes the moons and the stars together, the last one the bolts.
  set: { shots: [{ hits: [0, 1] }, { hits: [2, 3, 4, 5] }, { hits: [6] }, { hits: [0, 7, 8] }], times: 3 },
  // All nine tagged: six doors stand open after the last drop.
  keys: { shots: [{ hits: [0, 1] }, { hits: [2, 3, 4, 5] }, { hits: [6] }, { hits: [0, 7, 8] }], times: 6 },
  // A moon pays when it is first tagged, not when it is struck again.
  owl: { shots: [{ hits: [0, 4] }, { hits: [0, 1] }, { hits: [2, 8] }, { hits: [1, 2] }], times: 3 },
  gloves: { drops: [drop(0), drop(1, 1, 1), drop(2), drop(3, -1, -1)], times: 2 },
  plan: { drops: [drop(2), drop(2), drop(3), drop(2, -1)], times: 2 },
  // A machine, nothing, the neon marker, a split ball: three of them pay trick points.
  oil: { shots: [{ machines: [30] }, {}, { cup: 0, double: true }, { branches: [2] }], times: 3 },
  // Each symbol once, however often it is struck.
  swag: { shots: [{ hits: [0, 4] }, { hits: [0, 5] }, {}, { hits: [5, 8] }], times: 4 },
}

test('each gadget pays exactly what its card says', () => {
  assert.equal(gadgets.length, 12)
  assert.equal(kitSize, 4)
  // The cards as printed. A change here is a change to the balance report.
  assert.deepEqual(
    gadgets.map((g) => [g.name, g.pay]),
    [
      ['Chalk Line', 125],
      ['Jeweller’s Loupe', 100],
      ['Two Birds', 450],
      ['Plumb Bob', 225],
      ['Crowbar', 90],
      ['Matched Set', 140],
      ['Ring of Keys', 50],
      ['Night Owl', 75],
      ['Kid Gloves', 35],
      ['Floor Plan', 35],
      ['Oil Can', 45],
      ['Swag Bag', 25],
    ],
  )
  assert.deepEqual(
    Object.keys(cases),
    gadgets.map((g) => g.id),
  )
  assert.equal(new Set(gadgets.map((g) => g.name)).size, 12)
  for (const card of gadgets) {
    const { marks, shots = [], drops = [0, 1, 2, 3].map((lane) => drop(lane)), times } = cases[card.id]
    assert.equal(gadget(card.id), card)
    // The number on the card is the number paid, and the card hides no other.
    assert.deepEqual(card.text.match(/\d+/g), [String(card.pay)], card.name)
    assert.ok(card.pay > 0 && card.pay % 5 === 0)
    rigged(
      (step) => shots[step] ?? {},
      () => {
        const bare = play(start(1, undefined, twist(marks && { marks })), ...drops)
        const g = play(start(1, undefined, twist({ ...(marks && { marks }), kit: [card.id] })), ...drops)
        assert.equal(line(g, card.name), card.pay * times, card.name)
        // It only ever adds: every other line of the ledger is as it was.
        assert.equal(total(g) - total(bare), card.pay * times, card.name)
        assert.deepEqual(
          g.events.filter((e) => e.label !== card.name).map((e) => [e.action, e.label, e.points]),
          bare.events.map((e) => [e.action, e.label, e.points]),
        )
        for (const e of g.events.filter((e) => e.label === card.name)) assert.equal(e.points % card.pay, 0)
        if (card.id === 'keys') {
          assert.deepEqual(paid(g)['Ring of Keys'], card.pay * openDoors(g.tags, g.twist).length)
          assert.equal(g.events.filter((e) => e.label === card.name).length, 1)
        }
        if (card.id === 'oil')
          for (let a = 0; a < 4; a++) assert.equal(card.name in paid(g, a), 'Trick shots' in paid(g, a))
      },
    )
  }
  // No gadget is named like a line the printed game already writes.
  rigged(
    () => ({ cup: 0, double: true, hits: [0, 1, 2, 3, 4, 5, 6, 7, 8], machines: [10] }),
    () => {
      const labels = play(start(1), drop(0)).events.map((e) => e.label)
      assert.deepEqual(labels, ['Tags', 'Cup', 'Trick shots'])
      assert.ok(!labels.some((l) => extra.includes(l)))
    },
  )
})

test('a full kit pays each card side by side, a bricked-up door is no open door, and nothing multiplies', () => {
  const shots: Fake[] = [
    { cup: 0, hits: [0, 1, 2] },
    { cup: 3, hits: [3, 4, 5] },
    { cup: 6 },
    { cup: 6, hits: [6] },
  ]
  const drops = [drop(1), drop(1, 1, 1), drop(4), drop(0)]
  const kit = ['crowbar', 'gloves', 'plan', 'keys']
  rigged(
    (step) => shots[step],
    () => {
      const alone = Object.fromEntries(
        kit.map((id) => [
          gadget(id)!.name,
          line(play(start(2, undefined, twist({ kit: [id] })), ...drops), gadget(id)!.name),
        ]),
      )
      // Seven tags: the Getaway, Reels, the Diamond Lock, the Wheel and the Motherlode stand open.
      assert.deepEqual(alone, { Crowbar: 270, 'Kid Gloves': 105, 'Floor Plan': 105, 'Ring of Keys': 250 })
      const g = play(start(2, undefined, twist({ kit })), ...drops)
      for (const [name, points] of Object.entries(alone)) assert.equal(line(g, name), points)
      assert.equal(total(g) - total(play(start(2, undefined, twist()), ...drops)), 270 + 105 + 105 + 250)
      // The kit's lines follow the order it was picked in.
      assert.deepEqual(Object.keys(paid(g)).slice(-4), [
        'Crowbar',
        'Kid Gloves',
        'Floor Plan',
        'Ring of Keys',
      ])
      // Demolition Night bricks up Reels and the Diamond Lock: two doors fewer to count.
      const shut = twistById('demolition-night')!
      const night = play(start(2, undefined, { ...shut, kit: ['keys'] }), ...drops)
      assert.deepEqual(openDoors(night.tags, night.twist), ['getaway', 'wheel', 'motherlode'])
      assert.equal(line(night, 'Ring of Keys'), 150)
    },
  )
  // A banner for a drop paid on several lines names the drop, not its last line.
  const g = start(3, undefined, twist({ kit: ['swag'] }))
  assert.equal(dropName(g), 'Drop 1')
  assert.equal(dropName({ ...g, step: 3 }), 'Drop 4')
  assert.equal(dropName({ ...g, phase: 'doors' }), undefined)
  assert.equal(dropName(start(3)), undefined)
  assert.equal(dropName(start(3, undefined, twistById('dead-centre')!)), undefined)
})

// ─────────────── the deal

test('a job is dealt from its seed and its tier, the same every time', () => {
  assert.equal(job.tiers.length, 3)
  assert.equal(new Set(job.tiers.map((t) => t.stamp)).size, 3)
  for (const t of job.tiers) {
    assert.equal(t.targets.length, job.stops)
    assert.deepEqual(
      [...t.targets].sort((a, b) => a - b),
      t.targets,
    )
  }
  for (const id of job.contracts) assert.ok(twistById(id) && id in job.lean, id)
  assert.equal(job.lean['dead-centre'], Math.min(...Object.values(job.lean)))
  // As fitted with `npm run job`, whose tables say what they do to a miss. A
  // change here is a change to those tables, and to `edition`.
  assert.deepEqual(
    job.tiers.map((t) => t.targets),
    [
      [850, 1000, 1150, 1300, 1450],
      [1150, 1300, 1500, 1600, 1800],
      [1400, 1600, 1800, 1950, 2150],
    ],
  )
  assert.deepEqual(job.pitch, [4, -8, 0, -3, 11])
  assert.deepEqual(Object.assign({}, job.lean), {
    'dead-centre': -150,
    'crooked-floor': 0,
    'wrecking-crew': 150,
    'cut-the-power': 0,
    'steady-hands': 50,
    'demolition-night': -50,
  })
  const last = new Set<number>(),
    first = new Set<number>(),
    drawn = new Set<string>()
  let lifted = 0
  for (let seed = 0; seed < 400; seed++)
    for (const tier of [0, 1, 2]) {
      const plan = job.tour(seed * 7919 + 1, tier)
      assert.deepEqual(job.tour(seed * 7919 + 1, tier), plan)
      // Each location once, and the Underworld never last.
      assert.deepEqual(plan.map((s) => s.venue).sort(), [0, 1, 2, 3, 4])
      assert.notEqual(plan[4].venue, 4)
      first.add(plan[0].venue)
      last.add(plan[4].venue)
      // A contract on the third and the fifth vault, two different ones, and nowhere else.
      assert.deepEqual(
        plan.map((s) => !!s.contract),
        [false, false, true, false, true],
      )
      assert.notEqual(plan[2].contract!.id, plan[4].contract!.id)
      // The contract that takes the most off a target is never the last door's.
      assert.notEqual(plan[4].contract!.id, 'dead-centre')
      for (const [i, s] of plan.entries()) {
        if (s.contract) {
          assert.ok(job.contracts.includes(s.contract.id))
          assert.deepEqual(s.contract, twistById(s.contract.id))
          drawn.add(s.contract.id)
        }
        // The tier's figure, moved by the location and the contract, to the nearest 50.
        const exact =
          (job.tiers[tier].targets[i] * (100 + job.pitch[s.venue])) / 100 +
          (job.lean[s.contract?.id ?? ''] ?? 0)
        // The last door always asks for more than any before it, whatever it would have been.
        const floor = i === 4 ? 50 + Math.max(...plan.slice(0, 4).map((at) => at.target)) : 0
        lifted += Number(floor > exact + 25)
        assert.ok(s.target % 50 === 0 && s.target >= floor, [seed, tier, i] + '')
        assert.ok(s.target === floor || Math.abs(s.target - exact) <= 25, [seed, tier, i] + '')
      }
    }
  assert.deepEqual([first.size, last.size, drawn.size], [5, 4, job.contracts.length])
  assert.ok(lifted > 50, 'last doors that had to be lifted: ' + lifted)

  const seed = 20261224
  for (const [stop, kit] of [
    [],
    ['swag'],
    ['swag', 'owl'],
    ['swag', 'owl', 'set'],
    ['swag', 'owl', 'set', 'keys'],
  ].entries()) {
    const boards = new Set<number>()
    for (let attempt = 0; attempt < job.alarms; attempt++) {
      const v = job.deal(seed, 1, stop, attempt, kit, cased)
      assert.deepEqual(job.deal(seed, 1, stop, attempt, kit, cased), v)
      const at = job.tour(seed, 1)[stop]
      assert.deepEqual([v.stop, v.venue, v.target, v.contract], [stop, at.venue, at.target, at.contract])
      // The board is at the stop's location, and one not yet seen there on this job.
      assert.equal(v.seed % 5, v.venue)
      boards.add(v.seed % 30)
      // The heist's house rules: the contract or none, a pair of marks a drop, and the kit.
      assert.deepEqual(checkTwist(v.twist), v.twist)
      assert.equal(v.twist.marks!.length, 4)
      assert.deepEqual(v.twist.kit, kit.length ? kit : undefined)
      assert.equal(v.twist.getaway, job.getaway)
      if (v.contract)
        assert.deepEqual(
          { ...v.twist, getaway: undefined, marks: undefined, kit: undefined },
          { ...v.contract, getaway: undefined, marks: undefined, kit: undefined },
        )
      else assert.deepEqual(Object.keys(v.twist).slice(0, 5), ['id', 'name', 'blurb', 'getaway', 'marks'])
      // The kit changes nothing about the deal but the kit.
      assert.deepEqual(job.deal(seed, 1, stop, attempt, [], cased).twist.marks, v.twist.marks)
    }
    assert.equal(boards.size, job.alarms)
  }
  // Another seed is another job, and a tier moves the targets and nothing else.
  assert.notDeepEqual(job.deal(seed + 1, 1, 0, 0, [], cased), job.deal(seed, 1, 0, 0, [], cased))
  const [low, high] = [0, 2].map((tier) => job.deal(seed, tier, 0, 0, [], cased))
  assert.deepEqual({ ...low, target: 0 }, { ...high, target: 0 })
  assert.ok(high.target > low.target)
})

test('dealing from the shot table is dealing from the physics', () => {
  for (const [seed, stop] of [
    [5, 0],
    [77, 2],
  ])
    assert.deepEqual(job.deal(seed, 0, stop, 1, []), job.deal(seed, 0, stop, 1, [], cased))
})

test('over a thousand dealt vaults, every mark can be hit by a legal shot whatever was played before', () => {
  let vaults = 0,
    walked = 0
  const seen = new Set<string>()
  for (let n = 0; n < 70; n++)
    for (let stop = 0; stop < job.stops; stop++)
      for (let attempt = 0; attempt < job.alarms; attempt++) {
        const v = job.deal(n * 104729 + 3, n % 3, stop, attempt, [], cased)
        const { marks, nudges, once } = v.twist
        vaults++
        seen.add(v.contract?.id ?? '')
        assert.equal(marks!.length, 4)
        const reached = (step: number, legal: (lane: number, nudge: number) => boolean) => {
          let symbol = false,
            cup = false
          for (let lane = 0; lane < 5; lane++)
            for (const rail of [-1, 1])
              for (const nudge of [0, -1, 1]) {
                if (!legal(lane, nudge)) continue
                const shot = cased(v.seed, step, lane, rail, nudge)
                symbol ||= shot.hits.includes(marks![step][0])
                cup ||= shot.cup === marks![step][1]
              }
          assert.ok(symbol, `symbol ${marks![step][0]} on drop ${step + 1} of ${v.seed} under ${v.twist.id}`)
          assert.ok(cup, `cup ${marks![step][1]} on drop ${step + 1} of ${v.seed} under ${v.twist.id}`)
        }
        if (nudges === undefined && !once) {
          // Nothing played earlier can take a shot away.
          for (let step = 0; step < 4; step++) reached(step, () => true)
          continue
        }
        // A contract that rations nudges or chutes: walk every way the earlier
        // drops could have spent them, and ask the rules what is still legal.
        walked++
        supply(cased)
        try {
          const walk = (g: Game) => {
            if (g.phase !== 'setup') return
            reached(g.step, (lane, nudge) => allows(g, lane, nudge))
            for (let lane = 0; lane < 5; lane++)
              for (const nudge of [0, 1]) if (allows(g, lane, nudge)) walk(advance(g, drop(lane, 1, nudge)))
          }
          walk(start(v.seed, undefined, v.twist))
        } finally {
          supply(shoot)
        }
      }
  assert.equal(vaults, 1050)
  assert.ok(walked >= 20, 'vaults under a rationing contract: ' + walked)
  assert.deepEqual([...seen].sort(), ['', ...job.contracts].sort())
  // What a rationing contract leaves sure is never more than the open board offers.
  const tight = twistById('steady-hands')!
  for (let seed = 0; seed < 30; seed++)
    for (let step = 1; step < 4; step++) {
      const open = job.reach(seed, step, undefined, cased),
        sure = job.reach(seed, step, tight, cased)
      assert.ok(sure.cups.every((cup) => open.cups.includes(cup)) && sure.cups.length >= 1)
      assert.ok(sure.symbols.every((id) => open.symbols.includes(id)) && sure.symbols.length >= 1)
    }
})

test('a job shows each of the twelve gadgets once, three after every cracked vault, all as likely', () => {
  const jobs = 6000
  const shown = [0, 1, 2, 3].map(() => new Map<string, number>())
  for (let seed = 0; seed < jobs; seed++) {
    const offers = [0, 1, 2, 3].map((stop) => job.offer({ seed, stop }))
    // A card passed over never comes back, so nobody is asked the same thing twice in a night.
    assert.ok(offers.every((cards) => cards.length === job.offered))
    assert.equal(new Set(offers.flat()).size, gadgets.length)
    for (const [stop, cards] of offers.entries())
      for (const id of cards) shown[stop].set(id, (shown[stop].get(id) ?? 0) + 1)
  }
  // Three of twelve: each card in a quarter of the offers at every stop, give or take the luck of 6,000 deals.
  for (const [stop, counts] of shown.entries()) {
    assert.equal(counts.size, gadgets.length)
    for (const [id, count] of counts)
      assert.ok(Math.abs(count / jobs - 0.25) < 0.02, [id, 'after vault', stop + 1, count].join(' '))
  }
  // The same every time it is asked for, whatever was picked before.
  const s: job.Sheet = { ...job.open(42, 1), stop: 2 }
  const held: job.Sheet = { ...s, kit: ['swag', 'owl'] }
  assert.deepEqual(job.offer(held), job.offer(s))
})

// ─────────────── a job, played

/** A heist made to order on the vault on the table: one that takes every mark
 * and sets off a rich machine on each drop, or one that takes nothing: a
 * fifty-point cup that is not the marked one, where no gadget pays for the cup. */
function made(s: job.Sheet, good: boolean) {
  const v = job.vault(s, cased)
  const marks = v.twist.marks!
  const actions: Action[] = [0, 1, 2, 3].map((lane) => drop(lane))
  return rigged(
    (step) =>
      step < 4 && good
        ? { cup: marks[step][1], hits: [marks[step][0]], machines: [400] }
        : { cup: step < 4 && marks[step][1] === 1 ? 5 : 1 },
    () =>
      job.act(
        s,
        [...actions, { type: 'choose', mode: 'getaway' }, { type: 'volley', wide: false, rail: 1 }],
        cased,
      ),
  )
}

test('a cracked vault earns a gadget, a miss trips an alarm, and the third alarm ends the job', () => {
  let s = job.open(31337, 0)
  const plan = job.tour(31337, 0)
  assert.deepEqual(
    {
      state: s.state,
      stop: s.stop,
      attempt: s.attempt,
      alarms: s.alarms,
      kit: s.kit,
      log: s.log,
      take: job.take(s),
    },
    { state: 'vault', stop: 0, attempt: 0, alarms: 0, kit: [], log: [], take: 0 },
  )
  // A heist in progress changes nothing but the record of its inputs.
  const mid = rigged(
    () => ({}),
    () => job.act(s, [drop(0), drop(1)], cased),
  )
  assert.deepEqual({ ...mid, inputs: [], actions: [] }, s)
  assert.deepEqual(mid.actions, [drop(0), drop(1)])
  assert.deepEqual(mid.inputs, mid.actions)
  assert.throws(() => job.pick(mid, job.offer(mid)[0]), /Not on offer/)

  // Vault one, cracked.
  s = made(s, true)
  assert.equal(s.state, 'offer')
  assert.equal(s.log.length, 1)
  assert.ok(job.cracked(s.log[0]) && s.log[0].score >= 3000)
  assert.deepEqual([s.log[0].stop, s.log[0].target], [0, plan[0].target])
  assert.equal(
    s.log[0].lines.reduce((n, [, points]) => n + points, 0),
    s.log[0].score,
  )
  assert.deepEqual(Object.fromEntries(s.log[0].lines)['Marked symbol'], 600)
  assert.deepEqual(Object.fromEntries(s.log[0].lines)['Marked cup'], 800)
  assert.equal(job.take(s), s.log[0].score)
  assert.throws(() => job.act(s, [drop(0)], cased), /No vault is open/)
  // One of the three cards, and no other.
  const cards = job.offer(s)
  assert.equal(cards.length, 3)
  const stranger = gadgets.find((g) => !cards.includes(g.id))!.id
  assert.throws(() => job.pick(s, stranger), /Not on offer/)
  s = job.pick(s, cards[1])
  assert.deepEqual([s.state, s.stop, s.attempt, s.alarms, s.kit], ['vault', 1, 0, 0, [cards[1]]])
  assert.deepEqual(job.vault(s, cased).twist.kit, [cards[1]])
  assert.deepEqual(s.inputs.at(-1), { type: 'gadget', id: cards[1] })

  // Vault two, missed: an alarm, and the same stop dealt again on a new board with the kit kept.
  const first = job.vault(s, cased)
  s = made(s, false)
  const again = job.vault(s, cased)
  assert.deepEqual([s.state, s.stop, s.attempt, s.alarms, s.kit], ['vault', 1, 1, 1, [cards[1]]])
  assert.ok(!job.cracked(s.log[1]) && s.log[1].score < s.log[1].target)
  assert.deepEqual([again.venue, again.target, again.twist.kit], [first.venue, first.target, first.twist.kit])
  assert.notEqual(again.seed, first.seed)
  // A miss adds nothing to the take.
  assert.equal(job.take(s), s.log[0].score)
  s = made(s, true)
  assert.equal(s.state, 'offer')
  s = job.pick(s, job.offer(s)[0])
  // Alarms are counted over the job, not the vault: the next deal starts at zero, the count does not.
  assert.deepEqual([s.stop, s.attempt, s.alarms, s.kit.length], [2, 0, 1, 2])
  assert.equal(job.vault(s, cased).contract?.id, plan[2].contract!.id)

  s = made(s, false)
  assert.deepEqual([s.state, s.stop, s.attempt, s.alarms], ['vault', 2, 1, 2])
  const before = s
  s = made(s, false)
  // The third alarm: the job is off, and says how far it got.
  assert.deepEqual([s.state, s.stop, s.alarms, s.kit.length], ['off', 2, 3, 2])
  assert.equal(s.log.length, 5)
  assert.equal(s.log.filter(job.cracked).length, 2)
  assert.equal(job.take(s), s.log[0].score + s.log[2].score)
  assert.throws(() => job.act(s, [drop(0)], cased), /No vault is open/)
  assert.throws(() => job.pick(s, job.offer(s)[0]), /Not on offer/)
  // Nothing it was given is changed.
  assert.deepEqual([before.state, before.alarms, before.log.length], ['vault', 2, 4])

  // Two drops in, replayed from the seed, the tier and those two inputs.
  assert.deepEqual(
    rigged(
      () => ({}),
      () => job.replay(31337, 0, [drop(0), drop(1)], cased),
    ),
    mid,
  )
})

test('five cracked vaults finish the job with a kit of four, and it cannot be played on', () => {
  for (const tier of [0, 2]) {
    let s = job.open(4242 + tier, tier)
    const kits: number[] = []
    while (s.state !== 'done') {
      assert.equal(s.state, 'vault')
      kits.push(job.vault(s, cased).twist.kit?.length ?? 0)
      s = made(s, true)
      if (s.state === 'offer') s = job.pick(s, job.offer(s)[2])
    }
    assert.deepEqual(kits, [0, 1, 2, 3, 4])
    assert.deepEqual([s.stop, s.alarms, s.kit.length, s.log.length], [4, 0, 4, 5])
    assert.ok(s.log.every(job.cracked))
    assert.equal(
      job.take(s),
      s.log.reduce((n, e) => n + e.score, 0),
    )
    assert.deepEqual(
      s.log.map((e) => e.target),
      job.tour(4242 + tier, tier).map((stop) => stop.target),
    )
    assert.throws(() => job.act(s, [drop(0)], cased), /No vault is open/)
    assert.throws(() => job.pick(s, gadgets.find((g) => !s.kit.includes(g.id))!.id), /Not on offer/)
  }
  assert.throws(() => job.open(-1, 0), /Invalid job/)
  assert.throws(() => job.open(1.5, 0), /Invalid job/)
  assert.throws(() => job.open(2 ** 32, 0), /Invalid job/)
  assert.throws(() => job.open(1, 3), /Invalid job/)
})

/** The first vault of a job after one ball worth exactly this much, both marks missed. */
function ball1(seed: number, points: number, run: (s: job.Sheet, v: job.Vault) => void) {
  const s = job.open(seed, 0),
    v = job.vault(s, cased)
  const cup = v.twist.marks![0][1] === 3 ? 5 : 3
  rigged(
    () => ({ cup, machines: [points - faces[cup]] }),
    () => run(job.act(s, [drop(2)], cased), v),
  )
}

test('a vault falls at its target to the point, and one point under it rings an alarm', () => {
  const s = honest(job.open(808, 0), 1)
  const v = job.deal(808, 0, 0, 0, [], cased)
  const g = (s.inputs as Action[]).reduce(advance, start(v.seed, undefined, v.twist))
  const on = job.settle(job.open(808, 0), { ...g, setup: v.target - g.bonus }, cased)
  assert.deepEqual([on.state, on.alarms, on.log[0].score], ['offer', 0, v.target])
  const under = job.settle(job.open(808, 0), { ...g, setup: v.target - g.bonus - 1 }, cased)
  assert.deepEqual([under.state, under.alarms, under.log[0].score], ['vault', 1, v.target - 1])
})

test('from the point the target falls the player may take it and go, and not one point sooner', () => {
  const { target } = job.tour(31337, 0)[0]
  assert.throws(() => job.go(job.open(31337, 0), cased), /The target still stands/)
  ball1(31337, target - 1, (s) => {
    assert.throws(() => job.go(s, cased), /The target still stands/)
    assert.deepEqual([s.state, s.actions.length], ['vault', 1])
  })
  ball1(31337, target, (s, v) => {
    const taken = job.go(s, cased)
    // One ball of four, no room, and the vault is cracked for exactly what is certain.
    assert.deepEqual([taken.state, taken.stop, taken.alarms, taken.actions], ['offer', 0, 0, []])
    assert.deepEqual(taken.inputs, [drop(2), { type: 'go' }])
    assert.deepEqual([taken.log[0].score, taken.log[0].target], [target, target])
    assert.equal(
      taken.log[0].lines.reduce((n, [, points]) => n + points, 0),
      target,
    )
    // Playing on is still a choice, and a ball that pays more is worth more.
    const on = job.act(s, [drop(2), drop(2)], cased)
    assert.equal(job.sure(job.heist(on, cased)), 2 * target)
    assert.equal(job.go(on, cased).log[0].score, 2 * target)
    assert.throws(() => job.go(taken, cased), /No vault is open/)
    assert.throws(() => job.quit(s, cased), /The target has fallen/)
    assert.equal(v.target, target)
  })
})

test('the target falls in the middle of a room, on what is certain: awards paid and gems in the tray', () => {
  const at = (seed: number, lanes: [number, number][], ...rest: Action[]) => {
    const s = job.open(seed, 0),
      v = job.vault(s, cased)
    const actions = [...lanes.map(([lane, rail]) => drop(lane, rail)), ...rest]
    return { s, v, played: (n: number) => job.act(s, actions.slice(0, n), cased) }
  }
  // Three spins of the Big Score: the second one crosses.
  const wheel = at(
    1,
    [
      [3, 1],
      [1, 1],
      [0, 1],
      [3, -1],
    ],
    { type: 'choose', mode: 'wheel' },
    { type: 'wheel' },
    { type: 'wheel' },
  )
  for (const n of [4, 5, 6]) assert.throws(() => job.go(wheel.played(n), cased), /The target still stands/)
  const spun = job.heist(wheel.played(7), cased)
  assert.ok(spun.phase === 'wheel' && job.sure(spun) >= wheel.v.target)
  assert.equal(job.go(wheel.played(7), cased).log[0].score, job.sure(spun))

  // A tray opens with gems in it, and a gem never leaves: choosing the room is enough.
  const tray = at(
    40,
    [
      [1, -1],
      [0, -1],
      [4, -1],
      [3, -1],
    ],
    { type: 'choose', mode: 'diamond' },
  )
  const before = job.heist(tray.played(4), cased),
    after = job.heist(tray.played(5), cased)
  assert.ok(before.setup < tray.v.target)
  assert.deepEqual([after.phase, after.bonus], ['diamond', 0])
  assert.ok(job.sure(after) >= tray.v.target)
  const taken = job.go(tray.played(5), cased)
  // The gems are on the receipt, so its lines still add up to its score.
  assert.equal(Object.fromEntries(taken.log[0].lines)['Diamond tray'], job.sure(after) - after.setup)
  assert.equal(
    taken.log[0].lines.reduce((n, [, points]) => n + points, 0),
    taken.log[0].score,
  )
})

test('calling off a lost vault costs the alarm it would have cost anyway, and deals it again at once', () => {
  let s = job.open(31337, 0)
  assert.throws(() => job.quit(s, cased), /Nothing to call off/)
  const early = rigged(
    () => ({ cup: 3 }),
    () => job.quit(job.act(s, [drop(0)], cased), cased),
  )
  const late = made(s, false)
  // The same alarm, the same next deal, the same kit. Only the record differs.
  for (const key of ['state', 'stop', 'attempt', 'alarms', 'kit', 'actions'] as const)
    assert.deepEqual(early[key], late[key], key)
  assert.deepEqual(job.vault(early, cased), job.vault(late, cased))
  assert.deepEqual(early.inputs, [drop(0), { type: 'quit' }])
  assert.ok(!job.cracked(early.log[0]) && job.take(early) === 0)
  // The third is the last, whichever way it rings.
  s = early
  for (const lane of [1, 2])
    s = rigged(
      () => ({ cup: 3 }),
      () => job.quit(job.act(s, [drop(lane)], cased), cased),
    )
  assert.deepEqual([s.state, s.alarms, s.log.length], ['off', 3, 3])
  assert.throws(() => job.quit(s, cased), /Nothing to call off/)
})

test('a receipt never says the job is done, or that a vault which held was a clean escape', () => {
  let seed = 0
  while (job.tour(seed, 0)[2].contract!.id !== 'cut-the-power') seed++
  let s = made(job.open(seed, 0), true)
  s = made(job.pick(s, job.offer(s)[0]), true)
  s = job.pick(s, job.offer(s)[0])
  // Three bolts cut, a worthless night otherwise, and the whole chase driven.
  s = rigged(
    (step) => (step === 0 ? { cup: 3, hits: [6, 7, 8] } : { cup: 3 }),
    () =>
      job.act(
        s,
        [
          ...[0, 1, 2, 3].map((lane) => drop(lane)),
          { type: 'choose', mode: 'getaway' },
          { type: 'chase' },
          ...[0, 0, 0].map((lane): Action => ({ type: 'steer', lane })),
        ],
        cased,
      ),
  )
  const labels = s.log[2].lines.map(([label]) => label)
  assert.ok(labels.includes('Contract met') && !labels.includes('Job done'), labels + '')
  // The rules themselves still write it, for every heist that is not on a job.
  const g = rigged(
    () => ({ hits: [6, 7, 8] }),
    () => play(start(1, undefined, twistById('cut-the-power')!), drop(0)),
  )
  assert.equal(line(g, 'Job done'), 250)
  const all = new Set<string>()
  for (let n = 0; n < 40; n++) {
    const v = job.deal(n, 0, 0, 0, [], cased)
    let g = start(v.seed, undefined, v.twist)
    for (const lane of [0, 1, 2, 3]) g = advance(g, drop(lane))
    g = play(g, { type: 'choose', mode: 'getaway' }, { type: 'chase' })
    while (g.phase === 'chase') g = advance(g, { type: 'steer', lane: n % 3 })
    for (const [label] of job.settle(job.open(n, 0), g, cased).log[0].lines) all.add(label)
  }
  assert.ok(all.has('Lead at the escape') && !all.has('Clean escape'), [...all] + '')
})

/** An honest player on the real physics: the best drop in sight each time,
 * with no nudge, then the Getaway. `skill` chutes are looked at. The heist is
 * handed over as the cabinet hands it: one input at a time, and told again
 * while the vault is still open. */
function honest(s: job.Sheet, skill = 5): job.Sheet {
  const v = job.vault(s, cased)
  let g = start(v.seed, undefined, v.twist)
  while (g.phase === 'setup') {
    let best: Game | undefined
    for (let lane = 0; lane < skill; lane++) {
      if (!allows(g, lane, 0)) continue
      const h = advance(g, drop(lane, lane % 2 ? 1 : -1))
      if (!best || h.setup > best.setup) best = h
    }
    g = best!
  }
  g = play(g, { type: 'choose', mode: 'getaway' }, { type: 'volley', wide: true, rail: 1 })
  assert.equal(g.phase, 'done')
  let told = start(v.seed, undefined, v.twist)
  for (const a of g.actions) {
    told = advance(told, a)
    s = job.settle(s, told, cased)
    if (told.phase === 'done') break
    s = job.settle(s, told, cased)
    assert.deepEqual(s.actions, told.actions)
  }
  return s
}

test('a whole job replayed from its seed, its tier and its inputs gives the same totals', () => {
  // A careless hand on the top scale and a careful one on the first: one job
  // that ends on its alarms and one that may clear, both replayed exactly.
  for (const [seed, tier, skill] of [
    [9001, 2, 1],
    [9002, 0, 5],
  ]) {
    let s = job.open(seed, tier)
    while (s.state === 'vault' || s.state === 'offer')
      s = s.state === 'offer' ? job.pick(s, job.offer(s)[seed % 3]) : honest(s, skill)
    assert.ok(s.log.length >= job.alarms)
    const again = job.replay(seed, tier, JSON.parse(JSON.stringify(s.inputs)), cased)
    assert.deepEqual(again, s)
    assert.equal(job.take(again), job.take(s))
    // Every heist is in the record: its score is the sum of its own lines.
    for (const e of s.log)
      assert.equal(
        e.lines.reduce((n, [, points]) => n + points, 0),
        e.score,
      )
    // A job is its inputs: the first heist alone gives the first line of the log,
    // one drop changed gives another, and an input made up is refused.
    const heist = s.inputs.slice(0, 6) as Action[]
    assert.deepEqual(job.replay(seed, tier, heist, cased).log, [s.log[0]])
    const moved = heist.map((a, i) => (i === 0 && a.type === 'drop' ? { ...a, lane: (a.lane + 2) % 5 } : a))
    assert.notDeepEqual(job.replay(seed, tier, moved, cased).log, [s.log[0]])
    assert.throws(() => job.replay(seed, tier, [{ type: 'drop', lane: 9, rail: 1 }], cased))
    assert.throws(() => job.replay(seed, tier, [{ type: 'gadget', id: 'swag' }], cased), /Not on offer/)
    if (tier === 2) assert.equal(s.state, 'off')
  }
})

test('taking it early and calling it off are part of the record, and a job of both replays to the same sheet', () => {
  let s = job.open(77, 0)
  let went = 0
  // Every vault is called off once after its first ball, as long as alarms are left, then played until it falls.
  while (s.state === 'vault' || s.state === 'offer') {
    if (s.state === 'offer') {
      s = job.pick(s, job.offer(s)[1])
      continue
    }
    if (s.alarms < job.alarms - 1 && !s.attempt) {
      s = job.quit(job.act(s, [drop(s.stop)], cased), cased)
      continue
    }
    const v = job.vault(s, cased)
    let g = start(v.seed, undefined, v.twist)
    while (g.phase === 'setup' && job.sure(g) < v.target) {
      let best: Game | undefined
      for (let lane = 0; lane < 5; lane++)
        for (const rail of [-1, 1]) {
          if (!allows(g, lane, 0)) continue
          const h = advance(g, drop(lane, rail))
          if (!best || h.setup > best.setup) best = h
        }
      g = best!
    }
    if (job.sure(g) < v.target)
      g = play(g, { type: 'choose', mode: 'getaway' }, { type: 'volley', wide: true, rail: 1 })
    s = job.settle(s, g, cased)
    if (g.phase === 'done') continue
    s = job.go(s, cased)
    went++
  }
  assert.ok(went >= 3, 'vaults left early: ' + went)
  assert.equal(s.inputs.filter((i) => i.type === 'quit').length, 2)
  const again = job.replay(77, 0, JSON.parse(JSON.stringify(s.inputs)), cased)
  assert.deepEqual(again, s)
  assert.deepEqual(job.restore(JSON.parse(JSON.stringify(s)), cased), s)
  // Neither can be written into a record at a moment the rules do not allow it.
  assert.throws(() => job.replay(77, 0, [{ type: 'go' }], cased), /The target still stands/)
  assert.throws(() => job.replay(77, 0, [{ type: 'quit' }], cased), /Nothing to call off/)
})

test('contracts and the kit together: the contract prices the board, and the marks and gadgets add to it', () => {
  let seed = 0
  while (
    job.tour(seed, 0)[2].contract!.id !== 'dead-centre' ||
    job.tour(seed, 0)[4].contract!.id !== 'steady-hands'
  )
    seed++
  for (const [stop, kit] of [
    [2, ['plumb', 'swag']],
    [4, ['gloves', 'chalk', 'plan', 'loupe']],
  ] as const) {
    const v = job.deal(seed, 0, stop, 0, [...kit], cased)
    const contract = v.contract!
    const lines = (twist: Twist) => {
      let g = start(v.seed, undefined, twist)
      // A nudge on the second drop, where the contract allows one.
      for (const [step, lane] of [1, 3, 0, 2].entries()) g = advance(g, drop(lane, 1, step === 1 ? 1 : 0))
      return play(g, { type: 'choose', mode: 'getaway' }, { type: 'volley', wide: true, rail: -1 })
    }
    const bare = lines({ ...contract, getaway: job.getaway }),
      g = lines(v.twist)
    // Take the job's lines out and the heist is the contract's own, event for event.
    assert.deepEqual(
      g.events.filter((e) => !extra.includes(e.label)).map((e) => [e.action, e.label, e.points]),
      bare.events.map((e) => [e.action, e.label, e.points]),
    )
    const added = g.events.filter((e) => extra.includes(e.label))
    assert.equal(
      total(g) - total(bare),
      added.reduce((n, e) => n + e.points, 0),
    )
    assert.ok(added.every((e) => e.action < 4))
    // Each mark and each card, read back off the heist itself.
    const marks = v.twist.marks!
    const balls = marks.map((_, step) => shot(v, g, step))
    const symbols = marks.filter(([symbol], step) => balls[step].hits.includes(symbol)).length
    const framed = marks.filter(([, cup], step) => balls[step].cups.includes(cup)).length
    const want: Record<string, number> = {
      'Marked symbol': 150 * symbols,
      'Marked cup': 200 * framed,
      'Plumb Bob': 225 * balls.filter(({ cups }) => cups.includes(3)).length,
      'Swag Bag': 25 * g.tags.length,
      'Kid Gloves': 35 * 3,
      'Chalk Line': 125 * framed,
      'Floor Plan': 35 * 4,
      'Jeweller’s Loupe': 100 * symbols,
    }
    for (const label of ['Marked symbol', 'Marked cup', ...kit.map((id) => gadget(id)!.name)])
      assert.equal(line(g, label), want[label], label + ' at stop ' + (stop + 1))
    if (stop === 2) {
      // Dead Centre still prices every cup its own way under the marks.
      assert.deepEqual(v.twist.cups, [10, 20, 50, 150, 50, 20, 10])
      assert.deepEqual(v.twist.cups, contract.cups)
    } else {
      // Steady Hands still allows one nudge and no more, kit or no kit.
      assert.equal(g.nudged, 1)
      assert.throws(() => play(start(v.seed, undefined, v.twist), drop(0, 1, 1), drop(1, 1, 1)))
    }
  }
})
/** What one setup drop of a finished heist struck, and the cup each of its balls landed in. */
function shot(v: job.Vault, g: Game, step: number) {
  const a = g.actions[step] as Extract<Action, { type: 'drop' }>
  const { hits, cup, branches } = shoot(v.seed, step, a.lane, a.rail, a.nudge ?? 0)
  return { hits, cups: [cup, ...branches.map((b) => b.cup)] }
}

test('what a card would have paid is what it pays when it is carried', () => {
  const s = honest(job.open(808, 0))
  const v = job.deal(808, 0, 0, 0, [], cased)
  const actions = s.inputs as Action[]
  let some = 0
  for (const card of gadgets) {
    const carried = actions.reduce(advance, start(v.seed, undefined, { ...v.twist, kit: [card.id] }))
    assert.equal(job.wouldPay(v, actions, card.id), line(carried, card.name), card.name)
    some += line(carried, card.name)
  }
  assert.ok(some > 0)
})

test('the telegram’s tip is a first drop that nothing on the board beats', () => {
  for (const seed of [11, 12]) {
    const v = job.deal(seed, 0, 0, 0, [], cased)
    const best = job.tip(v)
    const g = start(v.seed, undefined, v.twist)
    assert.equal(
      advance(g, { type: 'drop', lane: best.lane, rail: best.rail, nudge: best.nudge }).setup,
      best.points,
    )
    let plain = 0
    for (let lane = 0; lane < 5; lane++)
      for (const rail of [-1, 1])
        for (const nudge of [0, -1, 1]) {
          const points = advance(g, drop(lane, rail, nudge)).setup
          assert.ok(points <= best.points)
          if (!nudge) plain = Math.max(plain, points)
        }
    // A nudge is only named when no drop without one pays as much.
    assert.equal(best.nudge !== 0, plain < best.points)
    assert.ok(best.points > 0)
  }
})

test('a saved job comes back exactly where it was left, in the middle of a vault, and a bad save does not', () => {
  // Vault one cracked, a gadget taken, two drops into vault two.
  const cracked = made(job.open(606, 1), true)
  let s = job.pick(cracked, job.offer(cracked)[0])
  const v = job.vault(s, cased)
  const g = play(start(v.seed, undefined, v.twist), drop(2, -1), drop(4, 1, 1))
  const opened = s
  s = job.act(s, g.actions, cased)
  assert.deepEqual([s.state, s.stop, s.actions.length, s.kit.length], ['vault', 1, 2, 1])
  // A host that has just played the heist hands over the game it holds: the
  // same record, and a game of some other vault is refused.
  assert.deepEqual(job.settle(opened, g, cased), s)
  assert.throws(
    () => job.settle(opened, start(v.seed + 30, undefined, v.twist), cased),
    /Not the vault on the table/,
  )
  assert.throws(() => job.settle(cracked, g, cased), /No vault is open/)

  const saved = JSON.stringify(s)
  const back = job.restore(JSON.parse(saved), cased)!
  assert.deepEqual(back, s)
  const table = job.heist(back, cased)
  assert.deepEqual(
    [table.phase, table.step, table.setup, table.nudged, table.tags],
    [g.phase, 2, g.setup, 1, g.tags],
  )
  assert.deepEqual(table.events, g.events)
  // Carrying on from the save is carrying on from where it was.
  const next = [...g.actions, drop(0)]
  assert.deepEqual(job.act(back, next, cased), job.act(s, next, cased))
  // Extra fields are dropped, not kept.
  assert.deepEqual(job.restore({ ...JSON.parse(saved), chips: 1e9 }, cased), s)
  // Between vaults too.
  let all = job.open(606, 0)
  while (all.state !== 'done')
    all = all.state === 'offer' ? job.pick(all, job.offer(all)[0]) : made(all, true)
  const off = made(made(made(job.open(606, 2), false), false), false)
  for (const state of [cracked, off, all, job.pick(cracked, job.offer(cracked)[2]), job.open(606, 0)])
    assert.deepEqual(job.restore(JSON.parse(JSON.stringify(state)), cased), state)

  const broken = (change: (save: Record<string, any>) => void) => {
    const save = JSON.parse(saved)
    change(save)
    return job.restore(save, cased)
  }
  const bad: [string, (save: Record<string, any>) => void][] = [
    ['a seed out of range', (x) => (x.seed = -1)],
    ['a tier nobody offers', (x) => (x.tier = 3)],
    ['a state nobody knows', (x) => (x.state = 'won')],
    ['a sixth stop', (x) => (x.stop = 5)],
    ['a fourth alarm', (x) => (x.alarms = 4)],
    ['more deals than alarms', (x) => (x.attempt = 1)],
    ['a gadget nobody made', (x) => (x.kit = ['skeleton-key'])],
    ['a gadget more than the vaults behind', (x) => (x.kit = ['swag', 'owl'])],
    ['no kit at all', (x) => delete x.kit],
    ['a drop down a sixth chute', (x) => (x.actions[1].lane = 5)],
    ['an input the rules refuse', (x) => x.actions.push({ type: 'spin' })],
    [
      'a heist that is already over',
      (x) =>
        (x.actions = [0, 1, 2, 3]
          .map((lane) => drop(lane))
          .concat([
            { type: 'choose', mode: 'getaway' },
            { type: 'volley', wide: true, rail: 1 },
          ] as never)),
    ],
    ['inputs behind an offer', (x) => (x.state = 'offer')],
    [
      'an offer after the last vault',
      (x) => Object.assign(x, { state: 'offer', stop: 4, kit: ['swag', 'owl', 'set', 'keys'], actions: [] }),
    ],
    ['a job off without its third alarm', (x) => Object.assign(x, { state: 'off', actions: [] })],
    ['a ledger line that is markup', (x) => (x.log[0].lines[0][0] = '<img src=x onerror=alert(1)>')],
    ['a score that is not a number', (x) => (x.log[0].score = '9999')],
    ['a target that is missing', (x) => delete x.log[0].target],
    ['a log longer than any job', (x) => (x.log = Array(9).fill(x.log[0]))],
    ['rules that have changed since', (x) => (x.edition = '2.0.0-job1')],
    ['no word of which rules it was opened under', (x) => delete x.edition],
    ['a log that says the first vault held', (x) => (x.log[0].score = 0)],
    ['a target that is not the vault’s', (x) => (x.log[0].target += 50)],
    ['a log of another stop', (x) => (x.log[0].stop = 1)],
    ['a gadget that was never on that offer', (x) => (x.kit = [job.offer({ seed: 606, stop: 1 })[0]])],
    ['a vault on the table that is not the next one', (x) => (x.stop = 2)],
    ['inputs that are not the heist on the table', (x) => x.inputs.pop()],
  ]
  for (const [what, change] of bad) assert.equal(broken(change), undefined, what)
  // A finished job or an offer always has the vaults behind it that say so: a
  // card about the last one would have nothing to read.
  const nothing: [string, job.Sheet, Partial<job.Sheet>][] = [
    ['an offer with no vault behind it', cracked, { log: [] }],
    ['a finished job with no vault behind it', all, { log: [] }],
    ['a finished job of missed vaults', all, { log: all.log.map((e) => ({ ...e, score: 0 })) }],
    ['a finished job one vault short', all, { log: all.log.slice(1) }],
    ['a job that is off with nothing to show for it', off, { log: [] }],
    ['a job that is off after two alarms', off, { log: off.log.slice(1) }],
  ]
  for (const [what, whole, change] of nothing)
    assert.equal(job.restore(JSON.parse(JSON.stringify({ ...whole, ...change })), cased), undefined, what)
  for (const junk of [null, undefined, 7, 'job', [], {}, { seed: 1 }])
    assert.equal(job.restore(junk, cased), undefined)
})
