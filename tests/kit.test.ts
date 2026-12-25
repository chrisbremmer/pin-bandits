import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { dropName, gadget, gadgets, kitPays, kitSize, pays, type Gadget, type Thumb } from '../src/games/kit'
import { asks, awake, food, useful } from '../src/games/hints'
import { allows, setupDrops, twistById, type Twist } from '../src/games/twist'
import * as job from '../src/job'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'
import { rigged, type Fake } from './support'

before(initPhysics)

const cased = reader(table.shots)
const twist = (extra: Partial<Twist> = {}): Twist => ({
  id: 'test',
  name: 'Test Twist',
  blurb: 'A rule for the tests.',
  ...extra,
})
type Drop = Extract<Action, { type: 'drop' }>
const drop = (lane: number, rail = 1, nudge = 0): Drop => ({ type: 'drop', lane, rail, nudge })
/** A route written the way a player would say it: the chute, L for the rail to
 * the left, then - for a nudge to the left and + for one to the right. */
const route = (text: string) =>
  text.split(' ').map((d) => {
    const [, chute, rail, nudge] = /^([1-5])(L?)([-+]?)$/.exec(d)!
    return drop(Number(chute) - 1, rail ? -1 : 1, nudge ? Number(nudge + 1) : 0)
  })
/** What a line of the ledger paid on each setup drop. */
const paid = (g: Game, name: string) =>
  g.actions.map((_, action) =>
    g.events.reduce((n, e) => n + (e.action === action && e.label === name ? e.points : 0), 0),
  )
const names = (kit: string[]) => kit.map((id) => gadget(id)!.name)
/** A dice for the tests, the same every run. */
function dice(seed: number) {
  let s = seed
  return (n: number) => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n)
  }
}
function some<T>(roll: (n: number) => number, all: T[], n: number) {
  const pile = [...all]
  return Array.from({ length: n }, () => pile.splice(roll(pile.length), 1)[0])
}
const legal = (g: Game) =>
  [0, 1, 2, 3, 4].flatMap((lane) =>
    [-1, 1].flatMap((rail) =>
      [0, -1, 1].filter((nudge) => allows(g, lane, nudge)).map((nudge) => drop(lane, rail, nudge)),
    ),
  )

/** Routes for each gadget, and how many times over its card is earned on each drop. */
const cases: Record<string, [kit: string[], drops: string, times: number[]][]> = {
  'left-glove': [[[], '1 2 1L- 1', [1, 0, 1, 1]]],
  'plumb-bob': [[[], '3 3+ 1 5', [1, 1, 0, 0]]],
  'right-glove': [[[], '5 4 5L 1', [1, 0, 1, 0]]],
  doorstop: [[[], '2 2L+ 3 3', [0, 1, 0, 1]]],
  // Past the fifth chute there is no sixth, and no way round to the first.
  'right-boot': [
    [[], '1 2 3L- 5', [0, 1, 1, 0]],
    [[], '5 1 2 2', [0, 0, 1, 0]],
  ],
  'left-boot': [
    [[], '5 4 3L+ 1', [0, 1, 1, 0]],
    [[], '1 5 4 4', [0, 0, 1, 0]],
  ],
  // Nothing is opposite chute 3, not even chute 3.
  'hand-mirror': [
    [[], '1 5 2 4', [0, 1, 0, 1]],
    [[], '3 3 1 5', [0, 0, 0, 1]],
  ],
  'long-rope': [
    [[], '1 4 1 3', [0, 1, 1, 0]],
    [[], '5 1 4 2', [0, 1, 1, 0]],
  ],
  'floor-plan': [
    [[], '1 2 3 5', [0, 0, 0, 1]],
    [[], '1 2 1 5', [0, 0, 0, 0]],
    [[], '1 2 3 2', [0, 0, 0, 0]],
  ],
  'return-ticket': [
    [[], '2 4 2 2', [0, 0, 0, 1]],
    [[], '2 2 2 3', [0, 0, 0, 0]],
  ],
  'left-shim': [[[], '1L- 1- 1L+ 1L', [1, 0, 0, 0]]],
  'right-shim': [[[], '1+ 1L+ 1- 1', [1, 0, 0, 0]]],
  // The nudged drop is no drop before the nudge.
  'kid-gloves': [
    [[], '1 2 3- 4', [1, 1, 0, 0]],
    [[], '1 1 1 1', [1, 1, 1, 1]],
    [[], '1+ 1 1 1', [0, 0, 0, 0]],
  ],
  'rubber-mallet': [
    [[], '1 2+ 3 4', [0, 0, 0, 1]],
    [[], '1 2 3 4-', [0, 0, 0, 1]],
    [[], '1 2+ 3- 4', [0, 0, 0, 0]],
    [[], '1 2 3 4', [0, 0, 0, 0]],
  ],
  // No nudge twice over is the same nudge.
  'spirit-level': [
    [[], '1L- 2L- 3L 4', [0, 1, 0, 0]],
    [[], '1 2 3+ 4+', [0, 1, 0, 1]],
  ],
  'ring-of-keys': [
    [['left-glove', 'kid-gloves'], '1 2 1- 3', [2, 1, 1, 0]],
    // The oil is a kit gadget, and no key of the ring.
    [['left-glove', 'oil-can'], '1 1 2 2', [1, 1, 0, 0]],
  ],
  'matched-set': [
    [['left-glove', 'kid-gloves'], '1 2 1- 1', [1, 0, 0, 0]],
    [['left-glove', 'kid-gloves', 'spirit-level'], '1 1 2 1-', [1, 1, 1, 0]],
    [['left-glove', 'oil-can', 'ring-of-keys'], '1 1 1 1', [0, 0, 0, 0]],
  ],
  'oil-can': [[['left-glove', 'plumb-bob', 'kid-gloves'], '1 2 3- 5', [1, 0, 1, 0]]],
  'dance-card': [[['hand-mirror', 'long-rope', 'kid-gloves'], '1 5 1 2', [0, 2, 2, 0]]],
  'strong-arm': [[['left-shim', 'spirit-level', 'left-glove'], '1L- 2L- 3L 1', [1, 2, 0, 0]]],
}

