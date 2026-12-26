import test from 'node:test'
import assert from 'node:assert/strict'
import * as bank from '../src/bank'
import { decode } from '../src/challenge'
import { initPhysics } from '../src/physics'
import { advance, start, type Action } from '../src/rules'
import { boards, pack, runs, unpack, type Run, type Save } from '../src/save'
import { allModes, loadWardrobe, outfits, saveable, trails, wardrobeHealth } from '../src/wardrobe'

await initPhysics()
const day = '2026-12-25'
const lanes = (n: number): Action[] =>
  Array.from({ length: n }, (_, i) => ({ type: 'drop', lane: i % 5, rail: i % 2 ? 1 : -1, nudge: 1 }))
const got = (text: string) => {
  const x = unpack(text)
  assert.ok(typeof x !== 'string', String(x))
  return x as Save
}
const refused = (text: string) => typeof unpack(text) === 'string'

/** What a player has today: some looks, some outfits and a heist on the table. */
function ordinary() {
  const b: bank.Bank = {
    ...bank.opening(),
    chips: 12400,
    peak: 18250,
    stake: 500,
    heists: 41,
    won: 17,
    best: 7.35,
    biggest: 3175,
    meter: 2,
    crates: 1,
    owned: ['ball-chrome', 'finish-brass', 'ball-brass', 'ball-eight', 'finish-jade', 'finish-ruby'],
    ball: 'ball-eight',
    finish: 'finish-jade',
    daily: { day: '2026-12-24', rung: 9 },
    seen: [5, 0, 0xffffffff, 77],
    antes: { 'match-abc': 'paid', 'match-def': 40 },
  }
  bank.buyIn(b, 123456789)
  bank.raise(b)
  const wardrobe = loadWardrobe(
    JSON.stringify({
      v: 1,
      outfit: 'pirate',
      trail: 'ember',
      stats: {
        heists: 41,
        haul: 31234,
        best: 1893,
        tags: 8,
        wins: 2,
        venues: [9, 0, 8, 7, 17],
        modes: ['wheel'],
      },
      seen: ['1abc2def', '9zz'],
    }),
  )
  const run: Run = { version: 'pb3', seed: 123456789, actions: lanes(4) }
  return { bank: b, wardrobe, run }
}
function richest() {
  const max = Number.MAX_SAFE_INTEGER,
    full = 1e9
  const b = bank.load(
    JSON.stringify({
      ...bank.opening(),
      chips: max,
      peak: max,
      stake: 1000000,
      heists: max,
      won: max,
      best: 999.99,
      biggest: max,
      meter: 2,
      crates: 9999,
      owned: bank.wares.map((w) => w.id),
      ball: 'ball-diamond',
      finish: 'finish-midas',
      daily: { day: '9999-12-31', rung: max },
      seen: Array.from({ length: 400 }, (_, i) => 0xffffffff - i),
      ride: { seed: 0xffffffff, stake: 1000000, raised: true },
    }),
  )
  const wardrobe = loadWardrobe(
    JSON.stringify({
      v: 1,
      outfit: 'imp',
      trail: 'gold',
      stats: {
        heists: full,
        haul: full,
        best: full,
        tags: 9,
        wins: full,
        venues: Array(5).fill(full),
        modes: allModes,
      },
      seen: Array.from({ length: 200 }, (_, i) => 'zzzzzzzzzzz' + (100 + i)),
    }),
  )
  const actions = [...lanes(4), ...lanes(24)]
  return { bank: b, wardrobe, run: { version: 'pb3', seed: 0xffffffff, actions } }
}
/** What must come back: everything but antes, with the lists cut to the newest. */
const kept = (x: ReturnType<typeof ordinary>) => ({
  day,
  bank: { ...x.bank, antes: {}, seen: x.bank.seen.slice(-boards) },
  wardrobe: { ...x.wardrobe, seen: x.wardrobe.seen.slice(-runs) },
  run: x.run,
})

test('an ordinary save comes back field by field', () => {
  const x = ordinary()
  assert.deepEqual(got(pack(x, day)), kept(x))
  assert.equal(
    pack(x, day).split('\n')[0],
    'Pin Bandits save, 11,400 chips, 25 December 2026',
    'the first line says what it is',
  )
})

test('an empty save comes back', () => {
  const x = { bank: bank.opening(), wardrobe: loadWardrobe('') }
  assert.deepEqual(got(pack(x, day)), { day, ...x, run: undefined })
})

test('60 million chips, every look and full lists come back', () => {
  const x = richest()
  x.bank.chips = 60_000_000
  assert.deepEqual(got(pack(x, day)), kept(x))
})

test('the richest save fits one Discord message with room to spare', () => {
  const text = pack(richest(), '2026-09-30')
  assert.ok(text.length < 1900, 'length ' + text.length)
})

test('the heist on the table stands where it stood', () => {
  const g = decode('#pb3.0.2363akz')
  const x = { ...ordinary(), run: { version: 'pb3', seed: g.seed, actions: g.actions.slice(0, 5) } }
  x.bank.ride = { seed: g.seed, stake: 500, raised: false }
  const back = got(pack(x, day))
  const play = (r: Run) => r.actions.reduce(advance, start(r.seed))
  assert.deepEqual(play(back.run!), play(x.run))
  // A log of some other heist is not this one.
  assert.equal(got(pack({ ...x, run: { ...x.run, seed: 9 } }, day)).run, undefined)
})

