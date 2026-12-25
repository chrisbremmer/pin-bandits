// Today's Vault as print: the evening paper, the lock plate over the board, the
// chalk's chips under it, and the cards between them. Plain strings, like every
// other panel. Nothing here asks the league or remembers anything.
import type { Action, Game, Twist } from '../rules'
import type {
  Chalk,
  Crew,
  Daily,
  Demo,
  Face,
  From,
  Glass,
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
  ahead,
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
  nth,
  orders,
  outcome,
  owing,
  par,
  ranked,
  say,
  sealed,
  stamps,
  tally,
  the,
  type Seen,
  type Step,
  wanting,
} from './day'
import { open, wanted, word, yours, type Cell, type Plan } from './glass'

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
/** The blurb is the picture, then tonight's second rule if there is one. Once ball 1 has
 * been `shown` to somebody it is not theirs alone any more. */
const words = (rules: Twist, shown = false) => {
  const [, picture = '', house = ''] = /^(.*?)\.(?: (.*))?$/.exec(rules.blurb) ?? []
  return { picture, house: rules.own && shown ? 'Ball 1 was everybody’s own.' : house }
}

// ---- The lock ----------------------------------------------------------------
// Rows of the board, left to right.
const order = [0, 3, 6, 1, 4, 7, 2, 5, 8]
/** The nine symbols in their real places. `read` prints what the chalk says of
 * the ones still missing. */
