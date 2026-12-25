import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import {
  dropName,
  gadget,
  gadgets,
  kitPays,
  kitSize,
  pays,
  twins,
  type Gadget,
  type Thumb,
} from '../src/games/kit'
import { asks, awake, fights, food, later, lost, slipped, useful } from '../src/games/hints'
import { chuteSlips, nudgeSlips } from '../src/slips'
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

/** Routes for each gadget, and how many times over it is awake on each drop. */
const cases: Record<string, [kit: string[], drops: string, times: number[]][]> = {
  // Nothing pays a first drop for its chute, and nothing pays for staying in one.
  'pair-of-gloves': [
    [[], '1 5 5 1', [0, 1, 0, 1]],
    [[], '2 1 1L- 3', [0, 1, 0, 0]],
  ],
  'knee-pads': [
    [[], '2 4 4 3', [0, 1, 0, 0]],
    [[], '3 2 4 2+', [0, 1, 1, 1]],
  ],
  'plumb-bob': [[[], '3 3+ 1 3', [0, 0, 0, 1]]],
  // Past the fifth chute there is no sixth, and no way round to the first.
  'right-boot': [
    [[], '1 2 3L- 5', [0, 1, 1, 0]],
    [[], '5 1 2 2', [0, 0, 1, 0]],
  ],
  'left-boot': [
    [[], '5 4 3L+ 1', [0, 1, 1, 0]],
    [[], '1 5 4 4', [0, 0, 1, 0]],
  ],
  'side-step': [
    [[], '2 3 2 4', [0, 1, 1, 0]],
    [[], '5 1 1 2', [0, 0, 0, 1]],
  ],
  'skipping-rope': [
    [[], '1 3 5 4', [0, 1, 1, 0]],
    [[], '2 4 1 1', [0, 1, 0, 0]],
  ],
  'long-rope': [
    [[], '1 4 1 3', [0, 1, 1, 0]],
    [[], '5 1 4 2', [0, 1, 1, 0]],
  ],
  // Nothing is opposite chute 3, not even chute 3.
  'hand-mirror': [
    [[], '1 5 2 4', [0, 1, 0, 1]],
    [[], '3 3 1 5', [0, 0, 0, 1]],
  ],
  // A chute that was never left cannot be come back to.
  'return-ticket': [
    [[], '2 4 2 2', [0, 0, 1, 0]],
    [[], '1 2 3 1', [0, 0, 0, 1]],
    [[], '2 2 2 3', [0, 0, 0, 0]],
  ],
  'floor-plan': [
    [[], '1 2 3 5', [0, 0, 0, 1]],
    [[], '1 2 1 5', [0, 0, 0, 0]],
    [[], '1 2 3 2', [0, 0, 0, 0]],
  ],
  'door-shim': [[[], '1L- 1+ 1L+ 1', [1, 1, 0, 0]]],
  'crow-bar': [[[], '1L+ 1- 1+ 1L', [1, 1, 0, 0]]],
  // A drop without a nudge in between is not the last nudge.
  metronome: [
    [[], '1- 1+ 1 1L-', [0, 1, 0, 1]],
    [[], '1- 1- 1+ 1+', [0, 0, 1, 0]],
  ],
  'rubber-mallet': [
    [[], '1 2+ 3 4', [0, 0, 0, 1]],
    [[], '1 2 3 4-', [0, 0, 0, 1]],
    [[], '1 2+ 3- 4', [0, 0, 0, 0]],
    [[], '1 2 3 4', [0, 0, 0, 0]],
  ],
  'ring-of-keys': [
    [['knee-pads', 'side-step'], '1 2 4 3', [0, 2, 1, 1]],
    // The oil is a kit gadget, and no key of the ring.
    [['knee-pads', 'oil-can'], '1 2 2 4', [0, 1, 0, 1]],
  ],
  'matched-set': [
    [['knee-pads', 'side-step'], '1 2 4 3', [0, 1, 0, 0]],
    [['knee-pads', 'side-step', 'door-shim'], '1 2+ 3+ 3', [0, 1, 1, 0]],
    [['knee-pads', 'oil-can', 'ring-of-keys'], '1 2 4 2', [0, 0, 0, 0]],
  ],
  'oil-can': [[['knee-pads', 'plumb-bob', 'side-step'], '1 2 3 5', [0, 1, 1, 0]]],
  'dance-card': [[['hand-mirror', 'long-rope', 'knee-pads'], '1 5 1 2', [0, 2, 2, 0]]],
  'strong-arm': [[['door-shim', 'metronome', 'knee-pads'], '1- 1+ 1L+ 2', [0, 2, 0, 0]]],
}

