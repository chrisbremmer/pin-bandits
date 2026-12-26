// Coming back to Today's Vault: what friends did meanwhile, and what there is to send them.
// The league is the real local server without stand-ins, on a clock that a test can push on.
// Run `npm run build` first.
import {
  test,
  expect,
  type Browser,
  type BrowserContextOptions,
  type Locator,
  type Page,
  type Request,
} from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { version } from '../src/challenge'
import type { Crew, Daily, From, Identity } from '../src/league'
import { lockOf, shotAt, shots, type Shot } from '../src/odds'
import { initPhysics } from '../src/physics'

const command = (page: Page, id: string) => page.locator(`[data-cmd="${id}"]:visible`).first()
const dialog = (page: Page) => page.locator('dialog[open]')
const canvas = (page: Page) => page.locator('#board canvas')
const hour = 3600000

const errors: string[] = []
let server: ChildProcess | undefined
let base = ''
/** How far the league's clock and every page's are ahead of the real one. */
let ahead = 0
const open: Page[] = []
test.setTimeout(120000)
test.beforeAll(async () => {
  test.skip(!existsSync('dist/index.html'), 'Run npm run build first')
  await initPhysics()
})
test.beforeEach(async () => {
  errors.length = open.length = 0
  // Noon on a Monday, so there is a morning after to go to, and days before it.
  ahead = Date.UTC(2026, 11, 28, 12) - Date.now()
  const code = `
    import { partyServer } from './server/party.mjs'
    let ahead = ${ahead}
    process.stdin.on('data', (text) => console.log('at ' + (ahead = Number(text))))
    const server = await partyServer({ clock: () => Date.now() + ahead, league: { secret: 'coming back' } })
    server.listen(0, '127.0.0.1', () => console.log('port ' + server.address().port))`
  server = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', code])
  base = await new Promise<string>((resolve, reject) => {
    let said = ''
    server!.stdout!.on('data', (chunk) => {
      const port = /^port (\d+)$/m.exec((said += chunk))?.[1]
      if (port) resolve('http://127.0.0.1:' + port)
    })
    server!.on('exit', () => reject(Error('The server stopped')))
  })
})
test.afterEach(() => {
  server?.removeAllListeners('exit')
  server?.kill()
  expect(errors).toEqual([])
})

/** Turns every clock on. */
async function wait(ms: number) {
  ahead += ms
  const heard = once(server!.stdout!, 'data')
  server!.stdin!.write(ahead + '\n')
  await heard
  for (const page of open) await page.clock.fastForward(ms)
}
const day = () => new Date(Date.now() + ahead).toISOString().slice(0, 10)
async function ask<T>(op: string, body: object = {}): Promise<T> {
  // A connection that has idled may be shut by the time it is wanted again.
  const headers = { 'Content-Type': 'application/json', Connection: 'close' }
  const sent = { method: 'POST', headers, body: JSON.stringify({ version, op, ...body }) }
  const said = await (await fetch(base + '/api/league', sent)).json()
  if (said.error) throw Error(said.error)
  return said
}
type Friend = Identity & { ask: <T>(op: string, body?: object) => Promise<T> }
/** Somebody who plays without a page. */
async function wire(name: string, crew?: Crew): Promise<Friend> {
  const who = await ask<Identity>('enroll', { name })
  const as = <T>(op: string, body: object = {}) => ask<T>(op, { token: who.token, ...body })
  if (crew) await as('join', { code: crew.code })
  return { ...who, ask: as }
}
const drop = ({ lane, rail, nudge }: Shot) => ({ type: 'drop', lane, rail, nudge })
/** The shots that a hand can throw here. */
const plain = shots.filter((s) => !s.nudge)
/** Four balls or fewer that open tonight's vault on ball `on`, or leave it shut for 0. They
 * go down `like` where that has a shot for them, and differ for every `k`. */