export function lock(cells: Cell[], read = false) {
  // Three numbers or four stand in twos, where a comma at the end of a line looks like a slip.
  const many = (c: Cell) => read && c.balls.length + c.taken.length > 2
  const note = (c: Cell) =>
    c.state === 'lit' || !read
      ? ''
      : c.state === 'blank'
        ? '?'
        : [...c.balls, ...c.taken]
            .sort()
            .map((b) => (c.taken.includes(b) ? `<s>${b + 1}</s>` : b + 1))
            .join(many(c) ? ' ' : ', ')
  const on = (balls: number[]) => 'ball ' + balls.map((b) => b + 1).join(' ')
  const speak = (c: Cell) =>
    say(c.id) +
    (c.state === 'lit'
      ? ' lit'
      : !read
        ? ''
        : c.state === 'blank'
          ? ' not chalked yet'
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
        ? `<span class="want ${read || c.state === 'lit' ? c.state : ''}${many(c) ? ' many' : ''}" data-id="${id}">${symbol(id)}<b>${note(c)}</b></span>`
        : `<span data-id="${id}">${symbol(id)}</span>`
    })
    .join('')}</span>`
}
/** The lock with nothing said of it but what is `lit`. */
export const bare = (rules: Twist, lit: number[] = []): Cell[] =>
  Array.from({ length: 9 }, (_, id) => ({
    id,
    want: wanted({ twist: rules }).includes(id),
    state: lit.includes(id) ? 'lit' : 'blank',
    balls: [],
    taken: [],
  }))
/** The plate over the board: the lock, and one line of what is going on. */
export function lockPlate(rules: Twist, cells: Cell[], read: boolean, note: string, shown?: boolean) {
  const { picture, house } = words(rules, shown)
  // There is one line for the rule. What it means for ball 1 is said under the board.
  const rule = house.replace(/:.*/, '.')
  return `<section class="lockplate">${lock(cells, read)}<p><b>${picture}</b>${rule ? `<em>${rule}</em>` : ''}<span>${note}</span></p></section>`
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
      const own = !ball && yours(o.game, chalk)
      const says = does
        ? (line ? 'pencilled in to light ' : 'lit ') + (list(does.map(say)) || 'nothing new')
        : [own ? 'your own' : '', next ? 'next' : '', chalk.length ? 'chalk on it: ' + chalk.length : '']
            .filter(Boolean)
            .join(', ')
      const inside = does
        ? does.map(symbol).join('') || '–'
        : own
          ? '<small>yours</small>'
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
  /** The chalk that Drop goes down as it is set. */
  on?: Chalk
  /** Mabel has looked hers up. */
  works?: boolean
  /** The half that whoever looks round next will be given. */
  next?: From
  /** The glass of a vault that is done with, and the shot held up to the light. */
  back?: { pick?: string; opened?: boolean }
}) {
  const lines = o.lines.filter((l) => l.ball === o.at)
  if (!lines.length) {
    const own = !o.at && o.game.twist?.own
    // Which chutes to stay out of is all that a plan has to say about a ball of one's own.
    const taken = o.plan.flatMap((l) => (l ? [String(l.lane + 1)] : [])).sort()
    const needs = `Your plan needs chute${taken.length > 1 ? 's' : ''} ${list(taken)}.`
    // A dark ball is what a friend is wanted for, and it says so while one can still come.
    const comes = o.next === o.at || o.next === o.at - 1 ? ' Whoever looks round next gets it.' : ''
    const says = own
      ? o.back
        ? 'This one was your own.'
        : `This one is your own. ${taken.length ? needs : 'Leave the other balls their chutes.'}`
      : o.back
        ? `Nobody ${o.back.opened ? 'needed' : 'looked at'} this ball.`
        : 'No chalk on this ball yet.' + comes
    return `<p class="chips none">${says}</p>`
  }
  const chosen = o.on ?? o.plan[o.at]
  const pick = o.back ? o.back.pick : chosen && word(chosen)
  return `<div class="chips" role="group" aria-label="Chalk on ball ${o.at + 1}">${lines
    .map((l) => {
      const does = l.lit.filter((id) => !o.game.tags.includes(id))
      const others = l.also ?? []
      const name = l.own ? (l.you ? 'Your own' : l.name + '’s own') : l.you ? 'You' : l.name
      // Mabel's are nobody's advice, and whoever reads them should know. Where she has looked
      // them up both say the same: which of them works is for the player to find out. What that
      // is worth is said over the board, of the glass before the first ball. After that the way
      // may be shut.
      const hers = o.works ? 'looked up' : 'at random'
      const kind = (p: Face) => (p.standin ? 'stand-in' : p.id ? '' : hers)
      const called = [l, ...others].map((p) => (p.you ? 'You' : [p.name, kind(p)].filter(Boolean).join(', ')))
      // The same chute without it is another ball, and on some nights there is only one.
      const nudge = l.nudge ? 'nudge ' + (l.nudge < 0 ? 'left' : 'right') : ''
      const tags = [kind(l), nudge].filter(Boolean).join(', ')
      return `<button type="button" class="chip" style="--c:${colour(l, o.crew)}" data-cmd="today:chalk:${word(l)}" aria-pressed="${pick === word(l)}" aria-label="${list(called)}: lights ${list(l.lit.map(say)) || 'nothing wanted'}${nudge.replace('nudge', ', with a nudge to the')}" ${open(o.game, l) ? '' : 'disabled'}><i></i><span><b>${name}${others.length ? ` <small>+${others.length}</small>` : ''}</b>${tags ? `<small class="si">${tags}</small>` : ''}</span><em>${l.lit.map((id) => (does.includes(id) ? stood(id) : `<s>${stood(id)}</s>`)).join('') || '–'}</em></button>`
    })
    .join('')}</div>`
}
/** What she says when she has looked them up, over the glass of such a ball. */
export const lookedUp = 'Mabel: “I looked them up. On each ball at least one of these works.”'
const tenths = (p: number) => Math.round(10 * p)
const times = (p: number) =>
  tenths(p) > 9
    ? 'nearly every time'
    : tenths(p) < 1
      ? 'hardly ever'
      : tenths(p) === 1
        ? 'about once in 10'
        : `about ${tenths(p)} times in 10`
/** The riddle, on a slip of paper over the names. It says how far the chalk goes, or what
 * is not on it yet, and never which line to take. With every ball pencilled in that can be,
 * or a plan that opens the lock, it is about that plan. */
export function riddle(o: { game: Game; lines: Chalk[]; sure: number; plan: Plan; ends: number }) {
  const want = wanted(o.game)
  // A ball 1 of one's own is not one that nobody has tried yet, and no plan has a line for it.
  // Everything else holds as long as it leaves the other balls their chutes.
  const own = yours(o.game, o.lines)
  const balls = own ? [1, 2, 3] : [0, 1, 2, 3]
  const dark = (lines: (Chalk | undefined)[]) => want.filter((id) => !lines.some((l) => l?.lit.includes(id)))
  const names = (ids: number[]) =>
    ids.length === want.length
      ? 'any of it'
      : ids.length > 2
        ? low(ids.length) + ' of the symbols'
        : list(
            ids.map((id) => the(id, want)),
            'or',
          )
  const say = (text: string) => `<p class="riddle">${text}</p>`
  if (o.ends)
    return say(
      `Your plan works${own ? ' as long as ball 1 stays out of its chutes' : ''}${o.ends > o.sure ? `. The chalk has a shorter way, in ${low(o.sure)}.` : ', and the chalk has no shorter way.'}`,
    )
  if (balls.every((ball) => o.plan[ball]))
    return say(
      `This plan does not light ${names(dark(o.plan))}${own ? ', so ball 1 has to' : ''}. The chalk ${o.sure ? 'can open this lock in ' + low(o.sure) : 'has no sure way yet'}.`,
    )
  const missing = dark(o.lines)
  const untried = balls.flatMap((ball) => (o.lines.some((l) => l.ball === ball) ? [] : [String(ball + 1)]))
  // What friends have lit in runs of their own is sealed, so this is about the chalk.
  const dim = missing.length ? 'no chalk lights ' + names(missing) : ''
  const none = untried.length
    ? `${dim ? ', and none' : 'no chalk'} is on ball${untried.length > 1 ? 's' : ''} ${list(untried)}`
    : ''
  return say(
    (o.sure
      ? `The chalk can open this lock in ${low(o.sure)}${own ? ' if ball 1 keeps out of its way.' : '. It does not say with which lines.'}`
      : `No sure way yet: ${dim + none || 'every symbol has been lit, but not all in one go'}.`) +
      ' Tap a name to use that shot.',
  )
}
/** What a night still brings for whoever comes back later, or why there is nothing to come
 * back for. Every figure has been measured: with one friend in, and with as many as can
 * still come. */
export function coming(
  { odds: { now, sure, friends = [] }, friends: been }: Pick<Glass, 'odds' | 'friends'>,
  o: Pick<Paper, 'old' | 'demo'>,
) {
  // An evening of the demo has brought everybody who comes at all.
  const most = o.demo?.over ? undefined : friends.at(-1)
  if (!most)
    return {
      back: false,
      says: o.old ? 'that night is over' : been ? 'everybody has been' : 'nobody else is coming',
    }
  const more = (n: number) => `${low(n)} ${been ? 'more ' : ''}${n === 1 ? 'friend' : 'friends'}`
  const about = (p: number) =>
    tenths(p) > 9 ? 'nearly always' : tenths(p) < 1 ? 'hardly ever' : String(tenths(p))
  const steps = friends.filter((at, i) => about(at.open) !== about(i ? friends[i - 1].open : now))
  if (!steps.length)
    return {
      back: true,
      says: sure
        ? `with ${more(most.friends)}, a shorter way ${times(most.shorter)}`
        : `about the same with ${more(most.friends)} in`,
    }
  const all = steps.map((at, i) => `${about(at.open)} with ${i ? low(at.friends) : more(at.friends) + ' in'}`)
  return { back: true, says: (/^\d/.test(all[0]) ? 'about ' : '') + all.join(', ') }
}
/** Now or later. The big button says what comes of it for whoever presses nothing but
 * Drop from there on, or what the plan does. The other one is the way out, and says what
 * there is to come back for. */
export function offer(o: {
  /** How often only pressing Drop opens it, and on which ball where all of that is known. */
  drop: { open: number; ball: number }
  plan: Plan
  /** The ball the plan opens it on, or 0. */
  ends: number
  then: ReturnType<typeof coming>
}) {
  const { open, ball } = o.drop
  const lines = o.plan.filter((l) => !!l).length
  const how =
    open < 1e-9
      ? 'it stays shut'
      : open > 1 - 1e-9
        ? 'it opens' + (ball ? ' on ball ' + ball : '')
        : times(open)
  const now = o.ends
    ? `your plan opens it ${o.plan.slice(0, o.ends).every(Boolean) ? 'on' : 'by'} ball ${o.ends}`
    : lines === 4
      ? 'this plan cannot open it'
      : `${lines ? 'your plan and just drop' : 'just drop'}: ${how}`
  return `<div class="offer">${button('today:crack', `<b>Crack it now</b><small>${now}</small>`)}${button('today:later', `<b>${o.then.back ? 'Come back later' : 'Back to the paper'}</b><small>${o.then.says}</small>`, 'quiet')}</div>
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
  /** The chalk that Drop goes down as it is set. */
  follow?: Chalk
  /** The next ball goes by itself, in so many milliseconds, of which some have gone. */
  beat?: { ms: number; gone: number }
  /** Without chalk: the player has set it by hand, or it was drawn by lot because none
   * helps, because the ball is `yours` and has none, or because the player will not have the
   * chalk there is and is `off` it. A look round has no chalk to speak of. */
  own?: 'hand' | 'lot' | 'yours' | 'off'
  /** There is chalk that would, down a chute or with a nudge that the plan needs. */
  helps?: boolean
  /** A later ball of the plan that needs the chute this one would shut, or `chalk` where a
   * sure way needs it that nobody has pencilled in. */
  needed?: number | 'chalk'
}) {
  const stuck = o.game.twist?.rail
  const side = (way: number) =>
    button(
      way < 0 ? 'left' : 'right',
      icon(way < 0 ? 'ArrowLeft' : 'ArrowRight'),
      o.rail === way ? 'on' : '',
      `aria-label="Tilt ${way < 0 ? 'left' : 'right'}" aria-pressed="${o.rail === way}" ${stuck && stuck !== way ? 'disabled' : ''}`,
    )
  const dull = o.follow && !o.follow.lit.some((id) => !o.game.tags.includes(id))
  const needs =
    o.needed === undefined
      ? ''
      : `${o.needed === 'chalk' ? 'a sure way' : `ball ${o.needed + 1}`} needs this chute`
  // Until somebody aims it the button has, and it says how.
  const lot = {
    yours: 'your own ball',
    off: 'off the chalk',
    lot: `no chalk ${o.helps ? 'fits' : 'helps'}`,
  }
  // There is room for two lines. Whose chalk it is the lit name says as well, and this it does not.
  const says =
    needs ||
    (o.follow
      ? `on ${whose(o.follow)}${dull ? ', nothing new' : ''}`
      : o.own === 'hand'
        ? 'a shot of your own'
        : o.own
          ? lot[o.own] + ': at random'
          : '')
  // A fuse goes on burning where it was when the glass is printed again.
  const fuse = o.beat ? `style="--fuse:${o.beat.ms}ms;--gone:${-Math.round(o.beat.gone)}ms"` : ''
  return `<div class="tilt">${o.beat ? hold() : `${side(-1)}<span>Rail</span>${side(1)}`}</div>
  ${button('drop', `Drop${says ? ` <small>${says}</small>` : ''}`, 'launch' + (o.follow ? ' follow' : '') + (o.beat ? ' fuse' : ''), fuse)}`
}
/** The plan plays itself until somebody presses this. While a ball falls it is about the
 * next one, and stays down. */
