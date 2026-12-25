import { test } from 'node:test'
import assert from 'node:assert/strict'
import { demo, goodSecret } from './demo.mjs'
import { createLeague, vault } from './league.mjs'
import { crack, look } from '../scripts/cast.ts'
import { version } from '../src/challenge.ts'
import { dice } from '../src/moves.ts'
import { alias } from '../src/names.ts'
import { initPhysics } from '../src/physics.ts'

await initPhysics()

const minute = 60 * 1000
const [day, next] = ['2026-12-24', '2026-12-25']
/** A demo on a record in memory, with a clock the test can turn. It is nine in the
 * morning unless the test says otherwise. */
function living(disk = {}, { hour = 9, ...options } = {}) {
  let now = new Date(2026, 11, 24, 0, hour * 60).getTime()
  const file = {
    load: () => (disk.text ? JSON.parse(disk.text) : undefined),
    save: (state) => void (disk.text = JSON.stringify(state)),
  }
  const { record, wrap } = demo(file, { clock: () => now, ...options })
  const league = wrap(createLeague(record))
  return { disk, wait: (ms) => (now += ms), ask: (op, body = {}) => league({ version, op, ...body }) }
}
/** Somebody real sits down with the stand-ins. They follow the chalk that lights the most. */
function sitDown(d) {
  const { code } = d.ask('hello').demo.crew
  const { id, token } = d.ask('enroll', { name: alias(dice(3)) })
  const me = { id, token, way: 'Grabber', thoughts: 2, seat: 9 }
  d.ask('join', { token, code })
  const at = (on) => ({ token, day: on, crew: code })
  const night = (on = day) => d.ask('daily', at(on))
  return {
    id,
    key: { token },
    night,
    from: (on) => night(on).looks.map((l) => l.from),
    look: (on = day) => look(d.ask, me, on),
    crack: (on = day) => crack(d.ask, me, on),
    glass: (on = day) => d.ask('glass', { token, day: on }),
    table: (on = day) => d.ask('table', at(on)),
    week: (on = day) => d.ask('week', at(on)),
  }
}

test('on the first evening one of the crew has been, and the others come once a real player has', () => {
  const d = living()
  assert.equal(d.ask('hello').demo.crew.name, 'Night Shift')
  assert.equal(d.ask('hello').demo.now, new Date(2026, 11, 24, 9).getTime(), 'the page asks what time it is')
  const me = sitDown(d)

  // Six nights behind them, all flagged, and some took one off.
  const { members, days } = me.week()
  const standins = members.filter((m) => m.standin)
  assert.deepEqual([standins.length, members.length], [6, 7])
  assert.ok(standins.every((m) => m.played >= 1 && m.played < 7))
  assert.ok(standins.some((m) => m.played < 6))
  assert.ok(days.every((x) => x.day >= day || x.rows.filter((r) => r.ball !== null).length >= 3))

  // One has looked, at balls 3 and 4, so a new player gets the order anybody expects.
  assert.deepEqual([me.from(), me.night().from], [[2], 0])
  assert.ok(me.night().looks[0].standin)
  d.wait(10 * minute)
  assert.equal(me.from().length, 1, 'and nobody else turns up until I have been')
  me.look()
  const { lines, mabel, odds } = me.glass()
  assert.ok(mabel, 'Mabel rings on a first evening')
  assert.ok(
    lines.filter((l) => l.ball < 2 && l.id === me.id).length === 2 &&
      lines.some((l) => l.ball > 1 && l.standin),
  )
  assert.ok(odds.now > 0 && odds.now <= 1)
  d.wait(0.4 * minute)
  assert.equal(me.from().length, 1)
  d.wait(0.2 * minute)
  assert.equal(me.from().length, 2, 'the first of them is there within a minute')
  d.wait(3 * minute + 1)
  const all = me.from().length
  assert.ok(all >= 3, 'and the last within four')
  d.wait(60 * minute)
  assert.equal(me.from().length, all)

  // Their results are sealed until mine is in, and one of them went down my chalk.
  assert.equal(me.table().sealed, true)
  assert.ok(!JSON.stringify(me.table()).includes('"ball"'))
  me.crack()
  const { sealed, rows } = me.table()
  assert.equal(sealed, false)
  const theirs = rows.filter((r) => r.standin && r.ball !== null)
  assert.equal(theirs.length, all)
  assert.ok(theirs.some((r) => r.by.includes(me.id)))
})

