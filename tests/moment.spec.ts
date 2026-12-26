import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { missing, openDoors } from '../src/games/twist'
import { getawayHere } from '../src/games/jobodds'
import * as job from '../src/job'
import * as tin from '../src/tin'
import { reader } from '../worker/shots'

// The end of a vault, on the page: what is in sight, and for how long, before a card comes.
const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
const crew = tin.next(tin.blank(), job.stops)
const command = (page: Page, id: string) => page.locator(`[data-cmd="${id}"]`)
const dialog = (page: Page) => page.locator('dialog[open]')
const heading = (page: Page) => dialog(page).locator('h2').first()
const drop = (lane: number): Action => ({ type: 'drop', lane, rail: 1, nudge: 0 })

test.beforeAll(() => initPhysics())

/** The first vault that goes like this on its fourth ball, all four down one chute. */
function last(is: (g: Game, v: job.Vault) => boolean) {
  for (let dealt = 1; dealt < 3000; dealt++) {
    const v = job.deal(dealt, 0, 0, 0, [], cased)
    for (let lane = 0; lane < 5; lane++) {
      const four = [0, 1, 2, 3].map(() => drop(lane)),
        g = four.reduce(advance, start(v.seed, undefined, v.twist))
      const before = four.slice(0, 3).reduce(advance, start(v.seed, undefined, v.twist))
      if (before.setup < v.target && is(g, v)) return { dealt, four, v, g }
    }
  }
  throw new Error('No vault goes that way')
}
/** The page with this job in hand, and a watch on it. */
async function open(page: Page, dealt: number, actions: Action[], still = false) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 390, height: 844 })
  if (still) await page.emulateMedia({ reducedMotion: 'reduce' })
  if (page.url() === 'about:blank') await page.goto('/')
  const sheet = job.act(job.open(dealt, 0), actions, cased)
  await page.evaluate(
    (raw) => localStorage.setItem('pb-job', raw),
    JSON.stringify({ sheet, told: false, crew, also: [], jobs: 2, books: tin.sign(tin.blank(), crew) }),
  )
  await page.goto('about:blank')
  await page.goto('/#job')
  await expect(page.locator('#app[data-phase]:not(.flight) .jobplate').first()).toBeVisible({
    timeout: 30000,
  })
  await expect(page.locator('#controls[inert]')).toHaveCount(0)
  await page.evaluate(() => {
    const seen = { settled: 0, card: 0, names: [] as string[], gold: 0 }
    Object.assign(window, { seen })
    const look = () => {
      const { settled } = seen
      // What a ball or a throw added is said as soon as it has come to rest.
      if (document.querySelector('.scorebox .gain')) seen.settled ||= performance.now()
      if (document.querySelector('.face .flair-bits')) seen.gold++
      if (document.querySelector('dialog[open]')) return (seen.card = performance.now())
      if (settled) seen.names.push(document.querySelector('.fallen')?.textContent ?? '')
      requestAnimationFrame(look)
    }
    look()
  })
  return errors
}
const seen = (page: Page) =>
  page.evaluate(() => {
    const { settled, card, names, gold } = (
      window as unknown as { seen: { settled: number; card: number; names: string[]; gold: number } }
    ).seen
    return { wait: card - settled, names: [...new Set(names)], gold }
  })
const made = () => last((g, v) => g.setup >= v.target)

test('a last ball that makes the sum is looked at, with the name of who is paid, and a tap goes on at once', async ({
  page,
}) => {
  test.setTimeout(120000)
  const { dealt, four } = made(),
    says = `Vault cracked${crew[0]} is paid`
  const errors = await open(page, dealt, four.slice(0, 3))
  await command(page, 'drop').click()
  await expect(heading(page)).toHaveText('Pick a door', { timeout: 30000 })
  const whole = await seen(page)
  expect(whole.wait).toBeGreaterThan(2300)
  // The name stood there all that time, and has made way for the card.
  expect(whole.names).toEqual([says])
  await expect(page.locator('.fallen')).toHaveCount(0)
  await expect(page.locator('#tracker .roundname .caption')).toHaveText('Vault open')

  // The same ball once more, for somebody who has seen enough.
  await open(page, dealt, four.slice(0, 3))
  await command(page, 'drop').click()
  await expect(page.locator('.fallen.low')).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(500)
  await page.locator('#board').click({ position: { x: 60, y: 200 } })
  await expect(heading(page)).toHaveText('Pick a door', { timeout: 1500 })
  expect((await seen(page)).wait).toBeLessThan(2300)
  // The tap was for the table, and for nothing on the card that came up under it.
  await page.waitForTimeout(600)
  await expect(heading(page)).toHaveText('Pick a door')

  // A key does the same. Without motion the look is shorter.
  await open(page, dealt, four.slice(0, 3), true)
  await command(page, 'drop').click()
  await expect(heading(page)).toHaveText('Pick a door', { timeout: 30000 })
  const calm = await seen(page)
  expect(calm.wait).toBeGreaterThan(1300)
  expect(calm.wait).toBeLessThan(whole.wait)
  await open(page, dealt, four.slice(0, 3))
  await command(page, 'drop').click()
  await expect(page.locator('.fallen.low')).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(500)
  await page.keyboard.press('Space')
  await expect(heading(page)).toHaveText('Pick a door', { timeout: 1500 })
  expect(errors).toEqual([])
})

