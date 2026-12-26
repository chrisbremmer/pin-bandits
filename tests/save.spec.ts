import { test, expect, type Browser, type Page } from '@playwright/test'
import * as bank from '../src/bank'
import { pack, unpack, type Save } from '../src/save'
import { loadWardrobe, saveable } from '../src/wardrobe'
import { breathe } from './support'

test.use({
  launchOptions: async ({ browserName }, use) => {
    await use(browserName === 'chromium' ? { args: ['--enable-unsafe-swiftshader'] } : {})
  },
})
const command = (page: Page, id: string) => page.locator(`[data-cmd="${id}"]`)
const card = (page: Page, id: string) => page.locator(`dialog[open] [data-cmd="${id}"]`).last()
const stored = (page: Page, key: string) => page.evaluate((k) => localStorage.getItem(k), key)
const saved = async (page: Page): Promise<bank.Bank> => JSON.parse((await stored(page, 'pb-bank')) ?? 'null')
const dialog = (page: Page) => page.locator('dialog[open]')

const met = { 'pb-intro': '1' }
const rich = {
  ...bank.opening(),
  chips: 12400,
  peak: 12400,
  heists: 41,
  owned: ['ball-chrome', 'finish-brass', 'ball-eight', 'finish-jade'],
  finish: 'finish-jade',
}
const rack = loadWardrobe('{"stats":{"heists":41,"haul":31000,"venues":[1,1,1,1,1]},"outfit":"astronaut"}')

/** A browser of its own: another phone, or this one after Safari has cleared it. */
async function phone(browser: Browser, baseURL: string, keys: Record<string, string> = met, hash = '') {
  const context = await browser.newContext({
    baseURL,
    reducedMotion: 'reduce',
    storageState: {
      cookies: [],
      origins: [
        { origin: baseURL, localStorage: Object.entries(keys).map(([name, value]) => ({ name, value })) },
      ],
    },
  })
  const page = await context.newPage()
  await page.goto('/' + hash)
  await expect(command(page, 'drop')).toBeAttached({ timeout: 20000 })
  return page
}
test.afterEach(async ({ browser }) => {
  for (const context of browser.contexts()) await context.close()
})
async function drop(page: Page) {
  await command(page, 'drop').click()
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(250)
}
async function heist(page: Page) {
  for (let i = 0; i < 4; i++) await drop(page)
  await command(page, 'choose:getaway').click()
  await expect(command(page, 'drop')).toBeVisible()
  await page.waitForTimeout(250)
  await drop(page)
  await expect(page.locator('dialog .paid')).toBeVisible({ timeout: 15000 })
}
async function openSave(page: Page) {
  await page.locator('.purse').click()
  await card(page, 'save').click()
}
async function bring(page: Page, text: string) {
  // A paste takes a person longer than a double tap.
  await breathe(page)
  await page.fill('#paste', text)
  await card(page, 'save:read').click()
}
const text = (x: Partial<Save> = {}) => pack({ bank: rich, wardrobe: rack, ...x }, '2026-12-24')

