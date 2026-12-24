import { token, tokenNames } from './art'
import { payline } from '../games/reels'
import { frame, spinButton, readout, type Mount, type Reveal } from './common'
import './reels.css'

const teaser = ['MSBSM', 'SBMSB', 'BMSBM'].map((row) => [...row])
function column(rows: string[][], c: number) {
  return rows.map((row) => `<span class="pb-cell">${token(row[c]!)}</span>`).join('')
}

function status(spins: number, extra: boolean, points: number) {
  const count = 3 + Number(extra) - spins
  return `${count} free spin${count === 1 ? '' : 's'} left · ${points} pts`
}

export const reels: Mount = (host, g, act) => {
  const normal = g.mode === 'reels'
  const gold = g.mode === 'motherlode'
  const canHold = normal && g.spins > 0
  const rows = g.reels.length ? g.reels : teaser.map((r) => r.map((v, i) => (gold && i === 2 ? 'W' : v)))
  const title = gold ? 'The Motherlode' : 'The Vault Reels'
  const sub = gold
    ? 'Gold rush · Middle reel wild'
    : normal
      ? status(g.spins, g.extra, g.bonus)
      : 'Wheel prize · One free spin'
  frame(
    host,
    'pb-casino' + (gold ? ' pb-gilded' : ''),
    title,
    sub,
    `
    <div class="pb-reels">
      ${[0, 1, 2, 3, 4]
        .map(
          (
            c,
          ) => `<button class="pb-reel" type="button" aria-label="${canHold ? 'Hold r' : 'R'}eel ${c + 1}, ${rows.map((row) => tokenNames[row[c]!]).join(', ')}" aria-pressed="false" ${canHold ? '' : 'disabled'}>
        <span class="pb-reel-mask"><span class="pb-strip">${column(rows, c)}</span></span>
        <span class="pb-latch">${canHold ? 'Hold' : gold && c === 2 ? 'Wild' : '◆'}</span>
      </button>`,
        )
        .join('')}
    </div>
    <div class="pb-guide">
      <div>From left &nbsp; <b>3→</b>60 &nbsp; <b>4→</b>100 &nbsp; <b>5→</b>160 &nbsp; · &nbsp; Wild ×2</div>
      <div>${canHold ? 'Tap one reel to hold it for a spin.' : normal ? 'Match five to earn an extra spin.' : gold ? 'Spin, gild a cup, then launch three balls.' : 'One spin. Keep all line awards.'}</div>
    </div>
    ${spinButton('Spin')}
  `,
  )
  let hold = -1
  const buttons = [...host.querySelectorAll<HTMLButtonElement>('.pb-reel')]
  buttons.forEach(
    (btn, i) =>
      (btn.onclick = () => {
        hold = hold === i ? -1 : i
        buttons.forEach((b, j) => {
          b.setAttribute('aria-pressed', String(j === hold))
          b.querySelector('.pb-latch')!.textContent = j === hold ? 'Held' : 'Hold'
        })
      }),
  )
  host.querySelector<HTMLButtonElement>('.pb-spin')!.onclick = () =>
    act(hold < 0 ? { type: 'spin' } : { type: 'spin', hold })
}

export const spin: Reveal = async (host, before, after, wait) => {
  const last = after.actions.at(-1)
  const hold = last?.type === 'spin' ? last.hold : -1
  const rolls = [...host.querySelectorAll<HTMLElement>('.pb-strip')]
  rolls.forEach((roll, c) => {
    if (c === hold) {
      // A replay enters this scene without the player's prior button press.
      roll.closest('.pb-reel')!.setAttribute('aria-pressed', 'true')
      roll.closest('.pb-reel')!.querySelector('.pb-latch')!.textContent = 'Held'
      return
    }
    if (before.mode === 'motherlode' && c === 2) return
    // Translate two complete strips past the mask, then settle on the actual stop.
    roll.insertAdjacentHTML('afterbegin', column(after.reels, c) + column(teaser, (c + 1) % 5))
    roll.style.animationDuration = `${455 + c * 117}ms`
    roll.classList.add('pb-rolling')
  })
  if (!(await wait(943))) return
  after.lines.forEach((amount, r) => {
    if (!amount) return
    const max = payline(after.reels[r]).length
    rolls.slice(0, max).forEach((roll) => roll.children[r]?.classList.add('pb-line'))
  })
  if (after.mode === 'reels')
    host.querySelector('.pb-sub')!.textContent = status(after.spins, after.extra, after.bonus)
  const value = after.lines.reduce((a, b) => a + b, 0)
  readout(
    host,
    value ? `+${value} pts${after.extra && !before.extra ? ' · Extra spin!' : ''}` : 'No matching line',
  )
  await wait(value ? 980 : 610, true)
}
