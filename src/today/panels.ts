// Today's Vault as print: the evening paper, the lock plate over the board, the
// chalk's chips under it, and the cards between them. Plain strings, like every
// other panel. Nothing here asks the league or remembers anything.
import { titles, type Game, type Twist } from '../rules'
import type { Chalk, Crew, Daily, Demo, Glass, Table, Week } from '../league'
import { button, icon, scenes } from '../panels'
import { cupY, type Path } from '../physics'
import { shoot } from '../shot'
import { fit, site, venues } from '../tricks'
import {
  chalkOn,
  clock,
  count,
  covered,
  credit,
  dateline,
  half,
  inside,
  list,
  low,
  orders,
  outcome,
  owing,
  ranked,
  stamps,
  type Step,
} from './day'
import { open, wanted, word, type Cell, type Plan } from './glass'

const kinds = ['Moon', 'Star', 'Zap'] as const
const spoken = ['moon', 'star', 'bolt']
const rows = ['top', 'middle', 'bottom']
export const symbol = (id: number) => icon(kinds[Math.floor(id / 3)])
const say = (id: number) => rows[id % 3] + ' ' + spoken[Math.floor(id / 3)]
const place = (seed: number) => venues[site(seed)].name
const label = (who: { standin?: boolean }) => (who.standin ? '<small class="si">stand-in</small>' : '')
/** A countdown the page keeps running. */
const ticking = (at: number, now: number) => `<time data-until="${at}">${clock(at - now)}</time>`
const mast = (day: string, over = '') =>
  `<header class="mast"><small>${over}${dateline(day)}</small><b>The Evening Racket</b></header>`
/** The blurb is the picture, then the house rule if there is one. */
const words = (rules: Twist) => {
  const [picture, house = ''] = rules.blurb.split(/(?<=\.) /)
  return { picture: picture.slice(0, -1), house }
}

// ---- The lock ----------------------------------------------------------------
// Rows of the board, left to right.
const order = [0, 3, 6, 1, 4, 7, 2, 5, 8]
/** The nine symbols in their real places. `read` prints what the chalk says of
 * the ones still missing. */
export function lock(cells: Cell[], read = false) {
  const note = (c: Cell) =>
    c.state === 'lit' || !read ? '' : c.state === 'blank' ? '?' : c.balls.map((b) => b + 1).join(' ')
  const speak = (c: Cell) =>
    say(c.id) +
    (c.state === 'lit'
      ? ' lit'
      : !read
        ? ''
        : c.state === 'blank'
          ? ' not found yet'
          : (c.state === 'pencil' ? ' pencilled in on ball ' : ' chalked on ball ') + note(c))
  const asked = cells.filter((c) => c.want)
  return `<span class="nine" role="img" aria-label="Wanted: ${asked.map(speak).join(', ')}">${order
    .map((id) => {
      const c = cells[id]
      return c.want
        ? `<span class="want ${read || c.state === 'lit' ? c.state : ''}${read && c.balls.length > 2 ? ' many' : ''}" data-id="${id}">${symbol(id)}<b>${note(c)}</b></span>`
        : `<span data-id="${id}">${symbol(id)}</span>`
    })
    .join('')}</span>`
}
const bare = (rules: Twist): Cell[] =>
  Array.from({ length: 9 }, (_, id) => ({
    id,
    want: wanted({ twist: rules }).includes(id),
    state: 'blank',
    balls: [],
  }))
/** The plate over the board: the lock, and one line of what is going on. */
export function lockPlate(rules: Twist, cells: Cell[], read: boolean, note: string) {
  const { picture, house } = words(rules)
  return `<section class="lockplate">${lock(cells, read)}<p><b>${picture}</b>${house ? `<em>${house}</em>` : ''}<span>${note}</span></p></section>`
}
/** In the room behind the lock the plate only says how it went. */
export const wonPlate = (ball: number) =>
  `<p class="twist"><b>${outcome(ball)}</b><span>What the room pays is your take. It decides nothing.</span></p>`

// ---- Under the board -----------------------------------------------------------
/** The four balls. Each shows what it lit. One still to come shows what the line
 * pencilled in would add to the balls before it, or else how much chalk is on it. */