test('copy a save, bring it back on another phone and play a paid heist with it', async ({
  browser,
  baseURL,
  browserName,
}) => {
  const old = await phone(browser, baseURL!, {
    ...met,
    'pb-bank': bank.dump({ ...rich, antes: { 'some-match': 50 } }),
    'pb-wardrobe': saveable(rack),
    'pb-name': 'Ada',
  })
  if (browserName === 'chromium') await old.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  // Only Chromium lets a test read the clipboard back.
  else await old.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await openSave(old)
  await card(old, 'save:copy').click()
  await expect(old.locator('#copied')).toContainText(/paste it into your notes or a message to yourself\./i)
  const copy =
    browserName === 'chromium'
      ? await old.evaluate(() => navigator.clipboard.readText())
      : await old.locator('#copy').inputValue()
  expect(copy).toMatch(/^Pin Bandits save, 12,400 chips, \d+ \w+ \d{4}\nPBSAVE\w+$/)
  expect(copy).not.toContain('Ada')

  const page = await phone(browser, baseURL!, { ...met, 'pb-name': 'Bo' })
  await command(page, 'options').click()
  await card(page, 'save').click()
  await bring(page, copy.slice(0, -5))
  await expect(page.locator('#refused')).toContainText('missing or changed')
  await bring(page, 'here is my save: “' + copy + '” see you')
  await expect(dialog(page)).toContainText('12,400 chips')
  await expect(dialog(page)).toContainText('41 heists')
  await expect(dialog(page)).toContainText('1,000 chips')
  await expect(dialog(page)).toContainText('11,400 more chips')
  expect(await saved(page), 'looking changes nothing').toBeNull()
  await card(page, 'save:take').click()
  await expect(dialog(page)).toContainText('Done. You have 12,400 chips.')
  await expect(page.locator('#app')).toHaveAttribute('data-finish', 'jade')
  expect(await saved(page)).toEqual(rich)
  expect(JSON.parse((await stored(page, 'pb-wardrobe'))!)).toEqual(rack)
  expect(await stored(page, 'pb-name')).toBe('Bo')
  // Closing goes back to where the page was opened.
  await card(page, 'close').click()
  await expect(dialog(page)).toContainText('Settings')
  await card(page, 'close').click()
  await heist(page)
  const after = await saved(page)
  const points = Number((await page.locator('dialog .total').innerText()).replace(/\D/g, ''))
  expect([after.chips, after.heists]).toEqual([12300 + bank.payout(100, points), 42])
})

test('undo restores everything once, also after a refresh', async ({ browser, baseURL }) => {
  const page = await phone(browser, baseURL!, {
    ...met,
    'pb-bank': bank.dump({ ...bank.opening(), chips: 5000, peak: 5000, antes: { here: 25 } }),
    'pb-wardrobe': saveable(loadWardrobe('')),
  })
  await drop(page)
  await drop(page)
  const score = await page.locator('#score').textContent()
  const before = [await saved(page), await stored(page, 'pb-run')]
  const rack = JSON.parse((await stored(page, 'pb-wardrobe'))!)
  await openSave(page)
  await bring(page, text())
  await expect(dialog(page)).toContainText('100 more on a heist')
  // Keeping what is here changes nothing.
  await card(page, 'save').click()
  await expect(card(page, 'save:undo')).toHaveCount(0)
  expect(await saved(page)).toEqual(before[0])
  await bring(page, text())
  await card(page, 'save:take').click()
  // Antes belong to the parties of this device.
  expect(await saved(page)).toEqual({ ...rich, antes: { here: 25 } })
  await page.reload()
  await expect(page.locator('#chips')).toHaveText('12,400', { timeout: 20000 })
  await openSave(page)
  await expect(card(page, 'save:undo')).toHaveText('Undo: back to 4,900 chips from before')
  await card(page, 'save:undo').click()
  // A slip of the thumb costs nothing: it shows what would go, and red keeps it.
  await expect(dialog(page)).toContainText('7,400 fewer chips')
  await expect(dialog(page)).toContainText('You cannot take that back')
  await expect(card(page, 'save')).toHaveClass(/red/)
  await expect(card(page, 'save:back')).not.toHaveClass(/red/)
  expect(await saved(page)).toEqual({ ...rich, antes: { here: 25 } })
  await card(page, 'save').click()
  await card(page, 'save:undo').click()
  await card(page, 'save:back').click()
  await expect(dialog(page)).toContainText('Done. You have 4,900 chips.')
  await expect(card(page, 'save:undo')).toHaveCount(0)
  expect([await saved(page), await stored(page, 'pb-run')]).toEqual(before)
  expect(JSON.parse((await stored(page, 'pb-wardrobe'))!)).toEqual(rack)
  await expect(page.locator('#score')).toHaveText(score!)
  await expect(page.locator('.balls .full')).toHaveCount(2)
  await page.reload()
  await expect(page.locator('#score')).toHaveText(score!, { timeout: 20000 })
  await openSave(page)
  await expect(card(page, 'save:undo')).toHaveCount(0)
})

