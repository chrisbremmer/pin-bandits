// Live rooms need the party server and the production build, so this file runs
// its own server. Run `npm run build` first.
import {
  test,
  expect,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join as within } from 'node:path'
import { version } from '../src/challenge'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { breathe } from './support'

test.use({
  launchOptions: async ({ browserName }, use) => {
    await use(browserName === 'chromium' ? { args: ['--enable-unsafe-swiftshader'] } : {})
  },
})
test.setTimeout(120000)

let server: ChildProcess
let base = ''
let folder = ''
async function serve(port = 0) {
  // The league of this checkout belongs to whoever plays here. A server takes
  // its file for itself, and clears out routes from other rules.
  folder ||= mkdtempSync(within(tmpdir(), 'pb-party-'))
  server = spawn(process.execPath, ['--import', 'tsx', 'server/party.mjs', '--port', String(port)], {
    env: { ...process.env, HOST: '127.0.0.1', LEAGUE_DATA: within(folder, 'league.json') },
  })
  base = await new Promise<string>((resolve, reject) => {
    let text = ''
    server.stdout!.on('data', (chunk) => {
      const url = /http:\/\/127\.0\.0\.1:\d+/.exec((text += chunk))
      if (url) resolve(url[0])
    })
    server.on('exit', () => reject(Error('The party server stopped')))
  })
}
const halt = () =>
  new Promise<void>((resolve) => {
    if (!server || server.exitCode !== null) return resolve()
    server.once('exit', () => resolve())
    server.kill()
  })

test.beforeAll(async ({ browser }) => {
  test.skip(!existsSync('dist/index.html'), 'Run npm run build first')
  await initPhysics()
  await serve()
  const page = await browser.newPage()
  await page.goto(base)
  await expect(page.locator('[data-cmd=drop]')).toBeVisible({ timeout: 20000 })
  const wired = await page.locator('[data-cmd=party]').count()
  await page.close()
  test.skip(!wired, 'The cabinet has no party button yet')
})
test.afterAll(async () => {
  await halt()
  if (folder) rmSync(folder, { recursive: true, force: true })
})

const room = (page: Page, id: string) => page.locator(`#party [data-party="${id}"]:visible`).first()
const plate = (page: Page) => page.locator('[data-party=pill]')
// The same actions also appear in the cabinet's own receipt, under the dialog.
const receipt = (page: Page, id?: string) =>
  page.locator('dialog[open]:not(#party) [data-party=receipt]' + (id ? ` [data-party="${id}"]` : ''))
const title = (page: Page) => page.locator('#party-title')
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true }
const wide = { viewport: { width: 844, height: 390 }, hasTouch: true }
const desktop = { viewport: { width: 1366, height: 768 } }

const errors: string[] = []
test.beforeEach(() => void (errors.length = 0))
test.afterEach(() => expect(errors).toEqual([]))

