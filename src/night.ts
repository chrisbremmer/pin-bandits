// Tonight's job: the same three vaults and the same three names for everybody who
// opens the Job on one date, a link that carries what somebody did there, and the
// words for it. No server stands behind any of this. The date makes the job, and a
// link is played through again before a word of it is believed. Nothing in this file
// touches the page, the bank or a clock.
import { alphabet, code, extra, table } from './challenge'
import { draw } from './games/setup'
import * as job from './job'
import { first, isAlias, second } from './names'
import { shift } from './payroll'
import { advance, start, type Game, type Mode } from './rules'
import { shoot, type Shoot } from './shot'
import * as tin from './tin'
import { count, dateline, list, low, nth } from './today/day'
import { venues } from './tricks'

export { nth }

// ─────────────── the night

/** The date so many days after the first of 1970. */
export const dated = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10)
/** Whether this is a calendar day, written as the league writes one. */
export const isDay = (day: unknown): day is string =>
  typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) && nth(day) > 0 && dated(nth(day)) === day
/** The job of a date: its vaults, boards, marks, watchman, house rules and offers all follow from this. */
export const seed = (day: string) => draw(nth(day), 'tonight', 0, 0, 0x100000000)
/** The night shift in the order the tin has them, before anybody has had a turn. */
const order = tin.next(tin.blank(), shift.length)
/** A night has a scale of its own, which says how many vaults there are. */
const stops = job.stopsOn(job.tonight)
/** The three a date is for, the same for everybody. All thirty come by in ten nights. */
export function crew(day: string) {
  const at = (nth(day) * stops) % order.length
  return order.slice(at, at + stops)
}
/** "25 December" */
export const date = (day: string) => dateline(day).replace(/^\S+ /, '')

// ─────────────── the link

/** One go at a night's job, and whose it was. */
export interface Go {
  day: string
  name: string
  sheet: job.Sheet
}
// A chat makes something else of two ~ or _ in a row, and cuts others off. So a link has letters and
// digits alone, with dots between its parts.
const letters = alphabet.slice(0, 62)
const common = ['drop', 'choose', 'pick', 'steer', 'volley', 'respin']
const known = [...table, ...extra].filter(Boolean),
  often = known.filter((a) => common.includes(a.type))
/** Everything that can be done on a job: which of the gadgets on offer, taking it and going, calling
 * it off, and then what a heist knows. A letter of a link is a place in this list, so another
 * order of it is another edition. */
const moves: (number | job.Input)[] = [
  0,
  1,
  2,
  { type: 'go' },
  { type: 'quit' },
  ...often,
  ...known.filter((a) => !often.includes(a)),
]
// The last letter says that another follows. What comes up most does without.
const more = letters.length - 1
const spelt = new Map(
  moves.map((move, at) => [sign(move), at < more ? letters[at] : letters[more] + letters[at - more]]),
)
function sign(move: number | job.Input) {
  if (typeof move === 'number') return 'card ' + move
  return move.type === 'go' || move.type === 'quit' || move.type === 'gadget' ? move.type : code(move)
}
/** A number for a text. The modulus is a prime, so that one changed character never leaves it as it was. */
const mark = (text: string) => [...text].reduce((n, c) => (n * 131 + c.charCodeAt(0)) % 14776331, 7)
/** Four letters over everything before them. */
const seal = (text: string) =>
  [62 ** 3, 62 ** 2, 62, 1].map((unit) => letters[Math.floor(mark(text) / unit) % 62]).join('')
const over = (s: job.Sheet) => s.state === 'done' || s.state === 'off'

/** What a player did on a job, a letter or two an input. */
function written({ seed, inputs }: job.Sheet) {
  let kit: string[] = []
  return inputs
    .map((input) => {
      if (input.type !== 'gadget') return spelt.get(sign(input))
      const at = job.offer({ seed, stop: kit.length, kit }).indexOf(input.id)
      kit = [...kit, input.id]
      return spelt.get(sign(at))
    })
    .join('')
}
/** The end of an address that holds a whole go: the edition, the night, the scale, the
 * places of the sender's name in its two lists, and every input. No score is in it. */