async function planned(on: number, like: Shot[] = [], k = 0, all: Shot[] = shots) {
  const { seed, rules } = await ask<Daily>('daily', { day: day() })
  const lock = lockOf(seed, rules)
  const go = (at: number, ball: number): Shot[] | undefined => {
    const opened = (at & lock.whole) === lock.whole
    if (opened || ball === 4) return (opened ? ball : 0) === on ? [] : undefined
    const turned = all.map((_, i) => all[(i + 7 * k) % all.length])
    for (const s of like[ball] ? [like[ball]] : turned) {
      if (!lock.free(at)[shotAt(s)]) continue
      const rest = go(lock.after(at, ball, shotAt(s)), ball + 1)
      if (rest) return [s, ...rest]
    }
  }
  const plan = go(0, 0)
  if (!plan) throw Error('No four balls come to that')
  return plan
}
/** Looks round with the shots of a plan, on the half the league hands out. */
async function look(who: Friend, plan: Shot[] = []) {
  const { from } = await who.ask<{ from: From }>('play', { day: day(), kind: 'look', actions: [] })
  // Nobody throws what somebody else has chalked, unless the test says so.
  const spare = await planned(0, [], who.id)
  const two = [from, from + 1].map((ball) => plan[ball] ?? spare[ball])
  await who.ask('play', { day: day(), kind: 'look', actions: two.map(drop) })
  return from
}
const crack = (who: Friend, plan: Shot[]) =>
  who.ask('play', { day: day(), kind: 'crack', actions: plan.map(drop) })
/** The page asks the league as it comes, and once more when its paper is up. A friend who plays
 * before the second answers are in would be told of there and then, and not on the next paper. */
async function settled(page: Page) {
  const asked = new Set<Request>()
  let rounds = 0
  const sent = (r: Request) => {
    if (!r.url().endsWith('/api/league')) return
    asked.add(r)
    // Each round asks for the week once.
    if (r.postDataJSON().op === 'week') rounds++
  }
  const over = (r: Request) => void asked.delete(r)
  page.on('request', sent).on('requestfinished', over).on('requestfailed', over)
  await expect.poll(() => rounds > 1 && !asked.size, { timeout: 30000 }).toBe(true)
  page.off('request', sent).off('requestfinished', over).off('requestfailed', over)
}
/** A browser on the clock of the league, as this player if there is one. */
async function visit(browser: Browser, who?: Friend, options: BrowserContextOptions = {}, hash = '#today') {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    timezoneId: 'Europe/London',
    permissions: ['clipboard-read', 'clipboard-write'],
    reducedMotion: 'reduce',
    ...options,
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  await page.clock.install({ time: Date.now() + ahead })
  await page.addInitScript(
    (who) => {
      // A blank page has nothing to keep it in.
      if (location.protocol !== 'http:') return
      if (who && !localStorage.getItem('pb-league')) localStorage.setItem('pb-league', who)
    },
    who && JSON.stringify({ id: who.id, token: who.token, name: who.name }),
  )
  await Promise.all([who && hash === '#today' && settled(page), page.goto(base + '/' + hash)])
  open.push(page)
  return page
}
/** Goes away, for some time or for none, and comes back to the paper. */
async function again(page: Page, after = 0) {
  await page.goto('about:blank')
  if (after) await wait(after)
  await Promise.all([settled(page), page.goto(base + '/#today')])
  await expect(dialog(page)).toBeVisible({ timeout: 30000 })
}
const under = (page: Page) => page.locator('.tell').last()
/** Throws these by hand, from this ball on. */
async function toss(page: Page, plan: Shot[], from = 0) {
  for (const [i, { lane, rail }] of plan.entries()) {
    await expect(page.locator('.tabs .next b')).toHaveText(String(from + i + 1), { timeout: 30000 })
    await page.waitForTimeout(200)
    await page.keyboard.press(String(lane + 1))
    await page.keyboard.press(rail < 0 ? 'ArrowLeft' : 'ArrowRight')
    await command(page, 'drop').click()
    await page.waitForTimeout(450)
    await command(page, 'skip')
      .click({ timeout: 500 })
      .catch(() => {})
  }
}
/** The run that counts. */
async function play(page: Page, plan: Shot[]) {
  await command(page, 'today:crack').click()
  await toss(page, plan)
  await expect(dialog(page).locator('.verdict')).toBeVisible({ timeout: 30000 })
}
/** Turns the page away from whoever is looking, or back to them. */
const turn = (page: Page, hidden: boolean) =>
  page.evaluate((hidden) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
    document.dispatchEvent(new Event('visibilitychange'))
  }, hidden)