/** Every caller gets its own browser context, so nobody shares storage. */
async function visit(browser: Browser, options: BrowserContextOptions, path = '/') {
  const context = await browser.newContext({ reducedMotion: 'reduce', ...options })
  await context.addInitScript(() => {
    if (location.protocol.startsWith('http')) localStorage.setItem('pb-intro', '1')
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(base + path)
  await expect(page.locator('#app[data-phase]')).toBeVisible({ timeout: 20000 })
  return page
}
async function host(
  browser: Browser,
  name: string,
  kind: 'duel' | 'tour',
  options: BrowserContextOptions = phone,
  on?: Page,
) {
  const page = on ?? (await visit(browser, options))
  await page.locator('[data-cmd=party]').click()
  await room(page, 'name').fill(name)
  await room(page, kind).click()
  await room(page, 'create').click()
  const code = (await room(page, 'invite').getAttribute('data-code'))!
  expect(code).toMatch(/^[A-Z2-9]{10}$/)
  return { page, code }
}
async function join(
  browser: Browser,
  code: string,
  name: string,
  options: BrowserContextOptions,
  how = 'join',
) {
  const page = await visit(browser, options, '/#party.' + code)
  await room(page, 'name').fill(name)
  // The invite leaves the address bar before anyone can copy it onward.
  expect(page.url()).not.toContain(code)
  await room(page, how).click()
  await expect(room(page, 'roster')).toContainText(name)
  return page
}
/** One cabinet input, skipping whatever it animates, that is sure to count. */
async function move(page: Page, command: string) {
  const step = (tap: { before: string; command: string } | null) =>
    page.evaluate((tap) => {
      const app = document.querySelector<HTMLElement>('#app')!
      const now = [
        app.dataset.phase,
        document.querySelectorAll('.balls .full').length,
        !!document.querySelector('dialog[open]'),
      ].join()
      document.querySelector<HTMLButtonElement>('[data-cmd=skip]')?.click()
      // Look and tap in one go, or a late result could turn into a second drop.
      if (tap && now === tap.before && !app.classList.contains('flight')) {
        document.querySelector<HTMLButtonElement>(`[data-cmd="${tap.command}"]`)?.click()
      }
      return now
    }, tap)
  const before = await step(null)
  await page.locator(`[data-cmd="${command}"]:visible`).click()
  await page.waitForTimeout(200)
  await expect(async () => expect(await step({ before, command })).not.toBe(before)).toPass({
    timeout: 30000,
  })
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible()
  await page.waitForTimeout(200)
}
async function finish(page: Page, drops = 4) {
  for (let i = 0; i < drops; i++) await move(page, 'drop')
  await move(page, 'choose:getaway')
  await move(page, 'drop')
  await expect(page.locator('dialog[open] .total')).toBeVisible({ timeout: 15000 })
}
const score = async (page: Page) => parseInt(await page.locator('dialog[open] .total').innerText(), 10)

test('a duel stays sealed, streams to a watcher, ties honestly and offers a rematch', async ({ browser }) => {
  const { page: ada, code } = await host(browser, 'Ada', 'duel')
  const bo = await join(browser, code, 'Bo', desktop)
  const vi = await join(browser, code, 'Vi', wide, 'spectate')
  const heard: string[] = []
  ada.on('response', async (r) => {
    if (r.url().endsWith('/api/party')) heard.push(await r.text().catch(() => ''))
  })
  await room(ada, 'next').click()
  for (const page of [ada, bo]) {
    await expect(page.locator('#party')).toHaveCount(0)
    await expect(page.locator('[data-cmd=drop]')).toBeVisible()
  }
  await expect(room(vi, 'roster')).toContainText('Drop 1 of 4')

  for (let i = 0; i < 4; i++) await move(bo, 'drop')
  // No chips ride on a round, so its doors speak of points.
  await expect(bo.locator('dialog[open] .door .odds').first()).toHaveText(/^Pays .* half of the time$/)
  await move(bo, 'choose:getaway')
  // Ada learns that Bo is on a bonus, and nothing about which or how.
  await expect(plate(ada)).toContainText('On the bonus')
  await plate(ada).click()
  await expect(room(ada, 'roster')).toContainText('On the bonus')
  await expect(ada.locator('#party [data-party^="watch:"]')).toHaveCount(0)
  const live = heard.filter((text) => JSON.parse(text).round)
  for (const text of live) {
    for (const m of JSON.parse(text).members)
      if (m.name === 'Bo') expect(m.actions ?? m.phase ?? m.points).toBeUndefined()
    expect(text).not.toContain('getaway')
  }
  expect(live.length).toBeGreaterThan(2)
  // Vi sees the same run acted out on a second cabinet.
  await room(vi, 'watch:2').click()
  await expect(vi.locator('[data-party=stage] canvas')).toBeVisible()
  await expect(room(vi, 'caption')).toContainText('Live')
  await expect(room(vi, 'caption')).toContainText('Planning the next move', { timeout: 15000 })

  await room(vi, 'react:1').click()
  await expect(ada.locator('.pp-pop')).toContainText('Vi')
  await room(ada, 'play').click()

  await move(bo, 'drop')
  await expect(receipt(bo)).toContainText('Waiting for Ada')
  await expect(room(vi, 'caption')).toContainText('Finished', { timeout: 15000 })
  await finish(ada)
  expect(await score(ada)).toBe(await score(bo))
  for (const page of [ada, bo]) await expect(receipt(page)).toContainText('Dead heat')

  // A finished rival opens up, and the ledger remembers the tie.
  await receipt(ada, 'room').click()
  await expect(title(ada)).toHaveText('Dead heat')
  await room(ada, 'watch:2').click()
  await expect(room(ada, 'caption')).toContainText('Drop 1')
  await room(ada, 'unwatch').click()
  await room(ada, 'next').click()
  await expect(ada.locator('#party')).toHaveCount(0)
  await receipt(bo, 'play').click()
  await expect(bo.locator('dialog[open]')).toHaveCount(0)
  await expect(bo.locator('.balls .full')).toHaveCount(4)
  await plate(bo).click()
  await room(bo, 'leave').click()
  await breathe(bo)
  await room(bo, 'leave').click()
  await expect(room(bo, 'friends')).toContainText(/Ada\s*0 \+1 tied/)
  await room(bo, 'clear').click()
  await breathe(bo)
  await room(bo, 'clear').click()
  await expect(room(bo, 'friends')).not.toContainText('Ada')
})

test('a duel with an ante asks first, holds the pot through a refresh and pays it once', async ({
  browser,
}) => {
  const { page: ada, code } = await host(browser, 'Ada', 'duel')
  const bo = await join(browser, code, 'Bo', desktop)
  const vi = await join(browser, code, 'Vi', wide, 'spectate')
  await expect(room(ada, 'pot')).toHaveText('No ante')
  await expect(bo.locator('#party [data-party^="ante:"]')).toHaveCount(0)
  await room(ada, 'ante:500').click()
  await expect(room(ada, 'pot')).toHaveText('Pot 1,000')
  // The match cannot start until Bo agrees to the price on the button.
  await expect(room(ada, 'next')).toHaveCount(0)
  await expect(room(bo, 'ready')).toHaveText('Ready · 500 chips')
  await expect(vi.locator('#party [data-party=ready]')).toHaveCount(0)
  await room(bo, 'ready').click()
  await room(ada, 'ante:2500').click()
  await expect(room(bo, 'ready')).toHaveText('Ready · 2,500 chips')
  await room(ada, 'ante:500').click()
  await expect(room(bo, 'ready')).toHaveText('Ready · 500 chips')
  await room(bo, 'ready').click()
  await expect(room(ada, 'next')).toContainText('500 chips')
  await room(ada, 'next').click()
  await expect(plate(ada)).toContainText('Pot 1,000')
  await expect(plate(bo)).toContainText('Pot 1,000')
  await expect(room(vi, 'pot')).toHaveText('Pot 1,000')

  await finish(bo)
  await expect(receipt(bo, 'pot')).toHaveText('Pot 1,000')
  await bo.reload()
  await expect(room(bo, 'pot')).toHaveText('Pot 1,000', { timeout: 20000 })
  await finish(ada)
  // Same seed, same shots: an honest tie, so the pot is split.
  await expect(receipt(ada, 'winnings')).toHaveText('You split it for 500 chips')
  await expect(room(bo, 'winnings')).toHaveText('You split it for 500 chips')
  await expect(room(vi, 'winnings')).toHaveText('Ada won 500 · Bo won 500')
  await bo.reload()
  await expect(room(bo, 'winnings')).toHaveText('You split it for 500 chips', { timeout: 20000 })
  const books = await Promise.all(
    [ada, bo, vi].map((p) => p.evaluate(() => JSON.parse(sessionStorage.getItem('pb-party-antes') ?? '{}'))),
  )
  expect(books.map((b) => b.closed ?? [])).toEqual([[code + '.1'], [code + '.1'], []])

  // A rematch is a new pot, and calling it off returns every ante.
  await expect(receipt(ada, 'next')).toHaveCount(0)
  await room(bo, 'ready').click()
  await receipt(ada, 'next').click()
  await expect(plate(bo)).toContainText('Pot 1,000')
  await plate(ada).click()
  await room(ada, 'off').click()
  await breathe(ada)
  await room(ada, 'off').click()
  for (const page of [ada, bo])
    await expect
      .poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('pb-party-antes')!)))
      .toEqual({ paid: {}, closed: [code + '.1', code + '.2'] })
  await expect(room(ada, 'next')).toHaveCount(0)
  await expect(room(ada, 'ante:500')).toHaveAttribute('aria-pressed', 'true')
})