test('each gadget raises both marks by what its card says, and pays nothing by itself', () => {
  assert.equal(gadgets.length, 20)
  assert.equal(kitSize, 4)
  // The cards as printed. A change here is a change to the balance report.
  assert.deepEqual(
    gadgets.map((g) => [g.name, g.text]),
    [
      ['Pair of Gloves', 'Move to chute 1 or 5: both marks pay 330 more.'],
      ['Knee Pads', 'Move to chute 2 or 4: both marks pay 270 more.'],
      ['Plumb Bob', 'Move to chute 3: both marks pay 500 more.'],
      ['Right Boot', 'One chute right of your last drop: both marks pay 450 more.'],
      ['Left Boot', 'One chute left of your last drop: both marks pay 450 more.'],
      ['Side Step', 'Either chute next to your last one: both marks pay 290 more.'],
      ['Skipping Rope', 'Skip over one chute: both marks pay 310 more.'],
      ['Long Rope', 'Move three or four chutes over: both marks pay 370 more.'],
      ['Hand Mirror', 'From 1 to 5, from 2 to 4 or back: both marks pay 390 more.'],
      ['Return Ticket', 'Come back to a chute you have left: both marks pay 390 more.'],
      ['Floor Plan', 'The last ball, with a different chute on every drop: both marks pay 900 more.'],
      ['Door Shim', 'Rail and nudge the same way: both marks pay 140 more.'],
      ['Crow Bar', 'Rail one way, nudge the other: both marks pay 130 more.'],
      ['Metronome', 'Nudge the other way from your last nudge: both marks pay 200 more.'],
      ['Rubber Mallet', 'The last ball, with exactly one nudge in the vault: both marks pay 650 more.'],
      ['Ring of Keys', 'For each chute, footwork or nudge gadget awake: both marks pay 100 more.'],
      ['Matched Set', 'Two or more chute, footwork or nudge gadgets awake: both marks pay 300 more.'],
      ['Oil Can', 'For each chute gadget awake: both marks pay 200 more.'],
      ['Dance Card', 'For each footwork gadget awake: both marks pay 180 more.'],
      ['Strong Arm', 'For each nudge gadget awake: both marks pay 100 more.'],
    ],
  )
  assert.deepEqual(
    Object.keys(cases),
    gadgets.map((g) => g.id),
  )
  // One rule for all twenty: whatever a card asks for, it is the marks that pay.
  for (const g of gadgets) assert.ok(g.text.endsWith(`: both marks pay ${g.pay} more.`), g.name)
  // The ring is round symbol 0 and the frame round cup 2, and beside each ball stands how many
  // of the two it finds. A machine, the neon marker and an empty drop change nothing.
  const marks = Array(4).fill([0, 2])
  const skies: [Fake, number][][] = [
    Array(4).fill([{ cup: 5, hits: [1] }, 0]),
    Array(4).fill([{ cup: 2, hits: [0, 1], double: true }, 2]),
    [
      [{ cup: 2, machines: [30] }, 1],
      // A ball that split off lands in full view, so its cup counts like any other.
      [{ cup: 4, branches: [2, 6] }, 1],
      [{ cup: 6, machines: [30, 30], hits: [0] }, 1],
      [{ cup: 5, hits: [6, 7, 0], branches: [2] }, 2],
    ],
  ]
  for (const card of gadgets) {
    assert.equal(gadget(card.id), card)
    assert.ok(card.pay > 0 && card.pay % 5 === 0 && card.text.includes(` ${card.pay}`), card.name)
    for (const [others, text, times] of cases[card.id])
      for (const sky of skies)
        rigged(
          (step) => sky[step][0],
          () => {
            const heist = (kit: string[]) =>
              route(text).reduce(advance, start(1, undefined, twist({ marks, ...(kit.length && { kit }) })))
            const bare = heist(others),
              g = heist([...others, card.id])
            const want = times.map((n, step) => n * card.pay * sky[step][1])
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
    before = all
      .slice(0, n)
      .filter((d) => d.nudge)
      .pop(),
    end = n + 1 === drops
  const step = last + '>' + now
  switch (name) {
    case 'Pair of Gloves':
      return n > 0 && now !== last && [1, 5].includes(now)
    case 'Knee Pads':
      return n > 0 && now !== last && [2, 4].includes(now)
    case 'Plumb Bob':
      return n > 0 && now !== last && now === 3
    case 'Right Boot':
      return ['1>2', '2>3', '3>4', '4>5'].includes(step)
    case 'Left Boot':
      return ['5>4', '4>3', '3>2', '2>1'].includes(step)
    case 'Side Step':
      return ['1>2', '2>3', '3>4', '4>5', '5>4', '4>3', '3>2', '2>1'].includes(step)
    case 'Skipping Rope':
      return ['1>3', '2>4', '3>5', '5>3', '4>2', '3>1'].includes(step)
    case 'Long Rope':
      return ['1>4', '1>5', '2>5', '4>1', '5>1', '5>2'].includes(step)
    case 'Hand Mirror':
      return ['1>5', '5>1', '2>4', '4>2'].includes(step)
    case 'Return Ticket':
      return n > 0 && now !== last && chutes.indexOf(now) < n
    case 'Floor Plan':
      return end && chutes.every((c, i) => chutes.indexOf(c) === i)
    case 'Door Shim':
      return (rail === -1 && nudge === -1) || (rail === 1 && nudge === 1)
    case 'Crow Bar':
      return (rail === -1 && nudge === 1) || (rail === 1 && nudge === -1)
    case 'Metronome':
      return !!nudge && !!before && before.nudge !== nudge
    case 'Rubber Mallet':
      return end && pushes === 1
  }
  throw Error(name)
}
/** What a whole kit makes of a drop, card by card, read off those cards. */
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

test('any kit does what its cards say on every drop, nudged or not, under every contract', () => {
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
          const house = id ? twistById(id)! : twist(),
            drops = setupDrops(house),
            marks = Array.from({ length: drops }, () => [roll(9), roll(7)])
          let g = start(k, undefined, { ...house, kit, marks })
          for (let n = 0; n < drops; n++) {
            const was = g,
              all = legal(g),
              d = all[roll(all.length)]
            const actions = [...(g.actions as Drop[]), d]
            // The cabinet settles the ball as it is let go, and once more when it is nudged.
            if (d.nudge) advance(was, { ...d, nudge: 0 })
            g = advance(was, d)
            const want = owed(cards, actions, n, drops),
              { hits, cup, branches } = g.paths[0],
              struck =
                Number(hits.includes(marks[n][0])) +
                Number([cup, ...branches.map((b) => b.cup)].includes(marks[n][1]))
            assert.deepEqual(
              cards.map((c) => paid(g, c.name)[n]),
              want.map((points) => points * struck),
              [id, kit, struck, JSON.stringify(actions)].join(' '),
            )
            assert.deepEqual(kitPays(was, d as Thumb), want)
            cards.forEach((c, i) => want[i] && fired.add([id, c.name].join()))
          }
        }
    },
  )
  // Every gadget has been seen awake under every one of them, but for the one that wants two
  // nudges where there is one, and the one that comes back where no chute works twice.
  const still = rules.flatMap((id) =>
    gadgets.filter((g) => !fired.has([id, g.name].join())).map((g) => [id, g.name].join(': ')),
  )
  assert.deepEqual(still, ['steady-hands: Metronome', 'burned-bridges: Return Ticket'])
})

test('the kit’s lines follow the marks, in the order it was picked, under names of their own', () => {
  const marks = Array(4).fill([0, 2])
  const kit = ['oil-can', 'door-shim', 'knee-pads', 'ring-of-keys']
  rigged(
    (step) => ({ cup: 2, double: true, hits: [0, 1 + step], machines: [10] }),
    () => {
      const labels = (extra: Partial<Twist>) =>
        route('1 2+')
          .reduce(advance, start(1, undefined, twist(extra)))
          .events.flatMap((e) => (e.action ? [e.label] : []))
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
  const g = start(3, undefined, twist({ kit: ['knee-pads'] }))
  assert.equal(dropName(g), 'Drop 1')
  assert.equal(dropName({ ...g, step: 3 }), 'Drop 4')
  assert.equal(dropName({ ...g, phase: 'doors' }), undefined)
  assert.equal(dropName(start(3)), undefined)
  assert.equal(dropName(start(3, undefined, twistById('dead-centre')!)), undefined)
})

// ─────────────── what the screen says before the drop

test('what the slips say is what the drop does, on 400 dealt vaults: every chute, rail and nudge', () => {
  const roll = dice(7)
  let vaults = 0,
    tags = 0,
    marks: number[][] = []
  const rails = new Set<string>()
  rigged(
    // Every ball finds the ring and misses the frame, so the ledger has each raise once.
    (step) => ({ hits: [marks[step][0]], cup: (marks[step][1] + 1) % 7 }),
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
        marks = v.twist.marks!
        let g = start(v.seed, undefined, v.twist)
        /** What the rules make of the kit for one drop, on top of the one mark it strikes. */
        const pay = (lane: number, rail: number, nudge: number) => {
          if (!allows(g, lane, nudge)) return undefined
          const next = advance(g, drop(lane, rail, nudge))
          return names(kit).reduce((n, name) => n + paid(next, name)[g.step], 0)
        }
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
                const { nudge, lift: points } = said.rail[i]
                // Whoever does what the slip on the rail says has that much more than with the drop as set.
                if (points) {
                  assert.equal(pay(lane, side, nudge)! - flat, points)
                  rails.add([side === rail, nudge].join())
                }
                // No nudge gets more out of that side, and none is asked for where none is needed.
                const tried = [0, -1, 1].map((way) => pay(lane, side, way)),
                  best = Math.max(...tried.map((one) => one ?? 0))
                const does = [0, -1, 1].filter((_, k) => tried[k] === best)
                if (points) assert.ok(does[0] === nudge && best === flat + points)
                // Without a slip there is nothing to gain, or the other side does as well.
                else assert.ok(best <= flat || pay(lane, -side, does[0])! >= best)
              }
            }
          const all = legal(g)
          g = advance(g, all[roll(all.length)])
        }
        // Nothing is asked of a drop that is not to come.
        assert.deepEqual(asks(g, { lane: 0, rail: 1 }), {
          chutes: [0, 0, 0, 0, 0],
          rail: [
            { lift: 0, nudge: 0 },
            { lift: 0, nudge: 0 },
          ],
          nudge: [0, 0],
          raise: [[], [], []],
          used: [],
        })
      }
    },
  )
  assert.ok(tags > 2000, 'tags read: ' + tags)
  // Slips on the side in use and on the other one. Nothing in the box pays for the rail
  // alone, so every one of them says which way to nudge.
  assert.deepEqual([...rails].sort(), ['false,-1', 'false,1', 'true,-1', 'true,1'])
})