export function tabs(o: {
  game: Game
  at: number
  lit: number[][]
  plan?: Plan
  lines?: Chalk[]
  crew?: number[]
  from?: number
}) {
  const want = wanted(o.game)
  const have = new Set(o.game.tags)
  return `<div class="tabs" role="group" aria-label="The four balls">${[0, 1, 2, 3]
    .map((ball) => {
      const past = ball < o.game.step && o.from === undefined
      const mine = o.from === undefined || ball === o.from || ball === o.from + 1
      const line = o.lit[ball] ? undefined : o.plan?.[ball]
      const does = o.lit[ball]?.filter((id) => want.includes(id)) ?? line?.lit.filter((id) => !have.has(id))
      for (const id of does ?? []) have.add(id)
      const chalk = (o.lines ?? []).filter((l) => l.ball === ball)
      const cls = [
        past || o.lit[ball] ? 'past' : '',
        ball === o.game.step ? 'next' : '',
        mine ? '' : 'off',
        line ? 'pencil' : '',
      ]
      const says = does
        ? (line ? 'pencilled in to light ' : 'lit ') + (list(does.map(say)) || 'nothing new')
        : [ball === o.game.step ? 'next' : '', chalk.length ? 'chalk on it: ' + chalk.length : '']
            .filter(Boolean)
            .join(', ')
      const inside = does
        ? does.map(symbol).join('') || '–'
        : chalk.map((l) => `<i style="--c:${colour(l, o.crew ?? [])}"></i>`).join('')
      return `<button type="button" class="${cls.filter(Boolean).join(' ')}" data-cmd="today:ball:${ball}" aria-pressed="${ball === o.at}" aria-label="Ball ${ball + 1}${says ? ', ' + says : ''}" ${past || o.from !== undefined ? 'disabled' : ''}><b>${ball + 1}</b><span>${inside}</span></button>`
    })
    .join('')}</div>`
}
/** Everybody's own colour of chalk. The player's is white and Mabel's is slate. */
const chalks = ['#8fd3ff', '#ffb1c8', '#ffe27a', '#a9f0a0', '#ffb074', '#cdb2ff', '#7ff0dc']
export function colour(l: Chalk, crew: number[]) {
  if (l.you) return '#fffbe8'
  return l.id ? chalks[Math.max(0, crew.indexOf(l.id)) % chalks.length] : '#b9c6cf'
}
/** A symbol at its own height on the glass. Its column is the symbol. */
const stood = (id: number) => `<u class="r${id % 3}">${symbol(id)}</u>`
/** One chip for every line of chalk on the ball in view: who threw it, and what it lights. */
export function chips(o: { game: Game; lines: Chalk[]; plan: Plan; crew: number[]; at: number }) {
  const lines = o.lines.filter((l) => l.ball === o.at)
  if (!lines.length) return '<p class="chips none">Nobody has seen this ball.</p>'
  return `<div class="chips${lines.length > 3 ? ' many' : ''}" role="group" aria-label="Chalk on ball ${o.at + 1}">${lines
    .map((l) => {
      const does = l.lit.filter((id) => !o.game.tags.includes(id))
      const who = l.you ? 'You' : l.name
      return `<button type="button" class="chip" style="--c:${colour(l, o.crew)}" data-cmd="today:chalk:${word(l)}" aria-pressed="${!!o.plan[o.at] && word(o.plan[o.at]!) === word(l)}" aria-label="${who}${l.standin ? ', stand-in' : ''}: lights ${list(l.lit.map(say)) || 'nothing wanted'}" ${open(o.game, l) ? '' : 'disabled'}><i></i><span><b>${who}</b>${label(l)}</span><em>${l.lit.map((id) => (does.includes(id) ? stood(id) : `<s>${stood(id)}</s>`)).join('') || '–'}</em></button>`
    })
    .join('')}</div>`
}
const tenths = (p: number) => Math.round(10 * p)
const times = (p: number) =>
  tenths(p) > 9
    ? 'nearly every time'
    : tenths(p) === 1
      ? 'about once in 10'
      : `about ${tenths(p)} times in 10`
