// The parts of a night that need no page: what to do next, what changed while
// you were out, whose wages are inside and what goes in the group chat.
import type { Daily, Face, Glass, Kind, Odds, Result, Sum, Table, Week } from '../league'
import { nightly, owed } from '../payroll'
import { wanted } from './glass'

const many =
  'No One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen Twenty Twenty-one Twenty-two Twenty-three Twenty-four Twenty-five Twenty-six Twenty-seven Twenty-eight Twenty-nine Thirty'.split(
    ' ',
  )
/** A small number in words, to begin a sentence with. */
export const count = (n: number) => many[n] ?? String(n)
export const low = (n: number) => count(n).toLowerCase()

/** Where a player is in the night. The main button follows from this alone. */
export type Step = 'look' | 'looking' | 'sign' | 'glass' | 'cracking' | 'done'
export function step(at: {
  stage: Daily['stage']
  /** A run of this night is under way, in this browser or at the league. */
  playing?: Kind
  /** Both balls of a look are thrown, and nobody has signed for them. */
  unsigned?: boolean
}): Step {
  if (at.unsigned) return 'sign'
  if (at.stage === 'look') return at.playing === 'look' ? 'looking' : 'look'
  // A vault that held can be gone back for, so a night that is done can have a run on it.
  return at.playing === 'crack' ? 'cracking' : at.stage
}
/** The main button's words, and the ticket's. A finished night has no button. */
export const orders: Record<Step, string> = {
  look: 'Look round',
  looking: 'Back to your look',
  sign: 'Sign your chalk',
  glass: 'Read the chalk',
  cracking: 'Back to the vault',
  done: 'Done for today',
}

/** Days are counted, not dated, so everybody's paper owes the same person. */
export const nth = (day: string) => Math.round(Date.parse(day + 'T00:00:00Z') / 86400000)
/** The day so many days after another. */
export const after = (day: string, days: number) =>
  new Date((nth(day) + days) * 86400000).toISOString().slice(0, 10)
export const owing = (day: string) => nightly[nth(day) % nightly.length]
export function inside(day: string) {
  const text = owed(owing(day))
  return 'Inside: ' + text[0].toLowerCase() + text.slice(1) + '.'
}
/** How much of the payroll a player has paid. It never goes down. */
export const tally = (paid: number) =>
  paid >= nightly.length
    ? `All ${low(nightly.length)} are paid.`
    : `${count(paid)} of the ${low(nightly.length)} paid so far.`

const rows = ['top', 'middle', 'bottom']
const columns = ['moon', 'star', 'bolt']
const column = (id: number) => Math.floor(id / 3)
/** A symbol by where it stands on the glass: "top moon". */
export const say = (id: number) => rows[id % 3] + ' ' + columns[column(id)]
/** One of a picture's. "The moon" will do where the picture has only one. */
export const the = (id: number, want: number[]) =>
  'the ' + (want.filter((w) => column(w) === column(id)).length > 1 ? say(id) : columns[column(id)])
export const list = (names: string[], and = 'and') =>
  names.length < 2 ? (names[0] ?? '') : names.slice(0, -1).join(', ') + ` ${and} ` + names.at(-1)

/** The half of a vault that starts at this ball. */
// The last number never starts a line by itself.
export const half = (from: number) => `balls ${from + 1} and\u00a0${from + 2}`
// A friend may have lit it on the way to an open lock, and that is sealed until this player
// has been. What nobody has shown is what is missing on the glass.
const nobody = (ids: number[], want: number[]) =>
  `Nobody has shown a way to ${
    ids.length === want.length
      ? 'any of it'
      : list(
          ids.map((id) => the(id, want)),
          'or',
        )
  } yet.`
/** What a look could still do for a crew that has been, for the front page. It goes
 * by symbol, never by ball: where to look is not the paper's to say. Somebody `fresh`
 * has never seen a way to light anything, and is not asked for a shorter one. */