export function pack({ day, name, sheet }: Go): string {
  if (!over(sheet) || sheet.seed !== seed(day) || !isAlias(name)) throw Error('Finish a night to send it')
  const [a, b] = name.split(' ')
  const head = [sheet.tier, first.indexOf(a), second.indexOf(b)].map((n) => letters[n]).join('')
  const text = `#job.${job.edition}.${nth(day).toString(36)}.${head}${written(sheet)}`
  return text + seal(text)
}
/** The same go, whoever has signed it. */
export const same = (a: job.Sheet, b: job.Sheet) => a.tier === b.tier && written(a) === written(b)

export const broken = 'That link is not whole, so it could not be opened.'
export const foreign = 'That link is from another edition of the Job, so it could not be opened.'
const shape = /^#job\.([a-z0-9-]+)\.([0-9a-z]{3})\.([0-9a-zA-Z]{10,400})$/
/** Whether an address was sent by somebody. The Job's own ends before the dot. */
export const sent = (hash: string) => hash.startsWith('#job.')
/** Whether a link is one of this edition's, before the trouble of playing it. */
export const ours = (hash: unknown): hash is string =>
  typeof hash === 'string' && shape.exec(hash)?.[1] === job.edition

/** The go a link holds, played through from its first ball. Whatever does not come out as a
 * whole job, written as this file writes it, is refused in words that can be shown. */
export function unpack(hash: string, shots: Shoot = shoot): Go {
  // An older one was spelt in other signs, and is known by its edition all the same.
  const [, edition] = /^#job\.([a-z0-9-]+)\./.exec(hash) ?? []
  if (edition && edition !== job.edition) throw Error(foreign)
  try {
    const [, , night, body] = shape.exec(hash)!
    if (seal(hash.slice(0, -4)) !== hash.slice(-4)) throw Error()
    const day = dated(parseInt(night, 36)),
      dealt = seed(day),
      [tier, a, b] = [...body.slice(0, 3)].map((c) => letters.indexOf(c)),
      log = body.slice(3, -4)
    // A night has one scale. A job of one's own is nobody else's business.
    if (tier !== job.tonight) throw Error()
    const inputs: job.Input[] = [],
      kit: string[] = []
    for (let i = 0; i < log.length; i++) {
      let at = letters.indexOf(log[i])
      if (at === more) at += letters.indexOf(log[++i])
      const move = moves[at]
      if (typeof move !== 'number') inputs.push(move)
      else {
        const id = job.offer({ seed: dealt, stop: kit.length, kit })[move]
        kit.push(id)
        inputs.push({ type: 'gadget', id })
      }
    }
    const go = { day, name: first[a] + ' ' + second[b], sheet: job.replay(dealt, tier, inputs, shots) }
    // Half a job, or another spelling of a whole one, does not come out as it went in.
    if (pack(go) !== hash) throw Error()
    // While the table is at hand. The words for it are then ready without a ball being worked out.
    deals(go.sheet, shots)
    return go
  } catch {
    throw Error(broken)
  }
}

// ─────────────── a go, ball by ball

/** One deal of a vault as it was played. The sheet has no more than its sum. */
export interface Deal {
  stop: number
  target: number
  score: number
  /** What each of its balls scored, and how many of the two marks it struck. */
  balls: { points: number; marks: number }[]
  /** The room after them, if it came to one. */
  mode: Mode | null
}
const played = new Map<string, Deal[]>()
/** Every deal of a go in the order played, from the inputs alone. Give it the table where there
 * is one, as `unpack` is given it. A link that was unpacked has been played already. */
export function deals(sheet: job.Sheet, shots: Shoot = shoot): Deal[] {
  const key = [sheet.seed, sheet.tier, written(sheet)].join()
  const known = played.get(key)
  if (known) return known
  const all: Deal[] = []
  let s = job.open(sheet.seed, sheet.tier),
    g: Game | undefined
  for (const input of sheet.inputs) {
    if (input.type === 'gadget') {
      s = job.pick(s, input.id)
      continue
    }
    const v = job.vault(s, shots)
    g ??= start(v.seed, undefined, v.twist)
    if (input.type === 'go' || input.type === 'quit') s = job[input.type](job.settle(s, g, shots), shots)
    else {
      g = advance(g, input)
      if (g.phase !== 'done') continue
      s = job.settle(s, g, shots)
    }
    const { events, mode, landed } = g,
      { stop, score, target } = s.log.at(-1)!
    const balls = landed.map((_, ball) => {
      const lines = events.filter((e) => e.action === ball)
      return {
        points: lines.reduce((n, e) => n + e.points, 0),
        marks: lines.filter((e) => e.label.startsWith('Marked ')).length,
      }
    })
    all.push({ stop, target, score, balls, mode })
    g = undefined
  }
  played.set(key, all)
  return all
}
const made = ({ balls }: Deal) => balls.reduce((n, ball) => n + ball.points, 0)
/** What the balls alone made on the vaults that were cracked. What a last room paid is luck. */
export const aimed = (sheet: job.Sheet, shots?: Shoot) =>
  deals(sheet, shots)
    .filter((d) => d.score >= d.target)
    .reduce((n, d) => n + made(d), 0)

