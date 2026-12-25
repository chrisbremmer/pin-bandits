import assert from 'node:assert/strict'
import test from 'node:test'
import { supply } from '../src/shot'
import { advance, start, titles, type Action, type Game, type Mode } from '../src/rules'
import { twists, type Twist } from '../src/games/twist'
import { carries, dice, options, stroll } from '../src/moves'

// Legality never depends on where a ball lands, so one dull shot stands in for
// all of them and this file needs no physics.
supply(() => ({
  cup: 3,
  value: 10,
  tricks: 0,
  hits: [],
  gate: 0,
  triggers: [],
  branches: [],
  frames: [],
  contacts: [],
}))

const n = (size: number) => Array.from({ length: size }, (_, i) => i)
const modes = Object.keys(titles) as Mode[]
/** Every input the game knows, whatever the phase. */
const inputs: Action[] = [
  ...n(5).flatMap((lane) =>
    [-1, 1].flatMap((rail) => [0, -1, 1].map((nudge): Action => ({ type: 'drop', lane, rail, nudge }))),
  ),
  ...modes.map((mode): Action => ({ type: 'choose', mode })),
  { type: 'quiet' },
  { type: 'chase' },
  ...n(3).map((lane): Action => ({ type: 'steer', lane })),
  ...[false, true].flatMap((wide) => [-1, 1].map((rail): Action => ({ type: 'volley', wide, rail }))),
  { type: 'spin' },
  ...n(5).map((hold): Action => ({ type: 'spin', hold })),
  ...n(9).map((index): Action => ({ type: 'pick', index })),
  ...n(3).map((room): Action => ({ type: 'tunnel', room })),
  ...n(4).map((tool): Action => ({ type: 'upgrade', tool })),
  { type: 'respin' },
  { type: 'wheel' },
  ...n(7).map((cup): Action => ({ type: 'gild', cup })),
]
/** One spelling for an input. A drop with no nudge is a drop with a nudge of nothing. */
const word = (a: Action) => JSON.stringify(Object.entries({ nudge: 0, ...a }).sort())
const accepted = (g: Game) =>
  inputs.filter((a) => {
    try {
      advance(g, a)
      return true
    } catch {
      return false
    }
  })
const houses: (Twist | null)[] = [null, ...twists]
/** Every way into a heist: the front door, and each room a twist leaves open. */
const openings = (twist: Twist | null) => [undefined, ...modes.filter((mode) => !twist?.shut?.includes(mode))]
/** Each checkpoint of heists that took any legal input, every house and room included. */
function* checkpoints(runs: number) {
  let walk = 0
  for (const twist of houses)
    for (const practice of openings(twist))
      for (let k = 0; k < runs; k++) {
        const R = dice(++walk)
        let g = start(R(1000), practice, twist)
        // No dull shot tags a symbol, so hand the doors their keys now and then.
        if (k % 2) g = { ...g, tags: [0, 1, 3, 5, 7] }
        while (g.phase !== 'done') {
          yield g
          const open = options(g)
          g = advance(g, open[R(open.length)])
        }
        yield g
      }
}

test('options are exactly the inputs the rules accept, under every twist', () => {
  let seen = 0
  const phases = new Set<string>()
  for (const g of checkpoints(4)) {
    assert.deepEqual(
      options(g).map(word).sort(),
      accepted(g).map(word).sort(),
      `${g.twist?.id ?? 'printed'} ${g.phase} after ${g.actions.length}`,
    )
    phases.add(g.phase)
    seen++
  }
  assert.ok(seen > 1500, 'well over a thousand checkpoints, saw ' + seen)
  assert.deepEqual([...phases].sort(), [
    'chase',
    'diamond',
    'done',
    'doors',
    'dynamite',
    'getaway',
    'gild',
    'gold',
    'quiet',
    'reels',
    'setup',
    'wheel',
  ])
})

test('a twist takes options away and never adds any', () => {
  const by = (id: string) => twists.find((t) => t.id === id)!
  const lanes = (g: Game) => [...new Set(options(g).map((a) => (a.type === 'drop' ? a.lane : -1)))]
  let g = start(7, undefined, by('burned-bridges'))
  assert.equal(options(g).length, 30)
  g = advance(g, { type: 'drop', lane: 2, rail: 1 })
  assert.deepEqual(lanes(g), [0, 1, 3, 4])
  g = start(7, undefined, by('steady-hands'))
  g = advance(g, { type: 'drop', lane: 2, rail: 1, nudge: -1 })
  assert.equal(options(g).length, 10, 'the one nudge is spent')
  g = start(7, undefined, by('short-fuse'))
  for (let i = 0; i < 3; i++) g = advance(g, { type: 'drop', lane: i, rail: 1 })
  assert.equal(g.phase, 'doors')
  const shut = { ...start(7, undefined, by('demolition-night')), phase: 'doors' as const, tags: n(9) }
  assert.deepEqual(
    options(shut).map((a) => a.type === 'choose' && a.mode),
    ['getaway', 'dynamite', 'wheel', 'motherlode'],
  )
})

test('a stroll finishes every heist, and the same dice walk the same way', () => {
  let longest = 0
  for (const twist of houses)
    for (const practice of openings(twist))
      for (let k = 0; k < 20; k++) {
        const g = stroll(start(k, practice, twist), dice(k))
        assert.equal(g.phase, 'done')
        assert.deepEqual(stroll(start(k, practice, twist), dice(k)).actions, g.actions)
        longest = Math.max(longest, g.actions.length)
      }
  // The servers take 64 inputs. A heist that needed more could never be handed in.
  assert.ok(longest > 8 && longest <= 32, 'longest ' + longest)
})

test('dice are whole numbers below the size asked for, and fair enough', () => {
  const R = dice(20261224)
  const counts = [0, 0, 0, 0, 0]
  for (let i = 0; i < 5000; i++) {
    const roll = R(5)
    assert.ok(Number.isInteger(roll) && roll >= 0 && roll < 5)
    counts[roll]++
  }
  for (const count of counts) assert.ok(count > 850 && count < 1150, String(counts))
  assert.notDeepEqual(
    n(8).map(() => dice(1)(1000)),
    n(8).map(() => dice(2)(1000)),
  )
})

test('carries lists every field an input may have, and each input uses nothing else', () => {
  assert.deepEqual(Object.keys(carries).sort(), [...new Set(inputs.map((a) => a.type))].sort())
  const used = new Map<string, Set<string>>()
  const note = (a: Action) => {
    const fields = Object.keys(a).filter((k) => k !== 'type')
    for (const k of fields) assert.ok((carries[a.type] as string[]).includes(k), a.type + ' carries ' + k)
    used.set(a.type, new Set([...(used.get(a.type) ?? []), ...fields]))
  }
  inputs.forEach(note)
  for (const g of checkpoints(3)) options(g).forEach(note)
  // `gold` is legacy input that no player sends any more. Everything else is in use.
  for (const [type, fields] of Object.entries(carries))
    assert.deepEqual(
      [...fields].sort(),
      [...(used.get(type) ?? []), ...(type === 'volley' ? ['gold'] : [])].sort(),
      type,
    )
})
