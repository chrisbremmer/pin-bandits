import test, { before } from 'node:test'
import assert from 'node:assert/strict'
import { initPhysics, shoot } from '../src/physics'
import { supply } from '../src/shot'
import { advance, start, type Action, type Game } from '../src/rules'
import {
  checkTwist,
  halves,
  jobMet,
  jobProgress,
  openDoors,
  setupDrops,
  type Twist,
} from '../src/games/twist'
import { houses, lockRules, pictures } from '../src/lock'
import { alias, gang, isAlias, isGang } from '../src/names'
import { dice, options } from '../src/moves'
import { copied, fair, lockOf, measure, shotAt, shots, type Glass } from '../src/odds'
import { nightly } from '../src/payroll'
import { version } from '../src/challenge'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'
import found from '../server/locks.json'

before(initPhysics)

const throwing = (list: number[]) => list.map((shot): Action => ({ type: 'drop', ...shots[shot] }))
const play = (g: Game, ...actions: Action[]) => actions.reduce(advance, g)
const illegal = (g: Game, a: Action) => assert.throws(() => advance(g, a), /^Error: Invalid heist action$/)
/** The first four shots, in a fixed order of trying, that open a lock on this ball, or never for 0. */
function opening(seed: number, rules: Twist, ball: number) {
  const lock = lockOf(seed, rules)
  const R = dice(seed + ball)
  for (;;) {
    let at = 0
    const thrown: number[] = []
    while (thrown.length < 4 && (at & lock.whole) !== lock.whole) {
      const may = lock.free(at).flatMap((ok, shot) => (ok ? [shot] : []))
      thrown.push(may[R(may.length)])
      at = lock.after(at, thrown.length - 1, thrown.at(-1)!)
    }
    if ((at & lock.whole) === lock.whole ? thrown.length === ball : !ball) return throwing(thrown)
  }
}
// The three stars at the Midnight Bank.
const stars = lockRules(1, 'none')
const seed = 300

test('a picture opens the vault with the ball that lights the last of it', () => {
  assert.deepEqual(stars.job, { kind: 'picture', want: [3, 4, 5] })
  assert.equal(stars.blurb, 'Light the three stars.')
  for (const ball of [3, 4]) {
    const run = opening(seed, stars, ball)
    let g = start(seed, undefined, stars)
    assert.deepEqual(jobProgress(stars.job!, g), { have: 0, need: 3 })
    for (const [i, a] of run.entries()) {
      assert.equal(g.phase, 'setup')
      g = advance(g, a)
      assert.equal(jobMet(stars.job!, g), i === ball - 1)
    }
    // That is the end of it: the balls left are not thrown, and no other game lies behind the lock.
    assert.deepEqual([g.phase, g.mode, g.landed.length], ['done', null, ball])
    assert.deepEqual([openDoors(g.tags, stars), options(g)], [[], []])
    illegal(g, run[0])
    for (const mode of ['getaway', 'diamond', 'reels'] as const) illegal(g, { type: 'choose', mode })
    // The balls went where they go in the printed game.
    const plain = play(start(seed), ...run)
    assert.deepEqual([g.paths, g.landed, g.tags], [plain.paths, plain.landed, plain.tags])
  }
})

test('a lock that holds after four balls is the end of it as well', () => {
  const g = play(start(seed, undefined, stars), ...opening(seed, stars, 0))
  assert.deepEqual([g.phase, g.mode, g.step, jobMet(stars.job!, g)], ['done', null, 4, false])
  assert.deepEqual(options(g), [])
  // However many doors the same tags would have opened in the printed game.
  for (const mode of ['getaway', 'diamond'] as const) illegal(g, { type: 'choose', mode })
})

test('a look at balls 3 and 4 throws exactly what balls 3 and 4 throw in the run that counts', () => {
  for (const board of [0, 7, 13, 21, 29]) {
    const plain = lockRules(0, 'none')
    const R = dice(board)
    for (let k = 0; k < 6; k++) {
      // Four chutes, since each works once.
      const chute = R(5)
      const four = throwing([0, 1, 2, 3].map((i) => ((chute + i) % 5) * 6 + R(6)))
      const run: { landed: number[]; paths: unknown[] }[] = []
      let g = start(board, undefined, { ...plain, job: undefined })
      for (const a of four) run.push((g = advance(g, a)))
      for (const from of [0, 2]) {
        const look = [start(board, undefined, { ...plain, look: from })]
        for (const a of four.slice(from, from + 2)) look.push(advance(look.at(-1)!, a))
        assert.equal(look[0].step, from)
        // The same ball, frame by frame, into the same cup.
        assert.deepEqual(look[1].paths, run[from].paths)
        assert.deepEqual(look[2].paths, run[from + 1].paths)
        assert.deepEqual(look[2].landed, run[3].landed.slice(from, from + 2))
        // And that is all of it: no third ball.
        assert.deepEqual([look[2].phase, look[2].mode, options(look[2])], ['done', null, []])
        illegal(look[2], four[0])
      }
    }
  }
  // Balls 1 and 2 are not balls 3 and 4, or half of the vault could be read from the other half.
  const cups = (look: number) =>
    shots.map((_, i) => play(start(4, undefined, { ...stars, look }), ...throwing([i])).landed[0])
  assert.notDeepEqual(cups(0), cups(2))
})