export function errand(
  { seen, looks, job, rules }: Pick<Daily, 'seen' | 'looks' | 'job' | 'rules'>,
  crew: string,
  fresh = false,
) {
  const n = looks.length || seen[0] + seen[1]
  if (!n) return 'Nobody has looked yet. You would be the first.'
  if (job?.way && !fresh)
    return `Every symbol has been found. Nobody has shown a way ${job.way === 'any' ? 'to light them all' : 'in fewer balls'} yet.`
  // Friends go by name. A stranger only hears how many there are.
  const been = `${looks.length ? everybody(looks) : `${count(n)} of ${crew}`} ${n === 1 ? 'has' : 'have'} looked.`
  return job?.missing ? `${been} ${nobody(job.missing, wanted({ twist: rules }))}` : been
}
/** What is left of that for whoever is looking now. */
export function unfound({ job, rules }: Pick<Daily, 'job' | 'rules'>, lit: number[]) {
  const left = job?.missing?.filter((id) => !lit.includes(id)) ?? []
  return left.length ? ' ' + nobody(left, wanted({ twist: rules })) : ''
}

/** Stand-ins are labelled wherever they are named. */
export const named = (who: { name: string; standin?: boolean }) =>
  who.name + (who.standin ? ' (stand-in)' : '')
/** Several at once, with one label for them all where they are all stand-ins. Of a
 * crowd only two are named. */
export function everybody(who: { name: string; standin?: boolean }[]) {
  const all = who.length > 1 && who.every((p) => p.standin)
  const names = who.map((p) => (all ? p.name : named(p)))
  if (names.length > 4) names.splice(2, names.length, low(names.length - 2) + ' others')
  return list(names) + (all ? ' (stand-ins)' : '')
}
export const balls = (n: number) => low(n) + (n === 1 ? ' ball' : ' balls')

/** What came of a run, in a headline's words. */
export const outcome = (ball: number) => (ball ? 'Cracked on ball ' + ball : 'The vault held')
/** Whose chalk my balls went down: "Two balls on Dot's chalk, one on your own and one
 * where nobody had been." Where ball 1 is everybody's `own` it had no chalk to go down, and
 * is told by itself. */
export function credit(by: Result['by'], me: number, crew: (Face & { you?: boolean })[], own = false) {
  const mine = own && by[0] === null
  const sum = new Map<number | null, number>()
  for (const id of mine ? by.slice(1) : by) sum.set(id, (sum.get(id) ?? 0) + 1)
  const who = (id: number | null) => {
    if (id === null) return 'where nobody had been'
    if (id === me) return 'on your own' + (mine ? ' chalk' : '')
    const friend = id ? (crew.find((r) => r.id === id) ?? { name: 'a friend' }) : { name: 'Mabel' }
    return 'on ' + named({ ...friend, name: friend.name + '’s chalk' })
  }
  const parts = [...sum]
    .sort(([a, n], [b, m]) => Number(a === null) - Number(b === null) || m - n)
    .map(([id, n], i) => (i ? low(n) : count(n) + (n === 1 ? ' ball' : ' balls')) + ' ' + who(id))
  if (mine && !parts.length) return 'Ball 1 was your own, and it was all you needed.'
  return (mine ? 'Ball 1 was your own. ' : '') + list(parts) + '.'
}
/** How much there was to read when somebody went in. Going early is the boast. */
export function chalkOn({ friends, mabel }: Result['on']) {
  // Stand-ins are nobody's friends.
  if (friends) return `from ${low(friends)} ${friends === 1 ? 'other' : 'others'}`
  return mabel ? 'from Mabel' : 'none'
}
type Run = Pick<Result, 'ball' | 'sure'>
/** How many balls a run was better than the most its chalk could promise. 0 is not at
 * all, and `any` that the chalk could promise nothing. */
const better = ({ ball, sure }: Run) =>
  !ball || sure === undefined ? 0 : sure ? Math.max(0, sure - ball) : 'any'
/** How few balls it takes, for whoever has had their go. */
export const par = (ball: number, best?: number) =>
  !best ? '' : ball && ball <= best ? 'Nobody can do it in fewer.' : `It can be done in ${balls(best)}.`
