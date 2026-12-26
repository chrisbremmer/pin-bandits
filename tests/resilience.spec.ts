import { test, expect } from '@playwright/test'
import { breathe } from './support'

test('invalid link, blocked storage, rapid input and interrupted flights', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new Error('blocked')
      },
    })
  })
  await page.goto('/#invalid')
  await expect(page.locator('dialog h2')).toHaveText('Unknown challenge', { timeout: 15000 })
  await page.locator('[data-cmd=fresh]').click()
  await page.locator('[data-cmd=options]').click()
  await page.fill('#code', 'Heist #pb3.0.2363akz')
  await page.locator('[data-cmd=join]').click()
  await expect(page.locator('#best')).toContainText('Rival')
  await page.keyboard.press('2')
  await page.keyboard.press('ArrowLeft')
  await page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>('[data-cmd=drop]')!
    button.click()
    button.click()
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(page.locator('dialog h2')).toHaveText('Paused')
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: false })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await breathe(page)
  await page.locator('[data-cmd=resume]').click()
  await expect(page.locator('.balls .full')).toHaveCount(3, { timeout: 15000 })
  await expect(page.locator('#score')).not.toHaveText('0000')
})

test('reduced motion and practice preserve a regular run', async ({ page }) => {
  await page.goto('/')
  await page.locator('[data-cmd=options]').click()
  await page.check('#motion')
  await page.locator('dialog .close').click()
  await page.locator('[data-cmd=drop]').click()
  await expect(page.locator('.balls .full')).toHaveCount(3, { timeout: 15000 })
  const score = await page.locator('#score').textContent()
  // The cabinet ignores taps for a moment after a ball lands.
  await page.waitForTimeout(200)
  await page.locator('nav [data-cmd=practice]').click()
  await page.locator('[data-cmd="try:diamond"]').click()
  await page.locator('.pb-tool').first().click()
  await page.locator('.pb-spin').click()
  // A lucky respin can open the next tool choice instead.
  await expect(page.locator('.pb-spin:enabled, .pb-tool:enabled').first()).toBeVisible()
  await page.locator('#controls [data-cmd=leave]').click()
  await expect(page.locator('#score')).toHaveText(score!)
  await expect(page.locator('.balls .full')).toHaveCount(3)
})