test('pasting the wrong save first does not lose the own one', async ({ browser, baseURL }) => {
  const mine = { ...rich, chips: 50000, peak: 50000, seen: [5, 6] }
  const page = await phone(browser, baseURL!, { ...met, 'pb-bank': bank.dump(mine) })
  const holding = (chips: number) => text({ bank: { ...rich, chips } })
  await openSave(page)
  await bring(page, holding(300))
  await expect(dialog(page)).toContainText('You can undo that once.')
  await card(page, 'save:take').click()
  // The next one, also after a refresh and with today's gift taken in between.
  await page.reload()
  await expect(page.locator('#chips')).toHaveText('300', { timeout: 20000 })
  await page.locator('.purse').click()
  await card(page, 'daily').click()
  await expect.poll(async () => (await saved(page)).daily.rung).toBe(1)
  await page.reload()
  await expect(command(page, 'drop')).toBeVisible({ timeout: 20000 })
  await openSave(page)
  for (const chips of [700, 800]) {
    await bring(page, holding(chips))
    await expect(dialog(page)).toContainText('still go back to the 50,000 chips from before')
    await card(page, 'save:take').click()
    await expect(card(page, 'save:undo')).toHaveText('Undo: back to 50,000 chips from before')
  }
  // Once something was played, that is what the next undo has to keep.
  await card(page, 'close').click()
  await card(page, 'close').click()
  await drop(page)
  await openSave(page)
  await bring(page, holding(900))
  await expect(dialog(page)).toContainText('no longer go back to the 50,000 chips from before')
  await card(page, 'save:take').click()
  await expect(card(page, 'save:undo')).toHaveText('Undo: back to 700 chips from before')
})

test('the red button never leads to fewer looks, and crates are named', async ({ browser, baseURL }) => {
  const page = await phone(browser, baseURL!, {
    ...met,
    'pb-bank': bank.dump({ ...rich, crates: 9 }),
    'pb-wardrobe': saveable(rack),
  })
  await openSave(page)
  await bring(page, text({ bank: { ...rich, crates: 0, owned: ['ball-chrome', 'finish-brass'] } }))
  await expect(dialog(page)).toContainText('0 crates')
  await expect(dialog(page)).toContainText('9 crates')
  await expect(card(page, 'save')).toHaveClass(/red/)
  await expect(card(page, 'save:take')).not.toHaveClass(/red/)
})

test('a browser without room changes nothing and says so', async ({ browser, baseURL }) => {
  const mine = bank.dump({ ...rich, chips: 5000 })
  const page = await phone(browser, baseURL!, { ...met, 'pb-bank': mine })
  await page.evaluate(() => {
    for (let n = 1 << 20, i = 0; n > 0;)
      try {
        localStorage.setItem('full' + i++, 'x'.repeat(n))
      } catch {
        n >>= 1
      }
  })
  await openSave(page)
  await bring(page, text({ bank: { ...rich, chips: 300 } }))
  await card(page, 'save:take').click()
  await expect(dialog(page)).toContainText('no room left, so nothing was changed')
  await expect(card(page, 'save:undo')).toHaveCount(0)
  expect(await stored(page, 'pb-bank')).toBe(mine)
  await expect(page.locator('#chips')).toHaveText('5,000')
  // With room again it works, and the padding that tested it is gone.
  await page.evaluate(() =>
    Object.keys(localStorage).forEach((k) => /^full/.test(k) && localStorage.removeItem(k)),
  )
  await bring(page, text({ bank: { ...rich, chips: 300 } }))
  await card(page, 'save:take').click()
  await expect(dialog(page)).toContainText('Done. You have 300 chips.')
  expect(await stored(page, 'pb-undo')).toMatch(/\}$/)
})

