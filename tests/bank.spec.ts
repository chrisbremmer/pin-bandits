import { test, expect, type Page } from '@playwright/test'
import * as bank from '../src/bank'

const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const saved = (page: Page): Promise<bank.Bank> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('pb-bank') ?? 'null'))
const shown = async (page: Page) => (await page.locator('#chips').textContent())!

async function open(page: Page, with_: Partial<bank.Bank> = {}, hash = '') {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(
    (raw) => {
      if (!localStorage.getItem('pb-bank')) localStorage.setItem('pb-bank', raw)
    },
    bank.dump({ ...bank.opening(), ...with_ }),
  )
  await page.goto('/' + hash)
  await expect(page.locator('#chips b').first()).toBeVisible({ timeout: 15000 })
  return errors
}
async function drop(page: Page) {
  await command(page, 'drop').click()
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(250)
}

test('a heist charges the buy-in, offers one double and pays by score', async ({ page }) => {
  const errors = await open(page)
  await command(page, 'stake:1').click()
  await expect(page.locator('.ticket')).toContainText('250')
  await drop(page)
  await expect.poll(() => shown(page)).toBe('750')
  await expect(page.locator('.stake')).toHaveCount(0)
  for (let i = 0; i < 3; i++) await drop(page)
  await command(page, 'raise').click()
  await expect(page.locator('.riding')).toContainText('500')
  await expect(command(page, 'raise')).toHaveCount(0)
  await command(page, 'choose:getaway').click()
  // The double-tap guard starts once the launch button is back.
  await expect(command(page, 'drop')).toBeVisible()
  await page.waitForTimeout(250)
  await drop(page)
  await expect(page.locator('dialog .paid')).toBeVisible({ timeout: 15000 })
  const points = Number((await page.locator('dialog .total').innerText()).replace(/\D/g, ''))
  const b = await saved(page)
  expect(b.chips).toBe(500 + 2 * bank.payout(250, points))
  expect(b.ride).toBeNull()
  expect(b.heists).toBe(1)
  await expect.poll(() => shown(page)).toBe(bank.chips(b.chips))
  // The same board again is only for points.
  await command(page, 'rematch').click()
  await expect(page.locator('.stake.free')).toBeVisible()
  await drop(page)
  expect((await saved(page)).chips).toBe(b.chips)
  expect(errors).toEqual([])
})

test('a refresh resumes the same heist and never charges or rerolls', async ({ page }) => {
  const errors = await open(page)
  await drop(page)
  await drop(page)
  const score = await page.locator('#score').textContent()
  const before = await saved(page)
  await page.reload()
  await expect(page.locator('#score')).toHaveText(score!, { timeout: 15000 })
  await expect(page.locator('.balls .full')).toHaveCount(2)
  expect(await saved(page)).toEqual(before)
  // A challenge link opened now waits its turn.
  await page.evaluate(() => (location.hash = '#pb3.0.2363akz'))
  await expect(page.locator('dialog[open]')).toContainText('Challenge waiting')
  await command(page, 'close').last().click()
  await expect(page.locator('#score')).toHaveText(score!)
  expect(errors).toEqual([])
})

test('leaving forfeits the buy-in only after saying so', async ({ page }) => {
  await open(page)
  await drop(page)
  await command(page, 'places').click()
  await command(page, 'venue:3').click()
  await expect(page.locator('dialog[open]')).toContainText('100 chips stay in the vault')
  expect((await saved(page)).ride).not.toBeNull()
  await command(page, 'forfeit:venue:3').click()
  await expect(page.locator('#app')).toHaveAttribute('data-venue', '3')
  const b = await saved(page)
  expect([b.chips, b.ride]).toEqual([900, null])
})

test('the house always restakes an empty pocket', async ({ page }) => {
  await open(page, { chips: 20 })
  await command(page, 'topup').click()
  await expect.poll(() => shown(page)).toBe('500')
  await expect(command(page, 'drop')).toBeVisible()
})

test('daily gift, crate, odds and the Fence', async ({ page }) => {
  const errors = await open(page, { chips: 5000 })
  await page.locator('.purse').click()
  await command(page, 'daily').click()
  await expect(command(page, 'daily')).toHaveCount(0)
  expect((await saved(page)).chips).toBe(5200)
  await command(page, 'odds').click()
  for (const n of Object.values(bank.odds)) await expect(page.locator('dialog')).toContainText(n + '%')
  await command(page, 'bank').last().click()
  await command(page, 'crate').click()
  await expect(page.locator('dialog .actions button').last()).toBeVisible({ timeout: 8000 })
  expect((await saved(page)).crates).toBe(0)
  await command(page, 'close').last().click()
  await page.locator('.purse').click()
  await command(page, 'fence').click()
  await expect(command(page, 'buy:finish-midas')).toBeDisabled()
  const owned = (await saved(page)).owned.includes('finish-copper')
  await command(page, (owned ? 'use:' : 'buy:') + 'finish-copper').click()
  await expect(page.locator('#app')).toHaveAttribute('data-finish', 'copper')
  await page.reload()
  await expect(page.locator('#app')).toHaveAttribute('data-finish', 'copper', { timeout: 15000 })
  expect(errors).toEqual([])
})

for (const [width, height] of [
  [360, 640],
  [844, 390],
  [1366, 768],
])
  test('a rich bank fits at ' + width + '×' + height, async ({ page }) => {
    await page.setViewportSize({ width, height })
    await open(page, { chips: 2_345_678, stake: 1_000_000 })
    for (const el of await page.locator('.stake button, .scorebox, #chips b, .launch').all()) {
      const box = (await el.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(-1)
      expect(box.y).toBeGreaterThanOrEqual(-1)
      expect(box.x + box.width).toBeLessThanOrEqual(width + 1)
      expect(box.y + box.height).toBeLessThanOrEqual(height + 1)
    }
    expect(await page.locator('.ticket b').evaluate((x) => x.scrollWidth <= x.clientWidth + 1)).toBe(true)
  })
