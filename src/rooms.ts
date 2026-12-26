import './rooms.css'
import type { Game, Action } from './rules'
import { sound, $$, type Fx, type Mount, type Reveal } from './rooms/common'
import { reels, spin } from './rooms/reels'
import { dynamite, blast } from './rooms/dynamite'
import { diamond, lock } from './rooms/diamond'
import { chase, speed } from './rooms/chase'
import { wheel, turn } from './rooms/wheel'
import { gild, pour } from './rooms/gild'

const scenes: Partial<Record<Game['phase'], [Mount, Reveal]>> = {
  reels: [reels, spin],
  dynamite: [dynamite, blast],
  diamond: [diamond, lock],
  chase: [chase, speed],
  wheel: [wheel, turn],
  gild: [gild, pour],
}
// The pour's chimes climb the same notes as the win jingle.
const jingles = ['win', 'fanfare', 'gild']
// Keyed by element, so a spectator view can play beside the cabinet.
const active = new Map<HTMLElement, AbortController>()

/** Finish the running reveal in one host, or in all of them. */
export function skipRoom(host?: HTMLElement) {
  if (host) active.get(host)?.abort()
  else for (const controller of [...active.values()]) controller.abort()
}

export function room(host: HTMLElement, g: Game, act: (a: Action) => void) {
  skipRoom(host)
  const scene = scenes[g.phase]
  if (!scene) throw new Error('Expected a cabinet bonus')
  scene[0](host, g, act)
  // Keep keyboard users on the new primary action when an old one is removed.
  // Shift+Tab from Spin reaches the optional reel holds.
  host.querySelector<HTMLButtonElement>('.pb-primary:enabled')?.focus({ preventScroll: true })
}

// All state changes happened in the rules layer. This controller can interrupt a
// reveal at any point without advancing the game or drawing another outcome.
// `plain` is for a heist that has not won a chip yet: the same reveal without a
// win sound or gold in the air.
export async function reveal(host: HTMLElement, before: Game, after: Game, reduced: boolean, plain = false) {
  skipRoom(host)
  const scene = scenes[before.phase]
  const machine = host.querySelector<HTMLElement>('.pb-machine')
  if (!scene || !machine) return
  const controller = new AbortController()
  active.set(host, controller)
  const { signal } = controller
  machine.classList.toggle('pb-reduced', reduced)
  machine.classList.toggle('pb-plain', plain)
  machine.style.pointerEvents = 'none'
  $$<HTMLButtonElement>(machine, 'button').forEach((button) => (button.disabled = true))

  const live = () => !signal.aborted && host.contains(machine)
  const pause = (ms: number) =>
    new Promise<boolean>((resolve) => {
      if (!live()) return resolve(false)
      const stop = () => {
        window.clearTimeout(timer)
        resolve(false)
      }
      const timer = window.setTimeout(() => {
        signal.removeEventListener('abort', stop)
        resolve(live())
      }, ms)
      signal.addEventListener('abort', stop, { once: true })
    })
  const heard = new Set<string>()
  const fx: Fx = {
    reduced,
    plain,
    wait: (ms) => (reduced ? Promise.resolve(live()) : pause(ms)),
    hold: (ms) => pause(reduced ? 800 : ms),
    sound(name) {
      // A settled frame plays each cue once instead of a stack of them.
      if (!live() || (reduced && heard.has(name))) return
      heard.add(name)
      sound(host, plain && jingles.includes(name) ? 'cup' : name)
    },
    async count(el, from, to, ms) {
      if (!el || reduced || from === to) {
        if (el) el.textContent = String(to)
        return live()
      }
      const steps = Math.max(1, Math.min(24, Math.round(ms / 34)))
      for (let i = 1; i <= steps; i++) {
        el.textContent = String(Math.round((from + ((to - from) * i) / steps) / 10) * 10)
        if (!(await pause(ms / steps))) break
      }
      el.textContent = String(to)
      return live()
    },
  }
  try {
    await scene[1](host, before, after, fx)
    // A skipped reveal lands on the same settled picture as a finished one.
    if (signal.aborted && host.contains(machine)) {
      scene[0](host, { ...after, phase: before.phase }, () => {})
      const settled = host.querySelector<HTMLElement>('.pb-machine')
      settled?.classList.add('pb-reduced')
      settled?.classList.toggle('pb-plain', plain)
      $$<HTMLButtonElement>(host, 'button').forEach((button) => (button.disabled = true))
    }
  } finally {
    if (active.get(host) === controller) active.delete(host)
  }
}