export const hold = (pressed = false, cls = 'hold') =>
  button('today:hold', 'Hold', cls, `aria-label="Hold the next ball" aria-pressed="${pressed}"`)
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
  /** A friend threw it down this player's line. */
  yours?: boolean
  /** Whether this player opened it. */
  opened: boolean
  /** The night is over, so whoever did not can go back for it. */
  old?: boolean
  /** Ball 1 was everybody's own, so nobody could have chalked it. */
  own?: boolean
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
  const others = (o.runs ?? []).filter((r) => !r.ball)
  const says = o.shot
    ? `Thrown ${by([o.shot, ...(o.shot.also ?? [])])}${o.yours ? ', down your line' : ''}.${o.shot.own && !(o.own && !o.shot.ball) ? ' Nobody had chalked it.' : ''}`
    : balls.length
      ? `Opened ${balls.join(', ')}.${others.length ? ` ${everybody(others)} ${others.length > 1 ? 'were' : 'was'} here too.` : ''}`
      : o.opened
        ? 'The league does not answer, so this is the chalk alone.'
        : o.old
          ? 'That night is over. You can go back for it from the paper.'
          : 'Tomorrow you can go back for it, with everybody’s chalk on the glass.'
  return note(whole(says)) + button('frame:exit', 'Back to the paper', 'launch turn')
}

