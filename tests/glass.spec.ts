import { test, expect, type Page } from '@playwright/test'
import { aim, aimY, saveAimY } from '../src/aim'
import { breath, hover } from '../src/flight'
import { cups, fps, hop, initPhysics, shoot } from '../src/physics'
import { multiplier } from '../src/tricks'

// The promises a drop makes, held to where the game draws. The rules cannot
// break them, but the board could: slow down for some results and not others,
// say something after a miss, chalk more than it should, or point an arrow at
// something else. Boards stand on a blank page here, on a clock turned by hand,
// so every frame is looked at however busy the computer is.

type Drop = { seed: number; step: number; lane: number; rail: number }
type Setup = Drop & {
  physics?: 'save'
  reduced?: boolean
  cups?: number[]
  shut?: number[]
  wanted?: number[]
  /** A replay of a drop that was pushed this way, or not at all. */
  past?: number
}
/** One arrow as drawn: the middle of its picture, and how large it came out. */
type Arrow = { x: number; y: number; size: number }
type Frame = { ms: number; up: boolean; down: boolean; arrows: Arrow[]; lamp: number }
type Flown = {
  frames: Frame[]
  /** What onOffer named, and what the launched ball then paid. */
  offers: unknown[]
  paid: number
  pushed: number[]
  /** Everything written on the glass from the launch to the end. */
  words: string[]
  /** Milliseconds: until the arrows came up, while they were, from then to the cup, and after it. */
  before: number
  wait: number
  fall: number
  after: number
}
type Mark = { x: number; y: number; r: number }
const well = 600 / 7
/** A spread of setup drops over all the boards, chutes and rails. */
const spread = (n: number, from = 0): Drop[] =>
  Array.from({ length: n }, (_, k) => {
    const i = from + k * 7
    return { seed: i % 30, step: i % 4, lane: (i * 3) % 5, rail: i % 2 ? 1 : -1 }
  })

/** Prices of a house where the middle pays best and the walls worst. */
const odd = [10, 20, 50, 150, 50, 20, 10]
/** What a hanging ball gets in the cup to its left, in its own and to its right.
 * The neon marker waits for it, so one cup is doubled whichever way it goes. */
function prices(d: Setup) {
  const { cup, frames } = shoot(d.seed, d.step, d.lane, d.rail, 0, 'save')
  const lit = d.seed % 5 === 1 ? multiplier(d.step, frames.length - 1) : -1
  return [cup - 1, cup, cup + 1].map((c) =>
    cups[c] === undefined ? null : (d.cups ?? cups)[c] * (c === lit ? 2 : 1),
  )
}
/** Whether a push could gain anything. */
const choice = ([left, stay, right]: (number | null)[]) => Math.max(left ?? 0, right ?? 0) > stay!