/** Which of two goes went better: more vaults cracked, then fewer alarms, then the points of the
 * balls alone. Above 0 it is the first. */
function against(a: job.Sheet, b: job.Sheet, shots?: Shoot) {
  return paid(a) - paid(b) || b.alarms - a.alarms || aimed(a, shots) - aimed(b, shots)
}
/** Goes at one job in the order of how they went, the best first. */
export const ranked = <T extends { sheet: job.Sheet }>(goes: T[], shots?: Shoot): T[] =>
  [...goes].sort((a, b) => against(b.sheet, a.sheet, shots))
/** How two players stand over the nights that both have finished, so that a night somebody missed
 * costs nothing: how many those are, and who did better on how many. The rest went alike. */
export function standing(mine: Record<string, job.Sheet>, theirs: Record<string, job.Sheet>, shots?: Shoot) {
  const both = Object.keys(mine).filter((day) => theirs[day] && over(mine[day]) && over(theirs[day])),
    better = both.map((day) => against(mine[day], theirs[day], shots))
  return {
    nights: both.length,
    mine: better.filter((n) => n > 0).length,
    theirs: better.filter((n) => n < 0).length,
  }
}
/** What every vault that held was short of, in the order they rang. On a job that is off the last
 * of them is the one that ended it. */
export const stuck = (sheet: job.Sheet) =>
  sheet.log.filter((e) => !job.cracked(e)).map(({ stop, score, target }) => ({ stop, short: target - score }))

const nightOf = new Map<number, string | undefined>()
/** The night a job was dealt for, if it was for one. A sheet has the seed and not the date. */
function dayOf({ seed: dealt, tier }: job.Sheet) {
  if (tier === job.tonight && !nightOf.has(dealt)) {
    let n = 20800
    while (n < 46656 && seed(dated(n)) !== dealt) n++
    nightOf.set(dealt, n < 46656 ? dated(n) : undefined)
  }
  return nightOf.get(dealt)
}

// ─────────────── the words

const figure = (n: number) => n.toLocaleString('en-US')
export const paid = (s: job.Sheet) => s.log.filter(job.cracked).length
const all = (n: number) => (n === stops ? 'all ' + low(stops) : low(n))
/** How far a go got: "all three paid, 6,460". */
const outcome = (s: job.Sheet) =>
  `${paid(s) === stops ? all(stops) : low(paid(s)) + ' of ' + low(stops)} paid, ${figure(job.take(s))}`

/** What a friend's go came to, for somebody whose own is still to come. */
export const heard = ({ name, sheet }: Pick<Go, 'name' | 'sheet'>) =>
  paid(sheet)
    ? `${name} has done this job: ${outcome(sheet)}.`
    : `${name} has done this job, and the bells rang before anybody was paid.`

/** One of several ways to say a thing, by the date and a name. Their number is a prime, so nobody is
 * spoken of in the same way two nights running, and each name goes round them in steps of its own. */
const turn = (ways: string[], day: string, name = '') => {
  const [step, from] = [first, second].map((all, i) => all.indexOf(name.split(' ')[i]) + 1)
  return ways[(nth(day) * (1 + (step % (ways.length - 1))) + from) % ways.length]
}
/** The same for a chat, where the line before may be anybody's. A night has half of the ways, and which
 * of them a go gets is up to its `key`. The night after has only others, so nothing is said in the
 * same way two nights running, whoever sends it. */
const anew = (ways: string[], day: string, key: number) => {
  const half = ways.length >> 1
  return ways[(nth(day) * half + (key % half)) % ways.length]
}
/** A go, told by whoever played it. The name under it may come along and changes nothing. */
type Teller = Pick<Go, 'day' | 'sheet'> & { name?: string }
const capital = (text: string) => text[0].toUpperCase() + text.slice(1)
/** Which of its balls opened a vault, or none and so the room after them, and what was still
 * missing before that. */