test('the evening brings everybody at once, and only a player can turn the clock', () => {
  const d = living()
  const me = sitDown(d)
  for (const op of ['evening', 'tomorrow']) assert.throws(() => d.ask(op), { code: 'token' })
  me.look()
  const before = me.glass()
  assert.equal(d.ask('hello').demo.over, false)
  assert.deepEqual(d.ask('evening', me.key), { day })
  assert.equal(d.ask('hello').demo.over, true, 'the page need not offer it again')
  const evening = new Date(2026, 11, 24, 19, 30).getTime()
  assert.equal(d.ask('hello').demo.now, evening)
  const { looks } = me.night()
  assert.ok(looks.length >= 3)
  // They came in over the day, and not all in the minute it was skipped.
  assert.ok(looks.every((l) => l.at < evening) && new Set(looks.map((l) => l.at)).size === looks.length)
  assert.ok(me.glass().lines.length > before.lines.length)
  assert.equal(me.night().stage, 'glass', 'and my own run is still to come')
  // Whoever has the night off is nobody to wait for.
  assert.ok(before.odds.friends)
  assert.deepEqual([me.glass().odds.friends, me.glass().next], [undefined, undefined])
  // Asked for again, an hour and a half goes by. It never reaches the next day.
  for (let i = 0; i < 5; i++) assert.deepEqual(d.ask('evening', me.key), { day })
  assert.equal(d.ask('hello').demo.now, new Date(2026, 11, 25).getTime() - minute)
  me.crack()
  assert.ok(me.table().rows.some((r) => r.standin && r.by?.includes(me.id)))
})

test('an evening that starts late leaves the player time to play it', () => {
  for (const hour of [21.5, 22.75, 23.9]) {
    const d = living({}, { hour })
    const me = sitDown(d)
    me.look()
    const before = d.ask('hello').demo.now
    d.ask('evening', me.key)
    const { now, over } = d.ask('hello').demo
    // The others are there, and the clock is not at midnight, nor any later than it was.
    assert.equal(over, true)
    assert.ok(me.from().length >= 3)
    assert.equal(now, Math.max(before, new Date(2026, 11, 24, 22, 30).getTime()))
    assert.equal(me.night().stage, 'glass')
    d.wait(4 * minute)
    me.crack()
    assert.equal(me.night().stage, 'done')
  }
})

test('tomorrow is another lock, and Mabel leaves what nobody has seen to the crew', () => {
  const d = living()
  const me = sitDown(d)
  me.look()
  me.crack()
  assert.deepEqual(d.ask('tomorrow', me.key), { day: next })
  assert.equal(d.ask('hello').day, next)
  assert.equal(d.ask('hello').demo.over, false)
  const [first, second] = [me.night(day), me.night(next)]
  assert.deepEqual([first.stage, second.stage], ['done', 'look'])
  assert.notEqual(first.seed % 5, second.seed % 5)
  // The night that was skipped is over for them all, and mine stands in the week.
  assert.ok(me.table(day).rows.filter((r) => r.standin && r.ball !== null).length >= 3)
  assert.equal(me.week(next).members.find((m) => m.you).played, 1)

  // The crew is in every night, so she is silent. Half of the vault is dark for whoever
  // comes first, and the next of them to look round has that half.
  let lone = 0
  for (let k = 0, on = next; k < 8; k++, on = d.ask('tomorrow', me.key).day) {
    me.look(on)
    const dark = () => [0, 1, 2, 3].filter((ball) => !me.glass(on).lines.some((l) => l.ball === ball))
    assert.equal('mabel' in me.glass(on), false)
    if (me.glass(on).friends) continue
    lone++
    // A ball 1 of everybody's own stays dark, whoever comes.
    const { own } = me.night(on).rules
    assert.deepEqual(dark(), own ? [0, 3] : [2, 3])
    d.wait(0.5 * minute)
    assert.deepEqual([me.glass(on).friends, dark()], [1, own ? [0] : []])
  }
  assert.ok(lone)
})

test('ten nights are ten pictures on ten boards, the first of them an easy one', () => {
  // Whatever the date is on which somebody tries it.
  for (const first of [20811, 20950, 21150]) {
    const secret = goodSecret(first)
    const list = Array.from({ length: 10 }, (_, i) => vault(secret, first + i))
    assert.equal(new Set(list.map((v) => String(v.rules.job.want))).size, 10)
    assert.equal(new Set(list.map((v) => v.seed % 30)).size, 10)
    const second = list.map(({ rules }) => rules.own ?? rules.nudges ?? rules.rail)
    assert.equal(list[0].rules.job.want.length, 3)
    assert.equal(second[0], undefined, 'and nothing on top of the lock to begin with')
    assert.ok(second[1], 'whoever plays two has met a second house rule')
    assert.ok([1, 2].includes(second.indexOf(true)), 'and whoever plays three a ball of their own')
    assert.ok(new Set(list.map((v) => v.seed % 5)).size >= 4, 'and most of the places')
  }
})

