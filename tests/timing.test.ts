import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics } from '../src/physics'
import { decode, replay } from '../src/challenge'

test('30 / 60 / 120 Hz display sampling leaves the same contact and award ledger', async () => {
  await initPhysics()
  const history = replay(decode('#pb2.0.2363akz'))
  const baseline = history.map((s) => s.paths.map((p) => p.hits))
  const ledger = structuredClone(history.at(-1)!.events)
  for (const hz of [30, 60, 120]) {
    const observed = history.map((s) =>
      s.paths.map((p) => {
        let next = 0
        const seen = new Set<number>()
        for (let frame = 0; frame <= p.frames.length + 120 / hz; frame += 120 / hz) {
          while (next < p.contacts.length && p.contacts[next].frame <= frame) {
            const id = p.contacts[next++].pin.id
            if (id >= 0) seen.add(id)
          }
        }
        return [...seen]
      }),
    )
    assert.deepEqual(observed, baseline)
    assert.deepEqual(history.at(-1)!.events, ledger)
  }
})