test('the news leads to the friend’s own ball, and it falls once more', async ({ browser }) => {
  const ann = await wire('Copper Fox')
  const crew = await ann.ask<Crew>('crew', { name: 'Copper Boots' })
  const [bob, cat] = [await wire('Dapper Magpie', crew), await wire('Nimble Moth', crew)]
  const mine = await planned(3)
  await look(ann, mine)
  await crack(ann, mine)
  const page = await visit(browser, ann, { reducedMotion: 'no-preference' })
  await expect(command(page, 'today:copy')).toBeVisible({ timeout: 30000 })

  // One comes later and takes a ball more. The glass opens on that ball, with their name on it.
  await look(bob)
  await crack(bob, await planned(4, [mine[0]], 1))
  await again(page)
  await expect(dialog(page).locator('.news')).toContainText('Dapper Magpie cracked it on ball 4')
  await page.getByRole('button', { name: 'See it on the glass' }).click()
  await expect(page.locator('.tabs button[aria-pressed="true"]')).toContainText('4')
  await expect(page.locator('.chip[aria-pressed="true"]')).toContainText('Dapper Magpie')
  await expect(under(page)).toHaveText(/^Thrown by Dapper Magpie/)
  await expect(page.locator('.lockplate')).toContainText('How Dapper Magpie opened it')
  // The same throw. Nothing is pressed for it, and nothing keeps the player from going on.
  await expect(canvas(page)).toHaveAttribute('data-cup', /\d/, { timeout: 15000 })
  await command(page, 'today:ball:0').click()
  await expect(page.locator('.chip[aria-pressed="true"]')).toContainText('Dapper Magpie')
  await expect(under(page)).toHaveText(/^Thrown by you, and by Dapper Magpie\./)

  // Another one's vault holds. All four balls are there, and the news says no more than that.
  await look(cat)
  const theirs = await planned(0, [], 2)
  await crack(cat, theirs)
  await again(page)
  await expect(dialog(page).locator('.news p')).toHaveText([
    'Nimble Moth has been in. Their four balls are on the glass.',
  ])
  await page.getByRole('button', { name: 'See it on the glass' }).click()
  // What they lit is lit, and what they did not is not, before their ball falls again and after.
  const plate = page.locator('.lockplate')
  await expect(plate).toContainText('What Nimble Moth threw, ball by ball. The vault held.')
  const { seed, rules } = await ann.ask<Daily>('daily', { day: day() })
  const lock = lockOf(seed, rules)
  const all = theirs.reduce((at, s, ball) => lock.after(at, ball, shotAt(s)), 0) & lock.whole
  const lit = lock.want.filter((_, i) => all & (1 << i))
  expect(lit.length).toBeLessThan(lock.want.length)
  for (const ball of [0, 1, 2, 3]) {
    // A tap ends the ball that is still falling.
    await command(page, 'today:ball:' + ball).click()
    await expect(page.locator('.chip[aria-pressed="true"]')).toContainText('Nimble Moth')
    await expect(under(page)).toContainText('Nimble Moth')
    await expect(plate.locator('.want.lit')).toHaveCount(lit.length)
  }
  await page.locator('#controls [data-cmd="frame:exit"]').click()
  await expect(dialog(page).locator('.verdict')).toHaveText('Cracked on ball 3')
})

test('the paper names who has looked and who has been in, and keeps what came of it', async ({ browser }) => {
  const ann = await wire('Copper Fox')
  const crew = await ann.ask<Crew>('crew', { name: 'Copper Boots' })
  const bob = await wire('Dapper Magpie', crew)
  // Somebody who sits this one out.
  await wire('Nimble Moth', crew)
  await look(ann)
  // To whoever holds the invitation it is a friend who has been there, and not one of a crew.
  const invited = await visit(browser, undefined, {}, '#today/' + crew.code)
  await expect(dialog(invited).locator('.seen')).toContainText('Copper Fox has looked.', { timeout: 30000 })
  await expect(dialog(invited)).toContainText('There is a seat for you in Copper Boots.')

  await look(bob)
  const page = await visit(browser, bob)
  await expect(command(page, 'today:glass')).toBeVisible({ timeout: 30000 })
  await expect(dialog(page)).not.toContainText('has been in')
  await crack(ann, await planned(3))
  await again(page)
  const been = 'Copper Fox has been in. How it went stays sealed until you have had your go.'
  await expect(dialog(page).locator('.news p')).toHaveText([been])
  // Read once it is no news any more, and still so.
  await again(page)
  await expect(dialog(page).locator('.news')).toHaveCount(0)
  await expect(dialog(page).locator('.fine', { hasText: been })).toBeVisible()
  await expect(dialog(page)).not.toContainText(/ball 3|cracked/i)

  await crack(bob, await planned(4))
  await again(page)
  await expect(dialog(page).locator('.verdict')).toHaveText('Cracked on ball 4')
  await expect(dialog(page).locator('.crew').first().locator('tbody tr')).toHaveText([
    /^Copper Fox\s*Ball 3/,
    /^You\s*Ball 4/,
    /^Nimble Moth\s*$/,
  ])
})

