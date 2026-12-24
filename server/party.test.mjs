import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { request } from 'node:http'
import { connect } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { cleanAction, createLobby, limits, shares } from './lobby.mjs'
import { partyServer } from './party.mjs'
import { range } from './site.mjs'
import { initPhysics } from '../src/physics.ts'
import { version } from '../src/challenge.ts'
import { advance, start } from '../src/rules.ts'

await initPhysics()

/** Five inputs that finish a heist without knowing about any other bonus. */
const moves = [
  ...[0, 1, 2, 3].map((lane) => ({ type: 'drop', lane, rail: 1 })),
  { type: 'choose', mode: 'getaway' },
  { type: 'volley', wide: true, rail: 1 },
]
const finish = (seed) => moves.reduce(advance, start(seed))
const points = (g) => g.setup + g.bonus

/** A lobby with a clock the test can wind forward. */
function table(options) {
  let now = 1e12
  const handle = createLobby({ now: () => now, ...options })
  const call = (op, body) => handle({ version, op, ...body })
  const seat = (view) => ({
    id: view.id,
    code: view.code,
    token: view.token,
    ask: (op, body) => call(op, { code: view.code, token: view.token, ...body }),
    run(round, count = moves.length) {
      const { seed } = this.ask('state')
      return this.ask('play', { round, seed, actions: moves.slice(0, count) })
    },
  })
  return {
    call,
    wind: (ms) => (now += ms),
    open: (name, rounds = 1) => seat(call('create', { name, rounds })),
    join: (code, name, viewer) => seat(call('join', { code, name, ...(viewer ? { viewer } : {}) })),
  }
}
const code = (expected) => (error) => {
  assert.equal(error.code, expected, error.message)
  return true
}
const row = (view, who) => view.members.find((m) => m.id === who.id)

async function listen(t, options) {
  const log = []
  const server = await partyServer({ log: (...args) => log.push(args.join(' ')), ...options })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const { port } = server.address()
  const raw = (body, headers = {}, method = 'POST', path = '/api/party') =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          port,
          host: '127.0.0.1',
          method,
          path,
          headers: { 'Content-Type': 'application/json', ...headers },
        },
        (res) => {
          const chunks = []
          res.on('data', (c) => chunks.push(c))
          res.on('end', () => {
            const text = Buffer.concat(chunks).toString()
            let data
            try {
              data = JSON.parse(text)
            } catch {
              /* not every answer is JSON */
            }
            resolve({ status: res.statusCode, headers: res.headers, text, data })
          })
        },
      )
      req.on('error', reject)
      req.end(body)
    })
  const post = async (op, body, headers) =>
    (await raw(JSON.stringify({ version, op, ...body }), headers)).data
  return { server, port, raw, post, log }
}

for (const rounds of [1, 5])
  test('separate HTTP clients exchange ' + rounds + ' verified heist(s)', async (t) => {
    const { post } = await listen(t)
    const a = await post('create', { name: 'Ada', rounds })
    const b = await post('join', { code: a.code, name: 'Bo' })
    const c = await post('join', { code: a.code, name: 'Cy', viewer: true })
    const as = (who, op, body) => post(op, { code: a.code, token: who.token, ...body })
    assert.equal(new Set([a.token, b.token, c.token]).size, 3)
    const visited = []
    let expected = 0
    for (let round = 1; round <= rounds; round++) {
      const { seed, route } = await as(a, 'next', { round: round - 1 })
      assert.equal(route.length, rounds)
      assert.equal(seed % 5, route[round - 1])
      visited.push(seed % 5)
      const g = finish(seed)
      expected += points(g)
      for (const who of [a, b]) {
        await as(who, 'play', { round, seed, actions: moves.slice(0, 4) })
        const live = row(await as(c, 'state'), who)
        assert.deepEqual(live.actions, moves.slice(0, 4).map(cleanAction))
        // Sending a finished log twice settles it once.
        for (let n = 0; n < 2; n++) {
          const after = row(await as(who, 'play', { round, seed, actions: moves }), who)
          assert.equal(after.points, points(g))
          assert.equal(after.scores[round - 1], points(g))
          assert.equal(after.scores.length, round)
        }
        if (who === a) assert.equal((await as(a, 'next', { round })).error, 'Waiting for players to finish.')
      }
      const view = await as(c, 'state')
      assert.equal(view.done, true)
      assert.equal(view.over, round === rounds)
    }
    assert.equal(new Set(visited).size, rounds, 'every round visits another venue')
    const table = await as(c, 'state')
    for (const who of [a, b])
      assert.equal(
        row(table, who).scores.reduce((x, y) => x + y),
        expected,
        'identical inputs tie exactly',
      )
    // A rematch wipes the table and deals new boards.
    const again = await as(a, 'next', { round: rounds })
    assert.equal(again.round, 1)
    assert.equal(again.match, 2)
    assert.deepEqual(row(again, a).scores, [null])
  })

