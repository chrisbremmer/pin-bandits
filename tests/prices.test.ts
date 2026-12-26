import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics } from '../src/physics'
import { advance, helpText, start, type Action, type Game } from '../src/rules'
import { getaways } from '../src/games/help'
import { twistById } from '../src/games/twist'
import { drive, styles } from '../src/games/chase'
import { getaway } from '../src/job'

before(initPhysics)

/** The first number of a row of a price list. */
const first = (help: { lines: [string, string][] }, row: string) =>
  Number(/\d+/.exec(help.lines.find(([name]) => name === row)![1])![0])

test('the price list of a job has what its Getaway pays, and the ordinary one is as it was', () => {
  assert.deepEqual(getaways(), {
    getaway: helpText.getaway,
    quiet: helpText.quiet,
    chase: helpText.chase,
  })
  assert.deepEqual(
    helpText.getaway.lines.map(([, pay]) => pay),
    ['50', '20', '+100'],
  )
  // Half of every price, and not of a risk, a turbo or a length of the car.
  const job = getaways(getaway)
  assert.deepEqual(
    job.getaway.lines.map(([, pay]) => pay),
    ['25', '10', '+50'],
  )
  assert.deepEqual(
    job.quiet.lines.map(([, pay]) => pay),
    ['25', '10', '+50'],
  )
  for (const [i, [name, pay]] of job.chase.lines.entries()) {
    const printed = helpText.chase.lines[i][1]
    if (['Turbo', 'First district'].includes(name)) assert.equal(pay, printed)
    else
      assert.equal(
        pay,
        printed.replace(/\d+/, (points) => String(Number(points) / 2)),
        name,
      )
  }
})

test('what the list says of the roads is what the rules pay for them', () => {
  const tonight = { ...twistById('steady-hands')!, getaway }
  const list = getaways(getaway).chase
  const base = { cruise: 'Easy road', squeeze: 'Tight road', stunt: 'Stunt road' }
  const seen = new Set<string>()
  for (let seed = 1; seen.size < 3 && seed < 200; seed++) {
    let g: Game = start(seed, undefined, tonight)
    const way: Action[] = [
      ...Array.from({ length: 4 }, (): Action => ({ type: 'drop', lane: 2, rail: 1 })),
      { type: 'choose', mode: 'getaway' },
      { type: 'chase' },
    ]
    for (const a of way) g = advance(g, a)
    for (const lane of [0, 1, 2]) {
      const leg = drive(seed, g.chase, lane)
      if (leg.crash) continue
      // A road on its home ground pays its district's extra as well, and that has a row of its own.
      const extra = leg.points - styles[leg.road.style].points
      const paid = advance(g, { type: 'steer', lane }).bonus
      assert.equal(paid, first(list, base[leg.road.style]) + (extra * getaway) / 100, 'seed ' + seed)
      seen.add(leg.road.style)
    }
  }
  assert.equal(seen.size, 3)
})
