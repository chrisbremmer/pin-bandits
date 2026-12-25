// The parts of a night that need no page: what to do next, what changed while
// you were out, whose wages are inside and what goes in the group chat.
import type {
  Board,
  Chalk,
  Daily,
  Face,
  Glass,
  Kind,
  Odds,
  Openings,
  Result,
  Sum,
  Table,
  Week,
} from '../league'
import { nightly, owed } from '../payroll'
import type { Action } from '../rules'
import { shoot } from '../shot'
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
/** The same, to begin a sentence with. */
const halves = (from: number) => half(from).replace('b', 'B')
// A friend may have lit it on the way to an open lock, and that is sealed until this player
// has been. What nobody has shown is what is missing on the glass.
const nobody = (ids: number[], want: number[], who = 'Nobody', yet = ' yet') =>
  `${who} has shown a way to ${
    ids.length === want.length
      ? 'any of it'
      : list(
          ids.map((id) => the(id, want)),
          'or',
        )
  }${yet}.`
/** What a look could still do for the friends who have been, for the front page. It goes
 * by symbol, never by ball: where to look is not the paper's to say. Somebody `fresh`
 * has never seen a way to light anything, and is not asked for a shorter one. */
export function errand({ looks, job, rules }: Pick<Daily, 'looks' | 'job' | 'rules'>, fresh = false) {
  if (!looks.length) return 'Nobody has looked yet. You would be the first.'
  const been = `${everybody(looks)} ${have(looks)} looked.`
  if (job?.way && !fresh)
    return `${been} Every symbol has been found. Nobody has shown a way ${job.way === 'any' ? 'to light them all' : 'in fewer balls'} yet.`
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
 * crowd only three are named. */
export function everybody(who: { name: string; standin?: boolean }[]) {
  const all = who.length > 1 && who.every((p) => p.standin)
  const names = who.map((p) => (all ? p.name : named(p)))
  if (names.length > 3) names.splice(3, names.length, low(names.length - 3) + ' more')
  return list(names) + (all ? ' (stand-ins)' : '')
}
const have = (who: unknown[]) => (who.length > 1 ? 'have' : 'has')
export const sealed = 'How it went stays sealed until you have had your go.'
/** Friends who have been in before the player has, leaving out whoever is known already.
 * That they have been is no secret. How it went is one until the player has been too. */
export function ahead(table?: Table, known: number[] = []) {
  const who = table?.sealed ? table.rows.filter((r) => r.cracked && !r.you && !known.includes(r.id)) : []
  return who.length ? `${everybody(who)} ${have(who)} been in. ${sealed}` : ''
}
export const balls = (n: number) => low(n) + (n === 1 ? ' ball' : ' balls')

const theirs = (id: number, crew: (Face & { you?: boolean })[]) => {
  const friend = id ? (crew.find((r) => r.id === id) ?? { name: 'a friend' }) : { name: 'Mabel' }
  return named({ ...friend, name: friend.name + '’s chalk' })
}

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
    return id === me ? 'on your own' + (mine ? ' chalk' : '') : 'on ' + theirs(id, crew)
  }
  const parts = [...sum]
    .sort(([a, n], [b, m]) => Number(a === null) - Number(b === null) || m - n)
    .map(([id, n], i) => (i ? low(n) : count(n) + (n === 1 ? ' ball' : ' balls')) + ' ' + who(id))
  if (mine && !parts.length) return 'Ball 1 was your own, and it was all it took.'
  return (mine ? 'Ball 1 was your own. ' : '') + list(parts) + '.'
}
/** The same for whoever reads it in the group chat: "with two balls on Dot's chalk and one
 * of my own". A shot that I had thrown before is my own as well. */
export function thanks(by: Result['by'], me: number, crew: (Face & { you?: boolean })[]) {
  const sum = new Map<number, number>()
  for (const id of by) if (id !== null && id !== me) sum.set(id, (sum.get(id) ?? 0) + 1)
  const parts = [...sum].sort(([, n], [, m]) => m - n).map(([id, n]) => ({ n, on: 'on ' + theirs(id, crew) }))
  const own = by.length - parts.reduce((all, { n }) => all + n, 0)
  if (own) parts.push({ n: own, on: 'of my own' })
  return 'with ' + list(parts.map(({ n, on }, i) => (i ? low(n) : balls(n)) + ' ' + on))
}
/** What a vault that held was left without: the symbols that stayed dark, and whether the
 * chalk had a way to light them. It is said as it was, and not as a thing that nearly came off. */
