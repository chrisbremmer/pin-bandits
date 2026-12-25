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
