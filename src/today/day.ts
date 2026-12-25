// The parts of a night that need no page: what to do next, what changed while
// you were out, whose wages are inside and what goes in the group chat.
import type { Daily, Face, Kind, Result, Table, Week } from '../league'
import { nightly, owed } from '../payroll'

const many =
  'No One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen Twenty Twenty-one'.split(
    ' ',
  )
/** A small number in words, to begin a sentence with. */
export const count = (n: number) => many[n] ?? String(n)
export const low = (n: number) => count(n).toLowerCase()

/** Where a player is in the night. The main button follows from this alone. */
export type Step = 'look' | 'looking' | 'sign' | 'glass' | 'cracking' | 'room' | 'done'
export function step(at: {
  stage: Daily['stage']
  /** A run of this night is under way, in this browser or at the league. */
  playing?: Kind
  /** Both balls of a look are thrown, and nobody has signed for them. */
  unsigned?: boolean
  /** The room behind the lock is played out too. */
  settled?: boolean
}): Step {
  if (at.unsigned) return 'sign'
  if (at.stage === 'look') return at.playing === 'look' ? 'looking' : 'look'
  if (at.stage === 'glass') return at.playing === 'crack' ? 'cracking' : 'glass'
  return at.settled ? 'done' : 'room'
}
/** The main button's words, and the ticket's. A finished night has no button. */
export const orders: Record<Step, string> = {
  look: 'Look round',
  looking: 'Back to your look',
  sign: 'Sign your chalk',
  glass: 'Read the chalk',
  cracking: 'Back to the vault',
  room: 'Back to the vault',
  done: 'Done for today',
}

/** Days are counted, not dated, so everybody's paper owes the same person. */
export const nth = (day: string) => Math.round(Date.parse(day + 'T00:00:00Z') / 86400000)
export const owing = (day: string) => nightly[nth(day) % nightly.length]
export function inside(day: string) {
  const text = owed(owing(day))
  return 'Inside: ' + text[0].toLowerCase() + text.slice(1) + '.'
}

/** The half of a vault that starts at this ball. */
// The last number never starts a line by itself.
export const half = (from: number) => (from ? 'balls 3 and\u00a04' : 'balls 1 and\u00a02')
/** What the crew's chalk covers, for the front page. */
export function covered([first, last]: [number, number], crew: string) {
  const n = first + last
  if (!n) return 'Nobody has looked yet. You would be the first.'
  const who = `${count(n)} of ${crew} ${n === 1 ? 'has' : 'have'} looked`
  if (first && last) return who + ', and all four balls have been seen.'
  return `${who}, at ${half(last ? 2 : 0)}. Nobody has seen ${half(last ? 0 : 2)}.`
}

/** Stand-ins are labelled wherever they are named. */
export const named = (who: { name: string; standin?: boolean }) =>
  who.name + (who.standin ? ' (stand-in)' : '')
export const list = (names: string[]) =>
  names.length < 2 ? (names[0] ?? '') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1)
/** Several at once, with one label for them all where they are all stand-ins. */
const everybody = (who: { name: string; standin?: boolean }[]) =>
  who.length > 1 && who.every((p) => p.standin)
    ? list(who.map((p) => p.name)) + ' (stand-ins)'
    : list(who.map(named))
const balls = (n: number) => low(n) + (n === 1 ? ' ball' : ' balls')