test('a look has two drops and stops there, whatever they light', () => {
  assert.equal(setupDrops({ ...stars, look: 0 }), 2)
  assert.equal(setupDrops({ ...stars, look: 2 }), 4)
  // Two balls that light a whole picture open nothing: that is for the run that counts.
  const easy = [...pictures.keys()].flatMap((picture) => {
    const rules = lockRules(picture, 'none')
    const lock = lockOf(2, rules)
    for (const [a, one] of lock.lights[0].entries())
      for (const [b, two] of lock.lights[1].entries())
        if ((one | two) === lock.whole && shots[a].lane !== shots[b].lane) return [{ rules, a, b }]
    return []
  })[0]
  const g = play(start(2, undefined, { ...easy.rules, look: 0 }), ...throwing([easy.a, easy.b]))
  assert.ok(jobMet(easy.rules.job!, g))
  assert.deepEqual([g.phase, g.mode], ['done', null])
  const counted = play(start(2, undefined, easy.rules), ...throwing([easy.a, easy.b]))
  assert.deepEqual([counted.phase, counted.landed.length], ['done', 2])
  // Nor does the first by itself, which lights all of it on some boards. The second is thrown.
  // To find such a board takes every shot of every one, so they are looked up.
  supply(reader(table.shots))
  const one = Array.from({ length: 30 * pictures.length }, (_, i) => {
    const [board, rules] = [i % 30, lockRules(Math.floor(i / 30), 'none')]
    const lock = lockOf(board, rules)
    return { board, rules, a: lock.lights[0].indexOf(lock.whole) }
  }).find((x) => x.a >= 0)!
  supply(shoot)
  const whole = play(start(one.board, undefined, { ...one.rules, look: 0 }), ...throwing([one.a]))
  assert.deepEqual([jobMet(one.rules.job!, whole), whole.phase], [true, 'setup'])
  assert.equal(advance(whole, throwing([one.a < 6 ? 6 : 0])[0]).phase, 'done')
})

test('where ball 1 is your own a look starts at ball 2 or at ball 3, and shows what the run will throw', () => {
  const own = lockRules(1, 'own')
  assert.equal(own.blurb, 'Light the three stars. Ball 1 is your own: no chalk on it.')
  assert.deepEqual(
    [halves(stars), halves(own)],
    [
      [0, 2],
      [1, 2],
    ],
  )
  const four = throwing([4, 9, 15, 20])
  const run: Game[] = []
  let g = start(seed, undefined, { ...stars, job: undefined })
  for (const a of four) run.push((g = advance(g, a)))
  for (const from of halves(own)) {
    const look = [start(seed, undefined, { ...own, look: from })]
    for (const a of four.slice(from, from + 2)) look.push(advance(look.at(-1)!, a))
    assert.deepEqual([look[0].step, setupDrops(look[0].twist)], [from, from + 2])
    assert.deepEqual([look[1].paths, look[2].paths], [run[from].paths, run[from + 1].paths])
    assert.deepEqual([look[2].phase, look[2].mode, options(look[2])], ['done', null, []])
    illegal(look[2], four[0])
  }
  // The run that counts is the same four balls as on any other night.
  const counted = play(start(seed, undefined, own), ...opening(seed, stars, 3))
  const plain = play(start(seed, undefined, stars), ...opening(seed, stars, 3))
  assert.deepEqual([counted.phase, counted.paths, counted.tags], [plain.phase, plain.paths, plain.tags])
})

