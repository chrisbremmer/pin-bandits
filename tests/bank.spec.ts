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
  await command(page, 'drop').click()
  // Paying the buy-in must never read as free play.
  await expect(command(page, 'skip')).toBeVisible()
  await expect(page.locator('.stake')).toHaveCount(0)
  await expect(page.locator('.meters')).toBeVisible()
  await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(250)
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

for (const [width, height] of [
  [390, 844],
  [844, 390],
  [1366, 768],
])
  test(`the doors say their odds for chips and for points at ${width} × ${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height })
    const errors = await open(page)
    const odds = page.locator('.doorlist .door .odds')
    const readable = async () => {
      await expect(odds).toHaveCount(await page.locator('.doorlist .door').count())
      await expect(page.locator('dialog .fine')).toHaveText(/^Counted over 20,000 plays/)
      // One line each, so no door grows.
      for (const el of await odds.all()) expect((await el.boundingBox())!.height).toBeLessThan(24)
    }
    for (let i = 0; i < 4; i++) await drop(page)
    const score = Number(await page.locator('#score').textContent())
    const says =
      score < bank.winsAt(100)
        ? /^Wins chips /
        : score < 1100
          ? /^Doubles your buy-in /
          : /^Pays [\d,]+ or more/
    await expect(odds.first()).toHaveText(says)
    await expect(page.locator('.bet p')).toHaveText(
      score < bank.winsAt(100) ? `${bank.winsAt(100) - score} more points win chips.` : /^You are ahead/,
    )
    await readable()
    // The same vault again is free play, and nothing rides on it.
    await command(page, 'choose:getaway').click()
    await expect(command(page, 'drop')).toBeVisible()
    await page.waitForTimeout(250)
    await drop(page)
    await command(page, 'rematch').click()
    await expect(page.locator('.stake.free')).toBeVisible()
    await page.waitForTimeout(250)
    for (let i = 0; i < 4; i++) await drop(page)
    await expect(odds.first()).toHaveText(/^Pays [\d,]+ or more half of the time$/)
    await expect(page.locator('.bet')).toHaveCount(0)
    await readable()
    expect(errors).toEqual([])
  })

test('the longest odds a door can print fit one line on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  const errors = await open(page)
  for (let i = 0; i < 4; i++) await drop(page)
  const odds = page.locator('.doorlist .door .odds').first()
  const lines = (text: string) =>
    odds.evaluate((el, text) => {
      el.textContent = text
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getClientRects().length
    }, text)
  expect(await lines('Doubles your buy-in about 4 times in 5')).toBe(1)
  expect(await lines('Pays 1,370 or more half of the time')).toBe(1)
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

const runLog = (page: Page): Promise<{ seed: number; actions: { nudge?: number }[] }> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('pb-run')!))

test('refreshing cannot take back a nudge', async ({ page }) => {
  await open(page)
  await command(page, 'drop').click()
  await command(page, 'nudge:1').click()
  await expect.poll(async () => (await runLog(page)).actions[0].nudge).toBe(1)
  const { seed, actions } = await runLog(page)
  await page.reload()
  const { advance, start } = await import('../src/rules')
  const { initPhysics } = await import('../src/physics')
  await initPhysics()
  const expected = advance(start(seed), actions[0] as never).setup
  await expect(page.locator('#score')).toHaveText(String(expected).padStart(4, '0'), { timeout: 15000 })
})

test('closing the page on the last shot still shows and records the result', async ({ page }) => {
  await open(page)
  for (let i = 0; i < 4; i++) await drop(page)
  await command(page, 'choose:getaway').click()
  await expect(command(page, 'drop')).toBeVisible()
  await page.waitForTimeout(250)
  await command(page, 'drop').click()
  await expect(command(page, 'skip')).toBeVisible()
  await page.reload()
  await expect(page.locator('dialog .paid')).toBeVisible({ timeout: 15000 })
  const b = await saved(page)
  expect([b.heists, b.ride]).toEqual([1, null])
  expect(await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('pin-')))).toBe(true)
  await page.reload()
  await expect(command(page, 'drop')).toBeVisible({ timeout: 15000 })
  expect((await saved(page)).chips).toBe(b.chips)
})

test('two tabs share one bank and one heist', async ({ page, context }) => {
  await open(page)
  for (let i = 0; i < 4; i++) await drop(page)
  await command(page, 'choose:getaway').click()
  await expect(command(page, 'drop')).toBeVisible()
  await page.waitForTimeout(250)
  await drop(page)
  await expect(page.locator('dialog .paid')).toBeVisible({ timeout: 15000 })
  const other = await context.newPage()
  await other.emulateMedia({ reducedMotion: 'reduce' })
  await other.goto('/')
  await expect(command(other, 'drop')).toBeVisible({ timeout: 15000 })
  await drop(other)
  await drop(other)
  const { chips, ride } = await saved(other)
  await page.bringToFront()
  await command(page, 'fresh').click()
  // The first tab joins the heist already on the table instead of refunding it.
  await expect(page.locator('.balls .full')).toHaveCount(2)
  const after = await saved(page)
  expect([after.chips, after.ride]).toEqual([chips, ride])
})

test('practice cannot walk away from chips on the table', async ({ page }) => {
  await open(page)
  await drop(page)
  await command(page, 'practice').click()
  await command(page, 'try:wheel').click()
  await command(page, 'places').click()
  await command(page, 'venue:2').click()
  await expect(page.locator('dialog[open]')).toContainText('stay in the vault')
  await command(page, 'close').last().click()
  await page.locator('#controls [data-cmd=leave]').click()
  await expect(page.locator('.balls .full')).toHaveCount(3)
  expect((await saved(page)).ride).not.toBeNull()
})

test('a run replaced while paused plays on', async ({ page }) => {
  await open(page)
  await command(page, 'drop').click()
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    Object.defineProperty(document, 'hidden', { value: false, configurable: true })
  })
  await expect(page.locator('dialog[open]')).toContainText('Paused')
  await page.evaluate(() => (location.hash = '#pb3.broken'))
  await expect(page.locator('dialog[open]')).toContainText('Unknown challenge')
  await command(page, 'fresh').click()
  await page.waitForTimeout(250)
  await drop(page)
})