test('the next morning begins with what came of last night, once', async ({ browser }) => {
  const ann = await wire('Copper Fox')
  const crew = await ann.ask<Crew>('crew', { name: 'Copper Boots' })
  const bob = await wire('Dapper Magpie', crew)
  const mine = await planned(3)
  await look(ann, mine)
  await crack(ann, mine)
  const page = await visit(browser, ann)
  await expect(command(page, 'today:copy')).toBeVisible({ timeout: 30000 })
  // Bob comes when Ann has gone, and goes down both of her lines.
  await page.goto('about:blank')
  await look(bob)
  await crack(bob, await planned(4, mine.slice(0, 2), 1))
  // The answers about last night get lost on the way to this paper, which asks as it comes and
  // once more when it is up. The next one asks again.
  let lost = 0,
    cut = true
  await page.route('**/api/league', (route) => {
    const { op, day: on } = route.request().postDataJSON()
    if (!cut || op !== 'table' || on === day()) return route.continue()
    lost++
    return route.abort()
  })
  await again(page, 20 * hour)
  expect(lost).toBeGreaterThan(0)
  await expect(dialog(page)).not.toContainText('Last night')
  cut = false
  await again(page)
  const last = dialog(page).locator('.news').first()
  await expect(last.locator('b')).toHaveText('Last night')
  await expect(last.locator('p')).toHaveText([
    'Dapper Magpie opened it on ball 4, with two balls on your chalk.',
  ])
  await expect(command(page, 'today:look')).toBeVisible()
  await last.getByRole('button').click()
  await expect(page.locator('.chip[aria-pressed="true"]')).toContainText('Dapper Magpie')
  await expect(page.locator('.lockplate')).toContainText('How Dapper Magpie opened it')
  await page.locator('#controls [data-cmd="frame:exit"]').click()
  await expect(dialog(page)).toContainText('Back issue')
  await command(page, 'today:front').click()
  await expect(dialog(page)).not.toContainText('Last night')

  // The vault holds tonight. A friend opens it, and in the morning there is one line for each.
  const held = await planned(0)
  await look(ann, held)
  await crack(ann, held)
  await again(page)
  await expect(dialog(page).locator('.verdict')).toHaveText('The vault held')
  await page.goto('about:blank')
  await look(bob)
  await crack(bob, await planned(2, [], 1))
  await again(page, 24 * hour)
  await expect(last.locator('p')).toHaveText([
    'Dapper Magpie opened it on ball 2.',
    'Yours is still shut, and you can go back for it.',
  ])
  await expect(last.getByRole('button')).toHaveCount(0)
  // The card of the night that follows has its own to tell, and so has every paper after it.
  const { from } = await ann.ask<Daily>('daily', { day: day() })
  await command(page, 'today:look').click()
  await toss(page, (await planned(0, [], 0, plain)).slice(from, from + 2), from)
  await command(page, 'frame:glass').click()
  await play(page, await planned(4, [], 3, plain))
  await expect(dialog(page)).not.toContainText('Last night')
  await again(page)
  await expect(dialog(page)).not.toContainText('Last night')

  // This paper lies open until the morning, and knows the night only as it was in the evening.
  await look(bob)
  await crack(bob, await planned(3, [], 1))
  await wait(24 * hour)
  await expect(last.locator('p')).toHaveText(['Dapper Magpie opened it on ball 3.'], { timeout: 30000 })
  await last.getByRole('button').click()
  await expect(page.locator('.lockplate')).toContainText('How Dapper Magpie opened it')
})

