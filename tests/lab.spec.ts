import { test, expect, type Page, type Locator } from '@playwright/test'
import * as bank from '../src/bank'
import { twistById, twists } from '../src/games/twist'

const phone = { width: 390, height: 844 }
const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const dialog = (page: Page) => page.locator('dialog[open]')
const saved = (page: Page): Promise<bank.Bank> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('pb-bank') ?? 'null'))
/** Everything the game keeps: the bank, the wardrobe, each board's ledger and a heist in progress. */
const books = (page: Page) => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()))

async function open(page: Page, hash = '', seen: number[] = []) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize(phone)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(
    (raw) => {
      if (!localStorage.getItem('pb-bank')) localStorage.setItem('pb-bank', raw)
    },
    bank.dump({ ...bank.opening(), seen }),
  )
  await page.goto('/' + hash)
  await expect(command(page, 'drop')).toBeVisible({ timeout: 30000 })
  return errors
}
// One settled input, as tests/journey.spec.ts makes them.
async function perform(page: Page, control: Locator) {
  await control.click()
  await page.locator('[data-cmd="skip"]:visible').evaluateAll((nodes) => {
    if (!document.querySelector('dialog[open]')) (nodes[0] as HTMLButtonElement | undefined)?.click()
  })
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(200)
}
async function pick(page: Page, id: string) {
  await command(page, 'lab:' + id).click()
  await expect(dialog(page)).toHaveCount(0)
  const twist = twistById(id)!
  await expect(page.locator('#tracker .twist b')).toHaveText(twist.name)
  await expect(page.locator('#tracker .twist span')).toHaveText(twist.blurb)
  await expect(page.locator('#best')).toHaveText('Lab heist')
  await expect(page.locator('#score')).toHaveText('0000')
  // Nothing to buy into, and nothing pushed off the screen by the plate.
  await expect(page.locator('.stake')).toHaveCount(0)
  for (const el of [page.locator('#tracker .twist'), command(page, 'drop')])
    await expect(el).toBeInViewport({ ratio: 1 })
  return twist
}
async function getaway(page: Page) {
  await perform(page, command(page, 'choose:getaway'))
  await expect(command(page, 'drop')).toBeVisible()
  await perform(page, command(page, 'drop'))
  await expect(dialog(page).locator('h2')).toHaveText('Lab heist', { timeout: 15000 })
}

test('a Lab heist plays to its result on a phone and leaves the books alone', async ({ page }) => {
  // A friend's challenge on a vault this player knows: free play, one drop in.
  const errors = await open(page, '#pb3.0.2363akz', [0])
  const rival = (await page.locator('#best').textContent())!
  expect(rival).toMatch(/^Rival \d+$/)
  await expect(page.locator('.stake.free')).toBeVisible()
  await perform(page, command(page, 'drop'))
  const score = (await page.locator('#score').textContent())!
  expect(Number(score)).toBeGreaterThan(0)
  const before = await books(page)
  const { chips, heists } = await saved(page)
  expect([chips, heists]).toEqual([1000, 0])

  await command(page, 'options').click()
  await expect(dialog(page).locator('button').last()).toHaveAttribute('data-cmd', 'lab')
  await command(page, 'lab').click()
  await expect(dialog(page).locator('h2')).toHaveText('The Lab')
  const rows = dialog(page).locator('.labrow')
  await expect(rows).toHaveCount(twists.length)
  for (const [i, t] of twists.entries()) {
    await expect(rows.nth(i).locator('b')).toHaveText(t.name)
    await expect(rows.nth(i).locator('small')).toHaveText(t.blurb)
  }

  const twist = await pick(page, 'short-fuse')
  await expect(page.locator('.balls b')).toHaveCount(3)
  for (let i = 0; i < 3; i++) await perform(page, command(page, 'drop'))
  // Three drops open the vault, with no chips to double.
  await expect(dialog(page)).toContainText('Vault open!')
  await expect(command(page, 'raise')).toHaveCount(0)
  await getaway(page)

  const results = dialog(page)
  await expect(results.locator('.twist b')).toHaveText(twist.name)
  await expect(results.locator('.twist span')).toHaveText(twist.blurb)
  const total = Number((await results.locator('.total').innerText()).replace(/\D/g, ''))
  expect(total).toBeGreaterThan(0)
  await expect(page.locator('#score')).toHaveText(String(total).padStart(4, '0'))
  await expect(results).toContainText('Score breakdown')
  const lines = await results.locator('.line strong').allInnerTexts()
  expect(lines.reduce((n, text) => n + Number(text), 0)).toBe(total)
  // Its own three buttons, and none of the bank's.
  await expect(results.locator('button')).toHaveCount(3)
  for (const name of ['again', 'pick', 'back']) await expect(command(page, 'frame:' + name)).toBeVisible()
  await expect(results).toContainText('No chips moved and no record kept')

  expect(await saved(page)).toMatchObject({ chips, heists, ride: null })
  expect(await books(page)).toBe(before)
  await expect(page.locator('#chips')).toHaveText(bank.chips(chips))

  // Back to the game: the challenge is on the table as it was left, one drop in.
  await command(page, 'frame:back').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#best')).toHaveText(rival)
  await expect(page.locator('#score')).toHaveText(score)
  await expect(page.locator('.balls .full')).toHaveCount(3)
  await expect(page.locator('#app')).toHaveAttribute('data-venue', '0')
  await expect(page.locator('#tracker .twist')).toHaveCount(0)
  await expect(page.locator('#app')).not.toHaveClass(/twisted/)
  expect(await books(page)).toBe(before)
  expect(errors).toEqual([])
})