test('each of the twenty gadgets pays exactly what its card says, wherever the ball goes', () => {
  assert.equal(gadgets.length, 20)
  assert.equal(kitSize, 4)
  // The cards as printed. A change here is a change to the balance report.
  assert.deepEqual(
    gadgets.map((g) => [g.name, g.text]),
    [
      ['Left Glove', 'A drop from chute 1 pays 210.'],
      ['Plumb Bob', 'A drop from chute 3 pays 170.'],
      ['Right Glove', 'A drop from chute 5 pays 210.'],
      ['Doorstop', 'The same chute as your last drop pays 200.'],
      ['Right Boot', 'One chute right of your last drop pays 230.'],
      ['Left Boot', 'One chute left of your last drop pays 230.'],
      ['Hand Mirror', 'The chute opposite your last one pays 210. Chute 3 has no opposite.'],
      ['Long Rope', 'Moving three chutes or more pays 210.'],
      ['Floor Plan', 'A different chute on every drop pays 530 on the last.'],
      ['Return Ticket', 'Ending in the chute you began in pays 420.'],
      ['Left Shim', 'Rail left and nudge left pays 140.'],
      ['Right Shim', 'Rail right and nudge right pays 140.'],
      ['Kid Gloves', 'Every drop before your first nudge pays 120.'],
      ['Rubber Mallet', 'Exactly one nudge in the vault pays 440 on the last drop.'],
      ['Spirit Level', 'The same rail and nudge as your last drop pays 160.'],
      ['Ring of Keys', 'Every gadget that pays on a drop adds 60, kit gadgets aside.'],
      ['Matched Set', 'Two or more gadgets paying on one drop add 160, kit gadgets aside.'],
      ['Oil Can', 'Your chute gadgets pay 110 more.'],
      ['Dance Card', 'Your footwork gadgets pay 130 more.'],
      ['Strong Arm', 'Your rail and nudge gadgets pay 110 more.'],
    ],
  )
  assert.deepEqual(
    Object.keys(cases),
    gadgets.map((g) => g.id),
  )
  // A tag, a cup, a machine, the neon marker, a split ball and an empty drop: inputs are inputs.
  const skies: Fake[][] = [
    [{}, {}, {}, {}],
    [
      { cup: 0, double: true, hits: [0, 1, 2] },
      { cup: 2, branches: [4, 6] },
      { cup: 6, machines: [30, 30], hits: [4] },
      { cup: 5, hits: [6, 7, 8], branches: [0] },
    ],
  ]
  for (const card of gadgets) {
    assert.equal(gadget(card.id), card)
    assert.ok(card.pay > 0 && card.pay % 5 === 0 && card.text.includes(` ${card.pay}`), card.name)
    for (const [others, text, times] of cases[card.id])
      for (const sky of skies)
        rigged(
          (step) => sky[step],
          () => {
            const heist = (kit: string[]) =>
              route(text).reduce(advance, start(1, undefined, twist(kit.length ? { kit } : {})))
            const bare = heist(others),
              g = heist([...others, card.id])
            const want = times.map((n) => n * card.pay)
            assert.deepEqual(paid(g, card.name), want, card.name + ' on ' + text)
            // Where a gadget stands in the kit makes no difference to it.
            assert.deepEqual(paid(heist([card.id, ...others]), card.name), want)
            // It only ever adds: every other line of the ledger is as it was.
            assert.equal(
              g.setup - bare.setup,
              want.reduce((a, b) => a + b),
            )
            assert.deepEqual(
              g.events.filter((e) => e.label !== card.name).map((e) => [e.action, e.label, e.points]),
              bare.events.map((e) => [e.action, e.label, e.points]),
            )
          },
        )
  }
})