/** What beat the glass, on the card of whoever did it. */
export function brag(run: Run) {
  const n = better(run)
  if (n === 'any') return 'Nobody’s chalk could open it. You did.'
  return n ? `${count(n)} ${n === 1 ? 'ball' : 'balls'} better than the chalk.` : ''
}
/** The same in the crew's table. */
export function beat(run: Run) {
  const n = better(run)
  return n === 'any' ? 'no chalk could open it' : n ? `${low(n)} better than the chalk` : ''
}

/** What a player had read the last time the paper was open. */
export interface Seen {
  day: string
  looks: number[]
  mabel: boolean
  cracks: number[]
  /** What the chalk was good for then. */
  odds?: Pick<Odds, 'now' | 'sure'>
}
export interface Now {
  daily: Daily
  table?: Table
  glass?: Glass
}
const went = (table?: Table) =>
  table && !table.sealed ? table.rows.filter((r) => !r.you && r.ball).map((r) => r.id) : []
export const look = ({ daily, table, glass }: Now): Seen => ({
  day: daily.day,
  looks: daily.looks.map((l) => l.id),
  mabel: !!daily.mabel?.rung,
  cracks: went(table),
  ...(glass ? { odds: { now: glass.odds.now, sure: glass.odds.sure } } : {}),
})
/** What Mabel brought, ball by ball: "two shots for ball 3 and one for ball 4". */
export const shotsFor = (lines: number[]) =>
  list(
    lines
      .flatMap((n, ball) => (n ? [[n, ball + 1]] : []))
      .map(([n, ball], i) => `${low(n)}${i ? '' : n === 1 ? ' shot' : ' shots'} for ball\u00a0${ball}`),
  )
/** One line for each thing that changed since `seen`. Nothing seen of this night
 * is nothing to compare with, so nothing is news. */
export function news(seen: Seen | undefined, now: Now, me: number, time: (at: number) => string): string[] {
  const { daily, table } = now
  if (seen?.day !== daily.day) return []
  const want = wanted({ twist: daily.rules })
  const out: string[] = []
  // Chalk matters until a player has gone in, and results from then on.
  if (daily.stage !== 'done') {
    const halves = [0, 1, 2]
      .map((from) => daily.looks.filter((l) => l.from === from && !seen.looks.includes(l.id)))
      .filter((late) => late.length)
      .sort((a, b) => a.at(-1)!.at - b.at(-1)!.at)
    for (const late of halves) {
      const { from, at } = late.at(-1)!
      const first =
        !daily.looks.some((l) => l.from === from && seen.looks.includes(l.id)) && daily.from !== from
      const looked = first ? `${late.length > 1 ? 'were' : 'was'} the first to look` : 'looked'
      const finds = late
        .filter((l) => l.found?.length)
        .map(
          (l) => `${late.length > 1 ? l.name + ' ' : ''}found ${list(l.found!.map((id) => the(id, want)))}`,
        )
      out.push(
        `${everybody(late)} ${looked} at ${half(from)}${finds.length ? ', and ' + list(finds) : ''}. ${time(at)}.`,
      )
    }
    if (daily.mabel?.rung && !seen.mabel)
      out.push(
        `Mabel has rung from the telephone exchange, with ${shotsFor(daily.mabel.lines)}. She picks them at random.`,
      )
  } else if (table && !table.sealed)
    for (const r of table.rows) {
      // Nobody's name goes in the paper for a vault that held. The crew's table has it.
      if (r.you || !r.ball || seen.cracks.includes(r.id)) continue
      const mine = r.by.filter((id) => id === me).length
      const line = mine === 1 ? ', down your line' : mine ? ', with ' + balls(mine) + ' on your chalk' : ''
      out.push(`${named(r)} cracked it on ball ${r.ball}${line}.`)
    }
  return out
}

