// Tonight's job: the same five vaults and the same five names for everybody who
// opens the Job on one date, a link that carries what somebody did there, and the
// words for it. No server stands behind any of this. The date makes the job, and a
// link is played through again before a word of it is believed. Nothing in this file
// touches the page, the bank or a clock.
import { alphabet, code, extra, table } from './challenge'
import { draw } from './games/setup'
import * as job from './job'
import { first, isAlias, second } from './names'
import { shift } from './payroll'
import { shoot, type Shoot } from './shot'
import * as tin from './tin'
import { count, dateline, list, low, nth } from './today/day'

export { nth }

// ─────────────── the night

const dated = (n: number) => new Date(n * 86400000).toISOString().slice(0, 10)
/** Whether this is a calendar day, written as the league writes one. */
export const isDay = (day: unknown): day is string =>
  typeof day === 'string' && /^\d{4}-\d\d-\d\d$/.test(day) && nth(day) > 0 && dated(nth(day)) === day
/** The job of a date: its vaults, boards, marks, watchman, house rules and offers all follow from this. */
export const seed = (day: string) => draw(nth(day), 'tonight', 0, 0, 0x100000000)
/** The night shift in the order the tin has them, before anybody has had a turn. */
const order = tin.next(tin.blank(), shift.length)
/** The five a date is for, the same for everybody. All thirty come by in six nights. */
export function crew(day: string) {
  const at = (nth(day) * job.stops) % order.length
  return order.slice(at, at + job.stops)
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
// A job has three inputs more than a heist has: which of the gadgets on offer, taking
// it and going, and calling it off. Their letters are ones the code of a heist leaves empty.
const cards = 'lmn',
  gone = 'o',
  called = 'p'
/** Four letters over everything before them. The modulus is a prime, so that one changed
 * character never leaves them as they were. */
function seal(text: string) {
  let n = 7
  for (const c of text) n = (n * 131 + c.charCodeAt(0)) % 16777213
  return [18, 12, 6, 0].map((at) => alphabet[(n >> at) & 63]).join('')
}
const over = (s: job.Sheet) => s.state === 'done' || s.state === 'off'

/** What a player did on a job, a letter or two an input. */
function written({ seed, inputs }: job.Sheet) {
  let kit: string[] = []
  return inputs
    .map((input) => {
      if (input.type === 'go') return gone
      if (input.type === 'quit') return called
      if (input.type !== 'gadget') return code(input)
      const at = job.offer({ seed, stop: kit.length, kit }).indexOf(input.id)
      kit = [...kit, input.id]
      return cards[at]
    })
    .join('')
}
/** The end of an address that holds a whole go: the edition, the night, the scale, the
 * places of the sender's name in its two lists, and every input. No score is in it. */
export function pack({ day, name, sheet }: Go): string {
  if (!over(sheet) || sheet.seed !== seed(day) || !isAlias(name)) throw Error('Finish a night to send it')
  const [a, b] = name.split(' ')
  const head = [sheet.tier, first.indexOf(a), second.indexOf(b)].map((n) => alphabet[n]).join('')
  const text = `#job.${job.edition}.${nth(day).toString(36)}.${head}${written(sheet)}`
  // On a letter at the end, so that a chat keeps the punctuation before it.
  return text + seal(text) + 'z'
}
/** The same go, whoever has signed it. */
export const same = (a: job.Sheet, b: job.Sheet) => a.tier === b.tier && written(a) === written(b)

export const broken = 'That link is not whole, so it could not be opened.'
export const foreign = 'That link is from another edition of the Job, so it could not be opened.'
const shape = /^#job\.([a-z0-9-]+)\.([0-9a-z]{3})\.([0-9a-zA-Z_~!-]{10,400})z$/
/** Whether an address was sent by somebody. The Job's own ends before the dot. */
export const sent = (hash: string) => hash.startsWith('#job.')
/** Whether a link is one of this edition's, before the trouble of playing it. */
export const ours = (hash: unknown): hash is string =>
  typeof hash === 'string' && shape.exec(hash)?.[1] === job.edition

/** The go a link holds, played through from its first ball. Whatever does not come out as a
 * whole job, written as this file writes it, is refused in words that can be shown. */
export function unpack(hash: string, shots: Shoot = shoot): Go {
  const [, edition, night, body] = shape.exec(hash) ?? []
  if (edition && edition !== job.edition) throw Error(foreign)
  try {
    if (seal(hash.slice(0, -5)) !== hash.slice(-5, -1)) throw Error()
    const day = dated(parseInt(night, 36)),
      dealt = seed(day),
      [tier, a, b] = [...body.slice(0, 3)].map((c) => alphabet.indexOf(c)),
      log = body.slice(3, -4)
    const inputs: job.Input[] = [],
      kit: string[] = []
    for (let i = 0; i < log.length; i++) {
      const card = cards.indexOf(log[i])
      if (card >= 0) {
        const id = job.offer({ seed: dealt, stop: kit.length, kit })[card]
        kit.push(id)
        inputs.push({ type: 'gadget', id })
      } else if (log[i] === gone) inputs.push({ type: 'go' })
      else if (log[i] === called) inputs.push({ type: 'quit' })
      else inputs.push(log[i] === '!' ? extra[alphabet.indexOf(log[++i])] : table[alphabet.indexOf(log[i])])
    }
    const go = { day, name: first[a] + ' ' + second[b], sheet: job.replay(dealt, tier, inputs, shots) }
    // Half a job, or another spelling of a whole one, does not come out as it went in.
    if (pack(go) !== hash) throw Error()
    return go
  } catch {
    throw Error(broken)
  }
}

// ─────────────── the words

const figure = (n: number) => n.toLocaleString('en-US')
/** The three scales for somebody who has never heard their names. */
export const scales = ['first', 'middle', 'hardest']
export const paid = (s: job.Sheet) => s.log.filter(job.cracked).length
const all = (n: number) => (n === job.stops ? 'all five' : low(n))
/** How far a go got: "all five paid, 9,460". */
const outcome = (s: job.Sheet) =>
  `${paid(s) === job.stops ? 'all five' : low(paid(s)) + ' of five'} paid, ${figure(job.take(s))}`

/** What a friend's go came to, for somebody whose own is still to come. */
export const heard = ({ name, sheet }: Pick<Go, 'name' | 'sheet'>) =>
  paid(sheet)
    ? `${name} has done this job: ${outcome(sheet)}.`
    : `${name} has done this job, and the bells rang before anybody was paid.`

/** What goes in a chat ahead of the link. It says how the job went, and nothing about how it is
 * done or how much a vault that held was short of. */
export function line({ day, sheet }: Pick<Go, 'day' | 'sheet'>, tonight: boolean) {
  const rang = sheet.alarms ? `${low(sheet.alarms)} alarm${sheet.alarms === 1 ? '' : 's'}` : 'not one alarm'
  const how = paid(sheet)
    ? `${outcome(sheet)}, ${sheet.state === 'off' ? 'and then the third alarm' : rang}`
    : 'three alarms before anybody was paid'
  return `${tonight ? 'Tonight’s job,' : 'The job of'} ${date(day)}: ${how}, on the ${scales[sheet.tier]} scale. The same five vaults are waiting for you:`
}

/** One vault of a go: what it took, or nothing where it held or nobody got to it, and the alarms it rang. */
export const vaults = (s: job.Sheet) =>
  Array.from({ length: job.stops }, (_, stop) => {
    const here = s.log.filter((e) => e.stop === stop)
    return { took: here.find(job.cracked)?.score, rang: here.filter((e) => !job.cracked(e)).length }
  })

/** One line over goes that stand side by side. Who got how far and who took more, and nobody is laughed at. */
export function sum(mine: job.Sheet, friends: Pick<Go, 'name' | 'sheet'>[]) {
  const goes = [{ name: 'You', sheet: mine }, ...friends]
  if (goes.length > 2) {
    const full = goes.filter((g) => paid(g.sheet) === job.stops).length,
      most = Math.max(...goes.map((g) => job.take(g.sheet))),
      top = goes.filter((g) => job.take(g.sheet) === most).map((g) => g.name)
    const far = full === goes.length ? ' and paid all five' : full ? `, and ${low(full)} paid all five` : ''
    return `${count(goes.length)} of you have done this job${far}.${most ? ` ${list(top)} took the most, ${figure(most)}.` : ''}`
  }
  const [{ name, sheet }] = friends,
    [a, b] = [paid(mine), paid(sheet)],
    more = job.take(mine) - job.take(sheet)
  const scale =
    mine.tier === sheet.tier
      ? ''
      : `, you on the ${scales[mine.tier]} scale and ${name} on the ${scales[sheet.tier]}`
  const did = (who: string, n: number) => `${who} paid ${n ? all(n) : 'nobody yet'}`
  if (a !== b)
    return `${a > b ? `${did('You', a)}, and ${did(name, b)}` : `${did(name, b)}, and ${did('you', a)}`}${scale}.`
  if (!a) return `The five are still owed, by both of you${scale}.`
  return `Both paid ${all(a)}${scale}. ${more ? `${more > 0 ? 'You' : name} took ${figure(Math.abs(more))} more.` : 'You took the same, to the point.'}`
}