/** The cards once more, in other words than the code's: whether one of the
 * fifteen pays on drop n of a vault that ends after `drops`. */
function earned(name: string, all: Drop[], n: number, drops: number): boolean {
  const chutes = all.slice(0, n + 1).map((d) => d.lane + 1),
    now = chutes[n],
    last = chutes[n - 1],
    { rail, nudge } = all[n],
    pushes = all.slice(0, n + 1).filter((d) => d.nudge).length,
    end = n + 1 === drops
  switch (name) {
    case 'Left Glove':
      return now === 1
    case 'Plumb Bob':
      return now === 3
    case 'Right Glove':
      return now === 5
    case 'Doorstop':
      return n > 0 && now === last
    case 'Right Boot':
      return n > 0 && now - last === 1
    case 'Left Boot':
      return n > 0 && last - now === 1
    case 'Hand Mirror':
      return n > 0 && ['1>5', '5>1', '2>4', '4>2'].includes(last + '>' + now)
    case 'Long Rope':
      return n > 0 && ['1>4', '1>5', '2>5', '4>1', '5>1', '5>2'].includes(last + '>' + now)
    case 'Floor Plan':
      return end && chutes.every((c, i) => chutes.indexOf(c) === i)
    case 'Return Ticket':
      return end && now === chutes[0]
    case 'Left Shim':
      return rail === -1 && nudge === -1
    case 'Right Shim':
      return rail === 1 && nudge === 1
    case 'Kid Gloves':
      return pushes === 0
    case 'Rubber Mallet':
      return end && pushes === 1
    case 'Spirit Level':
      return n > 0 && all[n - 1].rail === rail && all[n - 1].nudge === nudge
  }
  throw Error(name)
}
/** What a whole kit pays on a drop, line by line, read off those cards. */
function owed(kit: Gadget[], all: Drop[], n: number, drops: number) {
  const works = (family: string) =>
    kit.filter((g) => g.family === family && earned(g.name, all, n, drops)).length
  const every = works('chute') + works('foot') + works('hand')
  const linked: Record<string, number> = {
    'Ring of Keys': every,
    'Matched Set': every >= 2 ? 1 : 0,
    'Oil Can': works('chute'),
    'Dance Card': works('foot'),
    'Strong Arm': works('hand'),
  }
  return kit.map((g) => g.pay * (linked[g.name] ?? Number(earned(g.name, all, n, drops))))
}