async function glass(page: Page) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/bare.html', (r) =>
    r.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0"></body>' }),
  )
  await page.setViewportSize({ width: 820, height: 500 })
  await page.goto('/bare.html')
  await page.evaluate(async () => {
    let now = 1000,
      id = 0
    const queue = new Map<number, FrameRequestCallback>()
    window.requestAnimationFrame = (f) => (queue.set(++id, f), id)
    window.cancelAnimationFrame = (i) => void queue.delete(i)
    performance.now = () => now
    Math.random = () => 0.37
    const turn = async (ms = 16) => {
      now += ms
      const due = [...queue.values()]
      queue.clear()
      for (const f of due) f(now)
      await null
    }
    // Overhear what is written and where the arrows are put. An arrow is known
    // by the size of its picture, which no other casting shares. The neon
    // marker's plate is the ×2 written in place; an award floats at its own origin.
    let words: string[] = [],
      arrows: { x: number; y: number; size: number }[] = [],
      lamp = -1
    const { fillText, drawImage } = CanvasRenderingContext2D.prototype
    CanvasRenderingContext2D.prototype.fillText = function (text: string, ...rest: [number, number]) {
      words.push(text)
      if (text === '×2' && rest[0]) lamp = Math.floor((rest[0] * 7) / 600)
      fillText.call(this, text, ...rest)
    }
    CanvasRenderingContext2D.prototype.drawImage = function (this: unknown, ...a: unknown[]) {
      const [picture, x, y, size] = a as [HTMLCanvasElement, number, number, number]
      if ([192, 288].includes(picture.width) && picture.height === picture.width)
        arrows.push({ x: x + size / 2, y: y + size / 2, size: (2 * size) / picture.width })
      ;(drawImage as unknown as (...a: unknown[]) => void).apply(this, a)
    } as typeof drawImage

    const { createBoard } = await import('/src/board.ts' as string)
    const { initPhysics, shoot } = await import('/src/physics.ts' as string)
    await initPhysics()
    const make = async (left: number) => {
      const host = document.createElement('div')
      host.style.cssText = `position:absolute;top:0;left:${left}px;width:390px;height:468px`
      document.body.append(host)
      return { host, board: await createBoard(host, () => {}), canvas: host.querySelector('canvas')! }
    }
    const one = await make(0),
      two = await make(400)
    type O = {
      seed: number
      step: number
      lane: number
      rail: number
      physics?: string
      reduced?: boolean
      cups?: number[]
      shut?: number[]
    }
    const view = (o: O, aim = false) => ({
      ...o,
      aim,
      lanes: [o.lane],
      tags: [],
      hits: [],
      gold: -1,
      theme: 'setup',
      saves: o.physics ? 2 : undefined,
    })
    const pixels = (b: typeof one) =>
      new Uint32Array(
        b.canvas.getContext('2d')!.getImageData(0, 0, b.canvas.width, b.canvas.height).data.buffer,
      )
    /** Rows where two boards differ, topmost first, and how many pixels do on each. */
    const differ = () => {
      const [a, b] = [pixels(one), pixels(two)]
      const rows = new Map<number, number[]>()
      for (let i = 0; i < a.length; i++)
        if (a[i] !== b[i]) {
          const y = Math.floor(i / one.canvas.width)
          rows.set(y, [...(rows.get(y) ?? []), i % one.canvas.width])
        }
      return rows
    }
    const all = {
      async fly(o: O & { past?: number }, act?: { at: number; push?: number; tap?: number }) {
        const { host, board, canvas } = two
        board.show(view(o))
        for (let i = 0; i < 20; i++) await turn()
        words = []
        const out = {
          frames: [] as unknown[],
          offers: [] as unknown[],
          paid: -1,
          pushed: [] as number[],
          words: [] as string[],
          before: 0,
          wait: 0,
          fall: 0,
          after: 0,
        }
        let over = false
        board
          .play([shoot(o.seed, o.step, o.lane, o.rail, o.past ?? 0, o.physics)], () => {}, {
            live: o.past === undefined,
            onOffer: (pays?: unknown) => out.offers.push(pays),
            onNudge: (way: number) => out.pushed.push(way),
            onFX: (f: { kind: string; ball: number; points: number }) => {
              if (f.kind === 'cup' && !f.ball) out.paid = f.points
            },
          })
          .then(() => (over = true))
        for (let ms = 16; !over && ms < 20000; ms += 16) {
          arrows = []
          lamp = -1
          await turn()
          const up = !!canvas.dataset.nudge,
            down = canvas.dataset.cup !== undefined
          out.frames.push({ ms, up, down, arrows, lamp })
          if (up) out.wait += 16
          else if (down) out.after += 16
          else if (out.wait) out.fall += 16
          else out.before += 16
          if (!up || !act || out.wait < act.at) continue
          if (act.push) board.nudge(act.push)
          else if (act.tap !== undefined) {
            const r = canvas.getBoundingClientRect()
            const at = { clientX: r.left + (act.tap / 600) * r.width, clientY: r.top + r.height * 0.9 }
            host.dispatchEvent(new PointerEvent('pointerdown', { ...at, isPrimary: true, bubbles: true }))
          }
          act = undefined
        }
        out.words = [...new Set(words)]
        return out
      },
      /** What the chalk adds to a resting board, and how much of that is lower
       * than `from` and away from anything it may mark down there. */
      async chalk(o: O, turns: number, from: number, marks: { x: number; y: number; r: number }[]) {
        one.board.show(view(o, true))
        two.board.show(view(o))
        for (let i = 0; i < turns; i++) await turn()
        let drawn = 0,
          low = 0,
          stray = 0
        for (const [y, row] of differ()) {
          drawn += row.length
          if (y > from)
            stray += row.filter((x) => marks.every((m) => Math.hypot(m.x - x, m.y - y) > m.r)).length
          else low = Math.max(low, y)
        }
        return { drawn, low, stray }
      },
      /** The same drop on both boards, one with chalk: how much of it is left as the ball falls. */
      async rub(o: O) {
        one.board.show(view(o, true))
        two.board.show(view(o))
        for (let i = 0; i < 20; i++) await turn()
        const path = shoot(o.seed, o.step, o.lane, o.rail, 0, o.physics)
        let over = 0,
          first = 0,
          last = Infinity,
          low = 0,
          grew = 0
        for (const { board } of [one, two]) board.play([path], () => {}, {}).then(() => over++)
        for (let i = 0; over < 2 && i < 1200; i++) {
          await turn()
          if (i % 6 && over < 2) continue
          const rows = differ()
          const n = [...rows.values()].reduce((sum, row) => sum + row.length, 0)
          first ||= n
          if (n > last + 60) grew++
          last = n
          low = Math.max(low, ...rows.keys())
        }
        return { first, last, low, grew }
      },
    }
    Object.assign(window, { glass: all })
  })
  const call = <T>(name: string, ...args: unknown[]) =>
    page.evaluate(([name, args]) => (window as any).glass[name as string](...(args as unknown[])), [
      name,
      args,
    ] as const) as Promise<T>
  return {
    errors,
    fly: (o: Setup, act?: { at: number; push?: number; tap?: number }) => call<Flown>('fly', o, act),
    chalk: (o: Setup, turns: number, from: number, marks: Mark[]) =>
      call<{ drawn: number; low: number; stray: number }>('chalk', o, turns, from, marks),
    rub: (o: Setup) => call<{ first: number; last: number; low: number; grew: number }>('rub', o),
  }
}
/** Within two frames of the clock. */
const near = (ms: number, wanted: number, why: string) =>
  expect(Math.abs(ms - wanted), `${why}: ${ms} ms, not ${Math.round(wanted)}`).toBeLessThan(40)