test('the price beside the marks is what a struck one pays, and a ball that strikes neither earns nothing from the kit', () => {
  const roll = dice(11)
  const seen = new Set<string>()
  let ball: Fake = {}
  rigged(
    () => ball,
    () => {
      for (let k = 0; k < 600; k++) {
        const kit = some(
          roll,
          gadgets.map((g) => g.id),
          1 + (k % kitSize),
        )
        const house = { kit, marks: Array.from({ length: 4 }, () => [roll(9), roll(7)]), watch: roll(5) }
        let g = start(k, undefined, twist(house))
        while (g.phase === 'setup') {
          const d = legal(g)[roll(legal(g).length)] as Drop,
            [symbol, cup] = house.marks[g.step],
            ring = roll(2),
            frame = roll(2),
            step = g.step
          ball = { hits: ring ? [symbol] : [], cup: frame ? cup : (cup + 1) % 7 }
          const said = asks(g, d).raise[1 + d.nudge!],
            more = said.reduce((n, [, points]) => n + points, 0)
          g = advance(g, d)
          const lines = g.events.filter((e) => e.action === step)
          const of = (labels: string[]) =>
            lines.filter((e) => labels.includes(e.label)).reduce((n, e) => n + e.points, 0)
          // The two prices as they stood, less what the mark pays by itself.
          assert.equal(of(names(kit)), more * (ring + frame))
          assert.equal(of(['Marked symbol', 'Marked cup']), 150 * ring + 200 * frame)
          // Each gadget has its name on the sum exactly when it had a hand in it.
          for (const name of names(kit)) {
            const by = said.find(([raises]) => raises === name)
            assert.equal(of([name]), (by?.[1] ?? 0) * (ring + frame))
            if (by) seen.add(name)
          }
        }
      }
    },
  )
  assert.equal(seen.size, gadgets.length)
})

