import {
  boom,
  cash,
  chamber as fill,
  detonator,
  fuseMin,
  hallTiles,
  keg,
  tray,
  tunnels,
} from '../games/dynamite'
import { atTunnels, charges, type Game } from '../rules'
import {
  $,
  $$,
  centre,
  frame,
  plural,
  readout,
  scoreFlag,
  spray,
  tally,
  thump,
  worth,
  type Fx,
  type Mount,
  type Reveal,
} from './common'
import './dynamite.css'

const barrel = (x: number, y: number, k: number) => `<g transform="translate(${x} ${y}) scale(${k})">
  <path d="M-17 -22Q0 -28 17 -22Q24 0 17 22Q0 28 -17 22Q-24 0 -17 -22Z" fill="#a5431c" stroke="#170a0c" stroke-width="4"/>
  <path d="M-7 -25Q-11 0 -7 25M7 -25Q11 0 7 25" stroke="#5f1f10" stroke-width="2.5" fill="none"/>
  <path d="M-20 -13Q0 -19 20 -13L21 -7Q0 -13 -21 -7ZM-21 8Q0 14 21 8L20 14Q0 20 -20 14Z" fill="url(#pb-brass)" stroke="#170a0c" stroke-width="2"/>
  <path d="M0 -6L3 -1 8 -1 4 3 6 8 0 5 -6 8 -4 3 -8 -1 -3 -1Z" fill="#ffe7a1" stroke="#3a120a" stroke-width="1.6"/>
</g>`
const plunger = (x: number, y: number, k: number) => `<g transform="translate(${x} ${y}) scale(${k})">
  <path d="M-4 -30H4V-4H-4Z" fill="url(#pb-steel)" stroke="#170a0c" stroke-width="3"/>
  <path d="M-19 -36H19V-27H-19Z" fill="url(#pb-brass)" stroke="#170a0c" stroke-width="3"/>
  <path d="M-23 -6H23V24H-23Z" fill="url(#pb-ruby)" stroke="#170a0c" stroke-width="4"/>
  <path d="M-23 -6H23V24H-23Z" fill="url(#pb-seal)"/>
  <text y="17" text-anchor="middle" fill="#fff2bf" stroke="#4a0a10" stroke-width="3" paint-order="stroke" font-size="21" font-family="Lilita One" style="text-shadow:none">×${boom}</text>
</g>`
const gem = (x: number, y: number, k: number, color = 'ice') =>
  `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-22 -8L-12 -20H12L22 -8 0 20Z" fill="url(#pb-${color})" stroke="#170a0c" stroke-width="4" stroke-linejoin="round"/><path d="M-22 -8H22M-12 -20L-7 -8 0 20 7 -8 12 -20" stroke="#fff" stroke-opacity=".75" stroke-width="2" fill="none"/></g>`
const stack = (x: number, y: number, k: number) =>
  `<g transform="translate(${x} ${y}) scale(${k})">${[12, 3, -6]
    .map(
      (dy, i) =>
        `<path d="M${-24 + i * 3} ${dy}H${20 + i * 2}V${dy + 10}H${-24 + i * 3}Z" fill="${i % 2 ? '#5fae7c' : '#8bd39a'}" stroke="#170a0c" stroke-width="3"/><path d="M${-5 + i * 2} ${dy}H${5 + i * 2}V${dy + 10}H${-5 + i * 2}Z" fill="#fff0bd" stroke="#170a0c" stroke-width="1.6"/>`,
    )
    .join('')}</g>`

