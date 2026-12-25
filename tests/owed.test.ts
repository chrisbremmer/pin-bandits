import { readFileSync } from 'node:fs'
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { advance, Illegal, start, type Action, type Game, type Mode, type Phase } from '../src/rules'
import { unlocked } from '../src/games/setup'
import {
  byHand,
  checkTwist,
  missing,
  openDoors,
  twistById,
  twists,
  waiting,
  type Twist,
} from '../src/games/twist'
import { dice, options, stroll } from '../src/moves'
import * as job from '../src/job'
import { supply } from '../src/shot'
import { reader } from '../worker/shots'
import { rigged, type Fake } from './support'

// The rule of a vault that holds what somebody is owed: whoever is short after the last ball
// throws or picks a safe for the rest. No wheel, no reel and no gem decides who is paid.

const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
before(() => supply(cased))
const twist = (extra: Partial<Twist> = {}): Twist => ({
  id: 'test',
  name: 'Test Twist',
  blurb: 'A rule for the tests.',
  ...extra,
})
const drop = (lane: number, rail = 1): Action => ({ type: 'drop', lane, rail })
const choose = (mode: Mode): Action => ({ type: 'choose', mode })
const illegal = (g: Game, a: Action) => assert.throws(() => advance(g, a), Illegal)
/** Four balls made to order: every one of these symbols, and a worthless cup each time. */
function lighting(hits: number[], rules: Twist | null) {
  const g = rigged(
    (step): Fake => ({ cup: 3, hits: step ? [] : hits }),
    () => [0, 1, 2, 3].map((lane) => drop(lane)).reduce(advance, start(7, undefined, rules)),
  )
  // Whatever is thrown behind a door comes off the table again.
  supply(cased)
  return g
}
const every = Array.from({ length: 512 }, (_, mask) =>
  [0, 1, 2, 3, 4, 5, 6, 7, 8].filter((id) => (mask >> id) & 1),
)

test('a sum that is owed is checked like every other house rule', () => {
  assert.deepEqual(checkTwist(twist({ owed: 1150 })), twist({ owed: 1150 }))
  assert.equal(Object.keys(checkTwist({ owed: 600, kit: ['side-step'], ...twist() })).at(-1), 'owed')
  for (const owed of [0, -50, 1.5, 100001, '600', [600], null, NaN, true])
    assert.throws(() => checkTwist(twist({ owed: owed as number })), /Invalid twist: owed/)
  // Nothing is counted there, so there is no sum to make.
  assert.throws(() => checkTwist(twist({ owed: 600, look: 0 })), /Invalid twist/)
  assert.throws(() => checkTwist(twist({ owed: 600, job: { kind: 'picture', want: [0] } })), /Invalid twist/)
  // It is the Job's alone.
  for (const t of twists) assert.ok(!('owed' in t), t.id)
})

test('whoever is short finds the Getaway and, with three bolts lit, Dynamite. Whoever has made it finds every door', () => {
  for (const shut of [undefined, twistById('demolition-night')!.shut])
    for (const tags of every) {
      const lit = unlocked(tags).filter((m) => !shut?.includes(m))
      const at = (setup: number) => ({ tags, setup, twist: twist({ owed: 600, ...(shut && { shut }) }) })
      const bolts = [6, 7, 8].every((id) => tags.includes(id))
      for (const setup of [0, 310, 599]) {
        assert.equal(missing(at(setup)), 600 - setup)
        assert.deepEqual(openDoors(at(setup)), bolts ? ['getaway', 'dynamite'] : ['getaway'])
        // The rest of what is lit is not gone. It waits.
        assert.deepEqual([...openDoors(at(setup)), ...waiting(at(setup))].sort(), [...lit].sort())
      }
      for (const setup of [600, 601, 4000]) {
        assert.equal(missing(at(setup)), 0)
        assert.deepEqual([openDoors(at(setup)), waiting(at(setup))], [lit, []])
      }
      // Without a sum to make, the doors are those of the printed game.
      for (const rules of [null, twist(shut && { shut })]) {
        const plain = { tags, setup: 0, twist: rules }
        assert.deepEqual([openDoors(plain), waiting(plain)], [rules ? lit : unlocked(tags), []])
      }
    }
})

test('the rules turn every other door down, point for point, and no move is on offer that they refuse', () => {
  const all = [0, 1, 2, 3, 4, 5, 6, 7, 8]
  const paid = lighting(all, twist()).setup
  for (const [owed, ways] of [
    [paid + 1, byHand],
    [paid, unlocked(all)],
    [undefined, unlocked(all)],
  ] as const) {
    const g = lighting(all, twist(owed ? { owed } : {}))
    assert.deepEqual([g.phase, g.setup], ['doors', paid])
    assert.deepEqual(
      options(g).map((a) => a.type === 'choose' && a.mode),
      [...ways],
    )
    for (const mode of unlocked(all))
      if (ways.includes(mode)) assert.equal(advance(g, choose(mode)).mode, mode)
      else illegal(g, choose(mode))
  }
  // Two bolts are not three, however much else is lit.
  illegal(lighting([0, 1, 2, 3, 4, 5, 6, 7], twist({ owed: 5000 })), choose('dynamite'))
})