/** What came of a run, in a headline's words. */
export const outcome = (ball: number) => (ball ? 'Cracked on ball ' + ball : 'The vault held')
/** Whose chalk my balls went down: "Two balls on Dot's chalk, one on your own and one blind." */
export function credit(by: Result['by'], me: number, crew: (Face & { you?: boolean })[]) {
  const sum = new Map<number | null, number>()
  for (const id of by) sum.set(id, (sum.get(id) ?? 0) + 1)
  const who = (id: number | null) => {
    if (id === null) return 'blind'
    if (id === me) return 'on your own'
    const friend = id ? (crew.find((r) => r.id === id) ?? { name: 'a friend' }) : { name: 'Mabel' }
    return 'on ' + named({ ...friend, name: friend.name + '’s chalk' })
  }
  const parts = [...sum]
    .sort(([a, n], [b, m]) => Number(a === null) - Number(b === null) || m - n)
    .map(([id, n], i) => (i ? low(n) : count(n) + (n === 1 ? ' ball' : ' balls')) + ' ' + who(id))
  return list(parts) + '.'
}
/** How much there was to read when somebody went in. Going early is the boast. */
export function chalkOn({ friends, mabel }: Result['on']) {
  if (friends) return low(friends) + (friends === 1 ? ' friend' : ' friends') + ' in'
  return mabel ? 'Mabel in' : 'alone'
}

/** What a player had read the last time the paper was open. */
export interface Seen {
  day: string
  looks: number[]
  mabel: boolean
  cracks: number[]
}
export interface Now {
  daily: Daily
  table?: Table
  /** When Mabel has rung without the page having asked. */
  rung?: boolean
}
const went = (table?: Table) =>
  table && !table.sealed ? table.rows.filter((r) => !r.you && r.ball !== null).map((r) => r.id) : []
export const look = ({ daily, table, rung }: Now): Seen => ({
  day: daily.day,
  looks: daily.looks.map((l) => l.id),
  mabel: !!daily.mabel?.rung || !!rung,
  cracks: went(table),
})
/** One line for each thing that changed since `seen`. Nothing seen of this night
 * is nothing to compare with, so nothing is news. */
export function news(seen: Seen | undefined, now: Now, me: number, time: (at: number) => string): string[] {
  const { daily, table } = now
  if (seen?.day !== daily.day) return []
  const fresh = look(now)
  const out: string[] = []
  // Chalk matters until a player has gone in, and results from then on.
  if (daily.stage !== 'done') {
    const halves = [0, 2]
      .map((from) => daily.looks.filter((l) => l.from === from && !seen.looks.includes(l.id)))
      .filter((late) => late.length)
      .sort((a, b) => a.at(-1)!.at - b.at(-1)!.at)
    for (const late of halves) {
      const { from, at } = late.at(-1)!
      const first =
        !daily.looks.some((l) => l.from === from && seen.looks.includes(l.id)) && daily.from !== from
      const looked = first ? `${late.length > 1 ? 'were' : 'was'} the first to look` : 'looked'
      out.push(`${everybody(late)} ${looked} at ${half(from)}. ${time(at)}.`)
    }
    if (fresh.mabel && !seen.mabel)
      out.push('Mabel has rung, with two shots for each ball you have not seen.')
  } else if (table && !table.sealed)
    for (const r of table.rows) {
      if (r.you || r.ball === null || seen.cracks.includes(r.id)) continue
      const mine = r.by.filter((id) => id === me).length
      out.push(
        `${named(r)} ${r.ball ? 'cracked it on ball ' + r.ball : 'went in, and the vault held'}${mine ? ', with ' + balls(mine) + ' on your chalk' : ''}.`,
      )
    }
  return out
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
/** The crew's week: locks opened in the first four nights each of them played, then fewer balls. */
export const ranked = (week: Week) =>
  week.members.filter((m) => m.played).sort((a, b) => b.opened - a.opened || a.balls - b.balls || a.id - b.id)

/** What a player pastes into the group chat. It says how it went and nothing
 * about how it is done: no symbol, no door, no chute. */
export const line = (o: { day: string; ball: number; crew?: string; url: string }) =>
  [
    `Pin Bandits, ${dateline(o.day, 'short')}: ${outcome(o.ball).toLowerCase().replace('the vault ', '')}.`,
    o.crew ? o.crew + '.' : '',
    o.url,
  ]
    .filter(Boolean)
    .join(' ')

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
