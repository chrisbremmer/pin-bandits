import { frame, type Mount, type Reveal } from './common'
import { safePoints } from '../games/dynamite'
import './dynamite.css'

const inventory = [40, 50, 60, 70, 80, 90, 100, 120, 2]
const show = (v: number) => (v === 2 ? '2×' : String(v))

function door(n: number) {
  const bolts = [
    [11, 12],
    [89, 12],
    [11, 68],
    [89, 68],
  ]
    .map(
      ([x, y]) =>
        `<g transform="translate(${x} ${y})"><circle cy="1" r="4.1" fill="#180b0b"/><circle r="3.6" fill="url(#pb-brass)"/><path d="M-2.5 1L2.5 -1" stroke="#754712" stroke-width=".95"/></g>`,
    )
    .join('')
  return `<svg aria-hidden="true" viewBox="0 0 100 80" preserveAspectRatio="none">
    <rect x="2" y="2" width="96" height="76" rx="5" fill="url(#pb-dial)" stroke="#110d13" stroke-width="3"/>
    <rect x="6" y="6" width="88" height="68" rx="4" fill="#19343b" stroke="#f9c47a" stroke-width="1.25"/>
    <rect x="10" y="10" width="80" height="60" fill="url(#pb-seal)" stroke="#699395" stroke-width="1"/>
    <rect x="14" y="14" width="72" height="52" rx="3" fill="#0d2127" stroke="#08191d" stroke-width="1.5"/>
    ${bolts}
    <path d="M0 19H10V30H0ZM0 50H10V61H0Z" fill="url(#pb-brass)" stroke="#151117"/>
    <path d="M18 26H24V57H18Z" fill="url(#pb-dial)" stroke="#0a0a0e"/>
    <circle cx="54" cy="42" r="24" fill="#071011" stroke="#030506"/>
    <circle cx="54" cy="40" r="23" fill="url(#pb-brass)"/>
    <circle cx="54" cy="40" r="20" fill="#292227" stroke="#452407" />
    <circle cx="54" cy="40" r="18" stroke="#ffdf94" stroke-dasharray="1.6 3.1" stroke-width="3" fill="#380b14"/>
    <circle cx="54" cy="40" r="14" stroke="#210817" stroke-width="1" fill="url(#pb-brass)"/>
    <text x="54" y="49" fill="#251218" text-anchor="middle" font-size="25" font-family="Lilita One" style="text-shadow:none">${n}</text>
  </svg>`
}

const fuse = `<svg aria-hidden="true" class="pb-fuse" viewBox="0 0 100 80">
  <path d="M55 47Q54 63 73 55T80 33Q62 12 86 7" fill="none" stroke="#fff592" stroke-width="4" stroke-dasharray="95" stroke-linecap="round"/>
  <g transform="rotate(-28 40 45)" stroke="#410f0e" stroke-width="2">
    <rect x="19" y="35" width="43" height="11" rx="4" fill="#ff6140"/>
    <rect x="19" y="46" width="43" height="11" rx="4" fill="#db251d"/>
    <path fill="#252027" d="M27 33H33V59H27ZM49 33H55V59H49Z"/>
  </g>
</svg>`

export const dynamite: Mount = (host, g, act) => {
  const count = g.mode === 'wheel' ? 2 : 3
  const left = count - g.picks.length
  const picked = g.picks.map((i) => g.safes[i])
  const score = safePoints(picked)
  frame(
    host,
    'pb-blast',
    'Dynamite',
    `${left} ${left === 1 ? 'charge' : 'charges'} left · ${score} pts`,
    `
    <div class="pb-safes">${g.safes
      .map(
        (v, i) => `
      <button type="button" aria-label="Safe ${i + 1}${v ? ', ' + show(v) : ''}" class="pb-safe ${v ? 'pb-open' : ''}" ${v ? 'disabled' : ''}>
        <span class="pb-prize">${v ? show(v) : ''}</span><span class="pb-hatch">${door(i + 1)}</span>${fuse}
      </button>`,
      )
      .join('')}
    </div>
    <div class="pb-hidden">Hidden prizes · 2× doubles all picks</div>
    <div class="pb-inventory">${inventory.map((v) => `<span class="${picked.includes(v) ? 'pb-picked' : ''}">${show(v)}</span>`).join('')}</div>
    <div class="pb-instruction">Tap a safe to blast it open</div>
  `,
  )
  host.querySelectorAll<HTMLButtonElement>('.pb-safe').forEach((btn, index) => {
    btn.onclick = () => act({ type: 'pick', index })
  })
}

export const blast: Reveal = async (host, _before, after, wait) => {
  const index = after.picks.at(-1)!
  const btn = host.querySelectorAll('.pb-safe')[index]
  if (!btn) return
  btn.classList.add('pb-primed')
  if (!(await wait(425))) return
  const value = after.safes[index]
  btn.querySelector('.pb-prize')!.textContent = show(value)
  btn.classList.add('pb-open')
  const left = (after.mode === 'wheel' ? 2 : 3) - after.picks.length
  host.querySelector('.pb-sub')!.textContent =
    `${left} ${left === 1 ? 'charge' : 'charges'} left · ${safePoints(after.safes)} pts`
  host.querySelector('.pb-instruction')!.textContent =
    value === 2 ? 'Detonator! Double the haul' : `+${value} in the bag`
  host.querySelectorAll('.pb-inventory span')[inventory.indexOf(value)]?.classList.add('pb-picked')
  await wait(775, true)
}
