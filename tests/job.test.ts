import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics, shoot } from '../src/physics'
import { supply } from '../src/shot'
import { advance, start, type Action, type Game, type Mode } from '../src/rules'
import { cups as faces } from '../src/games/setup'
import { gadget, gadgets, kitSize, marked, markPay, unmarked } from '../src/games/kit'
import { allows, checkTwist, onBoard, openDoors, twistById, twists, type Twist } from '../src/games/twist'
import * as job from '../src/job'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'
import { rigged, type Fake } from './support'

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

// ─────────────── marks and gadgets, inside the rules

test('marks, a kit, a watchman and a rate for the Getaway are checked like every other house rule', () => {
  const marks = [
    [0, 0],
    [8, 6],
    [4, 3],
    [2, 5],
  ]
  const clean = checkTwist(twist({ watch: 0, getaway: 50, marks, kit: ['knee-pads', 'side-step'] }))
  assert.deepEqual(clean, twist({ watch: 0, getaway: 50, marks, kit: ['knee-pads', 'side-step'] }))
  assert.notEqual(clean.marks, marks)
  // Fields keep their fixed order after the catalogue's own.
  assert.deepEqual(
    Object.keys(
      checkTwist({
        kit: ['side-step'],
        marks,
        getaway: 0,
        watch: 4,
        blurb: 'c',
        name: 'A B',
        id: 'a',
        drops: 4,
      }),
    ),
    ['id', 'name', 'blurb', 'drops', 'watch', 'getaway', 'marks', 'kit'],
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
    ['a gadget that is no longer made', { kit: ['swag'] }],
    ['the same gadget twice', { kit: ['side-step', 'side-step'] }],
    ['a gadget by number', { kit: [0] }],
    ['a kit that is not a list', { kit: 'side-step' }],
    ['an inherited name', { kit: ['constructor'] }],
    ['a Getaway that costs points', { getaway: -50 }],
    ['a Getaway past any bonus', { getaway: 301 }],
    ['half a percent', { getaway: 50.5 }],
    ['a rate in words', { getaway: '50' }],
    ['a watchman at a sixth chute', { watch: 5 }],
    ['a watchman before the first', { watch: -1 }],
    ['a watchman between two chutes', { watch: 1.5 }],
    ['a watchman by name', { watch: 'chute 2' }],
    ['two watchmen', { watch: [0, 1] }],
  ]
  for (const [what, fields] of bad) assert.throws(() => checkTwist(twist(fields as Partial<Twist>)), what)
  // No twist of the catalogue carries any of the four.
  for (const t of twists)
    for (const field of ['marks', 'kit', 'getaway', 'watch']) assert.ok(!(field in t), t.id)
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

test('a ball that wakes the kit and strikes neither mark is told from one that strikes, or wakes nothing', () => {
  const marks = [0, 1, 2, 3].map(() => [8, 2]),
    kit = ['right-boot']
  const shots: Fake[] = [{ cup: 3, hits: [7] }, { cup: 3, hits: [7] }, { cup: 3, hits: [8] }, { cup: 2 }]
  rigged(
    (step) => shots[step],
    () => {
      let g = start(1, undefined, twist({ marks, kit }))
      const missed = [0, 1, 2, 3].map((lane) => {
        const before = g
        g = advance(g, drop(lane))
        return unmarked(before, g)
      })
      // The boot sleeps on the first ball. The second wakes it for nothing, and the others strike.
      assert.deepEqual(missed, [false, true, false, false])
      // What is thrown after the balls has no marks to miss, and neither has the printed game.
      assert.equal(unmarked(g, { ...g, phase: 'getaway' }), false)
      const plain = start(1)
      assert.equal(unmarked(plain, advance(plain, drop(0))), false)
    },
  )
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
  rigged(
    (step) => shots[step],
    () => {
      const g = play(start(1, undefined, twist({ marks })), drop(0), drop(1), drop(2), drop(3))
      const pays = [0, 1, 2, 3].map((action) =>
        Object.fromEntries(Object.entries(paid(g, action)).filter(([label]) => extra.includes(label))),
      )
      assert.deepEqual(pays, [
        { 'Marked symbol': 150, 'Marked cup': 200 },
        { 'Marked cup': 200 },
        {},
        { 'Marked cup': 200 },
      ])
    },
  )
  // Boards where only the ball that split off finds the frame, with the real physics.
  for (const [seed, tier, stop, lane, rail, nudge] of [
    [2, 0, 0, 2, -1, 0],
    [7, 0, 0, 1, 1, 0],
    [15, 0, 0, 1, -1, 1],
    [16, 0, 0, 3, 1, 0],
  ]) {
    const v = job.deal(seed, tier, stop, 0, [], cased)
    const g = advance(start(v.seed, undefined, v.twist), drop(lane, rail, nudge))
    const cup = v.twist.marks![0][1]
    assert.notEqual(g.landed[0], cup)
    assert.ok(g.paths[0].branches.some((b) => b.cup === cup))
    assert.equal(paid(g)['Marked cup'], 200, 'job ' + seed)
  }
})

test('no mark pays for the cup or the symbol beside it', () => {
  /** The lines a job adds to one drop, with the bell ringed and the third cup from the left framed. */
  const lines = (shot: Fake) =>
    rigged(
      () => shot,
      () =>
        Object.keys(
          paid(play(start(1, undefined, twist({ marks: Array(4).fill([4, 2]) })), drop(0, 1, 1))),
        ).filter((label) => extra.includes(label)),
    )
  for (let cup = 0; cup < 7; cup++)
    assert.deepEqual(lines({ cup }), cup === 2 ? ['Marked cup'] : [], 'cup ' + (cup + 1))
  for (let id = 0; id < 9; id++)
    assert.deepEqual(lines({ cup: 1, hits: [id] }), id === 4 ? ['Marked symbol'] : [], 'symbol ' + id)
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
  // A contract is told in words to aim by: which machines, and what opens the one good door.
  for (const id of job.contracts)
    for (let venue = 0; venue < 5; venue++) {
      const contract = twistById(id)!,
        says = job.rule({ venue, target: 0, contract })
      assert.doesNotMatch(says, /[Mm]achine/)
      if (id === 'wrecking-crew') assert.match(says, /^Every cup pays 50\. [A-Z][a-z ]+ pay ×5\.$/)
      else if (id === 'demolition-night') assert.match(says, /^Three bolts open Dynamite, which pays 300%\./)
      else assert.equal(says, contract.blurb)
    }
  assert.equal(job.rule({ venue: 0, target: 0 }), '')
  assert.equal(job.lean['dead-centre'], Math.min(...Object.values(job.lean)))
  // As fitted with `npm run job`, whose tables say what they do to a miss. A
  // change here is a change to those tables, and to `edition`.
  assert.deepEqual(
    job.tiers.map((t) => t.targets),
    [
      [650, 750, 900, 950, 1100],
      [850, 1050, 1250, 1400, 1650],
      [1100, 1300, 1650, 1850, 2300],
    ],
  )
  assert.deepEqual(job.pitch, [3, -9, -1, 2, 5])
  assert.deepEqual(Object.assign({}, job.lean), {
    'dead-centre': -100,
    'crooked-floor': 50,
    'wrecking-crew': 100,
    'cut-the-power': 0,
    'steady-hands': 0,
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
  assert.ok(lifted, 'no last door had to be lifted')

  const seed = 20261224
  for (const [stop, kit] of [
    [],
    ['side-step'],
    ['side-step', 'left-boot'],
    ['side-step', 'left-boot', 'door-shim'],
    ['side-step', 'left-boot', 'door-shim', 'dance-card'],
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
      const { watch, getaway, marks, kit: held, owed, ...rest } = v.twist
      assert.deepEqual([watch, getaway, owed], [job.watched(seed, stop, attempt), job.getaway, v.target])
      if (v.contract) assert.deepEqual(rest, v.contract)
      else assert.deepEqual(Object.keys(rest), ['id', 'name', 'blurb'])
      // The kit changes nothing about the deal but the kit.
      assert.deepEqual(job.deal(seed, 1, stop, attempt, [], cased).twist.marks, v.twist.marks)
    }
    assert.equal(boards.size, job.alarms)
  }
  // Another seed is another job, and a tier moves the targets and nothing else.
  assert.notDeepEqual(job.deal(seed + 1, 1, 0, 0, [], cased), job.deal(seed, 1, 0, 0, [], cased))
  const [low, high] = [0, 2].map((tier) => job.deal(seed, tier, 0, 0, [], cased))
  const bare = (v: job.Vault) => ({ ...v, target: 0, twist: { ...v.twist, owed: 0 } })
  assert.deepEqual(bare(low), bare(high))
  assert.ok(high.target > low.target)
})

test('from the second vault on a watchman sits at one chute, and never at the same one twice running', () => {
  const times = [0, 0, 0, 0, 0],
    seeds = 5000
  for (let seed = 0; seed < seeds; seed++) {
    assert.equal(job.watched(seed, 0), undefined)
    // However a job goes: straight on, or after one alarm or two on any of its vaults.
    for (let stop = 1; stop < job.stops; stop++)
      for (let attempt = 0; attempt < job.alarms; attempt++) {
        const at = job.watched(seed, stop, attempt)!
        assert.ok(Number.isInteger(at) && at >= 0 && at < 5)
        assert.equal(job.watched(seed, stop, attempt), at)
        if (attempt + 1 < job.alarms) assert.notEqual(job.watched(seed, stop, attempt + 1), at)
        if (stop + 1 < job.stops) assert.notEqual(job.watched(seed, stop + 1), at)
        times[at]++
      }
    // A night without an alarm meets him at four different chutes.
    assert.equal(new Set([1, 2, 3, 4].map((stop) => job.watched(seed, stop))).size, 4)
  }
  for (const count of times) assert.ok(Math.abs(count / (seeds * 12) - 0.2) < 0.01, times.join())

  // He is dealt before anybody has a kit, and he shuts his chute for the whole setup.
  for (let seed = 0; seed < 40; seed++) {
    const v = job.deal(seed, 0, 1, 0, ['plumb-bob'], cased),
      at = job.watched(seed, 1)!
    assert.equal(v.twist.watch, at)
    let g = start(v.seed, undefined, v.twist)
    while (g.phase === 'setup') {
      const open = [0, 1, 2, 3, 4].filter((lane) => allows(g, lane, 0))
      assert.deepEqual(
        open,
        [0, 1, 2, 3, 4].filter((lane) => lane !== at),
      )
      assert.throws(() => advance(g, drop(at)), /Invalid heist action/)
      const { shut, watch } = onBoard(g)
      assert.deepEqual([shut, watch], [[at], at])
      g = advance(g, drop(open[g.step]))
    }
    // The rooms have chutes of their own, and nobody sits there.
    assert.ok(!('watch' in onBoard(g)))
    const away = play(g, { type: 'choose', mode: 'getaway' }, { type: 'quiet' })
    assert.deepEqual(onBoard(away).shut, [])
    assert.ok(allows(away, at, 0))
  }
  // Every other game has none of it.
  assert.ok(!('watch' in onBoard(start(5))))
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
        const { marks, nudges, once, watch } = v.twist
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
          for (let step = 0; step < 4; step++) reached(step, (lane) => lane !== watch)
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

test('on all five boards a mark hangs where aiming decides, and never where a gadget’s own chute strikes it anyway', () => {
  const kits: [kit: string[], chutes: number[]][] = [
    [[], []],
    [['pair-of-gloves'], [0, 4]],
    [['knee-pads'], [1, 3]],
    [['plumb-bob'], [2]],
    [
      ['plumb-bob', 'right-boot', 'knee-pads', 'oil-can'],
      [1, 2, 3],
    ],
  ]
  let hung = 0,
    known = 0
  const common: number[] = []
  for (let seed = 0; seed < 30; seed++)
    for (let step = 0; step < 4; step++)
      for (const watch of [undefined, 0, 1, 2, 3, 4])
        for (const [kit, chutes] of kits) {
          const open = [0, 1, 2, 3, 4].filter((lane) => lane !== watch)
          const at = job.spots(seed, step, twist({ watch }), kit, cased),
            all = job.reach(seed, step, twist({ watch }), cased)
          for (const what of ['symbols', 'cups'] as const) {
            assert.ok(at[what].length)
            for (const id of at[what]) {
              // How many of a chute's six shots find it, here or on another layout of the place.
              const shots = (board: number, lane: number) =>
                [-1, 1].flatMap((rail) =>
                  [0, -1, 1].map((nudge) => {
                    const { hits, cup } = cased(board, step, lane, rail, nudge)
                    return Number(what === 'cups' ? cup === id : hits.includes(id))
                  }),
                )
              const each = open.map((lane) => shots(seed, lane).reduce((n, one) => n + one, 0))
              const found = each.reduce((n, one) => n + one, 0)
              // Some legal shot finds it, and it is not one that nobody has to look for.
              assert.ok(found > 0 && all[what].includes(id))
              for (const lane of chutes)
                if (lane !== watch)
                  assert.ok(each[open.indexOf(lane)] < 5, `board ${seed}, drop ${step + 1}, ${what} ${id}`)
              if (!kit.length) {
                common.push(found / (6 * open.length))
                hung++
                known += Number(
                  [0, 1, 2, 3, 4].some((lane) =>
                    [0, 1, 2, 3, 4, 5].some(
                      (grip) =>
                        [0, 1, 2, 3, 4, 5].filter((n) => shots((seed % 5) + 5 * n, lane)[grip]).length > 2,
                    ),
                  ),
                )
              }
            }
          }
        }
  // On average fewer than one ball in five finds a given mark by chance.
  assert.ok(common.reduce((a, b) => a + b, 0) / common.length < 0.2)
  assert.ok(Math.max(...common) < 0.5, 'the commonest of them: ' + Math.max(...common))
  // Nearly all of them can be aimed at by somebody who knows the place.
  assert.ok(known / hung > 0.9, known / hung + ' of them')
})

// ─────────────── a job, played

/** The first chute that nobody watches. A thumb that stays there is paid by no gadget. */
const free = (s: job.Sheet) => (job.vault(s, cased).twist.watch === 0 ? 1 : 0)
/** A heist made to order on the vault on the table: one that takes every mark
 * and sets off a rich machine on each drop, or one that finds a ten-point cup
 * and nothing else. */
function made(s: job.Sheet, good: boolean) {
  const v = job.vault(s, cased)
  const marks = v.twist.marks!
  const actions: Action[] = [0, 1, 2, 3].map(() => drop(free(s)))
  return rigged(
    (step) =>
      step < 4 && good
        ? { cup: marks[step][1], hits: [marks[step][0]], machines: [400] }
        : { cup: step < 4 && marks[step][1] === 3 ? 4 : 3 },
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
  assert.throws(() => job.open(1, job.scales.length), /Invalid job/)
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

test('the target falls in the middle of a room, with the ball or the safe that makes it', () => {
  /** The first job where a room makes the sum with something still to come, and how it was made. */
  const find = (mode: Mode, ...room: Action[]) => {
    for (let seed = 1; ; seed++) {
      const v = job.vault(job.open(seed, 2), cased)
      const actions = [
        ...[2, 4, 1, 3].map((lane) => drop(lane)),
        { type: 'choose', mode },
        ...room,
      ] as Action[]
      const heists = [start(v.seed, undefined, v.twist)]
      for (const a of actions) {
        const g = heists.at(-1)!
        if (a.type === 'choose' && !openDoors(g).includes(mode)) break
        heists.push(advance(g, a))
      }
      const at = heists.findIndex((g) => job.sure(g) >= v.target)
      if (at > 5 && heists[at].phase !== 'done') return { seed, v, actions, at, g: heists[at] }
    }
  }
  const safe = (index: number): Action => ({ type: 'pick', index })
  for (const { seed, v, actions, at, g } of [
    find('getaway', { type: 'quiet' }, drop(0), drop(4), drop(2)),
    find('dynamite', safe(0), safe(4), safe(8), { type: 'tunnel', room: 0 }, safe(1), safe(2), safe(3)),
  ]) {
    const s = (n: number) => job.act(job.open(seed, 2), actions.slice(0, n), cased)
    for (const n of [4, 5, at - 1]) assert.throws(() => job.go(s(n), cased), /The target still stands/)
    const taken = job.go(s(at), cased)
    assert.deepEqual([taken.state, taken.log[0].score], ['offer', job.sure(g)])
    assert.ok(job.sure(g) >= v.target && g.setup < v.target)
  }
})

test('gems in the tray are certain before they are banked, and go on the receipt', () => {
  // A tray opens with gems in it, and a gem never leaves. Only a vault that is paid already has one.
  let seed = 1
  const at = () => {
    const v = job.vault(job.open(seed, 0), cased)
    return [0, 2, 4, 1].map((lane) => drop(lane)).reduce(advance, start(v.seed, undefined, v.twist))
  }
  while (!openDoors(at()).includes('diamond')) seed++
  const g = at(),
    s = job.act(job.open(seed, 0), [...g.actions, { type: 'choose', mode: 'diamond' }], cased),
    after = job.heist(s, cased)
  assert.deepEqual([after.phase, after.bonus], ['diamond', 0])
  assert.ok(g.setup >= job.vault(s, cased).target && job.sure(after) > after.setup)
  const taken = job.go(s, cased)
  // So its lines still add up to its score.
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
          ...[0, 1, 2, 3].map(() => drop(free(s))),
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
    assert.throws(() => job.replay(seed, tier, [{ type: 'gadget', id: 'side-step' }], cased), /Not on offer/)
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
  // Chutes 2, 4, 1 and 3 with the rail to the right, and a nudge to the right on the second.
  for (const [stop, id, kit] of [
    [2, 'dead-centre', ['plumb-bob', 'skipping-rope']],
    [4, 'steady-hands', ['long-rope', 'door-shim', 'rubber-mallet', 'strong-arm']],
  ] as const) {
    // Balls that no gadget had a hand in say nothing here, so the vault is one where a mark is struck.
    const finds = ({ seed, twist }: job.Vault) =>
      [1, 2, 3].some((step) => {
        const { hits, cup } = cased(seed, step, [1, 3, 0, 2][step], 1, step === 1 ? 1 : 0),
          [symbol, frame] = twist.marks![step]
        return hits.includes(symbol) || cup === frame
      })
    const dealt = (seed: number) => job.deal(seed, 0, stop, 0, [...kit], cased)
    let seed = 0
    while (
      job.tour(seed, 0)[stop].contract!.id !== id ||
      job.watched(seed, stop) !== 4 ||
      !finds(dealt(seed))
    )
      seed++
    const v = dealt(seed)
    const contract = v.contract!
    const lines = (twist: Twist) => {
      let g = start(v.seed, undefined, twist)
      // A nudge on the second drop, where the contract allows one.
      for (const [step, lane] of [1, 3, 0, 2].entries()) g = advance(g, drop(lane, 1, step === 1 ? 1 : 0))
      return play(g, { type: 'choose', mode: 'getaway' }, { type: 'volley', wide: true, rail: -1 })
    }
    const bare = lines({ ...contract, watch: v.twist.watch, getaway: job.getaway }),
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
    const ring = balls.map(({ hits }, step) => Number(hits.includes(marks[step][0]))),
      frame = balls.map(({ cups }, step) => Number(cups.includes(marks[step][1])))
    /** A number for every mark struck on these drops, the first being 0. */
    const on = (pay: number, ...steps: number[]) =>
      steps.reduce((sum, step) => sum + pay * (ring[step] + frame[step]), 0)
    const all = (pay: number, struck: number[]) => struck.reduce((sum, one) => sum + pay * one, 0)
    const want: Record<string, number> = {
      'Marked symbol': all(150, ring),
      'Marked cup': all(200, frame),
      'Plumb Bob': on(500, 3),
      'Skipping Rope': on(310, 1, 3),
      'Long Rope': on(370, 2),
      'Door Shim': on(140, 1),
      // One nudge in the vault, so the last ball wakes it, and the arm reads both.
      'Rubber Mallet': on(650, 3),
      'Strong Arm': on(100, 1, 3),
    }
    assert.ok(on(1, 1, 2, 3) > 0)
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

test('Dot’s tip is the first drop that pays the most without a nudge, and it pays what she says', () => {
  for (const seed of [11, 12, 13]) {
    const v = job.deal(seed, 0, 0, 0, [], cased)
    const g = start(v.seed, undefined, v.twist)
    const { lane, rail, points } = job.tip(v)
    assert.equal(advance(g, drop(lane, rail)).setup, points)
    for (const lane of [0, 1, 2, 3, 4])
      for (const rail of [-1, 1]) assert.ok(advance(g, drop(lane, rail)).setup <= points)
    assert.ok(points > 0)
  }
})

test('a saved job comes back exactly where it was left, in the middle of a vault, and a bad save does not', () => {
  // Vault one cracked, a gadget taken, two drops into vault two.
  const cracked = made(job.open(606, 1), true)
  let s = job.pick(cracked, job.offer(cracked)[0])
  const v = job.vault(s, cased)
  const [one, two, three] = [0, 1, 2, 3, 4].filter((lane) => lane !== v.twist.watch)
  const g = play(start(v.seed, undefined, v.twist), drop(two, -1), drop(three, 1, 1))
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
  const next = [...g.actions, drop(one)]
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
    ['a tier there is not', (x) => (x.tier = job.scales.length)],
    ['a state nobody knows', (x) => (x.state = 'won')],
    ['a sixth stop', (x) => (x.stop = 5)],
    ['a fourth alarm', (x) => (x.alarms = 4)],
    ['more deals than alarms', (x) => (x.attempt = 1)],
    ['a gadget nobody made', (x) => (x.kit = ['skeleton-key'])],
    ['a gadget that is no longer made', (x) => (x.kit = ['swag'])],
    ['a gadget more than the vaults behind', (x) => (x.kit = [...x.kit, 'door-shim'])],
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
      (x) => Object.assign(x, { state: 'offer', stop: 4, kit: all.kit, actions: [] }),
    ],
    ['a job off without its third alarm', (x) => Object.assign(x, { state: 'off', actions: [] })],
    ['a ledger line that is markup', (x) => (x.log[0].lines[0][0] = '<img src=x onerror=alert(1)>')],
    ['a score that is not a number', (x) => (x.log[0].score = '9999')],
    ['a target that is missing', (x) => delete x.log[0].target],
    ['a log longer than any job', (x) => (x.log = Array(9).fill(x.log[0]))],
    ['rules that have changed since', (x) => (x.edition = job.edition.replace(/job\d+/, 'job6'))],
    ['no word of which rules it was opened under', (x) => delete x.edition],
    ['a log that says the first vault held', (x) => (x.log[0].score = 0)],
    ['a target that is not the vault’s', (x) => (x.log[0].target += 50)],
    ['a log of another stop', (x) => (x.log[0].stop = 1)],
    ['a gadget that was never on that offer', (x) => (x.kit = [job.offer({ ...s, stop: 1 })[0]])],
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
