import {
  createElement,
  ArrowLeft,
  ArrowRight,
  LockKeyhole,
  Settings,
  ShieldCheck,
  BookOpen,
  Play,
  Repeat2,
  Share2,
  RotateCcw,
  ChevronDown,
  X,
  Trophy,
  Home,
  Moon,
  Star,
  Zap,
  Gem,
  Bomb,
  Vault,
  Car,
  Disc3,
  Crown,
  Target,
  CircleHelp,
  SkipForward,
  Users,
  Newspaper,
  MapPin,
  Shirt,
  Download,
  Film,
  Shuffle,
  FlaskConical,
} from 'lucide'
import { helpText, motherlodeTags, titles, type Game, type Mode } from './rules'
import { counts } from './games/setup'
import { getaways } from './games/help'
import { headed } from './moment'
import { jobMet, jobProgress, missing, nudgesLeft, openDoors, rate, setupDrops, waiting } from './games/twist'
import { nudge, plays as counted } from './games/odds'
import { venues } from './tricks'
import vegas from './media/scene-vegas.webp'
import cove from './media/scene-cove.webp'
import area from './media/scene-area.webp'
import under from './media/scene-under.webp'
/** A picture of each location. */
export const scenes = ['/city.webp', vegas, cove, area, under]
const shapes = {
  ArrowLeft,
  ArrowRight,
  LockKeyhole,
  Settings,
  ShieldCheck,
  BookOpen,
  Play,
  Repeat2,
  Share2,
  RotateCcw,
  ChevronDown,
  X,
  Trophy,
  Home,
  Moon,
  Star,
  Zap,
  Gem,
  Bomb,
  Vault,
  Car,
  Disc3,
  Crown,
  Target,
  CircleHelp,
  SkipForward,
  Users,
  Newspaper,
  MapPin,
  Shirt,
  Download,
  Film,
  Shuffle,
  FlaskConical,
}
type Icon = keyof typeof shapes
export function icon(name: Icon) {
  return createElement(shapes[name]).outerHTML
}
export const total = (g: Game) => g.setup + g.bonus
export const modes = Object.keys(titles) as Mode[]
const pictures: Record<Mode, Icon> = {
  reels: 'Vault',
  diamond: 'Gem',
  dynamite: 'Bomb',
  getaway: 'Car',
  wheel: 'Disc3',
  motherlode: 'Crown',
}
// One line each. The guide carries the full rules and pay tables.
const pitches: Record<Mode, string> = {
  reels: 'Free spins, tumbling wins and wilds that take over a reel.',
  diamond: 'Lock gems, pick tools and stretch the tray.',
  dynamite: 'Blow the hall open, then choose a tunnel.',
  getaway: 'Three-ball volley, a precision job or a police chase.',
  wheel: 'Spin inward through three rings. Every ring adds.',
  motherlode: 'Wild reels, molten gold and five golden balls.',
}
// Beside its odds a door has room for one short line.
const short: Record<Mode, string> = {
  reels: 'Free spins and tumbling wins.',
  diamond: 'Lock gems and pick tools.',
  dynamite: 'Blow safes, choose a tunnel.',
  getaway: 'Volley, precision or pursuit.',
  wheel: 'Three rings, and each one adds.',
  motherlode: 'Wild reels and golden balls.',
}
const details = Object.fromEntries(
  modes.map((m) => [m, [pictures[m], helpText[m].key, pitches[m]]]),
) as Record<Mode, [Icon, string, string]>
/** What a door pays of its points, in words where a percentage would look like a bonus. */
export const share = (pays: number) => (pays === 50 ? 'half' : pays + '%')
export const button = (id: string, text: string, cls = '', attrs = '') =>
  `<button type="button" class="${cls}" data-cmd="${id}" ${attrs}>${text}</button>`
const named = (all: Mode[]) =>
  all
    .map((m) => titles[m])
    .join(', ')
    .replace(/, (?=[^,]*$)/, ' and ')
/** What the machines wait for, in the words of the bar over the vault. */
const once = ({ twist }: Game) => `once the ${(twist?.owed ?? 0).toLocaleString('en-US')} owed are made`
/** The machines of a vault that is still short: lit, in sight, and shut until what is owed is made. */
const machines = (all: Mode[], g: Game) =>
  all.length
    ? `<p class="waits">${icon('LockKeyhole')} <b>${named(all)}</b> ${all.length > 1 ? 'are' : 'is'} lit. The machines open ${once(g)}.</p>`
    : ''
/** `held` is a vault that pays nothing yet, so it is not called open. `odds` says how often an open door gets a heist somewhere. A heist for chips has them on a line of
 * their own, under what the room is. */