test('antes move real chips, lend to a short stack and leave a solo heist waiting', async ({ browser }) => {
  const chips = (page: Page) =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('pb-bank')!) as { chips: number }).chips)
  const { page: ada, code } = await host(browser, 'Ada', 'duel')
  // Ada has a buy-in on the table when the duel begins.
  await room(ada, 'close').click()
  await move(ada, 'drop')
  const solo = (await ada.locator('#score').textContent())!
  expect(await chips(ada)).toBe(900)
  const bo = await visit(browser, desktop)
  await bo.evaluate(() => {
    const b = JSON.parse(localStorage.getItem('pb-bank') ?? 'null')
    localStorage.setItem(
      'pb-bank',
      JSON.stringify({ ...b, v: 1, chips: 80, heists: 1, daily: { day: '', rung: 0 } }),
    )
  })
  await bo.goto('about:blank')
  await bo.goto(base + '/#party.' + code)
  await room(bo, 'name').fill('Bo')
  await room(bo, 'join').click()
  await plate(ada).click()
  await room(ada, 'ante:500').click()
  await room(bo, 'ready').click()
  await room(ada, 'next').click()
  await expect(plate(ada)).toContainText('Pot 1,000')
  await expect.poll(() => chips(ada)).toBe(400)
  await expect.poll(() => chips(bo)).toBe(0)
  await finish(bo)
  // One different chute is enough to break the tie on nearly every board.
  await ada.keyboard.press('1')
  await finish(ada)
  const [a, b] = [await score(ada), await score(bo)]
  await expect(receipt(bo, 'winnings')).toBeVisible()
  const share = a === b ? [500, 500] : a > b ? [1000, 0] : [0, 1000]
  await expect.poll(() => chips(ada)).toBe(400 + share[0])
  await expect.poll(() => chips(bo)).toBe(Math.max(0, share[1] - 420))
  // Leaving the room brings the unfinished heist back with its buy-in.
  await ada.locator('dialog[open]:not(#party) [data-cmd=party]').click()
  await room(ada, 'leave').click()
  await breathe(ada)
  if (await room(ada, 'leave').isVisible()) await room(ada, 'leave').click()
  await expect(ada.locator('#score')).toHaveText(solo)
  await expect(ada.locator('.balls .full')).toHaveCount(3)
})