/** Now or later, side by side. The figures are the reason for either. */
export function offer({ odds }: Glass) {
  // More to choose from can also mislead a casual player. That is no reason to wait.
  const more = (p: number | undefined, when: string) =>
    p !== undefined && tenths(p) > tenths(odds.now) ? [tenths(p) + ' ' + when] : []
  const later = [...more(odds.mabel, 'once Mabel rings'), ...more(odds.friends, 'with three friends in')]
  return `<div class="offer">${button('today:crack', `<b>Crack it now</b><small>opens ${times(odds.now)}</small>`)}${button('today:later', `<b>Come back later</b><small>${later.length ? 'about ' + later.join(', ') : 'the chalk will still be here'}</small>`)}</div>
  ${button('today:odds', 'How is that measured?', 'how-measured')}`
}
/** The rail and the Drop button, which says whose line it is about to follow. */
export function controls(o: { rules: Twist; rail: number; follow?: Chalk; seen: boolean }) {
  const side = (way: number) =>
    button(
      way < 0 ? 'left' : 'right',
      icon(way < 0 ? 'ArrowLeft' : 'ArrowRight'),
      o.rail === way ? 'on' : '',
      `aria-label="Tilt ${way < 0 ? 'left' : 'right'}" aria-pressed="${o.rail === way}" ${o.rules.rail && o.rules.rail !== way ? 'disabled' : ''}`,
    )
  const whose = o.follow ? (o.follow.you ? 'your own' : o.follow.name + '’s') + ' chalk' : ''
  return `<div class="tilt">${side(-1)}<span>Rail</span>${side(1)}</div>
  ${button('drop', `Drop${whose ? `<small>on ${whose}</small>` : o.seen ? '<small>your own shot</small>' : ''}`, 'launch' + (whose ? ' follow' : ''))}`
}
/** Another ball is in view. The next one is one tap away. */
export const back = (ball: number) => button('today:ball:' + ball, `Back to ball ${ball + 1}`, 'launch turn')
export const note = (text: string) => `<p class="tell">${text}</p>`

export function measuredPanel(day: string) {
  return `${mast(day)}<h2>How often it opens</h2>
  <p>Worked out on this very vault, with the chalk that is on the glass at this moment.</p>
  <p>It is for a casual player. They follow any chalk that lights something still missing. Where there is none they drop a ball anywhere. Plan your four balls and you will do better than the card says.</p>
  <p>The figures for Mabel and for three friends are typical ones. Nobody knows yet what they will bring. Now and then new chalk lowers the figure: there is more to choose from, and a casual player picks the wrong line.</p>
  ${button('close', 'Back to the glass', 'red main', 'autofocus')}`
}

// ---- What you leave ---------------------------------------------------------------
/** The board as a slate, with two shots chalking themselves on. */
function slate(seed: number, rules: Twist, thrown: Pick<Chalk, 'ball' | 'lane' | 'rail' | 'nudge'>[]) {
  const want = wanted({ twist: rules })
  const all = fit(site(seed), thrown[0]?.ball ?? 0)
  const pegs = all
    .filter((p) => p.id < 0 && !p.kind)
    .map((p) => `<circle cx="${p.x}" cy="${p.y}" r="5"/>`)
    .join('')
  const marks = all
    .filter((p) => p.id >= 0)
    .map(
      (p) =>
        `<g class="${want.includes(p.id) ? 'want' : ''}" transform="translate(${p.x} ${p.y})"><circle r="29"/><g transform="translate(-19 -19) scale(1.58)">${symbol(p.id)}</g></g>`,
    )
    .join('')
  const path = (l: (typeof thrown)[number], i: number) => {
    const shot = shoot(seed, l.ball, l.lane, l.rail, l.nudge)
    let d = ''
    for (const line of strokes(shot))
      for (const [k, p] of line.entries()) {
        const from = line[k - 1]
        const jump = !from || Math.abs(from.x - p.x) + Math.abs(from.y - p.y) > 40
        d += (jump ? 'M' : 'L') + Math.round(p.x) + ' ' + Math.round(p.y)
      }
    const top = shot.frames[0]
    // Two balls down one chute carry their numbers on either side of it.
    return `<path class="line" style="--i:${i}" pathLength="1" d="${d}"/><g class="no" style="--i:${i}" transform="translate(${top.x + (i ? 34 : -34)} ${Math.max(34, top.y + 6)})"><circle r="23"/><text y="11">${l.ball + 1}</text></g>`
  }
  return `<svg class="slate" viewBox="0 0 600 660" role="img" aria-label="Your two shots, in chalk"><g class="pegs">${pegs}</g>${marks}${thrown.map(path).join('')}</svg>`
}
/** A shot as chalk: where it went, and every ball that split off it. It stops short
 * of the cups, which are nobody's business here. */
