import './crate.css'
import './bandit' // Publishes the crew portrait the crate scene borrows.
import { burst, interval, type Bits } from './flair'
import { arc, pile, stagger } from './chips'

export type CrateRarity = 'common' | 'rare' | 'epic' | 'legendary'
export interface CratePrize {
  rarity: CrateRarity
  title: string
  detail: string
  /** Trusted markup for the picture on the card. */
  art: string
}

const ink = '#150a0c'
const cue = (name: string) => document.dispatchEvent(new CustomEvent('pb-sound', { detail: name }))
const text = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** The gang's mark, drawn around 0,0 about 32 wide. */
const mask = (fur: string, dark: string, light: string) =>
  `<path d="M-15-13L-6-11Q0-13 6-11L15-13L15.500-1Q14 8 0 13Q-14 8-15.500-1Z" fill="${fur}"/>
   <path d="M-15-3Q-8-8 0-3Q8-8 15-3L13 4Q7 7 2 2.500L0 5L-2 2.500Q-7 7-13 4Z" fill="${dark}"/>
   <path d="M-10.500-1.500L-3.500 .5Q-5 3.500-8 3Q-10.500 2-10.500-1.500ZM10.500-1.500L3.500 .5Q5 3.500 8 3Q10.500 2 10.500-1.500Z" fill="${light}"/>
   <circle cy="9.500" r="2.300" fill="${dark}"/>`
/** A brass casino chip. Decorative; label the button or number beside it. */
export const chipIcon = () =>
  `<svg class="chip-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="1em" height="1em" aria-hidden="true"><circle cx="32" cy="32" r="31" fill="${ink}"/><circle cx="32" cy="32" r="28" fill="#eba83c"/><circle cx="32" cy="32" r="24" fill="none" stroke="#fff3c9" stroke-width="8.500" stroke-dasharray="11 14.130" stroke-dashoffset="5.500"/><path d="M12 52A28 28 0 0 0 52 52L47 47A21 21 0 0 1 17 47Z" fill="#8f4710" opacity=".55"/><circle cx="32" cy="32" r="20" fill="${ink}"/><circle cx="32" cy="32" r="18" fill="#0f5b66"/><g transform="translate(32 32.500)">${mask('#fff0c8', ink, '#fff')}</g></svg>`
/** A shut loot crate. */
export const crateIcon = () =>
  `<svg class="crate-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="1em" height="1em" aria-hidden="true" stroke-linejoin="round"><path d="M6 24H58V59H6Z" fill="#b8712f" stroke="${ink}" stroke-width="5"/><path d="M8.500 35.500H55.500M8.500 47H55.500" stroke="#6b3612" stroke-width="2.500"/><path d="M8.500 48H55.500V56.500H8.500Z" fill="#6b3612" opacity=".4"/><path d="M3 10H61V24H3Z" fill="#e09a48" stroke="${ink}" stroke-width="5"/><path d="M6 14.500H58" stroke="#ffd994" stroke-width="3"/><path d="M11 12.500V56.500M53 12.500V56.500" stroke="#8fa7ab" stroke-width="7"/><path d="M9 13V56M51 13V56" stroke="#dcebe6" stroke-width="2"/><circle cx="32" cy="39" r="14.500" fill="${ink}"/><g transform="translate(32 39) scale(.78)">${mask('#fff0c8', ink, '#fff')}</g></svg>`

// ---- crate scene ---------------------------------------------------------
const names: Record<CrateRarity, string> = {
  common: 'Common',
  rare: 'Rare',
  epic: 'Epic',
  legendary: 'Legendary',
}
// Only what leaves an open crate knows its rarity. A better find is a bigger show.
const shows: Record<CrateRarity, [Bits, number, number][]> = {
  common: [['tickets', 9, 0.7]],
  rare: [
    ['stars', 16, 0.95],
    ['sparks', 8, 0.9],
  ],
  epic: [
    ['gems', 18, 1],
    ['stars', 14, 1.1],
  ],
  legendary: [
    ['coins', 40, 1.1],
    ['gems', 14, 1.05],
    ['stars', 16, 1.25],
  ],
}
const nail = (x: number, y: number) =>
  `<circle cx="${x}" cy="${y}" r="6" fill="${ink}"/><circle cx="${x}" cy="${y}" r="4.200" fill="#cfdcd6"/><circle cx="${x - 1.3}" cy="${y - 1.4}" r="1.500" fill="#fff"/>`
const dots = (id: string) =>
  `<defs><pattern id="${id}" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(28)"><circle cx="4" cy="4" r="2.300" fill="${ink}"/></pattern></defs>`