test('a save cannot replace the chips in the middle of a round', async ({ browser }) => {
  const { page: ada, code } = await host(browser, 'Ada', 'duel')
  const bo = await join(browser, code, 'Bo', phone)
  await room(ada, 'next').click()
  await expect(bo.locator('#party')).toHaveCount(0)
  await bo.locator('.purse').click()
  await bo.locator('dialog [data-cmd=save]').click()
  await expect(bo.locator('dialog[open]')).toContainText('Finish your party round first')
  await expect(bo.locator('dialog [data-cmd="save:copy"]')).toBeVisible()
  await expect(bo.locator('#paste, dialog [data-cmd="save:undo"]')).toHaveCount(0)
  await bo.locator('dialog .close').click()
  await bo.locator('dialog .close').click()
  await move(bo, 'drop')
})

test('party, solo and practice never trap or free-ride each other', async ({ browser }) => {
  const ride = (page: Page) =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('pb-bank')!) as { ride: unknown }).ride)
  const { page: ada, code } = await host(browser, 'Ada', 'duel')
  const bo = await join(browser, code, 'Bo', phone)
  // The doors open over the party window and still work.
  await room(ada, 'close').click()
  for (let i = 0; i < 3; i++) await move(ada, 'drop')
  await ada.locator('[data-cmd=drop]').click()
  await plate(ada).click()
  await expect(ada.locator('dialog[open] .door').first()).toBeVisible({ timeout: 30000 })
  await ada.waitForTimeout(250)
  await ada.locator('[data-cmd="choose:getaway"]').click()
  await expect(ada.locator('#app')).toHaveAttribute('data-phase', 'getaway')
  // The first tap during the vault-door flourish only skips it.
  await expect(ada.locator('#app:not(.flight)')).toBeVisible()
  await ada.waitForTimeout(250)
  await room(ada, 'next').click()
  await expect(ada.locator('#app')).toHaveAttribute('data-phase', 'setup')
  // A practice receipt inside a round is an ordinary practice receipt.
  await expect(bo.locator('#party')).toHaveCount(0)
  await bo.locator('nav [data-cmd=practice]').click()
  await bo.locator('[data-cmd="try:getaway"]').click()
  await bo.waitForTimeout(250)
  await move(bo, 'drop')
  await expect(bo.locator('dialog[open] [data-cmd=done]')).toBeVisible({ timeout: 15000 })
  await bo.locator('dialog[open] [data-cmd=done]').click()
  await expect(bo.locator('#app')).toHaveAttribute('data-phase', 'setup')
  await move(bo, 'drop')
  expect(await ride(bo)).toBeNull()
  // Walking out of the round for a solo board means a real buy-in again.
  await bo.locator('[data-cmd=options]').click()
  await bo.locator('dialog [data-cmd=leave]').click()
  await bo.locator('dialog [data-cmd=fresh]').click()
  await expect(bo.locator('.ticket')).toBeVisible()
  await bo.waitForTimeout(250)
  await move(bo, 'drop')
  expect(await ride(bo)).not.toBeNull()
})

