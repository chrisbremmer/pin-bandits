// The day as print: a morning paper with the vault in it, an evening edition
// with what the crew found, and the card a run ends on. Plain strings, like
// every other panel. Nothing here asks the league or remembers anything.
import { start, titles, type Game, type Twist } from '../rules'
import { cups } from '../games/setup'
import { nudgesLeft, openDoors, setupDrops } from '../games/twist'
import type { Crew, Daily, Line, Row, Table, Week } from '../league'
import { button, icon, lines as breakdown, scenes, twistPlate } from '../panels'
import { esc, spelled } from '../party/screens'
import { deflectors, lanes, railHalf, railY, shift, shoot, tilt } from '../physics'
import { fit, site, venues } from '../tricks'
import {
  clock,
  cracked,
  crime,
  crimes,
  dateline,
  odds,
  orders,
  reached,
  stamps,
  standing,
  type Step,
} from './day'
import { lay, word, worth, type Door, type Known, type Plan } from './intel'

const n = (x: number) => x.toLocaleString('en-US')
const place = (seed: number) => venues[site(seed)].name
const flag = (who?: { standin?: boolean }) => (who?.standin ? ' <small class="si">stand-in</small>' : '')
const name = (who: { name: string; standin?: boolean }) => esc(who.name) + flag(who)
/** A countdown the page keeps running. */
const ticking = (at: number, now: number) => `<time data-until="${at}">${clock(at - now)}</time>`
const mast = (edition: string, day: string) =>
  `<header class="mast"><small>${dateline(day)}</small><b>The ${edition} Racket</b></header>`
const symbols = ['Moon', 'Star', 'Zap'] as const
const tagged = (tags: number[]) =>
  tags.map((id) => icon(symbols[Math.floor(id / 3)])).join('') || '<em>none</em>'

// ---- First use --------------------------------------------------------------
export function signPanel(o: { day: string; name: string; house?: Crew; problem: string; signed: boolean }) {
  return `${mast('Morning', o.day)}<h2>Crew wanted</h2>
  <ol class="how"><li><b>Crack today’s vault blind.</b> One run. Everybody gets the same vault.</li>
  <li><b>Read the intel.</b> Your crew’s shots and your lookouts’ reports, drawn on a map.</li>
  <li><b>Do the inside job.</b> A second run with the map in hand. One good one cracks it for the whole crew.</li></ol>
  ${
    o.signed
      ? ''
      : `<label class="field">Sign the book as <span><input id="alias" maxlength="16" autocomplete="off" autocapitalize="words" spellcheck="false" value="${esc(o.name)}">${button('today:reroll', icon('Shuffle'), 'ink', 'aria-label="Another name"')}</span></label>`
  }
  <p class="problem" role="status">${esc(o.problem)}</p>
  ${
    o.house
      ? button('today:house', `Join ${esc(o.house.name)}`, 'red') +
        '<p class="fine">Six stand-ins, played by this computer.</p>'
      : button('today:crew', 'Start a crew', 'red') +
        '<p class="fine">Just you for now. Friends can join any time.</p>'
  }
  <details class="more"${o.problem ? ' open' : ''}><summary>${o.house ? 'Or bring your own crew' : 'Or join a friend’s crew'}</summary>
  ${o.house ? button('today:crew', 'Start a crew of my own', 'ink') : ''}
  <label class="field">Crew code <span><input id="crewcode" maxlength="24" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCDE FGHJK">${button('today:join', 'Join', 'ink')}</span></label></details>
  <p class="fine">Free to play. No chips in, none out. Miss a day and nothing happens.</p>`
}
/** For somebody whose first heist is the vault of the day. */
export const primer = (steps: string) =>
  `<h2>How to crack it</h2>${steps}<p>Four drops, one bonus, one score. This run counts, so take your time.</p>${button('today:go', 'Into the vault', 'red')}`