export function doors(g: Game, practice = false, bet = '', odds?: (door: Mode) => string, held = false) {
  const chips = !!odds && !held
  // Practice plays the printed game, whatever twist is on the table.
  const twist = practice ? null : g.twist
  const shut = twist?.shut ?? []
  const opened = practice ? modes : openDoors(g),
    later = practice ? [] : waiting(g)
  const c = counts(g.tags)
  const progress = {
    getaway: '',
    reels: c[0] + '/3',
    diamond: c[1] + '/3',
    dynamite: c[2] + '/3',
    wheel: c.filter(Boolean).length + '/3 types',
    motherlode:
      Math.min(motherlodeTags, g.tags.length) +
      '/' +
      motherlodeTags +
      ' · ' +
      c.filter(Boolean).length +
      '/3 types',
  }
  const row = (m: Mode) => {
    const [pic, key, tip] = details[m],
      ok = opened.includes(m),
      bricked = shut.includes(m),
      pays = rate(twist, m)
    const note = bricked
      ? 'Bricked up · ' + twist!.name
      : ok
        ? (pays === 100 ? '' : `<em${pays < 100 ? ' class="less"' : ''}>Pays ${share(pays)}.</em> `) +
          (chips ? short[m] : (odds?.(m) ?? tip))
        : key + ' · ' + progress[m]
    return button(
      (practice ? 'try:' : 'choose:') + m,
      `<i>${icon(pic)}</i><span><b>${titles[m]}</b><small>${note}</small>${ok && chips ? `<small class="odds">${odds!(m)}</small>` : ''}</span>${icon(bricked ? 'X' : ok ? 'Play' : 'LockKeyhole')}`,
      'door ' + m + (bricked ? ' shut' : ''),
      ok ? '' : 'disabled',
    )
  }
  const locked = modes.filter((m) => ![...opened, ...later, ...shut].includes(m))
  const head = practice
    ? '<h2>Practice</h2><p>Try any bonus. Your scores stay off the record.</p>'
    : held
      ? `<h2>${missing(g) ? headed(missing(g), opened.length) : 'Pick a door'}</h2>`
      : `<h2>Vault open!</h2><p>Choose one bonus. Keep your ${g.setup.toLocaleString('en-US')} points.</p>`
  return `${head}${bet}<div class="doorlist">${[...opened].reverse().map(row).join('')}${shut.map(row).join('')}</div>${machines(later, g)}${chips ? `<p class="fine">Counted over ${counted.toLocaleString('en-US')} plays of each room, picked blind.</p>` : ''}${locked.length ? `<details><summary>${locked.length} locked door${locked.length > 1 ? 's' : ''}</summary>${locked.map(row).join('')}</details>` : ''}`
}
/** How the doors stand while the balls are dropped, beside the lights of the symbols. A vault
 * that is still short counts its ways out, and says what lights the second. */
export function ways(g: Game) {
  const open = openDoors(g).length
  if (missing(g) && open < 2) return 'Three bolts light a second way out'
  const says = missing(g) ? 'Two ways out' : `${open} / ${6 - (g.twist?.shut?.length ?? 0)} unlocked`
  return icon('LockKeyhole') + ' ' + says
}
/** What an input has just opened, or lit for later. */
export function news(before: Game, after: Game) {
  const fresh = (of: typeof openDoors) => of(after).filter((m) => !of(before).includes(m))
  const all = (doors: Mode[]) => doors.map((m) => titles[m]).join(' + ')
  const [open, lit] = [fresh(openDoors), fresh(waiting)]
  if (open.length) return 'Unlocked • ' + all(open) + (missing(after) ? ', a second way out' : '')
  return lit.length ? `Lit • ${all(lit)}, ${once(after)}` : ''
}
export function keys(g: Game) {
  const open = openDoors(g),
    later = waiting(g)
  const key = (m: Mode) =>
    open.includes(m)
      ? 'Open'
      : later.includes(m)
        ? 'Lit, and waits'
        : g.twist?.shut?.includes(m)
          ? 'Bricked up'
          : details[m][1]
  const how = missing(g)
    ? `Short after four drops, only a throw in the Getaway can make the rest, or a safe you pick in Dynamite. The machines open ${once(g)}.`
    : `Collect distinct pins. Each lit door stays open until you choose one after ${setupDrops(g.twist) === 3 ? 'three' : 'four'} drops.`
  return `<h2>Bonus keys</h2><p>${how}</p>
 ${modes.map((m) => `<div class="line">${icon(details[m][0])} ${titles[m]} <strong>${key(m)}</strong></div>`).join('')}
 <div class="actions">${button('guide', 'How to play')}${button('close', 'Back to game', 'red')}</div>`
}
/** What came of every nudge there is, out of a hundred, and where that misleads. */
export function nudgeOdds() {
  const share = (cups: number[]) => {
    const all = cups.reduce((sum, n) => sum + n)
    return cups.map((n) => Math.round((100 * n) / all))
  }
  const [yours, other] = share([0, 1, 2].map((i) => nudge.cup.reduce((sum, cups) => sum + cups[i], 0)))
  const contrary = nudge.cup.flatMap((cups, i) => {
    const [mine, theirs] = share(cups)
    return theirs > mine ? ` At ${venues[i].name} it is ${mine} your way and ${theirs} the other.` : []
  })
  return `Of 100 nudges about ${yours} end in a cup further your way, ${other} further the other way and ${100 - yours - other} in the same cup.${contrary.join('')}`
}
/** Every room behind a door: what opens it, how it plays and what it pays. `getaway` is the
 * share of its prices that the Getaway pays tonight. */