/** The ball on which the latest of that news hangs. */
export function newest(seen: Seen | undefined, { daily, table }: Now): number | undefined {
  if (seen?.day !== daily.day) return
  if (daily.stage === 'done') {
    const id = went(table)
      .filter((id) => !seen.cracks.includes(id))
      .at(-1)
    const row = table && !table.sealed ? table.rows.find((r) => r.id === id) : undefined
    return row?.ball ? row.ball - 1 : undefined
  }
  const late = daily.looks.filter((l) => !seen.looks.includes(l.id)).at(-1)
  if (late) return late.from
  if (!daily.mabel?.rung || seen.mabel) return
  const ball = daily.mabel.lines.findIndex(Boolean)
  return ball < 0 ? undefined : ball
}
/** What friends made of the night before, who went on coming after the paper was closed.
 * Nobody is named for a vault that held, and `mine` is whether the reader's opened. */
export function aftermath(runs: NonNullable<Week['eve']>['runs'], me: number, mine: boolean) {
  const opened = runs.filter((r) => r.ball)
  if (!opened.length) return mine && runs.length ? 'Nobody else got in.' : ''
  const by = [1, 2, 3, 4].flatMap((ball) => {
    const who = opened.filter((r) => r.ball === ball)
    return who.length ? [[everybody(who), `on ball ${ball}`]] : []
  })
  const down = opened.flatMap((r) => r.by).filter((id) => id === me).length
  return (
    list(by.map(([who, on], i) => `${who} ${i ? '' : 'cracked it '}${on}`)) +
    '.' +
    (down ? ` ${count(down)} of the balls went down your chalk.` : '')
  )
}

/** Seven squares, Monday to Sunday: the ball that did it, held, or nothing. One
 * played after its night was over is in lighter ink. */
export function stamps(week: Week, me: number) {
  return week.days.map(({ day, sealed, rows }) => {
    const mine = sealed ? undefined : rows.find((r) => r.id === me)
    const late = week.back.find((b) => b.day === day && b.late)
    const ball = mine && 'ball' in mine ? mine.ball : null
    return { day, ball: ball ?? late?.ball ?? null, late: ball === null && !!late }
  })
}
/** The crew's week, over the first four nights each of them played. Whoever goes in late, or
 * only when the glass is full, has more chalk and opens more. So it goes by how many more
 * they opened than their chalk alone was good for, and then by fewer balls. */
export const ranked = (members: Week['members']) => {
  const beyond = (m: Sum) => Math.round(10 * (m.opened - (m.chance ?? 0)))
  return members
    .filter((m) => m.played)
    .sort((a, b) => beyond(b) - beyond(a) || a.balls - b.balls || a.id - b.id)
}

/** What a player pastes into the group chat. It says how it went and nothing
 * about how it is done: no symbol, no door, no chute. */
export const line = (
  o: { day: string; late?: boolean; crew?: string; url: string } & Pick<Result, 'ball' | 'sure'>,
) => {
  const n = better(o)
  const how = [
    outcome(o.ball).toLowerCase().replace('the vault ', ''),
    n === 'any' ? 'when nothing on the glass could open it' : n ? low(n) + ' better than the glass' : '',
    o.late ? 'late' : '',
  ]
  return [
    `Pin Bandits, ${dateline(o.day, 'short')}: ${how.filter(Boolean).join(', ')}.`,
    o.crew ? o.crew + '.' : '',
    o.url,
  ]
    .filter(Boolean)
    .join(' ')
}

/** The next local midnight, when the next vault opens. The calendar works it
 * out, so a night the clocks change is as long as it is. */
export const midnight = (now: Date) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime()
export function clock(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000))
  const [h, m] = [Math.floor(s / 3600), Math.floor((s % 3600) / 60)]
  if (h) return h + 'h ' + String(m).padStart(2, '0') + 'm'
  return m + ':' + String(s % 60).padStart(2, '0')
}
/** A calendar day in words, whatever the time zone. */
export function dateline(day: string, style: 'long' | 'short' = 'long') {
  const [y, m, d] = day.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', { weekday: style, day: 'numeric', month: style })
    .format(new Date(y, m - 1, d))
    .replace(',', '')
}
