import { jewel } from './art'
import { spinButton, readout, frame, type Mount, type Reveal } from './common'
import './diamond.css'

function gem(points: number) {
  return `${jewel}<b>${points}</b>`
}

export const diamond: Mount = (host, g, act) => {
  const tray = g.diamonds.reduce((a, b) => a + b, 0)
  frame(
    host,
    'pb-lock',
    'Diamond Lock',
    `${g.left} respins left · ${g.respins}/6 used`,
    `
    <div class="pb-tray">${g.diamonds
      .map(
        (value) => `
      <div class="pb-socket ${value ? 'pb-locked' : ''}" aria-label="${value ? value + ' points' : 'Empty socket'}">${value ? gem(value) : jewel}</div>
    `,
      )
      .join('')}</div>
    <div class="pb-guide">
      <div>Tray <b>${tray} pts</b> &nbsp; · &nbsp; Full tray +100</div>
      <div>New diamonds reset respins to 3.</div>
    </div>
    ${spinButton('Respin')}
  `,
  )
  host.querySelector<HTMLButtonElement>('.pb-spin')!.onclick = () => act({ type: 'respin' })
}

export const lock: Reveal = async (host, before, after, wait) => {
  const sockets = [...host.querySelectorAll('.pb-socket')]
  sockets.forEach((el, i) => {
    if (!before.diamonds[i]) el.classList.add('pb-shimmer')
  })
  let total = 0
  for (let i = 0; i < 9; i++) {
    if (!(await wait(70))) return
    const socket = sockets[i]
    if (!socket) return
    socket.classList.remove('pb-shimmer')
    if (before.diamonds[i] || !after.diamonds[i]) continue
    socket.classList.add('pb-locked', 'pb-arrival')
    socket.innerHTML = gem(after.diamonds[i])
    total += after.diamonds[i]
  }
  const sum = after.diamonds.reduce((a, b) => a + b, 0)
  host.querySelector('.pb-guide b')!.textContent = sum + ' pts'
  host.querySelector('.pb-sub')!.textContent =
    `${after.phase === 'done' ? 0 : after.left} respins left · ${after.respins}/6 used`
  readout(
    host,
    after.phase === 'done'
      ? `${after.diamonds.every(Boolean) ? 'Full tray' : 'Tray'} · ${after.bonus} pts`
      : total
        ? `+${total} locked · Reset to 3`
        : `${after.left} ${after.left === 1 ? 'respin' : 'respins'} left`,
  )
  await wait(780, true)
}