export function wanting(
  { seed, rules }: Pick<Board, 'seed' | 'rules'>,
  { actions, sure }: Pick<Result, 'sure'> & { actions: Action[] },
) {
  const want = wanted({ twist: rules })
  const lit = actions.flatMap((a, ball) =>
    a.type === 'drop' ? shoot(seed, ball, a.lane, a.rail, a.nudge ?? 0).hits : [],
  )
  const dark = list(want.filter((id) => !lit.includes(id)).map((id) => the(id, want)))
  if (!dark) return ''
  const chalk = sure
    ? `, though the chalk could open this lock in ${low(sure)}`
    : sure === 0
      ? ', and the chalk had no sure way to open this lock'
      : ''
  return dark.replace('t', 'T') + ' stayed dark' + chalk + '.'
}
/** How much there was to read when somebody went in. Going early is the boast. */
export function chalkOn({ friends, mabel }: Result['on']) {
  // Stand-ins are nobody's friends.
  if (friends) return `from ${low(friends)} ${friends === 1 ? 'other' : 'others'}${mabel ? ' and Mabel' : ''}`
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
  // The button may have thrown it at random, so nobody is praised for a shot.
  if (n === 'any') return 'Nobody’s chalk could open it. This run did.'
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
  /** They were told who had been in, and not how it went. */
  sealed?: true
  /** What the chalk was good for then. */
  odds?: Pick<Odds, 'now' | 'sure'>
}
export interface Now {
  daily: Daily
  table?: Table
  glass?: Glass
  openings?: Openings
}
/** Friends who have been in, whether or not the player may know how it went. */
const went = (table?: Table) =>
  (table?.rows ?? []).filter((r) => !r.you && ('cracked' in r ? r.cracked : r.ball !== null)).map((r) => r.id)
export const look = ({ daily, table, glass }: Now): Seen => ({
  day: daily.day,
  looks: daily.looks.map((l) => l.id),
  mabel: !!daily.mabel,
  cracks: went(table),
  ...(table?.sealed ? { sealed: true } : {}),
  ...(glass ? { odds: { now: glass.odds.now, sure: glass.odds.sure } } : {}),
})
/** Friends whose results have come in since `seen`, first come first where that is known. */
export function arrivals(seen: Seen | undefined, { daily, table, openings }: Now) {
  if (seen?.day !== daily.day || daily.stage !== 'done' || !table || table.sealed) return []
  const order = openings?.runs.map((r) => r.id) ?? []
  return table.rows
    .flatMap((r) => (r.you || r.ball === null || seen.cracks.includes(r.id) ? [] : [r]))
    .sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
}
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
  // Where ball 1 is everybody's own, ball 3 is in both halves, and this player has been there.
  const mine = (from: number) => !!daily.rules.own || daily.from === from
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
      const first = !daily.looks.some((l) => l.from === from && seen.looks.includes(l.id)) && !mine(from)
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
    if (daily.mabel && !seen.mabel)
      out.push(
        `Mabel has rung from the telephone exchange, with ${shotsFor(daily.mabel.lines)}. ${daily.mabel.works ? 'She looked them up: at least one on each ball works.' : 'She picks them at random.'}`,
      )
    const been = ahead(table, seen.cracks)
    if (been) out.push(been)
  } else
    for (const r of arrivals(seen, now))
      // That a vault held is for the table to say. It is nobody's headline.
      out.push(
        r.ball
          ? `${named(r)} cracked it on ball ${r.ball}${yours(r, me)}.`
          : `${named(r)} has been in. ${now.openings ? 'Their four balls are on the glass.' : 'How it went is in the table.'}`,
      )
  return out
}
/** Whether it was this player's chalk that opened a friend's vault, or how much of it was
 * in the run. */