test('a racer cannot see a rival route, bonus or points before finishing', () => {
  const t = table()
  const a = t.open('Ada')
  const b = t.join(a.code, 'Bo')
  const c = t.join(a.code, 'Cy', true)
  a.ask('next', { round: 0 })
  b.run(1, 5)
  const hidden = row(a.ask('state'), b)
  assert.deepEqual(Object.keys(hidden).sort(), [
    'anted',
    'drop',
    'gone',
    'id',
    'name',
    'online',
    'ready',
    'scores',
    'stage',
    'viewer',
    'waiting',
  ])
  assert.equal(hidden.stage, 'bonus')
  assert.equal(hidden.drop, 4)
  assert.deepEqual(hidden.scores, [null])
  assert.ok(!JSON.stringify(a.ask('state')).includes('getaway'))
  assert.equal(row(c.ask('state'), b).actions.length, 5, 'watchers follow live')
  b.run(1)
  // The finished total is the target to beat. The route stays sealed.
  const target = row(a.ask('state'), b)
  assert.equal(target.stage, 'done')
  assert.equal(target.actions, undefined)
  assert.equal(target.phase, undefined)
  assert.equal(typeof target.scores[0], 'number')
  assert.equal(row(b.ask('state'), a).actions.length, 0, 'a finished player may watch')
  a.run(1)
  assert.equal(row(a.ask('state'), b).actions.length, moves.length)
  // The next round seals everything again.
  a.ask('next', { round: 1 })
  b.run(1, 2)
  assert.equal(row(a.ask('state'), b).actions, undefined)
})

test('tokens stay with their owner', () => {
  const t = table()
  const a = t.open('Ada')
  const b = t.join(a.code, 'Bo')
  a.ask('next', { round: 0 })
  for (const op of ['state', 'leave']) {
    const text = JSON.stringify(b.ask(op))
    assert.ok(!text.includes(a.token) && !text.includes(b.token) && !text.includes('token'))
  }
  for (const token of [undefined, null, '', 'x', {}, ['a'], b.token, a.token.slice(1) + 'z'])
    assert.throws(() => t.call('state', { code: a.code, token }), code('removed'))
})

test('only the host starts, removes and reopens', () => {
  const t = table()
  const a = t.open('Ada')
  assert.throws(() => a.ask('next', { round: 0 }), code('players'))
  const b = t.join(a.code, 'Bo')
  for (const [op, body] of [
    ['next', { round: 0 }],
    ['remove', { id: a.id }],
    ['lobby', { rounds: 5 }],
  ])
    assert.throws(() => b.ask(op, body), code('host'))
  assert.throws(() => a.ask('remove', { id: a.id }), code('invalid'))
  assert.throws(() => a.ask('remove', { id: 99 }), code('invalid'))
  a.ask('next', { round: 0 })
  // A second tap on Start belongs to the previous round.
  assert.throws(() => a.ask('next', { round: 0 }), code('stale'))
  assert.throws(() => a.ask('lobby', { rounds: 5 }), code('invalid'))
})

test('an abandoned seat never blocks the room once the host removes it', () => {
  const t = table()
  const a = t.open('Ada', 5)
  const b = t.join(a.code, 'Bo')
  const c = t.join(a.code, 'Cy')
  a.ask('next', { round: 0 })
  for (const who of [a, b, c]) who.run(1)
  a.ask('next', { round: 1 })
  a.run(2)
  b.run(2)
  assert.equal(a.ask('state').done, false)
  assert.equal(a.ask('remove', { id: c.id }).done, true)
  assert.throws(() => c.ask('state'), code('removed'))
  // Earned points stay on the table and the unfinished round stays empty.
  const kept = row(a.ask('state'), c)
  assert.equal(kept.gone, true)
  assert.equal(typeof kept.scores[0], 'number')
  assert.equal(kept.scores[1], null)
  assert.equal(a.ask('next', { round: 2 }).round, 3)
  // They may come back with the same name, and get a chair in the next match.
  const back = t.join(a.code, 'cy')
  assert.equal(row(a.ask('state'), back).viewer, true)
  assert.equal(row(a.ask('state'), back).waiting, true)
  b.ask('leave')
  assert.throws(() => a.ask('next', { round: 3 }), /Waiting/)
  const lobby = a.ask('lobby', { rounds: 1 })
  assert.equal(lobby.round, 0)
  assert.deepEqual(
    lobby.members.map((m) => [m.name, m.viewer]),
    [
      ['Ada', false],
      ['cy', false],
    ],
  )
})

test('a finished score survives the rival leaving a duel', () => {
  const t = table()
  const a = t.open('Ada')
  const b = t.join(a.code, 'Bo')
  a.ask('next', { round: 0 })
  b.run(1)
  b.ask('leave')
  const view = a.run(1)
  assert.equal(view.over, true)
  assert.equal(row(view, b).scores[0], row(view, a).scores[0])
  assert.throws(() => a.ask('next', { round: 1 }), code('players'))
})

