import { Application, Sprite, Texture } from 'pixi.js'
import {
  cups,
  deflectors,
  fps,
  lanes,
  pins,
  radius,
  railHalf,
  railY,
  shift,
  tilt,
  type Path,
  type Pin,
} from './physics'

export interface BoardView {
  seed: number
  step: number
  lanes: number[]
  rail: number
  tags: number[]
  hits: number[]
  gold: number
  theme: string
  reduced: boolean
}
type Ctx = CanvasRenderingContext2D
type Paint = CanvasGradient | string
const metal = ['#6f310f', '#ffcb68', '#fff2ac', '#c67820', '#804009', '#ffc966', '#723505']
const width = 600,
  height = 720
const round = Math.PI * 2
function gradient(g: CanvasGradient, colors: string[]) {
  colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c))
  return g
}
function linear(c: Ctx, x: number, y: number, w: number, h: number, colors: string[]) {
  return gradient(c.createLinearGradient(x, y, x + w, y + h), colors)
}
function box(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: Paint,
  stroke?: Paint,
  sw = 1,
) {
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fillStyle = fill
  c.fill()
  if (stroke) {
    c.lineWidth = sw
    c.strokeStyle = stroke
    c.stroke()
  }
}
function circle(c: Ctx, x: number, y: number, r: number, fill: Paint, stroke?: Paint, sw = 1) {
  c.beginPath()
  c.arc(x, y, r, 0, round)
  c.fillStyle = fill
  c.fill()
  if (stroke) {
    c.lineWidth = sw
    c.strokeStyle = stroke
    c.stroke()
  }
}
function glow(c: Ctx, x: number, y: number, r: number, color: string) {
  circle(
    c,
    x,
    y,
    r,
    gradient(c.createRadialGradient(x, y, 0, x, y, r), [color + 'c5', color + '40', color + '00']),
  )
}
function label(
  c: Ctx,
  text: string,
  x: number,
  y: number,
  size: number,
  color: string,
  outline = '#00000000',
  font = '"Lilita One", Georgia, serif',
) {
  c.font = 'bold ' + size + 'px ' + font
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  c.lineWidth = 4
  c.strokeStyle = outline
  c.strokeText(text, x, y)
  c.fillStyle = color
  c.fillText(text, x, y)
}
function ball(c: Ctx, x: number, y: number, r: number) {
  circle(c, x + 2, y + 5, r + 1, '#0008')
  const shine = gradient(c.createRadialGradient(x - r * 0.3, y - r * 0.35, r * 0.08, x, y, r), [
    '#ffffff',
    '#e0fcff',
    '#83abc0',
    '#153654',
    '#061122',
    '#7d9ea7',
    '#ffe2b0',
  ])
  circle(c, x, y, r, shine, '#ffedcc', 1)
  circle(c, x - r * 0.29, y - r * 0.35, r * 0.25, 'white')
  circle(c, x + r * 0.25, y + r * 0.58, r * 0.1, '#ffc678')
}
function emblem(c: Ctx, index: number) {
  c.save()
  c.shadowColor = '#00362e'
  c.shadowOffsetY = 3
  c.fillStyle = '#cfffd6'
  c.strokeStyle = '#e6ffe1'
  c.lineWidth = 1.1
  c.beginPath()
  if (index === 0) {
    c.moveTo(6, -12)
    c.bezierCurveTo(-18, -16, -18, 16, 3, 13)
    c.quadraticCurveTo(11, 12, 14, 4)
    c.bezierCurveTo(1, 14, -10, -6, 6, -12)
  } else if (index === 1) {
    for (let j = 0; j < 10; j++) {
      const a = (j * Math.PI) / 5,
        r = j % 2 ? 7 : 15
      c.lineTo(r * Math.sin(a), -r * Math.cos(a))
    }
  } else {
    for (const [x, y] of [
      [0, -14],
      [10, -14],
      [2, -2],
      [10, -2],
      [-6, 14],
      [-2, 3],
      [-10, 3],
    ])
      c.lineTo(x, y)
  }
  c.closePath()
  c.fill()
  c.stroke()
  c.restore()
}
function target(c: Ctx, p: Pin, tag: boolean, spent: boolean) {
  c.save()
  c.translate(p.x, p.y)
  if (tag) glow(c, 0, 0, 55, '#ff452d')
  circle(c, 1, 6, 22, '#0009')
  circle(c, 0, 0, 22, '#512c09', tag ? '#ff5834' : '#110f0a', tag ? 4 : 2)
  circle(c, 0, 0, 21, linear(c, -20, -20, 40, 40, metal), tag ? '#ffffdc' : '#ffe7ad', tag ? 2 : 1)
  circle(c, 0, 0, 18.5, linear(c, 0, -18, 0, 36, ['#58dcc1', '#00645c', '#022e36', '#0fa587']), '#230f05', 1)
  for (let j = 0; j < 12; j++) {
    c.rotate(round / 12)
    c.beginPath()
    c.moveTo(-5, -17)
    c.lineTo(4, -18)
    c.lineTo(-1, -12)
    c.fillStyle = j % 2 ? '#afffdd40' : '#002d4055'
    c.fill()
  }
  emblem(c, Math.floor(p.id / 3))
  if (spent) {
    box(c, -13, 8, 26, 11, 3, '#39191a', '#ffe4a0', 2)
    label(c, '✓', 0, 13, 13, '#fff')
  }
  c.restore()
}
// Tile a small screen-print pattern rather than issuing one draw per speck.
let stipple: HTMLCanvasElement | undefined
function grain() {
  if (stipple) return stipple
  const sheet = document.createElement('canvas')
  sheet.width = sheet.height = 24
  const dot = sheet.getContext('2d')!
  for (let y = 0; y < 24; y += 3)
    for (let x = (y % 2) * 1.5; x < 24; x += 3) {
      dot.fillStyle = (x + y) % 4 < 2 ? '#00000020' : '#ffffff09'
      dot.fillRect(x, y, 1, 1)
    }
  return (stipple = sheet)
}
function hardware(c: Ctx, o: BoardView) {
  const hot = o.theme === 'gold',
    blue = o.theme === 'quiet',
    chase = o.theme === 'getaway'
  const edge = hot ? '#e09224' : blue ? '#5ab1ff' : chase ? '#ff6733' : '#00b69e'
  const back = hot ? '#573411' : blue ? '#123963' : chase ? '#3b2025' : '#06444d'
  const field = gradient(c.createRadialGradient(300, 320, 40, 300, 320, 450), [
    back,
    '#072638',
    '#03121d',
    '#01080f',
  ])
  c.fillStyle = field
  c.fillRect(0, 0, width, height)
  // A mechanically stippled coating, with baked edge shadows.
  c.fillStyle = c.createPattern(grain(), 'repeat')!
  c.fillRect(0, 0, width, height)
  for (const side of [0, 1]) {
    c.save()
    if (side) {
      c.translate(width, 0)
      c.scale(-1, 1)
    }
    c.fillStyle = linear(c, 0, 0, 50, 0, ['#000b', '#0000'])
    c.fillRect(0, 0, 50, height)
    for (let j = 0; j < 10; j++) {
      const y = 122 + j * 52
      box(c, -12, y, 19, 26, 3, '#301907', linear(c, 0, y, 0, 26, metal), 2)
    }
    c.restore()
  }
  glow(c, 300, 0, 300, edge)
  for (const p of pins) {
    if (p.id < 0) ball(c, p.x, p.y, p.r)
    else target(c, p, o.tags.includes(p.id), o.hits.includes(p.id))
  }
  c.save()
  c.translate(300, railY)
  c.rotate(o.rail * tilt)
  const x = -railHalf - 7
  box(c, x, 0, -x * 2, 16, 8, '#000a')
  box(c, x, -7, -x * 2, 14, 7, linear(c, 0, -7, 0, 14, metal), '#170e09', 2)
  box(c, x + 5, -4, -x * 2 - 10, 8, 4, '#653015', '#ffce79')
  for (let i = 1; i <= 3; i++) {
    for (const m of [-1, 1]) {
      c.save()
      c.translate(m * i * 20, 0)
      c.scale(o.rail, 1)
      c.beginPath()
      c.moveTo(-4, -3)
      c.lineTo(3, 0)
      c.lineTo(-4, 3)
      c.strokeStyle = '#fff1a4'
      c.lineWidth = 2
      c.stroke()
      c.restore()
    }
  }
  circle(c, 0, 0, 11, linear(c, 0, -11, 0, 22, metal), '#301607', 2)
  circle(c, 0, 0, 6, '#c7862e', '#663100', 2)
  c.restore()
  const delta = shift(o.seed, o.step)
  const next = o.step < 3 || o.step === 4 || o.step === 5
  box(c, lanes[0] + delta, 87, 400, 4, 2, '#bb853858')
  if (next) {
    c.setLineDash([3, 3])
    for (const p of deflectors(shift(o.seed, o.step + 1))) circle(c, p.x, p.y, 9, '#fff1', '#fff7bdad', 1.5)
    c.setLineDash([])
  }
  for (const p of deflectors(delta)) {
    circle(c, p.x, p.y + 3, p.r + 1, '#000a')
    circle(c, p.x, p.y, p.r, linear(c, p.x - 5, p.y - 6, 10, 12, metal), '#fff3c1')
    circle(c, p.x, p.y, 3, '#713215')
  }
  for (const [i, xx] of lanes.entries()) {
    const selected = o.lanes.includes(i)
    if (selected) glow(c, xx, 38, 75, '#e18a1b')
    box(c, xx - 33, -14, 66, 66, 14, '#0009')
    box(c, xx - 33, -15, 66, 63, 13, linear(c, xx - 33, 0, 66, 0, metal), '#4b1c07', 2)
    box(
      c,
      xx - 28,
      -14,
      56,
      57,
      9,
      linear(
        c,
        0,
        0,
        0,
        43,
        selected ? ['#5c130a', '#ef3b1e', '#8d1606'] : ['#080c12', '#15313b', '#07121a'],
      ),
      selected ? '#fff0b1' : '#401e08',
      2,
    )
    label(c, '' + (i + 1), xx, 18, 26, selected ? '#ffffde' : '#f5d498', '#36180b')
    if (selected) {
      const gap = 43 - Math.sqrt(400 - delta * delta)
      for (let j = 17; j <= gap; j += 7) circle(c, xx, 46 + j, 1.9, '#fffac6')
      ball(c, xx, 46, radius)
    }
  }
  const w = width / 7
  box(c, 0, 633, 600, 87, 0, linear(c, 0, 633, 0, 87, ['#170d10', '#490e0c', '#140910']))
  for (let i = 0; i < 7; i++) {
    const xx = i * w,
      h = hot && i === o.gold
    glow(c, xx + w / 2, 675, 54, h ? '#fff644' : '#f7330f')
    box(c, xx + 3, 663, w - 6, 53, 6, linear(c, 0, 663, 0, 53, metal), '#200e09', 2)
    box(
      c,
      xx + 9,
      669,
      w - 18,
      41,
      3,
      linear(
        c,
        0,
        669,
        0,
        41,
        h ? ['#ffcc26', '#fff899', '#ffb300'] : ['#c08a44', '#ffdf9b', '#ffecc4', '#f3cc84', '#aa652b'],
      ),
      '#291106',
      2,
    )
    label(c, String(cups[i] + (h ? 50 : 0)), xx + w / 2, 691, 31, '#20120d')
    if (i) box(c, xx - 5, 631, 10, 88, 5, linear(c, xx - 5, 0, 10, 0, metal), '#402009')
    if (h) label(c, '+50', xx + w / 2, 650, 20, '#ffffcc', '#5a1a04')
  }
}