export function measuredPanel(day: string, own = false) {
  return `${mast(day)}<h2>How often it opens</h2>
  <p>Worked out on this very vault, with the chalk that is on the glass at this moment.</p>
  <p>The same shot on the same ball always runs the same way. So where the chalk can light the whole picture, the glass says in how many balls. It does not say with which lines. That is for you to find out.</p>
  ${own ? '<p>None of those lines is on ball 1, which is your own. The way works whatever your ball lights, as long as it goes down a chute that the others do not need.</p>' : ''}
  <p><b>Just drop</b> is for somebody who presses Drop four times and touches nothing else. Every ball is set for them, on the line that lights the most of what is missing. Where no chalk helps, it is set by lot on a shot nobody has thrown, and stays out of the chutes that a sure way still needs. The figure is the chance of exactly that, with your own lines wherever you have pencilled some in. Plan ${own ? 'balls 2 to 4' : 'all four balls'} and you can often do better.</p>
  <p>Nobody knows yet what your crew will bring, so their figures are typical ones. New chalk can lower a figure: the line that lights the most now can take the chute that a later ball needs.</p>
  ${button('close', 'Back to the glass', 'red main', 'autofocus')}`
}
const how = (own = false) => `<ol class="how"><li><b>Look round.</b> Two free balls: ${
  own
    ? '2 and 3, or 3 and 4. Nobody gets to see ball 1.'
    : '1 and 2, or 3 and 4. Others in your crew may get the other two.'
}</li>
  <li><b>Read the chalk.</b> Every shot anybody threw is drawn on the glass. The same shot on the same ball always runs the same way. ${own ? 'Ball 1 is yours to try. Plan the other three.' : 'Plan your four balls.'}</li>
  <li><b>Crack it.</b> One go, four balls, and each chute works once. Light the whole picture and the vault opens. The fewer balls, the better.</li></ol>`
