import test from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics } from '../src/physics'
import { nudge } from '../src/games/odds'
import { nudged } from '../scripts/blind'

// A file of its own, because every setup shot there is takes a while.
test('what the guide says of a nudge is what comes of every nudge there is', async () => {
  await initPhysics()
  assert.deepEqual(nudged(), nudge)
})