test('every action a heist can hold survives', () => {
  const actions: Action[] = [
    ...lanes(5),
    { type: 'drop', lane: 0, rail: 1 },
    { type: 'drop', lane: 4, rail: -1, nudge: -1 },
    ...allModes.map((mode) => ({ type: 'choose', mode }) as const),
    { type: 'quiet' },
    { type: 'chase' },
    { type: 'steer', lane: 2 },
    { type: 'volley', wide: true, rail: -1 },
    { type: 'spin' },
    { type: 'spin', hold: 4 },
    { type: 'pick', index: 8 },
    { type: 'tunnel', room: 2 },
    { type: 'upgrade', tool: 3 },
    { type: 'respin' },
    { type: 'wheel' },
    { type: 'gild', cup: 6 },
  ]
  const x = ordinary()
  assert.deepEqual(got(pack({ ...x, run: { ...x.run, actions } }, day)).run!.actions, actions)
})

const code = pack(ordinary(), day).split('\n')[1]

test('every single changed character is refused', () => {
  const others = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-é '
  for (let i = 0; i < code.length; i++)
    for (const c of others)
      if (c !== code[i]) assert.ok(refused(code.slice(0, i) + c + code.slice(i + 1)), i + c)
})

test('every cut, a missing character and a swap are refused', () => {
  for (let i = 0; i < code.length; i++) {
    assert.ok(refused(code.slice(0, i)), 'end cut at ' + i)
    assert.ok(refused(code.slice(0, i) + ' and that was it, see you'), 'words after a cut at ' + i)
    if (i) assert.ok(refused(code.slice(i)), 'start cut at ' + i)
    assert.ok(refused(code.slice(0, i) + code.slice(i + 1)), 'without ' + i)
    if (i && code[i] !== code[i - 1])
      assert.ok(refused(code.slice(0, i - 1) + code[i] + code[i - 1] + code.slice(i + 1)), 'swap at ' + i)
  }
  assert.match(String(unpack(code.slice(0, -4))), /missing or changed/)
  assert.match(String(unpack('')), /no Pin Bandits save/)
})

test('a code survives chats, mail and quotes', () => {
  const whole = kept(ordinary())
  const wrapped = code.replace(/(.{40})/g, '$1\r\n> ')
  for (const text of [
    pack(ordinary(), day),
    'here is my save: ' + code + ' thanks and see you!',
    '"' + code + '"',
    '“' + code + '”',
    '‘' + code + '’.',
    'Fwd:\n> ' + wrapped + '\n\nSent from my phone',
    code.split('').join(' '),
    // A damaged one above a good one.
    code.slice(0, 50) + '\n' + code,
  ])
    assert.deepEqual(got(text), whole)
  assert.match(code, /^[0-9A-Za-z]+$/)
})

test('a later version is refused by name', () => {
  // Written down whole: the shape around the body must never change.
  assert.equal(
    unpack('PBSAVE0033Jw1jH12Z'),
    'This save is from a newer version of the game. Reload the page and try again.',
  )
})
test('nothing about other people is inside', () => {
  const x = ordinary() as ReturnType<typeof ordinary> & Record<string, unknown>
  Object.assign(x, { name: 'Ada', friends: ['Bo'] })
  Object.assign(x.bank, { 'pb-name': 'Ada', seat: 'ABCDE23456' })
  const back = JSON.stringify(got(pack(x, day)))
  for (const word of ['Ada', 'Bo"', 'name', 'friends', 'seat', 'ABCDE23456', 'match-abc', 'match-def'])
    assert.ok(!back.includes(word), word)
  assert.deepEqual(got(pack(x, day)).bank.antes, {})
})

test('the lists a code points into only ever grow at the end', () => {
  const ids = (all: { id: string }[]) => all.map((x) => x.id).join(' ')
  assert.ok(
    ids(bank.wares).startsWith(
      'ball-chrome ball-brass ball-marble ball-eight ball-bomb ball-eye ball-moon ball-diamond ' +
        'finish-brass finish-copper finish-silver finish-jade finish-gunmetal finish-ruby finish-midas',
    ),
  )
  assert.ok(ids(outfits).startsWith('overalls showman pirate astronaut imp'))
  assert.ok(ids(trails).startsWith('chrome bubbles ember neon confetti stardust gold'))
  assert.ok(allModes.join(' ').startsWith('getaway reels dynamite diamond wheel motherlode'))
  assert.ok(
    bank.stakes.join(' ').startsWith('50 100 250 500 1000 2500 5000 10000 25000 50000 100000 250000 1000000'),
  )
})

test('a stored text is empty, readable, broken or newer', () => {
  const good = bank.dump({ ...bank.opening(), chips: 60_000_000 })
  assert.equal(bank.health(good), 'ok')
  for (const none of [undefined, null, '']) assert.equal(bank.health(none), 'empty')
  for (const bad of [
    good.slice(0, -10),
    'null',
    '7',
    '[]',
    '{}',
    '{"v":1}',
    '{"v":1,"chips":1.5}',
    '{"v":1,"chips":-5}',
    '{"v":1,"chips":"900"}',
    '{"chips":900}',
  ])
    assert.equal(bank.health(bad), 'broken', bad)
  for (const next of ['{"v":2,"chips":5}', '{"v":3,"money":{}}']) assert.equal(bank.health(next), 'newer')

  const rack = saveable(loadWardrobe(''))
  assert.equal(wardrobeHealth(rack), 'ok')
  assert.equal(wardrobeHealth(''), 'empty')
  for (const bad of [rack.slice(0, -3), '[]', '{}', 'null']) assert.equal(wardrobeHealth(bad), 'broken', bad)
  assert.equal(wardrobeHealth('{"v":2,"stats":{}}'), 'newer')
})