/** What the question mark explains while this is on the table. */
export const guidePanel = (day: string, own?: boolean) => `${mast(day)}<h2>How it goes</h2>${how(own)}
  <ul class="hints"><li>Tap a ball to see its chalk, and a name to pencil that line in. Your plan plays itself, nudges and all, until you press Hold.</li>
  <li>A ball without a line is set on the one that lights the most of what is missing. You can always aim it somewhere else.</li>
  <li>Numbers beside a symbol are the balls that have lit it. A question mark is a symbol that no chalk lights yet, and a number struck out is gone, or your plan leaves no room for it.</li>
  <li>The pins stand a little differently for every ball. A line on ball 1 is no use on ball 2.</li>
  <li>On some nights ball 1 is your own: nobody’s chalk is on it before you have had your go. Your plan waits for that ball, and plays itself after it if it left the plan its chutes.</li>
  <li>On a ball of your own time slows down once. Tap left or right to nudge it.</li>
  <li>Mabel, at the telephone exchange, rings right after your look or not at all: on your first night, when nobody else in your crews looked round the day before, and after two vaults in a row that held. Her shots hang on nobody’s glass but yours, picked at random and no advice, unless the glass says that she looked them up, which she tries on your first night and after three that held.</li>
  <li>Once your first ball drops, no new chalk comes in. The run is played on the glass as it is then.</li>
  <li>Keys: 1–5 aim, ← → tilt and nudge, Space drops.</li></ul>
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
  /** For the group chat, once the league has the look and there is somebody to ask. */
  line?: string
  copied?: boolean
  /** Nobody is in it with them yet: what to send a friend, or a crew to start first, or
   * the one that has asked them in. */
  invite?: string
  solo?: boolean
  host?: Crew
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
    : crew && `${crew} can read it now${o.daily.looks.length ? ', and you can read theirs' : ''}.`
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
          ) +
          // Whoever is first has nothing of theirs to read yet. What to wait for is in the line.
          (o.state === 'in' && read && !o.invite ? `<p class="fine">${read}</p>` : '') +
          paste(o) +
          (o.crew && o.invite ? invitation(o.crew, o.invite) : '') +
          (o.solo && o.host ? button('today:join', 'Join ' + o.host.name, 'ink wide') : '') +
          (o.solo && !o.host
            ? button('today:found', 'Play with friends', 'ink wide') +
              '<p class="fine">It starts a crew, and you send them the link.</p>'
            : '')
      : o.crew
        ? button('today:sign:crew', `Sign and join ${o.crew.name}`, 'red main', 'autofocus') +
          (o.house ? '<p class="fine">Six stand-ins, played by this computer.</p>' : '') +
          problem +
          button('today:sign:alone', 'Sign without a crew', 'plain')
        : button('today:sign:alone', 'Sign it', 'red main', 'autofocus') +
          problem +
          `<p class="fine">A crew can come later. Until then Mabel, at the telephone exchange, rings with two shots for ${unseen(o.daily.rules)}.</p>`
  }`
}

/** The balls that Mabel has shots for on a first night. A ball 1 of one's own is not among
 * them. */
const unseen = ({ own }: Twist) => (own ? 'a' : 'each') + ' ball you have not looked at'

/** What a look was the first to light, for somebody who is past the card by then. */
export const foundIt = (ids: number[], rules: Twist) =>
  `You found ${list(ids.map((id) => the(id, wanted({ twist: rules }))))}. ${first(ids)}`