test('a slip is printed before the drop exactly when some way to make it pays', () => {
  // One gadget in hand, as in the second vault, whatever the drops before it were.
  const roll = dice(13)
  const told = new Set<string>()
  const works = gadgets.filter((g) => !g.reads).map((g) => g.id)
  rigged(
    () => ({}),
    () => {
      for (const id of works)
        for (let k = 0; k < 60; k++) {
          const watch = k % 5
          let g = start(k, undefined, twist({ kit: [id], watch }))
          while (g.phase === 'setup') {
            const all = legal(g) as Drop[]
            for (const d of all) {
              const said = asks(g, d),
                rail = said.rail.filter((side) => side.lift > 0).length
              // As src/board.ts and the buttons under it print them.
              const under = chuteSlips({
                pays: said.chutes,
                lines: said.chutes.map(() => []),
                lit: [],
                shut: [watch],
                chosen: d.lane,
              })
              const paper = [...under, ...(rail ? [] : nudgeSlips(said))]
              assert.equal(slipped(said), rail + paper.filter((s) => s.look !== 'cost').length > 0)
              told.add(id + slipped(said))
            }
            // Wherever the ball waits, a drop that could pay is not passed over in silence.
            const pays = all.some((d) => kitPays(g, d as Thumb)[0] > 0)
            assert.ok(all.every((d) => slipped(asks(g, d)) === pays))
            g = advance(g, all[roll(all.length)])
          }
        }
    },
  )
  // Every one of them gets a slip some time, and all but the two that pay any drop go without one too.
  assert.ok(works.every((id) => told.has(id + 'true')))
  assert.deepEqual(
    works.filter((id) => !told.has(id + 'false')),
    ['door-shim', 'crow-bar'],
  )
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
        // The watchman may sit at any chute, or at none.
        const watch = [undefined, 0, 1, 2, 3, 4][roll(6)]
        let g = start(k, undefined, { ...(id ? twistById(id)! : twist()), kit, watch })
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
          [id, watch, kit, JSON.stringify(g.actions)].join(' '),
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
  // Where each chute works once, nobody comes back to one.
  assert.deepEqual(asleep('burned-bridges', 'return-ticket', 'floor-plan'), ['return-ticket'])
  assert.deepEqual(asleep('burned-bridges', 'return-ticket', 'dance-card'), ['return-ticket', 'dance-card'])
  // One nudge for the vault leaves nothing to a gadget that wants two.
  assert.deepEqual(asleep('steady-hands', 'door-shim', 'rubber-mallet', 'metronome', 'strong-arm'), [
    'metronome',
  ])
  // Once it is spent a shim is no use any more either.
  const spent = rigged(
    () => ({}),
    () =>
      advance(
        start(1, undefined, {
          ...twistById('steady-hands')!,
          kit: ['door-shim', 'rubber-mallet', 'metronome', 'strong-arm'],
        }),
        drop(0, 1, 1),
      ),
  )
  assert.deepEqual(names(awake(spent).map((c) => c.id)), ['Rubber Mallet', 'Strong Arm'])
  // Nobody can move to the chute the watchman sits at.
  const guarded = start(1, undefined, twist({ watch: 2, kit: ['plumb-bob', 'oil-can', 'knee-pads'] }))
  assert.deepEqual(names(awake(guarded).map((c) => c.id)), ['Oil Can', 'Knee Pads'])
})

