// Today's Vault as print: the evening paper, the lock plate over the board, the
// chalk's chips under it, and the cards between them. Plain strings, like every
// other panel. Nothing here asks the league or remembers anything.
import type { Game, Twist } from '../rules'
import type {
  Chalk,
  Crew,
  Daily,
  Demo,
  Face,
  Glass,
  Later,
  Odds,
  Openings,
  Result,
  Table,
  Week,
} from '../league'
import { button, icon, scenes } from '../panels'
import { nightly } from '../payroll'
import { cupY, type Path } from '../physics'
import { shoot } from '../shot'
import { fit, site, venues } from '../tricks'
import {
  after,
  aftermath,
  balls,
  beat,
  brag,
  chalkOn,
  clock,
  count,
  credit,
  dateline,
  errand,
  everybody,
  half,
  inside,
  list,
  low,
  named,
  orders,
  outcome,
  owing,
  par,
  ranked,
  say,
  stamps,
  tally,
  the,
  type Seen,
  type Step,
} from './day'
import { open, wanted, word, type Cell, type Plan } from './glass'

const kinds = ['Moon', 'Star', 'Zap'] as const
export const symbol = (id: number) => icon(kinds[Math.floor(id / 3)])
const place = (seed: number) => venues[site(seed)].name
const label = (who: { standin?: boolean }) => (who.standin ? '<small class="si">stand-in</small>' : '')
/** Running text in which no label breaks at its hyphen. */
const whole = (text: string) => text.replace(/\(stand-ins?\)/g, '<span class="whole">$&</span>')
/** A countdown the page keeps running. */
const ticking = (at: number, now: number) => `<time data-until="${at}">${clock(at - now)}</time>`
const mast = (day: string, over = '') =>
  `<header class="mast"><small>${over}${dateline(day)}</small><b>The Evening Racket</b></header>`
/** The blurb is the picture, then tonight's second rule if there is one. */
const words = (rules: Twist) => {
  const [, picture = '', house = ''] = /^(.*?)\.(?: (.*))?$/.exec(rules.blurb) ?? []
  return { picture, house }
}

// ---- The lock ----------------------------------------------------------------
// Rows of the board, left to right.
const order = [0, 3, 6, 1, 4, 7, 2, 5, 8]
/** The nine symbols in their real places. `read` prints what the chalk says of
 * the ones still missing. */
export function lock(cells: Cell[], read = false) {
  const note = (c: Cell) =>
    c.state === 'lit' || !read
      ? ''
      : c.state === 'blank'
        ? '?'
        : [...c.balls, ...c.taken]
            .sort()
            .map((b) => (c.taken.includes(b) ? `<s>${b + 1}</s>` : b + 1))
            .join(', ')
  const on = (balls: number[]) => 'ball ' + balls.map((b) => b + 1).join(' ')
  const speak = (c: Cell) =>
    say(c.id) +
    (c.state === 'lit'
      ? ' lit'
      : !read
        ? ''
        : c.state === 'blank'
          ? ' not found yet'
          : c.state === 'pencil'
            ? ' pencilled in on ' + on(c.balls)
            : c.balls.length
              ? ' chalked on ' + on(c.balls)
              : ' chalked on ' +
                on(c.taken) +
                (c.state === 'gone' ? ', which cannot be had now' : ', which your plan leaves no room for'))
  const asked = cells.filter((c) => c.want)
  return `<span class="nine" role="img" aria-label="Wanted: ${asked.map(speak).join(', ')}">${order
    .map((id) => {
      const c = cells[id]
      return c.want
        ? `<span class="want ${read || c.state === 'lit' ? c.state : ''}${read && c.balls.length + c.taken.length > 2 ? ' many' : ''}" data-id="${id}">${symbol(id)}<b>${note(c)}</b></span>`
        : `<span data-id="${id}">${symbol(id)}</span>`
    })
    .join('')}</span>`
}
/** The lock with nothing said of it, or with the whole picture lit. */
export const bare = (rules: Twist, state: 'blank' | 'lit' = 'blank'): Cell[] =>
  Array.from({ length: 9 }, (_, id) => ({
    id,
    want: wanted({ twist: rules }).includes(id),
    state,
    balls: [],
    taken: [],
  }))