export const strokes = (shot: Path) =>
  [shot, ...shot.branches].map(({ frames }) => {
    const end = frames.findIndex((p) => p.y > cupY - 40)
    return end < 0 ? frames : frames.slice(0, end)
  })
export function leavePanel(o: {
  day: string
  daily: Daily
  thrown: (Pick<Chalk, 'ball' | 'lane' | 'rail' | 'nudge'> & { lit: number[] })[]
  /** Who has signed, or the name on offer. */
  name: string
  signed: boolean
  crew?: Crew
  house?: boolean
  state: 'sending' | 'in' | 'failed'
  problem: string
}) {
  const lit = [...new Set(o.thrown.flatMap((l) => l.lit))]
  const got = lit.length
    ? `They light ${list(lit.map((id) => 'the ' + say(id)))}.`
    : 'They light nothing wanted.'
  const crew = o.crew && `<b>${o.crew.name}</b>`
  const problem = `<p class="problem" role="status">${o.problem}</p>`
  return `${mast(o.day)}<h2>${o.signed ? 'Your chalk is on the glass' : 'Sign your chalk'}</h2>
  ${slate(o.daily.seed, o.daily.rules, o.thrown)}
  <p class="signed">Signed, <b>${o.name}</b>${o.signed ? '' : button('today:reroll', icon('Shuffle'), 'ink', 'aria-label="Another name"')}</p>
  <p class="fine">${got}${o.thrown.every((l) => l.lit.length) ? '' : ' A line that lights nothing is worth knowing too.'}</p>
  ${
    o.signed
      ? o.state === 'failed'
        ? problem + button('frame:retry', 'Hand it in again', 'red main', 'autofocus')
        : button(
            'frame:glass',
            o.state === 'sending' ? 'Handing it in…' : orders.glass,
            'red main',
            o.state === 'sending' ? 'disabled' : 'autofocus',
          ) + (crew ? `<p class="fine">${crew} can read it now, and you can read theirs.</p>` : '')
      : o.crew
        ? button('today:sign:crew', `Sign and join ${o.crew.name}`, 'red main', 'autofocus') +
          (o.house ? '<p class="fine">Six stand-ins, played by this computer.</p>' : '') +
          problem +
          button('today:sign:alone', 'Sign without a crew', 'plain')
        : button('today:sign:alone', 'Sign it', 'red main', 'autofocus') +
          problem +
          '<p class="fine">A crew can come later. Mabel at the telephone exchange helps those who work alone.</p>'
  }`
}

// ---- The front page ------------------------------------------------------------------
export interface Paper {
  step: Step
  daily: Daily
  glass?: Glass
  table?: Table
  week?: Week
  crew?: Crew
  me: number
  /** What changed since the paper was last open. */
  news: string[]
  /** How often the lock opened when the player last read it. */
  was?: number
  /** Ball that is next in a run under way. */
  ball: number
  /** An old issue, out of the drawer. */
  old: boolean
  /** Yesterday's run is still on the table. */
  left?: string
  /** A heist of this paper's waits under it. */
  over: boolean
  now: number
  midnight: number
  demo?: Demo
  /** What the paper has to say of itself. */
  notice: string
  /** The crew that has a seat for somebody who has signed already. */
  host?: Crew
  line: string
  copied: boolean
  /** The link that leads to this player's crew. */
  invite: string
}
export const copied = 'Copied. Paste it to your friends.'
const wire = (o: Pick<Paper, 'news'>) =>
  o.news.length
    ? `<div class="news" role="status"><b>Since you left</b>${o.news.map((x) => `<p>${x}</p>`).join('')}</div>`
    : ''