export function rooms(getaway = 100) {
  const all = { ...helpText, ...getaways(getaway) }
  const rules = (m: keyof typeof helpText, name: string, pic: Icon) =>
    `<details class="rules"><summary>${icon(pic)}<b>${name}</b><small>${all[m].key}</small></summary><p>${all[m].text}</p>${all[
      m
    ].lines
      .map(([k, v]) => `<div class="line">${k}<strong>${v}</strong></div>`)
      .join('')}</details>`
  return `${rules('getaway', titles.getaway, 'Car')}${rules('quiet', 'Quiet Crack', 'Moon')}${rules('chase', 'Pursuit', 'Zap')}${modes
    .filter((m) => m !== 'getaway')
    .map((m) => rules(m, titles[m], pictures[m]))
    .join('')}`
}
/** `door` is where the Job is found by somebody with the 3.0 ticket on the cabinet. */
export function guide(door = false) {
  return `<h2>How to play</h2>
 <ol class="steps"><li><b>Buy in.</b> Pick your chips. Bigger tables pay more and ask for a better score.</li>
 <li><b>Aim.</b> Pick a chute, tilt the rail and drop.</li>
 <li><b>Nudge.</b> Time slows once per drop. Knock the ball left or right, or let it ride. ${nudgeOdds()}</li>
 <li><b>Tag.</b> Each new symbol pays 20 and helps open a bonus.</li>
 <li><b>Crack it.</b> After four drops, choose one bonus, or double down first. Your score sets the payout.</li></ol>
 <h3>The bonuses</h3>${rooms()}
 <h3>The locations</h3>${venues.map((v) => `<p class="venue-line"><b>${v.name}</b> ${v.blurb}</p>`).join('')}
 <h3>The Job</h3><p>Three vaults a night, the same for everybody, or five of your own whenever you like. Each holds what somebody is owed. Score that much to crack it. Fall short and an alarm rings, and the third ends the job. What you take over the target goes in the tin and pays more people. No chips, no clock. Find it ${door ? 'behind the 3.0 ticket on the cabinet' : 'in the Lab, under Settings'}.</p>
 <h3>With friends</h3><p>Party opens live rooms for duels and five-round tournaments. Or finish a heist and send the challenge link. Everyone gets the same board and the same luck.</p>
 <p>Keys: 1–5 aim, ← → tilt and nudge, Space drops. Play chips only, no cash value.</p>`
}
/** Location cards. Cosmetic framing around the seed that decides the physics. */
export function places(
  current: number,
  chosen: string,
  locked: boolean,
  why = 'The party picks each location. Finish the round to choose your own.',
) {
  const card = (v: (typeof venues)[number], i: number) =>
    `<button type="button" class="place" data-cmd="venue:${i}" aria-pressed="${chosen === String(i)}" ${locked ? 'disabled' : ''}>
     <span class="postcard" style="background-image:url('${scenes[i]}')"></span>
     <b>${v.name}</b><small>${v.blurb}</small>${i === current ? '<em class="here">You are here</em>' : ''}</button>`
  return `<h2>Pick a location</h2><p>${locked ? why : 'Every vault has its own machinery. Picking one starts a new heist.'}</p>
  <div class="places">${venues.map(card).join('')}</div>${locked ? '' : button('venue:any', icon('Shuffle') + ' Surprise me', chosen ? '' : 'on')}`
}
export function meters(tags: number[], hits: number[], bonus: boolean) {
  return (['Moon', 'Star', 'Zap'] as const)
    .map((shape, i) => {
      const n = counts(bonus ? hits : tags)[i]
      return `<span class="meter" aria-label="${shape} ${n} of 3"><i>${icon(shape)}</i><span>${[0, 1, 2].map((j) => `<em class="${j < n ? 'lit' : ''}"></em>`).join('')}</span></span>`
    })
    .join('')
}
/** Under the name the glass and the buttons use, so one count never reads as two. */
function nudges(g: Game) {
  const n = nudgesLeft(g)
  return (n || 'No') + (g.physics ? ' save' : ' nudge') + (n === 1 ? '' : 's') + ' left'
}
/** The brass plate over a twisted heist: its name, its one rule, how the job
 * stands, how many nudges a tight-fisted house has left and, behind a door,
 * the rate that every number in the room is already at. */