test('a paper left open overnight keeps nothing of last night’s, and tells nobody what is sealed', async ({
  browser,
}) => {
  const ann = await wire('Copper Fox')
  const crew = await ann.ask<Crew>('crew', { name: 'Copper Boots' })
  const bob = await wire('Dapper Magpie', crew)
  await look(ann)
  const page = await visit(browser, ann)
  await expect(command(page, 'today:glass')).toBeVisible({ timeout: 30000 })
  await look(bob)
  await again(page, hour)
  const news = dialog(page).locator('.news')
  await expect(news.locator('b')).toHaveText(['Since you left'])

  // The friend goes in and the player does not, who still can on the day after. By then the
  // league tells everybody how it went, and the paper has promised not to.
  await crack(bob, await planned(3, [], 1))
  await wait(24 * hour)
  await expect(news.locator('b')).toHaveText(['Last night'], { timeout: 30000 })
  await expect(news.locator('p')).toHaveText([
    'Dapper Magpie has been in. How it went stays sealed until you have had your go.',
  ])
  await expect(news.getByRole('button')).toHaveCount(0)
  // They look round tonight in another tab. This paper hears of it, and has nothing to
  // compare tonight's lock with.
  await look(ann)
  await wait(61000)
  await expect(command(page, 'today:glass')).toBeVisible({ timeout: 30000 })
  await expect(dialog(page)).not.toContainText(/since you left|when you left/i)
})

test('whoever picks the chute where a nudged line starts gets a ball of their own there', async ({
  browser,
}) => {
  const ann = await wire('Copper Fox')
  const { seed, rules } = await ask<Daily>('daily', { day: day() })
  const lock = lockOf(seed, rules)
  const line = shots.find((s) => s.nudge && lock.free(0)[shotAt(s)] && lock.gain(0, 0, shotAt(s)))!
  await look(ann, [line])
  const page = await visit(browser, ann)
  await command(page, 'today:glass').click({ timeout: 30000 })
  await command(page, 'today:crack').click()
  // The button stands over it already, to throw the line as it was thrown.
  const chosen = page.locator('.chip[aria-pressed="true"]')
  const go = command(page, 'drop')
  await expect(go).toContainText('on your own chalk')
  await page.keyboard.press(String(line.lane + 1))
  await expect(go).not.toContainText('on your own chalk')
  await expect(chosen).toHaveCount(0)
  // The name brings the line back, and the chute takes it away again.
  await page.locator('.chip', { hasText: 'You' }).first().click()
  await expect(go).toContainText('on your own chalk')
  await expect(chosen).toHaveCount(1)
  await page.keyboard.press(String(line.lane + 1))
  await expect(chosen).toHaveCount(0)
  await page.waitForTimeout(700)
  await go.click()
  await command(page, 'skip').click({ timeout: 10000 })
  await expect(page.locator('.tabs .next b')).toHaveText('2', { timeout: 30000 })
  const { playing } = await ann.ask<Daily>('daily', { day: day() })
  expect(playing!.actions).toEqual([{ type: 'drop', lane: line.lane, rail: line.rail }])
})

/** Sets the sentences beside the board wider until they need so many lines more. Another
 * browser may do that to them, and so may the words of another night. */
const widen = (page: Page, more: number) =>
  page.evaluate((more) => {
    const id = 'wider'
    const style = document.getElementById(id) ?? Object.assign(document.createElement('style'), { id })
    document.head.append(style)
    const lines = () =>
      [...document.querySelectorAll<HTMLElement>('.lockplate p > *, .offer small')]
        .map((el) => Math.round(el.offsetHeight / parseFloat(getComputedStyle(el).lineHeight)))
        .reduce((a, b) => a + b)
    style.textContent = ''
    const were = lines()
    for (let em = 0; lines() < were + more && em < 0.5; em += 0.002)
      style.textContent = `#panel :is(p, small) { letter-spacing: ${em}em }`
    return lines() - were
  }, more)