// ---- The front page ------------------------------------------------------------------
/** What the last night the player was here for came to after they had left. */
export interface Eve {
  day: string
  lines: string[]
  /** Friends in it, and the one whose run can be seen on the glass. */
  friends: number
  who: number
}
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
  me: number
  /** What changed since the paper was last open. */
  news: string[]
  /** The friend that the last of it is about. */
  about?: number
  /** What came in while this card was open, and the friend that the last of it is about. */
  just?: { lines: string[]; who: number }
  /** For the first paper of a new day. */
  eve?: Eve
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
  /** For the group chat: what this night still wants, or how it went. */
  line: string
  copied: boolean
  /** What to send a friend: a sentence, and the link that leads to this player's crew. */
  invite: string
  /** Nobody else is in the crew yet. */
  alone?: boolean
  /** The player wants out of the crew, and is asked once. */
  quitting?: boolean
  /** The crew they have just left. */
  quit?: string
}
export const copied = 'Copied. Paste it to your friends.'
/** An address can hold anything, and a page prints it as text. */
const plain = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const paste = (o: { line?: string; copied?: boolean }) =>
  o.line
    ? `<div class="paste"><p id="line">${plain(o.line)}</p>${button('today:copy', o.copied ? copied : 'Copy that for your friends', 'ink strong')}</div>`
    : ''
/** The one link with a seat behind it, and something to say with it. */
const invitation = (crew: Crew, text: string) =>
  `<div class="paste"><p id="invitation">${plain(text)}</p>${button('today:invite', 'Copy the invitation', 'ink strong')}<small>The link has a seat in ${crew.name} for whoever opens it.</small></div>`
/** The latest of the news. A big crew's would push everything else off the page. */
const latest = (all: string[], most = 5) =>
  all.length > most ? [`${count(all.length - most + 1)} more of you have been.`, ...all.slice(1 - most)] : all
const bulletin = (title: string, lines: string[], see = '', cls = '') =>
  lines.length
    ? `<div class="news${cls}" role="status"><b>${title}</b>${lines
        .map((x) => `<p>${whole(x)}</p>`)
        .join('')}${see && button(see, 'See it on the glass', 'ink')}</div>`
    : ''
const wire = ({ news, about, openings }: Pick<Paper, 'news' | 'about' | 'openings'>) =>
  bulletin('Since you left', latest(news), openings && 'today:glass' + (about ? ':' + about : ''))
/** News for an open card goes along its lower edge, where it moves nothing and covers little. */
const strip = ({ just, openings }: Paper) =>
  just ? bulletin('Just in', latest(just.lines, 2), openings && 'today:glass:' + just.who, ' just') : ''
function lately({ eve, daily }: Paper) {
  if (!eve) return ''
  const title = nth(daily.day) - nth(eve.day) > 1 ? dateline(eve.day).split(' ')[0] : 'Last'
  return bulletin(title + ' night', eve.lines, eve.who ? 'today:eve' : '')
}
function scene(o: Paper) {
  const { house } = words(o.daily.rules)
  return `<div class="scene" style="background-image:url('${scenes[site(o.daily.seed)]}')">${lock(bare(o.daily.rules))}<p><b>${place(o.daily.seed)}</b>${house ? `<span>${house}</span>` : ''}</p></div>`
}
/** What goes over any page of tonight's. */
const top = (o: Paper) =>
  mast(o.daily.day, o.old ? 'Back issue · ' : '') +
  lately(o) +
  (o.host
    ? `<div class="news"><b>An invitation</b><p>There is a seat for you in ${o.host.name}. You would read each other’s chalk.</p>${button('today:join', 'Join ' + o.host.name, 'ink strong')}</div>`
    : '')
/** An old vault that can still be opened, in one line: the latest that held or, once
 * tonight's is `done`, the latest that this player has not been to. */
function shut(o: Paper, done = false) {
  const back = (o.week?.back ?? []).filter((b) => !b.ball && !b.paid && b.day !== o.left?.day)
  const held = back.find((b) => b.stage === 'done')
  const it = held ?? (done ? back[0] : undefined)
  if (!it || o.old) return ''
  const ago = nth(o.daily.day) - nth(it.day)
  const vault =
    (ago === 1 ? 'Yesterday' : (ago > 6 ? 'Last ' : '') + dateline(it.day).split(' ')[0]) + '’s vault'
  const says = held ? vault + ' held. Go back for it' : `Want another? ${vault} is still shut`
  return button('today:issue:' + it.day, says, 'plain shut')
}
const lead = (o: Paper) =>
  `${top(o)}${shut(o)}<h2><small>${o.old ? 'The vault' : 'Today’s vault'}</small>${words(o.daily.rules).picture}</h2>${scene(o)}
  <p class="inside">${inside(o.daily.day)}</p>`
