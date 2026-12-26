import { spawn, type ChildProcess } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { breathe } from './support'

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
async function wrangler(port: number, folder: string, cwd: string, command: string[]) {
  const child = spawn(
    'node',
    [
      resolve('node_modules/wrangler/bin/wrangler.js'),
      ...command,
      ...['--ip', '127.0.0.1', '--port', String(port), '--inspector-port', '0'],
      '--show-interactive-dev-session=false',
    ],
    {
      cwd,
      env: {
        ...process.env,
        WRANGLER_SEND_METRICS: 'false',
        // Each test keeps its own list of running workers.
        WRANGLER_REGISTRY_PATH: join(folder, 'registry'),
        CI: '1',
      },
      detached: true,
    },
  )
  running.add(child)
  let log = ''
  await new Promise<void>((ready, reject) => {
    const hear = (d: Buffer) => {
      log += d
      if (/Ready on/.test(log)) ready()
    }
    child.stdout!.on('data', hear)
    child.stderr!.on('data', hear)
    child.once('exit', () => reject(new Error(log)))
  })
  return { url: 'http://127.0.0.1:' + port, stop: () => stop(child) }
}
const serve = (port: number, folder: string, secret = password, ...more: string[]) =>
  wrangler(port, folder, '.', ['dev', '--persist-to', folder, '--var', 'PARTY_PASSWORD:' + secret, ...more])
/** The short address, which hands everything to the worker beside it. */
async function front(port: number, folder: string) {
  // Cloudflare lists Pages projects and workers apart. Local runs share one list,
  // where two entries named pin-bandits would leave the page calling itself.
  const copy = join(folder, 'pages')
  cpSync('pages', copy, { recursive: true, filter: (path) => !path.includes('.wrangler') })
  const file = join(copy, 'wrangler.jsonc')
  writeFileSync(file, readFileSync(file, 'utf8').replace('"name": "pin-bandits"', '"name": "front"'))
  return wrangler(port, folder, copy, ['pages', 'dev'])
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
  await visit.addInitScript(() => localStorage.setItem('pb-intro', '1'))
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
  await page.addInitScript(() => localStorage.setItem('pb-intro', '1'))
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

test('the short address leads to the same locked game and the same parties', async ({ browser, request }) => {
  const folder = state()
  await serve(next++, folder)
  const { url } = await front(next++, folder)
  await expect(async () => expect((await request.get(url)).status()).toBe(401)).toPass({ timeout: 20000 })
  for (const path of ['/index.html', '/logo.webp', '/_worker.js'])
    expect((await request.get(url + path)).status(), path).toBe(401)
  const [ada, bo] = await duel(browser, url)
  for (const p of [ada, bo]) await drop(p)
  await expect(ada.locator('[data-party=pill]')).toContainText('Drop 2 of 4', { timeout: 15000 })
})

test('plain http never sees the password page', async ({ request }) => {
  const { url } = await serve(next++, state(), password, '--host', 'vault.test')
  for (const path of ['/', '/logo.webp', '/api/party']) {
    const answer = await request.get(url + path, { maxRedirects: 0 })
    // The local server rewrites where this leads. door.test.ts checks the real address.
    expect(answer.status(), path).toBe(301)
    expect(await answer.text()).not.toContain('password')
  }
})

test('the friends’ copy opens on the 3.0 card, and its league outlives a restart', async ({ browser }) => {
  test.setTimeout(120000)
  if (!existsSync('friends.nosync/index.html')) throw new Error('Run npm run friends:build first.')
  const folder = state()
  const port = next++
  const open = () =>
    wrangler(port, folder, '.', ['dev', '-c', 'wrangler.friends.jsonc', '--persist-to', folder])
  const first = await open()
  const phone = async (hash = '') => {
    const visit = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    visits.push(visit)
    const page = await visit.newPage()
    await page.goto(first.url + '/' + hash)
    return page
  }
  const press = async (page: Page, id: string) => {
    const button = page.locator(`[data-cmd="${id}"]:visible`).first()
    await button.waitFor({ timeout: 30000 })
    await breathe(page)
    await button.click({ timeout: 30000 })
  }
  const look = async (page: Page, how: string) => {
    await press(page, 'today:look')
    for (const lane of ['2', '4']) {
      await page.waitForTimeout(300)
      await page.keyboard.press(lane)
      await press(page, 'drop')
      await expect(page.locator('#app.flight')).toBeVisible()
      await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
    }
    await press(page, 'today:sign:' + how)
  }
  // No password, and the card instead of the live game.
  const ada = await phone()
  await expect(ada.locator('dialog[open] .bill h2')).toHaveText('Pin Bandits 3.0', { timeout: 30000 })
  await expect(ada.locator('.bill [data-cmd="today:open"]')).toBeEnabled()
  await expect(ada.locator('.bill')).not.toContainText('The computer plays the crew')
  await ada.locator('.bill [data-cmd="today:open"]').click()
  await look(ada, 'alone')
  await press(ada, 'today:found')
  await press(ada, 'today:invite')
  const invite = /#today\/\w{10}$/.exec(await ada.evaluate(() => navigator.clipboard.readText()))![0]

  await first.stop()
  await open()
  const bo = await phone(invite)
  await expect(bo.locator('dialog[open] .seen')).toContainText('has looked', { timeout: 30000 })
  await look(bo, 'crew')
  const crews = () =>
    ada.evaluate(async () => {
      const { token } = JSON.parse(localStorage.getItem('pb-league')!)
      const body = JSON.stringify({ version: 'pb3', op: 'me', token })
      const headers = { 'Content-Type': 'application/json' }
      return (await (await fetch('/api/league', { method: 'POST', headers, body })).json()).crews
    })
  await expect.poll(crews, { timeout: 30000 }).toMatchObject([{ size: 2 }])
})