test('a ball of your own is for a picture, and only then may a look leave ball 1 out', () => {
  const own = lockRules(4, 'own')
  assert.deepEqual(checkTwist({ ...own, look: 1 }), { ...own, look: 1 })
  assert.deepEqual(checkTwist({ ...own, look: 2 }), { ...own, look: 2 })
  assert.deepEqual(checkTwist({ ...own, own: false, look: 0 }), { ...own, own: false, look: 0 })
  const { job: _, ...bare } = own
  const twist = { id: 'lock', name: 'Test Lock', blurb: 'A lock.' }
  for (const bad of [
    ...[0, 3, -1, '1', true, null].map((look) => ({ ...own, look })),
    ...[1, 'yes', null].map((value) => ({ ...own, own: value })),
    { ...own, own: false, look: 1 },
    bare,
    { ...twist, own: true },
    { ...twist, own: true, look: 1 },
    { ...own, job: { kind: 'tags', count: 3, pay: 100 } },
  ])
    assert.throws(() => checkTwist(bad), /Invalid twist/, JSON.stringify(bad))
})

test('a stuck rail lets every drop of the setup go one way only', () => {
  const left = lockRules(1, 'left')
  assert.equal(left.blurb, 'Light the three stars. The rail is stuck left.')
  let g = start(seed, undefined, left)
  for (let i = 0; i < 4 && g.phase === 'setup'; i++) {
    // Three ways to nudge a ball down every chute that has not been used.
    assert.equal(options(g).length, 3 * (5 - i))
    assert.ok(options(g).every((a) => a.type === 'drop' && a.rail === -1))
    illegal(g, { type: 'drop', lane: i, rail: 1 })
    g = advance(g, { type: 'drop', lane: i, rail: -1 })
  }
  // A game without the rule tilts both ways.
  assert.equal(options(start(seed)).length, 30)
})

test('the house rules of a lock change what can be thrown and never what it is worth', () => {
  for (const [house, { rules, line }] of Object.entries(houses)) {
    assert.ok(
      Object.keys(rules).every((k) => ['nudges', 'rail', 'own'].includes(k)),
      house,
    )
    const twist = lockRules(4, house as keyof typeof houses)
    // Every night each chute works once, and a line says only what is different tonight.
    assert.equal(twist.once, true)
    assert.deepEqual(checkTwist(twist), twist)
    assert.deepEqual(checkTwist(JSON.parse(JSON.stringify(twist))), twist)
    assert.equal(setupDrops(twist), 4)
    assert.equal(twist.blurb, ('Light the middle row. ' + line).trim())
  }
})

test('a picture, a look and a stuck tilt are checked like every other rule', () => {
  const lock = (job: object, extra = {}) => ({
    id: 'lock',
    name: 'Test Lock',
    blurb: 'A lock.',
    job,
    ...extra,
  })
  const good = { kind: 'picture', want: [0, 4, 8] }
  assert.deepEqual(checkTwist(lock(good, { look: 2, rail: 1 })), lock(good, { look: 2, rail: 1 }))
  assert.deepEqual(checkTwist(lock({ ...good, pay: 300 })).job, { ...good, pay: 300 })
  for (const bad of [
    lock({ kind: 'picture' }),
    ...[[], [9], [-1], [1.5], [0, 0], ['0'], 7, null].map((want) => lock({ ...good, want })),
    ...[{ pay: 0 }, { pay: -5 }, { count: 3 }, { symbol: 1 }, { room: 'wheel' }].map((more) =>
      lock({ ...good, ...more }),
    ),
    lock(good, { shut: ['reels'] }),
    ...[1, 3, 4, -2, '2', true, null].map((look) => lock(good, { look })),
    lock(good, { look: 0, drops: 4 }),
    ...[0, 2, '1', true, null].map((rail) => lock(good, { rail })),
  ])
    assert.throws(() => checkTwist(bad), /Invalid twist/, JSON.stringify(bad))
  // Another contract has no picture of its own.
  assert.throws(() => checkTwist(lock({ kind: 'score', score: 500, pay: 100, want: [1] })), /Invalid twist/)
})

test('a printed game knows none of it', () => {
  const g = start(seed)
  assert.deepEqual([g.twist, g.step, setupDrops(null)], [null, 0, 4])
  assert.equal(options(g).length, 30)
})