test('a gadget is about to be lost exactly when it could pay before the drop and never can after it', () => {
  const roll = dice(29)
  const seen = new Set<string>()
  rigged(
    () => ({}),
    () => {
      for (let k = 0; k < 400; k++) {
        const kit = some(
          roll,
          gadgets.map((g) => g.id),
          kitSize,
        )
        let g = start(k, undefined, twist({ kit, watch: roll(5) }))
        while (g.phase === 'setup') {
          const all = legal(g) as Drop[]
          for (const d of all) {
            const next = advance(g, d),
              paying = kitPays(g, d as Thumb)
            const want = awake(g).filter(
              (c) => next.phase === 'setup' && !awake(next).includes(c) && !paying[kit.indexOf(c.id)],
            )
            assert.deepEqual(lost(g, d as Thumb), want)
            want.forEach((c) => seen.add(c.id))
          }
          g = advance(g, all[roll(all.length)])
        }
        assert.deepEqual(lost(g, { lane: 0, rail: 1, nudge: 0 }), [])
      }
    },
  )
  // A used chute ends a Floor Plan, and a second nudge a Mallet.
  assert.ok(seen.has('floor-plan') && seen.has('rubber-mallet'))
})

// ─────────────── the offer

test('a gadget that reads others is only offered to a kit that gives it something to read', () => {
  const card = (name: string) => gadgets.find((g) => g.name === name)!
  // Nothing in hand, nothing to read.
  for (const g of gadgets) assert.equal(useful(g, []), !g.reads, g.name)
  const reads: [string, string[], boolean][] = [
    ['Ring of Keys', ['door-shim'], true],
    ['Ring of Keys', ['oil-can'], false],
    ['Oil Can', ['plumb-bob'], true],
    ['Oil Can', ['side-step', 'door-shim'], false],
    ['Dance Card', ['long-rope'], true],
    // One that asks for the whole vault is awake on its last ball, and read there like the rest.
    ['Dance Card', ['floor-plan'], true],
    ['Strong Arm', ['rubber-mallet'], true],
    ['Matched Set', ['floor-plan', 'rubber-mallet'], true],
    ['Dance Card', ['knee-pads', 'door-shim'], false],
    ['Strong Arm', ['metronome'], true],
    ['Strong Arm', ['knee-pads', 'right-boot'], false],
    // It takes two at a time, and these can never pay on the same drop.
    ['Matched Set', ['knee-pads'], false],
    ['Matched Set', ['knee-pads', 'plumb-bob'], false],
    ['Matched Set', ['left-boot', 'right-boot', 'long-rope'], false],
    ['Matched Set', ['door-shim', 'crow-bar'], false],
    ['Matched Set', ['knee-pads', 'left-boot'], true],
    ['Matched Set', ['knee-pads', 'door-shim'], true],
  ]
  for (const [name, kit, want] of reads) assert.equal(useful(card(name), kit), want, [name, ...kit] + '')
  const finds = (name: string, ...kit: string[]) => food(card(name), kit).map((g) => g.name)
  assert.deepEqual(finds('Dance Card', 'knee-pads', 'hand-mirror', 'long-rope', 'oil-can'), [
    'Hand Mirror',
    'Long Rope',
  ])
  assert.deepEqual(finds('Ring of Keys', 'knee-pads', 'door-shim', 'oil-can'), ['Knee Pads', 'Door Shim'])
  // A card names nothing that can never pay along with another of the kit.
  assert.deepEqual(finds('Matched Set', 'skipping-rope', 'right-boot', 'side-step'), [
    'Right Boot',
    'Side Step',
  ])
  assert.deepEqual(finds('Matched Set', 'door-shim', 'crow-bar'), [])
})