/** The plate over the board: the lock, and one line of what is going on. */
export function lockPlate(rules: Twist, cells: Cell[], read: boolean, note: string) {
  const { picture, house } = words(rules)
  return `<section class="lockplate">${lock(cells, read)}<p><b>${picture}</b>${house ? `<em>${house}</em>` : ''}<span>${note}</span></p></section>`
}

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
  /** Nothing is going to be thrown. */
  back?: boolean
}) {
  const want = wanted(o.game)
  const have = new Set(o.game.tags)
  return `<div class="tabs" role="group" aria-label="The four balls">${[0, 1, 2, 3]
    .map((ball) => {
      const past = ball < o.game.step && o.from === undefined
      const next = ball === o.game.step && !o.back
      const mine = o.from === undefined || ball === o.from || ball === o.from + 1
      const line = o.lit[ball] ? undefined : o.plan?.[ball]
      const does = o.lit[ball]?.filter((id) => want.includes(id)) ?? line?.lit.filter((id) => !have.has(id))
      for (const id of does ?? []) have.add(id)
      const chalk = (o.lines ?? []).filter((l) => l.ball === ball)
      const cls = [
        past || o.lit[ball] ? 'past' : '',
        next ? 'next' : '',
        mine ? '' : 'off',
        line ? 'pencil' : '',
      ]
      const says = does
        ? (line ? 'pencilled in to light ' : 'lit ') + (list(does.map(say)) || 'nothing new')
        : [next ? 'next' : '', chalk.length ? 'chalk on it: ' + chalk.length : ''].filter(Boolean).join(', ')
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
export function chips(o: {
  game: Game
  lines: Chalk[]
  plan: Plan
  crew: number[]
  at: number
  /** The glass of a vault that is done with, and the shot held up to the light. */
  back?: { pick?: string }
}) {
  const lines = o.lines.filter((l) => l.ball === o.at)
  if (!lines.length)
    return `<p class="chips none">${o.back ? 'Nobody needed this ball.' : 'Nobody has seen this ball.'}</p>`
  const pick = o.back ? o.back.pick : o.plan[o.at] && word(o.plan[o.at]!)
  return `<div class="chips" role="group" aria-label="Chalk on ball ${o.at + 1}">${lines
    .map((l) => {
      const does = l.lit.filter((id) => !o.game.tags.includes(id))
      const others = l.also ?? []
      const name = l.own ? (l.you ? 'Your own' : l.name + '’s own') : l.you ? 'You' : l.name
      // Mabel's are nobody's advice, and whoever reads them should know.
      const kind = (p: Face) => (p.standin ? 'stand-in' : p.id ? '' : 'at random')
      const called = [l, ...others].map((p) => (p.you ? 'You' : [p.name, kind(p)].filter(Boolean).join(', ')))
      // The same chute without it is another ball, and on some nights there is only one.
      const nudge = l.nudge ? 'nudge ' + (l.nudge < 0 ? 'left' : 'right') : ''
      const tags = [kind(l), nudge].filter(Boolean).join(', ')
      return `<button type="button" class="chip" style="--c:${colour(l, o.crew)}" data-cmd="today:chalk:${word(l)}" aria-pressed="${pick === word(l)}" aria-label="${list(called)}: lights ${list(l.lit.map(say)) || 'nothing wanted'}${nudge.replace('nudge', ', with a nudge to the')}" ${open(o.game, l) ? '' : 'disabled'}><i></i><span><b>${name}${others.length ? ` <small>+${others.length}</small>` : ''}</b>${tags ? `<small class="si">${tags}</small>` : ''}</span><em>${l.lit.map((id) => (does.includes(id) ? stood(id) : `<s>${stood(id)}</s>`)).join('') || '–'}</em></button>`
    })
    .join('')}</div>`
}
const tenths = (p: number) => Math.round(10 * p)
const times = (p: number) =>
  tenths(p) > 9
    ? 'nearly every time'
    : tenths(p) < 1
      ? 'hardly ever'
      : tenths(p) === 1
        ? 'about once in 10'
        : `about ${tenths(p)} times in 10`
/** A way that is on the glass still has to be found. */
const unplanned = ({ now }: Pick<Odds, 'now'>) => 'Without a plan: ' + times(now)
/** What there is to wait for, up or down, and nothing that has not been measured. */
function waiting({ now, sure, mabel, friends }: Odds) {
  const most = friends ?? mabel
  if (!most) return 'nothing more to wait for'
  const been = friends && `once ${low(friends.friends)} more ${friends.friends === 1 ? 'has' : 'have'} looked`
  if (sure) return `${been ?? 'once Mabel rings'}, a shorter way ${times(most.shorter)}`
  const then = (later: Later | undefined, when = '') =>
    later && tenths(later.open) !== tenths(now) ? [`${times(later.open)} ${when}`] : []
  const all = [...then(mabel, 'once Mabel rings'), ...then(friends, been)].join(', ')
  // The second figure is out of ten as well, and there is not much room.
  return (
    all.replace(/(times in 10 .*, )about (\d) times in 10/, '$1$2') ||
    'about the same ' + (been ?? 'once Mabel rings')
  )
}
/** That the glass holds a better plan than this one. Which, is the player's to find. */
const better = ({ sure }: Pick<Odds, 'sure'>, plan: number) =>
  sure && sure < plan ? `. The chalk can do it in ${balls(sure)}` : ''
/** Now or later, side by side. The figures are the reason for either. `plan` is the
 * ball the player's own plan opens it on, or 0 where all four of its lines do not. */
export function offer({ odds }: Pick<Glass, 'odds'>, plan?: number) {
  const { sure } = odds
  const now = plan
    ? 'your plan opens it on ball ' + plan + better(odds, plan)
    : plan === 0
      ? 'your plan does not open it' + (sure ? `. The chalk can, in ${balls(sure)}` : '')
      : sure
        ? `the chalk can open it in ${balls(sure)}. ${unplanned(odds)}`
        : 'opens ' + times(odds.now)
  return `<div class="offer">${button('today:crack', `<b>Crack it now</b><small>${now}</small>`)}${button('today:later', `<b>Come back later</b><small>${waiting(odds)}</small>`)}</div>
  ${button('today:odds', 'How is that measured?', 'how-measured')}`
}
export const whose = (l: Chalk) => (l.you ? 'your own chalk' : named({ ...l, name: l.name + '’s chalk' }))
/** What a new line in the plan pushed out of it, and why. */
export const rubbedOut = (l: Chalk, gone: Chalk[]) =>
  `${gone.length > 1 ? 'Balls' : 'Ball'} ${list(gone.map((k) => String(k.ball + 1)))} rubbed out: ${
    gone.some((k) => k.lane === l.lane) ? 'each chute works once' : 'there is one nudge'
  }.`
/** The rail and the Drop button, which says what it is about to do. While the plan
 * is playing itself there is a way to stop it where the rail was. */
export function controls(o: {
  game: Game
  rail: number
  follow?: Chalk
  /** Chalk that a ball pointed by hand runs down all the same, if nobody nudges it. */
  along?: Chalk
  /** The next ball goes by itself in a moment. */
  beat: boolean
  /** Somebody has been at this ball, and the player goes another way. */
  seen: boolean
  /** A later ball of the plan that needs the chute this one would shut. */
  needed?: number
}) {
  const stuck = o.game.twist?.rail
  const side = (way: number) =>
    button(
      way < 0 ? 'left' : 'right',
      icon(way < 0 ? 'ArrowLeft' : 'ArrowRight'),
      o.rail === way ? 'on' : '',
      `aria-label="Tilt ${way < 0 ? 'left' : 'right'}" aria-pressed="${o.rail === way}" ${stuck && stuck !== way ? 'disabled' : ''}`,
    )
  const down = (l: Chalk) =>
    `on ${whose(l)}${l.lit.some((id) => !o.game.tags.includes(id)) ? '' : ', nothing new'}`
  const says = o.follow
    ? down(o.follow)
    : o.needed !== undefined
      ? `ball ${o.needed + 1} needs this chute`
      : o.along
        ? down(o.along)
        : o.seen
          ? 'without chalk'
          : ''
  return `<div class="tilt">${o.beat ? button('today:hold', 'Hold', 'hold') : `${side(-1)}<span>Rail</span>${side(1)}`}</div>
  ${button('drop', `Drop${says ? ` <small>${says}</small>` : ''}`, 'launch' + (o.follow ? ' follow' : '') + (o.beat ? ' fuse' : ''))}`
}
/** Another ball is in view. The next one is one tap away. */
export const back = (ball: number) => button('today:ball:' + ball, `Back to ball ${ball + 1}`, 'launch turn')
export const note = (text: string) => `<p class="tell">${text}</p>`
/** The ball in the air is another tab's. Two of them must not both throw it. */
export const away = (ball: number) =>
  note(`Ball ${ball + 1} is falling in another tab.`) + button('today:here', 'Carry on here', 'launch turn')
/** Under a glass that is only there to look at. */
export function lookBack(o: {
  runs?: Openings['runs']
  /** The shot held up to the light. */
  shot?: Chalk
  /** Whether this player opened it. */
  opened: boolean
  /** The night is over, so whoever did not can go back for it. */
  old?: boolean
}) {
  const by = (who: (Face & { you?: true })[]) => {
    const others = who.filter((p) => !p.you)
    if (others.length === who.length) return 'by ' + everybody(others)
    if (others.length > 2) return `by you and ${low(others.length)} others`
    return 'by you' + (others.length ? ', and by ' + everybody(others) : '')
  }
  const balls = [1, 2, 3, 4].flatMap((ball) => {
    const all = (o.runs ?? []).filter((r) => r.ball === ball)
    return all.length ? [`on ball ${ball} ${by(all)}`] : []
  })
  const says = o.shot
    ? `Thrown ${by([o.shot, ...(o.shot.also ?? [])])}.${o.shot.own ? ' Nobody had chalked it.' : ''}`
    : balls.length
      ? `Opened ${balls.join(', ')}.`
      : o.opened
        ? 'The league does not answer, so this is the chalk alone.'
        : o.old
          ? 'That night is over. You can go back for it from the paper.'
          : 'Tomorrow you can go back for it, with everybody’s chalk on the glass.'
  return note(whole(says)) + button('frame:exit', 'Back to the paper', 'launch turn')
}

export function measuredPanel(day: string) {
  return `${mast(day)}<h2>How often it opens</h2>
  <p>Worked out on this very vault, with the chalk that is on the glass at this moment.</p>
  <p>The same shot on the same ball always runs the same way. So where the chalk can light the whole picture, the card says in how many balls. It does not say with which lines.</p>
  <p>The other figure is how often somebody without a plan opens the lock. They follow any chalk that lights something still missing. Where there is none they drop a ball anywhere. Plan your four balls and you can do better.</p>
  <p>Nobody knows yet what your crew and Mabel will bring, so their figures are typical ones. New chalk can lower a figure: there is more to choose from, and it is easier to pick the wrong line.</p>
  ${button('close', 'Back to the glass', 'red main', 'autofocus')}`
}
const how = `<ol class="how"><li><b>Look round.</b> Two free balls: 1 and 2, or 3 and 4. Others in your crew may get the other two.</li>
  <li><b>Read the chalk.</b> Every shot anybody threw is drawn on the glass. The same shot on the same ball always runs the same way. Plan your four balls.</li>
  <li><b>Crack it.</b> One go, four balls, and each chute works once. Light the whole picture and the vault opens. The fewer balls, the better.</li></ol>`
/** What the question mark explains while this is on the table. */
export const guidePanel = (day: string) => `${mast(day)}<h2>How it goes</h2>${how}
  <ul class="hints"><li>Tap a ball to see its chalk, and a name to pencil that line in. Drop follows it, nudge and all, and the next line of your plan goes by itself.</li>
  <li>Numbers beside a symbol are the balls that have lit it. A question mark is a symbol nobody has lit yet, and a number struck out is gone, or your plan leaves no room for it.</li>
  <li>The pins stand a little differently for every ball. A line on ball 1 is no use on ball 2.</li>
  <li>On a ball of your own time slows down once. Tap left or right to nudge it.</li>
  <li>Mabel works at the telephone exchange. She rings with a few real shots, picked at random. They are not advice.</li>
  <li>The chalk stays as it is from your first ball on.</li></ul>
  ${button('close', 'Back to the glass', 'red main', 'autofocus')}`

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
  const shot = thrown.map((l) => shoot(seed, l.ball, l.lane, l.rail, l.nudge))
  const path = (l: (typeof thrown)[number], i: number) => {
    let d = ''
    for (const line of strokes(shot[i]))
      for (const [k, p] of line.entries()) {
        const from = line[k - 1]
        const jump = !from || Math.abs(from.x - p.x) + Math.abs(from.y - p.y) > 40
        d += (jump ? 'M' : 'L') + Math.round(p.x) + ' ' + Math.round(p.y)
      }
    // The two numbers stand on the outer sides, however close the chutes are.
    const { x, y } = shot[i].frames[0]
    const other = shot[1 - i]?.frames[0].x ?? x + 1
    const side = x < other || (x === other && !i) ? -1 : 1
    return `<path class="line" style="--i:${i}" pathLength="1" d="${d}"/><g class="no" style="--i:${i}" transform="translate(${x + 34 * side} ${Math.max(34, y + 6)})"><circle r="23"/><text y="11">${l.ball + 1}</text></g>`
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
/** A friend may have lit it in a run that is sealed for now, and has shown nobody. */
const first = (ids: number[]) => `Nobody else had shown a way to ${ids.length > 1 ? 'them' : 'it'}.`
export function leavePanel(o: {
  day: string
  daily: Daily
  /** Both shots, and what of the picture each of them lights. */
  thrown: (Pick<Chalk, 'ball' | 'lane' | 'rail' | 'nudge'> & { lit: number[] })[]
  /** What these two lit and nobody before them had. */
  found: number[]
  /** Who has signed, or the name on offer. */
  name: string
  signed: boolean
  /** The name is theirs already: friends know them by it from tonight's job. */
  settled?: boolean
  crew?: Crew
  house?: boolean
  /** The night is over everywhere, so nobody else gets to read these. */
  late?: boolean
  state: 'sending' | 'in' | 'failed'
  problem: string
}) {
  const want = wanted({ twist: o.daily.rules })
  const lit = want.filter((id) => o.thrown.some((l) => l.lit.includes(id)))
  const names = (ids: number[]) => list(ids.map((id) => the(id, want)))
  const each = o.thrown
    .filter((l) => l.lit.length)
    .map((l, i) => `${i ? ', and ball' : 'Ball'} ${l.ball + 1}${i ? '' : ' lights'} ${names(l.lit)}`)
  const got =
    lit.length === want.length
      ? '<b>They light the whole picture.</b> The same two shots will do it again.'
      : lit.length
        ? each.join('') + '.'
        : 'They light no part of the picture. That is worth knowing too.'
  const crew = o.crew && `<b>${o.crew.name}</b>`
  const problem = `<p class="problem" role="status">${o.problem}</p>`
  // Nobody can read it before the league has it.
  const title = !o.signed
    ? 'Sign your chalk'
    : o.state === 'in'
      ? 'Your chalk is on the glass'
      : 'Your two balls are thrown'
  const read = o.late
    ? 'That night is over, so nobody else will read it. You can read everybody’s.'
    : crew && `${crew} can read it now, and you can read theirs.`
  return `${mast(o.day)}<h2>${title}</h2>
  ${slate(o.daily.seed, o.daily.rules, o.thrown)}
  <p class="signed">Signed, <b>${o.name}</b>${o.signed || o.settled ? '' : button('today:reroll', icon('Shuffle'), 'ink', 'aria-label="Another name"')}</p>
  <p class="fine">${o.found.length ? `<b>You found ${names(o.found)}.</b> ${first(o.found)} ` : ''}${got}</p>
  ${
    o.signed
      ? o.state === 'failed'
        ? `<p class="problem" role="status">${o.problem} Your two balls are kept in this browser.</p>` +
          button('frame:retry', 'Hand it in again', 'red main', 'autofocus')
        : button(
            'frame:glass',
            o.state === 'sending' ? 'Handing it in…' : orders.glass,
            'red main',
            o.state === 'sending' ? 'disabled' : 'autofocus',
          ) + (o.state === 'in' && read ? `<p class="fine">${read}</p>` : '')
      : o.crew
        ? button('today:sign:crew', `Sign and join ${o.crew.name}`, 'red main', 'autofocus') +
          (o.house ? '<p class="fine">Six stand-ins, played by this computer.</p>' : '') +
          problem +
          button('today:sign:alone', 'Sign without a crew', 'plain')
        : button('today:sign:alone', 'Sign it', 'red main', 'autofocus') +
          problem +
          '<p class="fine">A crew can come later. Until then Mabel, at the telephone exchange, rings with a few shots picked at random.</p>'
  }`
}

/** What a look was the first to light, for somebody who is past the card by then. */
export const foundIt = (ids: number[], rules: Twist) =>
  `You found ${list(ids.map((id) => the(id, wanted({ twist: rules }))))}. ${first(ids)}`

// ---- The front page ------------------------------------------------------------------
export interface Paper {
  step: Step
  daily: Daily
  glass?: Glass
  /** The ball that the player's own plan opens it on. */
  plan?: number
  openings?: Openings
  table?: Table
  week?: Week
  crew?: Crew
  /** The player sits in other crews as well, and has friends there. */
  several?: boolean
  me: number
  /** What changed since the paper was last open. */
  news: string[]
  /** What the chalk was good for when the player last read it. */
  was?: Seen['odds']
  /** Ball that is next in a run under way. */
  ball: number
  /** An old issue, out of the drawer. */
  old: boolean
  /** Another night's run that is not over, or a look at one that nobody has signed. */
  left?: { day: string; nameless: boolean }
  /** Nights that are over here, and that the league has not heard of yet. */
  unsent: string[]
  /** Something of this paper's is on the table under it. */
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
  /** The crew was started a moment ago, and wants its first friend. */
  founded: boolean
}
export const copied = 'Copied. Paste it to your friends.'
/** The latest of the news. A big crew's would push everything else off the page. */
const latest = (all: string[]) =>
  all.length > 5 ? [`${count(all.length - 4)} more of you have been.`, ...all.slice(-4)] : all
const wire = (o: Pick<Paper, 'news' | 'openings'>) =>
  o.news.length
    ? `<div class="news" role="status"><b>Since you left</b>${latest(o.news)
        .map((x) => `<p>${whole(x)}</p>`)
        .join('')}${o.openings ? button('today:glass', 'See it on the glass', 'ink') : ''}</div>`
    : ''
function scene(o: Paper) {
  const { house } = words(o.daily.rules)
  return `<div class="scene" style="background-image:url('${scenes[site(o.daily.seed)]}')">${lock(bare(o.daily.rules))}<p><b>${place(o.daily.seed)}</b>${house ? `<span>${house}</span>` : ''}</p></div>`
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
/** Who the player is in all this, told once. */
const story =
  '<p class="story"><img src="/lookout.webp" alt=""><span>The Pin Vault Works never paid its night shift. You do: one vault a night, with your friends.</span></p>'
export function frontPage(o: Paper) {
  const { daily, glass } = o
  const crew = daily.crew?.name ?? o.crew?.name
  // A newcomer to the demo is told of its crew before they have met any of it.
  const played = o.me ? !!daily.looks.length && daily.looks.every((l) => l.standin) : !!o.demo
  const them =
    (o.several ? 'your friends' : crew ? 'the ' + crew.replace(/^The /, '') : 'your crew') +
    (played ? ' (stand-ins)' : '')
  const main = (id: string) => button(id, orders[o.step], 'red main', 'autofocus')
  const first = !o.me || (!o.week?.back.some((b) => b.stage !== 'look') && daily.stage === 'look')
  const body: Record<Exclude<Step, 'done'>, string> = {
    look: `<p class="seen">${crew || daily.seen[0] + daily.seen[1] ? whole(errand(daily, them, first)) : 'Your first two balls are free.'}</p>
    ${main('today:look')}<p class="fine">Two balls. Nothing counts yet.${o.demo && !o.me ? ' The stand-ins are played by this computer.' : ''}</p>`,
    looking: `${main('today:resume')}<p class="fine">You have ${half(daily.from)}. Nothing counts yet.</p>`,
    sign: `${main('today:resume')}<p class="fine">Your two balls are thrown. They want a name.</p>`,
    glass: `${wire(o)}${glass ? odds(o, glass) : ''}${main('today:glass')}<p class="fine">One go, four balls. The fewer it takes, the better.</p>`,
    cracking: `${main('today:resume')}<p class="fine">Ball ${o.ball} of four is next.</p>`,
  }
  return `<div class="racket">${lead(o)}${first && daily.stage === 'look' ? story : ''}${body[o.step as keyof typeof body]}${o.over ? leaveIt : ''}${gone(o)}${left(o)}${before(o)}${lost(o)}</div>${first ? `<h3>How it goes</h3>${how}<p class="fine">Nobody in with you yet? Mabel, at the telephone exchange, rings with a few shots picked at random.</p><p class="fine">Free to play. No chips in, none out. Four nights a week count, so there is no need to come every day.</p>` : ''}${rest(o)}`
}
/** What the chalk is good for, in the words of the buttons over the board. */
const good = (at: Pick<Odds, 'now' | 'sure'>) => (at.sure ? 'in ' + balls(at.sure) : times(at.now))
function odds(o: Paper, { odds: at, mabel }: Glass) {
  const now = o.plan
    ? `Your plan opens this lock <b>on ball ${o.plan}</b>${better(at, o.plan)}.`
    : at.sure
      ? `The chalk can open this lock <b>${good(at)}</b>. It does not say with which lines. ${unplanned(at)}.`
      : `With the chalk on the glass now, this lock opens <b>${good(at)}</b>.`
  const was = o.was && good(o.was) !== good(at) ? ` It was ${good(o.was)} when you left.` : ''
  const then =
    !at.sure && at.mabel && tenths(at.mabel.open) !== tenths(at.now)
      ? `, and then it is ${times(at.mabel.open)}`
      : ''
  const ring = mabel && !mabel.rung ? ` Mabel rings in ${ticking(mabel.at, o.now)}${then}.` : ''
  return `<p class="seen">${now}${was}${ring}</p>`
}
/** Friends who have had their go tonight. How it went is not told before this player's. */
function gone({ table }: Paper) {
  const been = table?.sealed ? table.rows.filter((r) => !r.you && r.cracked) : []
  if (!been.length) return ''
  return `<p class="fine">${whole(everybody(been))} ${been.length > 1 ? 'have' : 'has'} been in. How it went stays sealed until you have.</p>`
}
/** The night before, until tonight's is done: what friends made of it after the paper was
 * closed, and the way back into a vault that held. */
function before({ week, me }: Paper) {
  const [night, last] = [week?.eve, week?.back[0]]
  if (!night || last?.day !== night.day) return ''
  const held = !last.ball && !last.paid
  const said = [
    held ? 'Your vault held. Now everybody’s chalk is on it.' : '',
    aftermath(night.runs, me, !!last.ball),
  ].filter(Boolean)
  return said.length
    ? `<div class="news"><b>Last night</b><p>${whole(said.join(' '))}</p>${held ? button('today:issue:' + last.day, 'Go back for it', 'ink') : ''}</div>`
    : ''
}
const leaveIt = button('today:home', 'Leave it for now. It keeps.', 'plain')
const left = (o: Paper) =>
  o.left
    ? `<div class="news"><b>Still open</b><p>${
        o.left.nameless
          ? `Your two balls of ${dateline(o.left.day)} want a name. They are kept until you look round again.`
          : `Your run of ${dateline(o.left.day)} is where you left it.`
      }</p>${button('today:finish', o.left.nameless ? 'Sign for them' : 'Finish it', 'ink')}</div>`
    : ''
const lost = (o: Paper) =>
  (o.unsent.length
    ? `<p class="fine" role="status">The league has not heard of your run of ${list(o.unsent.map((day) => dateline(day)))} yet. It is kept in this browser, and goes out by itself.</p>`
    : '') + (o.notice ? `<p class="fine" role="status">${o.notice}</p>` : '')

// ---- The end of a run --------------------------------------------------------------------
const stamp = (ball: number, late = false) =>
  `<p class="verdict${ball ? '' : ' held'}${late ? ' late' : ''}">${outcome(ball)}</p>`
function telegram(day: string, paid?: number) {
  const who = owing(day)
  return `<section class="telegram"><small>Telegram</small><b>${who.name}, ${who.shop}</b><p>“${who.says}”</p><em>${count(who.weeks)} weeks, paid.</em>${paid ? `<i>${tally(paid)}</i>` : ''}</section>`
}
const waits = (day: string, more: string) => {
  const who = owing(day)
  return `<p class="waits">${who.name}, ${who.shop}, is still owed ${low(who.weeks)} weeks.${more}</p>`
}
/** How much a run did by itself: the less its chalk could promise, the more. */
const alone = ({ sure }: Result) => (sure ? -sure : -9)
function column(table: Table, me: number) {
  if (table.sealed) return ''
  const been = table.rows
    .flatMap((r) => (r.ball === null ? [] : [r]))
    .sort(
      (a, b) =>
        (a.ball || 9) - (b.ball || 9) ||
        alone(a) - alone(b) ||
        a.on.friends - b.on.friends ||
        Number(b.you) - Number(a.you) ||
        a.id - b.id,
    )
  const row = (r: Face & { you: boolean }, vault: string, chalk: string) =>
    `<tr class="${r.you ? 'you' : ''}"><th scope="row">${r.you ? 'You' : r.name} ${label(r)}</th><td>${vault}</td><td>${chalk}</td></tr>`
  const ties = been.some((r, i) => r.ball && r.ball === been[i + 1]?.ball)
  return `<table class="crew"><caption>${table.crew.name}</caption><thead><tr><th scope="col">Name</th><th scope="col">Vault</th><th scope="col">Chalk to go by</th></tr></thead><tbody>${been
    .map((r) => {
      const mine = r.id === me ? 0 : r.by.filter((id) => id === me).length
      const more = [beat(r), mine ? `${mine === 1 ? 'one ball' : low(mine) + ' balls'} on yours` : '']
      const chalk = chalkOn(r.on) + more.map((x) => (x ? `<small>${x}</small>` : '')).join('')
      return row(r, r.ball ? 'Ball ' + r.ball : 'Held', chalk)
    })
    // They have read this glass too, and the crew should know.
    .concat(table.rows.flatMap((r) => (r.ball === null && r.late ? [row(r, 'Late', 'does not count')] : [])))
    .join(
      '',
    )}</tbody></table>${ties ? '<p class="fine">On the same ball, whoever the chalk helped least is first.</p>' : ''}`
}
/** How the card a run ends on got to the league. */
export interface End {
  state: 'sending' | 'in' | 'failed' | 'other'
  problem: string
  /** Somebody went back for a vault, and it held again. Nothing keeps that but this card. */
  again?: Result
}
/** The late edition: what a night came to. It is the card a run ends on, and the
 * front page for as long as the night lasts. */
export function clipping(o: Paper, end?: End) {
  const { daily, table } = o
  const day = daily.day
  const state =
    end?.state === 'sending'
      ? '<p class="news" role="status">Handing it in…</p>'
      : end?.state === 'failed'
        ? `<p class="news" role="status">${end.problem} Your run is kept in this browser.</p>${button('frame:retry', 'Hand it in again', 'ink wide')}`
        : end?.state === 'other'
          ? '<p class="news" role="status">This vault had been done in another tab. That run stands.</p>'
          : ''
  const { crack, paid } = daily
  const run = end?.again ?? paid ?? crack
  if (!run || !crack) return `${mast(day)}${state}`
  // Whoever has opened it is done with it. Whoever has not may go back, from the next day on.
  const back = o.old && !paid && !crack.ball
  // The card of a run is about that run's night, whatever the date is by now.
  const glass = end ? 'frame:glass' : 'today:glass'
  const next = daily.next
  const held = o.old ? '' : ' Tomorrow you can go back, with everybody’s chalk.'
  const small = paid
    ? 'Paid late. Your week stays as it was.'
    : crack.late
      ? 'Played late. Nobody else sees how it went, and it does not count in the week.'
      : back
        ? `Everybody’s chalk is on the glass. Try as often as you like, until ${dateline(after(day, 7))}. Your week stays as it was.`
        : ''
  return `<div class="racket">${top(o)}${end ? '' : wire(o)}${stamp(run.ball, !!paid || !!crack.late)}
  ${run.ball ? telegram(day, daily.payroll) : waits(day, held)}${state}
  <p class="credit">${whole(credit(run.by, o.me, table?.rows ?? daily.looks))}${brag(run) ? ` <b>${brag(run)}</b>` : ''} ${par(run.ball, daily.best)}</p>
  ${back ? button(glass, end?.again ? 'Try it again' : 'Go back for it', 'red main', 'autofocus') : ''}
  ${small ? `<p class="fine">${small}</p>` : ''}
  ${!back && (o.glass || o.openings) ? button(glass, o.openings ? 'See how it was opened' : 'See the glass again', 'ink wide') : ''}
  ${table && !crack.late ? column(table, o.me) : ''}
  ${
    o.old
      ? ''
      : `<div class="finis"><b>That’s today done.</b>${next ? `<p>Tomorrow: ${venues[next.place].name}. ${next.blurb}</p>` : ''}<p>${next ? 'It' : 'The next vault'} opens at midnight, in ${ticking(o.midnight, o.now)}.</p></div>`
  }
  ${left(o)}
  <div class="paste"><p id="line">${o.line}</p>${button('today:copy', o.copied ? copied : 'Copy that for your friends', 'ink strong')}${o.invite ? `<small>The link has a seat in ${o.crew!.name} for whoever opens it.</small>` : ''}</div>
  ${o.old ? button('today:front', 'Back to today’s paper', back ? 'ink wide' : 'red main', back ? 'data-cancel' : 'autofocus data-cancel') : end || o.over ? button('today:home', 'Back to the game', 'ink wide', 'autofocus data-cancel') : ''}${lost(o)}</div>${rest(o)}`
}

const turning = ({ over }: Demo) =>
  `<div class="demo"><p><b>Demo clock</b> ${over ? 'It is evening. The stand-ins have been.' : 'Only this computer’s stand-ins are in it.'}</p>${over ? '' : button('today:evening', 'Skip to this evening', 'ink')}${button('today:tomorrow', 'Skip to tomorrow', 'ink')}</div>`

// ---- Under the fold ------------------------------------------------------------------------
function standings(members: Week['members']) {
  // An older league does not say.
  const alone = members.some((m) => m.chance !== undefined)
  return `<table class="crew"><thead><tr><th scope="col">Name</th><th scope="col">Opened</th>${alone ? '<th scope="col">Chalk alone</th>' : ''}<th scope="col">Balls</th></tr></thead><tbody>${ranked(
    members,
  )
    .map(
      (m) =>
        `<tr class="${m.you ? 'you' : ''}"><th scope="row">${m.you ? 'You' : m.name} ${label(m)}</th><td>${m.opened} of ${m.played}</td>${alone ? `<td>${(m.chance ?? 0).toFixed(1)}</td>` : ''}<td>${m.balls || ''}</td></tr>`,
    )
    .join('')}</tbody></table>${
    alone
      ? '<p class="fine">Chalk alone is how many somebody without a plan opens on average, with the chalk that was there. Whoever beats it by the most comes first.</p>'
      : ''
  }`
}
/** Whoever came first in a week that is over, where there was anybody to come before. */
function led(members: Week['last']) {
  const [first, second] = ranked(members)
  return second ? `<p class="seen"><b>${first.you ? 'You' : whole(named(first))} led the crew.</b></p>` : ''
}
function weekly({ week, me, daily }: Paper) {
  const days = week && stamps(week, me)
  if (!days) return ''
  // Until this one has a result in it, a new week opens with how the last one ended, for
  // whoever was in it.
  if (!days.some((d) => d.ball !== null))
    return week.last.some((m) => m.you)
      ? `<h3>How last week ended</h3>${led(week.last)}${standings(week.last)}`
      : ''
  const squares = days
    .map(({ day, ball, late }) => {
      const cls = [
        ball === null ? '' : ball ? 'open' : 'held',
        late ? 'late' : '',
        day === daily.day ? 'now' : '',
      ]
      return `<li class="${cls.filter(Boolean).join(' ')}" aria-label="${dateline(day)}${ball === null ? '' : ': ' + outcome(ball)}"><small>${dateline(day, 'short').split(' ').slice(0, 2).join(' ')}</small><b>${ball === null ? '' : ball || 'Held'}</b></li>`
    })
    .join('')
  return `<h3>Your week</h3><ol class="stamps">${squares}</ol>${
    week.crew && ranked(week.members).length
      ? `<details class="more"><summary>The crew’s week</summary><p class="fine">The first four nights each of you plays count. The rest are for the crew and for fun.</p>${standings(week.members)}</details>`
      : ''
  }`
}
function drawer(o: Paper) {
  const old = o.week?.back ?? []
  if (!old.length) return ''
  // With tonight's done, a night that nobody was paid on is what there is left to play.
  const next = o.step === 'done' && !o.old && old.some((b) => !b.ball && !b.paid)
  return `<details class="more" ${next ? 'open' : ''}><summary>Back issues</summary><p class="fine">The last seven nights, with the chalk that was on the glass. Play one you have not, or go back for one that held. Open it, and whoever is waiting still gets paid.</p><ul class="back">${old
    .map((b) => {
      const who = owing(b.day)
      const paid = b.paid || b.ball
      const state = b.paid
        ? 'Paid late'
        : b.stage === 'done'
          ? b.ball
            ? 'Ball ' + b.ball
            : 'Held'
          : b.stage === 'glass'
            ? 'Looked'
            : 'Unopened'
      return `<li>${button('today:issue:' + b.day, `<span><b>${dateline(b.day, 'short')} · ${place(b.seed)}</b><small>${words(b.rules).picture}. ${paid ? 'Paid: ' : 'Owed: '}${who.name}.</small></span><em>${state}</em>`, 'ink')}</li>`
    })
    .join('')}</ul></details>`
}
/** Everybody this player has paid, the last one first, with what they wired. */
function thanks({ week }: Paper) {
  const paid = week?.paid?.flatMap((i) => nightly[i] ?? []).reverse()
  if (!paid?.length) return ''
  return `<details class="more"><summary>Your telegrams</summary><p class="fine">${tally(paid.length)}</p><ul class="wires">${paid
    .map((who) => `<li><b>${who.name}, ${who.shop}</b><p>“${who.says}”</p></li>`)
    .join('')}</ul></details>`
}
function people(o: Paper) {
  if (!o.me) return ''
  return o.crew
    ? `<details class="more" ${o.founded ? 'open' : ''}><summary>${o.crew.name}</summary><p class="fine">Anybody with this link can join. Every name here comes from our own list, and nobody can type one.</p><p class="link" id="invitation">${o.invite}</p>${button('today:invite', 'Copy the invitation', 'ink')}<details class="quit"><summary>Leave this crew</summary><p class="fine">You will not read each other’s chalk any more. An invitation brings you back.</p>${button('today:quit', 'Leave ' + o.crew.name, 'ink')}</details></details>`
    : `<h3>A crew</h3><p class="fine">Friends may get the two balls you do not, and you read each other’s chalk. Start one and send them the invitation.</p>${button('today:found', 'Start a crew', 'ink wide')}`
}
function rest(o: Paper) {
  if (o.old)
    return `<div class="rest">${o.step === 'done' ? '' : button('today:front', 'Back to today’s paper', 'ink wide')}${drawer(o)}</div>`
  return `${o.demo && o.me ? turning(o.demo) : ''}<div class="rest">${weekly(o)}${thanks(o)}${people(o)}${drawer(o)}</div>`
}
export const wirePanel = (day: string, text: string, again: string) =>
  `${mast(day)}<h2>The wire is down</h2><p>${text}</p>${again ? button(again, 'Try again', 'red main', 'autofocus') : ''}`