test('pictures are what their names say on every board, and no two are the same', () => {
  assert.ok(pictures.length >= 12)
  const threes = pictures.filter((p) => p.want.length === 3).length
  assert.ok(threes > pictures.length / 2 && pictures.every((p) => p.want.length >= 3 && p.want.length <= 5))
  assert.equal(new Set(pictures.map((p) => p.want.join())).size, pictures.length)
  assert.equal(new Set(pictures.map((p) => p.name)).size, pictures.length)
  for (const { name, want } of pictures) {
    assert.deepEqual(want, [...want].sort(), name)
    // On paper, columns are the kinds of symbol and rows run from the top.
    const drawn = [0, 1, 2].map((r) => [0, 1, 2].map((c) => (want.includes(3 * c + r) ? 'X' : '.')).join(''))
    const paper: Record<string, string> = {
      'three moons': 'X.. X.. X..',
      'three stars': '.X. .X. .X.',
      'three bolts': '..X ..X ..X',
      'top row': 'XXX ... ...',
      'middle row': '... XXX ...',
      'bottom row': '... ... XXX',
      'falling line': 'X.. .X. ..X',
      'rising line': '..X .X. X..',
      V: 'X.X .X. ...',
      'deep V': 'X.X ... .X.',
      tent: '... .X. X.X',
      'tall tent': '.X. ... X.X',
      'right arrow': 'X.. .X. X..',
      'long right arrow': 'X.. ..X X..',
      'left arrow': '..X .X. ..X',
      'long left arrow': '..X X.. ..X',
      'four corners': 'X.X ... X.X',
      diamond: '.X. X.X .X.',
      'top left square': 'XX. XX. ...',
      'top right square': '.XX .XX ...',
      'bottom left square': '... XX. XX.',
      'bottom right square': '... .XX .XX',
      'top left elbow': 'XX. X.. ...',
      'top right elbow': '.XX ..X ...',
      'bottom left elbow': '... X.. XX.',
      'bottom right elbow': '... ..X .XX',
    }
    assert.equal(drawn.join(' '), paper[name], name)
  }
})

test('the odds follow the rules of the game, ball by ball', () => {
  // Whatever the four balls are, the lock in the figures and the lock on the table agree.
  for (const [board, house] of [
    [3, 'none'],
    [11, 'right'],
    [18, 'nudge'],
    [26, 'left'],
  ] as const) {
    const rules = lockRules(board % pictures.length, house)
    const lock = lockOf(board, rules)
    const R = dice(board)
    for (let k = 0; k < 60; k++) {
      let g = start(board, undefined, rules)
      let at = 0
      for (let ball = 0; g.phase === 'setup'; ball++) {
        const may = lock.free(at)
        const legal = options(g).map((a) => a.type === 'drop' && shotAt({ ...a, nudge: a.nudge ?? 0 }))
        assert.deepEqual(may.flatMap((ok, shot) => (ok ? [shot] : [])).sort(), legal.sort())
        const shot = may.flatMap((ok, i) => (ok ? [i] : []))[R(legal.length)]
        g = advance(g, throwing([shot])[0])
        at = lock.after(at, ball, shot)
        assert.deepEqual(
          lock.want.filter((_, i) => at & (1 << i)),
          lock.want.filter((id) => g.tags.includes(id)),
        )
      }
      assert.equal((at & lock.whole) === lock.whole, jobMet(rules.job!, g))
    }
  }
})

test('the odds of a glass are worked out, and a thousand players agree with them', () => {
  const rules = lockRules(6, 'none')
  const lock = lockOf(0, rules)
  const R = dice(3)
  const glass: Glass = [[], [], [], []]
  lock.chalk(glass, 0, lock.look(0, 2, R))
  lock.chalk(glass, 2, lock.look(2, 2, R))
  for (const player of ['casual', 'careful', 'button'] as const) {
    let open = 0,
      short = 0
    const times = 20000
    for (let i = 0; i < times; i++) {
      let at = 0
      for (let ball = 0; ball < 4 && (at & lock.whole) !== lock.whole; ball++) {
        const next = lock.choices(at, ball, glass, player)
        at = lock.after(at, ball, next[R(next.length)])
      }
      const missing = lock.whole & ~at
      if (!missing) open++
      else if (!(missing & (missing - 1))) short++
    }
    const said = lock.run(glass, player)
    assert.ok(Math.abs(said.open - open / times) < 0.015, `${player}: ${said.open} and ${open / times}`)
    assert.ok(Math.abs(said.short - short / times) < 0.015, `${player}: ${said.short} and ${short / times}`)
  }
  // More chalk never makes the certain way longer.
  for (let i = 0; i < 100; i++) {
    const less: Glass = [[], [], [], []]
    lock.chalk(less, 0, lock.look(0, 2, R))
    lock.chalk(less, 2, lock.look(2, 2, R))
    const more = less.map((lines) => [...lines])
    for (const from of [0, 2, 0, 2]) lock.chalk(more, from, lock.look(from, 2, R))
    assert.ok((lock.sure(more) || 5) <= (lock.sure(less) || 5))
  }
})