test('a heist on the table travels and stands where it stood', async ({ browser, baseURL }) => {
  const old = await phone(browser, baseURL!)
  for (let i = 0; i < 4; i++) await drop(old)
  await command(old, 'raise').click()
  const score = await old.locator('#score').textContent()
  const b = await saved(old)
  // Nothing but the doors is open now, so read the save the way the page does.
  const run = JSON.parse((await stored(old, 'pb-run'))!)
  const page = await phone(browser, baseURL!, {})
  await card(page, 'save').click()
  await bring(page, pack({ bank: b, wardrobe: loadWardrobe(''), run }))
  await expect(dialog(page)).toContainText('200 more on a heist')
  await card(page, 'save:take').click()
  await expect(page.locator('#score')).toHaveText(score!)
  await card(page, 'close').click()
  await expect(dialog(page)).toContainText('Vault open!')
  await expect(page.locator('.riding')).toContainText('200 riding')
  expect((await saved(page)).ride).toEqual(b.ride)
})

test('without a clipboard the text is there to copy by hand', async ({ browser, baseURL }) => {
  const page = await phone(browser, baseURL!, { ...met, 'pb-bank': bank.dump(rich) })
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await openSave(page)
  await expect(page.locator('#copy')).toBeHidden()
  await card(page, 'save:copy').click()
  await expect(page.locator('#copy')).toBeVisible()
  const [value, all] = await page
    .locator('#copy')
    .evaluate((t: HTMLTextAreaElement) => [t.value, t.selectionEnd - t.selectionStart === t.value.length])
  expect(all).toBe(true)
  expect((unpack(value as string) as Save).bank.chips).toBe(12400)
})

test('a broken save is kept, told once and never written over', async ({ browser, baseURL }) => {
  const broken = bank.dump({ ...rich, chips: 60_000_000 }).slice(0, -10)
  const page = await phone(browser, baseURL!, { ...met, 'pb-bank': broken }, '#party.ABCDE23456')
  await expect(dialog(page)).toContainText('could not be read')
  expect(await stored(page, 'pb-bank-unread')).toBe(broken)
  await card(page, 'close').click()
  // An invite waits for this card too.
  await expect(page.locator('#party')).toBeVisible()
  await page.locator('#party [data-party=close]').first().click()
  await heist(page)
  expect(await stored(page, 'pb-bank-unread')).toBe(broken)
  expect((await saved(page)).heists).toBe(1)
  await page.reload()
  await expect(command(page, 'drop')).toBeVisible({ timeout: 20000 })
  await expect(dialog(page)).toHaveCount(0)
  // A second broken one gets a place of its own.
  const again = broken.slice(0, -10)
  await page.evaluate((t) => localStorage.setItem('pb-bank', t), again)
  await page.reload()
  await expect(dialog(page)).toContainText('could not be read', { timeout: 20000 })
  expect([await stored(page, 'pb-bank-unread'), await stored(page, 'pb-bank-unread-2')]).toEqual([
    broken,
    again,
  ])
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await card(page, 'save').click()
  await card(page, 'save:unread').click()
  await expect(page.locator('#copy')).toHaveValue(broken + '\n' + again)
})

test('a broken wardrobe is kept and the chips stay', async ({ browser, baseURL }) => {
  const torn = saveable(rack).slice(0, -20)
  const page = await phone(browser, baseURL!, {
    ...met,
    'pb-bank': bank.dump(rich),
    'pb-wardrobe': torn,
  })
  await expect(dialog(page)).toContainText('Your chips are fine')
  await card(page, 'close').click()
  await heist(page)
  expect(await stored(page, 'pb-wardrobe-unread')).toBe(torn)
  expect((await saved(page)).heists).toBe(42)
})