function surface(scale: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width * scale
  canvas.height = height * scale
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  return ctx
}

// Reuse two texture layers. The enamel, stipple and brass never redraw in flight.
async function layers(host: HTMLElement) {
  const art = surface(2),
    fx = surface(Math.min(1.5, window.devicePixelRatio || 1))
  let canvas: HTMLCanvasElement, render: (redraw: boolean) => void
  try {
    const app = new Application()
    // Avoid allocating a 2x framebuffer for a much smaller phone viewport.
    const resolution = Math.max(
      1,
      Math.min(2, Math.ceil(((host.clientWidth * window.devicePixelRatio) / width) * 2) / 2),
    )
    await app.init({ width, height, resolution, preference: 'webgl', autoStart: false, antialias: false })
    const sprites = [art, fx].map((layer) => {
      const sprite = new Sprite(Texture.from(layer.canvas))
      sprite.width = width
      sprite.height = height
      app.stage.addChild(sprite)
      return sprite
    })
    canvas = app.canvas
    render = (redraw) => {
      if (redraw) sprites[0].texture.source.update()
      sprites[1].texture.source.update()
      app.render()
    }
  } catch {
    // Some webviews disallow GPU contexts. Use the same layers and timing.
    const output = surface(2)
    canvas = output.canvas
    render = () => {
      output.drawImage(art.canvas, 0, 0, width, height)
      output.drawImage(fx.canvas, 0, 0, width, height)
    }
  }
  Object.assign(canvas.style, {
    display: 'block',
    width: '100%',
    height: '100%',
    touchAction: 'manipulation',
  })
  canvas.setAttribute('role', 'img')
  host.replaceChildren(canvas)
  return { canvas, art, fx, render }
}

