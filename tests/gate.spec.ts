import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'

// The real server with its password on, serving the real build.
const servers: ChildProcess[] = []
async function serve(password: string, port = 0) {
  const child = spawn('node', ['--import', 'tsx', 'server/party.mjs', '--port', String(port)], {
    env: { ...process.env, HOST: '127.0.0.1', PARTY_PRIVATE: '1', PARTY_PASSWORD: password },
  })
  servers.push(child)
  return new Promise<{ url: string; stop: () => Promise<unknown> }>((resolve, reject) => {
    child.stderr!.on('data', (d) => reject(new Error(String(d))))
    child.stdout!.on('data', (d) => {
      const url = /http:\/\/[\d.:]+/.exec(String(d))?.[0]
      const stop = () => {
        const gone = new Promise((done) => child.once('exit', done))
        child.kill('SIGTERM')
        return gone
      }
      if (url) resolve({ url, stop })
    })
  })
}
test.beforeAll(() => {
  if (!existsSync('dist/index.html')) throw new Error('Run npm run build first.')
})
test.afterAll(() => {
  for (const s of servers) s.kill()
})
const enter = async (page: Page, password: string) => {
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Open the door' }).click()
}
const room = (page: Page, id: string) => page.locator(`#party [data-party="${id}"]:visible`).first()

test('friends pass the door once, keep their invite and can party', async ({ browser }) => {
  const { url } = await serve('raccoon & co')
  const ada = await (await browser.newContext()).newPage()
  await ada.goto(url)
  await expect(ada.getByRole('heading', { name: 'Private vault' })).toBeVisible()
  await enter(ada, 'let me in')
  await expect(ada.getByRole('alert')).toContainText('Try again')
  await enter(ada, 'raccoon & co')
  await ada.locator('[data-cmd=drop]').waitFor({ timeout: 20000 })
  await ada.locator('[data-cmd=party]').click()
  await room(ada, 'name').fill('Ada')
  await room(ada, 'create').click()
  const code = await room(ada, 'invite').getAttribute('data-code')

  // The invite lives after the #, so it has to survive the password page.
  const bo = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  await bo.goto(url + '/#party.' + code)
  await enter(bo, 'raccoon & co')
  await room(bo, 'name').fill('Bo')
  await room(bo, 'join').click()
  await expect(ada.locator('#party')).toContainText('Bo')
  await bo.reload()
  await expect(bo.locator('[data-cmd=drop]')).toBeVisible({ timeout: 20000 })
})

test('changing the password asks everyone again', async ({ page }) => {
  const first = await serve('raccoon & co')
  await page.goto(first.url)
  await enter(page, 'raccoon & co')
  await page.locator('[data-cmd=drop]').waitFor({ timeout: 20000 })
  await page.locator('[data-cmd=party]').click()
  await room(page, 'name').fill('Ada')
  await room(page, 'create').click()
  await expect(room(page, 'invite')).toBeVisible()
  await first.stop()
  await serve('a different one', Number(new URL(first.url).port))
  await expect(page.getByLabel('Password')).toBeVisible({ timeout: 20000 })
  await enter(page, 'a different one')
  await expect(page.locator('[data-cmd=drop]')).toBeVisible({ timeout: 20000 })
})
