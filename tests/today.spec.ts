// Today's Vault against the real local server, so this file runs its own, on files
// of their own: a demo where it does not say otherwise. Run `npm run build` first.
import {
  test,
  expect,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Locator,
  type Page,
} from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { breathe } from './support'
import { version } from '../src/challenge'
import { halves } from '../src/games/twist'
import type { Chalk, Crew, Daily, Glass, Identity, Table } from '../src/league'
import { alias, gang } from '../src/names'
import { lockOf, shotAt, shots, type Shot } from '../src/odds'
import { initPhysics } from '../src/physics'

const phone = { width: 390, height: 844 }
const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]:visible').first()
const dialog = (page: Page) => page.locator('dialog[open]')
/** The ball that goes next. */
const next = (page: Page, ball: number) => page.locator('.tabs .next b', { hasText: String(ball) })
const flying = (page: Page) => page.locator('#app.flight')

const errors: string[] = []
interface Place {
  base: string
  server: ChildProcess
  dir: string
}
const running: Place[] = []
test.beforeEach(({ page }) => {
  errors.length = 0
  page.on('pageerror', (e) => errors.push(e.message))
})
async function stop({ server }: Place) {
  if (server.exitCode !== null || server.signalCode) return
  await new Promise((resolve) => {
    server.once('exit', resolve)
    server.kill()
  })
}
test.afterEach(async () => {
  for (const place of running.splice(0)) {
    await stop(place)
    rmSync(place.dir, { recursive: true, force: true })
  }
  expect(errors).toEqual([])
})

/** A server of its own for one test. One after another can have its port, and its file as well. */
async function serve({ demo = true, port = '0', dir = '' } = {}): Promise<Place> {
  dir ||= mkdtempSync(join(tmpdir(), 'pb-today-'))
  const args = ['--import', 'tsx', 'server/party.mjs', ...(demo ? ['--demo'] : []), '--port', port]
  const server = spawn(process.execPath, args, {
    env: { ...process.env, HOST: '127.0.0.1', LEAGUE_DATA: join(dir, 'league.json') },
  })
  const place = { base: '', server, dir }
  running.push(place)
  place.base = await new Promise<string>((resolve, reject) => {
    let text = ''
    server.stdout.on('data', (chunk) => {
      const url = /http:\/\/127\.0\.0\.1:\d+/.exec((text += chunk))
      if (url) resolve(url[0])
    })
    server.on('exit', () => reject(Error('The server stopped')))
  })
  return place
}
/** Safari brings what showModal() has given the focus to into view only once the card is on the
 * screen, whatever the page has said about it by then. A browser that does so at once would
 * hide a card that opens half way down, and Chromium is all there is on the test machines. */