test.beforeAll(() => initPhysics())

test('a drop is as long as its path, and hangs only where a push could gain something', async ({ page }) => {
  test.setTimeout(240000)
  const { fly, errors } = await glass(page)
  const seen = new Set<string>()
  const said = new Set<string>()
  const hangs = (1000 * hover.lead) / hover.crawl,
    breathes = (1000 * breath.lead) / breath.crawl
  for (const [i, d] of spread(14).entries()) {
    const reduced = i % 4 === 3
    const free = shoot(d.seed, d.step, d.lane, d.rail, 0, 'save')
    const pays = prices(d)
    const name = Object.values(d).join('/') + ' over ' + cups[free.cup]
    // Every length below comes from ticks alone. A camera, a pause or a
    // flourish that knew the result would show up as time. All the clock may
    // know is whether there is anything to ask.
    const speed = (reduced ? fps * 2.1 : fps * 1.35) / 1000
    const left = await fly({ ...d, reduced, physics: 'save' })
    for (const word of left.words) said.add(word)
    if (!free.branches.length) near(left.after, 42 / speed, name + ' is over')
    if (!choice(pays)) {
      const fall = (free.frames.length - 1 - breath.lead) / speed
      near(left.before, fall + breathes, name + ' only draws breath')
      expect([left.wait, left.offers, left.frames.flatMap((f) => f.arrows)], name).toEqual([0, [], []])
      seen.add('nothing better next door')
      continue
    }
    near(left.before, (free.gate - hover.lead) / speed, name + ' reaches its cup')
    near(left.wait, hangs, name + ' hangs')
    near(left.fall, (free.frames.length - 1 - free.gate) / speed, name + ' drops')
    // Pushed, for better or worse, it lands a hop later. Nothing else is added.
    const sides = [-1, 1].filter((way) => cups[free.cup + way] !== undefined)
    const way = sides[i % sides.length]
    const pushed = await fly({ ...d, reduced, physics: 'save' }, { at: 320, push: way })
    near(pushed.fall, (1000 * hop.ticks) / hover.hop!, name + ' hops')
    if (!free.branches.length) near(pushed.after, 42 / speed, name + ' is over once pushed')
    seen.add(pays[way + 1]! > pays[1]! ? 'pushed for more' : 'pushed for less')
    for (const word of pushed.words) said.add(word)
  }
  // The drops above include all of these, or the test would prove little.
  expect([...seen].sort()).toEqual(['nothing better next door', 'pushed for less', 'pushed for more'])
  // Numbers are all the glass ever says about a ball in the air or in its cup.
  expect([...said].filter((word) => !/^[+×]?\d+$/.test(word))).toEqual([])

  // Over a doubled 50 the corner pays no more, unless the side job counts it.
  const tie: Setup = { seed: 21, step: 1, lane: 3, rail: 1, reduced: true, physics: 'save' }
  expect(prices(tie)).toEqual([100, 100, 20])
  expect((await fly(tie)).wait).toBe(0)
  near((await fly({ ...tie, wanted: [0, 6] })).wait, hangs, 'a corner the job asks for')
  expect((await fly({ ...tie, wanted: [0, 1] })).wait).toBe(0)
  expect(errors).toEqual([])
})

