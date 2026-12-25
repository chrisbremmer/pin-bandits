// The 3.0 prototypes side by side on one cabinet: the front page, Today's Vault, the Job
// and the drop feel. The page comes from the dev server, and behind it stands the league
// that `npm run pb3` runs, on a file of its own.
import { test, expect, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { version } from '../src/challenge'
import type { Daily } from '../src/league'
import { lockOf, shotAt, shots, type Shot } from '../src/odds'
import { initPhysics } from '../src/physics'
import { advance, start, type Action } from '../src/rules'

test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } })

const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const dialog = (page: Page) => page.locator('dialog[open]')
const card = (page: Page) => page.locator('dialog[open] .bill')
const act = (page: Page, id: string) => card(page).locator(`.act[data-cmd="${id}"]`)
/** The front page's ticket on the cabinet, and the one of Today's Vault. */
const pass = (page: Page) => page.locator('#vault > .pass')
const ticket = (page: Page) => page.locator('#today')
const canvas = (page: Page) => page.locator('#board canvas')
const chutes = (page: Page) => page.locator('#board button[aria-keyshortcuts]')
const flying = (page: Page) => page.locator('#app.flight')
/** The ball of Today's Vault that goes next. */
const next = (page: Page, ball: number) => page.locator('.tabs .next b', { hasText: String(ball) })

let server: ChildProcess, dir: string, league: string
test.beforeAll(async () => {
  await initPhysics()
  dir = mkdtempSync(join(tmpdir(), 'pb-together-'))
  // The page is not its business here, but it looks for one.
  writeFileSync(join(dir, 'index.html'), '')
  server = spawn(
    process.execPath,
    ['--import', 'tsx', 'server/party.mjs', '--preview', '--port', '0', '--fresh'],
    { env: { ...process.env, HOST: '', LEAGUE_DATA: join(dir, 'pb3.json'), PARTY_DIST: dir } },
  )
  league = await new Promise<string>((resolve, reject) => {
    let said = ''
    server.stdout!.on('data', (chunk) => {
      const at = /^Open (http:\/\/localhost:\d+)\/#preview$/m.exec((said += chunk))
      if (at) resolve(at[1])
    })
    server.on('exit', () => reject(Error('The server stopped')))
  })
})
test.afterAll(() => {
  server.removeAllListeners('exit')
  server.kill()
  rmSync(dir, { recursive: true, force: true })
})

interface Seen {
  errors: string[]
  /** What this page asked the league. */
  asked: string[]
}
async function open(page: Page, address: string, motion: 'reduce' | 'no-preference' = 'reduce') {
  const seen: Seen = { errors: [], asked: [] }
  page.on('pageerror', (e) => seen.errors.push(e.message))
  await page.route('**/api/league', async (route) => {
    const request = route.request()
    seen.asked.push(request.postDataJSON().op)
    const headers = { ...request.headers(), origin: league }
    await route.fulfill({ response: await route.fetch({ url: league + '/api/league', headers }) })
  })
  await page.emulateMedia({ reducedMotion: motion })
  await page.goto(address)
  await expect(command(page, 'drop').or(dialog(page)).first()).toBeVisible({ timeout: 30000 })
  return seen
}
/** A card that has just come up is deaf for a moment, and so is the table under it. */
async function settled(page: Page) {
  await expect(page.locator('dialog[open] > [inert], #controls[inert]')).toHaveCount(0)
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(200)
}
/** What the league tells this page, asked with this page's own key. */
const ask = <T>(page: Page, op: string, body: object = {}) =>
  page.evaluate(
    async ([op, version, more]) => {
      const { token } = JSON.parse(localStorage.getItem('pb-league') ?? '{}')
      const body = JSON.stringify({ version, op, ...(token && op !== 'hello' ? { token } : {}), ...more })
      const headers = { 'Content-Type': 'application/json' }
      return (await fetch('/api/league', { method: 'POST', headers, body })).json()
    },
    [op, version, body] as const,
  ) as Promise<T>