test('the Lab stays shut while the table waits, even from a practice board', async ({ browser }) => {
  const { page: ada, code } = await host(browser, 'Ada', 'duel')
  const bo = await join(browser, code, 'Bo', phone)
  await room(ada, 'next').click()
  await expect(bo.locator('#party')).toHaveCount(0)
  await move(bo, 'drop')
  const lab = async () => {
    await bo.locator('nav [data-cmd=options]').click()
    await bo.locator('dialog[open] [data-cmd=lab]').click()
    await expect(bo.locator('dialog[open] h2')).toHaveText('The Lab')
  }
  const refused = async () => {
    await lab()
    await expect(bo.locator('dialog[open]')).toContainText('Finish the party round first')
    await expect(bo.locator('.labrow')).toHaveCount(0)
    await bo.locator('dialog[open] [data-cmd=close]').last().click()
  }
  await refused()
  await bo.locator('nav [data-cmd=practice]').click()
  await bo.locator('[data-cmd="try:getaway"]').click()
  await expect(bo.locator('#best')).toHaveText('Practice mode')
  await refused()
  // Out of the room, the Lab opens and leaves no trace of the abandoned round behind it.
  await bo.locator('nav [data-cmd=party]').click()
  await room(bo, 'leave').click()
  await room(bo, 'leave').click()
  await expect(room(bo, 'create')).toBeVisible()
  await room(bo, 'close').click()
  await lab()
  await bo.locator('[data-cmd="lab:dead-centre"]').click()
  await expect(bo.locator('#best')).toHaveText('Lab heist')
  await bo.locator('nav [data-cmd=options]').click()
  await bo.locator('dialog[open] [data-cmd=leave]').click()
  await expect(bo.locator('#score')).toHaveText('0000')
  await expect(bo.locator('.stake')).toBeVisible()
})

