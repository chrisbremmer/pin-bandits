import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { version } from '../src/challenge'
import { initPhysics } from '../src/physics'
import { start, type Game } from '../src/rules'
import * as job from '../src/job'
import * as tin from '../src/tin'
import { reader } from '../worker/shots'

// How the rest of the game says that a job waits. The Job's own screens are job.spec.ts.
const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
const crew = tin.next(tin.blank(), job.stops)
/** A job that has been played as far as this vault, and put away. */
function waiting(stop: number) {
  let s = job.open(2026, 0)
  while (s.stop < stop) {
    const v = job.vault(s, cased),
      done = { ...start(v.seed, undefined, v.twist), phase: 'done', setup: v.target } as Game
    s = job.settle(s, done, cased)
    s = job.pick(s, job.offer(s)[0])
  }
  return {
    sheet: s,
    told: false,
    crew,
    also: s.log.map(() => []),
    jobs: 1,
    tier: 0,
    books: tin.sign(tin.blank(), crew),
  }
}
async function open(page: Page, hash = '') {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // A league that is there and knows nobody, which is enough for Today's Vault to hang its ticket.
  await page.route('**/api/league', (route) =>
    route.request().postDataJSON().op === 'hello'
      ? route.fulfill({ json: { version, day: new Date().toISOString().slice(0, 10) } })
      : route.fulfill({ status: 503, json: { code: 'busy', message: 'Not now.' } }),
  )
  await page.addInitScript(
    (hand) => {
      if (!localStorage.getItem('pb-job')) localStorage.setItem('pb-job', hand)
      localStorage.setItem('pb-preview', 'out')
    },
    JSON.stringify(waiting(2)),
  )
  await page.goto('/' + hash)
  await expect(page.locator('#app[data-phase]')).toBeVisible({ timeout: 30000 })
  return errors
}

test.beforeAll(() => initPhysics())

test('a job that waits hangs beside Today’s Vault, in full view and under the thumb on every screen', async ({
  page,
}) => {
  test.setTimeout(90000)
  const errors = await open(page)
  const waits = page.locator('#tracker .parked'),
    today = page.locator('#today')
  await expect(today).toBeVisible()
  for (const [width, height] of [
    [390, 844],
    [390, 664],
    [360, 640],
    [320, 568],
    [768, 1024],
    [844, 390],
    [667, 375],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height })
    const size = width + 'x' + height
    await expect(waits, size).toContainText('Vault 3 of 5')
    // Nothing lies on any part of either ticket, and the job's is as big as a button.
    // The other one hangs askew, so its corners are not looked at.
    const bare = (ticket: typeof waits, edge: number) =>
      ticket.evaluate((el, edge) => {
        const { left, top, width, height } = el.getBoundingClientRect()
        const at = [edge, 0.3, 0.5, 0.7, 1 - edge]
        return at.every((x) =>
          at.every((y) => el.contains(document.elementFromPoint(left + width * x, top + height * y))),
        )
      }, edge)
    await expect.poll(() => bare(waits, 0.05), size).toBe(true)
    expect(await bare(today, 0.15), size).toBe(true)
    const box = (await waits.boundingBox())!
    expect(Math.min(box.width / 1.5, box.height), size).toBeGreaterThanOrEqual(43.9)
    // It has pushed nothing off the screen.
    await expect(waits, size).toBeInViewport({ ratio: 1 })
    for (const other of [
      '#controls .launch',
      'nav [data-cmd="party"]',
      'nav [data-cmd="options"]',
      '.bandit',
    ])
      await expect(page.locator(other), size + ' ' + other).toBeInViewport({ ratio: 1 })
    // The number of the vault is not cut off by it either.
    const words = waits.locator('small')
    expect(
      await words.evaluate((el) => {
        const range = document.createRange()
        range.setStart(el.firstChild!, 0)
        range.setEnd(el.firstChild!, 'Vault 3 of 5'.length)
        const [text, box] = [range.getBoundingClientRect(), el.getBoundingClientRect()]
        return text.right <= box.right + 1 && text.bottom <= box.bottom + 2
      }),
      size,
    ).toBe(true)
  }
  await waits.click()
  await expect(page.locator('#tracker .jobplate')).toContainText('Vault 3 of 5')
  expect(errors).toEqual([])
})

test('the front page says how far a job is that waits', async ({ page }) => {
  const errors = await open(page, '#preview')
  const act = page.locator('dialog[open] .act[data-cmd="job"]')
  await expect(act).toContainText(`Your job waits: Vault 3 of 5, for ${crew[2]}.`)
  await act.click()
  await expect(page.locator('#tracker .jobplate')).toContainText('Vault 3 of 5')
  // Without one it says what the Job is, and what to watch for.
  await page.evaluate(() => {
    localStorage.setItem('pb-job', '{}')
    location.hash = '#preview'
    location.reload()
  })
  await expect(act).toContainText('Watch if gadgets change your aim.')
  await expect(act).not.toContainText('waits')
  expect(errors).toEqual([])
})

test('a job put aside under the Lab catches up with another tab before its next ball', async ({ page }) => {
  test.setTimeout(90000)
  const errors = await open(page, '#job')
  const command = (on: Page, id: string) => on.locator('[data-cmd="' + id + '"]'),
    balls = (on: Page) => on.locator('.balls .full'),
    settled = (on: Page) =>
      expect(on.locator('dialog[open] > [inert], #controls[inert], #app.flight')).toHaveCount(0, {
        timeout: 30000,
      }),
    actions = () => page.evaluate(() => JSON.parse(localStorage.getItem('pb-job')!).sheet.actions)
  // A chute the watchman leaves open, whichever tab throws.
  const lane = [0, 1, 2, 3, 4].find((i) => i !== job.watched(2026, 2, 0))!
  const throws = async (on: Page, rail: string) => {
    await settled(on)
    await on.keyboard.press(String(lane + 1))
    await command(on, rail).click()
    await command(on, 'drop').click()
    await on.waitForTimeout(300)
    await settled(on)
  }
  await throws(page, 'right')
  await expect(balls(page)).toHaveCount(3)
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await command(page, 'lab:dead-centre').click()
  await expect(page.locator('#best')).toContainText('Lab')

  const other = await page.context().newPage()
  other.on('pageerror', (e) => errors.push(e.message))
  await other.emulateMedia({ reducedMotion: 'reduce' })
  await other.goto('/#job')
  await expect(balls(other)).toHaveCount(3, { timeout: 30000 })
  await throws(other, 'left')
  await expect(balls(other)).toHaveCount(2)
  const thrown = await actions(),
    score = await other.locator('#score').innerText()
  expect(thrown).toHaveLength(2)

  // The Lab is not disturbed. The job is, as soon as it has the table again.
  await page.bringToFront()
  await expect(page.locator('#best')).toContainText('Lab')
  await command(page, 'options').click()
  await page.locator('dialog[open] [data-cmd="leave"]').click()
  await expect(page.locator('#toast')).toHaveText('The job went on in another tab')
  await expect(balls(page)).toHaveCount(2)
  await expect(page.locator('#score')).toHaveText(score)
  await throws(page, 'right')
  const now = await actions()
  expect(now).toHaveLength(3)
  expect(now.slice(0, 2)).toEqual(thrown)
  expect(errors).toEqual([])
})
