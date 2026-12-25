import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { aim, aimY } from '../src/aim'
import { initPhysics, shoot } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { asks } from '../src/games/hints'
import { kitPays } from '../src/games/kit'
import { allows } from '../src/games/twist'
import * as job from '../src/job'
import * as tin from '../src/tin'
import { reader } from '../worker/shots'

// The Job's screens are job.spec.ts, the aim line itself feel.spec.ts. This is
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

const chutes = (page: Page) => page.locator('#board button[aria-keyshortcuts]')
const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
/** The first job that offers these gadgets one after the other, at the vault after
 * them, once this drop has been made there. The watchman sits at none of these chutes,
 * and where a next drop is named, it does not crack the vault. */
function holding(kit: string[], drop: Action, open: number[], next?: Action) {
  const offers = (seed: number) =>
    kit.every((id, stop) => job.offer({ seed, stop, kit: kit.slice(0, stop) }).includes(id))
  for (let dealt = 1; ; dealt++) {
    if (
      open.includes(job.watched(dealt, kit.length)!) ||
      job.tour(dealt, 0)[kit.length].contract?.id === 'steady-hands' ||
      !offers(dealt)
    )
      continue
    let s = job.open(dealt, 0)
    for (const id of kit) {
      const v = job.vault(s, cased),
        done = { ...start(v.seed, undefined, v.twist), phase: 'done', setup: v.target } as Game
      s = job.pick(job.settle(s, done, cased), id)
    }
    s = job.act(s, [drop], cased)
    if (next && job.sure(advance(job.heist(s, cased), next)) >= job.vault(s, cased).target) continue
    return s
  }
}
/** Opens the page on a job in hand, on one drop feel. */
async function open(page: Page, sheet: job.Sheet, feel: string) {
  const crew = tin.next(tin.blank(), job.stops)
  const desk = { sheet, told: false, crew, also: sheet.log.map(() => []), jobs: 2, tier: sheet.tier }
  await page.addInitScript(
    ([hand, feel]) => {
      // Somebody who has been to the preview card, where the drop feel is set.
      localStorage.setItem('pb-preview', 'away')
      localStorage.setItem('pb-feel', feel)
      if (!localStorage.getItem('pb-job')) localStorage.setItem('pb-job', hand)
    },
    [JSON.stringify({ ...desk, books: tin.sign(tin.blank(), crew) }), feel],
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#job')
  await expect(page.locator('#app[data-phase]:not(.flight)')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  await expect(page.locator('#controls[inert]')).toHaveCount(0)
}

test.beforeAll(() => initPhysics())

test('a vault of the job is aimed by its own line, played on the printed drop, and leaves none behind', async ({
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
  // The dice deal a job of one's own. Tonight's is the same for everybody.
  await dialog(page).locator('[data-cmd="job:turn:own"]').click()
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

  // The second ball has a line of its own, on the glass the first one left.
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

for (const feel of ['line', 'save', 'today'])
  test(`one slip a chute says what the kit pays and what the line lights, and the drop keeps its word: ${feel}`, async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const kit = ['pair-of-gloves', 'hand-mirror', 'dance-card']
    const sheet = holding(kit, { type: 'drop', lane: 4, rail: 1 }, [4])
    let g = job.heist(sheet, cased)
    await open(page, sheet, feel)
    // The job sheet says what a slip is, where there are lines to speak of.
    await command(page, 'job:sheet').click()
    await expect(dialog(page).getByText('the symbols its line lights')).toHaveCount(feel === 'today' ? 0 : 1)
    await dialog(page).locator('[data-cmd="job:next"]').click()
    let both = 0
    while (g.phase === 'setup') {
      const [ring] = g.twist!.marks![g.step]
      const open = [0, 1, 2, 3, 4].filter((lane) => allows(g, lane, 0))
      const said = (rail: number, held: number) => {
        const { chutes } = asks(g, { lane: held, rail })
        // Where they all pay the same, the one that holds the ball says it for them.
        const apart = open.some((lane) => chutes[lane] !== chutes[held])
        return [0, 1, 2, 3, 4].map((lane) => {
          // Nothing is said about the chute where the watchman sits.
          if (!open.includes(lane)) return ''
          const points = apart || lane === held ? chutes[lane] : 0
          // Without the lines there is nothing to say about a symbol.
          const reach = feel === 'today' ? [] : aim(shoot(g.seed, g.step, lane, rail, 0), aimY).pins
          const signs = reach.filter((p) => p.id === ring || !g.tags.includes(p.id))
          if (points && signs.length) both++
          const words = signs.map((p) => p.id + (p.id === ring ? 'o' : ''))
          return points || signs.length
            ? [lane + 1, points ? '+' + points : '', ...words].join(' ').replace('  ', ' ')
            : ''
        })
      }
      for (const rail of [-1, 1]) {
        await page.keyboard.press(rail < 0 ? 'ArrowLeft' : 'ArrowRight')
        for (const lane of [open[0], open.at(-1)!]) {
          await page.keyboard.press(String(lane + 1))
          const slips = said(rail, lane).filter(Boolean)
          if (slips.length) await expect(canvas(page)).toHaveAttribute('data-slips', slips.join(', '))
          else await expect(canvas(page)).not.toHaveAttribute('data-slips')
        }
      }
      // The drop pays what its slip said, to the point, and lights what it named.
      const best = open.reduce((at, lane) =>
        said(1, lane)[lane].length > said(1, at)[at].length ? lane : at,
      )
      await page.keyboard.press(String(best + 1))
      const slip = said(1, best)[best].split(' ').slice(1)
      const next = advance(g, { type: 'drop', lane: best, rail: 1 })
      const paid = kitPays(g, { lane: best, rail: 1, nudge: 0 }).reduce((a, b) => a + b)
      expect(slip.find((s) => s.startsWith('+')) ?? '+0').toBe('+' + paid)
      for (const id of slip.filter((s) => !s.startsWith('+'))) expect(next.tags).toContain(parseInt(id))
      await command(page, 'drop').click()
      await expect(canvas(page)).not.toHaveAttribute('data-slips')
      await expect(page.locator('#score')).toHaveText(String(next.setup).padStart(4, '0'), { timeout: 20000 })
      await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible()
      g = next
    }
    if (feel !== 'today') expect(both).toBeGreaterThan(0)
    // Behind the doors there is no drop to say anything about.
    await expect(canvas(page)).not.toHaveAttribute('data-slips')
    expect(errors).toEqual([])
  })

test.describe('while the kit is counted up', () => {
  test.use({ hasTouch: true })
  /** Drops a ball that all four gadgets pay for, and holds the clock on the first one. */
  async function counting(page: Page) {
    const kit = ['side-step', 'right-boot', 'knee-pads', 'dance-card']
    await page.clock.install()
    const [first, second] = [0, 1].map((lane) => ({ type: 'drop', lane, rail: 1 }) as const)
    // A cracked vault would hold the table for its own moment.
    await open(page, holding(kit, first, [0, 1, 4], second), 'line')
    await page.keyboard.press('2')
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5000)
    await command(page, 'drop').click()
    const skip = (await command(page, 'skip').boundingBox())!
    for (let i = 0; i < 400 && !(await page.locator('.token.hop').count()); i++) await page.clock.runFor(20)
    await expect(page.locator('.token.hop')).toHaveCount(1)
    await expect(page.locator('#app')).toHaveClass(/flight/)
    return { x: skip.x + skip.width / 2, y: skip.y + skip.height / 2 }
  }
  const aimed = (page: Page) => page.locator('#board button[aria-pressed="true"]')

  for (const [how, press] of [
    ['mouse', (page: Page, x: number, y: number) => page.mouse.click(x, y)],
    ['finger', (page: Page, x: number, y: number) => page.touchscreen.tap(x, y)],
  ] as const)
    test(`the chute pressed with a ${how} is the next one`, async ({ page }) => {
      await counting(page)
      await expect(aimed(page)).toHaveAttribute('aria-keyshortcuts', '2')
      const chute = (await chutes(page).nth(4).boundingBox())!
      await press(page, chute.x + chute.width / 2, chute.y + 8)
      await expect(page.locator('#app')).not.toHaveClass(/flight/)
      await expect(aimed(page)).toHaveAttribute('aria-keyshortcuts', '5')
      await expect(command(page, 'drop')).toContainText('chute 5')
    })

  test('a slow press on Skip hurries the count along and does not let the next ball go', async ({ page }) => {
    const at = await counting(page)
    const touch = await page.context().newCDPSession(page)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
    await expect(command(page, 'drop')).toBeVisible()
    await page.clock.runFor(400)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.clock.runFor(100)
    await expect(page.locator('#app')).not.toHaveClass(/flight/)
    await expect(page.locator('.balls .full')).toHaveCount(2)
    // A press of its own on Drop is a drop.
    await page.touchscreen.tap(at.x, at.y)
    await expect(page.locator('#app')).toHaveClass(/flight/)
  })
})