function fell({ balls, target }: Deal) {
  let missing = target
  for (const [i, { points }] of balls.entries()) {
    if (points >= missing) return { ball: i + 1, missing }
    missing -= points
  }
  return { ball: 0, missing }
}
/** What stands out on a go that is over. A number that was missing is the true one, and nothing
 * else in the sentence goes by how large it is. */
function told({ day, sheet }: Teller, shots?: Shoot): string {
  if (sheet.state === 'off') {
    const { stop, short } = stuck(sheet).at(-1)!
    return `${figure(short)} short at ${crew(day)[stop]}’s`
  }
  const end = deals(sheet, shots).at(-1)!,
    { ball, missing } = fell(end),
    at = where(sheet, end.stop),
    left = figure(missing),
    spare = ball && 4 - ball,
    tense = sheet.alarms === job.alarms - 1
  const ways = !ball
    ? end.mode === 'dynamite'
      ? [
          `the last ${left} out of a safe`,
          `${left} short until the right safe`,
          `a safe had the last ${left}`,
        ]
      : [
          `the last ${left} in the Getaway`,
          `${left} short until the Getaway`,
          `the Getaway had the last ${left}`,
        ]
    : end.balls[ball - 1].marks > 1
      ? [
          `${at} with both marks on the last ball`,
          'both marks on the very last ball',
          `the last ${left} on the last ball`,
        ]
      : [`${at} on the last ball`, 'down to the very last ball', `the last ${left} on the last ball`]
  const how = spare
    ? `${at} with ${spare > 1 ? low(spare) + ' balls' : 'a ball'} to spare`
    : anew(ways, day, 0)
  if (tense) return spare ? 'two alarms and still through' : `two alarms, then ${how}`
  return sheet.alarms ? how : anew(['not one alarm', `no alarm, ${how}`], day, 0)
}
/** Where a vault of a job is. */
const where = ({ seed, tier }: job.Sheet, stop: number) => venues[job.tour(seed, tier)[stop].venue].name
/** The best thing that happened on a go, in a few words that start small, have no stop and are
 * nobody's in particular. Of one that ended early it is where, and what was missing. Nothing
 * for a go that is still on. */
export function story(sheet: job.Sheet, shots?: Shoot): string {
  // A job of one's own has no date, and no names here to say where it ended.
  const day = dayOf(sheet) ?? (sheet.state === 'done' ? dated(sheet.seed % 20000) : '')
  return day && over(sheet) ? told({ day, sheet }, shots) : ''
}

/** What goes in a chat ahead of the link, as whoever sends it would put it: the game by its name, because
 * a stranger may read it, how the job went, and that a friend has the same vaults and one go. */