const asSafari = () => {
  const { showModal } = HTMLDialogElement.prototype
  HTMLDialogElement.prototype.showModal = function () {
    showModal.call(this)
    if (this.contains(document.activeElement))
      setTimeout(() => document.activeElement?.scrollIntoView({ block: 'nearest' }))
  }
}
/** Somebody with a browser of their own. */
async function visit(browser: Browser, url: string, options: BrowserContextOptions = {}) {
  const context = await browser.newContext({
    viewport: phone,
    hasTouch: true,
    reducedMotion: 'reduce',
    ...options,
  })
  await context.addInitScript(asSafari)
  return tab(context, url)
}
/** A card opens at its top, also where the button that the keyboard starts on is far below. */
async function fromTheTop(page: Page, start: string) {
  await expect(command(page, start)).toBeFocused()
  await expect(command(page, start)).not.toBeInViewport()
  await expect(dialog(page).locator('.verdict')).toBeInViewport({ ratio: 1 })
  expect(await dialog(page).evaluate((d) => d.scrollTop)).toBe(0)
}
async function tab(context: BrowserContext, url: string) {
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  return page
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
async function tonight(page: Page) {
  const { demo } = await ask<{ demo?: { now: number } }>(page, 'hello')
  const d = new Date(demo?.now ?? Date.now())
  const two = (n: number) => String(n).padStart(2, '0')
  return [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-')
}
/** One settled input, as tests/journey.spec.ts makes them. */
async function perform(page: Page, control: Locator) {
  await breathe(page)
  await control.click()
  await page.locator('[data-cmd="skip"]:visible').evaluateAll((nodes) => {
    if (!document.querySelector('dialog[open]')) (nodes[0] as HTMLButtonElement | undefined)?.click()
  })
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
}
/** Points a ball by hand, without a nudge. */
async function point(page: Page, { lane, rail }: Pick<Shot, 'lane' | 'rail'>) {
  await page.keyboard.press(String(lane + 1))
  await page.keyboard.press(rail < 0 ? 'ArrowLeft' : 'ArrowRight')
}
async function throwing(page: Page, shot: Pick<Shot, 'lane' | 'rail'>) {
  await point(page, shot)
  await perform(page, command(page, 'drop'))
}

type Line = Shot | Chalk
const plain = shots.filter((s) => !s.nudge)
/** Balls that open the lock on one of the balls in `on`, or that leave it shut for 0, out of
 * what there is to `pick` from for each. */
function plans(
  { seed, rules }: Pick<Daily, 'seed' | 'rules'>,
  pick: (ball: number) => Line[],
  on: number[],
  balls = 4,
) {
  const lock = lockOf(seed, rules)
  const go = (at: number, ball: number): Line[] | undefined => {
    const open = (at & lock.whole) === lock.whole
    if (open || ball === balls) return on.includes(open ? ball : 0) ? [] : undefined
    for (const s of pick(ball)) {
      if (!lock.free(at)[shotAt(s)]) continue
      const rest = go(lock.after(at, ball, shotAt(s)), ball + 1)
      if (rest) return [s, ...rest]
    }
  }
  return go(0, 0)
}
/** The same down chalk where there is some that will do, and down shots of the player's own
 * where there is none. */
function planned(daily: Pick<Daily, 'seed' | 'rules'>, lines: Chalk[], on: number[], balls = 4) {
  const plan = plans(daily, (ball) => [...lines.filter((l) => l.ball === ball), ...plain], on, balls)
  if (!plan) throw Error('No four balls come to that')
  return plan
}
const chalked = (s?: Line): s is Chalk => !!s && 'id' in s
const word = (l: Chalk) => [l.ball, l.lane, l.rail, l.nudge].join('/')
async function pencil(page: Page, plan: Line[]) {
  for (const l of plan)
    if (chalked(l)) {
      await command(page, 'today:ball:' + l.ball).click()
      await command(page, 'today:chalk:' + word(l)).click()
      await expect(page.locator('.chip[aria-pressed="true"]')).toHaveCount(1)
    }
}
/** Throws a plan from one ball to another. What is pencilled in goes by itself, but for a
 * ball that somebody has come back to, and one that the last ball has left nothing to do. */
async function through(page: Page, plan: Line[], from = 0, to = plan.length) {
  for (let ball = from; ball < to; ball++) {
    const s = plan[ball]
    const after = ball + 1 < plan.length ? next(page, ball + 2) : dialog(page)
    const waits = page.locator('.lockplate', { hasText: `Ball ${ball + 1} of 4 waits` })
    if (chalked(s) && ball > from) await expect(after.or(waits).first()).toBeVisible({ timeout: 30000 })
    if (!chalked(s)) await throwing(page, s)
    else if (ball > from ? await waits.isVisible() : !(await command(page, 'today:hold').isVisible()))
      await perform(page, command(page, 'drop'))
    await expect(after).toBeVisible({ timeout: 30000 })
  }
}
/** Two free balls, a name where there is none yet, and on to the glass. */
async function look(page: Page, how = 'crew') {
  await command(page, 'today:look').click({ timeout: 30000 })
  await expect(page.locator('.tell')).toContainText('You have balls')
  const from = Number(await page.locator('.tabs .next b').innerText()) - 1
  const { seed, rules } = await ask<Daily>(page, 'daily', { day: await tonight(page), token: undefined })
  // Not the whole picture. There has to be something left to do.
  const two = planned({ seed, rules: { ...rules, look: from } }, [], [0], from + 2)
  for (const s of two.slice(from)) await throwing(page, s as Shot)
  const sign = command(page, 'today:sign:' + how)
  const glass = command(page, 'frame:glass')
  await expect(sign.or(glass)).toBeEnabled({ timeout: 30000 })
  if (await sign.isVisible()) await sign.click()
  // With stand-ins that is all. With friends, or with nobody yet, the card has something to send.
  await expect(page.locator('.offer, [data-cmd="frame:glass"]:enabled').first()).toBeVisible({
    timeout: 30000,
  })
  if (await glass.isVisible()) await glass.click()
  await expect(page.locator('.offer button')).toHaveCount(2, { timeout: 30000 })
}
/** The night as the league has it for this page. */
async function night(page: Page) {
  const day = await tonight(page)
  const [daily, { lines }] = await Promise.all([
    ask<Daily>(page, 'daily', { day }),
    ask<Glass>(page, 'glass', { day }),
  ])
  return { day, daily, lines }
}
async function skipTo(page: Page, when: 'evening' | 'tomorrow') {
  const date = dialog(page).locator('.mast small').first()
  const was = (await date.textContent())!
  await command(page, 'today:' + when).click()
  if (when === 'evening')
    return expect(dialog(page).locator('.demo')).toContainText('It is evening', { timeout: 30000 })
  // Both papers have the button, so only the date tells one from the other.
  await expect(date).not.toHaveText(was, { timeout: 30000 })
  await expect(command(page, 'today:look')).toBeVisible()
}
/** Somebody in the last place on Earth to have a midnight, with a clock that can be moved.
 * Its tomorrow has always begun somewhere, so the league has a vault for it. */
async function west(browser: Browser, url: string) {
  const page = await visit(browser, 'about:blank', { timezoneId: 'Etc/GMT+12' })
  await page.clock.install({ time: new Date() })
  await page.goto(url)
  return page
}
const dated = (page: Page) => page.evaluate(() => new Date().toLocaleDateString('sv'))
async function midnight(page: Page) {
  const left = await page.evaluate(() => {
    const d = new Date()
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - d.getTime()
  })
  await page.clock.fastForward(left + 2000)
}
type Asked = { op: string; token?: string; from?: number; actions?: unknown[] }
type Said = Partial<Daily & Pick<Glass, 'odds'>>
/** Lets a page hear something else than the league `said`, or nothing at all. */
const retell = (page: Page, tell: (body: Asked, said: () => Promise<Said>) => Promise<object | undefined>) =>
  page.route('**/api/league', async (route) => {
    const body = JSON.parse(route.request().postData()!)
    try {
      const json = await tell(body, async () => (await route.fetch()).json())
      await (json ? route.fulfill({ json }) : route.abort())
    } catch {
      /* The last question of a test may never be answered. */
    }
  })
/** Two balls that need no lock worked out. Answers with the first one's place in the four. */
async function anyLook(page: Page) {
  await command(page, 'today:look').click({ timeout: 30000 })
  await expect(page.locator('.tell')).toContainText('You have balls')
  // On some nights it is balls 2 and 3.
  const from = Number(await page.locator('.tabs .next b').innerText()) - 1
  for (const lane of [1, 3]) await throwing(page, { lane, rail: 1 })
  return from
}
/** What the paper has under the crew's own name: the invitation, and the way out. */
const crewIn = (page: Page) => dialog(page).locator('details:has(#invitation) > summary')
async function leaveCrew(page: Page) {
  await crewIn(page).click({ timeout: 30000 })
  await command(page, 'today:quit').click()
  // One slip of the thumb is not enough for it.
  await expect(command(page, 'today:found')).toHaveCount(0)
  await command(page, 'today:quit:yes').click()
  await expect(command(page, 'today:found')).toBeVisible({ timeout: 30000 })
}
/** A friend without a browser: what they do is asked from this page, with their own key. */
async function friend(page: Page) {
  const R = (n: number) => Math.floor(Math.random() * n)
  const { token, name } = await ask<Identity>(page, 'enroll', { name: alias(R) })
  return {
    name,
    found: () => ask<Crew>(page, 'crew', { token, name: gang(R) }),
    join: (code: string) => ask(page, 'join', { token, code }),
    /** At the first two balls that are not everybody's own, or at the last two. */
    async look(day: string, half: 0 | 1 = 0) {
      const { rules } = await ask<Daily>(page, 'daily', { token, day })
      const from = halves(rules)[half]
      const actions = [0, 4].map((lane) => ({ type: 'drop', lane, rail: rules.rail ?? 1 }))
      expect(await ask(page, 'play', { token, day, kind: 'look', from, actions })).toMatchObject({ from })
    },
    async crack(day: string, plan: Line[]) {
      const actions = plan.map(({ lane, rail, nudge }) => ({ type: 'drop', lane, rail, nudge }))
      expect(await ask(page, 'play', { token, day, kind: 'crack', actions })).toMatchObject({ kind: 'crack' })
    },
  }
}
/** What the ordinary game keeps. This page may add its own two entries and nothing else. */
const books = (page: Page) =>
  page.evaluate(() =>
    JSON.stringify(
      Object.entries(localStorage)
        .filter(([key]) => !['pb-league', 'pb-vault', 'pb-pen'].includes(key))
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
    const { base } = await serve()
    const page = await visit(browser, 'about:blank')
    // Somebody who has played before, so the bank has something in it to protect.
    await page.addInitScript(() => localStorage.setItem('pb-intro', '1'))
    await page.addInitScript(() =>
      new MutationObserver((all) => {
        for (const node of all.flatMap((m) => [...m.addedNodes]))
          if (node instanceof Element && node.matches('.bandit-say'))
            sessionStorage.setItem('said', (sessionStorage.getItem('said') ?? '') + node.textContent)
      }).observe(document, { childList: true, subtree: true }),
    )
    // The ticket hangs there for whoever has been to its address before.
    await page.goto(base + '/#today')
    await expect(command(page, 'today:look')).toBeVisible({ timeout: 30000 })
    await command(page, 'close').click()
    await expect(command(page, 'today:open')).toContainText('Look round')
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
    const front = await ask<Daily>(page, 'daily', { day: await tonight(page) })
    const free = planned(front, [], [0], 2) as Shot[]
    await throwing(page, free[0])
    await expect(page.locator('.tell')).not.toContainText('Nobody has seen')
    expect(await page.evaluate(() => localStorage.getItem('pb-league'))).toBeNull()
    // The look is kept across a refresh, one ball down and with the other in the air.
    await page.reload()
    await expect(next(page, 2)).toBeVisible({ timeout: 30000 })
    await point(page, free[1])
    await command(page, 'drop').click()
    await expect(flying(page)).toBeVisible()
    await page.reload()

    // The signature comes off the list, with a crew one tap away, or one Enter.
    await expect(dialog(page).locator('h2')).toHaveText('Sign your chalk', { timeout: 30000 })
    await expect(command(page, 'today:sign:crew')).toBeFocused()
    const name = dialog(page).locator('.signed b')
    await expect(name).toHaveText(/^\w+ \w+$/)
    await expect(dialog(page).locator('input')).toHaveCount(0)
    const first = await name.textContent()
    await command(page, 'today:reroll').click()
    await expect(name).not.toHaveText(first!)
    await command(page, 'today:sign:crew').click()

    // The glass: everybody's chalk, a riddle on a slip of paper, and a big button that says
    // what comes of only pressing Drop. The way out is the smaller one.
    await expect(page.locator('.offer button')).toHaveCount(2, { timeout: 30000 })
    await expect(page.locator('#vault .riddle')).toHaveText(
      /^(The chalk can open this lock in \w+\. It does not say with which lines|No sure way yet: .+)\. Tap a name to use that shot\.$/,
    )
    await expect(command(page, 'today:crack')).toContainText(
      /just drop: (about |nearly every|hardly ever|it (opens|stays))/,
    )
    await expect(page.locator('.offer')).toBeInViewport({ ratio: 1 })
    const [now, later] = await page
      .locator('.offer button')
      .evaluateAll((all) => all.map((b) => b.clientWidth * b.clientHeight))
    expect(now).toBeGreaterThan(later)
    // It opens on a ball that somebody else has chalked. Their own the player knows.
    await expect(page.locator('.chips')).toContainText(/stand-in|Mabel/)
    await expect(page.locator('.tabs button:nth-child(4) i').first()).toBeAttached()
    // Mabel rings on a first night. Nearly always she has looked hers up, and then she says so.
    const { mabel } = await ask<Glass>(page, 'glass', { day: await tonight(page) })
    await expect(page.locator('.chip', { hasText: 'Mabel' }).first()).toContainText(
      mabel!.works ? 'looked up' : 'at random',
    )
    await expect(page.locator('.lockplate')).toContainText(
      mabel!.works ? 'I looked them up. On each ball at least one of these works.' : 'nobody yet',
    )

    // Planned in pencil, ball by ball, with nothing on the plate that adds up.
    const { daily, lines } = await night(page)
    const plan = planned(daily, lines, [3, 4])
    const chalk = plan.filter(chalked)
    await pencil(page, plan)
    const lit = new Set(chalk.flatMap((l) => l.lit))
    await expect(page.locator('.lockplate .want.pencil')).toHaveCount(lit.size)
    await expect(page.locator('.tabs .pencil')).toHaveCount(chalk.length)
    if (chalk.length === plan.length) {
      await expect(command(page, 'today:crack')).toContainText('your plan opens it on ball ' + plan.length)
      await expect(page.locator('#vault .riddle')).toContainText('Your plan works')
    }

    // The run follows it. Whoever comes back after a refresh finds plan and place.
    await command(page, 'today:crack').click()
    await expect(page.locator('#vault .riddle')).toHaveCount(0)
    if (chalked(plan[0]))
      await expect(command(page, 'drop')).toContainText(
        plan[0].you ? 'on your own chalk' : 'on ' + plan[0].name,
      )
    await through(page, plan, 0, 1)
    await page.reload()
    await expect(next(page, 2)).toBeVisible({ timeout: 30000 })
    await through(page, plan, 1)
    await expect(dialog(page).locator('.verdict')).toHaveText('Cracked on ball ' + plan.length)
    await expect(dialog(page).locator('.telegram')).toContainText('weeks, paid')
    await expect(dialog(page).locator('.telegram')).toContainText('One of the thirty paid so far.')
    await fromTheTop(page, 'today:home')
    // Points count for nothing here, so the raccoon has not winced at a single ball.
    expect(await page.evaluate(() => sessionStorage.getItem('said') ?? '')).not.toMatch(/Rats|Yikes/)

    // That was the card. No room comes after it, and nothing on it has a price.
    await expect(dialog(page).locator('.finis')).toContainText('That’s today done')
    await expect(dialog(page).locator('.finis time')).toHaveText(/^(\d+h \d\dm|\d+:\d\d)$/)
    await expect(dialog(page)).not.toContainText(/\b(points?|chips|take|reels|wheel|bonus)\b/i)
    await expect(dialog(page).locator('.crew .you').first()).toContainText('Ball ' + plan.length)
    if (chalk.length < plan.length)
      await expect(dialog(page).locator('.credit')).toContainText('where nobody had been')
    // Most of the crew are still to come, so it gives nobody's chalk away.
    const line = await dialog(page).locator('#line').innerText()
    expect(line).toMatch(
      /^Pin Bandits, \w{3} \d+ \w{3,4}: cracked on ball [34](, [^,]*glass[^,]*)?\. Night Shift\. http\S+#today$/,
    )

    // The glass is still there, with the shots that did it.
    await command(page, 'frame:glass').click()
    await expect(page.locator('.tell')).toContainText(`on ball ${plan.length} by you`)
    await expect(page.locator('.tabs button[aria-pressed="true"]')).toContainText(String(plan.length))
    await expect(page.locator('.chips')).toContainText(chalked(plan.at(-1)) ? '' : 'Your own')
    await expect(command(page, 'drop')).toHaveCount(0)
    await page.locator('#controls [data-cmd="frame:exit"]').click()

    // Done, and still done after a reload. Nothing the ordinary game keeps has moved.
    await command(page, 'today:home').click()
    await expect(command(page, 'today:open')).toHaveText(/Done for today$/)
    expect(new URL(page.url()).hash).toBe('')
    await page.reload()
    await expect(command(page, 'today:open')).toHaveText(/Done for today$/, { timeout: 30000 })
    await command(page, 'today:open').click()
    await expect(dialog(page).locator('.verdict')).toHaveText('Cracked on ball ' + plan.length)
    await expect(command(page, 'today:crack')).toHaveCount(0)
    await expect(dialog(page).locator('.stamps .open')).toHaveCount(1)
    expect(await books(page)).toBe(before)
    await expect(page.locator('#chips')).toHaveText(chips!)

    // The demo's own way to the next night, which is another lock.
    const was = await dialog(page).locator('.finis p').first().innerText()
    await skipTo(page, 'tomorrow')
    const picture = (await dialog(page).locator('h2').innerText()).split('\n').pop()!.trim()
    expect(was.toLowerCase()).toContain(picture.toLowerCase())
  })

  test('whoever comes back later finds more chalk, and two tabs throw each ball once', async ({
    browser,
  }) => {
    const { base } = await serve()
    // Straight from a link, never having seen the game.
    const page = await visit(browser, base + '/#today', {
      viewport: { width: 1280, height: 800 },
      hasTouch: false,
    })
    await expect(command(page, 'today:look')).toBeVisible({ timeout: 30000 })
    // A look that has begun in one tab is no look for another, whoever is quicker.
    const other = await tab(page.context(), base + '/#today')
    await expect(command(other, 'today:look')).toBeVisible({ timeout: 30000 })
    await command(page, 'today:look').click()
    await command(page, 'drop').click()
    await expect(flying(page)).toBeVisible()
    await command(other, 'today:look').click()
    await expect(other.locator('.tell').last()).toHaveText('Ball 1 is falling in another tab.')
    await expect(command(other, 'drop')).toHaveCount(0)
    await expect(next(page, 2)).toBeVisible({ timeout: 30000 })
    await expect(next(other, 2)).toBeVisible()
    await other.close()
    await perform(page, command(page, 'drop'))
    await command(page, 'today:sign:crew').click()
    await expect(page.locator('.offer')).toBeVisible({ timeout: 30000 })
    const chalked = await page.locator('.tabs i').count()
    await command(page, 'today:later').click()
    await expect(dialog(page)).toContainText(/With the chalk on the glass now|The chalk can open this lock/)
    await command(page, 'today:evening').click()
    await expect(dialog(page).locator('.news')).toContainText(/Since you left[^]*\(stand-ins?\)/, {
      timeout: 30000,
    })
    await command(page, 'today:glass').click()
    await expect(page.locator('.offer')).toBeVisible()
    expect(await page.locator('.tabs i').count()).toBeGreaterThan(chalked)

    // The run that counts. The league hears of a ball as it leaves its chute, and so does
    // the other tab.
    const second = await tab(page.context(), base + '/#today')
    await command(second, 'today:glass').click({ timeout: 30000 })
    await expect(second.locator('.offer')).toBeVisible()
    await command(page, 'today:crack').click()
    await point(page, { lane: 0, rail: 1 })
    await command(page, 'drop').click()
    await expect(second.locator('.tell').last()).toHaveText('Ball 1 is falling in another tab.')
    await expect(second.locator('.offer')).toHaveCount(0)
    const day = await tonight(page)
    const { playing } = await ask<Daily>(page, 'daily', { day })
    expect([playing?.actions.length, playing?.air]).toEqual([1, true])
    await expect(next(second, 2)).toBeVisible({ timeout: 30000 })
    await expect(next(page, 2)).toBeVisible()
    // A tab that is closed on a ball in the air leaves it to the other one, as it fell.
    const free = page.locator('#board button:not(:disabled)').first()
    // The cabinet takes no drop in the first moment after a ball has landed.
    await page.waitForTimeout(250)
    await free.click()
    await command(page, 'drop').click()
    await expect(flying(page)).toBeVisible()
    await page.close()
    await command(second, 'today:here').click()
    await expect(next(second, 3)).toBeVisible({ timeout: 30000 })
    await expect
      .poll(async () => (await ask<Daily>(second, 'daily', { day })).playing)
      .toMatchObject({ kind: 'crack' })
    const after = (await ask<Daily>(second, 'daily', { day })).playing!
    expect([after.actions.length, after.air]).toEqual([2, undefined])
  })

  test('on some nights nobody has seen ball 1 before their run, and everybody’s is shown after it', async ({
    browser,
  }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    await look(page)
    await command(page, 'today:later').click()
    // The demo has such a night second or third.
    await skipTo(page, 'tomorrow')
    const rule = 'Ball 1 is your own: no chalk on it.'
    const scene = dialog(page).locator('.scene')
    if (!(await scene.innerText()).includes(rule)) await skipTo(page, 'tomorrow')
    await expect(scene).toContainText(rule)
    await skipTo(page, 'evening')

    // The look starts at ball 2 or at ball 3, and a refresh leaves it there.
    await command(page, 'today:look').click()
    await expect(page.locator('.tell')).toHaveText(/^You have balls (2 and.3|3 and.4)\./)
    const plate = page.locator('.lockplate')
    await expect(plate).toContainText('Ball 1 is your own.')
    const first = page.locator('.tabs button').first()
    await expect(first).toHaveAccessibleName('Ball 1, your own')
    await expect(first).toBeDisabled()
    const from = Number(await page.locator('.tabs .next b').innerText()) - 1
    const { seed, rules } = await ask<Daily>(page, 'daily', { day: await tonight(page) })
    const two = planned({ seed, rules: { ...rules, look: from } }, [], [0], from + 2) as Shot[]
    await throwing(page, two[from])
    await page.reload()
    await expect(next(page, from + 2)).toBeVisible({ timeout: 30000 })
    await throwing(page, two[from + 1])
    await command(page, 'frame:glass').click()

    // The others have been, and Mabel too. Nobody's ball 1 is on the glass, or on its way here.
    await expect(page.locator('.offer button')).toHaveCount(2, { timeout: 30000 })
    const { day, daily, lines } = await night(page)
    expect(lines.length).toBeGreaterThan(4)
    expect(lines.filter((l) => !l.ball)).toEqual([])
    await expect(first).toContainText('yours')
    await first.click()
    await expect(page.locator('.chips')).toHaveText(
      'This one is your own. Leave the other balls their chutes.',
    )
    // The slip misses no chalk on it, and the rule leaves the last row where a thumb can reach it.
    await expect(page.locator('.riddle')).not.toContainText(/on balls? 1\b/)
    await expect(command(page, 'guide')).toBeInViewport({ ratio: 1 })

    // A plan for the balls after it, and one that nobody can have for ball 1.
    const plan = planned(daily, lines, [2, 3, 4])
    const line = plan.slice(1).find(chalked)!
    await pencil(page, plan)
    await command(page, 'today:crack').click()
    // It is set on nobody's line and in no chute that the plan needs, and it waits for its player.
    await expect(command(page, 'drop')).toContainText('your own ball: at random')
    const aimed = page.locator('#board button[aria-pressed="true"]')
    const chute = await aimed.getAttribute('aria-keyshortcuts')
    expect(plan.filter(chalked).map((l) => String(l.lane + 1))).not.toContain(chute)
    if (chalked(plan[1])) await expect(plate).toContainText('After it your plan plays itself.')
    await page.waitForTimeout(2500)
    await expect(flying(page)).toHaveCount(0)
    await point(page, line)
    await expect(command(page, 'drop')).toContainText(`ball ${line.ball + 1} needs this chute`)
    await through(page, plan)
    await expect(dialog(page).locator('.verdict')).toHaveText('Cracked on ball ' + plan.length)
    await expect(dialog(page).locator('.credit')).toContainText('Ball 1 was your own. ')

    // Their run is over, so they can see how everybody else began.
    await command(page, 'frame:glass').click()
    await expect(plate).toContainText('Ball 1 was everybody’s own.')
    await first.click()
    await expect(page.locator('.chips')).toContainText('Your own')
    const { lines: all } = await ask<{ lines: Chalk[] }>(page, 'openings', { day })
    await expect(page.locator('.chip')).toHaveCount(all.filter((l) => !l.ball).length)

    // Somebody else throws ball 1 down a chute that their plan needs later on. The plan stops
    // there and then, and not only at the ball that has lost its line.
    const other = await visit(browser, base + '/#today')
    await look(other)
    const { lines: theirs } = await night(other)
    const lock = lockOf(seed, rules)
    const spoils = ([own, second, later]: [Shot, Chalk, Chalk]) => {
      const at = lock.after(0, 0, shotAt(own))
      const after = lock.after(at, 1, shotAt(second))
      if (own.lane !== later.lane || second.lane === later.lane) return false
      return lock.gain(at, 1, shotAt(second)) && lock.gain(after, later.ball, shotAt(later))
    }
    const pairs = theirs.flatMap((l) =>
      l.ball === 1 ? theirs.flatMap((k): [Chalk, Chalk][] => (k.ball > 1 ? [[l, k]] : [])) : [],
    )
    const [own, second, later] = plain
      .flatMap((s) => pairs.map((pair): [Shot, Chalk, Chalk] => [s, ...pair]))
      .find(spoils)!
    await pencil(other, [second, later])
    await command(other, 'today:crack').click()
    await expect(command(other, 'drop')).toBeVisible()
    await throwing(other, own)
    await expect(other.locator('.lockplate')).toContainText(
      `Ball 2 of 4 waits: ball ${later.ball + 1} has lost its chute.`,
    )
    await other.waitForTimeout(2500)
    await expect(flying(other)).toHaveCount(0)
    await expect(next(other, 2)).toBeVisible()
  })

  test('a vault that held is told quietly, and can be opened after all from the next day on', async ({
    browser,
  }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    // Whatever is loud: the gold picture, the door and the ribbon.
    await page.evaluate(() =>
      new MutationObserver((all) => {
        for (const node of all.flatMap((m) => [...m.addedNodes]))
          if (
            node instanceof Element &&
            (node.matches('.picture') || node.querySelector('.fl-stage, .fl-band'))
          )
            document.documentElement.dataset.party = 'yes'
      }).observe(document, { childList: true, subtree: true }),
    )
    await look(page)
    const { day, daily } = await night(page)
    await command(page, 'today:crack').click()
    await through(page, planned(daily, [], [0]))
    await expect(dialog(page).locator('.verdict')).toHaveText('The vault held')
    await expect(dialog(page).locator('.waits')).toContainText(/is still owed .* Tomorrow you can go back/)
    await expect(dialog(page).locator('.telegram')).toHaveCount(0)
    await fromTheTop(page, 'today:home')
    expect(await page.evaluate(() => document.documentElement.dataset.party)).toBeUndefined()

    // Whoever would like another has one older vault to go to, right from the card.
    const shut = dialog(page).locator('.shut')
    await expect(shut).toHaveText('Want another? Yesterday’s vault is still shut')
    await shut.click()
    await expect(dialog(page).locator('.mast small').first()).toContainText('Back issue', { timeout: 30000 })
    await expect(command(page, 'today:look')).toBeVisible()
    await command(page, 'today:front').click()

    // The glass as it was, and nobody's way in on it. Nothing can be thrown there.
    await command(page, 'today:glass').click()
    await expect(page.locator('.tell')).toHaveText(/^Tomorrow you can go back for it/)
    await expect(page.locator('.lockplate')).toContainText('The vault held.')
    await expect(page.locator('.lockplate .lit')).toHaveCount(0)
    await page.keyboard.press('Space')
    await expect(flying(page)).toHaveCount(0)
    await page.locator('#controls [data-cmd="frame:exit"]').click()
    await skipTo(page, 'evening')
    await expect(dialog(page).locator('.news')).toContainText('Since you left')
    await expect(dialog(page)).not.toContainText(/See it on the glass|See how it was opened/)
    expect(await ask(page, 'openings', { day })).toMatchObject({ code: 'sealed' })

    // The next day there is a way back, with everybody's chalk and their openings: in one
    // line over tonight's, in the drawer, and on its stamp unless a new week has begun.
    await skipTo(page, 'tomorrow')
    await expect(shut).toHaveText('Yesterday’s vault held. Go back for it')
    for (const way of [shut, command(page, 'today:look')]) await expect(way).toBeInViewport({ ratio: 1 })
    await dialog(page).locator('summary', { hasText: 'Back issues' }).click()
    // And the front page has one before it.
    await expect(dialog(page).locator('.news')).toContainText('is still shut, and you can go back for it.')
    const issue = dialog(page).locator(`.back [data-cmd="today:issue:${day}"]`)
    await expect(issue).toContainText(/Owed: .*Held/)
    const sunday = new Date(day).getUTCDay() === 0
    const stamp = dialog(page).locator(`.stamps [data-cmd="today:issue:${day}"]`)
    await expect(stamp).toHaveCount(sunday ? 0 : 1)
    await (sunday ? shut : stamp).click()
    await expect(command(page, 'today:glass')).toHaveText('Go back for it')
    await command(page, 'today:glass').click()
    await expect(page.locator('.offer button')).toHaveCount(2, { timeout: 30000 })
    // It can be tried until it opens. A second go that holds is told on its card and nowhere else.
    await command(page, 'today:crack').click()
    await through(page, planned(daily, [], [0]))
    await expect(command(page, 'frame:glass')).toHaveText('Try it again')
    await command(page, 'frame:glass').click()
    const late = await ask<Glass>(page, 'glass', { day, late: true })
    const plan = planned(daily, late.lines, [1, 2, 3, 4])
    await pencil(page, plan)
    await command(page, 'today:crack').click()
    await through(page, plan)
    await expect(dialog(page).locator('.verdict.late')).toHaveText('Cracked on ball ' + plan.length)
    await expect(dialog(page).locator('.telegram')).toContainText('weeks, paid')
    await fromTheTop(page, 'today:front')
    await expect(dialog(page)).toContainText('Paid late. Your week stays as it was.')
    await expect(dialog(page).locator('.crew .you')).toContainText('Held')
    await expect(dialog(page).locator('#line')).toContainText(/, late, with .+\. Night Shift\./)
    await expect(command(page, 'frame:glass')).toHaveText('See how it was opened')

    // Neither the week nor the crew's table has moved. Only the person is paid.
    const asked = page.waitForRequest(
      (r) => r.url().endsWith('/api/league') && JSON.parse(r.postData()!).day > day,
    )
    await command(page, 'today:front').click()
    await expect(dialog(page).locator('.stamps .held b')).toHaveText(sunday ? [] : ['Held'])
    await expect(dialog(page).locator('.stamps .open, .stamps .late')).toHaveCount(0)
    await expect(shut.or(stamp)).toHaveCount(0)
    await dialog(page).locator('summary', { hasText: 'Back issues' }).click()
    await expect(issue).toContainText(/Paid: .*Paid late/)
    // And the paper that is open now is the one it asks for news of.
    await asked
  })

  test('a run that ends with the league down is kept, told as it was and handed in later', async ({
    browser,
  }) => {
    const place = await serve()
    const page = await visit(browser, place.base + '/#today')
    await look(page)
    const { day, daily, lines } = await night(page)
    const plan = planned(daily, lines, [3, 4])
    await pencil(page, plan)
    await command(page, 'today:crack').click()
    await through(page, plan, 0, plan.length - 1)
    await stop(place)
    await through(page, plan, plan.length - 1)
    const cracked = 'racked on ball ' + plan.length
    await expect(dialog(page).locator('.verdict')).toHaveText('C' + cracked)
    await expect(dialog(page)).toContainText('Your run is kept in this browser.')
    await expect(command(page, 'frame:retry')).toBeVisible()
    await expect(dialog(page).locator('#line')).toContainText('c' + cracked)
    // It is tried again every ten seconds, and whoever is reading does not notice.
    // The back issues lie open on such a night, and stay shut once somebody has shut them.
    await dialog(page).locator('summary', { hasText: 'Back issues' }).click()
    const reads = () =>
      dialog(page).evaluate((d) => [d.scrollTop, d.querySelectorAll('details[open]').length])
    await dialog(page).evaluate((d) => d.scrollTo(0, 400))
    const [at] = await reads()
    expect(at).toBeGreaterThan(0)
    await page.waitForTimeout(12000)
    expect(await reads()).toEqual([at, 0])
    await page.close()

    // The next day the league is up again. Yesterday's run goes out by itself, and counts.
    const { base } = await serve({ port: new URL(place.base).port, dir: place.dir })
    const back = await tab(page.context(), base + '/api/league')
    await ask(back, 'tomorrow')
    await back.goto(base + '/#today')
    await expect(command(back, 'today:look')).toBeVisible({ timeout: 30000 })
    await expect.poll(async () => (await ask<Daily>(back, 'daily', { day })).crack?.ball).toBe(plan.length)
    const { crack } = await ask<Daily>(back, 'daily', { day })
    expect(crack?.late).toBeUndefined()
    await expect(dialog(back).locator('.stamps .open:not(.late) b')).toHaveText(String(plan.length))
    await expect(dialog(back)).not.toContainText('has not heard')
  })

  test('a ball goes when somebody means it, and never twice', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today', { reducedMotion: 'no-preference' })
    await look(page)
    // The question mark explains this game, and the space bar does not ask it again.
    await page.locator('nav [data-cmd="guide"]').click()
    await expect(dialog(page).locator('h2')).toHaveText('How it goes')
    await expect(dialog(page)).toContainText('each chute works once')
    await expect(dialog(page)).not.toContainText(/buy in|bonus|chips/i)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Space')
    await expect(dialog(page)).toHaveCount(0)

    // Nothing falls while somebody is reading, with a plan or without one.
    const { day, daily, lines } = await night(page)
    await command(page, 'today:crack').click()
    const aimed = page.locator('#board button[aria-pressed="true"]')
    const own = lines.find((l) => l.you && l.ball === 0) ?? lines.find((l) => l.ball === 0)!
    for (const planned of [false, true]) {
      if (planned) await command(page, 'today:chalk:' + word(own)).click()
      const lane = await aimed.getAttribute('aria-label')
      await command(page, 'today:ball:2').click()
      for (const key of ['Space', '5', '1', 'ArrowLeft']) await page.keyboard.press(key)
      await page.waitForTimeout(300)
      await expect(flying(page)).toHaveCount(0)
      expect((await ask<Daily>(page, 'daily', { day })).playing).toBeUndefined()
      await expect(page.locator('#controls .launch')).toHaveText('Back to ball 1')
      await page.locator('#controls .launch').click()
      expect(await aimed.getAttribute('aria-label')).toBe(lane)
    }
    // A double tap is one ball. Its second half does not skip the fall and the nudge with it.
    await command(page, 'today:chalk:' + word(own)).click()
    const [a, b] = planned(daily, [], [0]) as Shot[]
    await point(page, a)
    await page.waitForTimeout(200)
    await command(page, 'drop').dblclick()
    await page.waitForTimeout(400)
    await expect(flying(page)).toBeVisible()
    await page.waitForTimeout(300)
    if (await flying(page).isVisible()) await command(page, 'skip').click()
    await expect(next(page, 2)).toBeVisible({ timeout: 30000 })
    // The next ball is aimed at a chute that works, and waits.
    await expect(aimed).toHaveCount(1)
    await point(page, b)
    await page.waitForTimeout(1200)
    await expect(flying(page)).toHaveCount(0)
    expect((await ask<Daily>(page, 'daily', { day })).playing?.actions).toHaveLength(1)
  })

  test('a plan plays itself from ball 1, and waits when somebody says so', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today', { reducedMotion: 'no-preference' })
    await look(page)
    // Two lines, a ball without one, and a line on the last.
    const gapped = async () => {
      const { daily, lines } = await night(page)
      return plans(daily, (ball) => (ball === 2 ? plain : lines.filter((l) => l.ball === ball)), [0, 4])
    }
    let plan = await gapped()
    // Now and then the lines of a night all want the same chute.
    while (!plan) {
      await command(page, 'today:later').click()
      await skipTo(page, 'tomorrow')
      await look(page)
      plan = await gapped()
    }
    const [first, second, wide, last] = plan as [Chalk, Chalk, Shot, Chalk]
    const on = (l: Chalk) => (l.you ? 'on your own chalk' : `on ${l.name}’s chalk`)
    await pencil(page, plan)
    const plate = page.locator('.lockplate')
    const hold = command(page, 'today:hold')
    // Whoever taps twice in one place has pressed one button.
    await command(page, 'today:crack').dblclick()
    await expect(hold).toBeVisible()
    await expect(plate).toContainText('Your plan plays itself. Hold stops it.')
    await expect(command(page, 'drop')).toContainText(on(first))
    // Ball 1 goes by itself. While it falls somebody would like to think first.
    await expect(flying(page)).toBeVisible()
    await hold.click()
    await expect(hold).toHaveAttribute('aria-pressed', 'true')
    await expect(plate).toContainText('The next one waits for you.')
    await expect(next(page, 2)).toBeVisible({ timeout: 30000 })
    await page.waitForTimeout(1500)
    await expect(flying(page)).toHaveCount(0)
    // Ball 3 has no line. It is aimed, nowhere near the chute that the plan still needs,
    // and it waits for its player.
    await perform(page, command(page, 'drop'))
    await expect(next(page, 3)).toBeVisible()
    const lane = Number(await page.locator('#board button[aria-pressed="true"]').textContent()) - 1
    expect([first, second, last].map((l) => l.lane)).not.toContain(lane)
    await page.waitForTimeout(1500)
    await expect(flying(page)).toHaveCount(0)
    await point(page, wide)
    await page.waitForTimeout(200)
    await command(page, 'drop').click()
    // The line on ball 4 is as good as it was, so it goes by itself, and there is time to stop it.
    await expect(hold).toBeVisible()
    await expect(next(page, 4)).toBeVisible({ timeout: 30000 })
    await hold.click()
    await page.waitForTimeout(1500)
    await expect(next(page, 4)).toBeVisible()
    await expect(flying(page)).toHaveCount(0)
    await expect(command(page, 'drop')).toContainText(on(last))
  })

  test('whoever only presses Drop goes down the chalk that Drop names', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    await look(page)
    await command(page, 'today:later').click()
    await command(page, 'today:evening').click()
    await expect(dialog(page).locator('.demo')).toContainText('It is evening', { timeout: 30000 })
    await command(page, 'today:glass').click()
    // Everybody has been, so there is nothing to come back for.
    await expect(command(page, 'today:later')).toHaveText(/^Back to the paper\s*everybody has been$/)
    const { day, daily, lines } = await night(page)
    const { odds } = await ask<Glass>(page, 'glass', { day })
    const lock = lockOf(daily.seed, daily.rules)
    const glass = [0, 1, 2, 3].map((ball) => lines.filter((l) => l.ball === ball).map(shotAt))
    await command(page, 'today:crack').click()
    const by: (string | undefined)[] = []
    let at = 0
    let ball = 0
    for (; ball < 4 && (at & lock.whole) !== lock.whole; ball++) {
      await expect(next(page, ball + 1)).toBeVisible({ timeout: 30000 })
      const may = lock.button(at, ball, glass)
      const line = lines.find((l) => l.ball === ball && shotAt(l) === may[0])
      const lit = page.locator('.chip[aria-pressed="true"]')
      await expect(lit).toHaveCount(line ? 1 : 0)
      if (line) await expect(lit).toBeInViewport({ ratio: 1 })
      await expect(command(page, 'drop')).toContainText(
        line ? (line.you ? 'on your own chalk' : `on ${line.name}’s chalk`) : 'no chalk helps: at random',
      )
      await perform(page, command(page, 'drop'))
      const { playing, crack } = await ask<Daily>(page, 'daily', { day })
      const thrown = (playing ?? crack)!.actions.at(-1)!
      const shot = thrown.type === 'drop' ? shotAt({ ...thrown, nudge: thrown.nudge ?? 0 }) : -1
      expect(may).toContain(shot)
      by.push(line?.name)
      at = lock.after(at, ball, shot)
    }
    const opened = (at & lock.whole) === lock.whole
    await expect(dialog(page).locator('.verdict')).toHaveText(
      opened ? 'Cracked on ball ' + ball : 'The vault held',
    )
    if (odds.now > 0.999) expect(opened).toBe(true)
    if (odds.now < 0.001) expect(opened).toBe(false)
  })

  test('nothing on the glass has a price, and only the picture lights up', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, 'about:blank', { reducedMotion: 'no-preference' })
    await page.addInitScript(() => {
      const words = new Set<string>()
      Object.assign(window, { words })
      for (const kind of [CanvasRenderingContext2D, OffscreenCanvasRenderingContext2D])
        for (const how of ['fillText', 'strokeText'] as const) {
          const was = kind.prototype[how] as (...a: unknown[]) => void
          kind.prototype[how] = function (this: unknown, text: string, ...rest: number[]) {
            words.add(text)
            return was.call(this, text, ...rest)
          }
        }
    })
    const heard = () =>
      page.evaluate(() => {
        const { words } = window as unknown as { words: Set<string> }
        const all = [...words]
        words.clear()
        return all
      })
    await page.goto(base + '/#today')
    await expect(command(page, 'today:look')).toBeVisible({ timeout: 30000 })
    // On to Neon Vegas, where a lamp walks along the cups and doubles one.
    const first = await ask<Daily>(page, 'daily', { day: await tonight(page) })
    if (first.seed % 5 !== 1) {
      await look(page)
      await command(page, 'today:later').click()
      for (let i = 0; i < 9; i++) {
        await skipTo(page, 'tomorrow')
        if ((await dialog(page).locator('.scene p b').innerText()) === 'Neon Vegas') break
      }
    }
    await expect(dialog(page).locator('.scene')).toContainText('Neon Vegas')
    await command(page, 'today:look').click()
    await expect(page.locator('.tell')).toContainText('You have balls')
    await page.waitForTimeout(500)
    await heard()
    const { rail = 1 } = (await ask<Daily>(page, 'daily', { day: await tonight(page) })).rules
    for (const lane of [1, 3]) {
      await point(page, { lane, rail })
      await command(page, 'drop').click()
      await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
      await page.waitForTimeout(200)
    }
    // The chutes have numbers. The cups, the bumpers and the lamp have none.
    expect((await heard()).filter((x) => !/^[1-5]$/.test(x))).toEqual([])
    await expect(page.locator('#toast.up')).toHaveCount(0)
  })

  test('the raccoon looks on during a run, and cheers for an open lock and not before', async ({
    browser,
  }) => {
    const { base } = await serve()
    const page = await visit(browser, 'about:blank')
    // Its words are not shown here. They still tell when it cheers, and what was in view.
    await page.addInitScript(() =>
      new MutationObserver((all) => {
        for (const node of all.flatMap((m) => [...m.addedNodes]))
          if (node instanceof Element && node.matches('.bandit-say')) {
            const dark = document.querySelectorAll('.lockplate .want:not(.lit)').length
            const doors = document.querySelectorAll('.flair').length
            const before = sessionStorage.getItem('cheers') ?? ''
            sessionStorage.setItem('cheers', `${before}${dark} dark, ${doors} doors.`)
          }
      }).observe(document, { childList: true, subtree: true }),
    )
    await page.goto(base + '/#today')
    await look(page)
    const { daily, lines } = await night(page)
    const plan = planned(daily, lines, [3, 4])
    await pencil(page, plan)
    await command(page, 'today:crack').click()
    await expect(command(page, 'drop')).toBeVisible()

    // It has the room that the board leaves over, and is behind everything there is to read.
    const raccoon = page.locator('.bandit')
    await expect(raccoon).toHaveAttribute('aria-hidden', 'true')
    await expect(raccoon).toHaveCSS('pointer-events', 'none')
    for (const [width, height] of [
      [390, 844],
      [360, 640],
      [320, 568],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height })
      await expect(page.locator('.bandit-stage')).toBeInViewport({ ratio: 0.5 })
      const seen = await page.evaluate(() => {
        // Taps go through it. When they do not, a point answers with what is in front there.
        const solid = document.createElement('style')
        solid.textContent = '.bandit, .bandit * { pointer-events: auto !important }'
        document.head.append(solid)
        const front = (e: Element, x: number, y: number) => {
          const b = e.getBoundingClientRect()
          const top = b.width ? document.elementFromPoint(b.left + b.width * x, b.top + b.height * y) : null
          return !!top?.closest('.bandit')
        }
        const spots = [0.1, 0.5, 0.9].flatMap((x) => [0.1, 0.5, 0.9].map((y) => [x, y]))
        const things = [...document.querySelectorAll('.want, .lockplate p > *, .face, #app button')]
        const covered = things.filter((e) => spots.some(([x, y]) => front(e, x, y)))
        const face = front(document.querySelector('.bandit-stage')!, 0.6, 0.3)
        solid.remove()
        return { face, covered: covered.map((e) => e.className + e.textContent) }
      })
      expect(seen, width + 'x' + height).toEqual({ face: true, covered: [] })
    }
    await page.setViewportSize(phone)
    // The board has given up nothing for it.
    const board = await page.locator('#vault').evaluate((v) => v.getBoundingClientRect().width)
    expect(board).toBeCloseTo(phone.width * 0.92, 0)

    // One cheer in all: with the whole picture lit, and before the door covers the page.
    await through(page, plan)
    await expect(dialog(page).locator('.verdict')).toHaveText('Cracked on ball ' + plan.length)
    expect(await page.evaluate(() => sessionStorage.getItem('cheers'))).toBe('0 dark, 0 doors.')
  })

  test('an invitation seats a friend in the crew, and the line off the card only shows the way', async ({
    browser,
  }) => {
    const { base } = await serve({ demo: false })
    const page = await visit(browser, base + '/#today', {
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    await command(page, 'today:look').click({ timeout: 30000 })
    for (const lane of [1, 3]) await throwing(page, { lane, rail: 1 })
    await command(page, 'today:sign:alone').click()
    // One tap starts the crew, right there on the card, and what to send is in view at once.
    await command(page, 'today:found').click()
    await expect(dialog(page).locator('.paste')).toBeInViewport({ ratio: 1, timeout: 30000 })
    await command(page, 'today:invite').click()
    await expect(command(page, 'today:invite')).toContainText('Copied')
    const pasted = () => page.evaluate(() => navigator.clipboard.readText())
    const [, link] = /^I left chalk on tonight’s vault\. .+\. (\S+#today\/\w{10})$/.exec(await pasted())!
    const { crews } = await ask<{ crews: Crew[] }>(page, 'me')
    const crew = crews[0].name
    await command(page, 'frame:glass').click()
    await command(page, 'today:crack').click()
    const { daily } = await night(page)
    await through(page, planned(daily, [], [0]))
    await command(page, 'today:copy').click()
    await expect(command(page, 'today:copy')).toContainText('Copied')
    expect(await pasted()).toMatch(new RegExp(`^Pin Bandits, .+: held\\. ${crew}\\. \\S+#today$`))

    const friend = await visit(browser, link)
    await expect(dialog(friend).locator('.seen')).toContainText('has looked', { timeout: 30000 })
    await expect(dialog(friend)).toContainText('There is a seat for you in ' + crew)
    // The code is used, and a refresh still leads here.
    expect(new URL(friend.url()).hash).toBe('#today')
    await look(friend)
    expect((await ask<{ crews: Crew[] }>(friend, 'me')).crews).toMatchObject([{ name: crew, size: 2 }])
    await expect(friend.locator('.tabs i')).not.toHaveCount(2)

    // Whoever comes in before ball 1 is on the glass at once, whatever was pressed.
    const third = await visit(browser, link)
    await expect(command(third, 'today:look')).toBeVisible({ timeout: 30000 })
    const chalk = friend.locator('.tabs i')
    const before = await chalk.count()
    await command(friend, 'today:crack').click()
    await expect(friend.locator('.lockplate')).toContainText('Once it drops, no new chalk comes in.')
    await command(third, 'today:look').click()
    // Down a chute that has no chalk on that ball yet, or it would hang under a line that is there.
    const { lines } = await night(friend)
    const from = Number(await third.locator('.tabs .next b').innerText()) - 1
    const [one, two] = [4, 3, 2, 1, 0].filter(
      (lane) => !lines.some((l) => l.ball === from && l.lane === lane),
    )
    for (const lane of [one, two]) await throwing(third, { lane, rail: 1 })
    await command(third, 'today:sign:crew').click({ timeout: 30000 })
    await expect.poll(() => chalk.count(), { timeout: 30000 }).toBeGreaterThan(before)
    await expect(command(friend, 'drop')).toBeVisible()

    // Out of the crew in another tab. The paper of this one is still a paper.
    const other = await tab(page.context(), base + '/#today')
    await dialog(other).locator('summary', { hasText: crew }).click({ timeout: 30000 })
    await command(other, 'today:quit').click()
    // It asks once, and whoever stays is still in it.
    await expect(dialog(other).locator('.leave')).toContainText(`Leave ${crew}?`)
    await expect(command(other, 'today:quit:no')).toBeFocused()
    await command(other, 'today:quit:no').click()
    await expect(dialog(other).locator('.leave')).toHaveCount(0)
    await command(other, 'today:quit').click()
    await expect(command(other, 'today:quit:yes')).toBeInViewport({ ratio: 1 })
    await command(other, 'today:quit:yes').click()
    await expect(dialog(other).locator('.left')).toHaveText(`You have left ${crew}.`)
    await expect(dialog(other).locator('.left')).toBeInViewport({ ratio: 1 })
    await expect(command(other, 'today:found')).toBeVisible()
    await command(page, 'today:home').click()
    await page.keyboard.press('Escape')
    await command(page, 'today:open').click()
    await expect(command(page, 'today:found')).toBeVisible({ timeout: 30000 })
    await expect(dialog(page)).not.toContainText('You are not in that crew')
  })

  test('whoever came for the vault comes back to it, and meets the other game when they leave', async ({
    browser,
  }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    await expect(command(page, 'today:look')).toBeVisible({ timeout: 30000 })
    await command(page, 'today:look').click()
    // Before a ball is thrown, too. The address says where they are.
    await page.reload()
    await look(page)
    await page.reload()
    await expect(command(page, 'today:glass')).toBeVisible({ timeout: 30000 })
    // The same without it, as off a home screen.
    await page.goto('about:blank')
    await page.goto(base)
    await expect(command(page, 'today:glass')).toBeVisible({ timeout: 30000 })
    await command(page, 'close').click()
    await expect(dialog(page).locator('h2')).toHaveText('Crack the vault')
    await expect(page).toHaveURL(base + '/')
    await command(page, 'close').click()
    await expect(command(page, 'today:open')).toContainText('Read the chalk')
    await expect(page.locator('.stake')).toBeVisible()
  })

  test('a heist with chips on it keeps its table when the page comes back, and the run its ticket', async ({
    browser,
  }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    await look(page)
    await command(page, 'today:crack').click()
    await throwing(page, { lane: 0, rail: 1 })
    await expect(next(page, 2)).toBeVisible({ timeout: 30000 })
    await page.locator('nav [data-cmd="frame:exit"]').click()
    await command(page, 'today:home').click()
    await command(page, 'close').click()
    const chips = await page.locator('#chips').textContent()
    for (const lane of [2, 1]) await throwing(page, { lane, rail: 1 })
    const thrown = () =>
      page.evaluate(() => [
        JSON.parse(localStorage.getItem('pb-run')!).actions.length,
        ...JSON.parse(localStorage.getItem('pb-vault')!).runs.map((r: { actions: [] }) => r.actions.length),
      ])
    expect(await thrown()).toEqual([2, 1])
    await expect(page.locator('#chips')).not.toHaveText(chips!)

    await page.reload()
    // The league has answered, and the run says where it is. It does not come by itself.
    await expect(command(page, 'today:open')).toContainText('Back to the vault', { timeout: 30000 })
    await page.waitForTimeout(500)
    await expect(page.locator('#app')).not.toHaveClass(/framed/)
    await perform(page, command(page, 'drop'))
    expect(await thrown(), 'the ball was the heist’s').toEqual([3, 1])
    // One tap and it goes on.
    await command(page, 'today:open').click()
    await command(page, 'today:resume').click()
    await expect(next(page, 2)).toBeVisible({ timeout: 30000 })
  })

  test('from the card of a back issue there is a way out to the ordinary game', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    await look(page)
    await command(page, 'today:later').click()
    await dialog(page).locator('summary', { hasText: 'Back issues' }).click()
    const old = dialog(page).locator('[data-cmd^="today:issue:"]').first()
    const day = (await old.getAttribute('data-cmd'))!.split(':')[2]
    await old.click()
    await anyLook(page)
    await command(page, 'frame:glass').click({ timeout: 30000 })
    await command(page, 'today:crack').click({ timeout: 30000 })
    await through(page, planned(await ask<Daily>(page, 'daily', { day }), [], [0]))
    await expect(dialog(page).locator('.mast')).toContainText('Back issue')
    await command(page, 'today:front').click()
    await expect(dialog(page).locator('.mast')).not.toContainText('Back issue')
    await command(page, 'close').click()
    // Not the same card again. Whoever came by the address gets to know the other game now.
    await expect(dialog(page).locator('.mast')).toHaveCount(0)
    if (await command(page, 'close').isVisible()) await command(page, 'close').click()
    await expect(page.locator('.stake')).toBeVisible()
  })

  test('two tabs have one plan: a line pencilled in in one is what the other throws', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    await look(page)
    const { lines } = await night(page)
    await command(page, 'today:crack').click()
    const other = await tab(page.context(), base + '/#today')
    await command(other, 'today:glass').click({ timeout: 30000 })
    await command(other, 'today:crack').click()
    const line = lines.find((l) => l.ball === 0)!
    // Pointed by hand, somewhere else.
    await point(page, { lane: line.lane ? 0 : 4, rail: line.rail })
    await expect(command(page, 'drop')).not.toHaveClass(/follow/)
    await command(other, 'today:chalk:' + word(line)).click()
    await expect(command(other, 'drop')).toHaveClass(/follow/)
    await expect(command(page, 'drop')).toHaveClass(/follow/)
    await expect(page.locator('.chip[aria-pressed="true"]')).toHaveAttribute(
      'data-cmd',
      'today:chalk:' + word(line),
    )
    await perform(page, command(page, 'drop'))
    const { playing } = await ask<Daily>(page, 'daily', { day: await tonight(page) })
    expect(playing!.actions).toEqual([{ type: 'drop', lane: line.lane, rail: line.rail, nudge: line.nudge }])
  })

  test('chalk goes on coming in until the first ball leaves its chute', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    const mate = await friend(page)
    await look(page)
    const [{ code }] = (await ask<{ crews: Crew[] }>(page, 'me')).crews
    await command(page, 'today:crack').click()
    const dots = page.locator('.tabs i')
    await expect(dots).toHaveCount((await night(page)).lines.length)
    await point(page, { lane: 2, rail: 1 })
    await mate.join(code)
    await mate.look(await tonight(page))
    const { lines } = await night(page)
    expect(lines.length).toBeGreaterThan(await dots.count())
    await expect(dots).toHaveCount(lines.length, { timeout: 20000 })
    // And the ball still hangs where it was pointed.
    await expect(page.locator('#board button[aria-pressed="true"]')).toHaveAttribute('aria-label', 'Chute 3')
  })

  test('news of a friend reaches a page that was put away, and leads to their chalk', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    const mate = await friend(page)
    await look(page)
    const [{ code }] = (await ask<{ crews: Crew[] }>(page, 'me')).crews
    await mate.join(code)
    await command(page, 'today:later').click()
    await command(page, 'close').click()
    if (await command(page, 'close').isVisible()) await command(page, 'close').click()
    const away = (hidden: boolean) =>
      page.evaluate((hidden) => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
        document.dispatchEvent(new Event('visibilitychange'))
      }, hidden)
    await away(true)
    await mate.look(await tonight(page), 1)
    // Longer than the league is left in peace for.
    await page.waitForTimeout(10000)
    await expect(command(page, 'today:open')).not.toContainText('new')
    await away(false)
    await expect(command(page, 'today:open')).toContainText('1 new', { timeout: 5000 })
    await command(page, 'today:open').click()
    await expect(dialog(page).locator('.news')).toContainText('looked at balls 3')
    await command(page, 'today:glass').click()
    await expect(command(page, 'today:ball:2')).toHaveAttribute('aria-pressed', 'true')
  })

  test('the card of a run goes on hearing of friends', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    const mate = await friend(page)
    await look(page)
    const { day, daily } = await night(page)
    const [{ code }] = (await ask<{ crews: Crew[] }>(page, 'me')).crews
    await mate.join(code)
    await mate.look(day)
    await command(page, 'today:crack').click()
    await through(page, planned(daily, [], [0]))
    const { rows } = await ask<Table>(page, 'table', { day, crew: code })
    const name = rows.at(-1)!.name
    const row = dialog(page).locator('.crew', { hasText: 'Chalk to go by' }).locator('tr', { hasText: name })
    // Whoever has yet to have their go is on it as somebody who may still come.
    await expect(row).toHaveClass(/due/)
    await mate.crack(day, planned(daily, [], [0]))
    await expect(row).toContainText('Held', { timeout: 20000 })
    await expect(dialog(page).locator('.verdict')).toHaveText('The vault held')
  })

  test('a crew is left on purpose, and a new one shows the line to send', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    await look(page)
    await command(page, 'today:later').click()
    await leaveCrew(page)
    await command(page, 'today:found').click()
    await expect(page.locator('#invitation')).toBeInViewport({ ratio: 1 })
    await expect(command(page, 'today:invite')).toBeInViewport({ ratio: 1 })
  })

  test('a job that waits and the vault each have a ticket that can be tapped', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    await expect(command(page, 'today:look')).toBeVisible({ timeout: 30000 })
    await page.goto('about:blank')
    await page.goto(base + '/#job')
    // The way in is tonight's job. One of the player's own is a card further.
    await command(page, 'job:turn:own').click({ timeout: 30000 })
    await command(page, 'job:tier:0').click()
    await command(page, 'job:start').click()
    await throwing(page, { lane: 1, rail: 1 })
    await command(page, 'options').click()
    await dialog(page).locator('[data-cmd="frame:exit"]').click()
    if (await command(page, 'close').isVisible()) await command(page, 'close').click()
    const job = page.locator('#tracker .parked')
    const vault = command(page, 'today:open')
    const tapped = async (says: string) => {
      await expect(job).toContainText(says)
      for (const [width, height] of [
        [320, 568],
        [360, 640],
        [768, 1024],
        [1024, 1366],
        [1280, 720],
        [844, 390],
        [390, 844],
      ]) {
        await page.setViewportSize({ width, height })
        for (const ticket of [job, vault]) {
          await expect(ticket).toBeInViewport({ ratio: 1 })
          // Every corner of it answers, and not whatever lies on top.
          const over = await ticket.evaluate((el) => {
            const { left, top, width, height } = el.getBoundingClientRect()
            return [0.1, 0.5, 0.9]
              .flatMap((x) =>
                [0.2, 0.5, 0.8].map((y) => document.elementFromPoint(left + x * width, top + y * height)),
              )
              .filter((at) => !el.contains(at))
              .map((at) => at?.outerHTML.slice(0, 120))
          })
          expect(over, `${await ticket.textContent()} at ${width} by ${height}`).toEqual([])
        }
      }
      await job.click()
    }
    await tapped('Your job waits')
    await command(page, 'job:sheet').click()
    await dialog(page).locator('.way', { hasText: 'Tonight’s job' }).click()
    await command(page, 'job:home').click()
    // Whoever has seen nothing but jobs is told about the game under them, once.
    await expect(dialog(page).locator('h2')).toHaveText('Crack the vault')
    await command(page, 'close').click()
    // Tonight's has the same place for as long as it is not begun.
    await tapped('Three vaults, not begun')
    await expect(dialog(page).locator('.wire header')).toContainText('Tonight')
    await command(page, 'job:home').click()
    await vault.click()
    await expect(command(page, 'today:look')).toBeVisible()
  })

  test('a run is picked up in its own league, and not after its week', async ({ browser }) => {
    const place = await serve()
    const page = await visit(browser, place.base + '/#today')
    await look(page)
    const { daily } = await night(page)
    await command(page, 'today:crack').click()
    await through(page, planned(daily, [], [0]), 0, 2)
    await page.close()
    await stop(place)
    // The same address has a real league behind it now, that has never heard of this player.
    const { base } = await serve({ demo: false, port: new URL(place.base).port })
    const here = await tab(page.context(), base + '/api/league')
    await here.evaluate(() => {
      const kept = JSON.parse(localStorage.getItem('pb-vault')!)
      const old = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10)
      kept.runs.push({ ...kept.runs[0], day: old })
      localStorage.setItem('pb-vault', JSON.stringify(kept))
    })
    await here.goto(base + '/#today')
    await expect(command(here, 'today:look')).toBeVisible({ timeout: 30000 })
    await expect(command(here, 'today:finish')).toHaveCount(0)
    await look(here, 'alone')
    const runs = await here.evaluate(
      () => JSON.parse(localStorage.getItem('pb-vault')!).runs as { day: string }[],
    )
    expect(runs.every((r) => Date.now() - Date.parse(r.day) < 8 * 86400000)).toBe(true)
    const { stage, playing } = await ask<Daily>(here, 'daily', { day: await tonight(here) })
    expect([stage, playing]).toEqual(['glass', undefined])
  })

  test('the ticket counts what is new, and only that', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    const ticket = command(page, 'today:open')
    await look(page)
    await command(page, 'today:later').click()
    // The crew has been before the player tonight, so the card they end on tells it all.
    await skipTo(page, 'tomorrow')
    await skipTo(page, 'evening')
    await look(page)
    const { day, daily } = await night(page)
    await command(page, 'today:crack').click()
    await through(page, planned(daily, [], [0]))
    const [{ code }] = (await ask<{ crews: Crew[] }>(page, 'me')).crews
    const { rows } = await ask<Table>(page, 'table', { day, crew: code })
    expect(rows.length).toBeGreaterThan(1)
    await command(page, 'today:home').click()
    if (await command(page, 'close').isVisible()) await command(page, 'close').click()
    await expect(ticket).toHaveText(/Done for today$/)

    // On the next night the player goes first, and everybody else is news.
    await ticket.click()
    await skipTo(page, 'tomorrow')
    await look(page)
    // Two balls are dark. Mabel leaves them to friends, and the glass opens on the first.
    await expect(page.locator('.chips')).toHaveText(
      'No chalk on this ball yet. Whoever looks round next gets it.',
    )
    await expect(command(page, 'today:later')).toContainText(/friends? in\b/)
    await command(page, 'today:crack').click()
    await through(page, planned((await night(page)).daily, [], [0]))
    await command(page, 'today:home').click()
    await ask(page, 'evening')
    const late = await ask<Table>(page, 'table', { day: await tonight(page), crew: code })
    // Whoever was held is news as well: that they have been, and not what came of it.
    const been = late.rows.filter((r) => !r.you && 'ball' in r && r.ball !== null)
    expect(been.length).toBeGreaterThan(0)
    await page.reload()
    await expect(ticket).toHaveText(new RegExp(been.length + ' new$'), { timeout: 30000 })
    await ticket.click()
    // The first line counts whoever has no room for one of their own.
    await expect(dialog(page).locator('.news p')).toHaveCount(Math.min(been.length, 5))
    await expect(dialog(page).locator('.crew').first()).toContainText('You')
    await command(page, 'close').click()
    await expect(ticket).toHaveText(/Done for today$/)
  })

  test('at midnight the paper turns, and a run keeps its own night', async ({ browser }) => {
    const { base } = await serve({ demo: false })
    // The last place on Earth to have a midnight. Its tomorrow has always begun somewhere.
    const page = await visit(browser, 'about:blank', { timezoneId: 'Etc/GMT+12' })
    await page.clock.install({ time: new Date() })
    await page.goto(base + '/#today')
    const masthead = dialog(page).locator('.mast small').first()
    await expect(command(page, 'today:look')).toBeVisible({ timeout: 30000 })
    const before = (await masthead.textContent())!
    await command(page, 'today:look').click()
    for (const lane of [1, 3]) await throwing(page, { lane, rail: 1 })
    await command(page, 'today:sign:alone').click()
    await command(page, 'frame:glass').click()
    await expect(page.locator('.offer')).toBeVisible({ timeout: 30000 })
    // With nobody to wait for Mabel has rung, and there is no word of waiting.
    await expect(page.locator('.chips')).toContainText('Mabel')
    await expect(page.locator('.offer')).not.toContainText('friend')
    await command(page, 'today:crack').click()
    await throwing(page, { lane: 0, rail: 1 })
    await expect(next(page, 2)).toBeVisible({ timeout: 30000 })
    await page.locator('nav [data-cmd="frame:exit"]').click()
    await expect(command(page, 'today:resume')).toBeVisible()
    const left = await page.evaluate(() => {
      const d = new Date()
      return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() - d.getTime()
    })
    await page.clock.fastForward(left - 1000)
    await expect(masthead).not.toHaveText(before, { timeout: 30000 })
    await expect(dialog(page)).not.toContainText('does not answer')
    await expect(command(page, 'today:look')).toBeVisible()
    // Last night's run is where it was, and it still counts ball by ball.
    await expect(dialog(page)).toContainText('Still open')
    await command(page, 'today:finish').click()
    await expect(next(page, 2)).toBeVisible({ timeout: 30000 })
    await expect(page.locator('.lockplate')).toContainText('Ball 2 of 4.')
  })

  test('the second tap of two throws no ball that counts', async ({ browser }) => {
    const { base } = await serve()
    for (const viewport of [{ width: 1366, height: 768 }, phone]) {
      const page = await visit(browser, base + '/#today', { viewport, hasTouch: viewport === phone })
      await look(page)
      const { day, lines } = await night(page)
      const thrown = async () => (await ask<Daily>(page, 'daily', { day })).playing?.actions.length ?? 0
      /** Two taps on one spot, as quick as a finger that means one of them. */
      const twice = async (on: Locator, across: number, down = 0.8) => {
        await page.waitForTimeout(700)
        const { x, y, width, height } = (await on.boundingBox())!
        const at = [x + across * width, y + down * height] as const
        await page.mouse.click(...at)
        await page.waitForTimeout(250)
        await page.mouse.click(...at)
        await page.waitForTimeout(300)
        await expect(flying(page)).toHaveCount(0)
      }
      const l = lines.find((l) => l.ball === 0 && l.rail === 1) ?? lines.find((l) => l.ball === 0)!
      await pencil(page, [l])
      // Drop comes up under the right half of this one on a desktop, and a tilt arrow under
      // the left end of it on a phone, which would rub the line out.
      await twice(command(page, 'today:crack'), viewport === phone ? 0.1 : 0.55)
      await expect(command(page, 'drop')).toContainText('chalk')
      await expect(page.locator('.tabs .pencil')).toHaveCount(1)
      await command(page, 'today:ball:2').click()
      await twice(page.locator('#controls .launch'), 0.5)
      // The button at the end of the guide is right over Drop on a phone.
      await command(page, 'guide').click()
      const shut = dialog(page).locator('.main')
      await shut.scrollIntoViewIfNeeded()
      await twice(shut, 0.75, 0.4)
      await expect(dialog(page)).toHaveCount(0)
      expect(await thrown()).toBe(0)
      await command(page, 'drop').click()
      await twice(command(page, 'skip'), 0.5)
      await expect(next(page, 2)).toBeVisible({ timeout: 30000 })
      expect(await thrown()).toBe(1)
      await page.close()
    }
  })

  test('an answer that comes late takes nothing back', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    await look(page)
    await command(page, 'today:later').click()
    await skipTo(page, 'tomorrow')
    await command(page, 'today:look').click()
    await expect(page.locator('.tell')).toContainText('You have balls')
    await throwing(page, { lane: 1, rail: 1 })
    // Opened between two balls, the paper asks for news. This time that takes a while.
    let answer: (() => void) | undefined
    const asked = new Promise<void>((asked) =>
      page.route('**/api/league', async (route) => {
        if (answer || JSON.parse(route.request().postData()!).op !== 'week') return route.continue()
        const held = new Promise<void>((go) => (answer = go))
        const response = await route.fetch()
        asked()
        await held
        await route.fulfill({ response }).catch(() => {})
      }),
    )
    await page.locator('nav [data-cmd="frame:exit"]').click()
    await asked
    await command(page, 'today:resume').click()
    await throwing(page, { lane: 3, rail: 1 })
    await command(page, 'frame:glass').click({ timeout: 30000 })
    await expect(page.locator('.offer')).toBeVisible({ timeout: 30000 })
    const chalk = await page.locator('.tabs i').count()
    expect(chalk).toBeGreaterThan(0)
    answer!()
    await page.waitForTimeout(500)
    await command(page, 'today:ball:3').click()
    await command(page, 'today:crack').click()
    await expect(command(page, 'drop')).toBeVisible()
    await expect(page.locator('.tabs i')).toHaveCount(chalk)
  })

  test('a vault that held can be gone back for from whatever midnight finds open', async ({ browser }) => {
    const { base } = await serve({ demo: false })
    for (const open of ['card', 'glass']) {
      const page = await west(browser, base + '/#today')
      await anyLook(page)
      await command(page, 'today:sign:alone').click()
      await command(page, 'frame:glass').click({ timeout: 30000 })
      await command(page, 'today:crack').click({ timeout: 30000 })
      await through(page, planned(await ask<Daily>(page, 'daily', { day: await dated(page) }), [], [0]))
      await expect(dialog(page)).toContainText('Tomorrow you can go back')
      if (open === 'card') {
        // What it says of tomorrow is not so any more.
        await midnight(page)
        await expect(command(page, 'frame:glass')).toHaveText('Go back for it')
        await expect(dialog(page)).not.toContainText(/Tomorrow|That’s today done|at midnight/)
        await command(page, 'frame:glass').click()
      } else {
        await command(page, 'frame:glass').click()
        await midnight(page)
        await expect(page.locator('.tell')).toHaveText(/^That night is over/)
        await page.locator('#controls [data-cmd="frame:exit"]').click()
        await expect(command(page, 'today:glass')).toHaveText('Go back for it')
        await command(page, 'today:glass').click()
      }
      await expect(page.locator('.offer button')).toHaveCount(2, { timeout: 30000 })
      await page.close()
    }
  })

  test('a look without a name is signed for as it was thrown, or not at all', async ({ browser }) => {
    const { base } = await serve({ demo: false })
    const page = await west(browser, base + '/api/league')
    const mate = await friend(page)
    await page.goto(base + '/#today/' + (await mate.found()).code)
    await anyLook(page)
    await expect(command(page, 'today:sign:crew')).toBeVisible()
    await midnight(page)
    await page.reload()
    // Nothing goes out without a name, so the paper asks for one.
    await expect(dialog(page)).toContainText('want a name', { timeout: 30000 })
    await expect(dialog(page)).not.toContainText('goes out by itself')
    await command(page, 'today:finish').click()
    await expect(dialog(page).locator('h2')).toHaveText('Sign your chalk')
    await page.reload()
    // Tonight a friend looks first. What the player throws stays on the balls it was thrown on.
    const day = await dated(page)
    await mate.look(day)
    const from = await anyLook(page)
    await command(page, 'today:sign:crew').click()
    await command(page, 'frame:glass').click({ timeout: 30000 })
    await expect(page.locator('.offer')).toBeVisible({ timeout: 30000 })
    const { lines } = await ask<Glass>(page, 'glass', { day })
    const mine = lines.filter((l) => l.you || l.also?.some((p) => p.you))
    expect(mine.map((l) => [l.ball, l.lane])).toEqual([
      [from, 1],
      [from + 1, 3],
    ])
  })

  test('a look thrown before signing goes in at the balls the paper gave out', async ({ browser }) => {
    const { base } = await serve({ demo: false })
    const page = await visit(browser, 'about:blank')
    // Where a crew has looked at balls 1 and 2, the league gives a newcomer the other two.
    let from = 2
    let sent: Asked | undefined
    await retell(page, async (body, said) => {
      if (body.op === 'play') return { kind: 'look', from: (sent = body).from }
      // Whatever else the page asks on signing may find nobody there.
      if (body.token && !sent) return undefined
      return { ...(await said()), ...(body.op === 'daily' && { from }) }
    })
    await page.goto(base + '/#today')
    await command(page, 'today:look').click({ timeout: 30000 })
    await expect(page.locator('.tell')).toContainText('You have balls 3 and 4')
    // Somebody else comes in. Whoever began now would get balls 1 and 2.
    from = 0
    await throwing(page, { lane: 1, rail: 1 })
    await page.locator('nav [data-cmd="frame:exit"]').click()
    await expect(command(page, 'today:resume')).toBeVisible()
    await expect(dialog(page)).toContainText('You have balls 3 and 4')
    await command(page, 'today:resume').click()
    await throwing(page, { lane: 3, rail: 1 })
    await command(page, 'today:sign:alone').click({ timeout: 30000 })
    await expect.poll(() => [sent?.from, sent?.actions?.length], { timeout: 30000 }).toEqual([2, 2])
  })

  test('somebody in two crews reads of both, and a line out of either leads there', async ({ browser }) => {
    const { base } = await serve({ demo: false })
    const page = await west(browser, base + '/api/league')
    const [one, two] = [await friend(page), await friend(page)]
    const crews = [await one.found(), await two.found()]
    const arrive = async (code: string) => {
      await page.goto('about:blank')
      await page.goto(base + '/#today/' + code)
      await expect(dialog(page)).toBeVisible({ timeout: 30000 })
    }
    await arrive(crews[0].code)
    await anyLook(page)
    await command(page, 'today:sign:crew').click()
    await command(page, 'frame:glass').click({ timeout: 30000 })
    await expect(page.locator('.offer')).toBeVisible({ timeout: 30000 })
    await arrive(crews[1].code)
    await command(page, 'today:join').click({ timeout: 30000 })
    const about = crewIn(page)
    await expect(about).toHaveText(crews[1].name, { timeout: 30000 })
    // They have sat in the first one all along, so nobody offers them a seat.
    await arrive(crews[0].code)
    await expect(about).toHaveText(crews[0].name, { timeout: 30000 })
    await expect(command(page, 'today:join')).toHaveCount(0)
    // The next night somebody has been, and it was nobody of the crew the paper is about.
    await midnight(page)
    await two.look(await dated(page))
    await page.reload()
    await expect(dialog(page).locator('.seen')).toContainText(two.name + ' has looked.', { timeout: 30000 })
  })

  test('a night is offered for as long as it can be played, and is nobody else’s once it is over', async ({
    browser,
  }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    await look(page)
    await command(page, 'today:crack').click()
    await throwing(page, { lane: 0, rail: 1 })
    await expect(next(page, 2)).toBeVisible({ timeout: 30000 })
    await page.locator('nav [data-cmd="frame:exit"]').click()
    for (let nights = 1; nights <= 8; nights++) {
      await skipTo(page, 'tomorrow')
      await expect(command(page, 'today:finish')).toHaveCount(nights < 8 ? 1 : 0)
    }
    await dialog(page).locator('summary', { hasText: 'Back issues' }).click()
    // Last night may not be over yet at the other end of the world.
    await dialog(page).locator('.back button').nth(2).click()
    await expect(dialog(page).locator('.mast small')).toContainText('Back issue')
    await anyLook(page)
    await expect(command(page, 'frame:glass')).toBeEnabled({ timeout: 30000 })
    await expect(dialog(page)).toContainText('nobody else will read it')
    await expect(dialog(page)).not.toContainText('can read it now')
  })

  test('a plan that comes to nothing says so, and stays in its own game', async ({ browser }) => {
    const place = await serve()
    const page = await visit(browser, place.base + '/#today')
    await look(page)
    const { daily, lines } = await night(page)
    const plan = planned(daily, lines, [0])
    await pencil(page, plan)
    // A line for every ball plays all four, so nobody should have to work out what for.
    const all = plan.every(chalked)
    await expect(command(page, 'today:crack')).toContainText(
      all ? 'this plan cannot open it' : 'your plan and just drop',
    )
    const theirs = lines.find((l) => l.standin && l.ball > 1)!
    if (!plan.includes(theirs)) await pencil(page, [theirs])
    await expect(page.locator('.tabs .pencil')).not.toHaveCount(0)
    await stop(place)
    // The same day in a demo that was started over: the same vault, and somebody else's plan.
    await serve({ port: new URL(place.base).port })
    await page.reload()
    await look(page)
    await expect(page.locator('.tabs i').first()).toBeAttached()
    await expect(page.locator('.tabs .pencil')).toHaveCount(0)
  })

  test('both ways to sign and both ways on are in view on a small phone and on its side', async ({
    browser,
  }) => {
    const { base } = await serve()
    for (const [width, height] of [
      [360, 640],
      [844, 390],
    ]) {
      const page = await visit(browser, base + '/#today', { viewport: { width, height } })
      await expect(command(page, 'today:look')).toBeInViewport({ ratio: 1, timeout: 30000 })
      await command(page, 'today:look').click()
      await expect(command(page, 'drop')).toBeInViewport({ ratio: 1 })
      for (const lane of [1, 3]) await throwing(page, { lane, rail: 1 })
      for (const how of ['crew', 'alone'])
        await expect(command(page, 'today:sign:' + how)).toBeInViewport({ ratio: 1 })
      // Its card is a window of its own, and has an edge as well.
      const below = await dialog(page).evaluate(
        (d) =>
          d.querySelector('[data-cmd="today:sign:alone"]')!.getBoundingClientRect().bottom -
          d.getBoundingClientRect().bottom,
      )
      expect(below).toBeLessThan(0)
      await command(page, 'today:sign:alone').click()
      for (const id of ['frame:glass', 'today:found'])
        await expect(command(page, id)).toBeInViewport({ ratio: 1, timeout: 30000 })
      await command(page, 'frame:glass').click()
      await expect(page.locator('.offer button')).toHaveCount(2, { timeout: 30000 })
      for (const id of ['today:crack', 'today:later', 'today:odds', 'frame:exit'])
        await expect(command(page, id)).toBeInViewport({ ratio: 1 })
      await page.close()
    }
  })

  test('the longest figure on the two buttons pushes nothing off a phone', async ({ browser }) => {
    const { base } = await serve()
    const page = await visit(browser, base + '/#today')
    await look(page)
    // The chalk of a night seldom has all of it to say, so it is put there.
    await page
      .locator('[data-cmd="today:crack"] small')
      .evaluate((el) => (el.textContent = 'your plan opens it on ball 4. The chalk can do it in three balls'))
    for (const [width, height] of [
      [320, 568],
      [360, 640],
      [375, 667],
      [390, 664],
      [390, 844],
      [430, 932],
    ]) {
      await page.setViewportSize({ width, height })
      const [offer, menu, over] = await page.evaluate(() => [
        document.querySelector('.offer button')!.getBoundingClientRect().bottom,
        document.querySelector('nav button:not([hidden])')!.getBoundingClientRect().top,
        document.documentElement.scrollHeight - innerHeight,
      ])
      // Its edge is drawn under it.
      expect(menu - offer, `under the buttons at ${width} by ${height}`).toBeGreaterThanOrEqual(4)
      expect(over, `off the page at ${width} by ${height}`).toBeLessThanOrEqual(0)
    }
  })
})

test('without a league there is no sign of today’s vault', async ({ page }) => {
  await page.setViewportSize(phone)
  // Somebody who has been to it before, or no league would be looked for at all.
  await page.addInitScript(() => localStorage.setItem('pb-vault', '{}'))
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