test('however many names a ball has, the buttons under them stay in a low window', async ({ browser }) => {
  const ann = await wire('Copper Fox')
  const crew = await ann.ask<Crew>('crew', { name: 'Copper Boots' })
  await look(ann)
  // Whoever goes back for a vault reads all that was thrown at it, on every ball.
  const names = ['Dapper Magpie', 'Nimble Moth', 'Quiet Walnut', 'Velvet Magpie', 'Silver Pigeon']
  for (const [k, name] of names.entries()) {
    const friend = await wire(name, crew)
    await look(friend)
    await crack(friend, await planned(4, [], k + 1))
  }
  await crack(ann, await planned(0, [], 3))
  await wait(24 * hour)
  const page = await visit(browser, ann, { viewport: { width: 1366, height: 768 }, hasTouch: false })
  await dialog(page).locator('.shut:not([data-cmd="close"])').first().click({ timeout: 30000 })
  await command(page, 'today:glass').click()
  await expect(command(page, 'today:crack')).toBeVisible({ timeout: 30000 })
  const chips = page.locator('.chip')
  const busy = async () => {
    const all = await page
      .locator('.tabs button')
      .evaluateAll((tabs) => tabs.map((t) => t.querySelectorAll('i').length))
    return all.indexOf(Math.max(...all))
  }
  const full = command(page, 'today:ball:' + (await busy()))
  await full.click()
  expect(await chips.count()).toBeGreaterThan(5)
  for (const height of [860, 768, 700]) {
    await page.setViewportSize({ width: 1366, height })
    for (const id of ['frame:exit', 'today:crack', 'today:later', 'today:odds'])
      await expect(command(page, id)).toBeInViewport({ ratio: 1 })
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThan(2)
  }
  // The names give up what the sentences take, down to one row of them.
  const holds = async (name?: Locator) => {
    for (const [width, height] of [
      [1366, 860],
      [1366, 768],
      [1366, 700],
      [1440, 900],
    ]) {
      await page.setViewportSize({ width, height })
      // Another window alone does not lose it, with nothing printed anew.
      if (name) await expect(name).toBeInViewport({ ratio: 1 })
      for (const more of [0, 1, 2, 3]) {
        expect(await widen(page, more)).toBeGreaterThanOrEqual(more)
        // Other sentences come with another print of the glass.
        await full.click()
        const { over, rim, row, seen } = await page.evaluate(() => {
          const box = (what: string) => document.querySelector(what)!.getBoundingClientRect()
          return {
            over: document.documentElement.scrollHeight - innerHeight,
            rim: innerHeight - box('#panel').bottom,
            row: box('.chips').height,
            seen: ['frame:exit', 'today:crack', 'today:later', 'today:odds'].filter((id) => {
              const { top, bottom } = box(`[data-cmd="${id}"]`)
              return top >= 0 && bottom <= innerHeight
            }),
          }
        })
        expect(over).toBeLessThan(2)
        expect(rim).toBeGreaterThanOrEqual(7)
        expect(row).toBeGreaterThanOrEqual(48)
        expect(seen).toHaveLength(4)
        if (name) await expect(name).toBeInViewport({ ratio: 1 })
      }
    }
    await widen(page, 0)
  }
  await holds()
  await page.setViewportSize({ width: 1366, height: 768 })
  // The last of them is there as well, and stays under the pointer that picks it.
  const last = page.locator('.chip:enabled').last()
  await last.scrollIntoViewIfNeeded()
  const before = await last.boundingBox()
  await last.click()
  await expect(last).toHaveAttribute('aria-pressed', 'true')
  await expect(last).toBeInViewport({ ratio: 1 })
  expect(Math.abs((await last.boundingBox())!.y - before!.y)).toBeLessThan(30)
  // The name that Drop goes by is not lost when the window or the sentences change.
  await holds(last)
  await page.setViewportSize({ width: 1366, height: 768 })
  await command(page, 'today:crack').click()
  await command(page, 'today:hold')
    .click({ timeout: 1500 })
    .catch(() => {})
  await expect(command(page, 'drop')).toBeInViewport({ ratio: 1, timeout: 30000 })
})

