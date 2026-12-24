import { expect, test } from '@playwright/test'
import { wares } from '../src/bank'

const ids = wares.filter((w) => w.kind === 'ball').map((w) => w.id)

test('every ball for sale has its own offline picture', async ({ page }) => {
  await page.goto('/')
  const icons = await page.evaluate(async (ids) => {
    const { ballIcon } = await import('/src/balls.ts' as string)
    return [...ids, 'nonsense', 'constructor'].map((id) => ballIcon(id) as string)
  }, ids)
  const [chrome] = icons
  expect(new Set(icons.slice(0, ids.length)).size).toBe(ids.length)
  for (const html of icons) expect(html).toMatch(/^<img src="data:image\/png;base64,[^"]+" /)
  // Anything unknown, including inherited object keys, is chrome.
  expect(icons.slice(ids.length)).toEqual([chrome, chrome])
})

test('the ball worn changes the picture and nothing that scores', async ({ page }) => {
  await page.goto('/')
  const seen = await page.evaluate(async (ids) => {
    const { createBoard } = await import('/src/board.ts' as string)
    const { initPhysics, shoot } = await import('/src/physics.ts' as string)
    await initPhysics()
    const host = document.createElement('div')
    host.style.cssText = 'position:relative;width:390px;height:468px'
    document.body.append(host)
    const board = await createBoard(host, () => {})
    const canvas = host.querySelector('canvas')!
    const out: { ledger: string; queued: string }[] = []
    for (const [step, theme, gold] of [
      [0, 'setup', -1],
      [8, 'gold', 3],
    ] as const)
      for (const ball of ids) {
        const lanes: number[] = gold < 0 ? [1] : [0, 1, 2, 3, 4]
        board.show({ seed: 4, step, lanes, rail: 1, tags: [], hits: [], gold, theme, reduced: true, ball })
        const [w, h] = [canvas.width / 600, canvas.height / 720]
        const x = gold < 0 ? 200 : 300
        const data = canvas.getContext('2d')!.getImageData((x - 14) * w, 32 * h, 28 * w, 28 * h).data
        const fx: unknown[] = []
        const paths = lanes.map((lane: number) => shoot(4, step, lane, 1))
        const played = board.play(paths, () => {}, { onFX: (f: unknown) => fx.push(f) })
        board.skip()
        await played
        out.push({ ledger: JSON.stringify(fx), queued: data.join() })
      }
    return out
  }, ids)
  const setup = seen.slice(0, ids.length),
    gold = seen.slice(ids.length)
  expect(setup[0].ledger.length).toBeGreaterThan(100)
  for (const part of [setup, gold]) expect(new Set(part.map((s) => s.ledger)).size).toBe(1)
  expect(new Set(setup.map((s) => s.queued)).size).toBe(ids.length)
  // The golden volley is gold whatever is worn.
  expect(new Set(gold.map((s) => s.queued)).size).toBe(1)
})
