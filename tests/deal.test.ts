// Where the Job and the readable drop meet. A vault of the job can be dealt on
// either physics, and whatever is chalked on its glass has to be possible on the
// one it is played on.
import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics, shoot } from '../src/physics'
import { advance, start, type Action, type Game, type Physics } from '../src/rules'
import { gadgets } from '../src/games/kit'
import { allows, nudgesLeft, saves, twistById } from '../src/games/twist'
import { dice, stroll } from '../src/moves'
import * as job from '../src/job'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'

before(initPhysics)

type Drop = Extract<Action, { type: 'drop' }>
const drop = (lane: number, rail = 1, nudge = 0): Drop => ({ type: 'drop', lane, rail, nudge })
const bare = (g: Game) => ({ ...g, paths: g.paths.length })
const cased = reader(table.shots)
const feels = [undefined, 'save'] as const
const kit = gadgets.map((card) => card.id)
/** The printed shots are all in the table. The save has to be simulated. */
const deal = ([seed, stop]: number[], physics?: Physics) =>
  job.deal(seed, 0, stop, seed % job.alarms, kit.slice(0, stop), physics ? shoot : cased, physics)
/** Vaults enough for every location, every contract and every size of kit. */
const vaults: number[][] = []
for (let seed = 0, seen = new Set<string>(); seen.size < 5 + job.contracts.length; seed++)
  for (const [stop, at] of job.tour(seed, 0).entries()) {
    const what = at.contract?.id ?? String(at.venue)
    if (!seen.has(what)) vaults.push([seed, stop])
    seen.add(what)
  }
const paid = (g: Game, action: number) =>
  new Set(g.events.filter((e) => e.action === action).map((e) => e.label))

test('a vault of the job keeps its marks, its kit and its physics through a whole heist', () => {
  for (const at of vaults)
    for (const physics of feels) {
      const v = deal(at, physics)
      const name = [v.seed, v.twist.id, physics].join(' ')
      // Naming no physics is dealing the vault as ever, without so much as a field more.
      assert.equal('physics' in v, !!physics)
      const begun = start(v.seed, undefined, v.twist, v.physics)
      const g = stroll(begun, dice(v.seed))
      for (const h of [begun, g]) assert.deepEqual([h.twist, h.physics], [v.twist, physics], name)
      // Out of a file it is the same vault, and the same inputs play the same heist.
      const kept: job.Vault = JSON.parse(JSON.stringify(v))
      const again = g.actions.reduce(advance, start(kept.seed, undefined, kept.twist, kept.physics))
      assert.deepEqual(bare(again), bare(g), name)
      // A mark is paid for what the ball did on that physics, and for nothing else.
      for (const [step, [symbol, cup]] of v.twist.marks!.entries()) {
        const { lane, rail, nudge } = g.actions[step] as Drop
        const p = shoot(v.seed, step, lane, rail, nudge, physics)
        assert.equal(paid(g, step).has('Marked symbol'), p.hits.includes(symbol), name)
        assert.equal(
          paid(g, step).has('Marked cup'),
          [p, ...p.branches].some((b) => b.cup === cup),
          name,
        )
      }
    }
  assert.throws(() => job.deal(0, 0, 0, 0, [], cased, 'save'), /The save needs real physics/)
})

/** Whether legal shots take both marks of the drop to come, by the ledger's own word. */
function open(g: Game) {
  const taken = new Set<string>()
  for (const nudge of [0, 1, -1])
    for (let lane = 0; lane < 5; lane++)
      for (const rail of [-1, 1]) {
        if (!allows(g, lane, nudge)) continue
        for (const label of paid(advance(g, drop(lane, rail, nudge)), g.step)) taken.add(label)
        if (taken.has('Marked symbol') && taken.has('Marked cup')) return true
      }
  return false
}
/** A vault played with a nudge on every drop that still has one, so each drop
 * is met with the fewest there can be left. Nobody gets past the watchman. */
const reachable = (v: job.Vault, physics?: Physics) => {
  const free = [0, 1, 2, 3, 4].filter((lane) => lane !== v.twist.watch)
  return v.twist.marks!.map((_, step) => {
    let g = start(v.seed, undefined, v.twist, physics)
    while (g.step < step) g = advance(g, drop(free[g.step], 1, Number(nudgesLeft(g) > 0)))
    return open(g)
  })
}

test('every mark can be taken on the physics its vault is dealt for, whatever was played before', () => {
  let lost = 0
  for (const at of vaults) {
    for (const physics of feels) {
      const v = deal(at, physics)
      assert.deepEqual(
        reachable(v, physics),
        [true, true, true, true],
        [v.seed, v.twist.id, physics].join(' '),
      )
    }
    // Marks drawn for today's nudge are often more than two saves can take, so a
    // vault cannot be dealt first and given its physics later.
    if (reachable(deal(at), 'save').includes(false)) lost++
  }
  assert.ok(lost > 2, 'vaults dealt for today’s nudge that the save could not finish: ' + lost)
})

test('a framed cup is worth a save even where every cup pays the same', () => {
  const crew = twistById('wrecking-crew')!
  assert.equal(nudgesLeft(start(5, undefined, crew, 'save')), 0)
  const at = vaults.find(([seed, stop]) => job.tour(seed, 0)[stop].contract?.id === crew.id)!
  const g = start(deal(at, 'save').seed, undefined, deal(at, 'save').twist, 'save')
  assert.equal(nudgesLeft(g), saves)
  // Left alone, some ball comes down beside the frame. Pushed, it is in it.
  const framed = (lane: number, rail: number, way: number) =>
    paid(advance(g, drop(lane, rail, way)), 0).has('Marked cup')
  assert.ok(
    [0, 1, 2, 3, 4].some((lane) =>
      [-1, 1].some((rail) => !framed(lane, rail, 0) && (framed(lane, rail, -1) || framed(lane, rail, 1))),
    ),
  )
})

test('the tip is the best first drop without a nudge, and holds on either physics', () => {
  for (const at of vaults.slice(0, 6)) {
    const v = deal(at, 'save')
    const g = start(v.seed, undefined, v.twist, 'save')
    const { points, ...best } = job.tip(v)
    assert.equal(advance(g, { type: 'drop', ...best }).setup, points)
    for (let lane = 0; lane < 5; lane++)
      for (const rail of [-1, 1])
        if (allows(g, lane, 0))
          assert.ok(advance(g, drop(lane, rail)).setup <= points, v.seed + ' beats its tip')
    // The two part company only where a ball is nudged or saved.
    assert.deepEqual(job.tip({ ...v, physics: undefined }), { ...best, points })
  }
})
