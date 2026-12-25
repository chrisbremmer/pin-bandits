import { cups } from '../games/setup'
import { cupsAt } from '../games/twist'
import type { Game } from '../rules'
import { gildPay } from '../games/gild'
import {
  $,
  $$,
  act as card,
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
import './gild.css'

const ladle = `<svg viewBox="0 0 120 130" aria-hidden="true">
  <path d="M60 -9V26" stroke="#170a0c" stroke-width="9"/><path d="M60 -9V26" stroke="url(#pb-brass)" stroke-width="5" stroke-dasharray="9 3"/>
  <path d="M22 66Q24 22 60 22T98 66" fill="none" stroke="#170a0c" stroke-width="12"/>
  <path d="M22 66Q24 22 60 22T98 66" fill="none" stroke="url(#pb-steel)" stroke-width="6"/>
  <g class="pb-bowl">
    <path d="M14 58H106L92 112Q60 126 28 112Z" fill="url(#pb-steel)" stroke="#170a0c" stroke-width="5" stroke-linejoin="round"/>
    <path d="M14 58H106L92 112Q60 126 28 112Z" fill="url(#pb-seal)"/>
    <path d="M8 50H112L104 66H16Z" fill="url(#pb-brass)" stroke="#170a0c" stroke-width="4" stroke-linejoin="round"/>
    <ellipse cx="60" cy="53" rx="43" ry="7" fill="#fff3a0" stroke="#e8590f" stroke-width="3"/>
    <path d="M31 53Q44 47 58 53T88 52" stroke="#ff9d1c" stroke-width="3" fill="none"/>
    <path d="M36 78H84V101Q60 110 36 101Z" fill="#7d1511" stroke="#170a0c" stroke-width="3"/>
    <path d="M60 81L65 90 75 91 67 97 69 105 60 101 51 105 53 97 45 91 55 90Z" fill="url(#pb-gold)" stroke="#170a0c" stroke-width="1.500"/>
  </g></svg>`
const cup = `<svg viewBox="0 0 60 120" preserveAspectRatio="none" aria-hidden="true">
  <path d="M2 3H12L15 100H45L48 3H58V117H2Z" fill="url(#pb-brass)" stroke="#170a0c" stroke-width="3" stroke-linejoin="round"/>
  <path d="M10 14H50L47 102H13Z" fill="#4d0812" stroke="#170a0c" stroke-width="2"/>
  <path d="M10 14H50L49 32H11Z" fill="#0006"/>
  <path class="melt" d="M11 22Q20 15 30 22T49 22L47 102H13Z" fill="url(#pb-gold)" stroke="#fff6c0" stroke-width="2"/>
</svg>`

/** Tip towards the near wall, so the ladle itself never leaves the board. */
const lean = (host: HTMLElement, cup: number) =>
  $(host, '.pb-machine')!.style.setProperty('--lean', cup > 3 ? '1' : '-1')

const promise = (g: Game, cup: number) =>
  `Cup ${cup + 1} gains <b>+${worth(g, gildPay[cup])}</b> for every ball in it`

export const gild: Mount = (host, g, act) => {
  const picked = g.gold
  frame(
    host,
    'pb-foundry',
    'The Pour',
    `Act II of III · ${tally(g.bonus)}`,
    `
    <div class="pb-gantry"><i></i></div>
    <div class="pb-ladle">${ladle}<b class="pb-stream"></b></div>
    <div class="pb-moulds">${(cupsAt(g.twist, true) ?? cups)
      .map(
        (
          value,
          i,
        ) => `<button type="button" class="pb-mould ${picked === i ? 'gilded' : ''}" aria-label="Cup ${i + 1}, pays ${worth(g, value)}, plus ${worth(g, gildPay[i])} for each golden ball" aria-pressed="false">
        ${cup}<b><i>+</i>${worth(g, gildPay[i])}</b><span>${worth(g, value)}</span></button>`,
      )
      .join('')}</div>
    <div class="pb-guide"><div class="pb-choice"></div><div>Then five golden balls launch at once.</div></div>
    ${spinButton('Pour')}
    ${picked < 0 ? card('II', 'The Pour') : ''}
  `,
  )
  let at = picked < 0 ? 3 : picked
  const moulds = $$<HTMLButtonElement>(host, '.pb-mould')
  const aim = (i: number) => {
    at = i
    $(host, '.pb-machine')!.style.setProperty('--cup', String(i))
    lean(host, i)
    moulds.forEach((m, j) => m.setAttribute('aria-pressed', String(i === j)))
    $(host, '.pb-choice')!.innerHTML = promise(g, i)
  }
  aim(at)
  moulds.forEach((m, i) => (m.onclick = () => aim(i)))
  $<HTMLButtonElement>(host, '.pb-spin')!.onclick = () => act({ type: 'gild', cup: at })
}

export const pour: Reveal = async (host, _before, after, fx) => {
  const i = after.gold
  const machine = $(host, '.pb-machine')!
  const moulds = $$(host, '.pb-mould')
  const moved = machine.style.getPropertyValue('--cup') !== String(i)
  // A replay arrives with the ladle parked over the default cup.
  machine.style.setProperty('--cup', String(i))
  lean(host, i)
  moulds.forEach((m, j) => m.setAttribute('aria-pressed', String(i === j)))
  $(host, '.pb-choice')!.innerHTML = promise(after, i)
  if (!(await fx.wait(moved ? 620 : 160))) return
  fx.sound('pour')
  machine.classList.add('pb-tipping')
  if (!(await fx.wait(520))) return
  machine.classList.add('pb-pouring')
  moulds[i].classList.add('filling')
  const x = 3 + ((i + 0.5) * 94) / 7
  for (let n = 0; n < 4; n++) {
    spray(host, x, 53, 'spark', 5, 15)
    if (!(await fx.wait(260))) return
  }
  fx.sound('gild')
  machine.classList.remove('pb-pouring')
  moulds[i].classList.add('gilded')
  spray(host, x, 58, 'gold', 14, 34)
  scoreFlag(host, x, 40, `+${worth(after, gildPay[i])} a ball`, 'hot')
  thump(host, 1.2)
  if (!(await fx.wait(300))) return
  machine.classList.remove('pb-tipping')
  readout(host, `Cup ${i + 1} is solid gold`)
  if (!(await fx.hold(850)) || fx.reduced) return
  fx.sound('fanfare')
  machine.insertAdjacentHTML('beforeend', card('III', 'The Golden Volley').replace('pb-act', 'pb-act stay'))
  await fx.hold(1500)
}
