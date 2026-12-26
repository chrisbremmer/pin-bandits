import { test, expect, type Page } from '@playwright/test'
import { initPhysics } from '../src/physics'
import { advance, start } from '../src/rules'

const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const venues = ['Midnight Bank', 'Neon Vegas', 'Pirate', 'Area 51', 'Underworld']
test.beforeAll(() => initPhysics())

async function open(page: Page, hash = '') {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/' + hash)
  await expect(command(page, 'drop')).toBeVisible({ timeout: 15000 })
  return errors
}
async function settled(page: Page) {
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(200)
}
const score = async (page: Page) => Number((await page.locator('#score').innerText()).replace(/\D/g, ''))

for (const direction of [-1, 1] as const)
  test(
    'a ' + (direction < 0 ? 'left' : 'right') + ' nudge scores the ball that was nudged',
    async ({ page }) => {
      const errors = await open(page, '#pb3.0.2363akz')
      await page.keyboard.press('2')
      await page.keyboard.press('ArrowLeft')
      await command(page, 'drop').click()
      await expect(page.locator('.nudges')).toBeVisible()
      // A keyboard player is told which keys to use, and sees the button go down.
      await expect(page.locator('.nudges kbd')).toBeVisible()
      await page.keyboard.press(direction < 0 ? 'ArrowLeft' : 'ArrowRight')
      await expect(command(page, 'nudge:' + direction)).toHaveClass(/hit/)
      // A second press must not replace the first.
      await page.keyboard.press(direction < 0 ? 'ArrowRight' : 'ArrowLeft')
      await settled(page)
      const expected = advance(start(0), { type: 'drop', lane: 1, rail: -1, nudge: direction }).setup
      await expect.poll(() => score(page), { timeout: 5000 }).toBe(expected)
      expect(errors).toEqual([])
    },
  )

test('touch nudge buttons are large and act during flight', async ({ browser, baseURL }) => {
  const page = await browser.newPage({ baseURL, viewport: { width: 360, height: 640 }, hasTouch: true })
  await open(page, '#pb3.0.2363akz')
  await command(page, 'drop').tap()
  const right = command(page, 'nudge:1')
  const box = (await right.boundingBox())!
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  await right.tap()
  await settled(page)
  const expected = advance(start(0), { type: 'drop', lane: 2, rail: 1, nudge: 1 }).setup
  await expect.poll(() => score(page), { timeout: 5000 }).toBe(expected)
  await page.close()
})

test('pick every location', async ({ page }) => {
  const errors = await open(page)
  for (const [i, name] of venues.entries()) {
    await command(page, 'places').click()
    await expect(page.locator('dialog .place')).toHaveCount(5)
    await expect(command(page, 'venue:' + i)).toContainText(name)
    await command(page, 'venue:' + i).click()
    await expect(page.locator('#app')).toHaveAttribute('data-venue', String(i))
  }
  expect(errors).toEqual([])
})

test('pursuit runs to its third fork, or to the second crash, and closes with a receipt', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const errors = await open(page)
  await command(page, 'practice').click()
  await command(page, 'try:getaway').click()
  await command(page, 'chase').click()
  const receipt = page.locator('dialog[open] .total')
  let steers = 0
  for (; steers < 3; steers++) {
    await settled(page)
    // Two crashes end the chase early.
    if (await receipt.isVisible()) break
    await page.locator('.pb-forks button').first().click()
  }
  await expect(receipt).toBeVisible({ timeout: 15000 })
  expect(steers).toBeGreaterThanOrEqual(2)
  if (steers < 3) await expect(page.locator('#room')).toContainText('Nabbed')
  expect(errors).toEqual([])
})

test('wardrobe, sound switches and help open without losing the heist', async ({ page }) => {
  const errors = await open(page)
  await command(page, 'drop').click()
  await settled(page)
  // The score drums keep rolling briefly after the ball is down.
  await page.waitForTimeout(700)
  const before = await score(page)
  await command(page, 'wardrobe').click()
  await expect(page.locator('dialog [data-cmd^="wear:"]')).not.toHaveCount(0)
  await page.locator('dialog .close').click()
  await command(page, 'options').click()
  await page.uncheck('#music')
  await page.uncheck('#effects')
  await page.locator('dialog .close').click()
  await command(page, 'options').click()
  await expect(page.locator('#music')).not.toBeChecked()
  await page.locator('dialog .close').click()
  await command(page, 'guide').click()
  await page.locator('dialog .close').click()
  expect(await score(page)).toBe(before)
  await expect(page.locator('.balls .full')).toHaveCount(3)
  expect(errors).toEqual([])
})

for (const [width, height] of [
  [360, 640],
  [390, 844],
  [844, 390],
  [1366, 768],
  [1920, 1080],
])
  test('controls stay on screen at ' + width + '×' + height, async ({ browser, baseURL }) => {
    const page = await browser.newPage({ baseURL, viewport: { width, height } })
    await open(page)
    for (const el of await page.locator('nav button, .launch, .tilt button, #vault, .scorebox').all()) {
      const box = (await el.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(-1)
      expect(box.y).toBeGreaterThanOrEqual(-1)
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1)
      expect(box.y + box.height).toBeLessThanOrEqual(height + 1)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.close()
  })

test('a whirlpool is drawn as wide as it catches, fresh and spent', async ({ page }) => {
  await page.goto('/')
  const [catches, fresh, spent] = await page.evaluate(async () => {
    const [art, { fit }] = await Promise.all([
      import(/* @vite-ignore */ String('/src/board-art.ts')),
      import(/* @vite-ignore */ String('/src/tricks.ts')),
    ])
    const pool = fit(2, 0).find((p: { kind?: string }) => p.kind === 'vortex')
    /** How far from its middle a stamp has any paint. */
    const reach = ({ canvas, half }: { canvas: HTMLCanvasElement; half: number }) => {
      const w = canvas.width,
        { data } = canvas.getContext('2d')!.getImageData(0, 0, w, w)
      let far = 0
      for (let i = 0; i < w * w; i++)
        if (data[i * 4 + 3] > 8)
          far = Math.max(far, Math.hypot((i % w) + 0.5 - w / 2, Math.floor(i / w) + 0.5 - w / 2))
      return (far * 2 * half) / w
    }
    return [pool.r, reach(art.machine(pool, 2)), reach(art.husk(pool, 2))]
  })
  expect(Math.abs(fresh - catches)).toBeLessThan(1)
  expect(Math.abs(spent - catches)).toBeLessThan(1)
})