type Lines = (number | undefined)[]
/** Where Drop is set with this chalk on its ball, and none on the others. */
const drop = (on: ReturnType<typeof lockOf>, at: number, ball: number, chalk: number[], plan?: Lines) =>
  on.button(
    at,
    ball,
    [0, 1, 2, 3].map((k) => (k === ball ? chalk : [])),
    plan,
  )
test('Drop goes down the line that lights the most, and leaves the plan what it needs', () => {
  const [moon, star, bolt] = [1, 2, 4]
  const lock = lockOf(seed, lockRules(3, 'none'))
  const nudge = lockOf(seed, lockRules(3, 'nudge'))
  const lit: Record<number, number> = { 0: moon, 1: star | bolt, 6: moon, 12: moon | star, 18: star | bolt }
  for (const { lights } of [lock, nudge])
    for (const row of lights) row.splice(0, 30, ...shots.map((_, shot) => lit[shot] ?? 0))
  assert.deepEqual(drop(lock, 0, 0, [0, 6, 12, 18]), [12], 'the first in the row of two that light two')
  assert.deepEqual(drop(lock, 0, 0, [18, 12, 0]), [18])
  assert.deepEqual(drop(lock, moon, 1, [0, 6, 12]), [12], 'what is lit already is no reason')
  // A chute that has been used is shut, and so is a nudge that has been spent.
  assert.deepEqual(drop(lock, lock.after(0, 0, 13), 1, [12, 0]), [0])
  assert.deepEqual(drop(nudge, nudge.after(0, 0, 7), 1, [1, 0]), [0])
  // The plan goes first, whatever its line lights. No ball before it takes its chute or its nudge.
  assert.deepEqual(drop(lock, 0, 1, [12, 0], [undefined, 24]), [24])
  assert.deepEqual(drop(lock, 0, 0, [12, 6], [undefined, undefined, 13]), [6])
  assert.deepEqual(drop(nudge, 0, 0, [1, 6], [undefined, 13]), [6])
  assert.deepEqual(drop(lock, 0, 0, [1, 6], [undefined, 13]), [1], 'on most nights nobody runs out of nudges')
  assert.deepEqual(
    drop(lock, lock.after(0, 0, 13), 1, [18, 0], [, , 12]),
    [18],
    'a line that is lost needs nothing',
  )
  // Where no chalk helps it is a shot nobody has seen, without a nudge, and clear of the plan.
  const plain = (skip: number[], lanes: number[]) =>
    shots.flatMap((s, i) => (!s.nudge && lanes.includes(s.lane) && !skip.includes(i) ? [i] : []))
  assert.deepEqual(drop(lock, 0, 0, []), plain([], [0, 1, 2, 3, 4]))
  assert.deepEqual(drop(lock, 0, 0, [24, 3, 7]), plain([24, 3], [0, 1, 2, 3, 4]))
  assert.deepEqual(drop(lock, 0, 0, [12], [undefined, undefined, 13]), plain([], [0, 1, 3, 4]))
  // With every one of those on the glass it is any of them, and there is always one.
  const stuck = lockOf(seed, lockRules(3, 'left'))
  for (const row of stuck.lights) row.fill(0)
  const late = [0, 6, 12].reduce((at, shot, ball) => stuck.after(at, ball, shot), 0)
  assert.deepEqual(drop(stuck, late, 3, [18]), [24])
  assert.deepEqual(drop(stuck, late, 3, [18, 24]), [18, 24])
})

