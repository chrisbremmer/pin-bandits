import test from 'node:test'
import assert from 'node:assert/strict'
import { advance, atTunnels, start, type Action, type Game } from '../src/rules'
import { allows, byHand, openDoors } from '../src/games/twist'
import { alphabet } from '../src/challenge'
import { first, second } from '../src/names'
import { shift } from '../src/payroll'
import { supply } from '../src/shot'
import { venues } from '../src/tricks'
import { worker } from '../src/tin'
import * as job from '../src/job'
import * as night from '../src/night'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'

// Every ball of every board is worked out ahead. A link is replayed from the same table.
const cased = reader(table.shots)
supply(cased)

const nights = (from: string, n: number) =>
  Array.from({ length: n }, (_, i) =>
    new Date(Date.parse(from + 'T00:00:00Z') + i * 86400000).toISOString().slice(0, 10),
  )
const dice = (seed: number) => (n: number) => {
  seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0
  return (seed >>> 8) % n
}
type Roll = ReturnType<typeof dice>
/** One input of somebody who aims well as often as `steady` says, and has no plan for the rooms. */
function input(g: Game, roll: Roll, steady: number): Action {
  switch (g.phase) {
    case 'setup': {
      const all = [0, 1, 2, 3, 4].flatMap((lane) =>
        [-1, 1].flatMap((rail) =>
          [0, -1, 1]
            .filter((nudge) => allows(g, lane, nudge))
            .map((nudge) => ({ type: 'drop' as const, lane, rail, ...(nudge && { nudge }) })),
        ),
      )
      if (roll(100) >= steady) return all[roll(all.length)]
      const pays = (a: Action) => job.sure(advance(g, a))
      return all.reduce((a, b) => (pays(b) > pays(a) ? b : a))
    }
    case 'doors': {
      // A machine opens only once the sum is made, so it is taken whenever it is there.
      const doors = openDoors(g),
        machines = doors.filter((m) => !byHand.includes(m)),
        ways = machines.length ? machines : doors
      return { type: 'choose', mode: ways[roll(ways.length)] }
    }
    case 'quiet':
      return { type: 'drop', lane: roll(5), rail: roll(2) ? 1 : -1 }
    case 'getaway':
      if (roll(3)) return { type: roll(2) ? 'chase' : 'quiet' }
      return { type: 'volley', wide: !!roll(2), rail: roll(2) ? 1 : -1 }
    case 'gold':
      return { type: 'volley', wide: !!roll(2), rail: roll(2) ? 1 : -1 }
    case 'gild':
      return { type: 'gild', cup: roll(7) }
    case 'chase':
      return { type: 'steer', lane: roll(3) }
    case 'reels':
      return g.spins && roll(2) ? { type: 'spin', hold: roll(5) } : { type: 'spin' }
    case 'wheel':
      return { type: 'wheel' }
    case 'diamond':
      return g.offer.length ? { type: 'upgrade', tool: g.offer[roll(g.offer.length)] } : { type: 'respin' }
    case 'dynamite': {
      if (atTunnels(g)) return { type: 'tunnel', room: roll(3) }
      const sealed = (g.tunnel < 0 ? g.safes : g.chamber).flatMap((n, i) => (n ? [] : [i]))
      return { type: 'pick', index: sealed[roll(sealed.length)] }
    }
    default:
      throw Error(g.phase)
  }
}
/** A night's job from the first ball to the front page. A vault may be left as soon as its
 * target falls, or called off once it is under way. */
function played(day: string, roll: Roll, steady = 80): job.Sheet {
  let s = job.open(night.seed(day), job.tonight)
  while (s.state === 'vault' || s.state === 'offer') {
    if (s.state === 'offer') {
      const cards = job.offer(s)
      s = job.pick(s, cards[roll(cards.length)])
      continue
    }
    const v = job.vault(s, cased),
      hurry = roll(2)
    let g = start(v.seed, undefined, v.twist)
    while (g.phase !== 'done') {
      g = advance(g, input(g, roll, steady))
      if (g.phase === 'done' || !hurry) continue
      const fell = job.sure(g) >= v.target
      if (!fell && (g.phase !== 'doors' || roll(4))) continue
      s = fell ? job.go(job.settle(s, g, cased), cased) : job.quit(job.settle(s, g, cased), cased)
      break
    }
    if (g.phase === 'done') s = job.settle(s, g, cased)
  }
  return s
}
const name = 'Smoky Pigeon'
/** Whole jobs over sixty nights, by hands of every kind. */
const goes: night.Go[] = nights('2026-12-25', 60).map((day, i) => ({
  day,
  name: `${first[i % first.length]} ${second[(7 * i) % second.length]}`,
  sheet: played(day, dice(i + 1), [95, 80, 40][i % 3]),
}))
const ended = (state: string) => goes.filter((g) => g.sheet.state === state)