/** Who the player is in all this, told once. */
const story =
  '<p class="story"><img src="/lookout.webp" alt=""><span>The Pin Vault Works never paid its night shift. You do: one vault a night, with your friends.</span></p>'
export function frontPage(o: Paper) {
  const { daily, glass } = o
  const seat = daily.crew ? ` There is a seat for you in ${daily.crew.name}.` : ''
  const main = (id: string) => button(id, orders[o.step], 'red main', 'autofocus')
  const first = !o.me || (!o.week?.back.some((b) => b.stage !== 'look') && daily.stage === 'look')
  // Whoever is new among them is in the news, and once is enough.
  const been = o.news.some((x) => x.endsWith(sealed)) ? '' : ahead(o.table)
  const early = been && `<p class="fine">${whole(been)}</p>`
  const body: Record<Exclude<Step, 'done'>, string> = {
    look: `<p class="seen">${seat || o.crew || daily.looks.length ? whole(errand(daily, first)) : 'Your first two balls are free.'}</p>
    ${main('today:look')}<p class="fine">Two balls. Nothing counts yet.${seat}${o.demo && !o.me ? ' The stand-ins are played by this computer.' : ''}</p>${early}`,
    looking: `${main('today:resume')}<p class="fine">You have ${half(daily.from)}. Nothing counts yet.</p>`,
    sign: `${main('today:resume')}<p class="fine">Your two balls are thrown. They want a name.</p>`,
    glass: `${wire(o)}${glass ? odds(o, glass) : ''}${main('today:glass')}<p class="fine">One go, four balls. The fewer it takes, the better.</p>${early}${paste(o)}`,
    cracking: `${main('today:resume')}<p class="fine">Ball ${o.ball} of four is next.</p>`,
  }
  return `<div class="racket">${lead(o)}${first && daily.stage === 'look' ? story : ''}${body[o.step as keyof typeof body]}${o.over ? leaveIt : ''}${left(o)}${lost(o)}</div>${first ? `<h3>How it goes</h3>${how(daily.rules.own)}<p class="fine">Nobody in with you yet? On your first night Mabel, at the telephone exchange, rings with two shots for ${unseen(daily.rules)}.</p><p class="fine">Free to play. No chips in, none out. Four nights a week count, so there is no need to come every day.</p>` : ''}${rest(o)}`
}
/** What comes of only pressing Drop, as the button over the glass says it: where all of it is
 * known there is no "nearly". */
const dropping = (p: number) =>
  'Just dropping ' + (p > 1 - 1e-9 ? 'opens it' : p < 1e-9 ? 'leaves it shut' : 'opens it ' + times(p))
/** What the chalk is good for, in the words of the buttons over the board. */
const good = (at: Pick<Odds, 'now' | 'sure'>) => (at.sure ? 'in ' + balls(at.sure) : times(at.now))
/** That the glass holds a better plan than this one. Which, is the player's to find. */
const better = ({ sure }: Pick<Odds, 'sure'>, plan: number) =>
  sure && sure < plan ? `. The chalk can do it in ${balls(sure)}` : ''