export function line(go: Teller, tonight: boolean, shots?: Shoot) {
  const { day, sheet } = go,
    game = `Pin Bandits ${tonight ? 'tonight' : 'for ' + date(day)}`,
    points = figure(job.take(sheet)) + ' points',
    three = low(stops),
    done = low(paid(sheet)),
    what = told(go, shots),
    at = where(sheet, sheet.stop),
    key = mark(written(sheet))
  // What sounds alike has the same place in the first two lists.
  const went =
    sheet.state === 'done'
      ? [
          `${game}: all ${three} cracked, ${points}, ${what}`,
          `Cracked all ${three} in ${game}, ${points}. ${capital(what)}`,
          `${capital(what)}: all ${three} cracked in ${game}, ${points}`,
          `${points} in ${game} and all ${three} cracked. ${capital(what)}`,
          `${capital(three)} out of ${three} cracked in ${game}, ${what}. ${points}`,
          `${game}. ${capital(what)}. All ${three} cracked, ${points}`,
          `${game}, ${points}. All ${three} cracked, ${what}`,
          `Got into all ${three} in ${game}, ${what}. Cracked for ${points}`,
          `${points}, ${what}, and all ${three} cracked in ${game}`,
          `All ${three} cracked, ${what}. ${game}, ${points}`,
          `In ${game} I cracked all ${three}, ${points}. ${capital(what)}`,
        ]
      : paid(sheet)
        ? [
            `${game}: ${done} cracked, ${points}, then ${what}`,
            `Cracked ${done} in ${game}, then ended ${what}. ${points}`,
            `${capital(what)}, and that was ${game}. ${capital(done)} cracked, ${points}`,
            `${points} in ${game}, ${done} cracked and ${what}`,
            `${capital(done)} out of ${three} cracked in ${game}, ${points}, ${what}`,
            `${at} stopped me in ${game}, ${what.split(' at ')[0]}. ${capital(done)} cracked, ${points}`,
            `${game}, ${points}. ${capital(done)} cracked, then ${what}`,
            `Got into ${done} in ${game}, then ${what}. Cracked for ${points}`,
            `The third alarm in ${game} found me ${what}. ${capital(done)} cracked, ${points}`,
            `${capital(done)} cracked, then ${what}. ${game}, ${points}`,
            `In ${game} I cracked ${done}, ${points}, and ended ${what}`,
          ]
        : [
            // Nothing else on such a line says what the number counts.
            `${game}: none cracked, ${what}`,
            `Cracked nothing in ${game}. It ended ${what}`,
            `${at} stopped me in ${game}, ${what}. None cracked`,
          ].map((text) => text.replace(' short', ' points short'))
  // How long it takes is what a stranger asks first, and the whole has to stay short.
  const you = [
    'Same vaults, five minutes, one go counts:',
    `${capital(three)} vaults, five minutes, one go counts:`,
    'The same vaults, five minutes, one go counts:',
    'Your vaults too, five minutes, one go counts:',
    'The vaults take five minutes, one go counts:',
    `Same ${three} vaults, five minutes, one go counts:`,
    `Five minutes, ${three} vaults, one go counts:`,
    'Five minutes for the same vaults, one go counts:',
    'Five minutes, the same vaults, one go counts:',
    'These vaults, five minutes, one go counts:',
    'Now you, same vaults, five minutes, one go counts:',
  ]
  return `${anew(went, day, key)}. ${anew(you, day, Math.floor(key / 5))}`
}

/** One vault of a go: what it took, or nothing where it held or nobody got to it, and the alarms it rang. */
export const vaults = (s: job.Sheet) =>
  Array.from({ length: stops }, (_, stop) => {
    const here = s.log.filter((e) => e.stop === stop)
    return { took: here.find(job.cracked)?.score, rang: here.filter((e) => !job.cracked(e)).length }
  })

/** One line over goes that stand side by side. Who got how far and who took more, and nobody is laughed at. */
export function sum(mine: job.Sheet, friends: Pick<Go, 'name' | 'sheet'>[]) {
  const goes = [{ name: 'You', sheet: mine }, ...friends]
  if (goes.length > 2) {
    const full = goes.filter((g) => paid(g.sheet) === stops).length,
      most = Math.max(...goes.map((g) => job.take(g.sheet))),
      top = goes.filter((g) => job.take(g.sheet) === most).map((g) => g.name)
    const far =
      full === goes.length ? ` and paid ${all(stops)}` : full ? `, and ${low(full)} paid ${all(stops)}` : ''
    return `${count(goes.length)} of you have done this job${far}.${most ? ` ${list(top)} took the most, ${figure(most)}.` : ''}`
  }
  const [{ name, sheet }] = friends,
    [a, b] = [paid(mine), paid(sheet)],
    more = job.take(mine) - job.take(sheet)
  const did = (who: string, n: number) => `${who} paid ${n ? all(n) : 'nobody yet'}`
  if (a !== b)
    return `${a > b ? `${did('You', a)}, and ${did(name, b)}` : `${did(name, b)}, and ${did('you', a)}`}.`
  if (!a) return `The ${low(stops)} are still owed, by both of you.`
  return `Both paid ${all(a)}. ${more ? `${more > 0 ? 'You' : name} took ${figure(Math.abs(more))} more.` : 'You took the same, to the point.'}`
}

const times = ['not once', 'once', 'twice', 'three times']
const rung = (n: number) => (n ? `with ${low(n)} alarm${n === 1 ? '' : 's'}` : 'without an alarm')
/** Two goes at one job in one sentence, by what decided it: the vault that only one of them got into,
 * the place that rang for one and not for the other, or what their balls made. */