// ─────────────── the night

test('two devices on one date have the same job, whatever else is on them, and another date has another', () => {
  // Worked out here once and written down, so that nobody's night can change by accident.
  assert.equal(night.seed('2026-12-25'), 3784526568)
  const zones = ['Pacific/Kiritimati', 'America/New_York', 'Pacific/Pago_Pago'],
    was = process.env.TZ
  try {
    const seen = zones.map((zone) => {
      process.env.TZ = zone
      const s = job.open(night.seed('2026-12-25'), job.tonight)
      return JSON.stringify([s, job.vault(s, cased), job.tour(s.seed, s.tier), night.crew('2026-12-25')])
    })
    assert.equal(new Set(seen).size, 1)
  } finally {
    if (was === undefined) delete process.env.TZ
    else process.env.TZ = was
  }
  const year = nights('2026-12-25', 366)
  assert.equal(new Set(year.map(night.seed)).size, year.length)
  // The three scales have the same vaults, boards and marks, and ask for different sums.
  const [easy, , hard] = [0, 1, 2].map((tier) => job.deal(night.seed(year[0]), tier, 3, 0, [], cased))
  const bare = (v: typeof easy) => ({ ...v, target: 0, twist: { ...v.twist, owed: 0 } })
  assert.deepEqual(bare(easy), bare(hard))
  assert.ok(easy.target < hard.target)
})

test('three names a night, from three shops, and all thirty in ten nights', () => {
  const round = nights('2026-12-25', 10).map(night.crew)
  for (const three of round) assert.equal(new Set(three.map((n) => worker(n).shop)).size, 3)
  assert.deepEqual(round.flat().sort(), shift.map((w) => w.name).sort())
  assert.deepEqual(night.crew('2027-01-04'), round[0])
})

test('every vault of the nights to come can be dealt, after an alarm or two as well', () => {
  for (const day of nights('2026-12-25', 120))
    for (let stop = 0; stop < job.stopsOn(job.tonight); stop++)
      for (let attempt = 0; attempt < job.alarms; attempt++)
        assert.equal(
          job.deal(night.seed(day), job.tonight, stop, attempt, [], cased).twist.marks!.length > 0,
          true,
        )
})

test('a day is a date of the calendar and nothing else', () => {
  assert.equal(night.date('2026-12-25'), '25 December')
  for (const day of ['2026-02-30', '2026-1-5', 'tonight', '', 20812, undefined, '<b>2026-12-25'])
    assert.equal(night.isDay(day), false, String(day))
  assert.equal(night.isDay('2028-02-29'), true)
})

// ─────────────── the link

