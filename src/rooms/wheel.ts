import { ringNames, rings, type Wedge } from '../games/wheel'
import type { Game } from '../rules'
import {
  $,
  $$,
  frame,
  readout,
  scoreFlag,
  spinButton,
  spray,
  tally,
  thump,
  worth,
  type Mount,
  type Reveal,
} from './common'
import './wheel.css'

// Outer radius, inner radius, type size. All rings read at the top pointer.
const bands = [
  [148, 98, 23],
  [96, 54, 19],
  [52, 0, 19],
]
const colors = [
  ['#a62319', '#0a5260'],
  ['#8a4a10', '#23424e'],
  ['#8d0f2c', '#4b1450'],
]
/** How far to zoom so the ring in play fills the porthole. */
const zoom = [1, 1.5, 2.45]
const polar = (r: number, deg: number) => {
  const a = ((deg - 90) * Math.PI) / 180
  return `${(160 + r * Math.cos(a)).toFixed(2)} ${(160 + r * Math.sin(a)).toFixed(2)}`
}
const turnTo = (ring: number, index: number) => (index < 0 ? 0 : -index * (360 / rings[ring].length))

const keyhole = (y: number, k: number) => `<g transform="translate(160 ${y}) scale(${k})" class="pb-key">
  <path d="M0 -13A8 8 0 1 1 -.1 -13ZM-2.6 3H2.6V20H9V24.500H2.600V28H9V32.500H-2.600Z" fill="url(#pb-gold)" stroke="#2b0d05" stroke-width="2.6" fill-rule="evenodd"/>
  <circle cy="-5" r="3.2" fill="#2b0d05"/></g>`

/** What is painted on a wedge. The games and the multipliers have no price of their own. */
const face = (g: Game, w: Wedge) => (w.child || w.times > 1 ? w.label : '+' + worth(g, w.add))
function band(g: Game, ring: number, turned: number, opened: boolean) {
  const [outer, inner, size] = bands[ring]
  const list = rings[ring],
    step = 360 / list.length
  const wedges = list
    .map((w, i) => {
      const a = i * step - step / 2,
        b = a + step
      const path = inner
        ? `M${polar(outer, a)}A${outer} ${outer} 0 0 1 ${polar(outer, b)}L${polar(inner, b)}A${inner} ${inner} 0 0 0 ${polar(inner, a)}Z`
        : `M160 160L${polar(outer, a)}A${outer} ${outer} 0 0 1 ${polar(outer, b)}Z`
      const y = 160 - (inner ? (outer + inner) / 2 : outer * 0.6)
      return `<g class="pb-wedge" data-i="${i}"><path d="${path}" fill="${w.key ? '#c98a16' : w.times > 1 ? '#5b2350' : colors[ring][i % 2]}" stroke="url(#pb-brass)" stroke-width="2.4"/>
      <path d="${path}" fill="url(#pb-seal)"/>
      <g transform="rotate(${i * step} 160 160)">
        ${w.key ? keyhole(y + (ring ? 8 : 10), ring ? 0.5 : 0.66) : ''}
        <text x="160" y="${y + (w.key ? -(ring ? 3 : 4) : size * 0.36)}" font-size="${w.key ? size * 0.9 : w.child ? size * 0.92 : size}">${face(g, w)}</text>
      </g></g>`
    })
    .join('')
  return `<g class="pb-ring r${ring} ${opened ? 'open' : ''}" style="transform:rotate(${turned}deg)">${wedges}
    <circle cx="160" cy="160" r="${outer}" fill="none" stroke="url(#pb-brass)" stroke-width="4"/></g>`
}
/** Steel shutter over a ring that nobody has opened yet. */
function cover(ring: number) {
  const r = bands[ring][0]
  const leaves = Array.from(
    { length: 6 },
    (_, i) =>
      `<path d="M160 160L${polar(r, i * 60)}A${r} ${r} 0 0 1 ${polar(r, i * 60 + 60)}Z" fill="url(#pb-steel)" stroke="#0a1218" stroke-width="2" style="--a:${i * 60 + 30}deg"/>`,
  ).join('')
  return `<g class="pb-cover c${ring}">${leaves}<circle cx="160" cy="160" r="${r - 2}" fill="url(#pb-seal)"/>
    <circle cx="160" cy="160" r="${r}" fill="none" stroke="url(#pb-brass)" stroke-width="5"/>
    <g class="lock"><circle cx="160" cy="160" r="25" fill="url(#pb-brass)" stroke="#2b0d05" stroke-width="3"/>
    <path d="M160 147A7.500 7.500 0 0 1 164 160.500L167 175H153L156 160.500A7.500 7.500 0 0 1 160 147Z" fill="#1a0705"/></g></g>`
}