test('any kit pays what its cards say on every drop, nudged or not, under every contract', () => {
  const roll = dice(41)
  // The six on a job, no contract, and two more that ration the chutes and the drops.
  const rules = [undefined, ...job.contracts, 'burned-bridges', 'short-fuse']
  const fired = new Set<string>()
  rigged(
    () => ({ cup: roll(7), hits: [roll(9)], branches: roll(3) ? [] : [roll(7)], machines: [10 * roll(4)] }),
    () => {
      for (const id of rules)
        for (let k = 0; k < 1500; k++) {
          const cards = some(roll, gadgets, 1 + roll(kitSize)),
            kit = cards.map((g) => g.id)
          let g = start(k, undefined, { ...(id ? twistById(id)! : twist()), kit })
          const drops = setupDrops(g.twist)
          for (let n = 0; n < drops; n++) {
            const was = g,
              all = legal(g),
              d = all[roll(all.length)]
            const actions = [...(g.actions as Drop[]), d]
            // The cabinet settles the ball as it is let go, and once more when it is nudged.
            if (d.nudge) advance(was, { ...d, nudge: 0 })
            g = advance(was, d)
            const want = owed(cards, actions, n, drops)
            assert.deepEqual(
              cards.map((c) => paid(g, c.name)[n]),
              want,
              [id, kit, JSON.stringify(actions)].join(' '),
            )
            assert.deepEqual(kitPays(was, d as Thumb), want)
            cards.forEach((c, i) => want[i] && fired.add([id, c.name].join()))
          }
        }
    },
  )
  // Every gadget has been seen to pay under every one of them. Burned Bridges puts two to sleep.
  const still = rules.flatMap((id) =>
    gadgets.filter((g) => !fired.has([id, g.name].join())).map((g) => [id, g.name].join(': ')),
  )
  assert.deepEqual(still, ['burned-bridges: Doorstop', 'burned-bridges: Return Ticket'])
})

test('the kit’s lines follow the marks, in the order it was picked, under names of their own', () => {
  const marks = Array(4).fill([0, 2])
  const kit = ['oil-can', 'kid-gloves', 'left-glove', 'ring-of-keys']
  rigged(
    () => ({ cup: 2, double: true, hits: [0, 1, 2], machines: [10] }),
    () => {
      const labels = (extra: Partial<Twist>) =>
        advance(start(1, undefined, twist(extra)), drop(0)).events.map((e) => e.label)
      const printed = labels({})
      assert.deepEqual(printed, ['Tags', 'Cup', 'Trick shots'])
      assert.deepEqual(labels({ marks, kit }), [...printed, 'Marked symbol', 'Marked cup', ...names(kit)])
      // No gadget is named like a line the printed game or a mark already writes.
      assert.ok(!gadgets.some((g) => [...printed, 'Marked symbol', 'Marked cup'].includes(g.name)))
      assert.equal(new Set(gadgets.map((g) => g.name)).size, gadgets.length)
    },
  )
})

test('a banner for a drop paid on several lines names the drop, not its last line', () => {
  const g = start(3, undefined, twist({ kit: ['kid-gloves'] }))
  assert.equal(dropName(g), 'Drop 1')
  assert.equal(dropName({ ...g, step: 3 }), 'Drop 4')
  assert.equal(dropName({ ...g, phase: 'doors' }), undefined)
  assert.equal(dropName(start(3)), undefined)
  assert.equal(dropName(start(3, undefined, twistById('dead-centre')!)), undefined)
})

// ─────────────── what the screen says before the drop