test('what a Matched Set is said to work with can pay on the same drop as something else in the kit', () => {
  // The cards themselves say so: every pair of drops, and all that can come before them.
  const drops = [0, 1, 2, 3, 4].flatMap((lane) =>
    [-1, 1].flatMap((rail) => [-1, 0, 1].map((nudge) => ({ lane, rail, nudge }))),
  )
  const works = gadgets.filter((g) => !g.reads),
    met = new Set<string>()
  const roll = dice(31)
  for (let k = 0; k < 60000; k++) {
    const past = Array.from({ length: roll(4) }, () => drops[roll(30)])
    const paid = works.filter((g) => g.earns!(drops[k % 30], past, past.length === 3))
    for (const a of paid) for (const b of paid) if (a !== b) met.add(a.id + b.id)
  }
  const set = gadget('matched-set')!
  for (const a of works)
    for (const b of works)
      if (a !== b) assert.equal(food(set, [a.id, b.id]).length === 2, met.has(a.id + b.id), a.id + ' ' + b.id)
})

test('two cards are said to fight exactly when no vault can pay both', () => {
  const pairs = gadgets.flatMap((a) =>
    fights(
      a,
      gadgets.filter((b) => b !== a).map((b) => b.id),
    ).map((b) => [a.name, b.name].join(' and ')),
  )
  assert.deepEqual(pairs, [
    'Return Ticket and Floor Plan',
    'Floor Plan and Return Ticket',
    'Metronome and Rubber Mallet',
    'Rubber Mallet and Metronome',
  ])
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
      // Two that say the same thing the other way round are no choice.
      for (const two of twins) assert.ok(!two.every((id) => cards.includes(id)), cards.join())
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

test('a gadget is said to start with the second ball exactly when no first ball can wake it and a second one can', () => {
  const says = (kit: string[], ...made: Action[]) =>
    later(made.reduce(advance, start(3, undefined, twist({ kit })))).map((c) => c.name)
  for (const id of ['plumb-bob', 'right-boot', 'side-step', 'long-rope', 'hand-mirror', 'metronome'])
    assert.deepEqual(says([id]), names([id]))
  // One wakes on the first ball, one takes two balls before it and the last two are for the last ball.
  assert.deepEqual(says(['door-shim', 'return-ticket', 'floor-plan', 'rubber-mallet']), [])
  // One that reads another sleeps as long as that does, and wakes as early.
  assert.deepEqual(says(['plumb-bob', 'oil-can']), names(['plumb-bob', 'oil-can']))
  assert.deepEqual(says(['door-shim', 'strong-arm']), [])
  // Nobody is told so once a ball is down.
  assert.deepEqual(says(['plumb-bob'], drop(0)), [])
  // What it says holds for every first drop there is.
  for (const { id } of gadgets) {
    const g = start(3, undefined, twist({ kit: [id] })),
      wakes = [0, 1, 2, 3, 4].some((lane) =>
        [-1, 1].some((rail) => [-1, 0, 1].some((nudge) => kitPays(g, { lane, rail, nudge })[0])),
      )
    if (later(g).length) assert.ok(!wakes, id)
  }
})