test('the host role passes on when they leave or go quiet', () => {
  const t = table()
  const a = t.open('Ada')
  const v = t.join(a.code, 'Vi', true)
  const b = t.join(a.code, 'Bo')
  a.ask('leave')
  assert.equal(b.ask('state').host, b.id, 'players come before watchers')
  t.wind(limits.handover - 1)
  assert.equal(v.ask('state').host, b.id, 'a short silence changes nothing')
  t.wind(2)
  const c = t.join(a.code, 'Cy')
  assert.equal(c.ask('state').host, c.id, 'a waking player outranks a watcher')
  assert.equal(b.ask('state').host, c.id, 'coming back does not take it away again')
  for (const who of [b, c, v]) who.ask('leave')
  assert.throws(() => t.join(a.code, 'Di'), code('room'))
})

test('reconnecting resumes the same seat and log', () => {
  const t = table()
  const a = t.open('Ada')
  const b = t.join(a.code, 'Bo')
  a.ask('next', { round: 0 })
  a.run(1, 3)
  t.wind(60 * 1000)
  assert.equal(row(b.ask('state'), a).online, false)
  const back = t.call('state', { code: a.code, token: a.token })
  assert.equal(row(back, a).online, true)
  assert.equal(row(back, a).actions.length, 3)
  // Late and repeated packets are harmless. A different history is refused.
  assert.equal(row(a.run(1, 1), a).actions.length, 3)
  const { seed } = back
  const other = [{ type: 'drop', lane: 4, rail: -1 }]
  assert.throws(() => a.ask('play', { round: 1, seed, actions: other }), code('diverged'))
  assert.equal(row(a.run(1), a).stage, 'done')
  assert.throws(
    () => a.ask('play', { round: 1, seed, actions: [...moves, { type: 'quiet' }] }),
    code('illegal'),
  )
  assert.throws(() => a.ask('play', { round: 1, seed: seed + 5, actions: moves }), code('stale'))
  assert.throws(() => a.ask('play', { round: 2, seed, actions: moves }), code('stale'))
})

test('invalid moves leave the run untouched', () => {
  const t = table()
  const a = t.open('Ada')
  const b = t.join(a.code, 'Bo')
  const c = t.join(a.code, 'Cy', true)
  a.ask('next', { round: 0 })
  const { seed } = a.ask('state')
  const play = (who, actions) => who.ask('play', { round: 1, seed, actions })
  assert.throws(() => play(c, moves), code('stale'))
  const drop = moves[0]
  for (const bad of [
    null,
    'drop',
    [],
    {},
    { type: 5 },
    { type: 'wheel' },
    { type: 'constructor' },
    { type: 'drop' },
    { ...drop, lane: 9 },
    { ...drop, lane: 1.5 },
    { ...drop, lane: null },
    { ...drop, lane: [1] },
    { ...drop, lane: { valueOf: 1 } },
    { ...drop, rail: 1e9 },
    { ...drop, constructor: 1 },
    { ...drop, 'a b': 1 },
    { ...drop, a: 1, b: 1, c: 1, d: 1 },
    JSON.parse('{"type":"drop","lane":1,"rail":1,"__proto__":1}'),
    { type: 'choose', mode: '<b>' },
  ])
    assert.throws(() => play(a, [drop, bad]), code('illegal'), JSON.stringify(bad))
  assert.throws(() => play(a, Array(limits.actions + 1).fill(drop)), code('illegal'))
  assert.throws(() => play(a, 'drop'), code('illegal'))
  assert.equal(row(a.ask('state'), a).actions.length, 0)
  // Field order does not matter to an honest client.
  play(a, [{ rail: 1, lane: 0, type: 'drop' }])
  assert.equal(row(play(a, moves.slice(0, 2)), a).actions.length, 2)
  assert.equal(b.ask('state').members.length, 3)
})

test('names, codes and unknown fields are checked', () => {
  const t = table()
  const a = t.open('  Ada   L ')
  assert.equal(a.ask('state').members[0].name, 'Ada L')
  for (const name of [
    undefined,
    7,
    '',
    '   ',
    '<script>',
    'a&b',
    "o'x",
    '-',
    'x'.repeat(17),
    '\u202Eabc',
    {},
  ])
    assert.throws(() => t.call('join', { code: a.code, name }), code('name'), String(name))
  assert.throws(() => t.join(a.code, 'ADA L'), code('name'))
  assert.throws(() => t.join(a.code, 'Ａda l'), code('name'), 'full-width letters fold together')
  t.join(a.code, 'Zoë 2')
  t.join(a.code, 'नेहा', true)
  assert.throws(() => t.join('AAAAAAAAAA', 'Bo'), code('room'))
  assert.throws(() => t.call('join', { code: 'constructor', name: 'Bo' }), code('room'))
  assert.throws(() => t.call('create', { name: 'Bo', rounds: 99 }), code('invalid'))
  assert.throws(() => t.call('create', { name: 'Bo', rounds: 1, seed: 4 }), /Unknown field/)
  assert.throws(() => t.call('toString', {}), /Unknown request/)
  assert.throws(() => t.call('hello', { version: 'pb1' }), code('version'))
  for (const emoji of [-1, 5, 1.5, '1']) assert.throws(() => a.ask('react', { emoji }))
})