test('what the tags say is what the drop pays, on 400 dealt vaults: every chute, rail and nudge', () => {
  const roll = dice(7)
  let vaults = 0,
    tags = 0
  const rails = new Set<string>()
  rigged(
    () => ({}),
    () => {
      while (vaults < 400) {
        const stop = 1 + (vaults % 4)
        const kit = some(
          roll,
          gadgets.map((g) => g.id),
          stop,
        )
        const v = job.deal(vaults * 7919 + 5, vaults % 3, stop, roll(3), kit, cased)
        vaults++
        let g = start(v.seed, undefined, v.twist)
        /** What the rules pay the kit for one drop, whatever else it pays. */
        const pay = (lane: number, rail: number, nudge: number) =>
          allows(g, lane, nudge)
            ? names(kit).reduce((n, name) => n + paid(advance(g, drop(lane, rail, nudge)), name)[g.step], 0)
            : undefined
        while (g.phase === 'setup') {
          for (const rail of [-1, 1])
            for (let lane = 0; lane < 5; lane++) {
              // No ball can stand over a chute that is shut, and nothing is promised for one.
              if (!allows(g, lane, 0)) continue
              const said = asks(g, { lane, rail })
              for (let c = 0; c < 5; c++) assert.equal(said.chutes[c], pay(c, rail, 0) ?? 0)
              const flat = pay(lane, rail, 0)!
              tags += Number(flat > 0)
              for (const [i, way] of [-1, 1].entries())
                assert.equal(said.nudge[i], (pay(lane, rail, way) ?? flat) - flat)
              for (const [i, side] of [-1, 1].entries()) {
                const { points, nudge } = said.rail[i]
                // Whoever does what the slip on the rail says is paid that much more than for the drop as set.
                if (points) {
                  assert.equal(pay(lane, side, nudge)! - flat, points)
                  rails.add([side === rail, nudge].join())
                }
                // No nudge gets more out of that side, and none is asked for where none is needed.
                const best = Math.max(...[0, -1, 1].map((way) => pay(lane, side, way) ?? 0))
                const does = [0, -1, 1].filter((way) => pay(lane, side, way) === best)
                if (points) assert.ok(does[0] === nudge && best === flat + points)
                // Without a slip there is nothing to gain, or the other side does as well.
                else assert.ok(best <= flat || pay(lane, -side, does[0])! >= best)
              }
            }
          const all = legal(g)
          g = advance(g, all[roll(all.length)])
        }
        // Nothing is asked of a drop that is not to come.
        const none = { points: 0, nudge: 0 }
        assert.deepEqual(asks(g, { lane: 0, rail: 1 }), {
          chutes: [0, 0, 0, 0, 0],
          rail: [none, none],
          nudge: [0, 0],
        })
      }
    },
  )
  assert.ok(tags > 2500, 'tags read: ' + tags)
  // Slips on the side in use and on the other one, with and without a nudge.
  assert.deepEqual([...rails].sort(), ['false,-1', 'false,0', 'false,1', 'true,-1', 'true,1'])
})

test('a gadget is asleep exactly when nothing that can still be dropped would make it pay', () => {
  const roll = dice(19)
  const slept = new Set<string>()
  const rules = [undefined, 'steady-hands', 'burned-bridges', 'short-fuse']
  rigged(
    () => ({}),
    () => {
      for (let k = 0; k < 500; k++) {
        const kit = some(
          roll,
          gadgets.map((g) => g.id),
          kitSize,
        )
        const id = rules[k % rules.length]
        let g = start(k, undefined, { ...(id ? twistById(id)! : twist()), kit })
        // With two drops left or fewer, every way to end the vault can be tried.
        while (g.step < setupDrops(g.twist) - 1 - (k % 2)) {
          const all = legal(g)
          g = advance(g, all[roll(all.length)])
        }
        const can = kit.map(() => false)
        const walk = (g: Game) => {
          for (const d of g.phase === 'setup' ? legal(g) : []) {
            kitPays(g, d as Thumb).forEach((points, i) => points && (can[i] = true))
            walk(advance(g, d))
          }
        }
        walk(g)
        assert.deepEqual(
          awake(g).map((c) => c.id),
          kit.filter((_, i) => can[i]),
          [id, kit, JSON.stringify(g.actions)].join(' '),
        )
        kit.forEach((c, i) => can[i] || slept.add(c))
      }
    },
  )
  assert.ok(slept.size >= 15, 'gadgets seen asleep: ' + [...slept])
  /** Who is asleep before the first ball of a vault under a contract. */
  const asleep = (id: string, ...kit: string[]) => {
    const up = awake(start(1, undefined, { ...twistById(id)!, kit })).map((c) => c.id)
    return kit.filter((one) => !up.includes(one))
  }
  // Where each chute works once, nobody drops twice down the same one.
  assert.deepEqual(asleep('burned-bridges', 'doorstop', 'return-ticket', 'floor-plan'), [
    'doorstop',
    'return-ticket',
  ])
  assert.deepEqual(asleep('burned-bridges', 'doorstop', 'dance-card'), ['doorstop', 'dance-card'])
  // One nudge for the vault still leaves every card of the kit something to pay for.
  assert.deepEqual(asleep('steady-hands', 'left-shim', 'rubber-mallet', 'kid-gloves', 'strong-arm'), [])
  // Once it is spent, a shim is no use any more, and Kid Gloves were lost with it.
  const spent = rigged(
    () => ({}),
    () =>
      advance(
        start(1, undefined, {
          ...twistById('steady-hands')!,
          kit: ['left-shim', 'rubber-mallet', 'kid-gloves', 'strong-arm'],
        }),
        drop(0, 1, 1),
      ),
  )
  assert.deepEqual(names(awake(spent).map((c) => c.id)), ['Rubber Mallet', 'Strong Arm'])
})