const steel: Record<string, [string, string]> = {
  hall: ['#19343b', '#0d2127'],
  count: ['#1f5138', '#0c2a1e'],
  gems: ['#2c2c74', '#12123f'],
  powder: ['#6b2413', '#330d0a'],
}
function door(n: number, room: string) {
  const [face, deep] = steel[room]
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
    <rect x="6" y="6" width="88" height="68" rx="4" fill="${face}" stroke="#f9c47a" stroke-width="1.25"/>
    <rect x="10" y="10" width="80" height="60" fill="url(#pb-seal)" stroke="#fff" stroke-opacity=".3" stroke-width="1"/>
    <rect x="14" y="14" width="72" height="52" rx="3" fill="${deep}" stroke="#08191d" stroke-width="1.5"/>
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

// What a charge leaves behind: torn steel, broken brick and a scorched floor.
const wreck = `<svg class="pb-wreck" viewBox="0 0 100 80" preserveAspectRatio="none" aria-hidden="true">
  <path d="M4 5H96V75H4Z" fill="#8a4129"/><path d="M4 22H96M4 40H96M4 58H96M27 5V22M62 5V22M14 22V40M48 22V40M82 22V40M27 40V58M66 40V58M14 58V75M48 58V75M82 58V75" stroke="#3a1410" stroke-width="2.4"/>
  <path d="M15 14L30 8 41 15 57 7 70 14 88 11 84 27 92 40 84 52 90 67 71 63 55 72 40 64 20 70 17 52 8 41 18 28Z" fill="#1c0709" stroke="#0a0305" stroke-width="3"/>
  <path d="M22 18L36 16 50 20 66 17 80 20 77 36 82 48 76 60 52 63 27 60 24 44 17 38Z" fill="#5e1f10"/>
  <path d="M10 79L16 64 29 70 38 60 50 72 63 61 72 71 84 63 91 79Z" fill="#7b3a28" stroke="#12060a" stroke-width="2.6"/>
  <path d="M16 64L22 78M38 60L42 77M63 61L60 77M84 63L80 78" stroke="#c9764b" stroke-width="2"/>
  <path d="M3 4L16 10 9 21 3 17ZM97 4L83 9 90 22 97 18Z" fill="url(#pb-steel)" stroke="#12060a" stroke-width="2.4"/></svg>`

const prize = (g: Game, v: number) =>
  v === keg
    ? `<svg viewBox="-34 -34 68 68" aria-hidden="true">${barrel(0, 0, 0.95)}</svg>`
    : v === detonator
      ? `<svg viewBox="-34 -46 68 80" aria-hidden="true">${plunger(0, 0, 1)}</svg>`
      : v
        ? `<b>${worth(g, v)}</b>`
        : ''
const spoken = (g: Game, v: number) =>
  v === keg ? 'powder keg' : v === detonator ? `detonator times ${boom}` : worth(g, v) + ' points'

// A jagged heap along the floor. The hall leaves it behind in every later room.
const rubble = `<svg class="pb-rubble" viewBox="0 0 600 90" preserveAspectRatio="none" aria-hidden="true">
  <path d="M0 90V52L38 34 74 58 112 26 158 50 196 40 238 66 292 58 338 70 380 50 424 62 462 28 512 48 548 22 600 46V90Z" fill="#2c1213" stroke="#0e0508" stroke-width="5"/>
  <path d="M0 90V66L46 50 92 74 128 48 176 72 240 80 330 82 398 68 448 76 486 48 536 66 572 46 600 62V90Z" fill="#7b3a28" stroke="#0e0508" stroke-width="5"/>
  <path d="M46 50L58 78M128 48L142 80M486 48L478 78M572 46L560 74M112 26L104 50M462 28L470 48" stroke="#c9764b" stroke-width="4"/>
  <path d="M20 74L52 64 70 82 30 88ZM410 78L440 68 458 86H414ZM520 80L548 70 566 86H526Z" fill="#46606a" stroke="#0e0508" stroke-width="4"/>
</svg>`

const instruction = (g: Game) =>
  g.tunnel < 0
    ? 'Tap a safe to blow it open'
    : tunnels[g.tunnel].id === 'powder'
      ? 'Light any safe. The fuse runs on.'
      : 'Tap a safe to blow it open'

function promise(g: Game) {
  if (g.tunnel < 0)
    return g.mode === 'wheel'
      ? `Wheel prize · <b>${charges(g)}</b> to blow · Kegs blow their neighbours`
      : 'Powder kegs blow the safes beside them'
  const room = tunnels[g.tunnel]
  if (room.id === 'count') return `Every safe pays ${worth(g, room.tiles[0])} or more`
  if (room.id === 'gems') return `One of six is the detonator · ×${boom} on everything`
  return `Burns ${fuseMin} to 6 safes · Every one pays`
}

function inventory(g: Game) {
  const list = g.tunnel < 0 ? hallTiles : tunnels[g.tunnel].tiles
  const found = g.tunnel < 0 ? g.safes : g.chamber
  return `<div class="pb-inventory" aria-hidden="true">${list
    .map(
      (v) =>
        `<span data-v="${v}" class="${found.includes(v) ? 'pb-picked' : ''}">${v === keg ? 'Keg' : v === detonator ? '×' + boom : worth(g, v)}</span>`,
    )
    .join('')}</div>`
}
const left = (g: Game) => {
  const n = charges(g)
  return g.tunnel >= 0 && tunnels[g.tunnel].id === 'powder'
    ? `${n} ${n === 1 ? 'match' : 'matches'}`
    : plural(n, 'charge')
}

function safes(host: HTMLElement, g: Game) {
  const hall = g.tunnel < 0
  const list = hall ? g.safes : g.chamber
  const room = hall ? 'hall' : tunnels[g.tunnel].id
  frame(
    host,
    'pb-blast ' + room,
    hall ? 'Dynamite' : tunnels[g.tunnel].name,
    `${left(g)} left · ${tally(g.bonus)}`,
    `
    <div class="pb-hidden">${promise(g)}</div>
    <div class="pb-safes ${hall ? '' : 'six'}">${list
      .map(
        (v, i) => `
      <button type="button" aria-label="Safe ${i + 1}${v ? ', ' + spoken(g, v) : ''}" class="pb-safe pb-primary ${v ? 'pb-open' : ''}" ${v ? 'disabled' : ''}>
        ${wreck}<span class="pb-prize">${prize(g, v)}</span><span class="pb-hatch">${door(i + 1, room)}</span>${fuse}
      </button>`,
      )
      .join('')}
    </div>
    ${hall ? '' : rubble}
    ${inventory(g)}
    <div class="pb-instruction">${instruction(g)}</div>
  `,
  )
}
const doorArt = [
  stack(50, 60, 1) + stack(50, 34, 0.72),
  gem(30, 62, 0.7) + gem(70, 62, 0.7, 'ruby') + plunger(50, 42, 0.72),
  barrel(30, 56, 0.72) +
    barrel(70, 56, 0.72) +
    '<path d="M30 34Q40 18 50 30T72 22" stroke="#fff2a0" stroke-width="4" fill="none" stroke-dasharray="6 4"/>',
]
const archway =
  '<path d="M6 126V46Q6 5 50 5T94 46V126Z" fill="#0a0508" stroke="#e2a44e" stroke-width="5"/><path d="M13 126V48Q13 12 50 12T87 48V126Z" class="glow"/><path d="M13 126L26 112H74L87 126Z" fill="#0006"/><path d="M50 12V24M29 18L34 29M71 18L66 29" stroke="#0a0508" stroke-width="3" opacity=".5"/>'
/** The three openings, glimpsed through the dust as the wall comes down. */
const arches = `<div class="pb-arches" aria-hidden="true">${tunnels.map((t) => `<svg class="${t.id}" viewBox="0 0 100 126">${archway}</svg>`).join('')}</div>`
const signs = (g: Game) => [
  [
    'Steady',
    `Open ${tunnels[0].charges} of 6`,
    `${worth(g, tunnels[0].tiles[0])} to ${worth(g, tunnels[0].tiles.at(-1)!)} each`,
  ],
  [
    'Wild',
    `Open ${tunnels[1].charges} of 6`,
    `${worth(g, tunnels[1].tiles[0])} to ${worth(g, Math.max(...tunnels[1].tiles))}, or a detonator: <b>×${boom}</b> all`,
  ],
  [
    'Chain',
    'Light one',
    `${fuseMin} to 6 blow, ${worth(g, tunnels[2].tiles[0])} to ${worth(g, tunnels[2].tiles.at(-1)!)} each`,
  ],
]
function crossroads(host: HTMLElement, g: Game) {
  const sign = signs(g)
  frame(
    host,
    'pb-blast pb-tunnels',
    'The Wall Is Down',
    `Choose one room · ${tally(g.bonus)}`,
    `<div class="pb-doorways">${tunnels
      .map(
        (t, i) => `<button type="button" class="pb-doorway pb-primary ${t.id}">
        <svg viewBox="0 0 100 126" aria-hidden="true">${archway}<g transform="translate(0 34)">${doorArt[i]}</g></svg>
        <em>${sign[i][0]}</em><strong>${t.name}</strong><span>${sign[i][1]}</span><small>${sign[i][2]}</small>
      </button>`,
      )
      .join('')}</div>${rubble}`,
  )
}

export const dynamite: Mount = (el, g, act) => {
  if (atTunnels(g)) crossroads(el, g)
  else safes(el, g)
  $$<HTMLButtonElement>(el, '.pb-safe').forEach((btn, index) => {
    btn.onclick = () => act({ type: 'pick', index })
  })
  $$<HTMLButtonElement>(el, '.pb-doorway').forEach((btn, room) => {
    btn.onclick = () => act({ type: 'tunnel', room })
  })
}

function explode(el: HTMLElement, g: Game, fx: Fx, index: number, value: number, big: boolean) {
  const btn = $$(el, '.pb-safe')[index]
  if (!btn) return
  const [x, y] = centre(el, btn)
  fx.sound('boom')
  btn.classList.add('pb-open', 'pb-bang')
  $(btn, '.pb-prize')!.innerHTML = prize(g, value)
  $(el, `.pb-inventory [data-v="${value}"]`)?.classList.add('pb-picked')
  spray(el, x, y, 'rock', big ? 12 : 8, big ? 34 : 24)
  spray(el, x, y, 'smoke', 4, 14)
  thump(el, big ? 2 : 1.1)
}

const walk: Reveal = async (el, _before, after, fx) => {
  const doors = $$(el, '.pb-doorway')
  fx.sound('open')
  doors.forEach((d, i) => d.classList.add(i === after.tunnel ? 'chosen' : 'passed'))
  $(el, '.pb-machine')!.style.setProperty('--at', `${[18, 50, 82][after.tunnel]}% 45%`)
  $(el, '.pb-machine')!.classList.add('pb-walk')
  await fx.wait(620)
}

export const blast: Reveal = async (el, before, after, fx) => {
  if (after.tunnel !== before.tunnel) return walk(el, before, after, fx)
  const hall = before.tunnel < 0
  const was = hall ? before.safes : before.chamber
  const now = hall ? after.safes : after.chamber
  const index = after.picks.at(-1)!
  const powder = !hall && tunnels[before.tunnel].id === 'powder'
  const tiles = hall ? tray(after.seed, after.mode!) : fill(after.seed, before.tunnel)
  // The chosen safe first, then the rest in the order the rules blew them.
  const loop = [0, 1, 2, 5, 4, 3]
  const start = loop.indexOf(index)
  const others = powder
    ? loop.map((_, i) => loop[(start + i) % 6]).slice(1)
    : tiles.map((_, i) => i).filter((i) => i !== index)
  const chain = [index, ...others.filter((i) => now[i] && !was[i])]
  const buttons = $$(el, '.pb-safe')
  const line = $(el, '.pb-instruction')
  const count = $(el, '.pb-tally')
  let points = before.bonus

  fx.sound('fuse')
  buttons[index]?.classList.add('pb-primed')
  if (!(await fx.wait(520))) return
  for (const [n, i] of chain.entries()) {
    if (n) {
      if (powder) {
        buttons[i]?.classList.add('pb-primed')
        fx.sound('fuse')
      }
      // The last burning yard gets a longer beat because it is the last one.
      if (!(await fx.wait(powder ? 430 : n === 1 ? 420 : 210))) return
    }
    const value = now[i]
    explode(el, before, fx, i, value, value <= detonator)
    const [x, y] = centre(el, buttons[i])
    if (value === detonator) {
      if (line) line.textContent = `Detonator! Everything ×${boom}`
      if (!(await fx.wait(340))) return
      fx.sound('win')
      scoreFlag(el, 50, 48, `×${boom}`, 'hot')
      spray(el, 50, 48, 'gold', 18, 48)
      if (!(await fx.count(count, points, after.bonus, 900))) return
      points = after.bonus
    } else if (value === keg) {
      if (line) line.textContent = 'Powder keg! It takes the neighbours'
      spray(el, x, y, 'spark', 8, 26)
    } else {
      const factor = !hall && before.chamber.includes(detonator) ? boom : 1
      const paid = worth(before, value * factor)
      scoreFlag(el, x, y - 6, `+${paid}`)
      if (line)
        line.textContent =
          factor > 1
            ? `${worth(before, value)} ×${boom} in the bag`
            : powder
              ? n
                ? `${n + 1} safes and counting`
                : 'The fuse runs on'
              : `+${paid} in the bag`
      if (!(await fx.count(count, points, points + paid, n ? 200 : 320))) return
      points += paid
    }
  }
  $(el, '.pb-sub')!.innerHTML = `${left(after)} left · ${tally(after.bonus)}`
  if (atTunnels(after)) {
    if (!(await fx.hold(520))) return
    // Every charge is spent. The wall between the hall and the rooms gives way.
    fx.sound('boom')
    $(el, '.pb-machine')!.classList.add('pb-collapse')
    $(el, '.pb-safes')!.insertAdjacentHTML('beforebegin', arches + rubble)
    for (const x of [22, 50, 78]) spray(el, x, 52, 'rock', 9, 40)
    spray(el, 50, 60, 'smoke', 12, 46)
    thump(el, 2.6)
    if (line) line.textContent = 'The wall gives way!'
    await fx.hold(760)
    return
  }
  if (after.phase === 'done') {
    if (after.bonus >= 800) {
      fx.sound('fanfare')
      spray(el, 50, 45, 'gold', 16, 46)
    }
    readout(el, powder ? `${chain.length} safes blown · ${after.bonus} pts` : `Haul · ${after.bonus} pts`)
    await fx.hold(1150)
  } else await fx.hold(cash([now[index]]) ? 420 : 620)
}