export async function createBoard(host: HTMLElement, select: (lane: number) => void) {
  const { canvas, art, fx, render } = await layers(host)
  let view: BoardView
  let paused = false
  let stop: (() => void) | null = null
  // Match the five physical chutes with native focusable buttons. Their
  // hit regions extend below the brass to support one-handed phone play.
  const selectors = lanes.map((_, i) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.setAttribute('aria-label', 'Chute ' + (i + 1))
    button.setAttribute('aria-keyshortcuts', String(i + 1))
    Object.assign(button.style, {
      position: 'absolute',
      left: 'calc(50% + ' + (i - 2.5) + ' * max(16.6667%, min(44px, 20%)))',
      top: '0',
      width: 'max(16.6667%, min(44px, 20%))',
      height: '15%',
      minHeight: '44px',
      outlineOffset: '-4px',
      background: 'transparent',
      padding: '0',
      border: 'none',
      borderRadius: '10px',
    })
    button.addEventListener('click', (e) => {
      if (!paused && !stop && view?.lanes.length === 1) select(i)
      if (e.detail) button.blur()
    })
    host.append(button)
    return button
  })
  function show(o: BoardView) {
    view = { ...o, lanes: [...o.lanes], tags: [...o.tags], hits: [...o.hits] }
    canvas.setAttribute(
      'aria-label',
      'Vault board. Chute ' +
        o.lanes.map((i) => i + 1).join(', ') +
        ', rail ' +
        (o.rail === 1 ? 'right' : 'left') +
        ', ' +
        o.tags.length +
        ' tags.',
    )
    selectors.forEach((button, i) => {
      button.disabled = o.lanes.length !== 1
      button.style.cursor = button.disabled ? 'default' : 'pointer'
      button.setAttribute('aria-pressed', String(o.lanes.includes(i)))
    })
    hardware(art, o)
    fx.clearRect(0, 0, width, height)
    render(true)
  }

  function play(paths: Path[], onHit: (id: number) => void) {
    stop?.()
    if (!paths.length) return Promise.resolve()
    return new Promise<void>((resolve) => {
      const snapshot = view
      const reduced = view.reduced
      const marked = new Set(view.theme === 'setup' ? view.tags : view.hits)
      const lit = new Map<number, { pin: Pin; time: number }>()
      const stagger = 18
      const end = Math.max(...paths.map((p, i) => p.frames.length + i * stagger)) + 35
      const contacts = paths
        .flatMap((p, i) => p.contacts.map((e) => ({ pin: e.pin, time: e.frame + i * stagger })))
        .sort((a, b) => a.time - b.time)
      const flash = new Map<Pin, number>()
      const colors = ['#7bffdf', '#ffcf61', '#94d1ff']
      let contact = 0,
        t = 0,
        last = performance.now(),
        raf = 0,
        done = false
      selectors.forEach((button) => {
        button.disabled = true
        button.style.cursor = 'default'
      })
      hardware(art, { ...snapshot, lanes: [] })
      function advance() {
        while (contact < contacts.length && contacts[contact].time <= t) {
          const { time, pin } = contacts[contact++]
          flash.set(pin, time)
          if (pin.id < 0 || marked.has(pin.id)) continue
          marked.add(pin.id)
          lit.set(pin.id, { pin, time })
          onHit(pin.id)
        }
      }
      function frame(now: number) {
        if (done) return
        const dt = Math.max(0, Math.min(65, now - last))
        last = now
        if (paused || document.hidden) {
          raf = requestAnimationFrame(frame)
          return
        }
        const first = t === 0
        t += ((dt * fps) / 1000) * (reduced ? 2.1 : 1.35)
        advance()
        fx.clearRect(0, 0, width, height)
        if (!reduced) {
          for (const [pin, time] of flash) {
            const life = 1 - (t - time) / 26
            if (life <= 0) {
              flash.delete(pin)
              continue
            }
            fx.globalAlpha = life
            glow(fx, pin.x, pin.y, pin.r + 18, '#ffe19d')
            circle(fx, pin.x, pin.y, pin.r + 14 * (1 - life) + 1, '#fff0', '#ffefc8', 1.5)
          }
          fx.globalAlpha = 1
        }
        for (const { pin, time } of lit.values()) {
          const tag = snapshot.theme === 'setup'
          target(fx, pin, tag || snapshot.tags.includes(pin.id), !tag)
          const duration = (t - time) / 87
          if (duration < 1) {
            fx.globalAlpha = Math.min(1, (1 - duration) * 2)
            const amount = !tag && snapshot.tags.includes(pin.id) ? 50 : 20
            label(
              fx,
              '+' + amount,
              pin.x,
              pin.y - 31 - (reduced ? 0 : duration * 28),
              24,
              '#ffefb9',
              '#321b0e',
            )
            fx.globalAlpha = 1
          }
        }
        paths.forEach(({ frames, cup }, i) => {
          const n = t - i * stagger
          if (n < 0) {
            ball(fx, frames[0].x, frames[0].y, radius)
            return
          }
          if (n >= frames.length) {
            const age = (n - frames.length) / 35
            const x = (width * (cup + 0.5)) / 7
            if (age < 1) {
              fx.globalAlpha = 1 - age * age
              glow(fx, x, 663, 47, '#ffd264')
              label(fx, '+' + cups[cup], x, 638, 22, '#fff9d7', '#5a1505')
              fx.globalAlpha = 1
            }
            return
          }
          const idx = Math.floor(n),
            a = frames[idx],
            b = frames[Math.min(frames.length - 1, idx + 1)]
          const x = a.x + (b.x - a.x) * (n - idx),
            y = a.y + (b.y - a.y) * (n - idx)
          if (!reduced) {
            fx.lineCap = 'round'
            fx.strokeStyle = colors[i]
            for (let j = Math.min(idx, 16); j > 0; j--) {
              const v = frames[idx - j],
                w = frames[idx - j + 1]
              fx.globalAlpha = 0.7 * (1 - j / 17)
              fx.lineWidth = 18 * (1 - j / 17)
              fx.beginPath()
              fx.moveTo(v.x, v.y)
              fx.lineTo(w.x, w.y)
              fx.stroke()
            }
            fx.globalAlpha = 1
          }
          glow(fx, x, y, 27, colors[i])
          ball(fx, x, y, radius)
        })
        render(first)
        if (t >= end) finish()
        else raf = requestAnimationFrame(frame)
      }
      function finish() {
        if (done) return
        done = true
        cancelAnimationFrame(raf)
        t = end
        advance()
        stop = null
        resolve()
      }
      stop = finish
      raf = requestAnimationFrame(frame)
    })
  }
  return {
    show,
    play,
    skip() {
      stop?.()
    },
    pause() {
      paused = true
    },
    resume() {
      paused = false
    },
  }
}