test('a card left open hears of a friend, and nothing on it moves', async ({ browser }) => {
  const ann = await wire('Copper Fox')
  const crew = await ann.ask<Crew>('crew', { name: 'Copper Boots' })
  const [bob, cat] = [await wire('Dapper Magpie', crew), await wire('Nimble Moth', crew)]
  await look(ann)
  const page = await visit(browser, ann, { viewport: { width: 390, height: 600 } })
  await page.evaluate(() => {
    const heard: string[] = []
    Object.assign(window, { heard })
    document.addEventListener('pb-sound', (e) => heard.push((e as CustomEvent<string>).detail))
  })
  const heard = () =>
    page.evaluate(() =>
      (window as unknown as { heard: string[] }).heard.splice(0).filter((x) => x !== 'click'),
    )
  let asked = 0
  page.on('request', (r) => (asked += Number(r.url().endsWith('/api/league'))))
  await command(page, 'today:glass').click()
  await play(page, await planned(4, [], 0, plain))
  await expect(dialog(page).locator('.crew .due')).toHaveCount(2)
  const strip = dialog(page).locator('.just')
  await expect(strip).toHaveCount(0)

  // Somewhere down the page, with the drawer shut that a finished night has open.
  const back = dialog(page).locator('summary', { hasText: 'Back issues' })
  await back.click()
  const top = () => back.evaluate((el) => Math.round(el.getBoundingClientRect().top))
  await back.evaluate((el) => el.scrollIntoView({ block: 'center' }))
  const before = await top()
  await heard()
  await look(bob)
  await crack(bob, await planned(3, [], 3))
  await wait(61000)
  await expect(strip.locator('p')).toHaveText([/^Dapper Magpie cracked it on ball 3/])
  await expect(strip.getByRole('button')).toBeInViewport({ ratio: 1 })
  expect(Math.abs((await top()) - before)).toBeLessThan(2)
  await expect(dialog(page).locator('details', { hasText: 'Back issues' })).not.toHaveAttribute('open')
  await expect(dialog(page).locator('.crew .due')).toHaveCount(1)
  expect(await heard()).toEqual(['chalk'])
  // Nothing new is nothing to print, and nothing to hear.
  await wait(61000)
  await page.waitForTimeout(1500)
  expect(await heard()).toEqual([])

  // Nobody asks while nobody looks, and whoever turns to it again is told at once.
  await turn(page, true)
  asked = 0
  await look(cat)
  await crack(cat, await planned(0, [], 4))
  await wait(10 * 61000)
  await page.waitForTimeout(1500)
  expect(asked).toBe(0)
  await turn(page, false)
  await expect(strip.locator('p')).toHaveText([/^Dapper Magpie/, /^Nimble Moth has been in\./])
  await strip.getByRole('button').click()
  await expect(page.locator('.lockplate')).toContainText('What Nimble Moth threw')
})

test('the ticket says that there is news when there is', async ({ browser }) => {
  const ann = await wire('Copper Fox')
  const crew = await ann.ask<Crew>('crew', { name: 'Copper Boots' })
  const bob = await wire('Dapper Magpie', crew)
  await look(ann)
  const page = await visit(browser, ann)
  await page.evaluate(() => localStorage.setItem('pb-intro', '1'))
  await command(page, 'close').click({ timeout: 30000 })
  const ticket = command(page, 'today:open')
  await expect(ticket).toHaveText(/Read the chalk$/)
  await look(bob)
  await turn(page, true)
  await wait(hour)
  await turn(page, false)
  await expect(ticket).toHaveText(/Read the chalk1 new$/)
  // It hears of more while it hangs there, too.
  await crack(bob, await planned(3))
  await wait(5 * 61000)
  await expect(ticket).toHaveText(/Read the chalk2 new$/)
})

