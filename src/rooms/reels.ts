import { token, tokenNames } from './art'
import { chain, freeSpins, lamps as light, lampsPerSpin, maxExtra, pays } from '../games/reels'
import type { Cascade } from '../games/reels'
import {
  $,
  $$,
  act as card,
  centre,
  frame,
  plural,
  readout,
  scoreFlag,
  spinButton,
  spray,
  tally,
  thump,
  worth,
  type Fx,
  type Mount,
  type Reveal,
} from './common'
import './reels.css'

const teaser = ['MSBSM', 'SBMSB', 'BMSBM'].map((row) => [...row])
const cell = (key: string) => `<span class="pb-cell">${token(key)}</span>`
const column = (rows: string[][], c: number) => rows.map((row) => cell(row[c]!)).join('')

function status(mode: string | null, spins: number, extra: number, points: number) {
  if (mode === 'motherlode') return `Act I of III · ${tally(points)}`
  if (mode === 'wheel') return `One free spin · ${tally(points)}`
  return `${plural(Math.max(0, freeSpins + extra - spins), 'free spin')} left · ${tally(points)}`
}

function ladder(step: number, lit: number, extra: number, normal: boolean) {
  const steps = chain
    .map((n, i) => `<i class="${i === step ? 'on' : i < step ? 'past' : ''}">×${n}</i>`)
    .join('')
  const lamps = Array.from(
    { length: lampsPerSpin },
    (_, i) => `<em class="${i < lit ? 'lit' : ''}"></em>`,
  ).join('')
  const maxed = extra === maxExtra
  return `<div class="pb-chain"><span class="pb-steps" aria-label="Cascade multiplier">${steps}</span>${
    normal
      ? `<span class="pb-lamps" aria-label="${maxed ? 'Both extra spins earned' : `${lit} of ${lampsPerSpin} cascades to an extra spin`}">${maxed ? '' : lamps}<b>${maxed ? '+2 spins won' : '+1 spin'}</b></span>`
      : ''
  }</div>`
}

export const reels: Mount = (host, g, act) => {
  const normal = g.mode === 'reels'
  const gold = g.mode === 'motherlode'
  const canHold = normal && g.spins > 0 && g.spins < freeSpins + g.extra
  const rows = g.reels.length ? g.reels : teaser.map((r) => r.map((v, i) => (gold && i === 2 ? 'G' : v)))
  frame(
    host,
    'pb-casino' + (gold ? ' pb-gilded' : ''),
    gold ? 'The Motherlode' : 'The Vault Reels',
    status(g.mode, g.spins, g.extra, g.bonus),
    `
    ${ladder(-1, g.lamps, g.extra, normal)}
    <div class="pb-reels">
      ${[0, 1, 2, 3, 4]
        .map(
          (
            c,
          ) => `<button class="pb-reel" type="button" aria-label="${canHold ? 'Hold r' : 'R'}eel ${c + 1}, ${rows.map((row) => tokenNames[row[c]!]).join(', ')}" ${canHold ? 'aria-pressed="false"' : 'disabled'}>
        <span class="pb-reel-mask"><span class="pb-strip">${column(rows, c)}</span></span>
        <span class="pb-latch">${canHold ? 'Hold' : gold && c === 2 ? 'Gold' : '◆'}</span>
      </button>`,
        )
        .join('')}
    </div>
    <div class="pb-guide">
      <div>From either end &nbsp;<b>3</b> pays ${worth(g, pays[3])} &nbsp;<b>4</b> pays ${worth(g, pays[4])} &nbsp;<b>5</b> pays ${worth(g, pays[5])}</div>
      <div>${
        canHold
          ? 'Tap a reel to hold it just as it stands.'
          : gold
            ? 'Gold matches anything and never clears.'
            : 'Wild doubles its run. Centre wilds fill the reel.'
      }</div>
    </div>
    ${spinButton('Spin')}
    ${gold && !g.spins ? card('I', 'The Wild Spin') : ''}
  `,
  )
  let hold = -1
  const buttons = $$<HTMLButtonElement>(host, '.pb-reel')
  buttons.forEach(
    (btn, i) =>
      (btn.onclick = () => {
        hold = hold === i ? -1 : i
        buttons.forEach((b, j) => {
          b.setAttribute('aria-pressed', String(j === hold))
          $(b, '.pb-latch')!.textContent = j === hold ? 'Held' : 'Hold'
        })
      }),
  )
  $<HTMLButtonElement>(host, '.pb-spin')!.onclick = () =>
    act(hold < 0 ? { type: 'spin' } : { type: 'spin', hold })
}

/** Where each cell of the new column came from: a row above it, or the chute. */
function drops(last: Cascade, c: number, sticky: boolean) {
  if (sticky) return [0, 0, 0]
  const kept = [0, 1, 2].filter((r) => !last.wins[r].includes(c))
  const missing = 3 - kept.length
  return [0, 1, 2].map((r) => (r < missing ? missing : r - kept[r - missing]))
}