test('nothing on the way to a missing sum is a machine, whatever is chosen on that way', () => {
  const g = lighting([0, 1, 2, 3, 4, 5, 6, 7, 8], twist({ owed: 5000, getaway: job.getaway }))
  const seen = new Set<Phase>()
  for (let i = 0; i < 3000; i++) {
    const R = dice(i)
    let at = g
    while (at.phase !== 'done') {
      const open = options(at)
      at = advance(at, open[R(open.length)])
      seen.add(at.phase)
      assert.ok(at.mode && byHand.includes(at.mode))
    }
  }
  assert.deepEqual([...seen].sort(), ['chase', 'done', 'dynamite', 'getaway', 'quiet'])
})

test('once the sum is made, no door and nothing behind one can take it away again', () => {
  const all = [0, 1, 2, 3, 4, 5, 6, 7, 8]
  const g = lighting(all, twist({ owed: 100, getaway: job.getaway }))
  assert.ok(!missing(g))
  for (const mode of openDoors(g))
    for (let i = 0; i < 200; i++) {
      const end = stroll(advance(g, choose(mode)), dice(i))
      assert.ok(end.setup === g.setup && end.bonus >= 0 && end.events.every((e) => e.points > 0))
    }
})

/** The first job of a scale whose opening vault, played down these chutes, is like this at its doors. */
function first(tier: number, like: (g: Game, v: job.Vault) => boolean) {
  for (let seed = 1; ; seed++) {
    const v = job.vault(job.open(seed, tier), cased),
      actions = [4, 0, 3, 1].map((lane) => drop(lane)),
      g = actions.reduce(advance, start(v.seed, undefined, v.twist))
    if (like(g, v)) return { seed, v, g, actions }
  }
}
const short = (g: Game, v: job.Vault) => g.setup < v.target

test('every vault of a job says what it is owed, on every scale and however often it is dealt', () => {
  for (const tier of job.scales.keys())
    for (const seed of [3, 77, 20261225])
      for (const [stop, { target }] of job.tour(seed, tier).entries())
        for (let attempt = 0; attempt < job.alarms; attempt++) {
          const v = job.deal(seed, tier, stop, attempt, stop ? ['side-step'] : [], cased)
          assert.deepEqual([v.target, v.twist.owed], [target, target])
        }
})

test('a job that opens a machine for a missing sum is refused, played, replayed or parked', () => {
  for (const mode of ['wheel', 'reels', 'diamond', 'motherlode'] as const) {
    const { seed, g, v, actions } = first(1, (g, v) => short(g, v) && unlocked(g.tags).includes(mode))
    const s = job.act(job.open(seed, 1), actions, cased),
      cheat = [...actions, choose(mode)]
    // The same four balls open that door on a heist that owes nobody anything.
    assert.equal(actions.concat(choose(mode)).reduce(advance, start(v.seed)).mode, mode)
    assert.ok(waiting(g).includes(mode))
    assert.throws(() => job.act(s, cheat, cased), Illegal)
    assert.throws(() => job.replay(seed, 1, cheat, cased), Illegal)
    const parked = { ...s, inputs: cheat, actions: cheat }
    assert.deepEqual(job.restore(JSON.parse(JSON.stringify(s)), cased), s)
    assert.equal(job.restore(JSON.parse(JSON.stringify(parked)), cased), undefined)
    // And the way that is open is as good played as replayed or parked.
    const on = job.act(s, [...actions, choose('getaway')], cased)
    assert.deepEqual(job.replay(seed, 1, on.inputs, cased), on)
    assert.deepEqual(job.restore(JSON.parse(JSON.stringify(on)), cased), on)
  }
})

test('three bolts are a second way to a missing sum, and a safe can make it', () => {
  // Found by looking: the first job where a safe of the front hall is enough.
  const { seed, g, v, actions } = first(1, (g, v) => {
    if (!short(g, v) || !openDoors(g).includes('dynamite')) return false
    const hall = [0, 4, 8].map((index): Action => ({ type: 'pick', index }))
    return !missing({ twist: v.twist, setup: job.sure([choose('dynamite'), ...hall].reduce(advance, g)) })
  })
  assert.deepEqual(openDoors(g), ['getaway', 'dynamite'])
  let s = job.act(job.open(seed, 1), [...actions, choose('dynamite')], cased)
  assert.throws(() => job.go(s, cased), /The target still stands/)
  for (const index of [0, 4, 8]) s = job.act(s, [...s.actions, { type: 'pick', index }], cased)
  assert.equal(s.state, 'vault')
  assert.equal(job.go(s, cased).state, 'offer')
})