test('seats, watchers and the member cap', () => {
  const t = table()
  const a = t.open('Ada')
  const b = t.join(a.code, 'Bo')
  const c = t.join(a.code, 'Cy')
  assert.deepEqual(
    [row(c.ask('state'), c).viewer, row(c.ask('state'), c).waiting],
    [true, true],
    'a duel has two chairs',
  )
  b.ask('seat', { viewer: true })
  assert.equal(row(c.ask('seat', { viewer: false }), c).viewer, false)
  a.ask('next', { round: 0 })
  assert.throws(() => c.ask('seat', { viewer: true }), code('invalid'))
  b.ask('seat', { viewer: false })
  assert.equal(row(b.ask('state'), b).viewer, true, 'no chair opens mid-match')
  a.run(1)
  c.run(1)
  // Growing to a tournament seats everybody who asked for a chair.
  assert.equal(a.ask('lobby', { rounds: 5 }).members.filter((m) => !m.viewer).length, 3)
  for (let i = 0; i < limits.members - 3; i++) t.join(a.code, 'P' + i)
  assert.equal(a.ask('state').members.filter((m) => !m.viewer).length, 8)
  assert.throws(() => t.join(a.code, 'Late'), code('full'))
})

test('reactions reach the room once and cannot flood it', () => {
  const t = table()
  const a = t.open('Ada')
  const b = t.join(a.code, 'Bo')
  a.ask('react', { emoji: 2 })
  a.ask('react', { emoji: 3 })
  assert.deepEqual(b.ask('state').emotes, [{ seq: 1, name: 'Ada', emoji: 2 }])
  for (let i = 0; i < 20; i++) {
    t.wind(600)
    b.ask('react', { emoji: 0 })
  }
  assert.equal(a.ask('state').emotes.length, 8)
  assert.equal(a.ask('state').emotes.at(-1).seq, 21)
})

test('rooms expire and the total is bounded', () => {
  const t = table({ maxRooms: 3 })
  const [a] = [t.open('A'), t.open('B'), t.open('C')]
  assert.throws(() => t.open('D'), code('full'))
  t.wind(limits.stale + 1)
  assert.ok(t.open('D'), 'a room everyone left makes way')
  assert.throws(() => a.ask('state'), code('expired'))
  t.wind(limits.idle + 1)
  t.open('E')
  t.open('F')
  const e = t.open('G')
  // Polling keeps a room alive, but not forever.
  for (let i = 0; i < 12; i++) {
    t.wind(60 * 60 * 1000 - 1)
    e.ask('state')
  }
  t.wind(60 * 1000)
  assert.throws(() => e.ask('state'), code('expired'))
})

/** A lobby where everyone has agreed to the ante. */
function staked(ante, names, rounds = 1) {
  const t = table()
  const crew = [t.open(names[0], rounds)]
  for (const name of names.slice(1)) crew.push(t.join(crew[0].code, name))
  crew[0].ask('ante', { ante })
  for (const who of crew.slice(1)) who.ask('ready', { ante, ready: true })
  return { t, crew, begin: () => crew[0].ask('next', { round: 0, ante }) }
}
const paid = (who) => who.ask('state').settled.at(-1)
const sums = (list) => list.map((total, i) => ({ id: i + 1, total }))

test('pots go to the winner, split on ties and pay 70/30 in a full tour', () => {
  const duel = { pot: 1000, starters: 2, tour: false }
  assert.deepEqual(shares(duel, sums([900, 400])), { 1: 1000 })
  assert.deepEqual(shares(duel, sums([400, 400])), { 1: 500, 2: 500 })
  assert.deepEqual(shares(duel, sums([0])), { 1: 1000 }, 'the last racer standing')
  const three = { pot: 100 * 3, starters: 3, tour: true }
  assert.deepEqual(shares(three, sums([9, 5, 1])), { 1: 300 }, 'three racers play for one prize')
  assert.deepEqual(shares({ ...three, pot: 1000 }, sums([5, 5, 5])), { 1: 333, 2: 333, 3: 333 })
  const four = { pot: 2000, starters: 4, tour: true }
  assert.deepEqual(shares(four, sums([1, 9, 5, 3])), { 2: 1400, 3: 600 })
  assert.deepEqual(shares(four, sums([9, 5, 5, 3])), { 1: 1400, 2: 300, 3: 300 })
  assert.deepEqual(shares(four, sums([9, 9, 5, 3])), { 1: 1000, 2: 1000 }, 'a tie on top takes both prizes')
  assert.deepEqual(shares(four, sums([9])), { 1: 2000 }, 'nobody left for second')
  for (let i = 0; i < 300; i++) {
    const starters = 2 + (i % 7)
    const pot = 100 * starters
    const field = sums(Array.from({ length: 1 + ((i * 5) % starters) }, (_, j) => (i * 7 + j * j * 3) % 5))
    const out = Object.values(shares({ pot, starters, tour: i % 2 > 0 }, field)).reduce((a, b) => a + b, 0)
    assert.ok(out <= pot && out > pot - 2 * starters, `${out} of ${pot}`)
  }
})

