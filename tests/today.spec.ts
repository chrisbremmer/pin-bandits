// Today's job against the real local server in demo mode, so this file runs its
// own, on a file of its own. Run `npm run build` first.
import { test, expect, type Locator, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const phone = { width: 390, height: 844 }
const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]:visible').first()
const dialog = (page: Page) => page.locator('dialog[open]')
const errors: string[] = []
test.beforeEach(({ page }) => {
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.message))
})
test.afterEach(() => expect(errors).toEqual([]))

test.describe('with a league', () => {
  test.setTimeout(180000)
  let server: ChildProcess
  let base = ''
  let dir = ''
  test.beforeAll(async () => {
    test.skip(!existsSync('dist/index.html'), 'Run npm run build first')
    dir = mkdtempSync(join(tmpdir(), 'pb-today-'))
    server = spawn(process.execPath, ['--import', 'tsx', 'server/party.mjs', '--demo', '--port', '0'], {
      env: {
        ...process.env,
        HOST: '127.0.0.1',
        LEAGUE_DATA: join(dir, 'demo.json'),
        LEAGUE_LOOKOUT_MINUTES: '0',
      },
    })
    base = await new Promise<string>((resolve, reject) => {
      let text = ''
      server.stdout!.on('data', (chunk) => {
        const url = /http:\/\/127\.0\.0\.1:\d+/.exec((text += chunk))
        if (url) resolve(url[0])
      })
      server.on('exit', () => reject(Error('The server stopped')))
    })
  })
  test.afterAll(async () => {
    if (server && server.exitCode === null)
      await new Promise((resolve) => {
        server.once('exit', resolve)
        server.kill()
      })
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  /** One settled input, as tests/journey.spec.ts makes them. */
  async function perform(page: Page, control: Locator) {
    await control.click()
    await page.locator('[data-cmd="skip"]:visible').evaluateAll((nodes) => {
      if (!document.querySelector('dialog[open]')) (nodes[0] as HTMLButtonElement | undefined)?.click()
    })
    await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
    await page.waitForTimeout(200)
  }
  async function getaway(page: Page) {
    await perform(page, command(page, 'choose:getaway'))
    await perform(page, command(page, 'drop'))
  }
  /** What the ordinary game keeps. Today's job may add its own two entries and nothing else. */
  const books = (page: Page) =>
    page.evaluate(() =>
      JSON.stringify(
        Object.entries(localStorage)
          .filter(([key]) => !['pb-league', 'pb-today'].includes(key))
          .sort(),
      ),
    )
  const purse = (page: Page) =>
    page.evaluate(() => {
      const { chips, heists } = JSON.parse(localStorage.getItem('pb-bank') ?? '{}')
      return { chips, heists }
    })

  test('a day from the first visit to the end, on a phone', async ({ browser }) => {
    const context = await browser.newContext({ viewport: phone, hasTouch: true, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.on('pageerror', (e) => errors.push(e.message))

    // Somebody who has played before, so the bank has something in it to protect.
    await page.addInitScript(() => localStorage.setItem('pb-intro', '1'))
    await page.goto(base)
    await expect(command(page, 'today:open')).toContainText('New vault today', { timeout: 30000 })
    await expect(command(page, 'today:open')).toBeInViewport({ ratio: 1 })
    const [before, held] = [await books(page), await purse(page)]
    const chips = await page.locator('#chips').textContent()

    // First use: a name is on offer, and the house crew is one tap.
    await command(page, 'today:open').click()
    await expect(page.locator('#alias')).toHaveValue(/^\w+ \w+$/)
    await page.locator('#alias').fill('Test Magpie')
    await command(page, 'today:house').click()
    await expect(dialog(page).locator('.track .now')).toContainText('Blind run')
    await expect(dialog(page).locator('.ladder tr')).toHaveCount(3)
    await expect(command(page, 'today:blind')).toBeInViewport({ ratio: 1 })
    // Sealed: who has been in, and no scores.
    await dialog(page).getByText('The crew today').click()
    await expect(dialog(page).locator('.crew').first()).toContainText('been in')
    await expect(dialog(page).locator('.crew').first().locator('td')).not.toContainText([/\d{3}/])

    // The blind run, with a refresh in the middle.
    await command(page, 'today:blind').click()
    await expect(page.locator('#best')).toHaveText('Blind run')
    await expect(page.locator('.brief')).toHaveCount(0)
    await perform(page, command(page, 'drop'))
    const score = await page.locator('#score').textContent()
    const left = await page.locator('.balls .full').count()
    await page.reload()
    await expect(page.locator('#best')).toHaveText('Blind run', { timeout: 30000 })
    await expect(page.locator('#score')).toHaveText(score!)
    await expect(page.locator('.balls .full')).toHaveCount(left)
    // And a walk back to the paper, which keeps the place too.
    await command(page, 'frame:exit').click()
    await command(page, 'today:resume').click()
    await expect(page.locator('#score')).toHaveText(score!)
    for (let i = 0; i < left; i++) await perform(page, command(page, 'drop'))
    await getaway(page)
    await expect(page.locator('#block')).toContainText('Pin Bandits', { timeout: 30000 })
    const blind = (await dialog(page).locator('.haul').innerText()).split('\n')[0]
    expect(await page.locator('#block').innerText()).toContain('Blind ' + blind)
    // The table is open now.
    await expect(dialog(page).locator('.crew .you')).toContainText(blind)
    await expect(dialog(page).locator('.crew')).not.toContainText('been in')

    // The evening edition.
    await command(page, 'today:case').click()
    await expect(dialog(page).locator('.map .ink').first()).toBeAttached()
    const shots = dialog(page).locator('.shots button')
    expect(await shots.count()).toBeGreaterThan(2)
    await expect(dialog(page).locator('.shots')).toContainText('stand-in')
    // Planned, drop by drop.
    for (let i = 0; i < left + 1; i++) {
      await command(page, 'today:tab:' + i).click()
      await page.locator('[data-cmd^="today:pin:"]').click()
    }
    await expect(dialog(page).locator('.foot')).toContainText(`${left + 1} of ${left + 1} drops`)
    const planned = (await dialog(page).locator('.foot b').innerText()).replace(/\D/g, '')

    // The inside job, played to the plan. What the paper printed is what happens.
    await command(page, 'today:inside').click()
    await expect(page.locator('#best')).toHaveText('Inside job')
    await expect(page.locator('.brief')).toBeInViewport({ ratio: 1 })
    await expect(command(page, 'drop')).toBeInViewport({ ratio: 1 })
    await expect(page.locator('.brief .planned')).toHaveCount(1)
    for (let i = 0; i < left + 1; i++) {
      const cells = await page.locator('.cells > span').count()
      const at = await page
        .locator('.cells > span')
        .evaluateAll((all) => all.findIndex((c) => c.classList.contains('planned')))
      expect(at).toBeGreaterThanOrEqual(0)
      const nudge = cells === 1 ? 0 : at - 1
      if (!nudge) await perform(page, command(page, 'drop'))
      else {
        await command(page, 'drop').click()
        await page.locator(`[data-cmd="nudge:${nudge}"]`).click()
        await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
        await page.waitForTimeout(200)
      }
    }
    await expect(dialog(page)).toContainText('Keep your ' + Number(planned).toLocaleString('en-US'))
    await getaway(page)
    await expect(dialog(page).locator('.finis')).toContainText('That is today done', { timeout: 60000 })
    await expect(dialog(page).locator('.finis time')).toHaveText(/^(\d+h \d\dm|\d+:\d\d)$/)
    await expect(dialog(page).locator('.credit')).toContainText('you used')
    await expect(page.locator('#block')).toContainText('Inside job')
    await expect(dialog(page).locator('.crackline')).toBeVisible()

    // Done, and still done after a reload.
    await command(page, 'frame:home').click()
    await expect(command(page, 'today:open')).toContainText('Done for today')
    await page.reload()
    await expect(command(page, 'today:open')).toContainText('Done for today', { timeout: 30000 })
    await command(page, 'today:open').click()
    await expect(dialog(page).locator('.track .past')).toHaveCount(3)
    await expect(command(page, 'today:blind')).toHaveCount(0)

    // Practice is called practice, and changes nothing.
    await command(page, 'today:practice').click()
    await expect(page.locator('#best')).toHaveText('Practice')
    await command(page, 'frame:exit').click()
    await expect(dialog(page).locator('.track .past')).toHaveCount(3)
    await command(page, 'close').click()
    expect(await purse(page)).toEqual(held)
    expect(await books(page)).toBe(before)
    await expect(page.locator('#chips')).toHaveText(chips!)

    // The demo's own way to the next day, which starts over with a new vault.
    await command(page, 'today:open').click()
    await command(page, 'today:tomorrow').click()
    await expect(command(page, 'today:blind')).toBeVisible({ timeout: 30000 })
    await expect(dialog(page).locator('.stamps li:not(.none)')).toHaveCount(1)
    await context.close()
  })
})

test('without a league there is no sign of today’s job', async ({ page }) => {
  await page.setViewportSize(phone)
  const answered = page.waitForResponse('**/api/league', { timeout: 30000 })
  await page.goto('/')
  await expect(command(page, 'drop')).toBeVisible({ timeout: 30000 })
  await answered
  await page.waitForTimeout(500)
  await expect(page.locator('#today')).toBeHidden()
  expect(await page.evaluate(() => document.documentElement.classList.contains('has-today'))).toBe(false)
  // Somebody who followed a link to it is told, and can still play.
  await page.goto('/#today')
  await page.reload()
  await expect(dialog(page)).toContainText('No paper today', { timeout: 30000 })
  await command(page, 'close').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(command(page, 'drop')).toBeVisible()
})