test('ten nights can be played in a row, sometimes first and sometimes not', () => {
  const d = living()
  const me = sitDown(d)
  const halves = []
  for (let n = 0; n < 10; n++) {
    const on = d.ask('hello').day
    // Where ball 1 is everybody's own the first half starts at ball 2.
    halves.push(Math.max(0, me.night(on).from - 1))
    me.look(on)
    if (n % 2) d.ask('evening', me.key)
    me.crack(on)
    const { rows } = me.table(on)
    assert.equal(rows.filter((r) => r.you && r.ball !== null).length, 1)
    d.ask('tomorrow', me.key)
  }
  assert.equal(halves[0], 0)
  assert.ok(new Set(halves).size === 2, String(halves))
  assert.equal(d.ask('me', me.key).crews.length, 1)
})

test('each of the crew has a way of their own, and it holds over the nights', () => {
  const d = living()
  const me = sitDown(d)
  const nights = Array.from({ length: 80 }, () => {
    const on = d.ask('hello').day
    me.look(on)
    d.ask('evening', me.key)
    me.crack(on)
    const { rows } = me.table(on)
    d.ask('tomorrow', me.key)
    return rows.filter((r) => r.standin && r.ball !== null)
  })
  const share = (list, what) => list.filter(what).length / list.length
  /** How often something is true of each of them, and whom it is truest of. */
  const each = (what) =>
    ['Nell', 'Otis', 'Pearl', 'Gus', 'Wren', 'Lefty'].map((name) => {
      const runs = nights.flatMap((rows) => rows.filter((r) => r.name === name))
      return { name, share: share(runs, what) }
    })
  const most = (what) => each(what).reduce((a, b) => (b.share > a.share ? b : a)).name
  const known = {
    'opens it the most': most((r) => r.ball),
    'goes in on next to no chalk': most((r) => r.on.friends < 3),
    'goes down mine': most((r) => r.by.includes(me.id)),
    'goes where nobody has been': most((r) => r.by.includes(null)),
    'saves it for the last ball': most((r) => r.ball === 4),
  }
  assert.deepEqual(Object.values(known), ['Nell', 'Gus', 'Pearl', 'Wren', 'Lefty'], JSON.stringify(known))
  // They are people: each opens it more often than not, and nobody every time.
  const opened = each((r) => r.ball)
  const say = JSON.stringify(opened)
  assert.ok(!opened.some((x) => x.share < 0.5 || x.share === 1), say)
  // The hasty one pays for it.
  assert.ok(opened.find((x) => x.name === 'Gus').share < share(nights.flat(), (r) => r.ball) - 0.05, say)
  // On most nights a vault holds, and those who open it seldom all finish on the same ball.
  assert.ok(share(nights, (rows) => rows.some((r) => !r.ball)) > 0.5)
  assert.ok(share(nights, (rows) => new Set(rows.flatMap((r) => r.ball || [])).size === 1) < 0.2)
})

test('a night started a second time is the same night, whoever comes in with me', () => {
  const night = () => {
    const d = living()
    const me = sitDown(d)
    return [day, next].map((on) => {
      me.look(on)
      d.ask('evening', me.key)
      me.crack(on)
      const { rows } = me.table(on)
      d.ask('tomorrow', me.key)
      return rows
    })
  }
  const first = night()
  assert.ok(first.every((rows) => rows.filter((r) => r.standin && r.ball !== null).length >= 3))
  assert.deepEqual(night(), first)
})

test('a restart is the same demo on the same evening, and a fresh one starts over', () => {
  const d = living()
  const me = sitDown(d)
  me.look()
  d.ask('tomorrow', me.key)
  const seed = me.night(next).seed
  const again = living(d.disk)
  assert.equal(again.ask('hello').day, next)
  assert.equal(again.ask('me', me.key).id, me.id)
  assert.equal(again.ask('daily', { ...me.key, day: next }).seed, seed)
  // One from another form of the daily is of no use to this one.
  const old = { text: JSON.stringify({ ...JSON.parse(d.disk.text), demo: true }) }
  for (const other of [living(old), living(d.disk, { fresh: true })]) {
    assert.equal(other.ask('hello').day, day)
    assert.throws(() => other.ask('me', me.key), { code: 'token' })
  }
})

test('a demo never plays over a real league, and a real league is no demo', () => {
  let saved = 0
  const file = { load: () => ({ serial: 1, players: {} }), save: () => saved++ }
  for (const fresh of [false, true]) assert.throws(() => demo(file, { fresh }), /not a demo/)
  assert.equal(saved, 0)
  const plain = createLeague({ now: () => Date.UTC(2026, 11, 24, 12), secret: 'plain' })
  assert.equal('demo' in plain({ version, op: 'hello' }), false)
  const { token } = plain({ version, op: 'enroll', name: alias(dice(1)) })
  for (const op of ['evening', 'tomorrow'])
    assert.throws(() => plain({ version, op, token }), { code: 'invalid' })
})
