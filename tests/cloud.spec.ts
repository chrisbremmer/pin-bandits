import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'

// The Cloudflare copy in Cloudflare's own runtime, on this computer only.
const password = 'raccoon & co'
const running = new Set<ChildProcess>()
const folders: string[] = []
const visits: BrowserContext[] = []
const state = () => {
  const folder = mkdtempSync(join(tmpdir(), 'pin-cloud-'))
  folders.push(folder)
  return folder
}
async function serve(port: number, folder: string, secret = password) {
  const child = spawn(
    'node',
    [
      'node_modules/wrangler/bin/wrangler.js',
      'dev',
      ...['--ip', '127.0.0.1', '--port', String(port), '--inspector-port', '0'],
      ...[
        '--persist-to',
        folder,
        '--var',
        'PARTY_PASSWORD:' + secret,
        '--show-interactive-dev-session=false',
      ],
    ],
    { env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' }, detached: true },
  )
  running.add(child)
  let log = ''
  await new Promise<void>((resolve, reject) => {
    const hear = (d: Buffer) => {
      log += d
      if (/Ready on/.test(log)) resolve()
    }
    child.stdout!.on('data', hear)
    child.stderr!.on('data', hear)
    child.once('exit', () => reject(new Error(log)))
  })
  return { url: 'http://127.0.0.1:' + port, stop: () => stop(child) }
}
async function stop(child: ChildProcess) {
  if (!running.delete(child)) return
  const gone = new Promise((done) => child.once('exit', done))
  // Wrangler starts the runtime as its own child.
  process.kill(-child.pid!, 'SIGTERM')
  await gone
}
let next = 0
test.beforeAll(({}, info) => {
  if (!existsSync('dist/index.html')) throw new Error('Run npm run build first.')
  next = 5300 + info.workerIndex * 10
})
// Forgotten pages and servers would keep working away behind the next test.
test.afterEach(async () => {
  await Promise.all(visits.splice(0).map((visit) => visit.close()))
  await Promise.all([...running].map(stop))
})
test.afterAll(() => {
  for (const folder of folders) rmSync(folder, { recursive: true, force: true })
})

const enter = async (page: Page, secret = password) => {
  await page.getByLabel('Password').fill(secret)
  await page.getByRole('button', { name: 'Open the door' }).click()
}
const room = (page: Page, id: string) => page.locator(`#party [data-party="${id}"]:visible`).first()
async function friend(browser: Browser, url: string, size = { width: 390, height: 844 }) {
  const visit = await browser.newContext({ viewport: size, reducedMotion: 'reduce' })
  visits.push(visit)
  const page = await visit.newPage()
  await page.goto(url)
  await enter(page)
  return page
}
async function duel(browser: Browser, url: string) {
  const ada = await friend(browser, url, { width: 1280, height: 800 })
  await ada.locator('[data-cmd=drop]').waitFor({ timeout: 20000 })
  await ada.locator('[data-cmd=party]').click()
  await room(ada, 'name').fill('Ada')
  await room(ada, 'create').click()
  // The invite lives after the #, so it has to survive the password page.
  const bo = await friend(browser, url + '/#party.' + (await room(ada, 'invite').getAttribute('data-code')))
  await room(bo, 'name').fill('Bo')
  await room(bo, 'join').click()
  await expect(ada.locator('#party')).toContainText('Bo')
  await room(ada, 'next').click()
  for (const p of [ada, bo]) await expect(p.locator('#party')).toHaveCount(0)
  return [ada, bo]
}
async function drop(page: Page) {
  await page.waitForTimeout(250)
  await page.locator('[data-cmd=drop]').click()
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
}
async function finish(page: Page) {
  await expect(page.locator('dialog .door').first()).toBeVisible({ timeout: 15000 })
  await page.waitForTimeout(250)
  await page.locator('[data-cmd="choose:getaway"]').click()
  await expect(page.locator('#app')).toHaveAttribute('data-phase', 'getaway')
  await expect(page.locator('#app:not(.flight)')).toBeVisible()
  await drop(page)
  await expect(page.locator('dialog[open] .total')).toBeVisible({ timeout: 15000 })
}

test('friends pass the door, race, and carry on after the server restarts mid-round', async ({ browser }) => {
  test.setTimeout(180000)
  const folder = state()
  const port = next++
  const first = await serve(port, folder)
  const [ada, bo] = await duel(browser, first.url)
  for (const p of [ada, bo]) for (let i = 0; i < 2; i++) await drop(p)
  await first.stop()
  // Keep playing while it is gone. The moves go out once it is back.
  await drop(ada)
  await serve(port, folder)
  await drop(ada)
  for (let i = 0; i < 2; i++) await drop(bo)
  await Promise.all([finish(ada), finish(bo)])
  for (const p of [ada, bo]) {
    await expect(p.locator('dialog[open]')).toContainText(/win by|wins by|dead heat/i, { timeout: 15000 })
    const shown = parseInt(await p.locator('dialog[open] .total').first().innerText())
    await expect(p.locator('dialog[open] #standings')).toContainText(String(shown))
  }
})

test('the door stays shut without the password, and a new password asks again', async ({ page, request }) => {
  const folder = state()
  const port = next++
  const first = await serve(port, folder)
  for (const path of ['/', '/index.html', '/logo.webp', '/nothing'])
    expect((await request.get(first.url + path, { maxRedirects: 0 })).status(), path).toBe(401)
  const knock = await request.post(first.url + '/api/party', { data: { version: 'pb3', op: 'hello' } })
  expect([knock.status(), (await knock.json()).code]).toEqual([401, 'password'])
  await page.goto(first.url)
  await enter(page, 'let me in')
  await expect(page.getByRole('alert')).toContainText('Try again')
  await enter(page)
  await page.locator('[data-cmd=drop]').waitFor({ timeout: 20000 })
  await page.locator('[data-cmd=party]').click()
  await room(page, 'name').fill('Ada')
  await room(page, 'create').click()
  await expect(room(page, 'invite')).toBeVisible()
  await first.stop()
  await serve(port, folder, 'a different one')
  await expect(page.getByLabel('Password')).toBeVisible({ timeout: 20000 })
  await enter(page, 'a different one')
  await expect(page.locator('[data-cmd=drop]')).toBeVisible({ timeout: 20000 })
})

test('without a password nothing is served', async ({ request }) => {
  const { url } = await serve(next++, state(), 'short')
  expect((await request.get(url)).status()).toBe(503)
  expect((await request.post(url + '/api/party', { data: {} })).status()).toBe(503)
})
