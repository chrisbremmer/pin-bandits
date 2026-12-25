import {
  districts,
  drive,
  escapePay,
  forks,
  riskOf,
  startGap,
  traffic,
  type Chase,
  type Road,
} from '../games/chase'
import type { Game } from '../rules'
import { paint, type Scene } from './road'
import {
  $,
  $$,
  frame,
  readout,
  scoreFlag,
  spray,
  tally,
  thump,
  worth,
  type Mount,
  type Reveal,
} from './common'
import './chase.css'

const scenes = new WeakMap<HTMLCanvasElement, Scene>()

const kind = { cruise: 'Easy', squeeze: 'Tight', stunt: 'Stunt' }
const odds = (road: Road, turbo: boolean) =>
  turbo && road.risk ? 'Turbo: safe' : road.risk ? `1 in ${riskOf / road.risk} crash` : 'Safe'
const place = (i: number) => (i < 0 ? 'Home straight' : 'To ' + districts[i].name)

const status = (g: Game, fork: number) =>
  `${fork < forks ? `Fork ${fork + 1} of ${forks}` : 'Getaway'} · ${tally(g.bonus)}`
/** The lead is paid at the end, so what it would pay stands beside it all the way. */
const gauges = (g: Game, turbo: boolean, gap: number) =>
  `<span class="pb-turbo ${turbo ? 'full' : ''}">${turbo ? 'Turbo ready' : 'No turbo'}</span><span class="pb-gap ${gap < 2 ? 'close' : ''}">Lead ${Array.from({ length: Math.max(gap, 2) }, (_, i) => `<i class="${i < gap ? 'lit' : ''}"></i>`).join('')} <b>+${worth(g, gap * escapePay)}</b></span>`

/** Whether every road of a finished chase was driven clear. */
function clean(g: Game) {
  let at: Chase = { route: [], turbo: false, gap: startGap }
  return g.chase.route.every((lane) => {
    const leg = drive(g.seed, at, lane)
    at = leg.state
    return !leg.crash
  })
}

/** Gentle idle: a flapping tail and slow patrol lights. Stops with the room. */
function idle(host: HTMLElement, canvas: HTMLCanvasElement) {
  const calm = !!host.closest('.still') || matchMedia('(prefers-reduced-motion: reduce)').matches
  let last = 0
  const tick = (now: number) => {
    const s = scenes.get(canvas)
    if (!s || !host.contains(canvas)) return
    // Full rate on the move, a lazy sixteen frames a second at the fork.
    if (s.taken >= 0 || now - last > 60) {
      last = now
      paint(canvas, s, calm ? 0.4 : now / 1000)
    }
    if (!calm || s.taken >= 0) requestAnimationFrame(tick)
  }
  // Paint now, so the first frame and any screenshot are never blank.
  paint(canvas, scenes.get(canvas)!, 0.4)
  requestAnimationFrame(tick)
}

export const chase: Mount = (host, g, act) => {
  const { route, turbo, gap } = g.chase
  // A finished chase keeps its last fork on screen.
  const over = route.length >= forks || gap <= 0
  const seen = over ? route.slice(0, -1) : route
  const { district, roads } = traffic(g.seed, seen)
  frame(
    host,
    'pb-pursuit d' + district,
    'Police Pursuit',
    status(g, seen.length),
    `
    <div class="pb-drive"><canvas role="img" aria-label="${districts[district].name}. Three roads ahead. Police ${gap} car lengths behind."></canvas>
      <div class="pb-where">${districts[district].name}<small>${kind[districts[district].likes]} +${worth(g, districts[district].extra)}</small></div>
      <div class="pb-gauges">${gauges(g, turbo, gap)}</div>
    </div>
    <div class="pb-forks">${roads
      .map(
        (
          road,
          lane,
        ) => `<button type="button" class="pb-lane pb-primary ${road.style} ${turbo ? 'boosted' : ''}" data-lane="${lane}">
        <em>${road.name}</em><strong>+${worth(g, road.points)}</strong><b>${odds(road, turbo)}</b><small>${
          road.style === 'cruise'
            ? road.next < 0
              ? `Turbo = +${worth(g, escapePay)}`
              : 'Fills turbo'
            : road.hazard
        }</small><small class="to">${place(road.next)}</small></button>`,
      )
      .join('')}</div>`,
  )
  const canvas = $<HTMLCanvasElement>(host, 'canvas')!
  scenes.set(canvas, {
    district,
    roads,
    taken: -1,
    merge: 0,
    ahead: 1,
    dist: 0,
    crash: 0,
    jump: 0,
    boost: 0,
    gap,
    lean: 0,
  })
  idle(host, canvas)
  $$<HTMLButtonElement>(host, '.pb-lane').forEach(
    (el, lane) => (el.onclick = () => act({ type: 'steer', lane })),
  )
}

const ease = (n: number) => (n < 0.5 ? 2 * n * n : 1 - (2 - 2 * n) ** 2 / 2)