function scene(o: Paper) {
  const { house } = words(o.daily.rules)
  return `<div class="scene" style="background-image:url('${scenes[site(o.daily.seed)]}')">${lock(bare(o.daily.rules))}<p><b>${place(o.daily.seed)}</b>${house ? `<span>${house}</span>` : ''}${o.daily.hard ? '<span>A hard lock. There is one a week.</span>' : ''}</p></div>`
}
/** What goes over any page of tonight's. */
const top = (o: Paper) =>
  mast(o.daily.day, o.old ? 'Back issue · ' : '') +
  (o.host
    ? `<div class="news"><b>An invitation</b><p>There is a seat for you in ${o.host.name}. You would read each other’s chalk.</p>${button('today:join', 'Join ' + o.host.name, 'ink strong')}</div>`
    : '')
const lead = (o: Paper) =>
  `${top(o)}<h2><small>${o.old ? 'The vault' : 'Today’s vault'}</small>${words(o.daily.rules).picture}</h2>${scene(o)}
  <p class="inside">${inside(o.daily.day)}</p>`
export function frontPage(o: Paper) {
  const { daily, glass } = o
  const crew = daily.crew?.name ?? o.crew?.name
  const main = (id: string) => button(id, orders[o.step], 'red main', 'autofocus')
  const first = !o.me || (!o.week?.back.some((b) => b.stage !== 'look') && daily.stage === 'look')
  const body: Record<Exclude<Step, 'room' | 'done'>, string> = {
    look: `<p class="seen">${o.crew || daily.crew || daily.seen[0] + daily.seen[1] ? covered(daily.seen, crew ? 'the ' + crew.replace(/^The /, '') : 'your crew') : 'Your first two balls are free.'}</p>
    ${main('today:look')}<p class="fine">Two balls. Nothing counts yet.</p>`,
    looking: `${main('today:resume')}<p class="fine">You have ${half(daily.from)}. Nothing counts yet.</p>`,
    sign: `${main('today:resume')}<p class="fine">Your two balls are thrown. They want a name.</p>`,
    glass: `${wire(o)}${glass ? odds(o, glass) : ''}${main('today:glass')}<p class="fine">One go, four balls. The fewer it takes, the better.</p>`,
    cracking: `${main('today:resume')}<p class="fine">Ball ${o.ball} of four is next.</p>`,
  }
  return `<div class="racket">${lead(o)}${body[o.step as keyof typeof body]}${o.over ? leaveIt : ''}${lost(o)}</div>${first ? how : ''}${rest(o)}`
}
function odds(o: Paper, glass: Glass) {
  const { now, mabel = 0 } = glass.odds
  const was = tenths(o.was ?? now) < tenths(now) ? ` It was ${times(o.was!)} when you left.` : ''
  const then = tenths(mabel) > tenths(now) ? `, and then it is about ${tenths(mabel)}` : ''
  const ring = glass.mabel.rung ? '' : ` Mabel rings in ${ticking(glass.mabel.at, o.now)}${then}.`
  return `<p class="seen">With the chalk on the glass now, this lock opens <b>${times(glass.odds.now)}</b>.${was}${ring}</p>`
}
const leaveIt = button('today:home', 'Leave it for now. It keeps.', 'plain')
const lost = (o: Paper) =>
  (o.left
    ? `<div class="news"><b>Still open</b><p>Your run of ${dateline(o.left)} is where you left it.</p>${button('today:finish', 'Finish it', 'ink')}</div>`
    : '') + (o.notice ? `<p class="fine" role="status">${o.notice}</p>` : '')
const how = `<h3>How it goes</h3><ol class="how"><li><b>Look round.</b> Two free balls, half of the vault. Your crew sees the other half.</li>
  <li><b>Read the chalk.</b> Every shot anybody threw is drawn on the glass. Plan your four balls.</li>
  <li><b>Crack it.</b> One go, four balls. Light the whole picture and the vault opens. The fewer balls, the better.</li></ol>
  <p class="fine">Free to play. No chips in, none out. Miss a day and nothing happens.</p>`