export function between(mine: job.Sheet, { name, sheet }: Pick<Go, 'name' | 'sheet'>, shots?: Shoot): string {
  const day = dayOf(mine) ?? '1970-01-01',
    ahead = against(mine, sheet, shots),
    say = (...ways: string[]) => capital(turn(ways, day, name))
  if (!ahead)
    return same(mine, sheet) ? 'The very same go, ball for ball.' : 'Nothing between you, not a point.'
  const [won, held] = ahead > 0 ? [mine, sheet] : [sheet, mine],
    [who, whom] = ahead > 0 ? ['you', name] : [name, 'you'],
    whose = who === 'you' ? 'your' : who + '’s',
    [were, was] = whom === 'you' ? ['you were', 'you'] : [whom + ' was', whom]
  const end = held.state === 'off' ? `${crew(day)[held.stop]}’s` : ''
  if (paid(won) !== paid(held)) {
    const into = deals(won, shots).find((d) => d.stop === held.stop && d.score >= d.target)!,
      { ball } = fell(into),
      { short } = stuck(held).at(-1)!
    const how = ball
      ? ball === 4
        ? 'on the last ball'
        : `with ${ball === 3 ? 'a ball' : low(4 - ball) + ' balls'} to spare`
      : into.mode === 'dynamite'
        ? 'with the right safe'
        : 'by way of the Getaway'
    return say(
      `${end} vault decided it: ${who} got in ${how}, and ${were} ${figure(short)} short.`,
      `${who} got into ${end} ${how}, where ${were} ${figure(short)} short.`,
      `${were} ${figure(short)} short at ${end}, and ${who} got in ${how}.`,
    )
  }
  // The vault that made the most of the difference, of those that both have cracked.
  const most = (of: (s: job.Sheet, stop: number) => number) =>
    Array.from({ length: paid(won) }, (_, stop) => of(won, stop) - of(held, stop)).reduce(
      (top, n, stop, all) => (n > all[top] ? stop : top),
      0,
    )
  if (won.alarms !== held.alarms) {
    const alarms = (s: job.Sheet, stop: number) =>
        s.log.filter((e) => e.stop === stop && !job.cracked(e)).length,
      stop = most((s, at) => -alarms(s, at))
    return say(
      `you both cracked ${all(stops)}, and ${inside(where(won, stop))} made the difference: it rang ${times[alarms(held, stop)]} for ${was} and ${times[alarms(won, stop)]} for ${who}.`,
      `${all(stops)} for both of you, ${who} ${rung(won.alarms)} and ${was} with ${low(held.alarms)}.`,
    )
  }
  const more = figure(Math.abs(aimed(won, shots) - aimed(held, shots))),
    stop = most((s, at) => made(deals(s, shots).find((d) => d.stop === at && d.score >= d.target)!))
  return end
    ? say(
        `${end} stopped you both, and on the way there ${whose} balls had made ${more} more.`,
        `you both ended at ${end}, after ${whose} balls had made ${more} more.`,
      )
    : say(
        `you both cracked ${all(stops)} ${rung(won.alarms)}, and ${whose} balls made ${more} more, thanks to ${inside(where(won, stop))}.`,
        `nothing in it but the balls, and ${who === 'you' ? 'yours' : whose} made ${more} more, most of all ${at(where(won, stop))}.`,
      )
}
/** A place inside a sentence, and with the word that goes before it. */
const inside = (place: string) => place.replace(/^The /, 'the ')
const at = (place: string) => (/Vegas|Underworld/.test(place) ? 'in ' : 'at ') + inside(place)

/** What the rule of a night's last vault comes to, for somebody who has not seen its card. */
const rules: Record<string, string> = {
  'dead-centre': 'the middle cup pays 150 and the corners 10',
  'crooked-floor': 'the floor leans right and the right corner pays 200',
  'wrecking-crew': 'every cup pays 50 and the machines five times over',
  'cut-the-power': 'all three bolts together bring 250 more',
  'steady-hands': 'one nudge has to do for all four balls',
  'demolition-night': 'three bolts open Dynamite at 300%',
}
/** What a night has that others have not, in one sentence: its places, the name at the end of its list
 * and the rule of the last vault. It is as true of tomorrow as of tonight. */
export function special(day: string): string {
  const plan = job.tour(seed(day), job.tonight),
    [from, by, to] = plan.map(({ venue }) => venues[venue].name),
    who = crew(day).at(-1)!,
    rule = rules[plan.at(-1)!.contract!.id]
  return capital(
    turn(
      [
        `from ${inside(from)} by way of ${inside(by)} to ${inside(to)} for ${who}, where ${rule}.`,
        `${who} is last on the list, ${at(to)}, where ${rule}.`,
        `it starts ${at(from)} and ends for ${who} ${at(to)}, where ${rule}.`,
      ],
      day,
    ),
  )
}