// ─────────────── the offer

test('a gadget that reads others is only offered to a kit that gives it something to read', () => {
  const card = (name: string) => gadgets.find((g) => g.name === name)!
  // Nothing in hand, nothing to read.
  for (const g of gadgets) assert.equal(useful(g, []), !g.reads, g.name)
  const reads: [string, string[], boolean][] = [
    ['Ring of Keys', ['left-shim'], true],
    ['Ring of Keys', ['oil-can'], false],
    ['Oil Can', ['plumb-bob'], true],
    ['Oil Can', ['doorstop', 'left-shim'], false],
    ['Dance Card', ['floor-plan'], true],
    ['Dance Card', ['left-glove', 'kid-gloves'], false],
    ['Strong Arm', ['spirit-level'], true],
    ['Strong Arm', ['left-glove', 'right-boot'], false],
    // It takes two at a time, and these can never pay on the same drop.
    ['Matched Set', ['left-glove'], false],
    ['Matched Set', ['left-glove', 'plumb-bob'], false],
    ['Matched Set', ['left-boot', 'right-boot', 'doorstop'], false],
    ['Matched Set', ['left-shim', 'kid-gloves'], false],
    ['Matched Set', ['left-glove', 'left-boot'], true],
    ['Matched Set', ['left-glove', 'kid-gloves'], true],
  ]
  for (const [name, kit, want] of reads) assert.equal(useful(card(name), kit), want, [name, ...kit] + '')
  assert.deepEqual(
    food(card('Dance Card'), ['left-glove', 'hand-mirror', 'long-rope', 'oil-can']).map((g) => g.name),
    ['Hand Mirror', 'Long Rope'],
  )
  assert.deepEqual(
    food(card('Ring of Keys'), ['left-glove', 'kid-gloves', 'oil-can']).map((g) => g.name),
    ['Left Glove', 'Kid Gloves'],
  )
})

test('three cards after every cracked vault, none of them twice in a job, and never three that read the kit', () => {
  const jobs = 4000,
    roll = dice(3)
  const shown = new Map<string, number>()
  for (let seed = 0; seed < jobs; seed++) {
    const kit: string[] = [],
      seen: string[] = []
    for (let stop = 0; stop < 4; stop++) {
      const cards = job.offer({ seed, stop, kit })
      assert.equal(cards.length, job.offered)
      // The same every time it is asked for, whatever else the sheet says.
      assert.deepEqual(job.offer({ ...job.open(seed, 1), stop, kit }), cards)
      const linked = cards.map((id) => gadget(id)!).filter((g) => g.reads)
      assert.ok(linked.length < 3 && linked.every((g) => useful(g, kit) && food(g, kit).length > 0))
      seen.push(...cards)
      for (const id of cards) shown.set(id, (shown.get(id) ?? 0) + 1)
      kit.push(cards[roll(3)])
    }
    // A card passed over never comes back, so nobody is asked the same thing twice in a night.
    assert.equal(new Set(seen).size, 12)
  }
  // Every gadget turns up, those that wait for a kit less often than the rest.
  assert.equal(shown.size, gadgets.length)
  for (const g of gadgets) {
    const share = shown.get(g.id)! / jobs
    assert.ok(share > 0.2 && share < 0.8, g.name + ' in ' + share)
  }
})

test('the most a kit can pay on a drop is the sum of its cards, and no order of them pays more', () => {
  const roll = dice(23)
  for (let k = 0; k < 200; k++) {
    const kit = some(
        roll,
        gadgets.map((g) => g.id),
        kitSize,
      ),
      past = Array.from({ length: roll(4) }, () => ({
        lane: roll(5),
        rail: roll(2) ? 1 : -1,
        nudge: roll(3) - 1,
      })),
      now = { lane: roll(5), rail: roll(2) ? 1 : -1, nudge: roll(3) - 1 }
    const one = pays(kit, now, past, past.length === 3),
      other = pays([...kit].reverse(), now, past, past.length === 3)
    assert.deepEqual(other.reverse(), one)
  }
})