test('a ball thrown by lot keeps out of the chutes that a sure way still needs', () => {
  const lock = lockOf(seed, lockRules(3, 'none'))
  const nudge = lockOf(seed, lockRules(3, 'nudge'))
  const lit: Record<number, number> = { 12: 1, 13: 1, 18: 6, 24: 7 }
  for (const { lights } of [lock, nudge])
    for (const row of lights) row.splice(0, 30, ...shots.map((_, shot) => lit[shot] ?? 0))
  const chutes = (glass: Glass, at = 0, ball = 0, plan?: Lines) =>
    [...new Set(lock.button(at, ball, glass, plan).map((shot) => shots[shot].lane + 1))].sort()
  const two: Glass = [[], [12], [18], []]
  assert.deepEqual(chutes(two), [1, 2, 5])
  assert.equal(lock.run(two, 'button').open, 1, 'so whoever only presses Drop gets what the slip says')
  // Of several ways it guards the quickest, which is the one the slip has counted.
  assert.deepEqual(chutes([[], [24, 12], [18], []]), [1, 2, 3, 4])
  // It stays off a chalked shot only while that leaves the way open.
  assert.deepEqual(chutes([[0, 6, 25], [12], [18], []]), [1, 2, 5])
  // What the plan needs comes first, and the chalk has to make do with the rest.
  assert.deepEqual(chutes([[], [12], [18, 24], []], 0, 0, [undefined, undefined, 24]), [1, 2, 3, 4])
  // Whoever points it by hand can be told as much. Shot 21 goes down chute 4, and 0 down chute 1.
  assert.deepEqual(
    [21, 0].map((shot) => lock.blocks(0, 0, shot, two)),
    [true, false],
  )
  assert.equal(lock.blocks(0, 0, 21, [[], [12], [], []]), false, 'where there is a sure way at all')
  // With no sure way, or none any more, there is nothing to guard.
  assert.deepEqual(chutes([[], [12], [], []]), [1, 2, 3, 4, 5])
  assert.deepEqual(chutes(two, lock.after(0, 0, 21), 1), [3], 'and chalk that helps goes first')
  assert.deepEqual(chutes([[], [], [18], [12]], lock.after(0, 0, 21), 1), [1, 2, 3, 5])
  assert.deepEqual(chutes([[], [], [], [24]], 0, 3, []), [5])
})

test('what is still to come is measured for the player it is printed for, on a row in its real order', () => {
  const lock = lockOf(12, lockRules(4, 'none'))
  const glass: Glass = [[], [], [], []]
  lock.chalk(glass, 0, lock.look(0, 1, dice(2)))
  const hers = lock.ring(glass, 0, dice(3))
  for (const [ball, lines] of hers.entries()) glass[ball].push(...lines)
  const said = lock.later(
    glass,
    0,
    { friends: 2, hers: hers.map((l) => l.length), player: 'button' },
    dice(4),
    3000,
  )
  // The same evening, many times over. A friend's chalk goes up in front of Mabel's.
  const R = dice(5)
  let open = 0
  const times = 3000
  for (let i = 0; i < times; i++) {
    const next: Glass = glass.map((lines, ball) => lines.slice(0, lines.length - hers[ball].length))
    for (const from of [2, 0])
      lock.chalk(
        next,
        from,
        lock.look(from, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 4, 4, 4][R(20)], R),
      )
    for (const [ball, lines] of hers.entries())
      for (const shot of lines) if (!next[ball].includes(shot)) next[ball].push(shot)
    open += lock.run(next, 'button').open / times
  }
  assert.ok(Math.abs(said.open - open) < 0.03, `${said.open} and ${open}`)
})

test('the balls the chalk needs are counted by the lines alone, one chute at a time', () => {
  const [moon, star, bolt] = [1, 2, 4]
  /** The fewest balls for a lock whose shots light what this says, whatever the board would.
   * Shots 0, 6, 12, 18 and 24 go down the five chutes, and shot 1 down the first as well. */
  type Lit = Record<number, number>[]
  const sure = (lights: Lit, glass: Glass) => {
    const lock = lockOf(seed, lockRules(3, 'none'))
    for (const [ball, row] of lights.entries())
      lock.lights[ball].splice(0, 30, ...shots.map((_, shot) => row[shot] ?? 0))
    return lock.sure(glass)
  }
  assert.deepEqual(
    [0, 1, 6, 12, 18, 24].map((shot) => shots[shot].lane),
    [0, 0, 1, 2, 3, 4],
  )
  const row: Lit = [
    { 0: moon, 6: star },
    { 6: star },
    { 12: star | bolt },
    { 18: bolt, 24: moon | star | bolt },
  ]
  assert.equal(sure(row, [[0], [6], [], [18]]), 4)
  assert.equal(sure(row, [[0], [6], [12], [18]]), 3)
  assert.equal(sure(row, [[], [], [], [24]]), 4, 'one line that lights it all is a way in on its own ball')
  // Without a line that lights the last of it there is no certain way, whatever else is up.
  assert.equal(sure(row, [[0, 6], [6], [], []]), 0)
  assert.equal(sure(row, [[], [], [], []]), 0)
  // Two lines on one ball are one throw.
  assert.equal(sure(row, [[0, 6], [], [], [18]]), 0)
  // And two down one chute are one throw as well, since each chute works once.
  const chutes: Lit = [{ 0: moon }, { 1: star }, { 1: bolt, 6: bolt }, { 6: star, 12: star }]
  assert.equal(sure(chutes, [[0], [1], [1], []]), 0)
  assert.equal(sure(chutes, [[0], [1], [6], []]), 0)
  assert.equal(sure(chutes, [[0], [1], [6], [6]]), 0)
  assert.equal(sure(chutes, [[0], [1], [6], [12]]), 4)
})