function disk(g: Game) {
  // The ring about to spin, or the last one played once the wheel is finished.
  const at = Math.min(g.phase === 'wheel' ? g.rings.length : g.rings.length - 1, rings.length - 1)
  const screws = Array.from(
    { length: 24 },
    (_, i) =>
      `<circle cx="160" cy="7" r="4.200" transform="rotate(${15 * i} 160 160)" fill="${i % 3 ? 'url(#pb-brass)' : '#fffbd3'}" stroke="#482200"/>`,
  ).join('')
  return `<svg role="img" aria-label="${ringNames[at]}: ${rings[at].map((w) => face(g, w) + (w.key ? ' with key' : '')).join(', ')}" class="pb-wheel" viewBox="0 0 320 320">
    <defs><clipPath id="pb-port"><circle cx="160" cy="160" r="150"/></clipPath></defs>
    <circle cx="160" cy="160" r="158" fill="url(#pb-brass)" stroke="#402210" stroke-width="4"/>
    <circle cx="160" cy="160" r="151" fill="#240a0c" stroke="#ffe4a0"/>${screws}
    <g clip-path="url(#pb-port)"><g class="pb-zoom" style="transform:scale(${zoom[at]})">
      ${rings.map((_, i) => band(g, i, turnTo(i, g.rings[i] ?? -1), i <= at)).join('')}
      ${at < 1 ? cover(1) : ''}${at < 2 ? cover(2) : ''}
    </g></g>
    <circle cx="160" cy="160" r="150" fill="none" stroke="#1a0608" stroke-width="3" opacity=".7"/>
    <path d="M143 -15H177L160 15Z" fill="#1a0907" transform="translate(0 3)"/>
    <path d="M143 -15H177L160 15Z" fill="#ee391a" stroke="url(#pb-brass)" stroke-width="4" stroke-linejoin="round" class="pb-pointer"/>
  </svg>`
}

const trail = (g: Game, at: number) =>
  `<div class="pb-depth">${ringNames
    .map((n, i) => `<span class="${i === at ? 'on' : i < at ? 'past' : ''}">${n}</span>`)
    .join('<i></i>')}</div>`

export const wheel: Mount = (host, g, act) => {
  const at = Math.min(g.rings.length, rings.length - 1)
  frame(
    host,
    'pb-dial',
    'The Big Score',
    g.bonus ? `Banked · ${tally(g.bonus)}` : `Three rings deep · ${tally(0)}`,
    `
    ${trail(g, at)}
    ${disk(g)}
    <div class="pb-guide"><div>${
      at === 0
        ? 'Every wedge pays. <b>Keys</b> open the ring inside.'
        : at === 1
          ? '<b>×</b> multiplies all you have. <b>Keys</b> go deeper.'
          : '<b>×</b> multiplies all you have. Last ring.'
    }</div></div>
    ${spinButton('Spin')}
  `,
  )
  $<HTMLButtonElement>(host, '.pb-spin')!.onclick = () => act({ type: 'wheel' })
}

export const turn: Reveal = async (host, before, after, fx) => {
  const ring = before.rings.length
  const index = after.rings[ring]
  const wedge = rings[ring][index]
  const el = $(host, '.pb-ring.r' + ring)
  if (!el) return
  const size = 360 / rings[ring].length
  // Settle a little off centre, always well inside the winning wedge.
  const lean = ((index * 37 + ring * 11) % 5) - 2
  const from = 0
  const to = 360 * (5 - ring) + turnTo(ring, index) + lean * size * 0.08
  const time = [3000, 2500, 2700][ring]
  fx.sound('wheel')
  if (!fx.reduced && el.animate) {
    el.style.transform = `rotate(${to}deg)`
    el.animate([{ transform: `rotate(${from}deg)` }, { transform: `rotate(${to}deg)` }], {
      duration: time,
      easing: 'cubic-bezier(.12,.62,.12,1)',
    })
  } else el.style.transform = `rotate(${turnTo(ring, index)}deg)`
  // Clicks slow down with the wheel.
  let spent = 0
  for (let gap = 70; spent + gap < time; gap *= 1.17) {
    if (!(await fx.wait(gap))) return
    spent += gap
    if (gap < 460) fx.sound('tick')
  }
  if (!(await fx.wait(time - spent + 60))) return
  $$(host, `.r${ring} .pb-wedge`).forEach((w, i) => w.classList.add(i === index ? 'hit' : 'dim'))
  fx.sound(wedge.times > 1 ? 'fanfare' : 'win')
  thump(host, wedge.times > 1 ? 1.8 : 0.9)
  spray(host, 50, 26, wedge.times > 1 ? 'gold' : 'spark', wedge.times > 1 ? 16 : 9, 30)
  scoreFlag(host, 50, 40, wedge.times > 1 ? wedge.label : `+${worth(before, wedge.add)}`, 'hot')
  const sub = $(host, '.pb-sub')!
  sub.innerHTML = `Banked · ${tally(before.bonus)}`
  if (!(await fx.count($(host, '.pb-tally'), before.bonus, after.bonus, 750))) return
  if (after.phase === 'wheel') {
    readout(host, `Key! The ${ringNames[ring + 1].toLowerCase()} opens`)
    fx.sound('ring')
    if (!(await fx.wait(720))) return
    fx.sound('open')
    $(host, '.pb-cover.c' + (ring + 1))?.classList.add('gone')
    if (!(await fx.wait(430))) return
    const lens = $(host, '.pb-zoom')
    if (lens) lens.style.transform = `scale(${zoom[ring + 1]})`
    $(host, '.pb-depth')!.outerHTML = trail(after, ring + 1)
    await fx.hold(900)
    return
  }
  readout(
    host,
    wedge.child === 'reels'
      ? `+${worth(before, wedge.add)} and a free reel spin`
      : wedge.child
        ? `+${worth(before, wedge.add)} and two safes to blow`
        : `${wedge.times > 1 ? 'Everything ' + wedge.label + ' · ' : ''}${after.bonus} pts`,
  )
  await fx.hold(1200)
}
