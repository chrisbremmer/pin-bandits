// Today's Vault against the real local server in demo mode, so this file runs
// its own, on a file of its own. Run `npm run build` first.
import { test, expect, type Locator, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { version } from '../src/challenge'
import type { Chalk, Daily, Glass } from '../src/league'
import { lockOf, shots, type Shot } from '../src/odds'
import { initPhysics } from '../src/physics'
import { advance, start } from '../src/rules'

const phone = { width: 390, height: 844 }
const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]:visible').first()
const dialog = (page: Page) => page.locator('dialog[open]')
const errors: string[] = []
const running: { server: ChildProcess; dir: string }[] = []
test.beforeEach(({ page }) => {
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.message))
})
test.afterEach(async () => {
  for (const { server, dir } of running.splice(0)) {
    if (server.exitCode === null)
      await new Promise((resolve) => {
        server.once('exit', resolve)
        server.kill()
      })
    rmSync(dir, { recursive: true, force: true })
  }
  expect(errors).toEqual([])
})

/** A demo of its own for one test, and Mabel's wait in minutes. */
async function serve(wait: string) {
  const dir = mkdtempSync(join(tmpdir(), 'pb-today-'))
  const server = spawn(process.execPath, ['--import', 'tsx', 'server/party.mjs', '--demo', '--port', '0'], {
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      LEAGUE_DATA: join(dir, 'demo.json'),
      LEAGUE_MABEL_MINUTES: wait,
    },
  })
  running.push({ server, dir })
  return new Promise<string>((resolve, reject) => {
    let text = ''
    server.stdout.on('data', (chunk) => {
      const url = /http:\/\/127\.0\.0\.1:\d+/.exec((text += chunk))
      if (url) resolve(url[0])
    })
    server.on('exit', () => reject(Error('The server stopped')))
  })
}
/** What the league tells this page, asked with this page's own key. */
const ask = <T>(page: Page, op: string, day?: string) =>
  page.evaluate(
    async ([op, version, day]) => {
      const { token } = JSON.parse(localStorage.getItem('pb-league') ?? '{}')
      const body = JSON.stringify({ version, op, ...(day ? { day, ...(token ? { token } : {}) } : {}) })
      const headers = { 'Content-Type': 'application/json' }
      return (await fetch('/api/league', { method: 'POST', headers, body })).json()
    },
    [op, version, day] as const,
  ) as Promise<T>