function odds(o: Paper, glass: Glass) {
  const { odds: at, lines } = glass
  // A ball 1 of one's own can take a chute that the way needs.
  const own = yours({ twist: o.daily.rules }, lines)
  const then = coming(glass, o)
  const now = o.plan
    ? `Your plan opens this lock <b>${own ? 'by' : 'on'} ball ${o.plan}</b>${own ? ' if ball 1 keeps out of its way' : ''}${better(at, o.plan)}.`
    : at.sure
      ? `The chalk can open this lock <b>${good(at)}</b>${own ? ' if ball 1 keeps out of its way' : ''}. It does not say with which lines. ${dropping(at.now)}.`
      : `With the chalk on the glass now, just dropping opens this lock <b>${good(at)}</b>${then.back ? ', and ' + then.says : ''}.`
  const was = o.was && good(o.was) !== good(at) ? ` It was ${good(o.was)} when you left.` : ''
  return `<p class="seen">${now}${was}</p>`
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
function column(table: Table, me: number, old: boolean) {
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
    )}${old ? '' : expected(table)}</tbody></table>${ties ? '<p class="fine">On the same ball, whoever the chalk helped least is first.</p>' : ''}`
}
/** Friends whose go is still to come tonight: a name, and nothing beside it. Whoever has
 * looked is on their way, so they come first. */
function expected(table: Extract<Table, { sealed: false }>) {
  const all = table.rows
    .filter((r) => r.ball === null && !r.late && !r.you && !r.gone)
    .sort((a, b) => Number(b.looked) - Number(a.looked))
  const names = all.slice(0, 3).map((r) => `${r.name} ${label(r)}`)
  if (all.length > 3) names.push(`and ${low(all.length - 3)} more`)
  return names.map((name) => `<tr class="due"><th scope="row" colspan="3">${name}</th></tr>`).join('')
}
/** How the card a run ends on got to the league. */
export interface End {
  state: 'sending' | 'in' | 'failed' | 'other'
  problem: string
  /** Somebody went back for a vault, and it held again. Nothing keeps that but this card. */
  again?: Result & { actions: Action[] }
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
  <p class="credit">${whole(credit(run.by, o.me, table?.rows ?? daily.looks, daily.rules.own))}${brag(run) ? ` <b>${brag(run)}</b>` : ''} ${run.ball ? '' : wanting(daily, run) + ' '}${par(run.ball, daily.best)}</p>
  ${back ? button(glass, end?.again ? 'Try it again' : 'Go back for it', 'red main', 'autofocus') : ''}
  ${small ? `<p class="fine">${small}</p>` : ''}
  ${!back && (o.glass || o.openings) ? button(glass, o.openings ? 'See how it was opened' : 'See the glass again', 'ink wide') : ''}
  ${table && !crack.late ? column(table, o.me, o.old) : ''}
  ${
    o.old
      ? ''
      : `<div class="finis"><b>That’s today done.</b>${next ? `<p>Tomorrow: ${venues[next.place].name}. ${next.blurb}</p>` : ''}<p>${next ? 'It' : 'The next vault'} opens at midnight, in ${ticking(o.midnight, o.now)}.</p></div>${shut(o, true)}`
  }
  ${left(o)}
  ${paste(o)}
  ${o.old ? button('today:front', 'Back to today’s paper', back ? 'ink wide' : 'red main', back ? 'data-cancel' : 'autofocus data-cancel') : end || o.over ? button('today:home', 'Back to the game', 'ink wide', 'autofocus data-cancel') : ''}${lost(o)}</div>${rest(o)}${strip(o)}`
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
      const says = `aria-label="${dateline(day)}${ball === null ? '' : ': ' + outcome(ball)}`
      const face = `<small>${dateline(day, 'short').split(' ').slice(0, 2).join(' ')}</small><b>${ball === null ? '' : ball || 'Held'}</b>`
      // One that held can be gone back for, once its night is over and until it is paid.
      const again = week.back.some((b) => b.day === day && b.stage === 'done' && !b.ball && !b.paid)
      return `<li class="${cls.filter(Boolean).join(' ')}" ${again ? '' : says + '"'}>${again ? button('today:issue:' + day, face, '', says + '. Go back for it"') : face}</li>`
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
  const left = o.quit ? `<p class="fine left" role="status"><b>You have left ${o.quit}.</b></p>` : ''
  if (!o.crew)
    return `<h3>A crew</h3>${left}<p class="fine">Friends may get the two balls you do not, and you read each other’s chalk. Start one and send them the invitation.</p>${button('today:found', 'Start a crew', 'ink wide')}`
  const { name } = o.crew
  const leave = o.quitting
    ? `<div class="demo leave"><p role="status"><b>Leave ${name}?</b> ${o.alone ? 'Nobody else is in it, so it closes.' : 'The link above brings you back.'}</p>${button('today:quit:no', 'Stay', 'ink')}${button('today:quit:yes', 'Leave', 'ink')}</div>`
    : button('today:quit', 'Leave this crew', 'plain')
  return `${left}<details class="more" ${o.alone ? 'open' : ''}><summary>${name}</summary><p class="fine">Anybody with this link can join. Every name here comes from our own list, and nobody can type one.</p>${invitation(o.crew, o.invite)}${leave}</details>`
}
function rest(o: Paper) {
  if (o.old)
    return `<div class="rest">${o.step === 'done' ? '' : button('today:front', 'Back to today’s paper', 'ink wide')}${drawer(o)}</div>`
  return `${o.demo && o.me ? turning(o.demo) : ''}<div class="rest">${weekly(o)}${thanks(o)}${people(o)}${drawer(o)}</div>`
}
export const wirePanel = (day: string, text: string, again: string) =>
  `${mast(day)}<h2>The wire is down</h2><p>${text}</p>${again ? button(again, 'Try again', 'red main', 'autofocus') : ''}`
