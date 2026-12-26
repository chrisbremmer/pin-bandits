import { palette, ray } from './art'
import type { Action, Game } from '../rules'
import { scaled } from '../games/twist'

/** Draws a checkpoint. Also used, without `act`, to settle a skipped reveal. */
export type Mount = (host: HTMLElement, g: Game, act: (a: Action) => void) => void
export interface Fx {
  /** True when motion is reduced. Every wait then resolves at once. */
  reduced: boolean
  /** True while the heist has not won a chip. Nothing then celebrates. */
  plain: boolean
  /** Resolves false when the player skips or the room has gone. */
  wait(ms: number): Promise<boolean>
  /** Final pause on the settled frame, kept even with reduced motion. */
  hold(ms: number): Promise<boolean>
  sound(name: string): void
  /** Rolls a number up to its real value. Never past it. */
  count(el: Element | null, from: number, to: number, ms: number): Promise<boolean>
}
export type Reveal = (host: HTMLElement, before: Game, after: Game, fx: Fx) => Promise<void>

export const $ = <T extends Element = HTMLElement>(host: Element, s: string) => host.querySelector<T>(s)
export const $$ = <T extends Element = HTMLElement>(host: Element, s: string) => [
  ...host.querySelectorAll<T>(s),
]

export function sound(host: HTMLElement, name: string) {
  host.dispatchEvent(new CustomEvent('pb-sound', { detail: name, bubbles: true }))
}

export function frame(host: HTMLElement, style: string, title: string, sub: string, body: string) {
  host.innerHTML = `<section class="pb-room" aria-label="${title}">
    <div class="pb-machine ${style}">${palette()}
      <div class="pb-title">${ray}<strong>${title}</strong>${ray}</div>
      <div class="pb-sub">${sub}</div>
      ${body}
      <div class="pb-readout" role="status"></div>
    </div>
  </section>`
}

/** A printed prize at tonight's rate for this door, so a room shows what the score will add. */
export const worth = (g: Game, points: number) => scaled(g.twist, g.mode, points)

/** Running bonus shown in every room, so each reveal has somewhere to land. */
export const tally = (points: number) => `<b class="pb-tally">${points}</b> pts`

export function readout(host: HTMLElement, msg: string) {
  const el = $(host, '.pb-readout')
  if (el) el.textContent = msg
}

export function spinButton(verb: string) {
  return `<button type="button" class="pb-spin pb-primary">${ray}${verb}${ray}</button>`
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Title card for one act of the Motherlode. It never blocks input. */
export const act = (n: string, name: string) =>
  `<div class="pb-act pb-idle" aria-hidden="true"><i></i><small>Act ${n}</small><strong>${name}</strong></div>`

/** Motion off for this machine, by the game's setting or the system's. */
const still = (machine: Element | null) =>
  !machine ||
  machine.classList.contains('pb-reduced') ||
  matchMedia('(prefers-reduced-motion: reduce)').matches

export function scoreFlag(host: HTMLElement, x: number, y: number, text: string, cls = '') {
  const machine = $(host, '.pb-machine')
  if (still(machine)) return
  const el = document.createElement('div')
  el.className = 'pb-flag ' + cls
  el.style.left = x + '%'
  el.style.top = y + '%'
  el.textContent = text
  machine!.append(el)
  // Keep the whole flag on the board, with room for its overshoot.
  const half = (el.offsetWidth * 62) / machine!.clientWidth
  el.style.left = Math.max(half, Math.min(100 - half, x)) + '%'
  el.addEventListener('animationend', () => el.remove())
}

const chips: Record<string, string> = {
  gold: '<path d="M2 9L10 2 18 9 10 18Z" fill="#ffd45e" stroke="#4a1a08" stroke-width="2.4"/>',
  rock: '<path d="M3 7L10 2 18 6 16 16 6 18Z" fill="#8c5a43" stroke="#1d0c0d" stroke-width="2.6"/><path d="M6 8L10 5 14 7" stroke="#d99a6d" stroke-width="2" fill="none"/>',
  spark: '<path d="M10 0L12 8 20 10 12 12 10 20 8 12 0 10 8 8Z" fill="#fff3b0"/>',
  smoke: '<circle cx="10" cy="10" r="8" fill="#f3dcb8" stroke="#3a1c17" stroke-width="2"/>',
  ice: '<path d="M10 1L17 9 10 19 3 9Z" fill="#aef6ff" stroke="#123a78" stroke-width="2.2"/>',
}
/** Decorative debris. Directions come from the golden angle, so a replay of the
 * same reveal throws the same pieces. */
export function spray(
  host: HTMLElement,
  x: number,
  y: number,
  kind: keyof typeof chips,
  n: number,
  reach = 22,
) {
  const machine = $(host, '.pb-machine')
  if (still(machine) || (kind === 'gold' && machine!.classList.contains('pb-plain'))) return
  for (let i = 0; i < n; i++) {
    const angle = i * 2.39996 - 1.2
    const far = reach * (0.55 + ((i * 37) % 50) / 100)
    const el = document.createElement('i')
    el.className = 'pb-chip'
    el.innerHTML = `<svg viewBox="0 0 20 20" aria-hidden="true">${chips[kind]}</svg>`
    el.style.cssText = `left:${x}%;top:${y}%;--x:${(Math.cos(angle) * far).toFixed(1)}cqw;--y:${(Math.sin(angle) * far - 5).toFixed(1)}cqw;--r:${(i * 97) % 360}deg;--s:${(0.6 + ((i * 53) % 60) / 100).toFixed(2)}`
    el.addEventListener('animationend', () => el.remove())
    machine!.append(el)
  }
}

/** Centre of an element as percentages of the machine face. */
export function centre(host: HTMLElement, el: Element): [number, number] {
  const box = $(host, '.pb-machine')!.getBoundingClientRect(),
    r = el.getBoundingClientRect()
  return [
    ((r.left + r.width / 2 - box.left) / (box.width || 1)) * 100,
    ((r.top + r.height / 2 - box.top) / (box.height || 1)) * 100,
  ]
}

/** One short knock of the cabinet. */
export function thump(host: HTMLElement, size = 1) {
  const machine = $(host, '.pb-machine')
  if (still(machine) || !machine!.animate) return
  const d = 1.1 * size
  machine!.animate(
    [
      { translate: '0 0' },
      { translate: `${-d}cqw ${d}cqw` },
      { translate: `${d * 0.8}cqw ${-d * 0.6}cqw` },
      { translate: `${-d * 0.4}cqw ${d * 0.3}cqw` },
      { translate: '0 0' },
    ],
    { duration: 320, easing: 'ease-out' },
  )
}