export const spin: Reveal = async (host, before, after, fx) => {
  const last = after.actions.at(-1)
  const hold = last?.type === 'spin' ? (last.hold ?? -1) : -1
  const gold = before.mode === 'motherlode'
  const buttons = $$(host, '.pb-reel')
  const strips = $$(host, '.pb-strip')
  const first = after.stages[0]
  fx.sound('spin')
  strips.forEach((strip, c) => {
    if (c === hold) {
      // A replay enters this scene without the player's prior button press.
      buttons[c].setAttribute('aria-pressed', 'true')
      $(buttons[c], '.pb-latch')!.textContent = 'Held'
      return
    }
    if (gold && c === 2) return
    if (fx.reduced) return void (strip.innerHTML = column(first.landed, c))
    // Translate two complete strips past the mask, then settle on the real stop.
    strip.insertAdjacentHTML('afterbegin', column(first.landed, c) + column(teaser, (c + 1) % 5))
    strip.style.animationDuration = `${520 + c * 150}ms`
    strip.classList.add('pb-rolling')
  })
  for (let c = 0; c < 5; c++) {
    if (!(await fx.wait(c ? 150 : 470))) return
    if (c !== hold && !(gold && c === 2)) fx.sound('stop')
  }
  if (!(await fx.wait(110))) return
  strips.forEach((strip, c) => {
    strip.classList.remove('pb-rolling')
    strip.innerHTML = column(first.landed, c)
  })

  const box = $(host, '.pb-reels')!
  let points = before.bonus,
    lit = before.lamps,
    extra = before.extra
  for (const [level, stage] of after.stages.entries()) {
    if (level) {
      const previous = after.stages[level - 1]
      strips.forEach((strip, c) => {
        const from = drops(previous, c, gold && c === 2)
        strip.innerHTML = column(stage.landed, c)
        ;[...strip.children].forEach((el, r) => {
          if (!from[r]) return
          ;(el as HTMLElement).style.setProperty('--fall', `${-100 * from[r]}%`)
          ;(el as HTMLElement).style.animationDelay = `${c * 28}ms`
          el.classList.add('pb-tumble')
        })
      })
      fx.sound('cascade')
      if (before.mode === 'reels' && extra < maxExtra) {
        const next = light(lit, extra, 1)
        const lamps = $$(host, '.pb-lamps em')
        lamps[lit]?.classList.add('lit', 'new')
        if (next.extra > extra) {
          fx.sound('ring')
          $(host, '.pb-lamps')?.classList.add('won')
          scoreFlag(host, 74, 21, '+1 free spin!', 'big')
        }
        lit = next.lamps
        extra = next.extra
        if (!(await fx.wait(level && next.lamps ? 420 : 640))) return
        if (!lit) {
          $(host, '.pb-lamps')?.classList.remove('won')
          lamps.forEach((el) => el.classList.remove('lit', 'new'))
        }
      } else if (!(await fx.wait(420))) return
    }
    if (stage.wilds.length) {
      fx.sound('wild')
      stage.wilds.forEach((c) => {
        strips[c].innerHTML = column(stage.grid, c)
        strips[c].classList.add('pb-stretch')
        const [x, y] = centre(host, strips[c])
        spray(host, x, y, 'spark', 7, 14)
      })
      const sub = $(host, '.pb-sub')
      if (sub) sub.innerHTML = 'Wild fills the reel!'
      if (!(await fx.wait(560))) return
      strips.forEach((strip) => strip.classList.remove('pb-stretch'))
    }
    const paid = worth(
      before,
      stage.lines.reduce((a, b) => a + b, 0),
    )
    if (!paid) break
    $(host, '.pb-chain')!.outerHTML = ladder(level, lit, extra, before.mode === 'reels')
    $(host, '.pb-sub')!.innerHTML = status(before.mode, after.spins, extra, points)
    stage.lines.forEach((amount, r) => {
      if (!amount) return
      stage.wins[r].forEach((c, i) => {
        const el = strips[c].children[r] as HTMLElement | undefined
        el?.classList.add('pb-line')
        el?.style.setProperty('--i', String(i))
      })
      const [, y] = centre(host, strips[0].children[r] ?? box)
      scoreFlag(host, 50, y, `+${worth(before, amount)}`, level ? 'hot' : '')
    })
    fx.sound('win')
    if (level > 1) thump(host, level * 0.6)
    if (!(await fx.count($(host, '.pb-tally'), points, points + paid, 460))) return
    points += paid
    if (!(await fx.wait(260))) return
    if (level === after.stages.length - 1) break
    // Clear the winners, then let the next step fall into the holes.
    stage.wins.forEach((cols, r) =>
      cols.forEach((c) => {
        if (gold && c === 2) return
        strips[c].children[r]?.classList.add('pb-pop')
      }),
    )
    if (!(await fx.wait(210))) return
  }
  const value = after.bonus - before.bonus
  $(host, '.pb-sub')!.innerHTML = status(before.mode, after.spins, after.extra, after.bonus)
  if (value >= 300) {
    fx.sound('fanfare')
    spray(host, 50, 48, 'gold', 16, 46)
  }
  const cascades = after.stages.length - 1
  readout(host, value ? `+${value} pts${cascades > 1 ? ` · ${cascades} cascades` : ''}` : 'No line this time')
  await finish(fx, value)
}
const finish = (fx: Fx, value: number) => fx.hold(value ? 1050 : 620)