test('nobody antes without agreeing to that exact amount', () => {
  const t = table()
  const a = t.open('Ada')
  const b = t.join(a.code, 'Bo')
  assert.equal(b.ask('state').ante, 0)
  for (const ante of [undefined, null, -100, 1, 499.5, '500', Infinity, 1e9, [500], {}])
    assert.throws(() => a.ask('ante', { ante }), code('invalid'), String(ante))
  assert.throws(() => b.ask('ante', { ante: 100 }), code('host'))
  a.ask('ante', { ante: 500 })
  const seen = b.ask('state')
  assert.equal(seen.ante, 500)
  assert.equal(row(seen, b).ready, false)
  assert.throws(() => a.ask('next', { round: 0, ante: 500 }), code('ready'))
  assert.equal(row(b.ask('ready', { ante: 500, ready: true }), b).ready, true)
  // Raising the price asks everybody again, and old answers do not count.
  a.ask('ante', { ante: 2500 })
  assert.throws(() => b.ask('ready', { ante: 500, ready: true }), code('ante'))
  assert.throws(() => a.ask('next', { round: 0, ante: 2500 }), code('ready'))
  a.ask('ante', { ante: 500 })
  assert.equal(row(b.ask('state'), b).ready, false, 'going back to the old price still asks')
  b.ask('ready', { ante: 500, ready: true })
  b.ask('ready', { ante: 500, ready: false })
  assert.throws(() => a.ask('next', { round: 0, ante: 500 }), code('ready'))
  b.ask('ready', { ante: 500, ready: true })
  // The host agrees by starting at the price on their own button.
  for (const ante of [undefined, 0, 100]) assert.throws(() => a.ask('next', { round: 0, ante }), code('ante'))
  const v = t.join(a.code, 'Vi', true)
  assert.throws(() => v.ask('ready', { ante: 500, ready: true }), code('invalid'))
  const view = a.ask('next', { round: 0, ante: 500 })
  assert.deepEqual(view.purse, { match: a.code + '.1', ante: 500, pot: 1000, open: true })
  assert.deepEqual(
    view.members.map((m) => m.anted),
    [true, true, false],
  )
  // Locked for the whole match.
  assert.throws(() => a.ask('ante', { ante: 0 }), code('ante'))
  assert.throws(() => b.ask('ready', { ante: 500, ready: false }), code('stale'))
  assert.equal(b.ask('state').purse.ante, 500)
})

test('a duel pays once, survives reconnecting, and a rematch is a new pot', () => {
  const { t, crew, begin } = staked(500, ['Ada', 'Bo'])
  const [a, b] = crew
  const c = t.join(a.code, 'Cy', true)
  begin()
  a.run(1)
  assert.deepEqual(a.ask('state').settled, [])
  assert.equal(row(a.ask('state'), a).payout, undefined)
  const over = b.run(1)
  assert.equal(over.purse.open, false)
  assert.deepEqual([row(over, a).payout, row(over, b).payout], [500, 500], 'identical runs split it')
  const entry = { match: a.code + '.1', ante: 500, payout: 500, refund: false }
  for (const who of crew) for (let i = 0; i < 3; i++) assert.deepEqual(who.ask('state').settled, [entry])
  assert.deepEqual(c.ask('state').settled, [], 'watchers are never owed anything')
  b.run(1)
  assert.equal(b.ask('state').settled.length, 1)
  // Consent does not carry over, and the ante may change between matches.
  assert.throws(() => a.ask('next', { round: 1, ante: 500 }), code('ready'))
  a.ask('ante', { ante: 100 })
  b.ask('ready', { ante: 100, ready: true })
  assert.equal(b.ask('state').purse.pot, 1000, 'the finished pot stays on the table')
  const again = a.ask('next', { round: 1, ante: 100 })
  assert.deepEqual(again.purse, { match: a.code + '.2', ante: 100, pot: 200, open: true })
  // Someone who slept through the reset can still collect.
  assert.deepEqual(b.ask('state').settled, [entry])
})

