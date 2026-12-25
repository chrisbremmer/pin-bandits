import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { houses, lockRules, pictures, type House } from '../src/lock'
import { dice } from '../src/moves'
import { lockOf, shots, type Glass, type Lock } from '../src/odds'
import { supply } from '../src/shot'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'
import { ways } from '../scripts/cast'
import { mean, pencil, planner } from '../scripts/plan'

before(() => supply(reader(table.shots)))

const house = Object.keys(houses) as House[]
/** Locks of every kind, each with a glass that some friends and Mabel have chalked. */
const evenings = () =>
  Array.from({ length: 60 }, (_, k) => {
    const lock = lockOf(300 + k, lockRules(k % pictures.length, house[k % house.length]))
    const R = dice(k)
    const glass: Glass = [[], [], [], []]
    for (let friend = 0; friend <= k % 6; friend++)
      lock.chalk(glass, 2 * (friend % 2), lock.look(2 * (friend % 2), 1 + R(2), R))
    for (const [ball, hers] of lock.ring(glass, 0, R).entries()) glass[ball].push(...hers)
    return { lock, glass, R }
  })
/** What it comes to when every ball goes where `next` says, by what an opened vault is worth. */
function follow(lock: Lock, next: (at: number, ball: number) => number[], worth: (balls: number) => number) {
  const from = (at: number, ball: number): number =>
    (at & lock.whole) === lock.whole
      ? worth(ball)
      : ball === 4
        ? 0
        : mean(next(at, ball).map((shot) => from(lock.after(at, ball, shot), ball + 1)))
  return from(0, 0)
}
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, a + ' is not ' + b)

test('a planner who throws what the plan says opens the vault as often as the plan says', () => {
  const [open, last] = [() => 1, (balls: number) => Number(balls === 4)]
  let [later, less] = [0, 0]
  for (const { lock, glass } of evenings()) {
    const [plain, show] = [planner(lock, glass, open), planner(lock, glass, last)]
    near(follow(lock, plain.next, open), plain.value(0, 0))
    near(follow(lock, show.next, last), show.value(0, 0))
    // Nobody who goes ball by ball does better.
    assert.ok(plain.value(0, 0) >= lock.run(glass, 'careful').open - 1e-6)
    // Whoever saves it for the last ball opens it with that one more often, and all in all less.
    later += follow(lock, show.next, last) - follow(lock, plain.next, last)
    less += follow(lock, plain.next, open) - follow(lock, show.next, open)
  }
  assert.ok(later > 0 && less > 0, later + ', ' + less)
})

test('a pencilled plan can be thrown as it stands, and every ball of it lights something', () => {
  let [ways, found] = [0, 0]
  for (const { lock, glass, R } of evenings()) {
    for (const from of [0, 2]) {
      // None of the balls is gone yet, or two are.
      const begun = from ? lock.look(0, 1, R).reduce((at, shot, ball) => lock.after(at, ball, shot), 0) : 0
      const { plan, end } = pencil(lock, glass, begun, from)
      let at = begun
      for (const [ball, shot] of plan.entries()) {
        if (shot === undefined) continue
        assert.ok(ball >= from && glass[ball].includes(shot) && lock.free(at)[shot])
        assert.ok(lock.lights[ball][shot] & ~at)
        at = lock.after(at, ball, shot)
      }
      assert.equal(at, end)
      if (from) continue
      // It finds most of the certain ways in, and never one that is not there.
      const opens = (end & lock.whole) === lock.whole
      if (opens) assert.ok(lock.sure(glass))
      if (lock.sure(glass)) ways++
      if (opens) found++
    }
  }
  assert.ok(ways > 20 && found > 0.8 * ways, found + ' of ' + ways)
})

test('no stand-in knows what a shot does before somebody has thrown it', () => {
  let traded = 0
  for (const { lock, glass, R } of evenings()) {
    const friend = glass.map((lines) => lines.slice(0, 1))
    let at = 0
    for (const [ball, lights] of lock.lights.entries()) {
      const next = () => Object.values(ways).map((way) => way({ lock, glass, friend, at, ball }))
      const before = next()
      // What a nudge left does and what one right does trade places, wherever nobody has seen
      // either. That is as likely a night as this one, so everybody plays it the same way.
      for (const [shot, { nudge }] of shots.entries())
        if (nudge > 0 && ![shot, shot + 1].some((s) => glass[ball].includes(s))) {
          if (lights[shot] !== lights[shot + 1]) traded++
          ;[lights[shot], lights[shot + 1]] = [lights[shot + 1], lights[shot]]
        }
      assert.deepEqual(next(), before)
      const thrown = before[R(before.length)]
      at = lock.after(at, ball, thrown[R(thrown.length)])
    }
  }
  assert.ok(traded > 100, String(traded))
})