// ---- The end of a run --------------------------------------------------------------------
const stamp = (ball: number) => `<p class="verdict${ball ? '' : ' held'}">${outcome(ball)}</p>`
function telegram(day: string) {
  const who = owing(day)
  return `<section class="telegram"><small>Telegram</small><b>${who.name}, ${who.shop}</b><p>“${who.says}”</p><em>${count(who.weeks)} weeks, paid</em></section>`
}
const waits = (day: string) => {
  const who = owing(day)
  return `<p class="waits">${who.name}, ${who.shop}, is still owed ${low(who.weeks)} weeks.</p>`
}
/** The vault, the moment after it opened or held. The next room is the way on. */
export const openedPanel = (day: string, ball: number, rules: Twist) => {
  const room = rules.job?.kind === 'picture' ? rules.job.room : 'getaway'
  return `${mast(day)}${stamp(ball)}${telegram(day)}
  ${button('choose:' + room, `Into ${titles[room]}`, 'red main', 'autofocus')}
  <p class="fine">Tonight’s room. What it pays is your take, and no part of the result.</p>`
}
export const heldPanel = (day: string) =>
  `${mast(day)}${stamp(0)}${waits(day)}
  ${button('choose:getaway', 'Out by the getaway', 'red main', 'autofocus')}`

function column(table: Table, me: number) {
  if (table.sealed) return ''
  const been = table.rows
    .flatMap((r) => (r.ball === null ? [] : [r]))
    .sort((a, b) => (a.ball || 9) - (b.ball || 9) || a.id - b.id)
  // A line nobody has filled in yet is a line, and nobody is named on it.
  const room = Math.min(3, table.rows.filter((r) => r.ball === null && !r.gone).length)
  return `<table class="crew"><caption>${table.crew.name}</caption><thead><tr><th scope="col">Name</th><th scope="col">Vault</th><th scope="col">Chalk to go by</th></tr></thead><tbody>${been
    .map((r) => {
      const mine = r.id === me ? 0 : r.by.filter((id) => id === me).length
      return `<tr class="${r.you ? 'you' : ''}"><th scope="row">${r.you ? 'You' : r.name} ${label(r)}</th><td>${r.ball ? 'Ball ' + r.ball : 'Held'}</td><td>${chalkOn(r.on)}${mine ? `<small>${mine === 1 ? 'one ball' : low(mine) + ' balls'} on yours</small>` : ''}</td></tr>`
    })
    .join(
      '',
    )}${'<tr class="room" aria-hidden="true"><td colspan="3"></td></tr>'.repeat(room)}</tbody></table>`
}
/** The late edition: what a night came to. It is the card a run ends on, and the
 * front page for as long as the night lasts. */
export function clipping(o: Paper, end?: { state: 'sending' | 'in' | 'failed' | 'other'; problem: string }) {
  const { daily, table } = o
  const crack = daily.crack
  const day = daily.day
  const state =
    end?.state === 'sending'
      ? '<p class="news" role="status">On the wire…</p>'
      : end?.state === 'failed'
        ? `<p class="news" role="status">${end.problem} Your run is kept in this browser.</p>${button('frame:retry', 'Hand it in again', 'red main')}`
        : end?.state === 'other'
          ? '<p class="news" role="status">This vault had been done in another tab. That run stands.</p>'
          : ''
  if (!crack) return `${mast(day)}${state}`
  const next = daily.next
  return `<div class="racket">${top(o)}${stamp(crack.ball)}${crack.ball ? telegram(day) : waits(day)}
  ${state}
  <p class="credit">${credit(crack.by, o.me, table?.rows ?? daily.looks)}</p>
  ${crack.take === undefined ? button('today:resume', 'Back to the vault', 'red main', 'autofocus') : `<p class="fine">The take: <b>${crack.take.toLocaleString('en-US')}</b>${crack.late ? '. Played late, so it is between you and the paper.' : '.'}</p>`}
  ${wire(o)}${table && !crack.late ? column(table, o.me) : ''}
  ${
    o.old || crack.take === undefined
      ? ''
      : `<div class="finis"><b>That’s today done.</b>${next ? `<p>Tomorrow: ${venues[next.place].name}. ${next.blurb}${next.hard ? ' A hard one.' : ''}</p>` : ''}<p>${next ? 'It' : 'The next vault'} opens at midnight, in ${ticking(o.midnight, o.now)}.</p></div>`
  }
  ${
    crack.take === undefined
      ? ''
      : `<div class="paste"><p id="line">${o.line}</p>${button('today:copy', o.copied ? copied : 'Copy that for your friends', 'ink strong')}</div>`
  }
  ${o.old ? button('today:front', 'Back to today’s paper', 'red main', 'autofocus') : end ? button('frame:home', 'Back to the game', 'ink wide', 'autofocus') : ''}${lost(o)}</div>${rest(o)}`
}