test('a vault of the job waits while a party round has its table, and gets it back', async ({ browser }) => {
  const page = await visit(browser, phone, '/#job')
  await page.locator('dialog[open] [data-cmd="job:start"]:not([inert] *)').click()
  await expect(page.locator('.jobplate')).toBeVisible()
  await expect(page.locator('#controls:not([inert])')).toBeVisible()
  await move(page, 'drop')
  const score = (await page.locator('#score').textContent())!
  const { page: ada, code } = await host(browser, 'Ada', 'duel', phone, page)
  await join(browser, code, 'Bo', phone)
  await room(ada, 'next').click()
  // The round's own board, with nothing of the job's on it.
  await expect(ada.locator('#party')).toHaveCount(0)
  await expect(ada.locator('.balls .full')).toHaveCount(4)
  await expect(ada.locator('.jobplate')).toHaveCount(0)
  await move(ada, 'drop')
  // Out of the room, the vault stands as it was left.
  await ada.locator('nav [data-cmd=party]').click()
  await room(ada, 'leave').click()
  await room(ada, 'leave').click()
  await expect(ada.locator('.jobplate b')).toHaveText('Vault 1 of 3')
  await expect(ada.locator('#score')).toHaveText(score)
  await expect(ada.locator('.balls .full')).toHaveCount(3)
})

test('today’s vault stays shut as well while the table waits', async ({ browser }) => {
  const { page: ada, code } = await host(browser, 'Ada', 'duel')
  const bo = await join(browser, code, 'Bo', phone)
  await room(ada, 'next').click()
  await expect(bo.locator('#party')).toHaveCount(0)
  await move(bo, 'drop')
  const follow = () => bo.evaluate(() => void (location.hash = '#today'))
  const refused = async () => {
    await follow()
    await expect(bo.locator('#toast')).toHaveText('Finish the party round first.')
    await bo.waitForTimeout(1200)
    await expect(bo.locator('dialog[open]')).toHaveCount(0)
    await expect(bo).toHaveURL((url) => !url.hash)
  }
  await refused()
  await bo.locator('nav [data-cmd=practice]').click()
  await bo.locator('[data-cmd="try:getaway"]').click()
  await expect(bo.locator('#best')).toHaveText('Practice mode')
  await bo.evaluate(() => void (document.querySelector('#toast')!.textContent = ''))
  await refused()
  // Nobody waits for them any more, so the paper opens.
  await bo.locator('nav [data-cmd=party]').click()
  await room(bo, 'leave').click()
  await room(bo, 'leave').click()
  await room(bo, 'close').click()
  await follow()
  await expect(bo.locator('dialog[open] [data-cmd="today:look"]')).toBeVisible()
})

test('a refresh and a dropped connection both resume the same run', async ({ browser }) => {
  const { page: ada, code } = await host(browser, 'Ada', 'duel')
  const bo = await join(browser, code, 'Bo', phone)
  await room(ada, 'next').click()
  await expect(bo.locator('#party')).toHaveCount(0)
  await move(bo, 'drop')
  const before = (await bo.locator('#score').textContent())!
  await bo.reload()
  await expect(bo.locator('.balls .full')).toHaveCount(3, { timeout: 20000 })
  await expect(bo.locator('#score')).toHaveText(before)

  await bo.context().setOffline(true)
  await move(bo, 'drop')
  await expect(plate(bo)).toContainText('Reconnecting', { timeout: 15000 })
  await move(bo, 'drop')
  await bo.context().setOffline(false)
  await expect(plate(ada)).toContainText('Drop 4 of 4', { timeout: 20000 })
  await expect(plate(bo)).toContainText('Drop 1 of 4', { timeout: 20000 })

  // Wandering off to a solo board leaves a way back.
  await bo.locator('[data-cmd=options]').click()
  await bo.locator('dialog[open] [data-cmd=leave]').click()
  await bo.locator('dialog[open] [data-cmd=fresh]').click()
  await move(bo, 'drop')
  await expect(plate(bo)).toContainText('Resume')
  await plate(bo).click()
  await expect(bo.locator('.balls .full')).toHaveCount(1)
  await finish(bo, 1)
  await expect(receipt(bo)).toContainText('Waiting for Ada')
})

