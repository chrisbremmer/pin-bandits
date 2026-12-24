import {chase,speed} from './rooms/chase'
import './rooms.css'
import type { Game, Action } from './rules'
import { type Mount, type Reveal } from './rooms/common'
import { reels, spin } from './rooms/reels'
import { dynamite, blast } from './rooms/dynamite'
import { diamond, lock } from './rooms/diamond'
import { wheel, turn } from './rooms/wheel'

const scenes: Partial<Record<Game['phase'], [Mount, Reveal]>> = {
  chase: [chase,speed], reels: [reels, spin],
  dynamite: [dynamite, blast],
  diamond: [diamond, lock],
  wheel: [wheel, turn],
}
let active: AbortController | undefined

export function skipRoom() {
  active?.abort()
}

export function room(host: HTMLElement, g: Game, act: (a: Action) => void) {
  skipRoom()
  const scene = scenes[g.phase]
  if (!scene) throw new Error('Expected a cabinet bonus')
  scene[0](host, g, act)
  // Keep keyboard users on the new primary action when an old one is removed.
  // Shift+Tab from Spin reaches the five optional reel holds.
  host.querySelector<HTMLButtonElement>('.pb-spin, .pb-safe:enabled, .pb-forks button')?.focus({ preventScroll: true })
}

// All state changes happened in the rules layer. This controller can interrupt a
// reveal at any point without advancing the game or drawing another outcome.
export async function reveal(host: HTMLElement, before: Game, after: Game, reduced: boolean) {
  skipRoom()
  const scene = scenes[before.phase]
  if (!scene) return
  const controller = new AbortController()
  active = controller
  const { signal } = controller
  const machine = host.querySelector<HTMLElement>('.pb-machine')
  if (!machine) {
    active = undefined
    return
  }
  machine.style.pointerEvents = 'none'
  if (reduced) machine.classList.add('pb-reduced')
  const buttons = machine.querySelectorAll('button')
  buttons.forEach((button) => (button.disabled = true))
  // Reduced motion renders the settled frame before returning control, even
  // when this is the final pick or the wheel branches into another room.
  const wait = (ms: number, settled = false) =>
    new Promise<boolean>((resolve) => {
      if (signal.aborted) {
        resolve(false)
        return
      }
      if (reduced && !settled) {
        resolve(true)
        return
      }
      const stop = () => {
        window.clearTimeout(timer)
        resolve(false)
      }
      const timer = window.setTimeout(
        () => {
          signal.removeEventListener('abort', stop)
          resolve(!signal.aborted && host.contains(machine))
        },
        reduced ? 430 : ms,
      )
      signal.addEventListener('abort', stop, { once: true })
    })
  try {
    await scene[1](host, before, after, wait)
  } finally {
    if (active === controller) active = undefined
  }
}
