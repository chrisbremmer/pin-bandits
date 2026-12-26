import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics } from '../src/physics'
import { titles, type Mode } from '../src/rules'
import { levels, nudge, place, rooms } from '../src/games/odds'
import { venues } from '../src/tricks'
import { dice, heists, nudged, ready, room } from '../scripts/blind'

// A file of its own, because every setup shot there is takes a while.
before(initPhysics)

test('what the guide says of a nudge is what comes of every nudge there is', () => {
  assert.deepEqual(nudged(), nudge)
})

test('the odds a door prints are the odds of its room, played again on other boards', () => {
  const R = dice(7),
    rounds = 3000,
    played = new Set<string>()
  for (const venue of venues.keys()) {
    const all = heists(venue)
    for (const mode of Object.keys(titles) as Mode[])
      for (let tags = 0; tags < 10; tags++) {
        const key = place(mode, venue, tags),
          from = ready(all, mode, tags)
        if (played.has(key) || !from.length) continue
        played.add(key)
        const pays = Array.from({ length: rounds }, () => room(mode, from, R))
        const share = (points: number) => pays.filter((n) => n >= points).length / rounds
        for (const [at, paid] of rooms[key].entries()) {
          const level = levels[at],
            // Four standard errors, and one play.
            luck = 4 * Math.sqrt((level * (1 - level)) / rounds) + 1 / rounds,
            words = `${key} pays ${paid} ${level}: ${share(paid)}`
          assert.ok(share(paid) >= level - luck, words)
          assert.ok(share(paid + 1) <= level + luck, words)
        }
      }
  }
  // Every heist that can come to a door has its row, and there is no other row.
  assert.deepEqual([...played].sort(), Object.keys(rooms).sort())
})
