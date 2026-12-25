// The parts of a day that need no page: what to do next, what to call a
// score, what changed while you were out, and what goes in the group chat.
import type { Daily, Line, Row, Table, Week } from '../league'
import { advance, start, titles, type Action, type Twist } from '../rules'
import { setupDrops } from '../games/twist'

const n = (x: number) => x.toLocaleString('en-US')

/** Where a player is in the day. The main button follows from this alone. */
export type Step = 'sign' | 'resume' | 'blind' | 'read' | 'inside' | 'done'
export function step(at: {
  /** Has a name and a crew. */
  signed: boolean
  /** A run of today's was interrupted. */
  running: boolean
  stage: Daily['stage']
  /** Has opened the evening edition since the blind run. */
  read: boolean
}): Step {
  if (!at.signed) return 'sign'
  if (at.running) return 'resume'
  if (at.stage === 'intel') return at.read ? 'inside' : 'read'
  return at.stage
}
/** The main button's words, and the ticket's. A finished day has no button. */
export const orders: Record<Step, string> = {
  sign: 'New vault today',
  resume: 'Back to the vault',
  blind: 'Crack it blind',
  read: 'Read the intel',
  inside: 'Do the inside job',
  done: 'Done for today',
}

/** What the paper calls a blind run, by the highest line it reached. */
export const crimes = ['Petty Theft', 'Grand Larceny', 'Crime of the Century']
export const slim = 'Slim Pickings'
/** The highest line a score reached, or -1. */
export const reached = (score: number, lines: Line[]) => lines.findLastIndex((l) => score >= l.score)
export const crime = (score: number, lines: Line[]) => crimes[reached(score, lines)] ?? slim
/** The odds as they were measured, never as they were aimed for. */
export const odds = (l: Line) => Math.round((100 * l.reached) / l.of) + '%'

/** The best inside job of the day against the line. `open` counts those who can still go in. */
export function cracked(table: Table) {
  const rows = table.sealed ? [] : table.rows
  const best = rows
    .filter((r) => r.inside !== null)
    .reduce<(Row & { inside: number | null }) | undefined>(
      (top, r) => (!top || r.inside! > top.inside! ? r : top),
      undefined,
    )
  return {
    by: best,
    best: best?.inside ?? null,
    done: best?.inside != null && best.inside >= table.crack,
    open: rows.filter((r) => r.inside === null).length,
  }
}

/** What a player had seen of the crew the last time they looked. */
export interface Seen {
  day: string
  blind: number[]
  inside: number[]
  /** Inside jobs that had used one of my drops. */
  used: number[]
  lookouts: boolean
}
export interface Now {
  table: Table
  /** Ids of crewmates whose inside job repeated a drop of mine. */
  used: number[]
  lookouts: boolean
}
const went = (table: Table, kind: 'blind' | 'inside') =>
  (table.rows as (Row & Record<'blind' | 'inside', number | boolean | null>)[])
    .filter((r) => !r.you && r[kind] !== null && r[kind] !== false)
    .map((r) => r.id)
export const look = ({ table, used, lookouts }: Now): Seen => ({
  day: table.day,
  blind: went(table, 'blind'),
  inside: went(table, 'inside'),
  used,
  lookouts,
})
/** Stand-ins are labelled wherever they are named. */
export const named = (who: { name: string; standin?: boolean }) =>
  who.name + (who.standin ? ' (stand-in)' : '')
/** One line for each thing that changed since `seen`, the most useful first.
 * Nothing seen today is nothing to compare with, so nothing is news. */