export function twistPlate(g: Game) {
  const t = g.twist
  if (!t) return ''
  const job = t.job && jobProgress(t.job, g)
  const notes = [
    job && (jobMet(t.job!, g) ? 'Job done' : job.have + ' / ' + job.need),
    t.nudges !== undefined && g.phase === 'setup' && nudges(g),
    rate(t, g.mode) !== 100 && 'Pays ' + rate(t, g.mode) + '%',
  ]
  return `<p class="twist"><b>${t.name}</b>${notes.map((n) => (n ? `<i>${n}</i>` : '')).join('')}<span>${t.blurb}</span></p>`
}
/** Points by ledger line, in the order each line first paid. */
export function lines(g: Game) {
  const sums = new Map<string, number>()
  g.events.forEach((e) => sums.set(e.label, (sums.get(e.label) || 0) + e.points))
  return (
    [...sums.entries()].map(([k, n]) => `<div class="line">${k}<strong>+${n}</strong></div>`).join('') ||
    '<p>No points earned.</p>'
  )
}
export function records(
  g: Game,
  rival?: Game,
  on = { party: false, clips: false, money: '', next: 'New board', headline: '' },
) {
  const comp = rival ? total(g) - total(rival) : 0
  const label = comp === 0 ? 'Tie game' : (comp > 0 ? 'You won by ' : 'Rival won by ') + Math.abs(comp)
  return `<h2>${g.practice ? 'Practice' : rival ? label : on.headline || 'Heist complete'}</h2>${on.money}<div class="total${on.money ? ' small' : ''}">${total(g)} <small>PTS</small></div>${on.party ? '<div id="standings"></div>' : ''}
 <p>${titles[g.mode!]} · ${g.setup} setup + ${g.bonus} bonus</p>
 ${rival ? `<p>Rival • ${titles[rival.mode!]} • ${total(rival)}<br>Setup ${signed(g.setup - rival.setup)} &nbsp; Bonus ${signed(g.bonus - rival.bonus)}</p>` : ''}
 ${
   on.party
     ? `<div class="actions">${button('party', icon('Users') + ' Party table', 'red')}</div>`
     : g.practice
       ? `<div class="actions">${button('practice', 'Bonuses', 'red')}${button('rematch', icon('RotateCcw') + ' Again')}</div>
 <div class="actions">${button('done', 'Done')}</div>`
       : `<div class="actions">${button('fresh', on.next, 'red')}</div>
 <div class="actions three">${button('share', icon('Share2') + ' Challenge')}${button('rematch', icon('RotateCcw') + ' Rematch')}${button('done', 'Done')}</div>`
 }
 <details><summary>Score breakdown</summary>${lines(g)}</details>
 ${highlights(g, 'you', on.clips)}${rival ? highlights(rival, 'rival', on.clips) : ''}`
}
const signed = (n: number) => (n > 0 ? '+' : '') + n
const verbs: Record<string, string> = {
  drop: 'drop',
  volley: 'volley',
  spin: 'spin',
  pick: 'safe',
  respin: 'respin',
  wheel: 'wheel',
  steer: 'pursuit turn',
  tunnel: 'tunnel',
  upgrade: 'upgrade',
}
// Navigation choices score nothing and make poor television.
function plays(g: Game) {
  return g.actions
    .map((a, i) => ({
      a,
      i,
      n: g.events.filter((e) => e.action === i).reduce((sum, e) => sum + e.points, 0),
    }))
    .filter((x) => Object.hasOwn(verbs, x.a.type))
    .sort((a, b) => b.n - a.n || a.i - b.i)
}
function highlights(g: Game, id: string, clips: boolean) {
  const rows = plays(g)
  if (!rows.length) return ''
  const name = id === 'you' ? 'Your' : 'Rival’s'
  const option = ({ a, i, n }: (typeof rows)[number], top = false) =>
    `<div class="reel">${button('watch:' + id + ':' + i, icon('Play') + ' ' + name + (top ? ' best ' : ' ') + verbs[a.type] + ' · ' + signed(n), 'clip')}${clips ? button('clip:' + id + ':' + i, icon('Film'), 'round', 'aria-label="Make a video of this ' + verbs[a.type] + '" title="Make a video"') : ''}</div>`
  return (
    option(rows[0], true) +
    (rows.length > 1
      ? '<details><summary>' +
        name +
        ' other plays</summary>' +
        rows
          .slice(1)
          .map((x) => option(x))
          .join('') +
        '</details>'
      : '')
  )
}
