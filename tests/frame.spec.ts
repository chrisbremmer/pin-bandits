import { test, expect, type Page } from '@playwright/test'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import * as job from '../src/job'

// What every heist played through a frame has in common, whoever supplies it.
// The Job's own screens are job.spec.ts and the Lab's lab.spec.ts.
const phone = { width: 390, height: 844 }
const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const dialog = (page: Page) => page.locator('dialog[open]')
const drop = (lane: number, rail = 1): Action => ({ type: 'drop', lane, rail })
const pad = (n: number) => String(n).padStart(4, '0')

test.beforeAll(() => initPhysics())

/** A phone whose dice always fall on `n`, so the rules can say what is on the table. */
async function open(page: Page, hash: string, n: number) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize(phone)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript((n) => {
    crypto.getRandomValues = ((into: Uint32Array) => into.fill(n)) as typeof crypto.getRandomValues
  }, n)
  await page.goto('/' + hash)
  await expect(command(page, 'drop')).toBeAttached({ timeout: 30000 })
  return errors
}
/** A card that has just come up is deaf for a moment, and so is the table under it. */
async function settled(page: Page) {
  await expect(page.locator('dialog[open] > [inert], #controls[inert]')).toHaveCount(0)
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(200)
}
/** The first vault of a job on the first scale, as the page deals it. */
async function firstVault(page: Page) {
  await expect(dialog(page).locator('h2').first()).toHaveText('The Job')
  await settled(page)
  await dialog(page).locator('[data-cmd="job:start"]').click()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 5')
  await settled(page)
}
/** One ball, shown whole, with the points it was given. */
async function ball(page: Page, a: { lane: number; rail: number }, g: Game) {
  await page.keyboard.press(String(a.lane + 1))
  await page.keyboard.press(a.rail < 0 ? 'ArrowLeft' : 'ArrowRight')
  await command(page, 'drop').click()
  // Skip is deaf to the second half of a double tap.
  await page.waitForTimeout(450)
  await page
    .locator('.skip:visible')
    .click({ timeout: 1000 })
    .catch(() => {})
  await expect(page.locator('#score')).toHaveText(pad(g.setup + g.bonus), { timeout: 30000 })
}

interface Heard {
  cues: string[]
  said: string[]
  banners: number
}
/** Every sound the game asks for, every word out of the raccoon and every win banner, from here on. */
const listen = (page: Page) =>
  page.evaluate(async () => {
    const path = '/src/sound.ts',
      { sound } = (await import(path)) as typeof import('../src/sound'),
      heard: Heard = { cues: [], said: [], banners: 0 },
      play = sound.play.bind(sound)
    Object.assign(window, { heard })
    sound.play = (name, options) => {
      heard.cues.push(name)
      play(name, options)
    }
    new MutationObserver((changes) => {
      for (const node of changes.flatMap((c) => [...c.addedNodes]) as Element[]) {
        if (node.classList?.contains('flair')) heard.banners++
        if (node.classList?.contains('bandit-say')) heard.said.push(node.textContent!.trim())
      }
    }).observe(document, { childList: true, subtree: true })
  })
/** Only what cheers: a tick, a coin or a “Rats!” does not. */
const cheers = async (page: Page) => {
  const { cues, said, banners } = await page.evaluate(() => (window as unknown as { heard: Heard }).heard)
  return {
    cues: cues.filter((cue) => ['win', 'fanfare'].includes(cue)),
    said: said.filter((word) => !['Rats!', 'Yikes!'].includes(word)),
    banners,
  }
}
const silence = { cues: [], said: [], banners: 0 }
const rich = ['Holy moly!', 'We’re rich!', 'Jackpot!']

test.describe('a goal in print', () => {
  // One vault, two ends. Its first ball pays 460 of the 800, which is a fanfare
  // and a “Jackpot!” on an ordinary table. A job is one more than the dice, so never 0.
  const dealt = 101
  let vault: job.Vault, first: Game
  test.beforeAll(() => {
    vault = job.deal(dealt, 0, 0, 0, [])
    first = advance(start(vault.seed, undefined, vault.twist), drop(0))
    expect([first.setup, vault.target]).toEqual([460, 800])
  })

  test('big balls on the way to a miss are counted, and never cheered', async ({ page }) => {
    const errors = await open(page, '#job', dealt - 1)
    await firstVault(page)
    await listen(page)
    let g = first
    await ball(page, { lane: 0, rail: 1 }, g)
    // What the ball paid is said, once and plainly.
    await expect(page.locator('.scorebox .gain')).toHaveText('+460')
    expect(await cheers(page)).toEqual(silence)

    for (const a of [drop(3, -1), drop(0), drop(2)] as { lane: number; rail: number; type: 'drop' }[]) {
      g = advance(g, a)
      await settled(page)
      await ball(page, a, g)
    }
    await expect(dialog(page).locator('h2').first()).toHaveText('Pick a door')
    await settled(page)
    await command(page, 'choose:getaway').click()
    await settled(page)
    await command(page, 'tight').click()
    await command(page, 'left').click()
    await command(page, 'drop').click()
    await expect(dialog(page).locator('h2').first()).toHaveText('Alarm 1 of 3', { timeout: 30000 })
    await expect(dialog(page)).toContainText('682 scored, 800 needed, 118 short.')
    expect(await cheers(page)).toEqual(silence)
    expect(errors).toEqual([])
  })

  test('the fanfare and the raccoon wait for the ball that gets there', async ({ page }) => {
    const errors = await open(page, '#job', dealt - 1)
    await firstVault(page)
    await listen(page)
    await ball(page, { lane: 0, rail: 1 }, first)
    expect(await cheers(page)).toEqual(silence)

    const there = advance(first, drop(1))
    expect(there.setup).toBeGreaterThanOrEqual(vault.target)
    await settled(page)
    await ball(page, { lane: 1, rail: 1 }, there)
    await expect(page.locator('.fallen')).toContainText('Vault cracked')
    await settled(page)
    const { cues, said, banners } = await cheers(page)
    // One moment, said once: the stamp is the banner.
    expect([cues, said.length, banners]).toEqual([['fanfare'], 1, 0])
    expect(rich).toContain(said[0])
    expect(errors).toEqual([])
  })
})

test('a heist with nothing to reach still cheers a big ball', async ({ page }) => {
  // The Lab prints no goal, so nothing it cheers can turn into a miss.
  const dealt = 12,
    g = advance(start(dealt), drop(1))
  expect(g.setup).toBe(275)
  const errors = await open(page, '', dealt)
  await page.keyboard.press('Escape')
  await dialog(page).locator('[data-cmd="lab"]').click()
  await command(page, 'lab:plain').click()
  await listen(page)
  await ball(page, { lane: 1, rail: 1 }, g)
  await settled(page)
  const { cues, said, banners } = await cheers(page)
  expect([cues, said.length, banners]).toEqual([['win'], 1, 1])
  expect(errors).toEqual([])
})