test('the save’s arrows stand in the cups they lead to, and nowhere else', async ({ page }) => {
  test.setTimeout(240000)
  const { fly, errors } = await glass(page)
  const drops: (Drop & { why: string })[] = [
    { seed: 0, step: 0, lane: 2, rail: -1, why: 'a split ball is still up when this one lands by the wall' },
    { seed: 13, step: 0, lane: 3, rail: 1, why: 'another split ball outlives this one' },
    { seed: 1, step: 0, lane: 3, rail: 1, why: 'these arrows changed size half way through' },
    { seed: 0, step: 0, lane: 4, rail: 1, why: 'an ordinary one' },
  ]
  let walls = 0
  for (const { why, ...d } of drops)
    for (const reduced of [true, false]) {
      const free = shoot(d.seed, d.step, d.lane, d.rail, 0, 'save')
      const { frames } = await fly({ ...d, reduced, physics: 'save', cups: odd })
      const cupsBeside = [free.cup - 1, free.cup + 1].filter((cup) => cups[cup] !== undefined)
      if (cupsBeside.length < 2) walls++
      const up = frames.filter((f) => f.up)
      expect(up.length).toBeGreaterThan(80)
      const first = up[0].arrows
      for (const f of up) {
        // One in each cup there is to go to, and none against a wall.
        expect(
          f.arrows.map((a) => Math.round(a.size * 100)),
          why,
        ).toEqual(cupsBeside.map(() => 100))
        for (const [i, a] of f.arrows.entries()) {
          // The picture is centred on the divider. Its head hangs in the cup beyond.
          const divider = Math.max(free.cup, cupsBeside[i]) * well
          expect(Math.abs(a.x - divider), why).toBeLessThanOrEqual(reduced ? 0.01 : 2.6)
          expect(a.y).toBe(first[i].y)
        }
      }
      // They fade with the offer and are gone when the ball lands, whatever else is in the air.
      for (const f of frames.filter((f) => f.down)) expect(f.arrows, why).toEqual([])
    }
  expect(walls).toBeGreaterThan(0)

  // Today's arrows stay with the ball at their one size, however low it has
  // fallen by the time they fade.
  const { frames } = await fly({ seed: 16, step: 3, lane: 0, rail: -1, reduced: true })
  const today = frames.flatMap((f) => f.arrows)
  expect(frames.filter((f) => f.up).every((f) => f.arrows.length === 2)).toBe(true)
  expect(new Set(today.map((a) => a.size))).toEqual(new Set([1]))
  expect(errors).toEqual([])
})

