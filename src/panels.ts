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
  MapPin,
  Shirt,
  Download,
  Film,
  Shuffle,
} from 'lucide'
import { helpText, motherlodeTags, titles, unlocked, type Game, type Mode } from './rules'
import { counts } from './games/setup'
import { nudge, plays as counted } from './games/odds'
import { venues } from './tricks'
import vegas from './media/scene-vegas.webp'
import cove from './media/scene-cove.webp'
import area from './media/scene-area.webp'
import under from './media/scene-under.webp'
const scenes = ['/city.webp', vegas, cove, area, under]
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
  MapPin,
  Shirt,
  Download,
  Film,
  Shuffle,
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
export const button = (id: string, text: string, cls = '', attrs = '') =>
  `<button type="button" class="${cls}" data-cmd="${id}" ${attrs}>${text}</button>`
/** `odds` says how often an open door gets a heist somewhere. */
export function doors(g: Game, practice = false, bet = '', odds?: (door: Mode) => string) {
  const opened = practice ? modes : unlocked(g.tags)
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
      ok = opened.includes(m)
    return button(
      (practice ? 'try:' : 'choose:') + m,
      `<i>${icon(pic)}</i><span><b>${titles[m]}</b><small>${ok ? (odds ? short[m] : tip) : key + ' · ' + progress[m]}</small>${ok && odds ? `<small class="odds">${odds(m)}</small>` : ''}</span>${icon(ok ? 'Play' : 'LockKeyhole')}`,
      'door ' + m,
      ok ? '' : 'disabled',
    )
  }
  const locked = modes.filter((m) => !opened.includes(m))
  return `<h2>${practice ? 'Practice' : 'Vault open!'}</h2><p>${practice ? 'Try any bonus. Your scores stay off the record.' : 'Choose one bonus. Keep your ' + g.setup + ' points.'}</p>${bet}<div class="doorlist">${[...opened].reverse().map(row).join('')}</div>${odds ? `<p class="fine">Counted over ${counted.toLocaleString('en-US')} plays of each room, picked blind.</p>` : ''}${locked.length ? `<details><summary>${locked.length} locked doors</summary>${locked.map(row).join('')}</details>` : ''}`
}
export function keys(g: Game) {
  const open = unlocked(g.tags)
  return `<h2>Bonus keys</h2><p>Collect distinct pins. Each lit door stays open until you choose one after four drops.</p>
 ${modes.map((m) => `<div class="line">${icon(details[m][0])} ${titles[m]} <strong>${open.includes(m) ? 'Open' : details[m][1]}</strong></div>`).join('')}
 <div class="actions">${button('guide', 'How to play')}${button('close', 'Back to game', 'red')}</div>`
}
/** What came of every nudge there is, out of a hundred, and where that misleads. */
export function nudges() {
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
export function guide() {
  const rules = (m: keyof typeof helpText, name: string, pic: Icon) =>
    `<details class="rules"><summary>${icon(pic)}<b>${name}</b><small>${helpText[m].key}</small></summary><p>${helpText[m].text}</p>${helpText[
      m
    ].lines
      .map(([k, v]) => `<div class="line">${k}<strong>${v}</strong></div>`)
      .join('')}</details>`
  return `<h2>How to play</h2>
 <ol class="steps"><li><b>Buy in.</b> Pick your chips. Bigger tables pay more and ask for a better score.</li>
 <li><b>Aim.</b> Pick a chute, tilt the rail and drop.</li>
 <li><b>Nudge.</b> Time slows once per drop. Knock the ball left or right, or let it ride. ${nudges()}</li>
 <li><b>Tag.</b> Each new symbol pays 20 and helps open a bonus.</li>
 <li><b>Crack it.</b> After four drops, choose one bonus, or double down first. Your score sets the payout.</li></ol>
 <h3>The bonuses</h3>${rules('getaway', titles.getaway, 'Car')}${rules('quiet', 'Quiet Crack', 'Moon')}${rules('chase', 'Pursuit', 'Zap')}${modes
   .filter((m) => m !== 'getaway')
   .map((m) => rules(m, titles[m], pictures[m]))
   .join('')}
 <h3>The locations</h3>${venues.map((v) => `<p class="venue-line"><b>${v.name}</b> ${v.blurb}</p>`).join('')}
 <h3>With friends</h3><p>Party opens live rooms for duels and five-round tournaments. Or finish a heist and send the challenge link. Everyone gets the same board and the same luck.</p>
 <p>Keys: 1–5 aim, ← → tilt and nudge, Space drops. Play chips only, no cash value.</p>`
}
/** Location cards. Cosmetic framing around the seed that decides the physics. */
export function places(current: number, chosen: string, locked: boolean) {
  const card = (v: (typeof venues)[number], i: number) =>
    `<button type="button" class="place" data-cmd="venue:${i}" aria-pressed="${chosen === String(i)}" ${locked ? 'disabled' : ''}>
     <span class="postcard" style="background-image:url('${scenes[i]}')"></span>
     <b>${v.name}</b><small>${v.blurb}</small>${i === current ? '<em class="here">You are here</em>' : ''}</button>`
  return `<h2>Pick a job</h2><p>${locked ? 'The party picks each location. Finish the round to choose your own.' : 'Every vault has its own machinery. Picking one starts a new heist.'}</p>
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
export function records(
  g: Game,
  rival?: Game,
  on = { party: false, clips: false, money: '', next: 'New board', headline: '' },
) {
  const comp = rival ? total(g) - total(rival) : 0
  const label = comp === 0 ? 'Tie game' : (comp > 0 ? 'You won by ' : 'Rival won by ') + Math.abs(comp)
  const sums = new Map<string, number>()
  g.events.forEach((e) => sums.set(e.label, (sums.get(e.label) || 0) + e.points))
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
 <details><summary>Score breakdown</summary>${[...sums.entries()].map(([k, n]) => `<div class="line">${k}<strong>+${n}</strong></div>`).join('') || '<p>No points earned.</p>'}</details>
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
