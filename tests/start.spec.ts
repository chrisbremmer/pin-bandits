import { test, expect, type Page } from '@playwright/test'
test('open the cabinet', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle(/Pin Bandits/)
  await expect(page.locator('main')).toBeVisible()
})

test.describe('somebody who has never played', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  const card = (page: Page) => page.locator('dialog[open] .intro')

  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [667, 375],
    [1366, 768],
  ])
    test(`gets one short card at ${width} × ${height}, once`, async ({ page }) => {
      await page.setViewportSize({ width, height })
      await page.goto('/')
      await expect(card(page).locator('li')).toHaveCount(4, { timeout: 20000 })
      await expect(page.locator('dialog .target')).toContainText('Score over 750 to win chips')
      const go = page.locator('dialog [data-cmd=close].red')
      await expect(go).toBeInViewport({ ratio: 1 })
      const over = await page
        .locator('dialog')
        .evaluate((d) => [d.scrollWidth - d.clientWidth, d.scrollHeight - d.clientHeight])
      expect(
        over.every((n) => n <= 1),
        'nothing to scroll: ' + over,
      ).toBe(true)
      await go.click()
      await expect(page.locator('dialog')).not.toBeVisible()
      const ticket = page.locator('.ticket small')
      await expect(ticket).toHaveText('Win over 750 ×2 at 1,100')
      expect(await ticket.evaluate((t) => t.scrollWidth <= t.clientWidth + 1 && t.clientHeight < 40)).toBe(
        true,
      )
      await page.reload()
      await expect(page.locator('[data-cmd=drop]')).toBeVisible({ timeout: 20000 })
      await expect(card(page)).toHaveCount(0)
    })
})
