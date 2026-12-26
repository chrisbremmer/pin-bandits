import test from 'node:test'
import assert from 'node:assert/strict'
import * as bank from '../src/bank'
import { cheer } from '../src/cheer'
import { start, type Game } from '../src/rules'
import { supply } from '../src/shot'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'
import { crew, people } from './heists'

// The worked-out shots score like the simulated ones and take no time.
supply(reader(table.shots))
const rides = [100, 500, 5000].flatMap((stake) => [false, true].map((raised) => ({ stake, raised })))
const score = (g: Game) => g.setup + g.bonus
const at = (setup: number, extra: Partial<Game> = {}) => ({ ...start(1), setup, ...extra }) as Game

test('no losing or even heist is ever cheered, and every winning one is', () => {
  const heist = crew(20261225)
  const seen = { lost: 0, won: 0 }
  for (const skill of Object.values(people))
    for (let i = 0; i < 1500; i++) {
      const frames = heist(skill),
        end = frames.at(-1)!
      for (const ride of rides) {
        const cheers = frames.slice(1).map((g, j) => cheer(frames[j], g, ride))
        const { net } = bank.quote({ seed: 0, ...ride }, score(end))
        if (net > 0) {
          seen.won++
          const last = !bank.ahead(ride, score(frames.at(-2)!))
          assert.ok(last || cheers.some((c) => c.show && c.label === 'You’re ahead!'))
          assert.equal(cheers.at(-1)!.plain, false)
          continue
        }
        seen.lost++
        for (const c of cheers) {
          assert.ok(c.plain && !c.show, end.seed + ' cheers at ' + JSON.stringify(ride))
          assert.ok(c.mood === 'tag' || c.mood === 'wince')
        }
        if (net < 0) assert.equal(cheers.at(-1)!.mood, 'wince')
      }
    }
  assert.ok(seen.lost > 500 && seen.won > 500, JSON.stringify(seen))
})

test('the shot that wins a chip gets its moment however small it is', () => {
  for (const ride of rides) {
    const line = bank.winsAt(ride.stake)
    const over = cheer(at(line - 10), at(line), ride)
    assert.deepEqual(over, { show: 1, label: 'You’re ahead!', plain: false, mood: 'cheer' })
    assert.equal(cheer(at(line - 700), at(line), ride).show, 3)
    // Once is enough.
    assert.deepEqual(cheer(at(line), at(line + 20), ride), {
      show: 0,
      label: 'Big haul',
      plain: false,
      mood: 'tag',
    })
    const even = cheer(at(line - 701), at(line - 1), ride)
    assert.deepEqual([even.show, even.plain, even.mood], [0, true, 'tag'])
    // The results page pays a last shot out right away. A big one keeps the name of its bonus.
    const done = { phase: 'done', mode: 'reels' } as const
    assert.equal(cheer(at(line - 10), at(line, done), ride).show, 0)
    const big = cheer(at(line - 300), at(line, done), ride)
    assert.deepEqual([big.show, big.label], [1, 'The Vault Reels'])
  }
})

test('without chips on it a heist is cheered by size', () => {
  const show = (n: number) => cheer(at(0), at(n)).show
  assert.deepEqual([219, 220, 400, 700].map(show), [0, 1, 2, 3])
  const mood = (n: number) => cheer(at(0), at(n)).mood
  assert.deepEqual([0, 20, 100, 400].map(mood), ['wince', 'tag', 'cheer', 'jackpot'])
  assert.equal(cheer(at(0), at(20)).plain, false)
})
