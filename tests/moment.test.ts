import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { missing, openDoors } from '../src/games/twist'
import { getawayHere } from '../src/games/jobodds'
import { covered, golden, headed, stands } from '../src/moment'
import * as job from '../src/job'
import { reader } from '../worker/shots'

// The end of a vault: how long the table stays in sight, what it is headed and whether gold flies.
const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
before(initPhysics)

/** Vaults of one's own, played by somebody who keeps to one chute and throws one way after it. */
function* nights(count: number): Generator<{ v: job.Vault; steps: Game[] }> {
  for (let seed = 1; seed <= count; seed++) {
    const v = job.vault(job.open(seed, seed % 3), cased),
      ball: Action = { type: 'drop', lane: seed % 5, rail: seed % 2 ? 1 : -1 }
    const way: Action[] = [
      ball,
      ball,
      ball,
      ball,
      { type: 'choose', mode: 'getaway' },
      ...(seed % 2
        ? [{ type: 'volley', wide: true, rail: 1 } as Action]
        : [{ type: 'quiet' } as Action, ball, ball, ball]),
    ]
    const steps = [start(v.seed, undefined, v.twist)]
    for (const a of way) steps.push(advance(steps.at(-1)!, a))
    yield { v, steps }
  }
}

test('a sum that a card follows is left in sight for two and a half seconds, and any other for no longer than before', () => {
  for (const phase of ['doors', 'done']) {
    assert.ok(covered(phase))
    assert.equal(stands(phase, false), 2500)
    assert.ok(stands(phase, true) < stands(phase, false), 'shorter without motion')
  }
  for (const phase of ['setup', 'quiet', 'dynamite', 'reels', 'gold']) {
    assert.ok(!covered(phase))
    assert.deepEqual([stands(phase, false), stands(phase, true)], [1500, 1000])
  }
})

test('no ball and no throw that ends a vault short of its sum throws gold', () => {
  let [short, made] = [0, 0]
  for (const { v, steps } of nights(36))
    for (const [i, g] of steps.entries()) {
      if (!i) continue
      // What the cabinet asks: whether the vault was short as this input was made. The one that
      // makes the sum has a moment of its own.
      const was = job.sure(steps[i - 1]) < v.target,
        is = job.sure(g) < v.target
      if (!covered(g.phase)) assert.ok(golden(was, g.phase), 'a ball on the way')
      else if (is) short += Number(!golden(was, g.phase))
      else if (!was) made += Number(golden(was, g.phase))
      if (covered(g.phase) && is) assert.ok(!golden(was, g.phase), 'the end of a vault that is short')
    }
  assert.ok(short > 20 && made > 2, `${short} short and ${made} made`)
})

test('a vault is headed open once its sum is made, and until then by the ways out that are left', () => {
  const seen = new Set<string>()
  for (const { v, steps } of nights(60)) {
    const g = steps.find((g) => g.phase === 'doors')!,
      ways = openDoors(g).filter((m) => m !== 'getaway' || getawayHere(g, cased).chance(missing(g)) > 0),
      says = headed(v.target - g.setup, ways.length)
    seen.add(says)
    assert.equal(says === 'Vault open', g.setup >= v.target, v.seed + '')
    if (g.setup < v.target) assert.equal(says === 'Out of reach', !ways.length, v.seed + '')
  }
  assert.deepEqual([...seen].sort(), ['One way out', 'Out of reach', 'Two ways out', 'Vault open'])
})