function yours({ ball, by }: Pick<Result, 'ball' | 'by'>, me: number) {
  const n = by.filter((id) => id === me).length
  return n === 1 && by[ball - 1] === me ? ', down your line' : n ? `, with ${balls(n)} on your chalk` : ''
}

/** What became of the last night a player was here for once they had left, for the first
 * paper of a new day: who opened it, whoever went down the player's line first, and that
 * the player's own can still be opened. Of a friend's vault that held it says only that
 * they have been, and only to somebody who may see what they threw. Whoever has not had
 * their go at that night still can, and hears no more than who has been. `mine` is how the
 * player left that night, and `who` the friend whose run the glass would open on. */
export function overnight(
  seen: Seen,
  table: Table | undefined,
  me: number,
  mine?: Pick<Week['back'][number], 'stage' | 'ball' | 'paid'>,
) {
  if (mine?.stage !== 'done') {
    // The league keeps nothing back once a day is over everywhere. The paper has promised to.
    const been = (table?.rows ?? []).filter(
      (r) => !r.you && !seen.cracks.includes(r.id) && ('cracked' in r ? r.cracked : r.ball !== null),
    )
    const lines = been.length ? [`${everybody(been)} ${have(been)} been in. ${sealed}`] : []
    return { lines, friends: been.length, who: 0 }
  }
  const opened = !!(mine.ball || mine.paid)
  const known = seen.sealed ? [] : seen.cracks
  const lent = ({ ball, by }: Result) => (by[ball - 1] === me ? 2 : Number(by.includes(me)))
  const all = (table && !table.sealed ? table.rows : [])
    .flatMap((r) => (r.you || r.ball === null || known.includes(r.id) || !(r.ball || opened) ? [] : [r]))
    .sort((a, b) => Number(!a.ball) - Number(!b.ball) || lent(b) - lent(a) || a.ball - b.ball)
  // Two lines at most, however many have been.
  const more = all.length > 2 ? all.slice(1) : []
  const lines = (more.length ? all.slice(0, 1) : all).map((r) =>
    r.ball
      ? `${named(r)} opened it on ball ${r.ball}${yours(r, me)}.`
      : `${named(r)} has been in too. Their four balls are on the glass.`,
  )
  if (more.length) lines.push(`${everybody(more)} have been in too.`)
  if (!opened) lines.push(`${all.length ? 'Yours' : 'The vault'} is still shut, and you can go back for it.`)
  return { lines, friends: all.length, who: opened ? (all[0]?.id ?? 0) : 0 }
}

/** A player's shot on a ball. It may be written under whoever threw it before them. */
export const shotOf = (lines: Chalk[], ball: number, id: number) =>
  lines.find((l) => l.ball === ball && [l, ...(l.also ?? [])].some((p) => p.id === id))
/** The same line with this player's name on it, and the others who threw it behind them. */
export function led(l: Chalk, id: number): Chalk {
  const p = l.also?.find((p) => p.id === id)
  if (!p) return l
  const { name, you, standin, gone, ...shot } = l
  const first = { id: l.id, name, ...(you && { you }), ...(standin && { standin }), ...(gone && { gone }) }
  return { ...shot, ...p, also: [first, ...l.also!.filter((o) => o !== p)] }
}