test('a double tap in the crew room neither drops a ball nor leaves the crew', async ({ browser }) => {
  const { page: ada, code } = await host(browser, 'Ada', 'duel')
  await join(browser, code, 'Bo', phone)
  const twice = async (on: Locator) => {
    // The crew page is drawn anew with every bit of news, so a button may be gone for a moment.
    let box: Awaited<ReturnType<Locator['boundingBox']>> = null
    await expect.poll(async () => (box = await on.boundingBox())).toBeTruthy()
    const { x, y, width, height } = box!
    const tap = () => ada.touchscreen.tap(x + width / 2, y + height / 2)
    await tap()
    await ada.waitForTimeout(150)
    await tap()
    await ada.waitForTimeout(300)
  }
  await twice(room(ada, 'leave'))
  await expect(room(ada, 'leave')).toContainText('Leave for good?')
  await expect(room(ada, 'roster')).toContainText('Bo')
  await twice(room(ada, 'next'))
  await expect(ada.locator('#party')).toHaveCount(0)
  await plate(ada).click()
  await twice(room(ada, 'play'))
  await expect(ada.locator('#party')).toHaveCount(0)
  await expect(ada.locator('#app.flight')).toHaveCount(0)
  await expect(ada.locator('.balls .full')).toHaveCount(4)
})

test('the host can hand over, remove a quiet player and survive a restart', async ({ browser }) => {
  const { page: ada, code } = await host(browser, 'Ada', 'tour')
  const bo = await join(browser, code, 'Bo', phone)
  const cy = await join(browser, code, 'Cy', phone)
  await room(ada, 'next').click()
  await expect(bo.locator('#party')).toHaveCount(0)
  await finish(bo)
  await plate(ada).click()
  await room(ada, 'leave').click()
  await expect(room(ada, 'leave')).toContainText('Leave for good?')
  await breathe(ada)
  await room(ada, 'leave').click()
  await expect(room(ada, 'create')).toBeVisible()
  // Bo inherits the room, and Cy never plays.
  await receipt(bo, 'room').click()
  await expect(room(bo, 'roster')).toContainText(/Bo\s*Host/)
  await room(bo, 'remove:3').click()
  await breathe(bo)
  await room(bo, 'remove:3').click()
  await expect(title(bo)).toHaveText('You win the round')
  await plate(cy).click()
  await expect(room(cy, 'notice')).toContainText('closed your seat')
  await expect(room(bo, 'mode:5')).toBeVisible()

  const port = Number(new URL(base).port)
  await halt()
  await expect(room(bo, 'notice')).toContainText('No answer', { timeout: 15000 })
  await serve(port)
  await expect(room(bo, 'notice')).toContainText('restarted', { timeout: 25000 })
  await expect(room(bo, 'create')).toBeVisible()
})

test('a five-round tour visits every venue and crowns the true total', async ({ browser }) => {
  const { page: ada, code } = await host(browser, 'Ada', 'tour', desktop)
  const ask = async (op: string, body: object) =>
    (
      await fetch(base + '/api/party', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version, op, code, ...body }),
      })
    ).json()
  const { token } = await ask('join', { name: 'Bot' })
  await expect(room(ada, 'roster')).toContainText('Bot')
  const venues = new Set<number>()
  let mine = 0
  let theirs = 0
  for (let round = 1; round <= 5; round++) {
    await (round === 1 ? room(ada, 'next') : receipt(ada, 'next')).click()
    await expect(ada.locator('#party')).toHaveCount(0)
    const { seed } = await ask('state', { token })
    venues.add(seed % 5)
    let g: Game = start(seed)
    const act = (a: Action) => (g = advance(g, a))
    for (let i = 0; i < 4; i++) act({ type: 'drop', lane: i, rail: -1 })
    act({ type: 'choose', mode: 'getaway' })
    act({ type: 'volley', wide: true, rail: -1 })
    theirs += g.setup + g.bonus
    await ask('play', { token, round, seed, actions: g.actions })
    await finish(ada)
    mine += await score(ada)
    await expect(receipt(ada).locator('[data-party="row:2"]')).toContainText(String(theirs))
  }
  expect(venues.size).toBe(5)
  await receipt(ada, 'room').click()
  const margin = mine - theirs
  await expect(title(ada)).toHaveText(
    margin ? (margin > 0 ? 'You win by ' : 'Bot wins by ') + Math.abs(margin) : 'Dead heat',
  )
  await expect(room(ada, 'standings').locator('[data-party="row:1"] td').last()).toHaveText(String(mine))
  await expect(room(ada, 'next')).toContainText('Rematch')
})