async function daily(page: Page) {
  const { demo } = await ask<{ demo: { now: number } }>(page, 'hello')
  const d = new Date(demo.now),
    two = (n: number) => String(n).padStart(2, '0')
  const day = [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-')
  return ask<Daily>(page, 'daily', { day })
}
async function point(page: Page, { lane, rail }: Pick<Shot, 'lane' | 'rail'>) {
  await page.keyboard.press(String(lane + 1))
  await page.keyboard.press(rail < 0 ? 'ArrowLeft' : 'ArrowRight')
}
/** One ball by the keys, down to the end of its fall. */
async function ball(page: Page, shot: Pick<Shot, 'lane' | 'rail'>) {
  await settled(page)
  await point(page, shot)
  await command(page, 'drop').click()
  // Skip is deaf to the second half of a double tap.
  await page.waitForTimeout(450)
  await page
    .locator('.skip:visible')
    .click({ timeout: 1000 })
    .catch(() => {})
  await settled(page)
}
/** A tap on the glass over the chutes' columns, clear of the chutes themselves. */
async function tap(page: Page, lane: number) {
  const box = (await canvas(page).boundingBox())!
  await page.mouse.click(box.x + (box.width * (lane + 1)) / 6, box.y + box.height * 0.6)
}
const aimed = (page: Page, lane: number) =>
  expect(chutes(page).nth(lane)).toHaveAttribute('aria-pressed', 'true')
/** Which chutes a ring of lamplight asks somebody to pick from. */
const glowing = (page: Page) =>
  chutes(page).evaluateAll((all) =>
    all.flatMap((b, i) => (getComputedStyle(b, '::after').content === 'none' ? [] : [i])),
  )
/** From the front page to the paper, and from there to the two free balls. */
async function lookRound(page: Page) {
  await command(page, 'today:look').click({ timeout: 30000 })
  await expect(page.locator('.tell')).toContainText('You have balls')
  await settled(page)
}
/** Balls that open the lock on ball `on`, or that leave it shut for 0 with some of its picture lit. */
function planned({ seed, rules }: Pick<Daily, 'seed' | 'rules'>, on: number, balls = 4) {
  const lock = lockOf(seed, rules),
    plain = shots.filter((s) => !s.nudge)
  const go = (at: number, ball: number): Shot[] | undefined => {
    const lit = at & lock.whole
    if (lit === lock.whole || ball === balls)
      return (lit === lock.whole ? ball : 0) === on && lit ? [] : undefined
    for (const s of plain) {
      const rest = lock.free(at)[shotAt(s)] && go(lock.after(at, ball, shotAt(s)), ball + 1)
      if (rest) return [s, ...rest]
    }
  }
  return go(0, 0)
}
/** On to the glass with a look behind them that leaves something to do. */
async function sign(page: Page) {
  await lookRound(page)
  const { seed, rules } = await daily(page)
  const from = (await next(page, 3).isVisible()) ? 2 : 0
  const two = planned({ seed, rules: { ...rules, look: from } }, 0, from + 2)!
  for (const s of from ? two.slice(2) : two) await ball(page, s)
  await expect(command(page, 'today:sign:crew')).toBeEnabled({ timeout: 30000 })
  await command(page, 'today:sign:crew').click()
  await expect(page.locator('.offer button')).toHaveCount(2, { timeout: 30000 })
  await settled(page)
}

test('somebody who has been to none of its addresses meets the game as it is', async ({ page }) => {
  const { errors, asked } = await open(page, '/')
  await expect(dialog(page).locator('.intro')).toBeVisible()
  await dialog(page).locator('[data-cmd="close"].red').click()
  await expect(command(page, 'drop')).toBeVisible()
  await page.waitForTimeout(1500)
  await expect(ticket(page)).toBeHidden()
  await expect(pass(page)).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.classList.contains('has-today'))).toBe(false)
  // A league answers behind this page, and it has not been asked.
  expect(asked).toEqual([])
  const kept = await page.evaluate(() => Object.keys(localStorage))
  expect(kept.filter((key) => ['pb-league', 'pb-vault', 'pb-preview', 'pb-feel'].includes(key))).toEqual([])

  // Its address is one way in, and leaves its ticket on the cabinet from then on.
  await page.evaluate(() => (location.hash = '#today'))
  await expect(command(page, 'today:look')).toBeVisible({ timeout: 30000 })
  await dialog(page).locator('[data-cmd="close"]').click()
  await expect(ticket(page)).toContainText('Look round')
  await page.reload()
  await expect(ticket(page)).toBeVisible({ timeout: 30000 })
  expect(errors).toEqual([])
})

test('the front page opens Today’s Vault first, and is one or two taps away from everywhere in it', async ({
  page,
}) => {
  const { errors } = await open(page, '/#preview')
  // The order to try them in, and who the others in that crew are.
  await expect(card(page).locator('p').first()).toHaveText(
    'Look round today’s vault. Crack a vault or two in the Job. Then come back and crack today’s.',
  )
  const first = card(page).locator('.act').first()
  await expect(first).toHaveAttribute('data-cmd', 'today:open')
  await expect(first).toBeEnabled()
  await expect(first).toContainText('The computer plays the crew.')
  await expect(first.locator('em')).toHaveText(/^Watch /)
  await settled(page)
  await first.click()
  await expect(command(page, 'today:look')).toBeVisible({ timeout: 30000 })

  // Two taps from the paper, one from the glass and one from the card a look ends on.
  await settled(page)
  await dialog(page).locator('[data-cmd="close"]').click()
  await pass(page).click()
  await expect(card(page)).toBeVisible()
  await settled(page)
  await act(page, 'today:open').click()
  await lookRound(page)
  await pass(page).click()
  await expect(card(page)).toBeVisible()
  await settled(page)
  await dialog(page).locator('[data-cmd="close"]').click()
  for (const lane of [1, 3]) await ball(page, { lane, rail: 1 })
  await expect(command(page, 'today:sign:crew')).toBeVisible()
  await dialog(page).locator(':scope > .pass').click()
  await expect(card(page)).toBeVisible()
  // Whoever closes it is back at the card they came from.
  await settled(page)
  await dialog(page).locator('[data-cmd="close"]').click()
  await expect(command(page, 'today:sign:crew')).toBeVisible()
  expect(errors).toEqual([])
})