test('chips and outfits broken together are both told, and room codes stay home', async ({
  browser,
  baseURL,
}) => {
  const page = await phone(browser, baseURL!, {
    ...met,
    'pb-bank': bank.dump({ ...rich, antes: { 'ABCDE23456.1': 50 } }).slice(0, -1),
    'pb-wardrobe': saveable(rack).slice(0, -9),
  })
  await expect(dialog(page)).toContainText('The chips and outfits saved in this browser could not be read')
  await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  await card(page, 'save').click()
  await card(page, 'save:unread').click()
  await expect(page.locator('#copy')).toHaveValue(/"chips":12400.*"antes":\{\}\n.*"stats"/)
  await expect(page.locator('#copy')).not.toHaveValue(/ABCDE23456/)
  expect(await stored(page, 'pb-bank-unread')).toContain('ABCDE23456')
})

test('an invite survives the reload that an old page asks for', async ({ browser, baseURL }) => {
  const page = await phone(
    browser,
    baseURL!,
    { ...met, 'pb-bank': '{"v":2,"chips":77}' },
    '#party.ABCDE23456',
  )
  await expect(dialog(page)).toContainText('newer version of the game')
  // Stands in for the newer page, which can read what is stored.
  await page.evaluate((t) => localStorage.setItem('pb-bank', t), bank.dump(rich))
  await card(page, 'reload').click()
  await expect(page.locator('#party')).toBeVisible({ timeout: 20000 })
})

test('a save from a later version is never written over', async ({ browser, baseURL }) => {
  const later = '{"v":2,"chips":77,"vault":{"gold":3}}'
  const own = { 'pb-wardrobe': saveable(rack), 'pb-run': '{"version":"pb9"}' }
  const page = await phone(browser, baseURL!, { ...met, ...own, 'pb-bank': later })
  await expect(dialog(page)).toContainText('newer version of the game')
  await expect(card(page, 'reload')).toBeVisible()
  await card(page, 'close').last().click()
  await heist(page)
  await card(page, 'fresh').click()
  await openSave(page)
  // No copy of chips that do not count.
  await expect(dialog(page)).toContainText('newer version of the game')
  for (const [key, value] of Object.entries({ ...own, 'pb-bank': later }))
    expect(await stored(page, key), key).toBe(value)
  await card(page, 'reload').click()
  await expect(dialog(page)).toContainText('newer version of the game', { timeout: 20000 })
})

test('a later version in another tab stops this one, even in mid-air', async ({ browser, baseURL }) => {
  const page = await phone(browser, baseURL!, { ...met, 'pb-bank': bank.dump(rich) })
  await drop(page)
  const other = await page.context().newPage()
  await other.goto('/notices.txt')
  await page.bringToFront()
  await command(page, 'drop').click()
  const later = '{"v":2,"chips":77}'
  await other.evaluate((t) => localStorage.setItem('pb-bank', t), later)
  const run = await stored(other, 'pb-run')
  await expect(dialog(page)).toContainText('newer version of the game', { timeout: 30000 })
  await card(page, 'close').last().click()
  await drop(page)
  expect([await stored(page, 'pb-bank'), await stored(page, 'pb-run')]).toEqual([later, run])
})

test.describe('the first-time card', () => {
  test('leads to the save page and comes back', async ({ browser, baseURL }) => {
    const page = await phone(browser, baseURL!, {})
    await expect(page.locator('dialog .intro')).toBeVisible()
    await dialog(page).getByText('Played before? Bring your save back').click()
    await expect(page.locator('#paste')).toBeVisible()
    await card(page, 'close').click()
    await expect(page.locator('dialog .intro')).toBeVisible()
    expect(await stored(page, 'pb-intro')).toBeNull()
    await card(page, 'save').click()
    await bring(page, text())
    await card(page, 'save:take').click()
    await card(page, 'close').click()
    // Whoever has a save has met the game.
    await expect(dialog(page)).toHaveCount(0)
    await expect(command(page, 'drop')).toBeVisible()
  })
  for (const take of [false, true])
    test('an invite still opens after ' + (take ? 'a save' : 'a look'), async ({ browser, baseURL }) => {
      const page = await phone(browser, baseURL!, {}, '#party.ABCDE23456')
      await card(page, 'save').click()
      if (take) {
        await bring(page, text())
        await card(page, 'save:take').click()
      } else {
        await card(page, 'close').click()
        await expect(page.locator('dialog .intro')).toBeVisible()
      }
      await expect(page.locator('#party')).toHaveCount(0)
      await card(page, 'close').click()
      await expect(page.locator('#party')).toBeVisible()
    })
})

