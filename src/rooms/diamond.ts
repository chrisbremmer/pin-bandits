import { jewel } from './art'
import * as d from '../games/diamond'
import type { Game } from '../rules'
import {
  $,
  $$,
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
import './diamond.css'

const collector = `<svg viewBox="0 0 110 86" aria-hidden="true">
  <path d="M55 2L70 12 90 8 94 27 108 40 96 54 92 74 71 73 55 85 39 73 18 74 14 54 2 40 16 27 20 8 40 12Z" fill="url(#pb-ruby)" stroke="#3d0616" stroke-width="6" stroke-linejoin="round"/>
  <path d="M55 14L88 28 84 58 55 73 26 58 22 28Z" fill="url(#pb-gold)" stroke="#5e1408" stroke-width="3" stroke-linejoin="round"/>
  <path d="M55 14V73M22 28L84 58M88 28L26 58" stroke="#fff3b4" stroke-width="2"/>
  <path d="M55 14L88 28 55 43 22 28Z" fill="#fff" opacity=".45"/>
</svg>`
const gem = (g: Game, value: number, sweeper: boolean) => {
  const points = worth(g, value)
  return `${sweeper ? collector : jewel}<b class="d${String(points).length}">${points}</b>`
}

const icons: Record<string, string> = {
  wings:
    '<path d="M4 8H22V40H4ZM42 8H60V40H42Z" fill="url(#pb-brass)" stroke="#170a0c" stroke-width="3"/><path d="M25 12H39V36H25Z" fill="url(#pb-ice)" stroke="#170a0c" stroke-width="3"/><path d="M17 24L9 17V31ZM47 24L55 17V31Z" fill="#7c1512" stroke="#170a0c" stroke-width="2"/>',
  cut: '<path d="M6 20L16 6H40L50 20 28 44Z" fill="url(#pb-ice)" stroke="#170a0c" stroke-width="3.5" stroke-linejoin="round"/><path d="M6 20H50M16 6L21 20 28 44 35 20 40 6" stroke="#fff" stroke-width="2" fill="none"/><path d="M52 24V40M44 32H60" stroke="#170a0c" stroke-width="10"/><path d="M52 24V40M44 32H60" stroke="#ffd64a" stroke-width="5"/>',
  loupe:
    '<path d="M36 30L58 46" stroke="#170a0c" stroke-width="13" stroke-linecap="round"/><path d="M37 31L57 45" stroke="url(#pb-brass)" stroke-width="7" stroke-linecap="round"/><circle cx="25" cy="22" r="18" fill="#bdf5ff" stroke="#170a0c" stroke-width="4"/><circle cx="25" cy="22" r="15" fill="none" stroke="url(#pb-brass)" stroke-width="4"/><path d="M16 20L20 14H30L34 20 25 31Z" fill="url(#pb-ice)" stroke="#170a0c" stroke-width="2"/>',
  magpie:
    '<path d="M4 26Q16 6 36 10L50 4 46 14 60 18 48 23Q44 38 24 40L4 46 12 34Z" fill="#1a1b2c" stroke="#ffe5a4" stroke-width="2.5" stroke-linejoin="round"/><path d="M14 30Q24 22 36 26 30 36 20 36Z" fill="#fff"/><circle cx="43" cy="14" r="2.6" fill="#ffd64a"/><path d="M52 24L58 24 62 30 55 38 48 30Z" fill="url(#pb-ice)" stroke="#170a0c" stroke-width="2.4"/>',
}
const icon = (id: string) => `<svg viewBox="0 0 64 50" aria-hidden="true">${icons[id]}</svg>`

const shutter = (
  side: string,
) => `<div class="pb-shutter ${side}" aria-hidden="true"><svg viewBox="0 0 60 180" preserveAspectRatio="none">
  <rect x="1.5" y="1.5" width="57" height="177" rx="6" fill="url(#pb-steel)" stroke="#07101c" stroke-width="3"/>
  <path d="M2 30H58M2 60H58M2 90H58M2 120H58M2 150H58" stroke="#16262f" stroke-width="3"/>
  <path d="M2 33H58M2 63H58M2 93H58M2 123H58M2 153H58" stroke="#d9efee" stroke-width="1.4"/>
  <rect x="1.5" y="1.5" width="57" height="177" fill="url(#pb-seal)"/>
  <circle cx="30" cy="90" r="17" fill="url(#pb-brass)" stroke="#170a0c" stroke-width="3"/>
  <path d="M30 80A6 6 0 0 1 33 91L36 101H24L27 91A6 6 0 0 1 30 80Z" fill="#170a0c"/>
</svg></div>`

const status = (g: Game) => {
  const left = Math.min(g.tray.left, d.maxRespins - g.tray.respins)
  return `<span class="pb-pips">${Array.from({ length: d.lives }, (_, i) => `<i class="${i < left ? 'lit' : ''}"></i>`).join('')}</span> ${plural(left, 'respin')} · ${tally(haul(g))}`
}
const haul = (g: Game) => (g.phase === 'done' ? g.bonus : worth(g, d.worth(g.tray)))

function hint(g: Game) {
  const t = g.tray
  const at = d.milestones[t.tools.length]
  const owned = t.tools.map((n) => `<i>${icon(d.tools[n].id)}</i>`).join('')
  return `<div>${owned}<b>1 in ${d.chance(t)}</b> per socket · <b>${d.maxRespins - t.respins}</b> of ${d.maxRespins} spins left</div>
    <div>${
      g.phase === 'done'
        ? 'That was the last spin.'
        : t.magpie
          ? 'The magpie is watching the next diamond.'
          : at
            ? `Next upgrade at <b>${at}</b> diamonds`
            : 'A new diamond resets you to 3.'
    } · Full <b>+${worth(g, d.fullBonus[Number(d.has(t, 'wings'))])}</b></div>`
}

export const diamond: Mount = (host, g, act) => {
  const t = g.tray
  const choosing = g.offer.length > 0
  frame(
    host,
    'pb-lock' + (choosing ? ' choosing' : ''),
    choosing ? 'Pick an Upgrade' : 'Diamond Lock',
    status(g),
    `
    <div class="pb-tray ${d.has(t, 'wings') ? 'wide' : ''}">${t.diamonds
      .map((value, i) => {
        const label = !d.usable(t, i) ? 'Bolted socket' : value ? worth(g, value) + ' points' : 'Empty socket'
        return `<div class="pb-socket ${d.wing(i) ? 'wing' : ''} ${value ? 'pb-locked' : ''} ${t.sweepers.includes(i) ? 'sweeper' : ''}" role="img" aria-label="${label}">${value ? gem(g, value, t.sweepers.includes(i)) : jewel}</div>`
      })
      .join('')}${shutter('left')}${shutter('right')}</div>
    ${
      choosing
        ? `<div class="pb-tools">${g.offer
            .map((n) => {
              const tool = d.tools[n]
              return `<button type="button" class="pb-tool pb-primary" data-tool="${n}">${icon(tool.id)}<span><strong>${tool.name}</strong>${tool.text.replace('+' + d.cutBonus, '+' + worth(g, d.cutBonus))}</span></button>`
            })
            .join('')}</div>`
        : `<div class="pb-guide">${hint(g)}</div>${spinButton('Respin')}`
    }
  `,
  )
  const button = $<HTMLButtonElement>(host, '.pb-spin')
  if (button) button.onclick = () => act({ type: 'respin' })
  $$<HTMLButtonElement>(host, '.pb-tool').forEach((el) => {
    el.onclick = () => act({ type: 'upgrade', tool: Number(el.dataset.tool) })
  })
}

async function fit(host: HTMLElement, after: Game, fx: Fx) {
  const tool = after.tray.tools.at(-1)!
  const { id } = d.tools[tool]
  $$(host, '.pb-tool').forEach((el) => el.classList.add(Number(el.dataset.tool) === tool ? 'taken' : 'left'))
  fx.sound('upgrade')
  if (!(await fx.wait(380))) return
  $(host, '.pb-machine')!.classList.remove('choosing')
  $(host, '.pb-title strong')!.textContent = 'Diamond Lock'
  $(host, '.pb-tools')?.remove()
  if (!(await fx.wait(320))) return
  const sockets = $$(host, '.pb-socket')
  if (id === 'wings') {
    fx.sound('expand')
    $(host, '.pb-tray')!.classList.add('wide')
    thump(host, 1.4)
    for (const x of [10, 90]) spray(host, x, 42, 'spark', 6, 18)
    readout(host, 'Six more sockets')
    await fx.hold(1000)
  } else if (id === 'cut') {
    for (const [i, value] of after.tray.diamonds.entries()) {
      if (!value) continue
      sockets[i].innerHTML = gem(after, value, after.tray.sweepers.includes(i))
      sockets[i].classList.add('pb-arrival')
      const [x, y] = centre(host, sockets[i])
      scoreFlag(host, x, y, '+' + worth(after, d.cutBonus))
      spray(host, x, y, 'ice', 4, 12)
      fx.sound('lock')
      if (!(await fx.wait(120))) return
    }
    $(host, '.pb-tally')!.textContent = String(haul(after))
    readout(host, `Every diamond +${worth(after, d.cutBonus)}`)
    await fx.hold(850)
  } else {
    sockets.forEach((el, i) => {
      if (!after.tray.diamonds[i] && d.usable(after.tray, i))
        el.classList.add(id === 'loupe' ? 'glow' : 'watch')
    })
    readout(host, id === 'loupe' ? `Sockets now fill 1 in ${d.loupeOdds}` : 'Next diamond sweeps the tray')
    await fx.hold(1000)
  }
}

/** Copies fly from each diamond into the collector. The originals stay put. */
function sweep(host: HTMLElement, sockets: HTMLElement[], from: number[], to: number) {
  const [tx, ty] = centre(host, sockets[to])
  const machine = $(host, '.pb-machine')!
  if (machine.classList.contains('pb-reduced') || !machine.animate) return
  from.forEach((i, n) => {
    const [x, y] = centre(host, sockets[i])
    const mote = document.createElement('i')
    mote.className = 'pb-mote'
    mote.innerHTML = jewel
    machine.append(mote)
    const flight = mote.animate(
      [
        { left: x + '%', top: y + '%', transform: 'scale(1)', opacity: 1 },
        { left: (x + tx) / 2 + '%', top: (y + ty) / 2 - 7 + '%', transform: 'scale(1.25)', opacity: 1 },
        { left: tx + '%', top: ty + '%', transform: 'scale(.35)', opacity: 0.8 },
      ],
      { duration: 430, delay: n * 70, easing: 'ease-in', fill: 'both' },
    )
    flight.onfinish = flight.oncancel = () => mote.remove()
  })
}

export const lock: Reveal = async (host, before, after, fx) => {
  if (after.actions.at(-1)?.type === 'upgrade') return fit(host, after, fx)
  const { landed } = d.respin(before.seed, before.tray)
  const sockets = $$(host, '.pb-socket')
  const diamonds = [...before.tray.diamonds]
  let total = d.worth(before.tray)
  const line = $(host, '.pb-tally')
  fx.sound('spin')
  sockets.forEach((el, i) => {
    if (!diamonds[i] && d.usable(before.tray, i)) el.classList.add('pb-shimmer')
  })
  if (!(await fx.wait(430))) return
  // Columns stop left to right whether or not anything landed in them.
  for (let c = 0; c < 5; c++) {
    let hit = false
    for (const i of [c, c + 5, c + 10]) {
      sockets[i].classList.remove('pb-shimmer')
      const l = landed.find((n) => n.index === i)
      if (!l) continue
      hit = true
      diamonds[i] = l.value
      total += l.value
      sockets[i].innerHTML = gem(before, l.value, l.sweep > 0)
      sockets[i].classList.add('pb-locked', 'pb-arrival')
      sockets[i].classList.toggle('sweeper', l.sweep > 0)
      const [x, y] = centre(host, sockets[i])
      spray(host, x, y, 'ice', 6, 14)
    }
    if (hit) {
      fx.sound('lock')
      thump(host, 0.7)
      if (line) line.textContent = String(worth(before, total))
    } else if (c > 0 && c < 4) fx.sound('tick')
    if (!(await fx.wait(hit ? 290 : 130))) return
  }
  for (const l of landed) {
    if (!l.sweep) continue
    readout(host, 'Collector! It copies the whole tray')
    if (!(await fx.wait(420))) return
    fx.sound('ring')
    const others = diamonds.flatMap((n, i) => (n && i !== l.index ? [i] : []))
    sweep(host, sockets, others, l.index)
    if (!(await fx.wait(420 + others.length * 70))) return
    diamonds[l.index] += l.sweep
    const label = $(sockets[l.index], 'b')
    if (label) label.className = 'd' + String(worth(before, diamonds[l.index])).length
    fx.sound('win')
    sockets[l.index].classList.remove('pb-arrival')
    const [x, y] = centre(host, sockets[l.index])
    scoreFlag(host, x, y - 5, '+' + worth(before, l.sweep), 'hot')
    spray(host, x, y, 'gold', 10, 24)
    if (!(await fx.count(label, worth(before, l.value), worth(before, diamonds[l.index]), 520))) return
    total += l.sweep
    if (line) line.textContent = String(worth(before, total))
    readout(host, '')
  }
  const done = after.phase === 'done'
  const full = d.isFull(after.tray)
  if (full) {
    fx.sound('fanfare')
    readout(host, `Full tray! +${worth(after, d.fullBonus[Number(d.has(after.tray, 'wings'))])}`)
    sockets.forEach((el, i) => {
      el.style.setProperty('--i', String(i))
      el.classList.add('pb-wave')
    })
    if (!fx.plain) spray(host, 50, 42, 'ice', 20, 50)
    if (!(await fx.count(line, worth(before, total), after.bonus, 900))) return
    if (!(await fx.wait(420))) return
  }
  $(host, '.pb-sub')!.innerHTML = status(after)
  const guide = $(host, '.pb-guide')
  if (guide) guide.innerHTML = hint(after)
  if (done) {
    if (!full && after.bonus >= 800) {
      fx.sound('fanfare')
      if (!fx.plain) spray(host, 50, 42, 'ice', 16, 46)
    }
    readout(host, `${full ? 'Full tray' : plural(d.count(after.tray), 'diamond')} · ${after.bonus} pts`)
    await fx.hold(1150)
    return
  }
  readout(
    host,
    after.offer.length
      ? 'Upgrade earned!'
      : landed.length
        ? `${plural(landed.length, 'diamond')} locked · Back to ${d.lives}`
        : `No diamond · ${after.tray.left} left`,
  )
  if (after.offer.length) fx.sound('upgrade')
  await fx.hold(landed.length ? 820 : 620)
}