test('a save is asked for by the cup, and pays the price it names', async ({ page }) => {
  test.setTimeout(240000)
  const { fly, errors } = await glass(page)
  let doubled = 0
  // Vegas has a moving marker that doubles a cup, and a twist has prices of its own.
  const vegas = spread(16).map((d) => ({ ...d, seed: d.seed - (d.seed % 5) + 1 }))
  const asked = [...vegas, ...spread(6)]
    .map((d, i): Setup => ({ ...d, reduced: true, physics: 'save', cups: i % 4 === 2 ? odd : undefined }))
    .filter((o) => choice(prices(o)))
  expect(asked.length).toBeGreaterThan(12)
  for (const [i, o] of asked.entries()) {
    const free = shoot(o.seed, o.step, o.lane, o.rail, 0, 'save')
    // Tap the cup to the left, the one to the right or the ball's own.
    const way = [-1, 1, 0].filter((way) => cups[free.cup + way] !== undefined)[i % 2]
    const { offers, paid, pushed, wait } = await fly(o, { at: 160, tap: (free.cup + way + 0.5) * well })
    const ends = prices(o)
    if (ends.some((n, k) => n && n !== (o.cups ?? cups)[free.cup + k - 1])) doubled++
    expect(offers).toEqual([ends, undefined])
    expect(paid).toBe(ends[way + 1])
    expect(pushed).toEqual(way ? [way] : [])
    expect(wait).toBeLessThan(260)
  }
  expect(doubled).toBeGreaterThan(0)
  // Its own cup lets it drop. A tap past the wall is a tap on nothing.
  const wall: Setup = { seed: 0, step: 0, lane: 2, rail: -1, reduced: true, physics: 'save', cups: odd }
  const { cup } = shoot(0, 0, 2, -1, 0, 'save')
  expect(cup).toBe(6)
  const kept = await fly(wall, { at: 160, tap: (cup + 0.5) * well })
  expect([kept.pushed, kept.paid]).toEqual([[], odd[6]])
  expect(kept.wait).toBeLessThan(260)
  const refused = await fly(wall, { at: 160, push: 1 })
  expect([refused.pushed, refused.paid]).toEqual([[], odd[6]])
  near(refused.wait, (1000 * hover.lead) / hover.crawl, 'a push at the wall costs no time either')
  expect(errors).toEqual([])
})

test('the neon marker stands over the cup the buttons price double until the ball is down', async ({
  page,
}) => {
  test.setTimeout(240000)
  const { fly, errors } = await glass(page)
  // In each of these it used to step on between the choice and the cup.
  const drops: Drop[] = [
    { seed: 6, step: 1, lane: 4, rail: -1 },
    { seed: 1, step: 0, lane: 4, rail: 1 },
    { seed: 6, step: 0, lane: 1, rail: 1 },
    { seed: 11, step: 0, lane: 0, rail: -1 },
  ]
  for (const d of drops) {
    const lit = multiplier(d.step, shoot(d.seed, d.step, d.lane, d.rail, 0, 'save').frames.length - 1)
    for (const way of [0, -1, 1]) {
      const o: Setup = { ...d, reduced: way > 0, physics: 'save' }
      const name = [...Object.values(d), way].join('/')
      const live = await fly(o, way ? { at: 160, push: way } : undefined)
      expect([name, live.offers[0], live.paid]).toEqual([name, prices(d), prices(d)[way + 1]])
      // The replay has no arrows to wait for, but shows the same ball paid by the same lamp.
      const again = await fly({ ...o, past: way })
      expect([name, again.paid]).toEqual([name, live.paid])
      for (const [i, f] of live.frames.entries())
        if (live.frames.slice(0, i + 1).some((f) => f.up) && !f.down)
          expect([name, f.lamp]).toEqual([name, lit])
      const last = again.frames.findIndex((f) => f.down)
      if (way) expect([name, again.frames[last - 1].lamp]).toEqual([name, lit])
    }
  }
  expect(errors).toEqual([])
})

test('a tap on a cup out of reach spends no save, moves no ball and costs no time', async ({ page }) => {
  test.setTimeout(240000)
  const { fly, errors } = await glass(page)
  // Over the left 50, over the middle, and against the right wall, where a tap
  // on the right half of the glass once pushed the ball left. The wall cup pays
  // least there, so that a push is on offer.
  const drops: Setup[] = [
    { seed: 0, step: 0, lane: 0, rail: -1 },
    { seed: 2, step: 0, lane: 1, rail: -1 },
    { seed: 0, step: 0, lane: 2, rail: -1, cups: odd },
  ]
  let far = 0
  for (const d of drops) {
    const o: Setup = { ...d, reduced: true, physics: 'save' }
    const { cup } = shoot(d.seed, d.step, d.lane, d.rail, 0, 'save')
    const { wait } = await fly(o)
    for (const other of cups.keys()) {
      if (Math.abs(other - cup) < 2) continue
      far++
      const tapped = await fly(o, { at: 160, tap: (other + 0.5) * well })
      const name = `cup ${other} from cup ${cup}`
      expect([name, tapped.pushed, tapped.paid]).toEqual([name, [], (d.cups ?? cups)[cup]])
      expect(tapped.wait).toBe(wait)
    }
  }
  expect(far).toBeGreaterThan(10)
  expect(errors).toEqual([])
})