const plank = (y: number, h: number, fill: string, seed: number) =>
  `<path d="M8 ${y}H652V${y + h}H8Z" fill="${fill}" stroke="${ink}" stroke-width="7"/>
   <path d="M70 ${y + 11}H590" stroke="#ffd291" stroke-opacity=".6" stroke-width="4"/>
   <path d="M80 ${y + h * 0.45}q${90 + seed * 9} ${8 - seed * 3} 190 2t170-3M${330 - seed * 40} ${y + h * 0.72}q70 9 150-2t96 3" fill="none" stroke="#5c2c0e" stroke-width="3.500" stroke-linecap="round"/>
   <ellipse cx="${160 + seed * 118}" cy="${y + h * 0.6}" rx="15" ry="6.500" fill="none" stroke="#5c2c0e" stroke-width="3.500"/>`
const strap = (x: number, h: number) =>
  `<path d="M${x} 4H${x + 58}V${h}H${x}Z" fill="#7f979d" stroke="${ink}" stroke-width="7"/><path d="M${x + 12} 10V${h - 8}" stroke="#e6f1ea" stroke-width="7"/><path d="M${x + 48} 10V${h - 8}" stroke="#4b6068" stroke-width="7"/>`
const front = () =>
  `<svg viewBox="0 0 660 360" stroke-linejoin="round">${dots('cr-a')}
   ${plank(6, 118, '#c98440', 0)}${plank(124, 114, '#b9742f', 2)}${plank(238, 114, '#a9652a', 1)}
   <path d="M8 262Q330 330 652 214V352H8Z" fill="url(#cr-a)" opacity=".4"/>
   ${strap(24, 354)}${strap(578, 354)}${[34, 124, 238, 328].map((y) => nail(53, y) + nail(607, y)).join('')}
   <g transform="translate(330 182)"><circle r="106" fill="${ink}"/><circle r="97" fill="none" stroke="#e8c78a" stroke-width="6" stroke-dasharray="26 9"/><g transform="scale(5.100) translate(0 .5)">${mask('#e8c78a', ink, '#fff0cd')}</g></g></svg>`
const lid = () =>
  `<svg viewBox="0 0 740 96" stroke-linejoin="round">${dots('cr-b')}
   <path d="M8 8H732V88H8Z" fill="#dc9a4e" stroke="${ink}" stroke-width="8"/><path d="M22 22H718" stroke="#ffe0a6" stroke-width="6"/>
   <path d="M110 52q120-10 240 0t260-2M180 68q90 6 200-2" fill="none" stroke="#6b3612" stroke-width="4" stroke-linecap="round"/>
   <path d="M12 58H728V84H12Z" fill="url(#cr-b)" opacity=".42"/>
   ${strap(60, 90)}${strap(622, 90)}${nail(89, 46)}${nail(651, 46)}</svg>`
const crowbar = `<svg viewBox="0 0 120 300" fill="none" stroke-linecap="round" stroke-linejoin="round"><path id="cr-bar" d="M104 20L48 232Q38 268 12 272" stroke="${ink}" stroke-width="30"/><path d="M104 20L48 232Q38 268 12 272" stroke="#c4d0ce" stroke-width="17"/><path d="M104 20L68 156" stroke="#d3301a" stroke-width="18"/><path d="M99 24L46 224" stroke="#fff" stroke-opacity=".75" stroke-width="4"/><path d="M14 272L4 264" stroke="${ink}" stroke-width="12"/></svg>`

/** Open one crate that has already been decided. The box gives nothing away:
 * colour, sparkle and sound appear only with the prize itself. Resolves with the
 * prize card at rest inside `host`, ready for buttons underneath. */
