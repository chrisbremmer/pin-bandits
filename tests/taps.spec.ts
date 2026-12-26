import { test, expect, type Browser, type Locator, type Page } from '@playwright/test'
import * as bank from '../src/bank'
import { initPhysics } from '../src/physics'
import { advance, start, type Action } from '../src/rules'
import { breathe } from './support'

const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]:visible')
const flying = (page: Page) => page.locator('#app.flight')
const landed = (page: Page) => page.locator('#app:not(.flight), dialog[open]').first()
const phase = (page: Page) => page.locator('#app').getAttribute('data-phase')
const saved = (page: Page): Promise<bank.Bank> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('pb-bank')!))
const run = (page: Page): Promise<{ seed: number; actions: Extract<Action, { type: 'drop' }>[] }> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('pb-run')!))
const acts = async (page: Page) => (await run(page)).actions.length

const sizes = [
  { name: 'phone', width: 390, height: 844, touch: true },
  { name: 'phone sideways', width: 844, height: 390, touch: true },
  { name: 'laptop', width: 1366, height: 768, touch: false },
]
async function open(
  browser: Browser,
  baseURL: string | undefined,
  { width, height, touch } = sizes[2],
  met = true,
) {
  const page = await browser.newPage({
    baseURL,
    viewport: { width, height },
    hasTouch: touch,
    isMobile: touch,
    reducedMotion: 'reduce',
    ...(met ? {} : { storageState: { cookies: [], origins: [] } }),
  })
  // A challenge fixes the board. It is still played for chips.
  await page.goto('/' + (met ? '#pb3.0.2363akz' : ''))
  await expect(command(page, 'drop').first()).toBeAttached({ timeout: 20000 })
  await expect(page.locator('#load')).toHaveCount(0)
  return page
}
/** Real taps or clicks at one spot of a button, `gap` ms apart. */
async function taps(page: Page, on: Locator, touch: boolean, gaps: number[], at = [0.5, 0.5]) {
  await on.scrollIntoViewIfNeeded()
  const box = (await on.boundingBox())!
  const [x, y] = [box.x + box.width * at[0], box.y + box.height * at[1]]
  const tap = () => (touch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y))
  await tap()
  for (const gap of gaps) {
    await page.waitForTimeout(gap)
    await tap()
  }
}
test.use({
  launchOptions: async ({ browserName }, use) => {
    await use(browserName === 'chromium' ? { args: ['--enable-unsafe-swiftshader'] } : {})
  },
})
test.beforeAll(() => initPhysics())