test('a link of a whole job comes back as the same sheet, whatever was done on it', () => {
  const types = new Set<string>()
  for (const go of goes) {
    const link = night.pack(go)
    assert.deepEqual(night.unpack(link, cased), go)
    // Short enough for a chat, and nothing in it that a chat would cut off or make bold.
    assert.match(link, /^#job\.[a-z0-9]+-[a-z0-9]+\.[a-z0-9]{3}\.[a-zA-Z0-9]+$/)
    assert.ok(link.length < 120, link)
    assert.ok(night.ours(link) && night.sent(link))
    for (const { type } of go.sheet.inputs) types.add(type)
  }
  assert.ok(ended('done').length > 9 && ended('off').length > 9, 'both kinds of front page')
  for (const type of ['drop', 'choose', 'gadget', 'go', 'quit', 'quiet', 'chase', 'steer', 'volley', 'spin'])
    assert.ok(types.has(type), type)
  for (const type of ['pick', 'tunnel', 'upgrade', 'respin', 'wheel']) assert.ok(types.has(type), type)
})

test('a link with one character changed is refused, wherever it was', () => {
  const [done] = ended('done'),
    link = night.pack(done)
  // The first five name the kind of link. Without them it is not one of these at all.
  for (let at = 5; at < link.length; at++)
    for (const other of [alphabet[(at * 7) % 62], '0', 'Z', '!', '.']) {
      if (link[at] === other) continue
      const changed = link.slice(0, at) + other + link.slice(at + 1)
      assert.throws(() => night.unpack(changed, cased), /^Error: That link is /, changed)
    }
  for (const cut of [link.slice(0, -1), link.slice(0, -9), link + 'z', '#job.', '#job.' + job.edition, ''])
    assert.throws(() => night.unpack(cut, cased), { message: night.broken })
})

test('a link from another edition says so, and an unfinished job or a name of one’s own is never sent', () => {
  const [go] = goes,
    link = night.pack(go)
  assert.throws(() => night.unpack(link.replace(job.edition, 'pb3-job1'), cased), { message: night.foreign })
  // The editions before this one were spelt in signs that a link no longer has.
  assert.throws(() => night.unpack('#job.pb3-job9.gca.387!c!m!6!t~~~~!v~n!ejcWZX!pUVT7rcwz', cased), {
    message: night.foreign,
  })
  assert.equal(night.ours(link.replace(job.edition, 'pb3-job1')), false)
  assert.throws(() => night.pack({ ...go, sheet: job.open(night.seed(go.day), 0) }))
  assert.throws(() => night.pack({ ...go, name: 'My Own Name' }))
  // Nor does a job on a scale that is not the night's, though a night dealt it.
  let own = job.open(night.seed(go.day), 0)
  const v = job.vault(own, cased)
  for (let i = 0; i < job.alarms; i++)
    own = job.settle(own, { ...start(job.vault(own, cased).seed, undefined, v.twist), phase: 'done' }, cased)
  assert.throws(() => night.unpack(night.pack({ ...go, sheet: own }), cased), { message: night.broken })
  // The sheet of one night does not go out under another's date.
  assert.throws(() => night.pack({ ...go, day: '2026-12-26' }))
})

test('the same go is known again under another name', () => {
  const [a, b] = goes
  assert.ok(night.same(a.sheet, night.unpack(night.pack({ ...a, name }), cased).sheet))
  assert.equal(night.same(a.sheet, b.sheet), false)
})

// ─────────────── the words

const n = (x: number) => x.toLocaleString('en-US')
/** Every figure in a sentence but the day of the month. */
const figures = (text: string): string[] => text.replace(/\d+ [A-Z][a-z]+/, '').match(/\d[\d,]*\d|\d/g) ?? []

/** What was still missing on the last vault of a go before the ball or the room that opened it, or
 * what it was short of in the end. */
function missing(sheet: job.Sheet) {
  const { balls, target, score } = night.deals(sheet, cased).at(-1)!
  let left = target
  if (sheet.state === 'off') return left - score
  for (const { points } of balls) {
    if (points >= left) break
    left -= points
  }
  return left
}
/** A line without what changes from go to go: its figures, its names and its places. */
const bare = (line: string, day: string) =>
  [...night.crew(day), ...venues.map((v) => v.name)].reduce(
    (text, name) => text.replace(name, 'X'),
    line.replace(/\d[\d,]*/g, '#').replace(/\b(none|one|two)\b/gi, 'N'),
  )

test('the line for the chat names the game, says how it went in true numbers and ends on the invitation', () => {
  let long = 0
  for (const go of goes)
    for (const tonight of [true, false]) {
      const line = night.line(go, tonight, cased)
      assert.match(line, /Pin Bandits (tonight|for \d+ [A-Z][a-z]+)/)
      assert.ok(tonight || line.includes('for ' + night.date(go.day)), line)
      assert.match(line, /cracked/i, line)
      assert.match(line, /points/, line)
      assert.match(line, /\. .*vaults.*, one go counts:$/, line)
      assert.match(line, /five minutes/i, line)
      // A stranger reads "paid" as a swindle, and nothing here is a near miss or a cry for attention.
      assert.doesNotMatch(
        line,
        /\b(paid|pays|win|won|almost|nearly|only|just|close|lost|failed|beat)\b|!|\p{Extended_Pictographic}/iu,
      )
      const { sheet } = go,
        may = [job.take(sheet), missing(sheet)].map(n)
      for (const figure of figures(line.replaceAll('Area 51', ''))) assert.ok(may.includes(figure), line)
      if (sheet.state === 'off')
        assert.ok(line.includes(n(missing(sheet)) + (night.paid(sheet) ? ' short' : ' points short')))
      if (night.paid(sheet)) assert.ok(line.includes(n(job.take(sheet)) + ' points'), line)
      long += tonight ? line.length / goes.length : 0
      assert.ok(line.length < 175, line)
    }
  // With the link after it, a line still fits on a phone without a tap for more.
  assert.ok(long < 145, String(long))
})

test('two nights running are never told in the same way, whoever sends them, and a name changes nothing', () => {
  const goes = [...ended('done').slice(0, 6), ...ended('off').slice(0, 12)],
    days = nights('2026-12-25', 40),
    halves = (text: string) => [text.slice(0, text.lastIndexOf('. ')), text.slice(text.lastIndexOf('. '))],
    said = days.map((day) =>
      goes.map(({ sheet }) => {
        const text = night.line({ day, sheet }, true, cased)
        assert.equal(night.line({ day, sheet, name }, true, cased), text)
        return halves(bare(text, day))
      }),
    )
  for (const [i, before] of said.slice(0, -1).entries())
    for (const a of before)
      for (const b of said[i + 1]) assert.ok(a[0] !== b[0] && a[1] !== b[1], a.join('') + '\n' + b.join(''))
  // On one night two friends may meet in a sentence now and then, and hardly ever in both.
  let pairs = 0,
    body = 0,
    both = 0
  for (const lines of said)
    for (let i = 6; i < goes.length; i++)
      for (let k = i + 1; k < goes.length; k++) {
        if (night.paid(goes[i].sheet) !== night.paid(goes[k].sheet)) continue
        const alike = lines[i].map((half, n) => half === lines[k][n])
        pairs++
        body += +alike[0]
        both += +(alike[0] && alike[1])
      }
  assert.ok(pairs > 200 && body / pairs < 0.4 && both / pairs < 0.15, [pairs, body, both].join())
})

test('a missing number is said the same way whatever it is', () => {
  const short = (points: number) =>
    ({
      ...ended('off')[0].sheet,
      state: 'off',
      alarms: 3,
      stop: 2,
      log: [
        { stop: 0, score: 1000, target: 900, lines: [] },
        { stop: 1, score: 2000, target: 1400, lines: [] },
        ...[1, 2, 3].map(() => ({ stop: 2, score: 2300 - points, target: 2300, lines: [] })),
      ],
    }) as job.Sheet
  for (const day of nights('2026-12-25', 14)) {
    const [few, many] = [15, 900].map((points) => night.line({ day, sheet: short(points) }, true))
    assert.ok(few.includes('15 short'), few)
    assert.equal(few.replace('15 short', '900 short'), many)
  }
})

/** A go made of what its vaults took. 0 is a vault that held, for the third alarm. */
const took = (...takes: number[]) =>
  ({
    tier: job.tonight,
    state: takes.length === 3 && takes.every(Boolean) ? 'done' : 'off',
    log: takes.flatMap((score, stop) =>
      score
        ? [{ stop, score, target: 100, lines: [] }]
        : Array.from({ length: 3 }, () => ({ stop, score: 40, target: 100, lines: [] })),
    ),
  }) as unknown as job.Sheet

test('a friend’s go is told by how it came out, and set beside one’s own without scorn', () => {
  const three = took(1000, 2000, 3460),
    more = took(1000, 2000, 4070),
    two = took(1000, 2000, 0),
    none = took(0)
  assert.equal(night.heard({ name, sheet: three }), 'Smoky Pigeon has done this job: all three paid, 6,460.')
  assert.equal(night.heard({ name, sheet: two }), 'Smoky Pigeon has done this job: two of three paid, 3,000.')
  assert.equal(
    night.heard({ name, sheet: none }),
    'Smoky Pigeon has done this job, and the bells rang before anybody was paid.',
  )
  const beside = (mine: job.Sheet, sheet: job.Sheet) => night.sum(mine, [{ name, sheet }])
  assert.equal(beside(three, more), 'Both paid all three. Smoky Pigeon took 610 more.')
  assert.equal(beside(more, three), 'Both paid all three. You took 610 more.')
  assert.equal(beside(three, three), 'Both paid all three. You took the same, to the point.')
  assert.equal(beside(two, three), 'Smoky Pigeon paid all three, and you paid two.')
  assert.equal(beside(three, none), 'You paid all three, and Smoky Pigeon paid nobody yet.')
  assert.equal(beside(none, none), 'The three are still owed, by both of you.')
  // Several at one table have one line between them.
  const others = [
    { name, sheet: two },
    { name: 'Rusty Fox', sheet: more },
  ]
  assert.equal(
    night.sum(three, others),
    'Three of you have done this job, and two paid all three. Rusty Fox took the most, 7,070.',
  )
  assert.equal(
    night.sum(none, [
      { name, sheet: none },
      { name: 'Rusty Fox', sheet: none },
    ]),
    'Three of you have done this job.',
  )
  assert.deepEqual(night.vaults(two), [
    { took: 1000, rang: 0 },
    { took: 2000, rang: 0 },
    { took: undefined, rang: 3 },
  ])
})

// ─────────────── a go, ball by ball

/** The deals that rang an alarm. */
const lost = (sheet: job.Sheet) => sheet.log.filter((e) => !job.cracked(e))

test('a go is told ball by ball from its inputs, and comes to what the sheet says', () => {
  for (const { sheet } of goes) {
    const all = night.deals(sheet, cased)
    assert.deepEqual(
      all.map(({ stop, target, score }) => ({ stop, target, score })),
      sheet.log.map(({ stop, target, score }) => ({ stop, target, score })),
    )
    for (const [i, { balls, mode, score }] of all.entries()) {
      const sum = balls.reduce((n, ball) => n + ball.points, 0)
      // Without a room after them the balls are all there is.
      assert.ok(mode ? sum <= score : sum === score)
      const marks = sheet.log[i].lines.filter(([label]) => label.startsWith('Marked '))
      assert.equal(
        balls.reduce((n, ball) => n + ball.marks, 0),
        marks.reduce((n, [label, points]) => n + points / (label === 'Marked cup' ? 200 : 150), 0),
      )
    }
  }
})

test('goes stand in the order of vaults, then alarms, then what the balls alone made', () => {
  const order = night.ranked(goes, cased).map(({ sheet }) => sheet)
  assert.equal(order.length, goes.length)
  for (const [i, b] of order.slice(1).entries()) {
    const a = order[i]
    if (night.paid(a) !== night.paid(b)) assert.ok(night.paid(a) > night.paid(b))
    else if (a.alarms !== b.alarms) assert.ok(a.alarms < b.alarms)
    else assert.ok(night.aimed(a, cased) >= night.aimed(b, cased))
  }
})

test('a score between two friends counts the nights both have finished, and no other', () => {
  const days = nights('2026-12-25', 4)
  const by = (seed: number, steady: number, of: string[]) =>
    Object.fromEntries(of.map((day, i) => [day, played(day, dice(seed + i), steady)]))
  const mine = by(300, 95, days.slice(0, 3)),
    theirs = by(400, 0, days.slice(1))
  const score = night.standing(mine, theirs, cased)
  assert.equal(score.nights, 2)
  assert.deepEqual(night.standing(theirs, mine, cased), {
    nights: 2,
    mine: score.theirs,
    theirs: score.mine,
  })
  // A go beside itself is a draw, and a night half done is no night.
  assert.deepEqual(night.standing(mine, mine, cased), { nights: 3, mine: 0, theirs: 0 })
  const half = { [days[0]]: job.open(night.seed(days[0]), job.tonight) }
  assert.deepEqual(night.standing(mine, half, cased), { nights: 0, mine: 0, theirs: 0 })
})

test('what a vault was short of is the true number, once for every alarm', () => {
  for (const { sheet } of goes) {
    const all = night.stuck(sheet)
    assert.equal(all.length, sheet.alarms)
    assert.deepEqual(
      all,
      lost(sheet).map((e) => ({ stop: e.stop, short: e.target - e.score })),
    )
    assert.ok(all.every(({ short }) => short > 0))
  }
})

test('a story is what decided a go: the last ball, the last chance, the alarms, or where it ended', () => {
  const told = new Set<string>()
  for (const { day, sheet } of goes) {
    const text = night.story(sheet, cased),
      end = night.deals(sheet, cased).at(-1)!
    // It goes into other sentences, and it is told of a friend as well as of oneself.
    assert.match(text, /^[^.!]+[^.!,]$/, text)
    assert.doesNotMatch(text, /\b(I|me|my|you|your)\b/i, text)
    if (sheet.state === 'off') {
      assert.equal(text, `${n(missing(sheet))} short at ${night.crew(day)[end.stop]}’s`)
      continue
    }
    const four = end.balls.reduce((sum, ball) => sum + ball.points, 0)
    if (sheet.alarms === 2) assert.match(text, /^two alarms/)
    if (/not one alarm|no alarm/.test(text)) assert.equal(sheet.alarms, 0)
    if (/safe|Getaway/.test(text)) assert.ok(four < end.target, text)
    if (/last ball/.test(text)) {
      assert.ok(four >= end.target && four - end.balls[3].points < end.target, text)
      if (/both marks/.test(text)) assert.equal(end.balls[3].marks, 2)
    }
    told.add(text.replace(/\d[\d,]*/g, '#').replace(/.* with (a|two) balls?/, 'spare'))
  }
  assert.ok(told.size > 9, [...told].join('\n'))
  // A go that is still on has none.
  assert.equal(night.story(job.open(night.seed('2026-12-25'), job.tonight)), '')
  // One of five vaults has one once it is done. Where it ended early nobody here knows the name.
  const five = (s: job.Sheet, roll: Roll): job.Sheet => {
    while (s.state === 'vault' || s.state === 'offer') {
      if (s.state === 'offer') {
        s = job.pick(s, job.offer(s)[0])
        continue
      }
      let g = start(job.vault(s, cased).seed, undefined, job.vault(s, cased).twist)
      while (g.phase !== 'done') g = advance(g, input(g, roll, 100))
      s = job.settle(s, g, cased)
    }
    return s
  }
  const own = Array.from({ length: 12 }, (_, i) => five(job.open(7 + i, 0), dice(i)))
  assert.ok(own.some((s) => s.state === 'done'))
  for (const s of own) assert.equal(!!night.story(s, cased), s.state === 'done')
})

test('two goes are set side by side in one sentence, by what decided it', () => {
  const kinds = new Set<string>()
  for (const [i, { day, sheet }] of goes.entries())
    for (const steady of [95, 60, 20]) {
      const other = played(day, dice(900 + i), steady),
        text = night.between(sheet, { name, sheet: other }, cased),
        back = night.between(other, { name, sheet }, cased)
      for (const said of [text, back]) {
        assert.match(said, /^[A-Z][^.]*\.$/, said)
        assert.doesNotMatch(said, /\b(paid|pays|only|just|lost|failed|beat|worse|easy|poor)\b|!/i, said)
      }
      const [first] = night.ranked([{ sheet }, { sheet: other }], cased),
        ahead = first.sheet === sheet
      // Both of them read the same story, each from their own side.
      const facts = (said: string) => figures(said.replaceAll('Area 51', '')).join()
      assert.equal(facts(text), facts(back), text + ' ' + back)
      if (night.paid(sheet) !== night.paid(other)) {
        const held = ahead ? other : sheet
        assert.equal(facts(text), n(night.stuck(held).at(-1)!.short), text)
        assert.ok(text.includes(night.crew(day)[held.stop]), text)
        assert.match(text, ahead ? /Smoky Pigeon was/ : /you were/i, text)
        kinds.add('vaults')
      } else if (sheet.alarms !== other.alarms) {
        assert.equal(facts(text), '', text)
        kinds.add('alarms')
      } else {
        const more = Math.abs(night.aimed(sheet, cased) - night.aimed(other, cased))
        assert.equal(facts(text), more ? n(more) : '', text)
        if (more) assert.match(text, ahead ? /your balls|yours|your/i : /Smoky Pigeon’s/, text)
        kinds.add('balls')
      }
    }
  assert.equal(kinds.size, 3, [...kinds].join())
  assert.equal(
    night.between(goes[0].sheet, { name, sheet: goes[0].sheet }, cased),
    'The very same go, ball for ball.',
  )
})

test('a night says what it has: where it goes, its rule and a name', () => {
  const days = nights('2026-12-25', 120),
    said = days.map(night.special)
  for (const [i, text] of said.entries()) {
    const plan = job.tour(night.seed(days[i]), job.tonight),
      last = plan.at(-1)!
    // It is printed after "Tomorrow:" as well.
    assert.match(text, /^[A-Z][^.!]*\.$/, text)
    assert.doesNotMatch(text, /tonight|tomorrow|undefined/i, text)
    assert.ok(text.includes(night.crew(days[i])[2]) && text.includes(venues[last.venue].name), text)
    // Its figures are the ones on the card of the rule.
    const card = figures(job.rule(last).replace('×5', ''))
    for (const figure of figures(text.replaceAll('Area 51', ''))) assert.ok(card.includes(figure), text)
  }
  // The names come round in ten nights, and until then no sentence does.
  for (const i of said.keys()) assert.equal(new Set(said.slice(i, i + 10)).size, said.slice(i, i + 10).length)
})