// ---- The front page ---------------------------------------------------------
/** The three score lines, with the odds measured on this vault. */
export function ladder(lines: Line[], score?: number) {
  const got = score === undefined ? -1 : reached(score, lines)
  return `<table class="ladder"><caption>What a blind run is worth</caption>${lines
    .map(
      (l, i) =>
        `<tr class="${i === got ? 'got' : ''}"><th scope="row">${crimes[i]}</th><td>${n(l.score)}</td><td>${odds(l)} get there</td></tr>`,
    )
    .reverse()
    .join('')}</table>`
}
const plate = (seed: number, twist: Twist | null) =>
  twistPlate(start(seed, undefined, twist)) ||
  '<p class="twist"><b>By the book</b><span>No house rules on this one.</span></p>'
function crackLine(table: Table) {
  const c = cracked(table)
  if (table.sealed)
    return `<p class="crackline">${icon('LockKeyhole')}<span>One inside job of <b>${n(table.crack)}</b> cracks it for the crew.</span></p>`
  if (c.done)
    return `<p class="crackline open">${icon('Vault')}<span><b>Cracked today.</b> ${c.by!.you ? 'You' : name(c.by!)} did it with ${n(c.best!)}. The line was ${n(table.crack)}.</span></p>`
  return `<p class="crackline">${icon('LockKeyhole')}<span>${
    c.best === null
      ? `No inside job yet. One of <b>${n(table.crack)}</b> cracks it.`
      : `The vault holds. Best inside job ${n(c.best)}, and it takes <b>${n(table.crack)}</b>.`
  }</span></p>`
}
function track(at: Step, daily: Daily) {
  const stages = [
    ['Blind run', daily.blind],
    ['Intel', undefined],
    ['Inside job', daily.inside],
  ] as const
  const now = daily.stage === 'blind' ? 0 : daily.stage === 'done' ? 3 : at === 'read' ? 1 : 2
  return `<ol class="track">${stages
    .map(
      ([label, score], i) =>
        `<li class="${i < now ? 'past' : i === now ? 'now' : ''}"${i === now ? ' aria-current="step"' : ''}><b>${label}</b><span>${score !== undefined ? n(score) : i < now ? 'Read' : i === now ? 'Next' : '…'}</span></li>`,
    )
    .join('')}</ol>`
}
export function crewTable(table: Table) {
  const rows = [...(table.rows as (Row & { blind: unknown; inside: unknown })[])]
  if (!table.sealed)
    rows.sort((a, b) => Math.max(+b.blind!, +b.inside!) - Math.max(+a.blind!, +a.inside!) || a.id - b.id)
  const cell = (x: unknown) =>
    typeof x === 'number' ? n(x) : x === true ? '<i>been in</i>' : '<i aria-label="not yet">–</i>'
  return `<table class="crew"><caption>${esc(table.crew.name)}</caption><thead><tr><th scope="col">Bandit</th><th scope="col">Blind</th><th scope="col">Inside</th><th scope="col">Scout</th></tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr class="${r.you ? 'you' : ''}"><th scope="row">${name(r)}${r.you ? ' <small>you</small>' : ''}</th><td>${cell(r.blind)}</td><td>${cell(r.inside)}</td><td>${r.scout || ''}</td></tr>`,
    )
    .join('')}</tbody></table>`
}
export function weekPage(week: Week, me: number) {
  const words = {
    cracked: 'Cracked',
    held: 'Held',
    in: 'Been in',
    none: '',
  }
  const days = stamps(week, me)
  const rows = [...week.members].sort((a, b) => b.take - a.take || a.id - b.id)
  const mine = rows.find((r) => r.you)!
  return `<ol class="stamps" aria-label="The last seven days">${days
    .map(({ day, stamp }) => {
      const [weekday, date] = dateline(day, 'short').split(' ')
      return `<li class="${stamp}" aria-label="${dateline(day)}${words[stamp] ? ': ' + words[stamp] : ''}"><small>${weekday}</small><b>${stamp === 'none' ? date : stamp === 'cracked' ? icon('Vault') : stamp === 'held' ? icon('LockKeyhole') : icon('Star')}</b></li>`
    })
    .join('')}</ol>
  <p class="fine">Your take this week: <b>${n(mine.take)}</b>, from your best four blind runs of seven days.</p>
  <details class="more"><summary>The week’s table</summary><table class="crew"><thead><tr><th scope="col">Bandit</th><th scope="col">Days</th><th scope="col">Take</th><th scope="col">Scout</th></tr></thead><tbody>${rows
    .map(
      (r) =>
        `<tr class="${r.you ? 'you' : ''}"><th scope="row">${name(r)}${r.you ? ' <small>you</small>' : ''}</th><td>${r.played}</td><td>${n(r.take)}</td><td>${r.scout || ''}</td></tr>`,
    )
    .join(
      '',
    )}</tbody></table><p class="fine">The best four of seven count, so three days off cost nothing. Scout counts the times an inside job used a drop you showed first.</p></details>`
}
export interface Page {
  at: Step
  daily: Daily
  twist: Twist | null
  table: Table
  week: Week
  me: number
  news: string[]
  /** Known shots added since the map was last opened. */
  added: number
  midnight: number
  now: number
  demo: boolean
  down: boolean
}
export function todayPanel(p: Page) {
  const { daily, table } = p
  const evening = daily.stage !== 'blind'
  const waiting = daily.stage === 'intel' && daily.lookoutsAt! > p.now
  const alone = table.rows.length === 1
  const second =
    p.at === 'inside'
      ? button('today:case', `Read the intel again${p.added ? ` · ${p.added} new` : ''}`, 'ink')
      : p.at === 'done'
        ? button('today:practice', 'Practise this vault', 'ink') + button('today:copy', 'Copy result', 'ink')
        : ''
  return `${mast(evening ? 'Evening' : 'Morning', daily.day)}
  <div class="sheet"><section>
  <h2>${evening && cracked(table).done ? place(daily.seed) + ' cracked' : 'Tonight: ' + place(daily.seed)}</h2>
  <div class="scene" role="img" aria-label="${place(daily.seed)}" style="background-image:url('${scenes[site(daily.seed)]}')">${plate(daily.seed, p.twist)}</div>
  ${track(p.at, daily)}
  ${p.down ? '<p class="wire" role="status">The wire is down. This is the last edition we have.</p>' : ''}
  <div class="wire${p.news.length ? ' hot' : ''}" role="status">${p.news.length ? '<b>Since you left</b>' + p.news.map((line) => `<p>${esc(line)}</p>`).join('') : `<p>${esc(standing(table))}</p>`}</div>
  ${waiting ? `<p class="fine">Your lookouts report in ${ticking(daily.lookoutsAt!, p.now)}. Wait for them or go now.</p>` : ''}
  ${
    p.at === 'done'
      ? `<div class="finis"><b>That is today done.</b><p>The next vault opens at midnight, in ${ticking(p.midnight, p.now)}.</p></div>`
      : button('today:' + p.at, orders[p.at], 'red main')
  }
  ${second ? `<div class="pair">${second}</div>` : ''}
  </section><section>
  ${ladder(daily.lines, daily.blind)}
  <p class="fine">Odds from ${daily.lines[0].of} simulated runs of this vault, played at random. The bottom line is par.</p>
  ${crackLine(table)}
  ${alone ? '' : `<details class="more"${evening ? ' open' : ''}><summary>The crew today</summary>${crewTable(table)}</details>`}
  <h3>The week</h3>${weekPage(p.week, p.me)}
  ${daily.best === undefined ? '' : `<p class="fine">Best practice run on this vault: ${n(daily.best)}. Practice does not count.</p>`}
  <details class="more"><summary>${alone ? 'Bring a friend in' : 'Your crew’s code'}</summary><p class="code">${spelled(table.crew.code)}</p>${button('today:invite', 'Copy the code', 'ink')}
  <label class="field">Join another crew <span><input id="crewcode" maxlength="24" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="ABCDE FGHJK">${button('today:join', 'Join', 'ink')}</span></label></details>
  ${p.demo ? `<div class="demo"><span><b>Demo.</b> This computer plays the crew.</span>${button('today:tomorrow', 'Skip to tomorrow', 'ink')}</div>` : ''}
  </section></div>`
}
export const wirePanel = (text: string, retry = 'today:open') =>
  `<h2>No paper today</h2><p>${text}</p>${button(retry, 'Try again', 'red')}${button('close', 'Back to the game', 'ink')}`

// ---- The evening edition ----------------------------------------------------
export interface Casing {
  day: string
  seed: number
  twist: Twist | null
  chart: Known[][]
  plan: Plan
  doors: Door[]
  /** The drop on show, or the number of drops for the doors page. */
  tab: number
  /** The shot whose path is drawn. */
  on?: Known
  /** The heist on the table, when one is waiting under this page. */
  game?: Game
  lookoutsAt: number
  now: number
  me: number
  /** What the button at the foot does. */
  next: 'inside' | 'back' | 'paper'
}
/** The chart is made afresh with every answer, so shots are told apart by name. */
const same = (a?: Known, b?: Known) => !!a && !!b && word(a) === word(b)
const list = new Intl.ListFormat('en-GB')
/** The rail as it lies on the board, and the nudge as its button shows it. */
const lie = (rail: number) => `<i class="lie${rail < 0 ? ' up' : ''}"></i>`
const push = (nudge: number) =>
  nudge ? icon(nudge < 0 ? 'ArrowLeft' : 'ArrowRight') : '<span class="ride">–</span>'
const who = (k: Known, me: number) =>
  k.by ? (k.by.id === me ? 'You' : name(k.by)) : '<span class="lk">Lookout</span>'
/** A path as an SVG line. Every fourth tick is finer than the ink is wide. */
const trace = (frames: { x: number; y: number }[]) =>
  frames
    .filter((_, i) => i % 4 === 0 || i === frames.length - 1)
    .map((f) => Math.round(f.x) + ',' + Math.round(f.y))
    .join(' ')
/** The board as a sketch, with every known ball drawn on it and one inked in.
 * The paths are the game's own physics, so the map cannot be wrong. */
function map(c: Casing, on: Known | undefined) {
  const venue = site(c.seed)
  const shot = (k: Known) => shoot(c.seed, k.step, k.chute, k.rail, k.nudge)
  const pegs = [...deflectors(shift(c.seed, c.tab)), ...fit(venue, c.tab)]
    .map((p) => {
      if (p.id >= 0)
        return `<g transform="translate(${p.x - 17} ${p.y - 17})" class="sym"><circle cx="17" cy="17" r="20"/>${icon(symbols[Math.floor(p.id / 3)]).replace('<svg', '<svg x="4" y="4"')}</g>`
      const part = p as (typeof p & { box?: { w: number; h: number } }) | typeof p
      const box = 'box' in part ? part.box : undefined
      return box
        ? `<rect x="${p.x - box.w / 2}" y="${p.y - box.h / 2}" width="${box.w}" height="${box.h}" rx="3" class="peg"/>`
        : `<circle cx="${p.x}" cy="${p.y}" r="${p.r}" class="peg"/>`
    })
    .join('')
  const pays = c.twist?.cups ?? cups
  const faint = c.chart[c.tab]
    .filter((k) => !same(k, on))
    .map((k) => `<polyline points="${trace(shot(k).frames)}" class="faint"/>`)
    .join('')
  const inked = on && shot(on)
  const end = inked?.frames.at(-1)
  const lean = on ? Math.sin(on.rail * tilt) * railHalf : 0
  return `<svg class="map" viewBox="0 20 600 700" role="img" aria-label="${on ? 'The path of the chosen shot' : 'The board'}">
  ${lanes.map((x, i) => `<text x="${x}" y="52" class="${on?.chute === i ? 'hot' : ''}">${i + 1}</text>`).join('')}
  ${pegs}
  ${on ? `<line x1="${300 - railHalf}" x2="${300 + railHalf}" y1="${railY - lean}" y2="${railY + lean}" class="rail"/>` : ''}
  ${faint}
  ${inked ? `${inked.branches.map((b) => `<polyline points="${trace(b.frames)}" class="ink branch"/>`).join('')}<polyline points="${trace(inked.frames)}" class="ink"/><circle cx="${end!.x}" cy="${end!.y}" r="13" class="ball"/>` : ''}
  ${pays.map((v, i) => `<text x="${((i + 0.5) * 600) / 7}" y="708" class="${inked?.cup === i ? 'hot' : ''}">${v}</text>`).join('')}
  </svg>`
}
const nudges = { '-1': 'nudge left', 0: 'no nudge', 1: 'nudge right' } as Record<string, string>
const spoken = (k: Known) => `chute ${k.chute + 1}, rail ${k.rail > 0 ? 'right' : 'left'}, ${nudges[k.nudge]}`
export function casingPanel(c: Casing) {
  const count = setupDrops(c.twist)
  const from = c.game?.phase === 'setup' ? c.game : start(c.seed, undefined, c.twist)
  const tabs = `<nav class="tabs" aria-label="Drops">${Array.from(
    { length: count },
    (_, i) =>
      `<button type="button" data-cmd="today:tab:${i}" aria-pressed="${c.tab === i}">Drop ${i + 1}${c.plan[i] ? '<i aria-label="planned"></i>' : ''}</button>`,
  ).join(
    '',
  )}<button type="button" data-cmd="today:tab:${count}" aria-pressed="${c.tab === count}">Doors</button></nav>`
  const late =
    c.lookoutsAt > c.now
      ? `<p class="fine">Your lookouts add three shots in ${ticking(c.lookoutsAt, c.now)}.</p>`
      : ''
  let body: string
  if (c.tab === count) {
    body = c.doors.length
      ? `<table class="crew"><caption>What was behind the doors</caption><thead><tr><th scope="col">Door</th><th scope="col">Best haul</th><th scope="col">Taken by</th></tr></thead><tbody>${c.doors.map((d) => `<tr><th scope="row">${titles[d.mode]}</th><td>${n(d.bonus)}</td><td>${d.who.id === c.me ? 'You' : name(d.who)}</td></tr>`).join('')}</tbody></table><p class="fine">The same choices behind a door pay the same again.</p>`
      : '<p>Nobody has opened a door yet.</p>'
  } else {
    const base = lay(from, c.plan, Math.max(from.step, c.tab))
    const past = c.tab < from.step
    const rows = c.chart[c.tab]
      .map((k) => ({ k, w: worth(past ? { ...start(c.seed, undefined, c.twist), step: c.tab } : base, k) }))
      .sort((a, b) => (b.w?.points ?? -1) - (a.w?.points ?? -1))
    const on = c.on?.step === c.tab ? c.on : (c.plan[c.tab] ?? rows[0]?.k)
    const picked = rows.find((r) => same(r.k, on))
    const pinned = same(c.plan[c.tab], on)
    const pin =
      picked?.w && !past
        ? button('today:pin:' + word(picked.k), pinned ? 'Unpin' : 'Pin it', pinned ? 'ink' : 'ink strong')
        : ''
    body = `<div class="case">${map(c, on)}<div>${
      picked
        ? `<div class="chosen"><p><strong>${picked.w ? '+' + n(picked.w.points) : 'Shut'}</strong> ${spoken(picked.k)}</p>${pin}</div>
    <div class="shots" role="group" aria-label="Known shots"><p aria-hidden="true"><span>Chute</span><span>Rail</span><span>Nudge</span><span>Tags</span><span>Points</span><span>Found by</span></p>${rows
      .map(
        ({ k, w }) =>
          `<button type="button" data-cmd="today:shot:${word(k)}" aria-pressed="${same(k, on)}" class="${same(c.plan[c.tab], k) ? 'pinned' : ''}" aria-label="${spoken(k)}, ${w ? w.points + ' points' : 'not allowed'}, by ${k.by ? esc(k.by.name) : 'a lookout'}"><b>${k.chute + 1}</b>${lie(k.rail)}${push(k.nudge)}<span class="tags">${w ? tagged(w.tags) : ''}</span><strong>${w ? '+' + w.points : 'shut'}</strong><span class="who">${who(k, c.me)}</span></button>`,
      )
      .join('')}</div>`
        : '<p>Nobody has shown this drop yet.</p>'
    }</div></div>`
  }
  const end = lay(from, c.plan, count)
  const set = c.plan.slice(from.step, count).filter(Boolean).length
  const left = count - from.step
  const opens = openDoors(end.tags, c.twist).filter((m) => m !== 'getaway')
  const sum = !set
    ? 'Pin one shot to each drop and you have a plan.'
    : `Plan: ${set} of ${left} drops, <b>${n(end.setup)}</b> points${opens.length ? `, opens ${list.format(opens.map((m) => titles[m]))}` : ''}.`
  const foot = {
    inside: button('today:inside', orders.inside, 'red main'),
    back: button('close', 'Back to the drop', 'red main'),
    paper: button('today:open', 'Back to the paper', 'red main'),
  }[c.next]
  return `${mast('Evening', c.day)}<h2>What the crew found</h2>${tabs}${body}${late}<div class="foot"><p>${sum}</p>${foot}</div>`
}
/** Over the controls while aiming: what is known about this chute and rail,
 * for each nudge, priced for the table as it stands. */
export function strip(o: {
  game: Game
  known: Known[]
  lane: number
  rail: number
  plan?: Known
  me: number
}) {
  const { game: g } = o
  const cell = (nudge: number) => {
    const k = o.known.find((k) => k.chute === o.lane && k.rail === o.rail && k.nudge === nudge)
    const w = k && worth(g, k)
    const arrow = nudge ? icon(nudge < 0 ? 'ArrowLeft' : 'ArrowRight') : '<span>Let it ride</span>'
    return `<span class="${w ? 'known' : ''}${same(k, o.plan) ? ' planned' : ''}"><small>${arrow}</small>${w ? `<b>+${w.points}${w.tags.length ? tagged(w.tags) : ''}</b><em>${who(k, o.me)}</em>` : '<b class="q">?</b><em>nobody knows</em>'}</span>`
  }
  const cells = (nudgesLeft(g) > 0 ? [-1, 0, 1] : [0]).map(cell).join('')
  return `<button type="button" class="brief" data-cmd="today:case" aria-label="Open the map"><span class="cells">${cells}</span><span class="tally">${o.known.length} known for drop ${g.step + 1} · Open the map</span></button>`
}
/** With the doors: what the crew found behind them. */
export function doorTips(g: Game, doors: Door[], me: number) {
  const open = openDoors(g.tags, g.twist)
  const known = doors.filter((d) => open.includes(d.mode))
  return known.length
    ? `<p class="tips">${known.map((d) => `${titles[d.mode]} paid ${d.who.id === me ? 'you' : name(d.who)} <b>${n(d.bonus)}</b>`).join('<br>')}</p>`
    : ''
}

// ---- The end of a run -------------------------------------------------------
export interface Result {
  kind: 'blind' | 'inside' | 'practice'
  game: Game
  daily: Daily
  state: 'sending' | 'counted' | 'failed' | 'other'
  problem: string
  table?: Table
  /** Drops I borrowed, and inside jobs that borrowed mine. */
  from: { who: { name: string; standin?: true }; drops: number }[]
  to: { who: { name: string; standin?: true }; drops: number }[]
  block: string
  midnight: number
  now: number
}
export function resultPanel(r: Result) {
  const score = r.game.setup + r.game.bonus
  const day = r.daily
  const signed = (x: number) => (x > 0 ? '+' : x < 0 ? '−' : '±') + n(Math.abs(x))
  const more = `<details class="more"><summary>Score breakdown</summary>${breakdown(r.game)}</details>`
  if (r.kind === 'practice')
    return `${mast('Evening', day.day)}<h2>Practice</h2><div class="haul">${n(score)}</div><p>Practice on today’s vault. It does not count, and your runs for the day stand as they are.</p>
    ${button('frame:again', icon('RotateCcw') + ' Practise again', 'red main')}<div class="pair">${button('frame:paper', 'Back to the paper', 'ink')}${button('frame:home', 'Back to the game', 'ink')}</div>${more}`
  const wait =
    r.state === 'sending'
      ? '<p class="wire" role="status">Handing it in…</p>'
      : r.state === 'failed'
        ? `<p class="wire" role="status">${esc(r.problem)} Your run is kept in this browser.</p>${button('frame:retry', 'Hand it in again', 'red main')}`
        : r.state === 'other'
          ? `<p class="wire" role="status">Another run was already counted for this. It may have come from another tab.</p>`
          : ''
  const paste = `<div class="paste"><pre id="block">${esc(r.block)}</pre>${button('today:copy', 'Copy for the group chat', 'ink strong')}</div>`
  const over = score - day.par
  const counted = r.state === 'counted' && r.table
  if (r.kind === 'blind')
    return `${mast('Evening', day.day)}<h2>${crime(score, day.lines)} at ${place(day.seed)}</h2>
    <div class="haul">${n(score)}<small>${over ? signed(over).slice(1) + (over > 0 ? ' over par' : ' under par') : 'on par'}</small></div>
    ${wait}
    ${counted ? button('today:case', orders.read, 'red main') + '<p class="fine">Every route your crew has shown is yours now. You have one more run to use it on.</p>' : ''}
    ${ladder(day.lines, score)}${counted ? paste + crewTable(r.table!) : ''}
    <div class="pair">${button('frame:paper', 'Back to the paper', 'ink')}${button('frame:home', 'Back to the game', 'ink')}</div>${more}`
  const c = r.table && cracked(r.table)
  const verdict = !c
    ? 'The inside job'
    : score >= r.table!.crack
      ? 'You cracked it'
      : c.done
        ? 'The crew cracked it'
        : c.open
          ? 'The vault holds so far'
          : 'The vault held'
  const drops = (x: number) => x + (x === 1 ? ' drop' : ' drops')
  const credit = [
    ...r.from.map((f) => `${name(f.who)} scouted ${drops(f.drops)} you used.`),
    ...r.to.map((t) => `${name(t.who)} used ${drops(t.drops)} you showed first.`),
  ]
  return `${mast('Evening', day.day)}<h2>${verdict}</h2>
  <div class="haul">${n(score)}<small>${signed(score - day.blind!)} on your blind run · ${signed(over)} on par</small></div>
  ${wait}
  ${counted ? crackLine(r.table!) : ''}
  ${counted ? `<div class="finis"><b>That is today done.</b><p>The next vault opens at midnight, in ${ticking(r.midnight, r.now)}.</p></div>${button('frame:home', 'Back to the game', 'red main')}` : ''}
  ${credit.length ? `<ul class="credit">${credit.map((x) => `<li>${x}</li>`).join('')}</ul>` : ''}
  ${counted ? paste + crewTable(r.table!) : ''}
  <div class="pair">${button('frame:paper', 'Back to the paper', 'ink')}${button('today:practice', 'Practise this vault', 'ink')}</div>${more}`
}