for (const size of sizes)
  for (const gap of [120, 250]) {
    const { touch } = size
    test(`a double tap presses one button, ${size.name}, ${gap} ms`, async ({ browser, baseURL }) => {
      const page = await open(browser, baseURL, size)
      const twice = (on: Locator, at?: number[]) => taps(page, on, touch, [gap], at)

      // Drop, then Skip in its place. The left end of Drop lies under a nudge button.
      await page.keyboard.press('2')
      await page.keyboard.press('ArrowLeft')
      await twice(command(page, 'drop'), [0.2, 0.4])
      await page.waitForTimeout(100)
      await expect(flying(page)).toHaveCount(1)
      await expect(page.locator('.nudges .hit')).toHaveCount(0)
      expect((await run(page)).actions).toEqual([{ type: 'drop', lane: 1, rail: -1 }])
      await breathe(page)
      await twice(command(page, 'skip'))
      await page.waitForTimeout(300)
      await expect(flying(page)).toHaveCount(0)
      expect(await acts(page)).toBe(1)

      for (const [lane, rail] of [
        ['2', 'Right'],
        ['4', 'Left'],
        ['2', 'Right'],
      ]) {
        await breathe(page)
        await page.keyboard.press(lane)
        await page.keyboard.press('Arrow' + rail)
        await twice(command(page, 'drop'))
        await expect(flying(page)).toHaveCount(1)
        await breathe(page)
        await twice(command(page, 'skip'))
        await expect(landed(page)).toBeVisible()
      }
      // The doors, whatever the last Skip lay on.
      await expect(command(page, 'raise')).toBeVisible()
      await page.waitForTimeout(600)
      expect([await acts(page), (await saved(page)).ride?.raised]).toEqual([4, false])

      // The lower edge of Double down is where the first door moves up to.
      await twice(command(page, 'raise'), [0.5, 0.97])
      await page.waitForTimeout(300)
      expect([await acts(page), (await saved(page)).ride?.raised]).toEqual([4, true])
      await expect(page.locator('dialog[open] .door').first()).toBeVisible()
      await breathe(page)

      await twice(command(page, 'choose:wheel'))
      await expect(page.locator('#room .pb-spin')).toBeVisible()
      await expect(page.locator('#app:not(.flight)')).toBeVisible()
      await page.waitForTimeout(800)
      expect(await acts(page)).toBe(5)

      // Its own button, then Skip with Exit heist in its place, to the very end.
      const results = page.locator('dialog[open] .total')
      for (let n = 6; !(await results.isVisible()); n++) {
        expect(n).toBeLessThan(20)
        await breathe(page)
        await twice(page.locator('#room .pb-primary'))
        // The turn is short with reduced motion, and Skip lies out of reach of the wheel's button.
        await twice(command(page, 'skip'))
        await expect(landed(page)).toBeVisible()
        await page.waitForTimeout(600)
        await expect(page.locator('dialog[open]', { hasText: 'Leave heist?' })).toHaveCount(0)
        if (!(await results.isVisible())) expect(await acts(page)).toBe(n)
      }

      const { chips } = await saved(page)
      await twice(command(page, 'fresh'))
      await page.waitForTimeout(400)
      await expect(flying(page)).toHaveCount(0)
      expect(await saved(page)).toMatchObject({ chips, ride: null })
      await page.close()
    })

    test(`the first card closes and nothing drops, ${size.name}, ${gap} ms`, async ({ browser, baseURL }) => {
      const page = await open(browser, baseURL, size, false)
      const go = page.locator('dialog [data-cmd=close].red')
      await expect(go).toBeVisible()
      await taps(page, go, touch, [gap])
      await expect(page.locator('dialog')).not.toBeVisible()
      await page.waitForTimeout(300)
      await expect(flying(page)).toHaveCount(0)
      await expect(page.locator('dialog')).not.toBeVisible()
      await page.close()
    })
  }

for (const size of sizes)
  test(`Double down twice at its lower edge takes no door, ${size.name}`, async ({ browser, baseURL }) => {
    // Four balls down the middle leave the first door just below the finger.
    const page = await open(browser, baseURL, size)
    for (let n = 1; n <= 4; n++) {
      await breathe(page)
      await command(page, 'drop').dispatchEvent('click')
      await expect(flying(page)).toHaveCount(1)
      await page.waitForTimeout(200)
      await command(page, 'skip').dispatchEvent('click')
      await expect(landed(page)).toBeVisible()
    }
    await expect(command(page, 'raise')).toBeVisible()
    await page.waitForTimeout(600)
    await taps(page, command(page, 'raise'), size.touch, [120], [0.5, 0.95])
    await page.waitForTimeout(300)
    expect([await acts(page), (await saved(page)).ride?.raised]).toEqual([4, true])
    await page.close()
  })

test('a third tap is held back though the second one slipped off the button', async ({
  browser,
  baseURL,
}) => {
  // The second one falls just above what has come up, the third one on it.
  for (const [size, id, at, slips] of [
    [
      sizes[1],
      'skip',
      [0.5, 0.5],
      [
        [8, -8],
        [-8, 7],
      ],
    ],
    [
      sizes[2],
      'drop',
      [0.15, 0.4],
      [
        [0, -7],
        [0, 6],
      ],
    ],
  ] as const) {
    const page = await open(browser, baseURL, size)
    if (id === 'skip') {
      await command(page, 'drop').dispatchEvent('click')
      await page.waitForTimeout(600)
    }
    const box = (await command(page, id).boundingBox())!
    for (const [dx, dy] of [[0, 0], ...slips]) {
      const x = box.x + box.width * at[0] + dx,
        y = box.y + box.height * at[1] + dy
      if (size.touch) await page.touchscreen.tap(x, y)
      else await page.mouse.click(x, y)
      await page.waitForTimeout(70)
    }
    await page.waitForTimeout(300)
    const { actions } = await run(page)
    expect([size.name, actions.length, actions[0].nudge]).toEqual([size.name, 1, undefined])
    await page.close()
  }
})

