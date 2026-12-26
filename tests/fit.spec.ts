import { readFileSync } from 'node:fs'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { breathe } from './support'
import { initPhysics } from '../src/physics'
import { start, type Game } from '../src/rules'
import * as job from '../src/job'
import * as tin from '../src/tin'
import { reader } from '../worker/shots'

// What lies over what, from the narrowest phone to a laptop.
const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
const crew = tin.next(tin.blank(), job.stops)
const command = (page: Page, id: string) => page.locator(`[data-cmd="${id}"]`)
/** A job of one's own, every vault before this one cracked to the point. */
function standing(stop: number) {
  let s = job.open(2026, 0)
  while (s.stop < stop && s.state !== 'done') {
    const v = job.vault(s, cased),
      done = { ...start(v.seed, undefined, v.twist), phase: 'done', setup: v.target } as Game
    s = job.settle(s, done, cased)
    if (s.state === 'offer') s = job.pick(s, job.offer(s)[0])
  }
  return s
}
async function open(page: Page, stop: number) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const sheet = standing(stop)
  await page.addInitScript(
    (raw) => localStorage.setItem('pb-job', raw),
    JSON.stringify({
      sheet,
      told: false,
      crew,
      also: sheet.log.map(() => []),
      jobs: 2,
      books: tin.sign(tin.blank(), crew),
    }),
  )
  await page.goto('/#job')
  return errors
}
const box = async (at: Locator) => (await at.boundingBox())!

test.beforeAll(() => initPhysics())

test('the strip that asks for a chute lies over no cup, and Skip is whole on the narrowest phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const errors = await open(page, 0)
  const strip = page.locator('.pickone'),
    glass = page.locator('#board canvas')
  await expect(strip).toBeVisible({ timeout: 30000 })
  for (const [width, height] of [
    [390, 844],
    [360, 640],
    [320, 568],
    [844, 390],
    [667, 375],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height })
    const on = `${width}x${height}`
    // The cups are the last thing on the glass, and the framed one is dashed down to its edge.
    await expect
      .poll(async () => (await box(strip)).y - (await box(glass)).y - (await box(glass)).height, on)
      .toBeGreaterThan(-1)
    const { y, height: tall } = await box(strip),
      launch = await box(command(page, 'drop'))
    expect(y + tall, on).toBeLessThanOrEqual(height)
    if (width < height) expect(y + tall, on).toBeLessThanOrEqual(launch.y)
  }
  // The tap that nudges does not flash the board either.
  for (const at of [page.locator('#vault'), glass])
    expect(
      await at.evaluate((el) => getComputedStyle(el).getPropertyValue('-webkit-tap-highlight-color')),
    ).toBe('rgba(0, 0, 0, 0)')

  await page.setViewportSize({ width: 320, height: 568 })
  await command(page, 'drop').click()
  await expect(page.locator('.nudges')).toBeVisible()
  const left = await box(command(page, 'nudge:-1')),
    skip = await box(command(page, 'skip'))
  expect(left.x).toBeGreaterThanOrEqual(0)
  expect(skip.x + skip.width).toBeLessThanOrEqual(320)
  expect(left.width).toBeGreaterThanOrEqual(44)
  expect(errors).toEqual([])
})

test('the button at the foot of a card stands on a strip only while the card passes under it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 900 })
  const errors = await open(page, job.stops)
  const card = page.locator('dialog[open]'),
    row = card.locator('> .actions')
  await expect(card.locator('.press')).toBeVisible({ timeout: 30000 })
  const strip = () => row.evaluate((el) => Number(getComputedStyle(el, '::before').opacity)),
    to = (top: number) => card.evaluate((el, top) => el.scrollTo(0, top), top)
  // It has the card's own colours, for a browser that cannot tell whether anything passes.
  const paint = await row.evaluate((el) => getComputedStyle(el, '::before').backgroundImage)
  expect(paint).toMatch(/^linear-gradient\(90deg, rgb\(9, 42, 61\), rgb\(6, 27, 43\)\)$/)
  expect(await card.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0)
  expect(await strip()).toBe(0)
  await page.setViewportSize({ width: 390, height: 560 })
  await to(0)
  await expect.poll(strip).toBe(1)
  await to(9999)
  await expect.poll(strip).toBe(0)
  expect(errors).toEqual([])
})

test('Drop is whole on a phone on its side, between the bars of its browser', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 342 })
  const errors = await open(page, 2)
  const menu = page.locator('nav button:visible')
  await expect(page.locator('.jobplate')).toBeVisible({ timeout: 30000 })
  for (const [width, height] of [
    [844, 342],
    [896, 364],
    [812, 325],
    [667, 331],
  ]) {
    await page.setViewportSize({ width, height })
    const on = `${width}x${height}`
    // With the brass round it.
    const drop = await box(command(page, 'drop'))
    expect(drop.y + drop.height + 5, on).toBeLessThanOrEqual(height)
    // The menu has made room for it, and lies over nothing either.
    await expect(menu).toHaveCount(2)
    const sign = await box(page.locator('.brand'))
    for (const button of await menu.all()) {
      await expect(button, on).toBeInViewport({ ratio: 1 })
      const { x, y, width, height: tall } = await box(button)
      expect(y + tall, on).toBeLessThanOrEqual(sign.y + 8)
      expect(x + width, on).toBeLessThan((await box(page.locator('#vault'))).x)
    }
  }
  expect(errors).toEqual([])
})

test('a ring stands round a button for whoever walks with Tab, and for nobody else', async ({ page }) => {
  await page.goto('/#job')
  const first = command(page, 'job:start'),
    ring = (at: Locator) => at.evaluate((el) => getComputedStyle(el).outlineStyle)
  // The keyboard starts on this button, and nobody has touched it yet.
  await expect(first).toBeFocused({ timeout: 30000 })
  expect(await ring(first)).toBe('none')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(first).toBeFocused()
  expect(await ring(first)).toBe('solid')
  // It goes along to the next card, until somebody taps.
  await page.keyboard.press('Enter')
  await expect(page.locator('.jobplate')).toBeVisible()
  await command(page, 'options').focus()
  await breathe(page)
  await page.keyboard.press('Enter')
  const close = page.locator('dialog[open] [data-cmd="close"]')
  await expect(close).toBeFocused()
  expect(await ring(close)).toBe('solid')
  await breathe(page)
  await close.click()
  await breathe(page)
  await command(page, 'options').click()
  await expect(close).toBeFocused()
  expect(await ring(close)).toBe('none')
})