test('a higher score takes the pot', () => {
  const { crew, begin } = staked(100, ['Ada', 'Bo'])
  const [a, b] = crew
  const { seed } = begin()
  const other = moves.map((m) => (m.rail ? { ...m, rail: -1, ...(m.type === 'drop' ? { lane: 2 } : {}) } : m))
  a.run(1)
  b.ask('play', { round: 1, seed, actions: other })
  const view = a.ask('state')
  const [x, y] = [a, b].map((who) => row(view, who))
  assert.notEqual(x.points, y.points)
  assert.deepEqual([x.payout, y.payout], x.points > y.points ? [200, 0] : [0, 200])
  assert.equal(paid(a).payout + paid(b).payout, 200)
})

test('walking out forfeits the ante and a host cannot remove a rival to win it', () => {
  const { t, crew, begin } = staked(100, ['Ada', 'Bo', 'Cy', 'Di'], 5)
  const [a, b, c, d] = crew
  begin()
  for (const who of [a, b, c]) who.run(1)
  assert.throws(() => a.ask('remove', { id: b.id }), code('pot'))
  assert.throws(() => a.ask('remove', { id: d.id }), code('pot'), 'still here')
  t.wind(limits.online + 1)
  for (const who of [a, b, c]) who.ask('state')
  assert.throws(() => a.ask('remove', { id: b.id }), code('pot'))
  const view = a.ask('remove', { id: d.id })
  assert.equal(view.done, true)
  assert.equal(view.purse.pot, 400, 'a missing racer leaves the ante behind')
  a.ask('next', { round: 1 })
  assert.deepEqual(c.ask('leave').settled, [])
  b.run(2)
  a.run(2)
  assert.equal(a.ask('state').purse.open, true)
  b.ask('leave')
  // Nobody is left to race, so the tour is decided.
  assert.deepEqual(paid(a), { match: a.code + '.1', ante: 100, payout: 400, refund: false })
  a.ask('lobby', { rounds: 5 })
  assert.equal(a.ask('state').settled.length, 1, 'closing the table pays nothing more')
})

test('a match with no result refunds everybody', () => {
  const { crew, begin } = staked(2500, ['Ada', 'Bo', 'Cy'], 5)
  const [a, b, c] = crew
  begin()
  a.run(1)
  assert.throws(() => b.ask('lobby', { rounds: 5 }), code('host'))
  const back = a.ask('lobby', { rounds: 5 })
  assert.equal(back.round, 0)
  assert.equal(back.purse, undefined)
  const refund = { match: a.code + '.1', ante: 2500, payout: 2500, refund: true }
  for (const who of [a, b, c]) assert.deepEqual(who.ask('state').settled, [refund])
  assert.equal(row(b.ask('state'), b).ready, false)

  const last = staked(100, ['Ada', 'Bo'])
  last.begin()
  assert.deepEqual(last.crew[0].ask('leave').settled, [])
  assert.deepEqual(last.crew[1].ask('leave').settled, [
    { match: last.crew[1].code + '.1', ante: 100, payout: 100, refund: true },
  ])
})

test('without an ante nothing about a match changes', () => {
  const t = table()
  const a = t.open('Ada')
  const b = t.join(a.code, 'Bo')
  assert.equal(a.ask('next', { round: 0 }).purse, undefined)
  a.ask('remove', { id: b.id })
  const view = a.run(1)
  assert.equal(view.over, true)
  assert.deepEqual(view.settled, [])
})

test('foreign sites, rebinding names and malformed bodies are refused', async (t) => {
  const { port, raw, log } = await listen(t, { hosts: ['party.example'] })
  const hello = JSON.stringify({ version, op: 'hello' })
  assert.equal((await raw(hello)).status, 200)
  const local = 'http://127.0.0.1:' + port
  assert.equal((await raw(hello, { Origin: local })).status, 200)
  assert.equal((await raw(hello, { Host: 'party.example', Origin: 'https://party.example' })).status, 200)
  assert.equal((await raw(hello, { Host: '192.168.1.20:4174' })).status, 200)
  for (const headers of [
    { Origin: 'https://evil.example' },
    { Origin: 'null' },
    { Origin: 'http://127.0.0.1:1' },
    { 'Sec-Fetch-Site': 'cross-site' },
    { 'Sec-Fetch-Site': 'same-site' },
  ])
    assert.equal((await raw(hello, headers)).status, 403, JSON.stringify(headers))
  for (const Host of ['evil.example', 'evil.example:' + port, 'localhost.evil.example', 'a@b'])
    assert.equal((await raw(hello, { Host })).status, 421, Host)
  assert.equal((await raw(hello, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await raw(undefined, {}, 'GET')).status, 405)
  for (const body of ['', '{', 'null', '[]', '"x"', '5', '{"op":"hello"', '\xff\xfe'])
    assert.ok((await raw(body)).status >= 400, body)
  const polluted = await raw(`{"version":"${version}","op":"hello","__proto__":{"a":1}}`)
  assert.equal(polluted.status, 400)
  const big = await raw(JSON.stringify({ version, op: 'hello', pad: 'x'.repeat(9000) }))
  assert.equal(big.status, 413)
  const streamed = await raw('x'.repeat(9000), { 'Transfer-Encoding': 'chunked' })
  assert.equal(streamed.status, 413)
  assert.equal((await raw(hello)).status, 200, 'still answering')
  assert.deepEqual(log, [])
})

test('a crash inside the rules never leaks its message', async (t) => {
  const broken = await listen(t, {
    clock: ((n) => () => (n++ > 6 ? assert.fail('/secret/path') : 1e12))(0),
  })
  let last
  for (let i = 0; i < 8 && last?.status !== 500; i++)
    last = await broken
      .raw(JSON.stringify({ version, op: 'create', name: 'Ada', rounds: 1 }))
      .catch(() => last)
  assert.equal(last.status, 500)
  assert.ok(!last.text.includes('secret'))
  assert.ok(!broken.log.join().includes('Ada'))
})

test('slow uploads are dropped and eager clients slowed', async (t) => {
  const { port, post } = await listen(t, {
    bodyTimeout: 150,
    requests: { burst: 12, perSecond: 0.01 },
    joins: { burst: 2, perSecond: 0.01 },
  })
  const began = Date.now()
  await new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1', () =>
      socket.write(
        'POST /api/party HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: 50\r\n\r\n{',
      ),
    )
    socket.on('error', () => {})
    socket.on('close', resolve)
  })
  assert.ok(Date.now() - began < 3000)
  const a = await post('create', { name: 'Ada', rounds: 1 })
  assert.ok(a.token)
  assert.ok((await post('create', { name: 'Ada', rounds: 1 })).token)
  assert.equal((await post('create', { name: 'Ada', rounds: 1 })).code, 'busy')
  assert.ok((await post('state', { code: a.code, token: a.token })).code !== 'busy')
  let answer
  for (let i = 0; i < 12; i++) answer = await post('state', { code: a.code, token: a.token })
  assert.equal(answer.code, 'busy')
})

