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
  Menu,
} from 'lucide'
import { titles, unlocked, type Game, type Mode } from './rules'
import { counts } from './games/setup'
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
  Menu,
}
type Icon = keyof typeof shapes
export function icon(name: Icon) {
  return createElement(shapes[name]).outerHTML
}
export const total = (g: Game) => g.setup + g.bonus
export const modes = Object.keys(titles) as Mode[]
const details: Record<Mode, [Icon, string, string]> = {
  reels: ['Vault', '3 moons', 'Spin five reels. Hold one drum and match from the left.'],
  diamond: ['Gem', '3 stars', 'Lock diamonds. A new lock resets your respins.'],
  dynamite: ['Bomb', '3 bolts', 'Blow three safes. Find the detonator to double the haul.'],
  getaway: ['Car', 'Always open', 'Launch a triple volley or take three precision shots.'],
  wheel: ['Disc3', 'One of each', 'Spin for points, a multiplier or a short bonus game.'],
  motherlode: ['Crown', '5 tags, all types', 'Spin with a wild reel, then gild a cup for multiball.'],
}
export const button = (id: string, text: string, cls = '', attrs = '') =>
  `<button type="button" class="${cls}" data-cmd="${id}" ${attrs}>${text}</button>`
export function doors(g: Game, practice = false) {
  const opened = practice ? modes : unlocked(g.tags)
  const c = counts(g.tags)
  const progress = {
    getaway: '',
    reels: c[0] + '/3',
    diamond: c[1] + '/3',
    dynamite: c[2] + '/3',
    wheel: c.filter(Boolean).length + '/3 types',
    motherlode: Math.min(5, g.tags.length) + '/5 · ' + c.filter(Boolean).length + '/3 types',
  }
  const row = (m: Mode) => {
    const [pic, key, tip] = details[m],
      ok = opened.includes(m)
    return button(
      (practice ? 'try:' : 'choose:') + m,
      `<i>${icon(pic)}</i><span><b>${titles[m]}</b><small>${ok ? tip : key + ' · ' + progress[m]}</small></span>${icon(ok ? 'Play' : 'LockKeyhole')}`,
      'door ' + m,
      ok ? '' : 'disabled',
    )
  }
  const locked = modes.filter((m) => !opened.includes(m))
  return `<h2>${practice ? 'Practice' : 'Vault open!'}</h2><p>${practice ? 'Try any bonus. Your scores stay off the record.' : 'Choose one bonus. Keep your ' + g.setup + ' points.'}</p><div class="doorlist">${[...opened].reverse().map(row).join('')}</div>${locked.length ? `<details><summary>${locked.length} locked doors</summary>${locked.map(row).join('')}</details>` : ''}`
}
export function keys(g: Game) {
  const open = unlocked(g.tags)
  return `<h2>Bonus keys</h2><p>Collect distinct pins. Each lit door stays open until you choose one after four drops.</p>
 ${modes.map((m) => `<div class="line">${icon(details[m][0])} ${titles[m]} <strong>${open.includes(m) ? 'Open' : details[m][1]}</strong></div>`).join('')}
 <div class="actions">${button('guide', 'How to play')}${button('close', 'Back to game', 'red')}</div>`
}
export function guide() {
  return `<h2>How to play</h2><p>Pick a chute, tilt the rail and drop. Score the cup plus 20 per new symbol. Four drops open the vault. Choose one bonus, then dare a friend to beat your total.</p>
 <p>The dotted guide shows your first bounce. The upper deflector shifts between drops. Your rail stays fixed in flight.</p>
 <h3>Bonus keys</h3>${modes.map((m) => `<div class="line">${icon(details[m][0])} ${titles[m]} <strong>${details[m][1]}</strong></div>`).join('')}
 <h3>Points &amp; prizes</h3><p>Getaway and Quiet Crack pay each new bonus pin once. Ringed pins earn 50, others earn 20. Add 100 for the pattern. Getaway needs all three symbols. Quiet Crack needs three of one kind.</p>
 <p>Reels pay 60 / 100 / 160 for 3 / 4 / 5 matches from the left on each horizontal line. Wilds substitute and double once. The first five-match gives a fourth spin in Vault Reels.</p>
 <p>Dynamite doubles your selected points if you find 2×. Diamond Lock gives each empty socket a 1 in 8 chance per respin. Three misses or six spins end play. A full tray adds 100.</p>
 <p>The wheel starts at 100 and adds or multiplies that amount. Its short games grant one spin or two picks. Motherlode gives one wild spin and a volley with +50 for your first gilded landing.</p>
 <p>To face a friend, open their link or paste their code under Settings → Challenge code. Complete a heist to share your own.</p><p>Use 1–5 to aim, ← → to tilt and Space to launch. Choices and chance outcomes repeat on the same board. Points only, no cash value.</p>`
}
export function meters(tags: number[], hits: number[], bonus: boolean) {
  return (['Moon', 'Star', 'Zap'] as const)
    .map((shape, i) => {
      const n = counts(bonus ? hits : tags)[i]
      return `<span class="meter" aria-label="${shape} ${n} of 3"><i>${icon(shape)}</i><span>${[0, 1, 2].map((j) => `<em class="${j < n ? 'lit' : ''}"></em>`).join('')}</span></span>`
    })
    .join('')
}
export function records(g: Game, rival?: Game) {
  const comp = rival ? total(g) - total(rival) : 0
  const label = comp === 0 ? 'Tie game' : (comp > 0 ? 'You won by ' : 'Rival won by ') + Math.abs(comp)
  const sums = new Map<string, number>()
  g.events.forEach((e) => sums.set(e.label, (sums.get(e.label) || 0) + e.points))
  return `<h2>${g.practice ? 'Practice' : rival ? label : 'Heist complete'}</h2><div class="total">${total(g)} <small>PTS</small></div>
 <p>${titles[g.mode!]} · ${g.setup} setup + ${g.bonus} bonus</p>
 ${rival ? `<p>Rival • ${titles[rival.mode!]} • ${total(rival)}<br>Setup ${signed(g.setup - rival.setup)} &nbsp; Bonus ${signed(g.bonus - rival.bonus)}</p>` : ''}
 <div class="actions">${g.practice ? button('practice', 'Bonuses', 'red') : button('share', icon('Share2') + ' Challenge friends', 'red')}${button('rematch', icon('RotateCcw') + (g.practice ? ' Again' : ' Rematch'))}</div>
 <div class="actions">${button('fresh', 'New board')}${button('done', 'Done')}</div>
 <details><summary>Score breakdown</summary>${[...sums.entries()].map(([k, n]) => `<div class="line">${k}<strong>+${n}</strong></div>`).join('') || '<p>No points earned.</p>'}</details>
 ${highlights(g, 'you')}${rival ? highlights(rival, 'rival') : ''}`
}
const signed = (n: number) => (n > 0 ? '+' : '') + n
function highlights(g: Game, id: string) {
  const rows = g.actions
    .map((a, i) => ({
      a,
      i,
      n: g.events.filter((e) => e.action === i).reduce((sum, e) => sum + e.points, 0),
    }))
    .filter((x) => !['choose', 'quiet'].includes(x.a.type))
    .sort((a, b) => b.n - a.n)
  const name = id === 'you' ? 'Your' : 'Rival’s'
  const option = ({ a, i, n }: (typeof rows)[number]) =>
    button('watch:' + id + ':' + i, icon('Play') + ' ' + name + ' ' + a.type + ' · ' + signed(n), 'clip')
  return (
    option(rows[0]) +
    (rows.length > 1
      ? '<details><summary>' +
        name +
        ' other plays</summary>' +
        rows.slice(1).map(option).join('') +
        '</details>'
      : '')
  )
}
