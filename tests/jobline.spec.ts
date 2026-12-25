import { test, expect, type Page } from '@playwright/test'
import { aim, aimY } from '../src/aim'
import { initPhysics, shoot } from '../src/physics'
import { advance, start, type Game } from '../src/rules'
import * as job from '../src/job'

// The Job's screens are job.spec.ts, the chalk line itself feel.spec.ts. This is
// the two of them on one glass: the printed drop, aimed by the vault's own line.
const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const dialog = (page: Page) => page.locator('dialog[open]')
const canvas = (page: Page) => page.locator('#board canvas')
const symbols = ['moon', 'star', 'bolt']
/** The symbols a chute's line rings, by the rules. */
const ringed = (g: Game, lane: number) =>
  aim(shoot(g.seed, g.step, lane, 1, 0), aimY)
    .pins.map((p) => p.id)
    .filter((id) => !g.tags.includes(id))

test.beforeAll(() => initPhysics())

test('a vault of the job is aimed by its own chalk line, played on the printed drop, and leaves none behind', async ({
  page,
}) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // A job whose first mark one of the lines runs into.
  await page.addInitScript(() => {
    crypto.getRandomValues = ((into: Uint32Array) => into.fill(16)) as typeof crypto.getRandomValues
  })
  await page.goto('/#job')
  const settled = async () => {
    await expect(page.locator('dialog[open] > [inert], #controls[inert]')).toHaveCount(0)
    await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
  }
  await expect(dialog(page).locator('h2').first()).toHaveText('The Job', { timeout: 30000 })
  await settled()
  await dialog(page).locator('[data-cmd="job:start"]').click()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 5')
  await settled()

  const { sheet } = await page.evaluate(() => JSON.parse(localStorage.getItem('pb-job')!))
  const v = job.vault(sheet)
  let g = start(v.seed, undefined, v.twist)
  const chalked = async () => {
    const [symbol, cup] = v.twist!.marks![g.step]
    let hits = 0
    for (let lane = 0; lane < 5; lane++) {
      await page.locator('#board button[aria-keyshortcuts]').nth(lane).click()
      const rings = ringed(g, lane)
      if (rings.includes(symbol)) hits++
      await expect(canvas(page)).toHaveAttribute('data-aim', [lane + 1, ...rings].join(' '))
      // The line and the marks are said apart: one is where a ball goes, the other what it pays.
      await expect(canvas(page)).toHaveAttribute(
        'aria-label',
        new RegExp(
          `tags ${rings.length} more\\. A ringed ${symbols[Math.floor(symbol / 3)]} pays 150 more, and cup ${cup + 1} 200 more\\.$`,
        ),
      )
    }
    return hits
  }
  expect(await chalked()).toBeGreaterThan(0)
  // Today's nudge, caught on the way down. The save stays in the Lab.
  await expect(page.locator('.saves')).toHaveCount(0)

  // The second ball has chalk of its own, on the glass the first one left.
  await command(page, 'drop').click()
  g = advance(g, { type: 'drop', lane: 4, rail: 1 })
  await expect(page.locator('.balls .full')).toHaveCount(3)
  await settled()
  await expect(page.locator('#score')).toHaveText(String(g.setup).padStart(4, '0'), { timeout: 15000 })
  await chalked()

  // Parked: the ordinary table is the game as shipped, with nothing on the glass.
  await command(page, 'options').click()
  await dialog(page).locator('[data-cmd="frame:exit"]').click()
  await expect(page.locator('.stake')).toBeVisible()
  await expect(canvas(page)).not.toHaveAttribute('data-aim')
  expect(errors).toEqual([])
})
