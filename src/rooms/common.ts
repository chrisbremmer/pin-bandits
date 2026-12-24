import { palette, ray } from './art'
import type { Action, Game } from '../rules'

export type Mount = (host: HTMLElement, g: Game, act: (a: Action) => void) => void
export type Wait = (duration: number, settled?: boolean) => Promise<boolean>
export type Reveal = (host: HTMLElement, before: Game, after: Game, wait: Wait) => Promise<void>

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

export function readout(host: HTMLElement, msg: string) {
  const el = host.querySelector<HTMLElement>('.pb-readout')
  if (el) el.textContent = msg
}

export function spinButton(verb: string) {
  return `<button type="button" class="pb-spin">${ray}${verb}${ray}</button>`
}