test('Mabel makes up two lines on the balls you have not looked at, and picks them blind', () => {
  const lock = lockOf(5, lockRules(6, 'none'))
  const R = dice(1)
  const count = new Map<number, number>()
  for (let i = 0; i < 6000; i++) {
    const glass: Glass = [[3], [4], [i % 30], []]
    const hers = lock.ring(glass, 0, R)
    assert.deepEqual(
      hers.map((l) => l.length),
      [0, 0, 1, 2],
    )
    assert.ok(!hers[2].includes(i % 30) && hers[3][0] !== hers[3][1])
    for (const shot of hers[3]) count.set(shot, (count.get(shot) ?? 0) + 1)
  }
  assert.equal(count.size, 30, 'any shot at all, useful or not')
  // Under a house rule they are shots the house allows.
  const stuck = lockOf(5, lockRules(6, 'right'))
  for (let i = 0; i < 200; i++)
    for (const shot of stuck.ring([[], [], [], []], 2, R).flat()) assert.equal(shots[shot].rail, 1)
})

test('nobody brings a line for a ball that is your own, and a certain way holds whatever that ball lights', () => {
  const lock = lockOf(14, lockRules(5, 'own'))
  const R = dice(2)
  assert.deepEqual(lock.halves, [1, 2])
  for (const own of lock.halves)
    assert.deepEqual(
      lock.ring([[], [], [], []], own, R).map((hers) => hers.length),
      own === 1 ? [0, 0, 0, 2] : [0, 2, 0, 0],
    )
  /** The lines of one way in by chalk alone, a line or none for each ball. */
  const way = (glass: Glass, at = 0, ball = 0): (number | undefined)[] | undefined => {
    if ((at & lock.whole) === lock.whole) return []
    if (ball === 4) return
    for (const shot of [...glass[ball], undefined]) {
      if (shot !== undefined && !lock.free(at)[shot]) continue
      const rest = way(glass, shot === undefined ? at : lock.after(at, ball, shot), ball + 1)
      if (rest) return [shot, ...rest]
    }
  }
  const ways = new Set<number>()
  for (let i = 0; i < 300; i++) {
    const glass: Glass = [[], [], [], []]
    for (const from of [1, 2, 1].slice(0, 1 + (i % 3))) lock.chalk(glass, from, lock.look(from, 2, R))
    const sure = lock.sure(glass)
    const lines = way(glass)
    assert.equal(!!sure, !!lines)
    if (!lines) continue
    ways.add(sure)
    assert.ok(sure >= 2 && lines[0] === undefined, 'ball 1 is in no way')
    const needed = lines.flatMap((shot) => (shot === undefined ? [] : [shots[shot].lane]))
    // Any ball at all, down a chute that none of those lines needs.
    for (const [first, { lane }] of shots.entries()) {
      if (needed.includes(lane)) continue
      let at = lock.after(0, 0, first)
      for (const [ball, shot] of lines.entries())
        if (shot !== undefined) {
          assert.ok(lock.free(at)[shot])
          at = lock.after(at, ball, shot)
        }
      assert.equal(at & lock.whole, lock.whole)
    }
  }
  assert.ok(ways.has(3) && ways.has(4), String([...ways]))
})

