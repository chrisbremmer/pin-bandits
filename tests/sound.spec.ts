import { test, expect, type Page } from '@playwright/test'

type Sound = typeof import('../src/sound')
declare global {
  interface Window {
    media: Sound
    meter: () => number
  }
}

// A plain same-origin page keeps the game's own calls out of the measurement.
async function studio(page: Page) {
  await page.goto('/notices.txt')
  await page.evaluate(async () => {
    const path = '/src/sound.ts'
    window.media = (await import(path)) as Sound
    document.body.innerHTML = '<button>Unlock</button>'
    document.querySelector('button')!.onclick = () => window.media.sound.unlock()
  })
}
async function listen(page: Page) {
  await expect.poll(() => page.evaluate(() => !!window.media.sound.stream())).toBe(true)
  await page.evaluate(() => {
    const ctx = new AudioContext()
    const meter = ctx.createAnalyser()
    ctx.createMediaStreamSource(window.media.sound.stream()!).connect(meter)
    const data = new Float32Array(meter.fftSize)
    window.meter = () => {
      meter.getFloatTimeDomainData(data)
      return Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length)
    }
  })
}
const loudest = (page: Page, ms: number) =>
  page.evaluate(async (ms) => {
    let top = 0
    const end = performance.now() + ms
    while (performance.now() < end) {
      top = Math.max(top, window.meter())
      await new Promise((r) => setTimeout(r, 15))
    }
    return top
  }, ms)

test('music and effects start after a tap, toggle separately and pause', async ({ page, browserName }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await studio(page)
  const locked = await page.evaluate(() => {
    window.media.sound.play('boom')
    return window.media.sound.stream() === undefined
  })
  expect(locked).toBe(true)

  await page.getByRole('button').click()
  await listen(page)
  await expect.poll(() => loudest(page, 200), { timeout: 10000 }).toBeGreaterThan(0.01)

  await page.evaluate(() => window.media.sound.setMusic(false))
  await page.waitForTimeout(1200)
  expect(await loudest(page, 300)).toBeLessThan(0.001)
  await page.evaluate(() => window.media.sound.play('boom'))
  expect(await loudest(page, 400)).toBeGreaterThan(0.03)

  await page.evaluate(() => window.media.sound.setEffects(false))
  await page.waitForTimeout(400)
  await page.evaluate(() => window.media.sound.play('boom'))
  expect(await loudest(page, 300)).toBeLessThan(0.001)

  await page.evaluate(() => {
    window.media.sound.setEffects(true)
    window.media.sound.setMusic(true)
  })
  await expect.poll(() => loudest(page, 200)).toBeGreaterThan(0.01)
  await page.evaluate(() => window.media.sound.pause())
  await page.waitForTimeout(400)
  await page.evaluate(() => window.media.sound.play('boom'))
  expect(await loudest(page, 300)).toBeLessThan(0.001)
  await page.evaluate(() => window.media.sound.resume())
  await expect.poll(() => loudest(page, 200)).toBeGreaterThan(0.01)

  await page.evaluate(() => window.media.sound.setMusic(false))
  await studio(page)
  expect(await page.evaluate(() => [window.media.sound.music, window.media.sound.effects])).toEqual([
    false,
    true,
  ])
  expect(errors).toEqual([])
})

test('every cue and a five-ball pile-up stay clear of clipping in the real mixer', async ({ page }) => {
  await studio(page)
  const report = await page.evaluate(async () => {
    const path = '/src/media/cues.ts'
    const { align, cues, loudness, peak, render } = (await import(path)) as typeof import('../src/media/cues')
    const { applyMood, moodOf, wire } = window.media
    const rate = 48000
    const reel = await new OfflineAudioContext(1, 1, rate).decodeAudioData(
      await (await fetch('/src/media/foley.mp3')).arrayBuffer(),
    )
    const foley = align(reel.getChannelData(0), rate)
    type Name = keyof typeof cues
    const mix = async (list: { name: Name; at: number }[], seconds: number) => {
      const ctx = new OfflineAudioContext(1, Math.ceil(rate * (seconds + 1)), rate)
      const rig = wire(ctx)
      applyMood(rig, moodOf('setup', 0), 0, 0)
      for (const { name, at } of list) {
        const data = render(name, rate / 2, foley),
          buffer = ctx.createBuffer(1, data.length, rate / 2),
          source = ctx.createBufferSource()
        buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0)
        source.buffer = buffer
        source.connect(rig.effects)
        source.start(1 + at)
      }
      // The first second lets the limiter settle, as it has in a running game.
      return (await ctx.startRendering()).getChannelData(0).subarray(rate)
    }
    const each: Record<string, { peak: number; miss: number }> = {}
    for (const name of Object.keys(cues) as Name[]) {
      const x = await mix([{ name, at: 0 }], cues[name].length)
      each[name] = { peak: peak(x), miss: Math.abs(loudness(x, rate) - cues[name].level) }
    }
    const pile = await mix(
      (['boom', 'crash', 'fanfare', 'blast', 'cannon'] as const).flatMap((name) => [
        { name, at: 0 },
        { name, at: 0.02 },
      ]),
      2,
    )
    return { each, pile: peak(pile), shift: foley.shift }
  })
  expect(Math.abs(report.shift)).toBeLessThan(0.08)
  for (const [name, cue] of Object.entries(report.each)) {
    expect(cue.peak, name).toBeGreaterThan(0.05)
    expect(cue.peak, name).toBeLessThan(0.75)
    // Engines grip the loudest hits slightly differently.
    expect(cue.miss, name).toBeLessThan(3)
  }
  expect(report.pile).toBeLessThan(0.98)
})