test('bricked-up doors read as shut, and Again and Another twist stay in the Lab', async ({ page }) => {
  const errors = await open(page)
  const before = await books(page)
  await command(page, 'options').click()
  await command(page, 'lab').click()
  const twist = await pick(page, 'demolition-night')
  await expect(page.locator('.openlist')).toContainText('/ 4 unlocked')
  for (let i = 0; i < 4; i++) await perform(page, command(page, 'drop'))
  const shut = dialog(page).locator('.door.shut')
  await expect(shut).toHaveCount(2)
  for (const door of await shut.all()) {
    await expect(door).toBeDisabled()
    await expect(door).toContainText('Bricked up · ' + twist.name)
  }
  await expect(command(page, 'choose:reels')).toBeDisabled()
  await expect(command(page, 'choose:diamond')).toBeDisabled()
  await getaway(page)

  // Again: the same twist on a new table.
  await command(page, 'frame:again').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#tracker .twist b')).toHaveText(twist.name)
  await expect(page.locator('#score')).toHaveText('0000')
  await expect(page.locator('.balls .full')).toHaveCount(4)
  await expect(page.locator('#best')).toHaveText('Lab heist')
  // Another twist: back to the list, straight from a heist in progress.
  await perform(page, command(page, 'drop'))
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await expect(dialog(page).locator('.labrow')).toHaveCount(twists.length)
  await pick(page, 'burned-bridges')
  await perform(page, command(page, 'drop'))
  // The chute just used is boarded up, and the next one is already picked.
  const chutes = page.locator('#board button[aria-keyshortcuts]')
  await expect(chutes).toHaveCount(5)
  await expect(chutes.nth(2)).toBeDisabled()
  await expect(chutes.nth(2)).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('#board button[aria-pressed="true"]')).toBeEnabled()
  await page.keyboard.press('3')
  await expect(chutes.nth(2)).toHaveAttribute('aria-pressed', 'false')

  // Leaving from Settings ends the Lab heist and nothing else.
  await command(page, 'options').click()
  await command(page, 'leave').click()
  await expect(page.locator('#tracker .twist')).toHaveCount(0)
  await expect(page.locator('.stake')).toBeVisible()
  expect(await books(page)).toBe(before)
  expect(errors).toEqual([])
})

test('the Lab waits while chips are on the table', async ({ page }) => {
  const errors = await open(page)
  await perform(page, command(page, 'drop'))
  const staked = await saved(page)
  expect(staked.ride).not.toBeNull()
  const score = await page.locator('#score').innerText()
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await expect(dialog(page)).toContainText('Finish your heist first')
  await expect(dialog(page).locator('.labrow')).toHaveCount(0)
  // A link or a stray command cannot start one either.
  await page.evaluate(() => {
    const button = document.querySelector<HTMLElement>('dialog [data-cmd="close"]')!
    button.dataset.cmd = 'lab:dead-centre'
    button.click()
  })
  await expect(dialog(page)).toContainText('Finish your heist first')
  await expect(page.locator('#tracker .twist')).toHaveCount(0)
  await command(page, 'close').last().click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#score')).toHaveText(score)
  await expect(page.locator('.balls .full')).toHaveCount(3)
  expect(await saved(page)).toEqual(staked)
  expect(errors).toEqual([])
})
