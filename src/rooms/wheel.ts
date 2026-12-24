import { wedges } from '../games/wheel'
import { spinButton, frame, readout, type Mount, type Reveal } from './common'
import './wheel.css'

const colors = ['#a62319', '#0a5260', '#ad3617', '#09424b', '#a22216', '#134330', '#592551', '#133e62']
const aim = (degrees: number) => `rotate(${degrees} 160 160)`

function disk() {
  const sectors = wedges
    .map(
      (title, i) => `
    <g transform="${aim(45 * i)}">
      <path d="M160 160L107.96 34.35A136 136 0 0 1 212.04 34.35Z" fill="${colors[i]}" stroke="url(#pb-brass)" stroke-width="3"/>
      <path d="M160 160L107.96 34.35A136 136 0 0 1 212.04 34.35Z" fill="url(#pb-seal)"/>
      <path d="M160 160L115 41Q160 24 205 41Z" fill="none" stroke="#fff2a0" stroke-width=".85"/>
      <path d="M160 113L152 98 160 89 168 98Z" fill="url(#pb-brass)" />
      <text x="160" y="76" fill="#ffefbf" stroke="#210d0b" paint-order="stroke fill" stroke-width="3" text-anchor="middle" font-size="${i > 5 ? 24 : 29}" font-family="Lilita One">${title}</text>
    </g>`,
    )
    .join('')
  const screws = Array.from(
    { length: 32 },
    (_, i) => `<g transform="${aim(11.25 * i)}">
    <circle cx="160" cy="15" r="5.7" fill="#482200" stroke="#ffcb5b"/>
    <circle cx="160" cy="14.5" r="4.4" fill="${i % 4 === 0 ? '#fffbd3' : 'url(#pb-brass)'}"/>
  </g>`,
  ).join('')
  return `<svg role="img" aria-label="Equal wheel prizes ${wedges.join(', ')}" class="pb-wheel" viewBox="0 0 320 320">
    <g class="pb-wheel-disc">
      <circle cx="160" cy="160" r="157" fill="url(#pb-brass)" stroke="#402210" stroke-width="4"/>
      <circle cx="160" cy="160" r="150" fill="#87350e" stroke="#ffe4a0"/>
      <circle cx="160" cy="160" r="140" fill="url(#pb-brass)" stroke="#371615" stroke-width="2"/>
      ${sectors}${screws}
    </g>
    <circle cx="160" cy="162" r="48" fill="#38200f"/>
    <circle cx="160" cy="160" r="47" fill="url(#pb-brass)" stroke="#784519" stroke-width="2"/>
    <circle cx="160" cy="160" r="39" fill="#122232" stroke="#241008" stroke-width="2"/>
    <circle cx="160" cy="160" r="36" fill="none" stroke="#ffd382" stroke-width="1"/>
    <text text-anchor="middle" x="160" y="155" fill="#ffca6f" font-size="16" font-weight="700">BASE</text>
    <text text-anchor="middle" x="160" y="180" fill="#fff5c1" font-size="30" font-family="Lilita One">100</text>
    <path d="M141 2H179L160 42Z" fill="#1a0907" transform="translate(0 3)"/>
    <path d="M141 2H179L160 42Z" fill="#ee391a" stroke="url(#pb-brass)" stroke-width="4" stroke-linejoin="round"/>
    <circle cx="160" cy="13" r="6" fill="url(#pb-brass)"/>
  </svg>`
}

export const wheel: Mount = (host, _g, act) => {
  frame(
    host,
    'pb-dial',
    'The Big Score',
    '100 base points · One spin',
    `
    ${disk()}
    <div class="pb-guide">Reels = 1 spin &nbsp; · &nbsp; Safes = 2 picks</div>
    ${spinButton('Spin')}
  `,
  )
  host.querySelector<HTMLButtonElement>('.pb-spin')!.onclick = () => act({ type: 'wheel' })
}

export const turn: Reveal = async (host, _before, after, wait) => {
  const disc = host.querySelector<SVGGElement>('.pb-wheel-disc')
  if (!disc) return
  disc.style.transform = `rotate(${1440 - after.wedge * 45}deg)`
  if (!(await wait(2330))) return
  readout(
    host,
    after.wedge === 6
      ? '100 + One reel spin'
      : after.wedge === 7
        ? '100 + Two picks'
        : `${after.bonus} wheel points`,
  )
  await wait(1020, true)
}