/** The ball on which the latest chalk hangs, for whoever has yet to go in. */
export function newest(seen: Seen | undefined, { daily }: Now): number | undefined {
  if (seen?.day !== daily.day || daily.stage === 'done') return
  const late = daily.looks.filter((l) => !seen.looks.includes(l.id)).at(-1)
  if (late) return late.from
  if (!daily.mabel || seen.mabel) return
  const ball = daily.mabel.lines.findIndex(Boolean)
  return ball < 0 ? undefined : ball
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

/** What a player pastes into the group chat after a run. It says how it went and whose
 * chalk it was, and nothing about how it is done: no symbol, no door, no chute. */
export const line = (
  o: { day: string; late?: boolean; thanks?: string; crew?: string; url: string } & Pick<
    Result,
    'ball' | 'sure'
  >,
) => {
  const n = better(o)
  const how = [
    outcome(o.ball).toLowerCase().replace('the vault ', ''),
    n === 'any' ? 'when nothing on the glass could open it' : n ? low(n) + ' better than the glass' : '',
    o.late ? 'late' : '',
    // Nobody's chalk is to blame for a vault that held.
    (o.ball && o.thanks) || '',
  ]
  return [
    `Pin Bandits, ${dateline(o.day, 'short')}: ${how.filter(Boolean).join(', ')}.`,
    o.crew ? o.crew + '.' : '',
    o.url,
  ]
    .filter(Boolean)
    .join(' ')
}

/** And after a look: it asks for what the night still wants, so that somebody comes and
 * does it. It names who has which symbol, and never the ball or the chute that lights it.
 * While whoever looks next gets two balls that nobody has thrown, it asks for what those
 * may light: on a dealt lock either half can light every symbol. `fresh` is a look that is
 * just over. What it found goes to whoever had been missing it. */
export function plea(
  { daily, glass, table }: Now,
  o: { me: { id: number; name: string }; crew: string; fresh?: boolean; url: string },
) {
  const want = wanted({ twist: daily.rules })
  const names = (ids: number[]) => ids.map((id) => the(id, want))
  let left = want
  // Whoever had it first has it. What Mabel rang in is on this player's glass and nobody
  // else's, so whoever reads this has yet to find it. In a big crew not every line hangs,
  // and the league still says what each of them found.
  const all = [...daily.looks, { ...o.me, at: daily.at ?? 0, found: daily.found }]
  all.sort((a, b) => a.at - b.at)
  const has = all.flatMap((who) => {
    const lit = (glass?.lines ?? []).flatMap((l) =>
      [l, ...(l.also ?? [])].some((p) => p.id === who.id) ? l.lit : [],
    )
    const ids = left.filter((id) => lit.includes(id) || who.found?.includes(id))
    left = left.filter((id) => !ids.includes(id))
    return ids.length ? [{ who: named(who), what: list(names(ids)) }] : []
  })
  const next = glass?.next
  const dark = next !== undefined && ![daily, ...daily.looks].some((l) => l.from === next)
  const wants = !left.length
    ? ''
    : dark
      ? `${halves(next)} may light ${list(names(left), 'or')}. Who throws them?`
      : // The chalk that Mabel rang in may have one, and she is none of the friends this goes to.
        nobody(left, want, 'None of us', '')
  const found = (o.fresh && daily.found) || []
  const say = () => {
    if (found.length) {
      const what = list(names(found).map((name) => name.replace('the ', '')))
      const who = daily.looks.length > 2 ? o.crew : everybody(daily.looks)
      return [`Found your ${what}, ${who}.`, wants, o.me.name + '.']
    }
    if (wants) {
      const says = has.map(({ who, what }, i) => `${who} ${i ? '' : 'has '}${what}`)
      const last = says.length > 1 ? ', and ' + says.pop() : ''
      return [says.length ? says.join(', ') + last + '.' : o.me.name + ' has looked.', wants]
    }
    // Whether somebody who has been in opened it is still sealed. And that every symbol has a
    // line does not say that one run can have them all.
    const been = went(table)
    if (table && !table.rows.some((r) => !r.you && !r.gone && !been.includes(r.id))) return []
    return ['Every symbol has been found.', been.length ? 'Who is next?' : 'Who opens it first?']
  }
  // With nobody left to go in there is nobody to ask.
  const says = say().filter(Boolean)
  return says.length ? [...says, o.url].join(' ') : ''
}

/** What goes with the link into a crew. Whoever has looked tonight has something there
 * for a friend. `theirs` is the half that the league would give whoever opens it now, and
 * it is named where it is not the one that has been looked at. The same words go to several
 * friends, and only the first of them gets that half. */
export const bid = (crew: string, { stage, from }: Pick<Daily, 'stage' | 'from'>, theirs = from) =>
  stage === 'look'
    ? `There is a seat for you in ${crew}. One vault a night, and we read each other’s chalk.`
    : `I left chalk on tonight’s vault. ${theirs === from ? 'Two balls are yours' : 'Whoever comes next gets ' + half(theirs)}.`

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
