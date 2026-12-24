import { test, expect, type Page } from '@playwright/test'
import { writeFile } from 'node:fs/promises'

// Runs beside the real page so the clip borrows the cabinet's own logo and crew.
async function film(page: Page, play: 'board' | 'card') {
  await page.locator('main').click({ position: { x: 2, y: 2 }, force: true })
  return page.evaluate(async (play) => {
    const path = '/src/clips.ts'
    const { canRecord, playCard, record } = (await import(path)) as typeof import('../src/clips')
    if (!canRecord()) return
    const ctx = new AudioContext()
    await ctx.resume()
    const tap = ctx.createMediaStreamDestination()
    const tone = ctx.createOscillator()
    tone.connect(tap)
    tone.start()
    const canvas = document.createElement('canvas')
    canvas.width = 600
    canvas.height = 720
    // WebGL without a preserved buffer, exactly like the game board.
    const gl = canvas.getContext('webgl')!
    const paint = (x: number, y: number, w: number, h: number, blue: number) => {
      gl.enable(gl.SCISSOR_TEST)
      gl.scissor(x, y, w, h)
      gl.clearColor(1, blue, blue, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
    }
    const info = { title: 'All three symbols', score: 12450, venue: 3, audio: tap.stream }
    let recording
    if (play === 'board') {
      recording = record({ ...info, canvas })
      const began = performance.now()
      // Long enough that a busy computer, whose recorder starts late, still
      // catches the board.
      while (performance.now() - began < 2500) {
        const t = (performance.now() - began) / 2500
        paint(0, 0, 600, 720, 0)
        paint(280, 680 - t * 680, 40, 40, 1)
        recording.frame()
        await new Promise(requestAnimationFrame)
      }
    } else {
      const card = playCard({
        title: 'Dynamite',
        lines: [['Safe 3', 400], ['Double fuse', 'x2'], 'Clean getaway'],
        score: 800,
        venue: 4,
      })
      recording = record({ ...info, canvas: card.canvas, title: 'Dynamite', score: 800, venue: 4 })
      await card.play(recording.frame)
    }
    const clip = await recording.stop()
    const again = await recording.stop()
    const live = tap.stream.getAudioTracks()[0]!.readyState
    const bytes = new Uint8Array(await clip.blob.arrayBuffer())
    let text = ''
    for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
    return { name: clip.name, type: clip.type, same: clip === again, live, data: btoa(text) }
  }, play)
}

// Watch the finished file the way a friend would: somewhere else entirely.
async function watch(page: Page, clip: { type: string; data: string }) {
  await page.goto('/notices.txt')
  return page.evaluate(async ({ type, data }) => {
    const video = document.createElement('video')
    video.muted = true
    video.src = 'data:' + type + ';base64,' + data
    document.body.prepend(video)
    await new Promise((yes, no) => {
      video.onloadeddata = yes
      video.onerror = () => no(Error('Clip does not play: ' + video.error?.message))
    })
    const pixel = async (time: number, x: number, y: number) => {
      while (video.currentTime < time && !video.ended) await new Promise((yes) => setTimeout(yes, 16))
      const still = document.createElement('canvas')
      still.width = video.videoWidth
      still.height = video.videoHeight
      const s = still.getContext('2d')!
      s.drawImage(video, 0, 0)
      return [...s.getImageData(x, y, 1, 1).data.slice(0, 3)]
    }
    await video.play()
    // Watch for the board until the closing card, its last 2.3 seconds. A cold
    // player stutters too much to trust one exact moment.
    let inside = await pixel(0, 120, 900)
    while (inside[0] < 200 && video.currentTime < video.duration - 2.3)
      inside = await pixel(video.currentTime + 0.01, 120, 900)
    return {
      size: [video.videoWidth, video.videoHeight],
      duration: video.duration,
      inside,
      ribbon: await pixel(video.duration - 0.4, 160, 1150),
    }
  }, clip)
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('main')).toBeVisible()
})