test('serves the build with types, caching, ranges and no way out', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'party-'))
  t.after(() => rm(root, { recursive: true }))
  await mkdir(join(root, 'assets'))
  await writeFile(join(root, 'index.html'), '<!doctype html><title>Vault</title>')
  await writeFile(join(root, '.secret'), 'no')
  await writeFile(join(root, 'assets', 'app-1a2b.js'), 'export const a = 1\n'.repeat(400))
  await writeFile(
    join(root, 'assets', 'song-1a2b.mp3'),
    Buffer.from(Array.from({ length: 100 }, (_, i) => i)),
  )
  const { raw } = await listen(t, { root })
  const get = (path, headers = {}) => raw(undefined, { 'Content-Type': '', ...headers }, 'GET', path)
  const home = await get('/')
  assert.match(home.headers['content-type'], /text\/html/)
  assert.equal(home.headers['cache-control'], 'no-cache')
  assert.match(home.headers['content-security-policy'], /default-src 'self'/)
  assert.equal((await get('/', { 'If-None-Match': home.headers.etag })).status, 304)
  const js = await get('/assets/app-1a2b.js', { 'Accept-Encoding': 'gzip' })
  assert.match(js.headers['content-type'], /text\/javascript/)
  assert.match(js.headers['cache-control'], /immutable/)
  assert.equal(js.headers['content-encoding'], 'gzip')
  const song = '/assets/song-1a2b.mp3'
  assert.equal((await get(song)).headers['accept-ranges'], 'bytes')
  const part = await get(song, { Range: 'bytes=10-19' })
  assert.equal(part.status, 206)
  assert.equal(part.headers['content-type'], 'audio/mpeg')
  assert.equal(part.headers['content-range'], 'bytes 10-19/100')
  assert.equal(part.text.length, 10)
  assert.equal((await get(song, { Range: 'bytes=200-' })).status, 416)
  for (const path of [
    '/../package.json',
    '/..%2fpackage.json',
    '/.secret',
    '/assets',
    '/assets/../.secret',
    '//x',
  ])
    assert.equal((await get(path)).status, 404, path)
  assert.equal((await raw('x', {}, 'PUT', '/index.html')).status, 405)
  assert.deepEqual(range('bytes=-5', 100), { start: 95, end: 99 })
  assert.deepEqual(range('bytes=5-900', 100), { start: 5, end: 99 })
  assert.equal(range('bytes=0-1,4-5', 100), null)
  assert.equal(range('bytes=9-3', 100), false)
})