export async function openScene(
  host: HTMLElement,
  prize: CratePrize,
  { reduced }: { reduced: boolean },
): Promise<void> {
  const el = document.createElement('div')
  el.className = `crate cr-${prize.rarity}`
  // The result is not in the page until it is out of the box.
  el.innerHTML = `<div class="cr-rays" aria-hidden="true"></div>
   <div class="cr-back" aria-hidden="true"><div class="cr-team"><i class="cr-bandit"></i></div></div>
   <div class="cr-box cr-mouth" aria-hidden="true"></div>
   <div class="cr-card"></div>
   <div class="cr-box cr-front" aria-hidden="true">${front()}</div>
   <div class="cr-lid" aria-hidden="true">${lid()}</div>
   <div class="cr-team cr-hand" aria-hidden="true">${crowbar}</div>
   <div class="cr-dust" aria-hidden="true"><i></i><i></i><i></i><i></i></div>
   <p class="cr-say" role="status"></p>`
  const card = el.querySelector<HTMLElement>('.cr-card')!
  let shown = false
  const reveal = () => {
    if (shown) return
    shown = true
    el.classList.add('cr-open')
    card.innerHTML = `<span class="cr-rank">${names[prize.rarity]}</span><div class="cr-art">${prize.art}</div><strong>${text(prize.title)}</strong><small>${text(prize.detail)}</small>`
    el.querySelector('.cr-say')!.textContent = `${names[prize.rarity]} find. ${prize.title}. ${prize.detail}`
    cue('open')
    cue(prize.rarity === 'legendary' ? 'fanfare' : prize.rarity === 'epic' ? 'upgrade' : 'win')
  }
  host.append(el)
  if (reduced) {
    el.classList.add('cr-done')
    reveal()
    await el.animate?.([{ opacity: 0 }, { opacity: 1 }], 260).finished.catch(() => {})
    return
  }
  el.classList.add('cr-play')
  const beats = [
    setTimeout(() => cue('lock'), 190),
    setTimeout(() => cue('tick'), 520),
    setTimeout(() => cue('tick'), 640),
    setTimeout(() => cue('stop'), 860),
    setTimeout(() => cue('stop'), 1080),
    setTimeout(() => {
      reveal()
      for (const [kind, count, power] of shows[prize.rarity]) burst(el, 0.5, 0.6, kind, { count, power })
    }, 1300),
  ]
  const { over } = interval(2200, true)
  await over
  beats.forEach(clearTimeout)
  reveal()
  el.classList.remove('cr-play')
  el.classList.add('cr-done')
}

// ---- payout --------------------------------------------------------------
let chipArt = ''
/** Toss chips from the receipt into the balance plate. Purely a show: the
 * balance is already settled, and nothing here takes input. */
export async function payoutShow(
  from: Element,
  to: Element,
  chips: number,
  { reduced }: { reduced: boolean },
): Promise<void> {
  const count = pile(chips),
    a = from.getBoundingClientRect(),
    b = to.getBoundingClientRect()
  if (!count || reduced || !a.width || !b.width || document.hidden || !from.animate) return
  chipArt ||= 'url("data:image/svg+xml,' + encodeURIComponent(chipIcon()) + '")'
  const el = document.createElement('div')
  el.className = 'payout'
  el.setAttribute('aria-hidden', 'true')
  const x = a.left + a.width / 2,
    y = a.top + a.height / 2,
    dx = b.left + b.width / 2 - x,
    dy = b.top + b.height / 2 - y
  const window = count > 1 ? 340 : 0,
    flight = 540,
    lift = Math.min(170, 50 + Math.hypot(dx, dy) * 0.24)
  const waits = stagger(count, window)
  const runs = waits.map((delay, i) => {
    const chip = document.createElement('i')
    chip.style.backgroundImage = chipArt
    el.append(chip)
    // Spread the handful by the golden angle, so chips never line up.
    const turn = i * 2.4,
      out = Math.sqrt((i + 0.5) / count),
      ox = Math.cos(turn) * out * Math.min(46, a.width * 0.3),
      oy = Math.sin(turn) * out * Math.min(18, a.height * 0.4),
      spin = (i % 2 ? 1 : -1) * (200 + (i % 5) * 60)
    const frames = arc(dx - ox, dy - oy, lift * (0.8 + (i % 4) * 0.13)).map((p) => ({
      offset: p.at,
      opacity: p.at === 1 ? 0 : 1,
      transform: `translate(${x + ox + p.x}px,${y + oy + p.y}px) scale(${p.at < 0.1 ? 0.4 : 1.1 - p.at * 0.4}) rotate(${spin * p.at}deg)`,
    }))
    return [chip, frames, delay] as const
  })
  // A dialog sits in the top layer, so the chips must be raised above it.
  document.body.append(el)
  if (typeof el.showPopover === 'function') {
    el.popover = 'manual'
    el.showPopover()
  }
  cue('pour')
  const all = runs.map(([chip, frames, delay]) =>
    chip.animate(frames, { duration: flight, delay, fill: 'both', easing: 'linear' }),
  )
  to.animate(
    [
      { scale: '1' },
      { scale: '1.05 .95', offset: 0.2 },
      { scale: '1.03 1.02', offset: 0.75 },
      { scale: '1' },
    ],
    { duration: window + 100, delay: flight - 40, easing: 'ease-in-out' },
  )
  await Promise.allSettled(all.map((r) => r.finished))
  el.remove()
}
