import './rooms.css'
import type { Game, Action } from './rules'
import { type Mount, type Reveal } from './rooms/common'
import { reels, spin } from './rooms/reels'
import { dynamite, blast } from './rooms/dynamite'
import { diamond, lock } from './rooms/diamond'
import { wheel, turn } from './rooms/wheel'

const scenes: Partial<Record<Game['phase'], [Mount, Reveal]>> = {
  reels: [reels, spin],
  dynamite: [dynamite, blast],
  diamond: [diamond, lock],
  wheel: [wheel, turn],
}
let active: AbortController | undefined

export function skipRoom() {
  active?.abort()
}

export function room(host:HTMLElement, g:Game, act:(a:Action)=>void) {
  skipRoom()
  const scene = scenes[g.phase]
  if (!scene) throw new Error('Expected a cabinet bonus')
  const focus = document.activeElement
  const restore = focus instanceof HTMLElement && host.contains(focus)
  scene[0](host, g, act)
  if (restore) host.querySelector<HTMLButtonElement>('.pb-spin, .pb-safe:enabled')?.focus({preventScroll:true})
}

// All state changes happened in the rules layer. This controller can interrupt a
// reveal at any point without advancing the game or drawing another outcome.
export async function reveal(host:HTMLElement,before:Game,after:Game,reduced:boolean) {
  skipRoom()
  const scene = scenes[before.phase]
  if (!scene || reduced) return
  const controller = new AbortController()
  active = controller
  const {signal} = controller
  const machine = host.querySelector<HTMLElement>('.pb-machine')
  if (!machine) { active=undefined; return }
  machine.style.pointerEvents = 'none'
  const buttons = machine.querySelectorAll('button')
  buttons.forEach(button => button.disabled = true)
  const wait = (ms:number) => new Promise<boolean>(resolve => {
    if (signal.aborted) { resolve(false); return }
    const stop = () => { window.clearTimeout(timer); resolve(false) }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort',stop)
      resolve(!signal.aborted && host.contains(machine))
    },ms)
    signal.addEventListener('abort',stop,{once:true})
  })
  try {
    await scene[1](host,before,after,wait)
  } finally {
    if (active===controller) active = undefined
  }
}