test('where Mabel has looked them up one of her two lines on a ball opens the lock, by the rules', (t) => {
  supply(reader(table.shots))
  t.after(() => supply(shoot))
  /** Whether a run down these lines, one a ball, opens the lock with the last of them. A
   * ball without a line is thrown away, and nothing that it lights is counted on. */
  const opens = (board: number, rules: Twist, lines: (number | undefined)[]) => {
    let g = start(board, undefined, rules)
    for (const [ball, shot] of lines.entries()) {
      if (shot === undefined) {
        g = { ...g, step: ball + 1 }
        continue
      }
      try {
        g = advance(g, { type: 'drop', ...shots[shot] })
      } catch {
        return false // the chute is shut, or the nudge is spent
      }
      if (jobMet(rules.job!, g)) return lines.slice(ball + 1).every((later) => later === undefined)
    }
    return false
  }
  const R = dice(8)
  const count = { balls: 0, first: 0, second: 0 }
  for (const [house, text] of Object.entries(found.fair))
    for (const [i, word] of text.split(' ').slice(0, 6).entries()) {
      const [board, picture] = word.split('.').map(Number)
      const rules = lockRules(picture, house as keyof typeof houses)
      const lock = lockOf(board, rules)
      const own = lock.halves[i % 2]
      const other = lock.halves[1 - (i % 2)]
      let [glass, hers]: Glass[] = []
      while (!hers) {
        glass = [[], [], [], []]
        lock.chalk(glass, own, lock.look(own, 1, R))
        // A friend has been at the other half, as on most first nights.
        if (i % 3) lock.chalk(glass, other, lock.look(other, 1, R))
        hers = lock.lookUp(glass, own, R)!
      }
      const chalk = glass.map((on, ball) => [...on, ...hers[ball]])
      assert.ok(lock.sure(chalk))
      for (const [ball, on] of hers.entries()) {
        const dark = ball >= lock.halves[0] && ball !== own && ball !== own + 1
        assert.equal(on.length, dark ? 2 : 0)
        if (!on.length) continue
        assert.equal(new Set(chalk[ball]).size, chalk[ball].length, 'both of them are new')
        const [first, second] = on.map((line) => {
          const [a, b, c, d] = chalk.map((all, k) => (k === ball ? [line] : [undefined, ...all]))
          return a.some((w) => b.some((x) => c.some((y) => d.some((z) => opens(board, rules, [w, x, y, z])))))
        })
        assert.ok(first || second, `${house} ${word}, ball ${ball + 1}`)
        count.balls++
        count.first += Number(first)
        count.second += Number(second)
      }
    }
  // The other one is any shot at all, and either may come first.
  assert.ok(count.first < count.balls && count.second < count.balls)
  // Where no two lines can do it she has no answer, and nothing is made up.
  const none = lockOf(5, lockRules(6, 'none'))
  for (const on of none.lights) on.fill(1)
  assert.equal(none.lookUp([[3], [4], [], []], 0, R), undefined)
})

test('the table of fair locks was measured on this version, and the physics says the same', () => {
  assert.equal(found.version, version)
  const read = (text: string) => text.split(' ').map((word) => word.split('.').map(Number))
  const all = Object.values(found.fair).flatMap(read)
  assert.ok(all.every(([board, picture]) => board >= 0 && board < 30 && picture < pictures.length))
  // From every house, one lock with real balls and one from the table of shots.
  const some = Object.entries(found.fair).map(([house, text], i) => {
    const list = read(text)
    const [board, picture] = list[(7 * i) % list.length]
    return { board, rules: lockRules(picture, house as keyof typeof houses) }
  })
  for (const { board, rules } of some) {
    supply(reader(table.shots))
    const quick = lockOf(board, rules)
    supply(shoot)
    const real = lockOf(board, rules)
    assert.deepEqual(real.lights, quick.lights)
    const [casual, careful] = (['casual', 'careful'] as const).map((who, k) =>
      measure(real, who, dice(board + k), 4000),
    )
    assert.ok(fair(casual, careful, -0.02, copied(rules)), board + ' ' + rules.blurb)
  }
  // What the dealer asks of a lock, one promise at a time.
  const good = { open: 0.7, short: 0.2, copied: 0.1 }
  const asks = (casual: object, careful: object) =>
    fair([good, { ...good, ...casual }], [good, { ...good, ...careful }])
  assert.ok(asks({}, {}) && asks({ open: 0.5 }, { open: 0.9, copied: 0.2 }))
  for (const bad of [{ open: 0.49 }, { open: 0.5, short: 0.51 }]) assert.ok(!asks(bad, {}))
  for (const bad of [{ open: 0.59 }, { open: 0.91 }, { open: 0.6, short: 0.61 }, { copied: 0.21 }])
    assert.ok(!asks({}, bad), JSON.stringify(bad))
  // A look may light it all more often where the run starts with a ball nobody has seen.
  assert.deepEqual([copied(stars), copied(lockRules(1, 'own'))], [0.2, 0.35])
})

test('names come from the lists and nowhere else', () => {
  const R = dice(8)
  for (let i = 0; i < 300; i++) {
    assert.ok(isAlias(alias(R)) && isGang(gang(R)))
    // As long as a name in a party room may be, so it fits wherever those do.
    assert.ok(alias(R).length <= 16 && gang(R).length <= 16)
  }
  for (const name of ['', 'Ada', 'Velvet', 'Velvet Owls', 'velvet moth', 'Velvet Moth ', 7, undefined])
    assert.equal(isAlias(name), false)
  assert.equal(isGang('Velvet Moth'), false)
})

test('thirty people are owed wages, one for each night', () => {
  assert.equal(nightly.length, 30)
  assert.equal(new Set(nightly.map((p) => p.name)).size, 30)
})
