import { test, expect, type Page, type Locator } from '@playwright/test'
import { initPhysics } from '../src/physics'
import { decode } from '../src/challenge'
import { titles, type Mode } from '../src/rules'

const phone = { width: 390, height: 844 }
const desktop = { width: 1366, height: 768 }
const fixture = '/#pb3.0.2363akz'
const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const results = (page: Page) => page.locator('dialog[open] .total')

test.use({
  launchOptions: async ({ browserName }, use) => {
    await use(browserName === 'chromium' ? { args: ['--enable-unsafe-swiftshader'] } : {})
  },
})
test.beforeAll(async () => {
  await initPhysics()
})

// The cabinet prevents double taps for 160 ms after a settled action. Wait
// for a new control or modal before starting that clearance interval.
async function perform(page: Page, control: Locator) {
  await control.click()
  // The temporary skip control can disappear before a pointer click settles.
  // A keyboard-style activation targets this control only, never the next drop.
  await page.locator('[data-cmd="skip"]:visible').evaluateAll((nodes) => {
    if (!document.querySelector('dialog[open]')) (nodes[0] as HTMLButtonElement | undefined)?.click()
  })
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible()
  await page.waitForTimeout(200)
}

async function setup(page: Page) {
  await expect(command(page, 'drop')).toBeVisible({ timeout: 15000 })
  // Seed zero, all nine distinct targets in four drops.
  for (const [lane, rail] of [
    ['2', 'Left'],
    ['2', 'Right'],
    ['4', 'Left'],
    ['2', 'Right'],
  ]) {
    await page.keyboard.press(lane)
    await page.keyboard.press('Arrow' + rail)
    await expect(command(page, rail.toLowerCase())).toHaveAttribute('aria-pressed', 'true')
    await perform(page, command(page, 'drop'))
  }
  await expect(page.locator('dialog[open] .door:enabled')).toHaveCount(6)
  await expect(page.locator('dialog[open]')).toContainText('points')
}

async function finish(page: Page, mode: Mode) {
  await perform(page, command(page, 'choose:' + mode))
  for (let index = 0; index < 6 && !(await results(page).isVisible()); index++) {
    const phase = await page.locator('#app').getAttribute('data-phase')
    if (phase === 'gold' || phase === 'getaway') {
      if (phase === 'gold') await page.locator('#gold').selectOption('2')
      await command(page, 'tight').click()
      await perform(page, command(page, 'drop'))
    } else if (phase === 'dynamite') {
      await perform(page, page.locator('.pb-safe:enabled').first())
    } else {
      if (mode === 'reels' && index === 1) await page.locator('.pb-reel').nth(1).click()
      await perform(page, page.locator('.pb-spin'))
    }
  }
  await expect(results(page)).toBeVisible()
  await expect(page.locator('dialog[open]')).toContainText(titles[mode])
}

for (const [i, mode] of (Object.keys(titles) as Mode[]).entries()) {
  const mobileFirst = i % 2 === 0
  test(
    mode + ' • ' + (mobileFirst ? 'phone to desktop' : 'desktop to phone'),
    async ({ browser, baseURL }) => {
      const errors: string[] = []
      const open = async (isPhone: boolean, url: string) => {
        const page = await browser.newPage({
          baseURL,
          viewport: isPhone ? phone : desktop,
          hasTouch: isPhone,
          reducedMotion: 'reduce',
        })
        page.on('pageerror', (e) => errors.push(e.message))
        await page.goto(url)
        return page
      }
      const sender = await open(mobileFirst, fixture)
      await setup(sender)
      await finish(sender, mode)
      const score = parseInt(await results(sender).innerText(), 10)
      if (mode === 'getaway') {
        await sender.locator('[data-cmd^="watch:you:"]').first().click()
        await expect(pageReplay(sender)).toBeVisible()
        await expect(results(sender)).toHaveText(new RegExp('^' + score + '\\b'), { timeout: 30000 })
      }
      await command(sender, 'share').click()
      const url = await sender.locator('#url').inputValue()
      const replay = decode(new URL(url, baseURL).hash)
      expect(replay.mode).toEqual(mode)
      expect(replay.setup + replay.bonus).toEqual(score)
      await sender.close()
      const receiver = await open(!mobileFirst, new URL(url, baseURL).href)
      await expect(receiver.locator('#best')).toHaveText('Rival ' + score, { timeout: 15000 })
      await expect(receiver.locator('#score')).toHaveText('0000')
      if (mode === 'reels') {
        await setup(receiver)
        await finish(receiver, 'getaway')
        await expect(receiver.locator('dialog[open]')).toContainText(titles.reels)
        await receiver.locator('[data-cmd^="watch:rival:"]').first().click()
        await expect(pageReplay(receiver)).toBeVisible()
        await expect(results(receiver)).toBeVisible()
      }
      await receiver.close()
      expect(errors).toEqual([])
    },
  )
}

function pageReplay(page: Page) {
  return command(page, 'skip')
}