test('whoever goes first asks the crew for what the two dark balls may light', async ({ browser }) => {
  const bob = await wire('Dapper Magpie')
  const crew = await bob.ask<Crew>('crew', { name: 'Copper Boots' })
  const ann = await wire('Copper Fox', crew)
  // Both looked round the day before, so Mabel leaves two of tonight's balls to a friend.
  await look(bob)
  await look(ann)
  await wait(24 * hour)
  const { seed, rules } = await ann.ask<Daily>('daily', { day: day() })
  const lock = lockOf(seed, rules)
  const lit = (ball: number, s: Shot) => lock.lights[ball][shotAt(s)] & lock.whole
  const may = (at: number) => plain.filter((s) => lock.free(at)[shotAt(s)])
  // Two balls that light something and leave the rest to be found.
  const one = may(0).find((s) => lit(0, s))!
  const two = may(lock.after(0, 0, shotAt(one))).find((s) => (lit(0, one) | lit(1, s)) !== lock.whole)!

  const page = await visit(browser, ann)
  await command(page, 'today:look').click({ timeout: 30000 })
  await toss(page, [one, two])
  // The card has one thing to say of waiting, and that is what to send.
  const line = dialog(page).locator('#line')
  await expect(line).toHaveText(
    /^Copper Fox has the .+\. Balls 3 and.4 may light the .+\. Who throws them\? \S+$/,
    { timeout: 30000 },
  )
  await expect(dialog(page)).toContainText('Copper Boots can read it now.')
  // The glass opens on the first of the two, and the paper has the same line under the figures.
  await command(page, 'frame:glass').click()
  await expect(page.locator('.tabs [aria-pressed="true"] b')).toHaveText('3')
  await expect(page.locator('.chips')).toContainText('Whoever looks round next gets it.')
  await command(page, 'today:later').click()
  await expect(dialog(page).locator('.seen')).toContainText('with one friend in.')
  await expect(line).toContainText('Who throws them?')
  await expect(dialog(page)).not.toContainText('Mabel')

  // The friend gets those very balls. That is the news, and nothing is dark any more.
  expect(await look(bob)).toBe(2)
  await again(page, hour)
  const news = dialog(page).locator('.news')
  await expect(news).toContainText(/Dapper Magpie was the first to look at balls 3 and.4/)
  await expect(news).not.toContainText('Mabel')
  await expect(line).not.toContainText('Who throws them?')
})

test('a look and a run each leave something to send', async ({ browser }) => {
  const bob = await wire('Dapper Magpie')
  const crew = await bob.ask<Crew>('crew', { name: 'Copper Boots' })
  const ann = await wire('Copper Fox', crew)
  const theirs = await planned(3, [], 0, plain)
  await look(bob, theirs)
  // Two balls, of which the first lights something that these two did not.
  const { seed, rules, from } = await ann.ask<Daily>('daily', { day: day() })
  const lock = lockOf(seed, rules)
  const lit = (ball: number, s: Shot) => lock.lights[ball][shotAt(s)]
  const had = lit(0, theirs[0]) | lit(1, theirs[1])
  const may = (at: number) => plain.filter((s) => lock.free(at)[shotAt(s)])
  const one = may(0).find((s) => lit(from, s) & lock.whole & ~had)!
  const two = [one, may(lock.after(0, from, shotAt(one)))[0]]

  // Whatever else stands in the link that somebody came by is not theirs to send on.
  const page = await visit(browser, ann, {}, '?&nbsp;Free&nbsp;chips#today')
  await command(page, 'today:look').click({ timeout: 30000 })
  await toss(page, two, from)
  const line = dialog(page).locator('#line')
  const link = ' ' + base + '/#today'
  await expect(line).toContainText('Found your ', { timeout: 30000 })
  const asks = (await line.textContent())!
  expect(asks).toMatch(
    /^Found your [\w ]+, Dapper Magpie\. (None of us has shown a way to .+\. )?Copper Fox\. \S+$/,
  )
  expect(asks.endsWith(link)).toBe(true)
  await command(page, 'today:copy').click()
  await expect(command(page, 'today:copy')).toContainText('Copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(asks)

  // The paper still has something to ask for, and no longer what is old news by then.
  await command(page, 'frame:glass').click()
  await command(page, 'today:later').click()
  await expect(line).toHaveText(/(None of us has shown a way to .+\.|Who opens it first\?) \S+$/)
  await expect(line).not.toContainText('Found your')

  // Down a friend's first line, and the rest of the way alone. Whose chalk that was is told to
  // nobody who has yet to go down it.
  await command(page, 'today:glass').click()
  await play(page, await planned(3, [theirs[0]], 5, plain))
  await expect(line).toHaveText(/: cracked on ball 3.*\. Copper Boots\. \S+$/)
  await expect(line).not.toContainText('Dapper Magpie')
  await crack(bob, await planned(4, [], 2))
  await again(page)
  await expect(line).toHaveText(
    /: cracked on ball 3, (.+, )?with (one ball|two balls) on Dapper Magpie’s chalk and (one|two) of my own\. Copper Boots\. \S+$/,
  )
  expect((await line.textContent())!.endsWith(link)).toBe(true)
})