test('a finger that rests on Skip while the ball lands throws no other', async ({
  browser,
  baseURL,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chromium can be told to rest a finger')
  const page = await open(browser, baseURL, sizes[0])
  const cdp = await page.context().newCDPSession(page)
  const box = (await command(page, 'drop').boundingBox())!
  const [x, y] = [box.x + box.width * 0.7, box.y + box.height / 2]
  await page.touchscreen.tap(x, y)
  await page.waitForTimeout(600)
  expect(await acts(page)).toBe(1)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
  // Lands the ball without the finger, as its own fall would.
  await command(page, 'skip').dispatchEvent('click')
  await expect(flying(page)).toHaveCount(0)
  // Past the short guard against a skip that lands late.
  await page.waitForTimeout(180)
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await page.waitForTimeout(200)
  expect(await acts(page)).toBe(1)
  await breathe(page)
  await page.touchscreen.tap(x, y)
  await expect.poll(() => acts(page)).toBe(2)
  await page.close()
})

test('a tap beside a button counts for the button that the browser finds near it', async ({
  browser,
  baseURL,
}) => {
  const page = await open(browser, baseURL, sizes[0])
  const box = (await command(page, 'drop').boundingBox())!
  const [x, y] = [box.x + box.width * 0.7, box.y + box.height / 2]
  // Safari tells the page about the button at the click only.
  const beside = (id: string) =>
    command(page, id).evaluate(
      (button, [clientX, clientY]) => {
        const at = { bubbles: true, cancelable: true, clientX, clientY, detail: 1 }
        document.body.dispatchEvent(new PointerEvent('pointerdown', { ...at, isPrimary: true }))
        document.body.dispatchEvent(new PointerEvent('pointerup', { ...at, isPrimary: true }))
        button.dispatchEvent(new MouseEvent('click', at))
      },
      [x, y],
    )
  await beside('drop')
  await expect(flying(page)).toHaveCount(1)
  await page.waitForTimeout(120)
  await beside('skip')
  await page.waitForTimeout(200)
  await expect(flying(page)).toHaveCount(1)
  await breathe(page)
  await beside('skip')
  await expect(flying(page)).toHaveCount(0)
  expect(await acts(page)).toBe(1)
  await page.close()
})

test('what is pressed on purpose answers at once', async ({ browser, baseURL }) => {
  for (const size of sizes) {
    const page = await open(browser, baseURL, size)
    const { touch } = size
    const list = bank.affordable(bank.opening())
    const at = list.indexOf((await saved(page).catch(() => null))?.stake as never)
    const before = at < 0 ? bank.nextStake(bank.opening()) : list[at]
    // Down once first, so that there are three steps to go up.
    const from = list.indexOf(before as never)
    const down = Math.max(0, from + 3 - (list.length - 1))
    for (let i = 0; i < down; i++) await command(page, 'stake:-1').click()
    await taps(page, command(page, 'stake:1'), touch, [60, 60])
    await expect.poll(async () => (await saved(page)).stake).toBe(list[from - down + 3])
    // Two buttons side by side, one after the other, and Drop right after.
    await taps(page, command(page, 'left'), touch, [])
    await expect(command(page, 'left')).toHaveAttribute('aria-pressed', 'true')
    await taps(page, command(page, 'right'), touch, [])
    await expect(command(page, 'right')).toHaveAttribute('aria-pressed', 'true')
    await taps(page, command(page, 'drop'), touch, [])
    await expect(flying(page)).toHaveCount(1)
    // Half a second later Skip is meant.
    await page.waitForTimeout(500)
    await taps(page, command(page, 'skip'), touch, [])
    await expect(flying(page)).toHaveCount(0, { timeout: 400 })
    expect(await acts(page)).toBe(1)
    await page.close()
  }
})

test('the space bar again and again never doubles the stake or leaves the results', async ({
  page,
  browserName,
}) => {
  // Safari steps over buttons unless Option is held.
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab'
  test.setTimeout(120000)
  await page.goto('/#pb3.0.2363akz')
  await expect(command(page, 'drop')).toBeVisible({ timeout: 20000 })
  const heading = page.locator('dialog[open] h2')
  for (let i = 0; i < 400 && (await phase(page)) !== 'doors'; i++) {
    await page.keyboard.press(' ')
    await page.waitForTimeout(110)
  }
  await expect(heading).toBeFocused()
  for (const key of [' ', 'Enter', ' ', 'Enter', ' ', ' ']) {
    await page.keyboard.press(key)
    await page.waitForTimeout(150)
  }
  expect([await acts(page), (await saved(page)).ride?.raised]).toEqual([4, false])
  expect(await page.locator('dialog').evaluate((d) => d.scrollTop)).toBe(0)
  // Tab leads to it, and then it is meant. The second press finds the heading again.
  await page.keyboard.press(tab)
  await expect(command(page, 'raise')).toBeFocused()
  await page.keyboard.press(' ')
  await page.keyboard.press(' ')
  await expect(command(page, 'raise')).toHaveCount(0)
  await expect(heading).toBeFocused()
  expect([await acts(page), (await saved(page)).ride?.raised]).toEqual([4, true])
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press(tab)
    if (await command(page, 'choose:getaway').evaluate((b) => b === document.activeElement)) break
  }
  await page.keyboard.press('Enter')
  await expect(command(page, 'drop')).toBeVisible()
  await breathe(page)
  await page.keyboard.press(' ')
  await expect(flying(page)).toHaveCount(1)
  // Press the moment the results come up, as a double press of the last key does.
  await page.evaluate(() => {
    new MutationObserver((_, seen) => {
      if (!document.querySelector('dialog[open] .total')) return
      seen.disconnect()
      document.documentElement.dataset.up = '1'
    }).observe(document.body, { subtree: true, childList: true, attributes: true })
  })
  await page.waitForFunction(() => document.documentElement.dataset.up, null, { polling: 20, timeout: 30000 })
  // The first button of the card: the crate that everybody starts with.
  await expect(command(page, 'crate')).toBeFocused()
  await page.keyboard.press(' ')
  await expect(page.locator('dialog[open] .total')).toBeVisible()
  await breathe(page)
  await expect(page.locator('dialog[open] .total')).toBeVisible()
  expect((await saved(page)).crates).toBe(1)
  await page.keyboard.press(tab)
  await expect(command(page, 'fresh')).toBeFocused()
  // Twice on Next heist opens the next board and drops nothing on it.
  await page.keyboard.press('Enter')
  await page.waitForTimeout(120)
  await page.keyboard.press(' ')
  await page.waitForTimeout(300)
  await expect(page.locator('dialog')).not.toBeVisible()
  await expect(flying(page)).toHaveCount(0)
  expect((await saved(page)).ride).toBeNull()
  await breathe(page)
  await page.keyboard.press(' ')
  await expect(flying(page)).toHaveCount(1)
})

test('refreshing cannot take back a nudge made on the glass', async ({ browser, baseURL }) => {
  const page = await open(browser, baseURL, sizes[0])
  await taps(page, command(page, 'drop'), true, [])
  const glass = (await page.locator('#board').boundingBox())!
  await expect(async () => {
    await page.touchscreen.tap(glass.x + glass.width * 0.8, glass.y + glass.height * 0.5)
    expect((await run(page)).actions[0].nudge).toBe(1)
  }).toPass({ timeout: 15000, intervals: [30] })
  await expect(flying(page)).toHaveCount(1)
  const { seed, actions } = await run(page)
  await page.reload()
  const expected = advance(start(seed), actions[0]).setup
  await expect(page.locator('#score')).toHaveText(String(expected).padStart(4, '0'), { timeout: 15000 })
  expect(advance(start(seed), { ...actions[0], nudge: undefined }).setup).not.toBe(expected)
  await page.close()
})