async function tonight(page: Page) {
  const { demo } = await ask<{ demo: { now: number } }>(page, 'hello')
  const d = new Date(demo.now)
  const two = (n: number) => String(n).padStart(2, '0')
  return [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-')
}
/** One settled input, as tests/journey.spec.ts makes them. */
async function perform(page: Page, control: Locator) {
  await page.waitForTimeout(200)
  await control.click()
  await page.locator('[data-cmd="skip"]:visible').evaluateAll((nodes) => {
    if (!document.querySelector('dialog[open]')) (nodes[0] as HTMLButtonElement | undefined)?.click()
  })
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
}
/** Points a ball by hand, without a nudge. */
async function throwing(page: Page, { lane, rail }: Pick<Shot, 'lane' | 'rail'>) {
  await page.keyboard.press(String(lane + 1))
  await page.keyboard.press(rail < 0 ? 'ArrowLeft' : 'ArrowRight')
  await perform(page, command(page, 'drop'))
}
/** Tonight's room, whichever it is, to its last ball. */
async function room(page: Page) {
  for (let i = 0; i < 60 && !(await dialog(page).isVisible()); i++) {
    const side = ['getaway', 'gold'].includes((await page.locator('#app').getAttribute('data-phase')) ?? '')
    const next = side ? command(page, 'drop') : page.locator('#room .pb-primary:enabled').first()
    if (await next.isVisible()) await perform(page, next).catch(() => {})
    await page.waitForTimeout(150)
  }
  await expect(dialog(page)).toBeVisible()
}
const plain = shots.filter((s) => !s.nudge)
/** Four lines that open the lock on its third ball or later, out of chalk where
 * there is some that helps, and shots of the player's own where there is none. */
function planned({ seed, rules }: Daily, lines: Chalk[]) {
  const { want, lights } = lockOf(seed, rules)
  const all = (1 << want.length) - 1
  const does = (ball: number, s: Shot) =>
    lights[ball][shots.findIndex((x) => x.lane === s.lane && x.rail === s.rail && x.nudge === s.nudge)]
  const on = (ball: number): Shot[] => [...lines.filter((l) => l.ball === ball), ...plain]
  for (const last of [2, 3])
    for (const a of on(0))
      for (const b of on(1))
        for (const c of on(2)) {
          const two = does(0, a) | does(1, b)
          const three = two | does(2, c)
          if (last === 2 && two !== all && three === all) return [a, b, c]
          const d = last === 3 && three !== all && on(3).find((d) => (three | does(3, d)) === all)
          if (d) return [a, b, c, d]
        }
  throw Error('Nothing opens this lock')
}
/** What the ordinary game keeps. This page may add its own two entries and nothing else. */
const books = (page: Page) =>
  page.evaluate(() =>
    JSON.stringify(
      Object.entries(localStorage)
        .filter(([key]) => !['pb-league', 'pb-vault'].includes(key))
        .sort(),
    ),
  )

test.describe('with a league', () => {
  test.setTimeout(180000)
  test.beforeAll(async () => {
    test.skip(!existsSync('dist/index.html'), 'Run npm run build first')
    await initPhysics()
  })

  test('a night from the first ball to the clipping, on a phone', async ({ browser }) => {
    const base = await serve('0')
    const context = await browser.newContext({ viewport: phone, hasTouch: true, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    // Somebody who has played before, so the bank has something in it to protect.
    await page.addInitScript(() => localStorage.setItem('pb-intro', '1'))
    await page.addInitScript(() =>
      new MutationObserver((all) => {
        for (const node of all.flatMap((m) => [...m.addedNodes]))
          if (node instanceof Element && node.matches('.bandit-say'))
            sessionStorage.setItem('said', (sessionStorage.getItem('said') ?? '') + node.textContent)
      }).observe(document, { childList: true, subtree: true }),
    )
    await page.goto(base)
    await expect(command(page, 'today:open')).toContainText('Look round', { timeout: 30000 })
    await expect(command(page, 'today:open')).toBeInViewport({ ratio: 1 })
    const before = await books(page)
    const chips = await page.locator('#chips').textContent()

    // One tap to the paper and one to the board. Nothing is asked before the first ball.
    await command(page, 'today:open').click()
    await expect(dialog(page).locator('h2')).toContainText('Light the')
    await expect(dialog(page).locator('.nine .want')).toHaveCount(3)
    await expect(command(page, 'today:look')).toBeInViewport({ ratio: 1 })
    await expect(dialog(page)).not.toContainText('times in 10')
    await command(page, 'today:look').click()
    await expect(page.locator('.tell')).toHaveText(/^You have balls 1 and.2\. Nobody has seen them\.$/)
    await expect(command(page, 'drop')).toBeInViewport({ ratio: 1 })
    const day = await tonight(page)
    const daily = await ask<Daily>(page, 'daily', day)
    const lock = lockOf(daily.seed, daily.rules)
    // Two balls that each find something, if there are such.
    const finds = [0, 1].map((ball) => shots.find((s, i) => !s.nudge && lock.lights[ball][i]) ?? plain[0])
    await throwing(page, finds[0])
    expect(await page.evaluate(() => localStorage.getItem('pb-league'))).toBeNull()
    // The look is kept across a refresh, one ball down.
    await page.reload()
    await expect(page.locator('.tabs .next')).toContainText('2', { timeout: 30000 })
    await throwing(page, finds[1])

    // The signature comes off the list, with a crew one tap away.
    await expect(dialog(page).locator('h2')).toHaveText('Sign your chalk')
    const name = dialog(page).locator('.signed b')
    await expect(name).toHaveText(/^\w+ \w+$/)
    await expect(dialog(page).locator('input')).toHaveCount(0)
    const first = await name.textContent()
    await command(page, 'today:reroll').click()
    await expect(name).not.toHaveText(first!)
    await command(page, 'today:sign:crew').click()

    // The glass: everybody's chalk, two buttons of one size, and no main one.
    await expect(page.locator('.offer button')).toHaveCount(2, { timeout: 30000 })
    await expect(page.locator('.offer')).toContainText(/opens (about \d|nearly every)/)
    await expect(page.locator('.offer')).toBeInViewport({ ratio: 1 })
    const [now, later] = await page
      .locator('.offer button')
      .evaluateAll((all) => all.map((b) => [b.clientWidth, b.clientHeight, getComputedStyle(b).color]))
    expect(now).toEqual(later)
    await expect(page.locator('.chips')).toContainText('You')
    await expect(page.locator('.tabs button:nth-child(4) i').first()).toBeAttached()

    // Planned in pencil, ball by ball, with nothing on the plate that adds up.
    const { lines } = await ask<Glass>(page, 'glass', day)
    const plan = planned(daily, lines)
    const chalk = plan.map((s) => ('id' in s ? (s as Chalk) : undefined))
    for (const l of chalk)
      if (l) {
        await command(page, 'today:ball:' + l.ball).click()
        await command(page, `today:chalk:${[l.ball, l.lane, l.rail, l.nudge].join('/')}`).click()
        await expect(page.locator('.chip[aria-pressed="true"]')).toHaveCount(1)
      }
    const lit = new Set(chalk.flatMap((l) => l?.lit ?? []))
    await expect(page.locator('.lockplate .want.pencil')).toHaveCount(lit.size)
    await expect(page.locator('.tabs .pencil')).toHaveCount(chalk.filter(Boolean).length)

    // The run follows it. Whoever comes back after a refresh finds plan and place.
    await command(page, 'today:crack').click()
    let g = start(daily.seed, undefined, daily.rules)
    for (const [ball, { lane, rail, nudge }] of plan.entries()) {
      const drop = command(page, 'drop')
      if (chalk[ball]) {
        const whose = chalk[ball].you ? 'your own' : chalk[ball].name
        await expect(drop).toContainText('on ' + whose)
        await perform(page, drop)
      } else await throwing(page, { lane, rail })
      g = advance(g, { type: 'drop', lane, rail, nudge })
      if (ball) continue
      await expect(page.locator('.tabs .next')).toContainText('2')
      await page.reload()
      await expect(page.locator('.tabs .next')).toContainText('2', { timeout: 30000 })
      await expect(page.locator('.lockplate .want.lit')).toHaveCount(
        g.tags.filter((id) => lock.want.includes(id)).length,
      )
    }
    expect([g.phase, g.landed.length]).toEqual(['doors', plan.length])
    await expect(dialog(page).locator('.verdict')).toHaveText('Cracked on ball ' + plan.length, {
      timeout: 30000,
    })
    await expect(dialog(page).locator('.telegram')).toContainText('weeks, paid')
    // Points count for nothing here, so the raccoon has not winced at a single ball.
    expect(await page.evaluate(() => sessionStorage.getItem('said') ?? '')).not.toMatch(/Rats|Yikes/)

    // Its room, and then the clipping, with everybody who has been.
    await perform(page, dialog(page).locator('.main'))
    await room(page)
    await expect(dialog(page).locator('.finis')).toContainText('That’s today done', { timeout: 60000 })
    await expect(dialog(page).locator('.finis time')).toHaveText(/^(\d+h \d\dm|\d+:\d\d)$/)
    await expect(dialog(page).locator('.crew .you').first()).toContainText('Ball ' + plan.length)
    await expect(dialog(page).locator('.crew').first()).toContainText('stand-in')
    const used = chalk.filter(Boolean).length
    if (used < plan.length) await expect(dialog(page).locator('.credit')).toContainText('blind')
    const line = await dialog(page).locator('#line').innerText()
    expect(line).toMatch(/^Pin Bandits, \w{3} \d+ \w{3}: cracked on ball [34]\. Night Shift\. http\S+#today$/)

    // Done, and still done after a reload. Nothing the ordinary game keeps has moved.
    await command(page, 'frame:home').click()
    await expect(command(page, 'today:open')).toContainText('Done for today')
    await page.reload()
    await expect(command(page, 'today:open')).toContainText('Done for today', { timeout: 30000 })
    await command(page, 'today:open').click()
    await expect(dialog(page).locator('.verdict')).toHaveText('Cracked on ball ' + plan.length)
    await expect(command(page, 'today:crack')).toHaveCount(0)
    await expect(dialog(page).locator('.stamps .open')).toHaveCount(1)
    expect(await books(page)).toBe(before)
    await expect(page.locator('#chips')).toHaveText(chips!)

    // The demo's own way to the next night, which is another lock.
    const was = await dialog(page).locator('.finis p').first().innerText()
    await command(page, 'today:tomorrow').click()
    await expect(command(page, 'today:look')).toBeVisible({ timeout: 30000 })
    const picture = (await dialog(page).locator('h2').innerText()).split('\n').pop()!.trim()
    expect(was.toLowerCase()).toContain(picture.toLowerCase())
    await context.close()
  })

  test('whoever comes back later finds more chalk, and one tab cannot go twice', async ({ browser }) => {
    const base = await serve('1')
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      reducedMotion: 'reduce',
    })
    const page = await context.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    // Straight from a link, never having seen the game.
    await page.goto(base + '/#today')
    await expect(command(page, 'today:look')).toBeVisible({ timeout: 30000 })
    await command(page, 'today:look').click()
    for (const lane of [1, 3]) await throwing(page, { lane, rail: 1 })
    await command(page, 'today:sign:crew').click()
    await expect(page.locator('.offer')).toBeVisible({ timeout: 30000 })
    const chalked = await page.locator('.tabs i').count()
    await command(page, 'today:later').click()
    await expect(dialog(page)).toContainText('With the chalk on the glass now')
    await command(page, 'today:evening').click()
    await expect(dialog(page).locator('.news')).toContainText(/Since you left[^]*\(stand-in\)/, {
      timeout: 30000,
    })
    await command(page, 'today:glass').click()
    await expect(page.locator('.offer')).toBeVisible()
    expect(await page.locator('.tabs i').count()).toBeGreaterThan(chalked)

    // A second tab on the same glass. One of them throws, and that is the run.
    const other = await context.newPage()
    other.on('pageerror', (e) => errors.push(e.message))
    await other.goto(base + '/#today')
    await command(other, 'today:glass').click({ timeout: 30000 })
    await expect(other.locator('.offer')).toBeVisible()
    await command(page, 'today:crack').click()
    await throwing(page, { lane: 0, rail: 1 })
    await expect(page.locator('.tabs .next')).toContainText('2')
    await expect(other.locator('.offer')).toHaveCount(0)
    await expect(other.locator('.tabs .next')).toContainText('2')
    expect(errors).toEqual([])
    await context.close()
  })
})

test('without a league there is no sign of today’s vault', async ({ page }) => {
  await page.setViewportSize(phone)
  const answered = page.waitForResponse('**/api/league', { timeout: 30000 })
  await page.goto('/')
  await expect(command(page, 'drop')).toBeVisible({ timeout: 30000 })
  await answered
  await page.waitForTimeout(500)
  await expect(page.locator('#today')).toBeHidden()
  expect(await page.evaluate(() => document.documentElement.classList.contains('has-today'))).toBe(false)
  // Somebody who followed a link to it is told, and can still play.
  await page.goto('/#today')
  await expect(dialog(page)).toContainText('The wire is down', { timeout: 30000 })
  await command(page, 'close').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(command(page, 'drop')).toBeVisible()
})