test('a throw that makes the rest is looked at just as long before the wages are paid', async ({ page }) => {
  // Short after four balls, and made by a wide throw.
  const way: Action[] = [
    { type: 'choose', mode: 'getaway' },
    { type: 'volley', wide: true, rail: 1 },
  ]
  const { dealt, four } = last((g, v) => !!missing(g) && job.sure(way.reduce(advance, g)) >= v.target)
  const errors = await open(page, dealt, [...four, way[0]])
  await page.keyboard.press('ArrowRight')
  await command(page, 'drop').click()
  await expect(heading(page)).toHaveText('Paid in full', { timeout: 30000 })
  const { wait, names } = await seen(page)
  expect(wait).toBeGreaterThan(2300)
  expect(names).toEqual([`Vault cracked${crew[0]} is paid`])
  expect(errors).toEqual([])
})

test('a last ball that falls short waits no longer than it did, throws no gold and opens no vault', async ({
  page,
}) => {
  // It pays, and the Getaway can still make the rest.
  const { dealt, four } = last(
    (g, v) =>
      g.setup < v.target &&
      g.setup > four3(g) &&
      openDoors(g).length === 1 &&
      getawayHere(g, cased).chance(missing(g)) > 0,
  )
  const errors = await open(page, dealt, four.slice(0, 3))
  await command(page, 'drop').click()
  await expect(heading(page)).toHaveText('One way out', { timeout: 30000 })
  const { wait, names, gold } = await seen(page)
  expect(wait).toBeLessThan(2000)
  expect([names, gold]).toEqual([[''], 0])
  // The panel beside the board says what the card says.
  await expect(page.locator('#tracker .roundname .caption')).toHaveText('One way out')
  expect(errors).toEqual([])
})
/** What the first three balls of a vault made. */
const four3 = (g: Game) =>
  g.actions.slice(0, 3).reduce(advance, start(g.seed, undefined, g.twist ?? undefined)).setup

test('an alarm says where the watchman has gone, on its page and where a vault is called off', async ({
  page,
}) => {
  /** The second vault of a job, its first one cracked to the point. */
  const second = (dealt: number) => {
    const s = job.open(dealt, 0),
      v = job.vault(s, cased),
      done = { ...start(v.seed, undefined, v.twist), phase: 'done' as const, setup: v.target },
      paid = job.settle(s, done, cased)
    return job.pick(paid, job.offer(paid)[0])
  }
  const four = [0, 1, 2, 3].map(() => drop(2)),
    way: Action[] = [...four, { type: 'choose', mode: 'getaway' }, { type: 'volley', wide: true, rail: 1 }]
  let dealt = 0,
    rang: job.Sheet | undefined
  while (!rang && ++dealt < 300) {
    if (job.watched(dealt, 1) === 2) continue
    const after = job.act(second(dealt), way, cased)
    if (after.alarms === 1) rang = after
  }
  const [was, is] = [0, 1].map((attempt) => job.watched(dealt, 1, attempt)!),
    moved = `The watchman has moved, and shuts chute ${is + 1}`
  expect(is).not.toBe(was)
  const hand = (sheet: job.Sheet, told = false) =>
    JSON.stringify({
      sheet,
      told,
      crew,
      also: sheet.log.map(() => []),
      jobs: 2,
      books: tin.sign(tin.blank(), crew),
    })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  const put = async (raw: string) => {
    await page.evaluate((raw) => localStorage.setItem('pb-job', raw), raw)
    await page.goto('about:blank')
    await page.goto('/#job')
  }
  await put(hand(rang!, true))
  await expect(heading(page)).toHaveText('Alarm 1 of 3', { timeout: 30000 })
  await expect(dialog(page)).toContainText(moved)

  // Three balls in, and nobody wants the fourth.
  await put(hand(job.act(second(dealt), four.slice(0, 3), cased)))
  await expect(page.locator('#app[data-phase]:not(.flight) .jobplate').first()).toBeVisible({
    timeout: 30000,
  })
  await command(page, 'job:sheet').first().click()
  await dialog(page).locator('details.quit summary').first().click()
  await command(page, 'job:quit').click()
  await expect(page.locator('#toast')).toHaveText(`Alarm 1 of 3 · Dealt again. ${moved}`)
})