test('the plate and dialog stay clear of the controls on small screens', async ({ browser }) => {
  for (const [width, height] of [
    [360, 640],
    [390, 844],
    [844, 390],
    [1366, 768],
  ]) {
    const { page, code } = await host(browser, 'Ada', 'duel', { viewport: { width, height }, hasTouch: true })
    const bo = await join(browser, code, 'Bo', phone)
    await room(page, 'next').click()
    await expect(page.locator('#party')).toHaveCount(0)
    const pill = (await plate(page).boundingBox())!
    expect(pill.height).toBeGreaterThanOrEqual(44)
    for (const control of await page.locator('#app button:visible, #score, #board canvas').all()) {
      const box = (await control.boundingBox())!
      const apart =
        box.x >= pill.x + pill.width ||
        box.x + box.width <= pill.x ||
        box.y >= pill.y + pill.height ||
        box.y + box.height <= pill.y
      expect(apart, `${width}x${height} ${await control.getAttribute('data-cmd')}`).toBe(true)
    }
    await plate(page).click()
    for (const id of ['play', 'leave', 'react:0']) await expect(room(page, id)).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.context().close()
    await bo.context().close()
  }
})

test('static hosting explains the server and still works alone', async ({ browser }) => {
  const page = await visit(browser, phone)
  await page.route('**/api/party', (route) =>
    route.fulfill({ status: 404, contentType: 'text/html', body: '<h1>Not found</h1>' }),
  )
  await page.locator('[data-cmd=party]').click()
  await expect(page.locator('#party')).toContainText('npm run party -- --port 4174')
  await expect(page.locator('#party')).toContainText('Challenge links still work')
  await room(page, 'close').click()
  await expect(page.locator('#party')).toHaveCount(0)
  await move(page, 'drop')
  await expect(page.locator('.balls .full')).toHaveCount(3)
  // A seat saved from a server that has since vanished can be given up.
  await page.evaluate(() =>
    sessionStorage.setItem('pb-party', '{"seat":{"code":"ABCDEFGHJK","token":"x","boot":"y"}}'),
  )
  await page.reload()
  await plate(page).click({ timeout: 20000 })
  await room(page, 'leave').click()
  await breathe(page)
  await room(page, 'leave').click()
  await expect(plate(page)).toHaveCount(0)
})

test('somebody new meets the game first and then the friend who invited them', async ({ browser }) => {
  const { page: ada, code } = await host(browser, 'Ada', 'duel')
  const context = await browser.newContext({ reducedMotion: 'reduce', ...phone })
  const bo = await context.newPage()
  bo.on('pageerror', (e) => errors.push(e.message))
  await bo.goto(base + '/#party.' + code)
  await expect(bo.locator('dialog[open] .intro')).toBeVisible({ timeout: 20000 })
  await expect(title(bo)).not.toBeVisible()
  await bo.keyboard.press('Escape')
  await expect(title(bo)).toHaveText('You’re invited')
  await room(bo, 'name').fill('Bo')
  await room(bo, 'join').click()
  await expect(ada.locator('#party')).toContainText('Bo')
  await bo.reload()
  await expect(bo.locator('#app[data-phase]')).toBeVisible({ timeout: 20000 })
  await expect(bo.locator('dialog .intro')).toHaveCount(0)
})