test('a second tab takes over the save that was brought back', async ({ browser, baseURL }) => {
  // A heist two drops in, on a board of its own.
  const other = await phone(browser, baseURL!)
  await drop(other)
  await drop(other)
  const b = await saved(other),
    run = JSON.parse((await stored(other, 'pb-run'))!)
  const travelling = pack({ bank: { ...b, chips: 7000 }, wardrobe: rack, run })

  const one = await phone(browser, baseURL!)
  await drop(one)
  const two = await one.context().newPage()
  await two.emulateMedia({ reducedMotion: 'reduce' })
  await two.goto('/')
  await expect(two.locator('.balls .full')).toHaveCount(3, { timeout: 20000 })
  await one.bringToFront()
  await openSave(one)
  await bring(one, travelling)
  await card(one, 'save:take').click()
  const now = await saved(one)
  expect([now.chips, now.ride]).toEqual([7000, b.ride])
  // The heist it had on screen is neither refunded nor written back.
  await expect(two.locator('.balls .full')).toHaveCount(2)
  await expect(two.locator('#chips')).toHaveText('7,000')
  expect(await saved(one)).toEqual(now)
  expect(JSON.parse((await stored(one, 'pb-run'))!)).toEqual(run)
  await two.bringToFront()
  await drop(two)
  expect((await saved(two)).ride).toEqual(b.ride)
  // And undo reaches it as well.
  await one.bringToFront()
  await openSave(one)
  await card(one, 'save:undo').click()
  await card(one, 'save:back').click()
  await expect(two.locator('#chips')).toHaveText('900')
  await expect(two.locator('.balls .full')).toHaveCount(3)
})

test('a ball in the air in another tab cannot write over the save', async ({ browser, baseURL }) => {
  const seed = 123456789
  const run = { version: 'pb3', seed, actions: [{ type: 'drop' as const, lane: 1, rail: 1 }] }
  const ride = { seed, stake: 250, raised: false }
  const one = await phone(browser, baseURL!)
  await openSave(one)
  await bring(one, text({ bank: { ...rich, ride }, run }))
  const two = await one.context().newPage()
  await two.emulateMedia({ reducedMotion: 'reduce' })
  await two.goto('/')
  await command(two, 'drop').click({ timeout: 20000 })
  await card(one, 'save:take').click()
  await expect(two.locator('#app')).toHaveClass(/flight/)
  await expect(two.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
  await two.waitForTimeout(300)
  expect(JSON.parse((await stored(one, 'pb-run'))!)).toEqual(run)
  expect(await saved(one)).toEqual({ ...rich, ride })
})

for (const [width, height] of [
  [390, 844],
  [844, 390],
  [1366, 768],
])
  test(`the save page fits at ${width} × ${height}`, async ({ browser, baseURL }) => {
    const page = await phone(browser, baseURL!, {
      ...met,
      'pb-bank': bank.dump({ ...rich, chips: Number.MAX_SAFE_INTEGER }),
    })
    await page.setViewportSize({ width, height })
    const wide = () => dialog(page).evaluate((d) => d.scrollWidth - d.clientWidth)
    await openSave(page)
    await expect(card(page, 'save:copy')).toBeInViewport({ ratio: 1 })
    expect(await wide()).toBeLessThanOrEqual(1)
    await bring(page, text())
    await expect(dialog(page)).toContainText('9,007,199,254,728,591 fewer chips')
    // What would be lost and both answers, without scrolling.
    for (const id of ['save:take', 'save']) await expect(card(page, id)).toBeInViewport({ ratio: 1 })
    expect(await wide()).toBeLessThanOrEqual(1)
  })
