import { test } from 'node:test'
import assert from 'node:assert/strict'
import { partyServer } from './party.mjs'
import { version } from '../src/challenge.ts'
import { advance, start } from '../src/rules.ts'

for (const rounds of [1, 5])
  test('independent clients exchange ' + rounds + ' verified heist(s)', async (t) => {
    const s = await partyServer()
    await new Promise((resolve) => s.listen(0, '127.0.0.1', resolve))
    t.after(() => s.close())
    const base = 'http://127.0.0.1:' + s.address().port
    const post = async (op, actor, body = {}) => {
      const response = await fetch(base + '/api/party', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version, op, token: actor.token, code: actor.code, ...body }),
      })
      return response.json()
    }
    const a = await post('create', {}, { name: 'A', rounds })
    const b = await post('join', { code: a.code }, { name: 'B' })
    const c = await post('join', { code: a.code }, { name: 'Viewer', viewer: true })
    assert.ok(a.token && b.token && c.token)
    assert.ok((await post('state', { code: a.code })).error)
    assert.ok((await post('next', b, { round: 0 })).error)
    assert.ok((await post('join', { code: a.code }, { name: '<script>' })).error)
    for (let round = 0; round < rounds; round++) {
      const opened = await post('next', a, { round })
      assert.equal(opened.round, round + 1)
      const { seed } = opened
      assert.equal((await post('state', b)).seed, seed)
      assert.ok((await post('play', c, { seed, actions: [] })).error)
      assert.ok((await post('play', a, { seed, actions: [{ type: 'wheel' }] })).error)
      for (const player of [a, b]) {
        let g = start(seed)
        for (let i = 0; i < 4; i++) g = advance(g, { type: 'drop', lane: i, rail: 1 })
        await post('play', player, { seed, actions: g.actions })
        const watched = await post('state', c)
        const live = watched.members.find((m) => m.id === player.id)
        assert.deepEqual(live.actions, g.actions)
        assert.equal(live.points, g.setup)
        assert.equal(live.token, undefined)
        g = advance(g, { type: 'choose', mode: 'getaway' })
        g = advance(g, { type: 'volley', wide: true, rail: 1 })
        assert.equal(g.phase, 'done')
        for (let n = 0; n < 2; n++) {
          const r = await post('play', player, { seed, actions: g.actions, points: 111111 })
          const m = r.members.find((m) => m.id === player.id)
          assert.equal(m.points, g.setup + g.bonus)
          assert.equal(m.scores.length, round + 1)
        }
        if (player === a) assert.ok((await post('next', a, { round: round + 1 })).error)
      }
      assert.equal((await post('state', c)).done, true)
    }
    await post('react', c, { emoji: 2 })
    assert.equal((await post('state', a)).emotes.at(-1).name, 'Viewer')
    await post('leave', a)
    assert.equal((await post('state', b)).host, b.id)
  })