test('a board highlight becomes a playable phone video', async ({ page }, info) => {
  const clip = await film(page, 'board')
  test.skip(!clip, 'No MediaRecorder here')
  await writeFile(info.outputPath(clip!.name), Buffer.from(clip!.data, 'base64'))
  expect(clip!.name).toMatch(/^pin-bandits-area-51-12450\.(mp4|webm)$/)
  expect(clip!.type).toMatch(/^video\/(mp4|webm)$/)
  expect(clip!.same).toBe(true)
  expect(clip!.live).toBe('live')
  const seen = await watch(page, clip!)
  expect(seen.size).toEqual([720, 1280])
  expect(seen.duration).toBeGreaterThan(2.5)
  expect(seen.duration).toBeLessThan(12)
  // The board really is in the picture, and the closing ribbon really appears.
  expect(seen.inside[0]).toBeGreaterThan(200)
  expect(seen.inside[1]).toBeLessThan(60)
  expect(seen.ribbon[0]).toBeGreaterThan(150)
  expect(seen.ribbon[1]).toBeLessThan(110)
})

test('a bonus room prints a receipt and films it', async ({ page }, info) => {
  const clip = await film(page, 'card')
  test.skip(!clip, 'No MediaRecorder here')
  await writeFile(info.outputPath(clip!.name), Buffer.from(clip!.data, 'base64'))
  const seen = await watch(page, clip!)
  expect(seen.size).toEqual([720, 1280])
  expect(seen.duration).toBeGreaterThan(5)
  expect(seen.duration).toBeLessThan(12)
  expect(seen.ribbon[0]).toBeGreaterThan(150)
})

test('cancelling lets go of every track and leaves the game audio alone', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const path = '/src/clips.ts'
    const { canRecord, record } = (await import(path)) as typeof import('../src/clips')
    if (!canRecord()) return
    const made: MediaStreamTrack[] = []
    const capture = HTMLCanvasElement.prototype.captureStream
    HTMLCanvasElement.prototype.captureStream = function (rate) {
      const stream = capture.call(this, rate)
      made.push(...stream.getTracks())
      return stream
    }
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 10
    canvas.getContext('2d')
    const recording = record({ canvas, title: 'Tag', score: 1, venue: 0 })
    recording.frame()
    recording.cancel()
    recording.cancel()
    recording.frame()
    const error = await recording.stop().then(
      () => 'finished',
      (e: Error) => e.name,
    )
    return { error, tracks: made.map((t) => t.readyState) }
  })
  test.skip(!result, 'No MediaRecorder here')
  expect(result).toEqual({ error: 'AbortError', tracks: ['ended'] })
})

test('sharing hands over a file when it can and downloads when it cannot', async ({ page }) => {
  const share = (mode: 'files' | 'dismissed' | 'none') =>
    page.evaluate(async (mode) => {
      const path = '/src/clips.ts'
      const { shareClip } = (await import(path)) as typeof import('../src/clips')
      const seen: string[] = []
      const define = (name: string, value: unknown) =>
        Object.defineProperty(navigator, name, { value, configurable: true })
      define('canShare', mode === 'none' ? undefined : () => true)
      define('share', async (data: ShareData) => {
        if (mode === 'dismissed') throw new DOMException('no', 'AbortError')
        seen.push(data.files![0]!.name, data.files![0]!.type, data.text!)
      })
      const blob = new Blob(['x'], { type: 'video/mp4' })
      const how = await shareClip({ blob, name: 'heist.mp4', type: 'video/mp4' }, 'Beat this')
      return { how, seen }
    }, mode)
  expect(await share('files')).toEqual({ how: 'shared', seen: ['heist.mp4', 'video/mp4', 'Beat this'] })
  expect((await share('dismissed')).how).toBe('cancelled')
  const download = page.waitForEvent('download')
  expect((await share('none')).how).toBe('saved')
  expect((await download).suggestedFilename()).toBe('heist.mp4')
})