test('a password keeps everything behind the door', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'party-'))
  t.after(() => rm(root, { recursive: true }))
  await mkdir(join(root, 'assets'))
  await writeFile(join(root, 'index.html'), '<title>Vault</title>')
  await writeFile(join(root, 'assets', 'app-1a2b.js'), 'export const a = 1')
  let now = 1e12
  const { port, raw } = await listen(t, { root, password: 'raccoon & co', clock: () => now })
  const get = (path, headers = {}) => raw(undefined, headers, 'GET', path)
  const origin = 'http://127.0.0.1:' + port
  const knock = (password, headers = {}) =>
    raw(
      new URLSearchParams({ password }).toString(),
      { 'Content-Type': 'application/x-www-form-urlencoded', Origin: origin, ...headers },
      'POST',
      '/',
    )
  const hello = JSON.stringify({ version, op: 'hello' })

  for (const path of ['/', '/index.html', '/assets/app-1a2b.js', '/nothing']) {
    const shut = await get(path)
    assert.equal(shut.status, 401, path)
    assert.ok(!/Vault<|export const/.test(shut.text), path)
    assert.equal(shut.headers['cache-control'], 'no-store')
    assert.equal(shut.headers['x-robots-tag'], 'noindex')
  }
  assert.deepEqual([(await raw(hello)).status, (await raw(hello)).data.code], [401, 'password'])
  assert.equal((await get('/healthz')).text, 'ok')

  for (const wrong of ['', 'raccoon', 'raccoon & co ']) {
    const no = await knock(wrong)
    assert.equal(no.status, 401)
    assert.equal(no.headers['set-cookie'], undefined)
  }
  assert.equal((await knock('raccoon & co', { Origin: 'https://evil.example' })).status, 403)

  const yes = await knock('raccoon & co')
  assert.deepEqual([yes.status, yes.headers.location], [303, '/'])
  const [set] = yes.headers['set-cookie']
  assert.match(set, /HttpOnly; SameSite=Lax$/)
  const Cookie = set.split(';')[0]
  assert.match((await get('/', { Cookie })).text, /Vault/)
  assert.match((await get('/assets/app-1a2b.js', { Cookie })).headers['cache-control'], /^private/)
  assert.equal((await raw(hello, { Cookie })).status, 200)
  const [until, sign] = Cookie.split('=')[1].split('.')
  for (const forged of [`${Number(until) + 1}.${sign}`, `${until}.${'A'.repeat(43)}`, until, ''])
    assert.equal((await get('/', { Cookie: 'pb_door=' + forged })).status, 401, forged)
  const other = await listen(t, { root, password: 'a new password', clock: () => now })
  assert.equal((await other.raw(undefined, { Cookie }, 'GET', '/')).status, 401)
  now += 181 * 24 * 60 * 60 * 1000
  assert.equal((await get('/', { Cookie })).status, 401)
})

test('password guesses run out, for one address and for all of them', async (t) => {
  const { port, raw } = await listen(t, {
    password: 'raccoon & co',
    proxyHeader: 'fly-client-ip',
    tries: { burst: 3, perSecond: 0.001 },
    allTries: { burst: 8, perSecond: 0.001 },
  })
  const guess = async (from, password = 'nope') =>
    (
      await raw(
        'password=' + encodeURIComponent(password),
        {
          'Content-Type': 'application/x-www-form-urlencoded',
          Origin: 'http://127.0.0.1:' + port,
          'Fly-Client-IP': from,
        },
        'POST',
        '/',
      )
    ).status
  for (let i = 0; i < 3; i++) assert.equal(await guess('203.0.113.1'), 401)
  assert.equal(await guess('203.0.113.1', 'raccoon & co'), 429)
  assert.equal(await guess('203.0.113.2', 'raccoon & co'), 303, 'a friend elsewhere is not locked out')
  for (let i = 3; i < 7; i++) assert.equal(await guess('203.0.113.' + i), 401)
  assert.equal(await guess('203.0.113.99'), 429)
})

test('behind a host each player has their own limit, and only a named header is believed', async (t) => {
  const limit = { requests: { burst: 2, perSecond: 0.001 } }
  const hello = JSON.stringify({ version, op: 'hello' })
  const from = (server, ip) => server.raw(hello, { 'Fly-Client-IP': ip }).then((r) => r.status)
  const hosted = await listen(t, { ...limit, proxyHeader: 'fly-client-ip' })
  assert.deepEqual(
    [await from(hosted, '203.0.113.1'), await from(hosted, '203.0.113.1'), await from(hosted, '203.0.113.1')],
    [200, 200, 429],
  )
  assert.equal(await from(hosted, '2001:db8::1'), 200)
  const direct = await listen(t, limit)
  assert.deepEqual(
    [await from(direct, '203.0.113.1'), await from(direct, '203.0.113.2'), await from(direct, '203.0.113.3')],
    [200, 200, 429],
  )
})

test('cookies are marked secure when the host serves HTTPS', async (t) => {
  const { raw } = await listen(t, {
    password: 'raccoon & co',
    proxyHeader: 'fly-client-ip',
    hosts: ['vault.example'],
  })
  const yes = await raw(
    'password=raccoon+%26+co',
    {
      Host: 'vault.example',
      Origin: 'https://vault.example',
      'X-Forwarded-Proto': 'https',
      'Fly-Client-IP': '203.0.113.1',
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    'POST',
    '/',
  )
  assert.equal(yes.status, 303)
  assert.match(yes.headers['set-cookie'][0], /; Secure$/)
})