export function news(seen: Seen | undefined, now: Now): string[] {
  if (seen?.day !== now.table.day) return []
  const fresh = look(now)
  const out: string[] = []
  const who = (id: number) => now.table.rows.find((r) => r.id === id)!
  const score = (id: number, kind: 'blind' | 'inside') => {
    const got = now.table.sealed ? null : now.table.rows.find((r) => r.id === id)![kind]
    return got === null ? '' : ' for ' + n(got)
  }
  if (fresh.lookouts && !seen.lookouts) out.push('Your lookouts are back with three shots.')
  for (const id of fresh.used)
    if (!seen.used.includes(id))
      out.push(`${named(who(id))} went back in${score(id, 'inside')}, using your route.`)
  for (const id of fresh.inside)
    if (!seen.inside.includes(id) && !fresh.used.includes(id))
      out.push(`${named(who(id))} did the inside job${score(id, 'inside')}.`)
  for (const id of fresh.blind)
    if (!seen.blind.includes(id) && !fresh.inside.includes(id))
      out.push(`${named(who(id))} went in blind${score(id, 'blind')}. One more route on the map.`)
  return out
}
/** How the crew stands, for a day with no news in it. */
export function standing(table: Table) {
  if (table.rows.length === 1) return 'You are working alone. Your lookouts still report.'
  const others = went(table, 'blind').length
  const of = table.rows.length - 1
  if (!others) return 'Nobody else has been in yet. Go first and be the scout.'
  return table.sealed
    ? `${others} of your ${of} crewmates ${others === 1 ? 'has' : 'have'} been in. Scores stay sealed until you have.`
    : `${others} of your ${of} crewmates ${others === 1 ? 'has' : 'have'} been in today.`
}

export type Stamp = 'cracked' | 'held' | 'in' | 'none'
/** Seven days, oldest first. A day that was not played is a plain date and nothing more. */
export function stamps(week: Week, me: number): { day: string; stamp: Stamp; blind: number | null }[] {
  return week.days.map((d) => {
    const mine = d.sealed ? undefined : d.rows.find((r) => r.id === me)
    if (!mine || d.sealed || mine.blind === null) return { day: d.day, stamp: 'none', blind: null }
    const jobs = d.rows.map((r) => r.inside).filter((x) => x !== null)
    const open = d.crack !== undefined && jobs.some((x) => x >= d.crack!)
    return { day: d.day, stamp: open ? 'cracked' : jobs.length ? 'held' : 'in', blind: mine.blind }
  })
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

const marks = ['🌙', '⭐', '⚡']
/** One mark per setup drop: the first new symbol that ball tagged. It says
 * what was hit and never from where, so a pasted result gives no route away. */
export function strip(seed: number, twist: Twist | null, actions: Action[]) {
  let g = start(seed, undefined, twist)
  return actions
    .slice(0, setupDrops(twist))
    .map((a) => {
      const before = g.tags.length
      g = advance(g, a)
      const first = g.tags[before]
      return first === undefined ? '⬛' : marks[Math.floor(first / 3)]
    })
    .join('')
}
/** What a player pastes into the group chat. */
export function block(o: {
  day: string
  place: string
  strip: string
  door: keyof typeof titles
  blind: number
  lines: Line[]
  inside?: number
  /** How the crew's day stands, by cracked(). */
  crew?: { done: boolean; open: number }
  crack?: number
  url: string
}) {
  const over = o.blind - o.lines[0].score
  const par = over ? n(Math.abs(over)) + (over > 0 ? ' over par' : ' under par') : 'on par'
  return [
    `Pin Bandits · ${dateline(o.day, 'short')} · ${o.place}`,
    `${o.strip} → ${titles[o.door]}`,
    `Blind ${n(o.blind)}, ${par} · ${crime(o.blind, o.lines)}`,
    ...(o.inside === undefined
      ? []
      : [
          `Inside job ${n(o.inside)}` +
            (!o.crew || o.crack === undefined
              ? ''
              : o.inside >= o.crack
                ? ' · 🔓 cracked it'
                : o.crew.done
                  ? ' · 🔓 the crew cracked it'
                  : o.crew.open
                    ? ' · 🔒 not cracked yet'
                    : ' · 🔒 the vault held'),
        ]),
    o.url,
  ].join('\n')
}

// Every pair fits the league's sixteen characters.
const first = [
  'Velvet',
  'Midnight',
  'Copper',
  'Quiet',
  'Lucky',
  'Crooked',
  'Silver',
  'Dapper',
  'Smoky',
  'Nimble',
]
const second = ['Magpie', 'Fingers', 'Otter', 'Hatpin', 'Walnut', 'Moth', 'Fox', 'Pigeon', 'Button', 'Weasel']
const packs = ['Owls', 'Foxes', 'Hats', 'Moths', 'Cats', 'Crows', 'Keys']
export type Roll = (size: number) => number
const pick = (list: string[], R: Roll) => list[R(list.length)]
export const alias = (R: Roll) => pick(first, R) + ' ' + pick(second, R)
export const gang = (R: Roll) => pick(first, R) + ' ' + pick(packs, R)
export const everyName = [...second, ...packs].flatMap((b) => first.map((a) => a + ' ' + b))