const turning = ({ over }: Demo) =>
  `<div class="demo"><p><b>Demo clock</b> ${over ? 'It is evening. The stand-ins have been.' : 'Only this computer’s stand-ins are in it.'}</p>${over ? '' : button('today:evening', 'Skip to this evening', 'ink')}${button('today:tomorrow', 'Skip to tomorrow', 'ink')}</div>`

// ---- Under the fold ------------------------------------------------------------------------
function weekly(o: Paper) {
  const days = o.week && stamps(o.week, o.me)
  if (!days?.some((d) => d.ball !== null)) return ''
  const squares = days
    .map(({ day, ball, late }) => {
      const [weekday, date] = dateline(day, 'short').split(' ')
      return `<li class="${ball === null ? '' : ball ? 'open' : 'held'}${late ? ' late' : ''}" aria-label="${dateline(day)}${ball === null ? '' : ': ' + outcome(ball)}"><small>${weekday}</small><b>${ball === null ? date : ball || 'Held'}</b></li>`
    })
    .join('')
  const crew = o.week?.crew
  const table = crew ? ranked(o.week!) : []
  return `<h3>Your week</h3><ol class="stamps">${squares}</ol>${
    crew && table.length
      ? `<details class="more"><summary>The crew’s week</summary><p class="fine">The first four nights each of you plays count. The rest are for the crew and for fun.</p><table class="crew"><thead><tr><th scope="col">Name</th><th scope="col">Opened</th><th scope="col">Balls</th></tr></thead><tbody>${table
          .map(
            (m) =>
              `<tr class="${m.you ? 'you' : ''}"><th scope="row">${m.you ? 'You' : m.name} ${label(m)}</th><td>${m.opened} of ${m.played}</td><td>${m.balls || ''}</td></tr>`,
          )
          .join('')}</tbody></table></details>`
      : ''
  }`
}
function drawer(o: Paper) {
  const old = o.week?.back ?? []
  if (!old.length) return ''
  return `<details class="more"><summary>Back issues</summary><p class="fine">The last seven nights, with the chalk that was on the glass. Play one late and it pays the name that was waiting.</p><ul class="back">${old
    .map((b) => {
      const who = owing(b.day)
      const state =
        b.stage === 'done'
          ? b.ball
            ? 'Ball ' + b.ball
            : 'Held'
          : b.stage === 'glass'
            ? 'Looked'
            : 'Unopened'
      return `<li>${button('today:issue:' + b.day, `<span><b>${dateline(b.day, 'short')} · ${place(b.seed)}</b><small>${words(b.rules).picture}. ${b.stage === 'done' && b.ball ? 'Paid: ' : 'Owed: '}${who.name}.</small></span><em>${state}</em>`, 'ink')}</li>`
    })
    .join('')}</ul></details>`
}
function people(o: Paper) {
  if (!o.me) return ''
  return o.crew
    ? `<details class="more"><summary>${o.crew.name}</summary><p class="fine">Anybody with this link can join. Only names off our list are ever shown.</p><p class="link" id="invitation">${o.invite}</p>${button('today:invite', 'Copy the invitation', 'ink')}${button('today:quit', 'Leave this crew', 'plain')}</details>`
    : `<h3>A crew</h3><p class="fine">Friends see the half of the vault you do not. Start one and send them the invitation.</p>${button('today:found', 'Start a crew', 'ink wide')}`
}
function rest(o: Paper) {
  if (o.old && o.step !== 'done')
    return `<div class="rest">${button('today:front', 'Back to today’s paper', 'ink wide')}${drawer(o)}</div>`
  return `${o.demo && o.me && !o.old ? turning(o.demo) : ''}<div class="rest">${weekly(o)}${drawer(o)}${people(o)}</div>`
}
export const wirePanel = (day: string, text: string, again: string) =>
  `${mast(day)}<h2>The wire is down</h2><p>${text}</p>${again ? button(again, 'Try again', 'red main', 'autofocus') : ''}`
