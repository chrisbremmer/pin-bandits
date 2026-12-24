import { test, expect } from '@playwright/test'
test('open the cabinet', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveTitle(/Pin Bandits/)
  await expect(page.locator('main')).toBeVisible()
})