test('chalk is drawn as far as the fall is known and no further', async ({ page }) => {
  test.setTimeout(240000)
  const { chalk, rub, errors } = await glass(page)
  for (const [i, d] of spread(10).entries()) {
    const physics = i % 2 ? ('save' as const) : undefined
    const y = physics ? saveAimY : aimY
    const a = aim(shoot(d.seed, d.step, d.lane, d.rail, 0, physics), y)
    // Below the line there may be a ring round a symbol it reaches, the arrow
    // off the low end of the rail and the count of saves. Nothing on the way down.
    const marks = [
      ...a.pins.map((p) => ({ x: p.x, y: p.y, r: p.r + 18 })),
      { x: 300 + d.rail * 122, y: 440, r: 34 },
      ...(physics
        ? [
            { x: 300, y: 649, r: 48 },
            { x: 386, y: 649, r: 48 },
          ]
        : []),
    ]
    const name = Object.values(d).join('/')
    const { drawn, stray } = await chalk({ ...d, reduced: true, physics }, 10, y + 12, marks)
    expect(stray, name + ' chalks nothing below ' + y).toBe(0)
    expect(drawn, name + ' is chalked').toBeGreaterThan(1500)
  }
  // The chosen chute's line is drawn in from the top. With reduced motion a
  // vault not seen before has all of it at once.
  const d = { seed: 0, step: 0, lane: 1, rail: 1, physics: 'save' as const }
  const alone = { ...d, shut: [0, 2, 3, 4] }
  const [begun, whole] = [await chalk(alone, 0, 720, []), await chalk(alone, 40, 720, [])]
  expect(begun.drawn).toBeLessThan(whole.drawn * 0.8)
  const calm = { ...alone, seed: 12, reduced: true }
  const there = await chalk(calm, 0, 720, [])
  expect(there.drawn).toBeGreaterThan(1500)
  expect(await chalk(calm, 40, 720, [])).toEqual(there)
  // The ball rubs its own line out and leaves nothing behind. With reduced
  // motion nothing else on the two boards can move apart.
  const falls: Setup[] = [d, { ...d, seed: 7, step: 2 }, { seed: 3, step: 1, lane: 3, rail: -1 }]
  for (const o of falls) {
    const { first, last, low, grew } = await rub({ ...o, reduced: true })
    expect(first).toBeGreaterThan(400)
    expect([last, grew]).toEqual([0, 0])
    expect(low).toBeLessThanOrEqual((o.physics ? saveAimY : aimY) + 12)
  }
  expect(errors).toEqual([])
})

test('a ball that rattles between two pins is chalked to the end without clotting', async ({ page }) => {
  const { errors } = await glass(page)
  // The first of these was a scribble no one could read.
  for (const [seed, step, lane] of [
    [1123581321, 3, 3],
    [1, 2, 2],
    [1, 1, 3],
    [0, 2, 3],
  ]) {
    const { line } = aim(shoot(seed, step, lane, 1, 0, 'save'), saveAimY)
    const strokes = await page.evaluate(async (line) => {
      const { stroke } = await import('/src/chalk.ts' as string)
      const c = document.createElement('canvas').getContext('2d')!
      const strokes: { w: number; points: { x: number; y: number }[] }[] = []
      let points: { x: number; y: number }[] = []
      c.beginPath = () => void (points = [])
      c.moveTo = c.lineTo = (x, y) => void points.push({ x, y })
      c.stroke = () => void strokes.push({ w: c.lineWidth, points })
      stroke(c, line, true)
      return strokes
    }, line)
    // The bold pass and its dark edge never go over the same spot twice.
    const bold = strokes.filter((s) => s.w > 3 && s.w < 6).map((s) => s.points[1])
    for (const [i, a] of bold.entries())
      for (const b of bold.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(9)
    // Yet no part of the real fall is left out: a stroke, bold or light, for
    // every 18 px of it that is clear of the chute.
    const seen = strokes.filter((s) => s.w < 6)
    const clear = line.filter((q) => q.y > 64)
    const far = clear.slice(1).reduce((sum, q, i) => sum + Math.hypot(q.x - clear[i].x, q.y - clear[i].y), 0)
    expect(Math.abs(seen.length - far / 18)).toBeLessThan(2)
    expect(seen.length).toBeGreaterThan(bold.length)
    for (const q of seen.flatMap((s) => s.points)) expect(line).toContainEqual(q)
  }
  expect(errors).toEqual([])
})