export const speed: Reveal = async (host, before, after, fx) => {
  const lane = after.chase.route.at(-1)!
  const leg = drive(before.seed, before.chase, lane)
  const points = worth(before, leg.points)
  const canvas = $<HTMLCanvasElement>(host, 'canvas')!
  const s = scenes.get(canvas)
  if (!s) return
  $$(host, '.pb-lane').forEach((el, i) => el.classList.add(i === lane ? 'taken' : 'passed'))
  /** Runs one beat of the drive. The picture follows the clock, never the score. */
  const beat = async (ms: number, move: (n: number, step: number) => void) => {
    if (fx.reduced) return (move(1, 0), true)
    const from = performance.now()
    let last = 0
    for (;;) {
      if (!(await fx.wait(16))) return false
      const now = Math.min(ms, performance.now() - from)
      move(now / ms, (now - last) / 1000)
      last = now
      if (now >= ms) return true
    }
  }
  const stunt = leg.road.style === 'stunt'
  fx.sound(leg.boosted ? 'turbo' : 'drive')
  s.taken = lane
  const pace = leg.boosted ? 15 : 9
  // Swing into the road.
  if (
    !(await beat(620, (n, d) => {
      s.merge = ease(n)
      s.lean = Math.sin(n * Math.PI) * (lane - 1)
      s.dist += d * pace * (0.4 + n)
      if (leg.boosted) {
        s.boost = n
        s.gap = before.chase.gap + n
      }
    }))
  )
    return
  // Run at the hazard. A crash meets it, a clear run goes over or between.
  if (
    !(await beat(leg.boosted ? 760 : 980, (n, d) => {
      s.ahead = 1 - n ** 1.5 * (leg.crash ? 0.93 : 1.05)
      s.dist += d * pace * 1.5
      if (stunt && !leg.crash) s.jump = Math.sin(clamp01((n - 0.72) / 0.56) * Math.PI)
    }))
  )
    return
  const count = $(host, '.pb-tally')
  if (leg.crash) {
    fx.sound('crash')
    thump(host, 2.6)
    scoreFlag(host, 50, 36, 'Crunch!', 'hot')
    spray(host, 50, 52, 'rock', 10, 32)
    spray(host, 50, 52, 'smoke', 8, 26)
    if (
      !(await beat(820, (n) => {
        s.crash = n
        s.gap = before.chase.gap - ease(n)
      }))
    )
      return
  } else {
    if (leg.road.style === 'cruise') {
      fx.sound('upgrade')
      spray(host, 50, 50, 'spark', 8, 20)
    }
    fx.sound('win')
    scoreFlag(host, 50, 34, '+' + points, 'hot')
    const run = beat(620, (n, d) => {
      s.ahead = -1
      s.dist += d * pace * 1.6
      if (stunt) s.jump = Math.sin(clamp01(0.5 + n * 0.9) * Math.PI)
      s.lean = 0
    })
    if (!(await fx.count(count, before.bonus, before.bonus + points, 460))) return
    if (!(await run)) return
    s.jump = 0
  }
  const { turbo, gap } = leg.state
  $(host, '.pb-gauges')!.innerHTML = gauges(before, turbo, gap)
  if (!leg.done) {
    readout(
      host,
      leg.crash
        ? 'Crash! Police close in'
        : leg.boosted
          ? 'Turbo! You pull a length ahead'
          : turbo
            ? 'Turbo filled!'
            : `Clear! +${points}`,
    )
    await beat(fx.reduced ? 0 : 500, (n, d) => {
      s.gap = gap
      if (!leg.crash) s.dist += d * pace * (1.4 - n)
    })
    await fx.hold(520)
    return
  }
  if (leg.caught) {
    fx.sound('crash')
    await beat(700, (n) => (s.gap = (1 - n) * gap - 0.4 * n))
    readout(host, after.bonus ? `Nabbed! You keep ${after.bonus} pts` : 'Nabbed! No loot this time')
    await fx.hold(1150)
    return
  }
  // Escape beat: the patrol car shrinks away and the lead pays out. A vault that is lost all
  // the same is told what it paid, and not that anybody got away with anything.
  const plain = $(host, '.pb-machine')!.classList.contains('pb-plain')
  fx.sound('fanfare')
  s.boost = Math.max(s.boost, 0.5)
  scoreFlag(host, 50, 34, (plain ? 'Lead +' : 'Escape +') + worth(before, leg.escape), plain ? '' : 'big')
  spray(host, 50, 40, 'gold', 14, 44)
  const away = beat(1100, (n, d) => {
    s.gap = gap + ease(n) * 5
    s.dist += d * 14
    s.lean = Math.sin(n * 6) * 0.12
  })
  if (!(await fx.count(count, before.bonus + points, after.bonus, 700))) return
  readout(
    host,
    `${plain ? 'End of the road' : clean(after) ? 'Clean escape' : 'Got away'} · ${after.bonus} pts`,
  )
  if (!(await away)) return
  await fx.hold(900)
}
const clamp01 = (n: number) => Math.min(1, Math.max(0, n))
