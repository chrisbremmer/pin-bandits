// The 3.0 prototypes side by side on one cabinet: the front page, Today's Vault, the Job
// and the drop feel. The page comes from the dev server, and behind it stands the league
// that `npm run pb3` runs, on a file of its own.
import { test, expect, type Page } from '@playwright/test'
import { spawn, type ChildProcess } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { breathe } from './support'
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
test.afterAll(async () => {
  server.removeAllListeners('exit')
  // It may be writing its record down, and the folder goes only once it is done with that.
  if (server.exitCode === null && !server.signalCode)
    await new Promise((resolve) => {
      server.once('exit', resolve)
      server.kill()
    })
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
})

interface Seen {
  errors: string[]
  /** What this page asked the league. */
  asked: string[]
}
/** Which two balls a look round gets goes by who has been in, and the stand-ins come in as
 * the minutes pass. `first` is for a test that is about ball 1. */
async function open(
  page: Page,
  address: string,
  motion: 'reduce' | 'no-preference' = 'reduce',
  first = false,
) {
  const seen: Seen = { errors: [], asked: [] }
  page.on('pageerror', (e) => seen.errors.push(e.message))
  await page.route('**/api/league', async (route) => {
    const request = route.request()
    seen.asked.push(request.postDataJSON().op)
    const headers = { ...request.headers(), origin: league }
    try {
      const response = await route.fetch({ url: league + '/api/league', headers })
      const said = first ? await response.json() : {}
      await route.fulfill({ response, ...('from' in said && { json: { ...said, from: 0 } }) })
    } catch {
      /* The last question of a test may never be answered. */
    }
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
  await breathe(page)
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
  await command(page, 'today:look').waitFor({ timeout: 30000 })
  await breathe(page)
  await command(page, 'today:look').click()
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

test('the front page opens Today’s Vault, and is one or two taps away from everywhere in it', async ({
  page,
}) => {
  const { errors } = await open(page, '/#preview')
  // Who the others in that crew are.
  const today = act(page, 'today:open')
  await expect(today).toBeEnabled()
  await expect(today).toContainText('The computer plays the crew.')
  await expect(today.locator('em')).toHaveCount(0)
  await settled(page)
  await today.click()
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

/** What is on the table, as a player reads it. */
const table = (page: Page) =>
  page.evaluate(() => {
    const read = (at: string) =>
      [...document.querySelectorAll(at)].map((e) => e.textContent!.replace(/\s+/g, ' ').trim())
    return {
      address: location.hash,
      name: read('#best'),
      plate: read('#tracker'),
      score: read('#score'),
      balls: read('.tabs button'),
      lit: [...document.querySelectorAll('.lockplate .lit')].map((e) => e.getAttribute('data-id')),
      slips: document.querySelector<HTMLElement>('#board canvas')!.dataset.slips,
      shut: read('#board button:disabled'),
    }
  })

test('a vault of the Job and a run of Today’s Vault each come back as they were', async ({ page }) => {
  test.setTimeout(120000)
  const { errors } = await open(page, '/#preview')
  const to = async (id: string) => {
    if (!(await card(page).isVisible())) await pass(page).click()
    await settled(page)
    await act(page, id).click()
  }
  await to('job:own')
  await settled(page)
  await command(page, 'job:start').click()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 5')
  await ball(page, { lane: 1, rail: 1 })
  await expect(page.locator('#score')).not.toHaveText('0000')
  await page.waitForTimeout(1000)
  const vault = await table(page)
  expect(vault).toMatchObject({ address: '#job', name: [expect.stringMatching(/^Target /)], balls: [] })

  // Half a look round, and a refresh in the middle of it.
  await to('today:open')
  await lookRound(page)
  await ball(page, { lane: 1, rail: 1 })
  await expect(next(page, 2).or(next(page, 4))).toBeVisible()
  const run = await table(page)
  expect(run).toMatchObject({ address: '#today', name: ['Looking round'], score: ['0000'], slips: undefined })
  await page.reload()
  await expect(page.locator('.lockplate')).toBeVisible({ timeout: 30000 })
  expect(await table(page)).toEqual(run)

  // The Job has kept its table through all of that, and keeps it through a refresh of its own.
  await to('job:own')
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 5')
  await expect.poll(() => table(page)).toEqual(vault)
  await page.reload()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 5', { timeout: 30000 })
  // The run that waits as well does not take the table from it.
  await page.waitForTimeout(1500)
  await expect.poll(() => table(page)).toEqual(vault)

  // Today's vault offers its second ball, and gives the table back once it is left.
  await to('today:open')
  await command(page, 'today:resume').waitFor()
  await breathe(page)
  await command(page, 'today:resume').click()
  await expect.poll(() => table(page)).toEqual(run)
  await ball(page, { lane: 3, rail: 1 })
  await command(page, 'today:sign:alone').click()
  await command(page, 'frame:glass').click()
  await expect(page.locator('.offer button')).toHaveCount(2, { timeout: 30000 })
  await settled(page)
  await command(page, 'today:later').click()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 5')
  await expect(command(page, 'today:glass')).toBeVisible()
  await settled(page)
  await dialog(page).locator('[data-cmd="close"]').click()
  await expect.poll(() => table(page)).toEqual(vault)
  expect(errors).toEqual([])
})

/** Out of a run of Today's Vault, past its paper and back to whatever had the table before. */
async function leave(page: Page) {
  await page.locator('nav [data-cmd="frame:exit"]').click()
  await settled(page)
  await dialog(page).locator('[data-cmd="today:home"]').click()
  await expect(page.locator('.lockplate')).toHaveCount(0)
  await settled(page)
}
const chuteOf = (page: Page) =>
  chutes(page).evaluateAll((all) => all.findIndex((b) => b.ariaPressed === 'true'))

test('a heist with a buy-in keeps its table through a refresh, a visit and another tab', async ({
  page,
  context,
}) => {
  test.setTimeout(120000)
  const { errors } = await open(page, '/#preview')
  // Half a look round, which waits from here on.
  await act(page, 'today:open').click()
  await lookRound(page)
  await ball(page, { lane: 0, rail: 1 })
  await leave(page)
  if (await dialog(page).isVisible()) await dialog(page).locator('[data-cmd="close"]').first().click()
  await ball(page, { lane: 2, rail: 1 })
  await ball(page, { lane: 1, rail: 1 })
  const paid = await table(page)
  expect(paid.plate[0]).toContain('Drops left')
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('pb-bank')!).ride)).toBeTruthy()

  // The run that waits says so on its ticket. It does not sit down in front of the chips.
  await page.reload()
  await expect(ticket(page)).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(1500)
  expect(await table(page)).toMatchObject({ address: '', name: paid.name, score: paid.score })
  await expect(page.locator('.lockplate')).toHaveCount(0)

  // Half aimed, and still aimed that way after a visit.
  await settled(page)
  await point(page, { lane: 3, rail: -1 })
  const visit = async () => {
    await ticket(page).click()
    await command(page, 'today:resume').click({ timeout: 30000 })
    await expect(page.locator('.lockplate')).toBeVisible()
    await settled(page)
  }
  await visit()
  await leave(page)
  expect(await table(page)).toMatchObject({ name: paid.name, score: paid.score })
  expect(await chuteOf(page)).toBe(3)
  await expect(command(page, 'left')).toHaveAttribute('aria-pressed', 'true')

  // A ball thrown in another tab is thrown. Coming back does not give it again.
  await visit()
  const other = await context.newPage()
  const second = await open(other, '/')
  await ball(other, { lane: 4, rail: 1 })
  const on = await table(other)
  expect(on.score).not.toEqual(paid.score)
  await page.bringToFront()
  await leave(page)
  expect(await table(page)).toMatchObject({ name: on.name, plate: on.plate, score: on.score })
  await expect(page.locator('#toast')).toContainText('went on in another tab')
  expect([...errors, ...second.errors]).toEqual([])
})

test('the front page says where somebody stands in each', async ({ page }) => {
  test.setTimeout(120000)
  const { errors } = await open(page, '/#preview')
  const last = (id: string) => act(page, id).locator('em')
  await expect(card(page).locator('p').first()).toHaveText(
    'None of this is for chips. Start with tonight’s job.',
  )
  await expect(card(page).locator('.act em')).toHaveCount(0)
  await act(page, 'today:open').click()
  await lookRound(page)
  await ball(page, { lane: 0, rail: 1 })
  await leave(page)
  await pass(page).click()
  await expect(last('today:open')).toHaveText('Back to your look.')
  await expect(card(page).locator('p').first()).toHaveText('None of this is for chips.')
  await settled(page)

  await act(page, 'job:own').click()
  await settled(page)
  await command(page, 'job:start').click()
  await ball(page, { lane: 1, rail: 1 })
  await page.waitForTimeout(800)
  await pass(page).click()
  await settled(page)
  await act(page, 'today:open').click()
  await command(page, 'today:resume').waitFor()
  await breathe(page)
  await command(page, 'today:resume').click()
  await expect(page.locator('.lockplate')).toBeVisible()
  await settled(page)
  await pass(page).click()
  await expect(last('job:own')).toHaveText('It waits at vault 1 of 5.')
  await settled(page)
  await act(page, 'job:own').click()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 5')
  expect(errors).toEqual([])
})

test('a new location parks what waited, and is what Today’s Vault gives the table back to', async ({
  page,
}) => {
  test.setTimeout(120000)
  const { errors } = await open(page, '/#preview')
  await act(page, 'job:own').click()
  await settled(page)
  await command(page, 'job:start').click()
  await ball(page, { lane: 1, rail: 1 })
  await page.waitForTimeout(800)
  await pass(page).click()
  await settled(page)
  await act(page, 'lab').click()
  await settled(page)
  await command(page, 'lab:plain').click()
  await settled(page)
  await command(page, 'places').click()
  await settled(page)
  await dialog(page).locator('[data-cmd="venue:3"]').click()
  await ball(page, { lane: 3, rail: -1 })
  const paid = await table(page)
  await pass(page).click()
  await settled(page)
  await act(page, 'today:open').click()
  await lookRound(page)
  await leave(page)
  expect(await table(page)).toMatchObject({ address: '', name: paid.name, score: paid.score })
  // The job asks for the chips to be played first, like any other.
  await pass(page).click()
  await settled(page)
  await act(page, 'job:own').click()
  await expect(dialog(page)).toContainText('Your buy-in is on the table.')
  expect(errors).toEqual([])
})

test('a line pencilled in in another tab nudges no ball but its own', async ({ page, context }) => {
  test.setTimeout(120000)
  const { errors } = await open(page, '/#today', 'reduce', true)
  await lookRound(page)
  // A nudged ball, so that there is a line with a nudge to pencil in.
  await settled(page)
  await point(page, { lane: 1, rail: 1 })
  await command(page, 'drop').click()
  await expect(canvas(page)).toHaveAttribute('data-nudge', /./, { timeout: 15000 })
  await page.keyboard.press('ArrowLeft')
  await expect(next(page, 2)).toBeVisible({ timeout: 30000 })
  await ball(page, { lane: 3, rail: 1 })
  await command(page, 'today:sign:crew').click()
  await expect(page.locator('.offer button')).toHaveCount(2, { timeout: 30000 })
  await settled(page)
  await command(page, 'today:crack').click()
  await settled(page)
  await point(page, { lane: 4, rail: 1 })

  const other = await context.newPage()
  const second = await open(other, '/#today')
  await command(other, 'today:glass').click({ timeout: 30000 })
  await settled(other)
  await command(other, 'today:crack').click()
  await settled(other)
  await other.locator('.tabs button').first().click()
  const nudged = other.locator('.chip[data-cmd^="today:chalk"]:enabled', { hasText: 'You' }).first()
  await nudged.click()
  // Ball, chute, tilt and nudge, as they are written down.
  const plan = await other.evaluate(() => JSON.parse(localStorage.getItem('pb-vault')!).plan)
  expect(plan.words).toEqual(['0/1/1/-1'])

  // Whichever chute this tab shows now is the ball that falls, and only the pencilled
  // one has the nudge of its line.
  await page.bringToFront()
  await page.waitForTimeout(500)
  const shown = await chuteOf(page)
  await command(page, 'drop').click()
  await page.waitForTimeout(450)
  await page
    .locator('.skip:visible')
    .click({ timeout: 1000 })
    .catch(() => {})
  await settled(page)
  const thrown = await page.evaluate(() => {
    const { runs } = JSON.parse(localStorage.getItem('pb-vault')!)
    return runs.flatMap((r: { actions: object[] }) => r.actions).at(-1)
  })
  expect(thrown).toMatchObject({ lane: shown, rail: 1 })
  expect(thrown.nudge ?? 0).toBe(shown === 1 ? -1 : 0)
  expect([...errors, ...second.errors]).toEqual([])
})

for (const feel of ['save', 'line'])
  test(`Today’s Vault has today’s drop while the drop feel is on “${feel}”`, async ({ page }) => {
    test.setTimeout(120000)
    await page.addInitScript((feel) => {
      localStorage.setItem('pb-preview', 'out')
      localStorage.setItem('pb-feel', feel)
      localStorage.setItem('pb-intro', '1')
    }, feel)
    const { errors } = await open(page, '/#preview')
    // The switch is on, and the Job and the Lab go by it.
    await act(page, 'lab').click()
    await expect(dialog(page).locator('.feel [aria-pressed="true"]')).toHaveAttribute(
      'data-cmd',
      'lab:feel-' + feel,
    )
    await settled(page)
    await dialog(page).locator('[data-cmd="close"]').click()
    await pass(page).click()
    await settled(page)
    await act(page, 'today:open').click()
    await lookRound(page)
    const bare = async () => {
      for (const mark of ['data-aim', 'data-slips']) await expect(canvas(page)).not.toHaveAttribute(mark)
    }
    await bare()
    const { seed, rules } = await daily(page)
    const from = (await next(page, 3).isVisible()) ? 2 : 0

    // Nobody has picked a chute yet, and a tap on the glass will do.
    await expect(page.locator('.pickone')).toHaveText('Five ways down. Tap under a chute to pick it.')
    expect(await glowing(page)).toEqual([0, 1, 3, 4])
    await tap(page, 1)
    await aimed(page, 1)
    await expect(page.locator('#app.choosing, .pickone')).toHaveCount(0)

    // One nudge while the ball falls, and no push from one cup to the next.
    await command(page, 'drop').click()
    await expect(page.locator('.nudges')).toBeVisible()
    await expect(page.locator('.saves')).toHaveCount(0)
    await bare()
    await page.keyboard.press('ArrowLeft')
    await expect(next(page, from + 2)).toBeVisible({ timeout: 30000 })
    // The league has thrown the same ball down the same board, and lit the same symbols.
    const { playing } = await daily(page).then(async (d) => (d.playing ? d : run(page)))
    const actions = playing!.actions as Action[]
    expect(actions).toHaveLength(1)
    const g = actions.reduce(advance, start(seed, undefined, { ...rules, look: from as 0 | 2 }))
    expect(g.physics).toBeUndefined()
    const lit = await page
      .locator('.lockplate .lit')
      .evaluateAll((all) => all.map((e) => Number(e.getAttribute('data-id'))))
    const want = rules.job?.kind === 'picture' ? rules.job.want : []
    expect(lit.sort()).toEqual(want.filter((id) => g.tags.includes(id)).sort())
    expect(errors).toEqual([])
  })
/** The run that this browser keeps, before anybody has signed for it. */
const run = (page: Page) =>
  page.evaluate(() => ({ playing: JSON.parse(localStorage.getItem('pb-vault')!).runs[0] }))

test('nothing points at a chute that is crossed out, and a tap on the glass leaves a pencilled line alone', async ({
  page,
}) => {
  test.setTimeout(120000)
  const { errors } = await open(page, '/#today')
  await sign(page)
  await command(page, 'today:crack').click()
  await settled(page)
  // The first ball by hand, down chute 1.
  await ball(page, { lane: 0, rail: 1 })
  await expect(next(page, 2)).toBeVisible()
  // As in a new tab, where nobody has been told how to pick a chute.
  await page.evaluate(() => sessionStorage.clear())
  await page.reload()
  await expect(next(page, 2)).toBeVisible({ timeout: 30000 })
  await settled(page)
  await expect(chutes(page).nth(0)).toBeDisabled()
  // On some nights there is chalk that helps on ball 2, and Drop is set on it. A tap pencils that
  // in and another rubs it out, and then the ball is for its player to point.
  const on = page.locator('.chip[aria-pressed="true"]')
  for (let i = 0; i < 2 && (await on.count()); i++) await on.click()
  await expect(on).toHaveCount(0)
  const at = await chutes(page).evaluateAll((all) => all.findIndex((b) => b.ariaPressed === 'true'))
  expect(at).toBeGreaterThan(0)
  await expect(page.locator('.pickone')).toHaveText('Four ways down. Tap under a chute to pick it.')
  expect(await glowing(page)).toEqual([1, 2, 3, 4].filter((lane) => lane !== at))
  await tap(page, 0)
  await page.keyboard.press('1')
  await aimed(page, at)
  await expect(command(page, 'drop')).not.toContainText('chute')

  // A line is pencilled in for ball 2, and one for a ball after it.
  const lines = page.locator('.chip[data-cmd^="today:chalk"]:enabled'),
    tabs = page.locator('.tabs button')
  let pencilled = 0
  for (const later of [3, 1, 2]) {
    await tabs.nth(later).click()
    if (!(await lines.count())) continue
    await lines.first().click()
    pencilled = await page.locator('.tabs .pencil').count()
    if (pencilled) break
  }
  expect(pencilled).toBeGreaterThan(0)
  await tabs.nth(1).click()
  await expect(command(page, 'drop')).toBeVisible()
  await expect(page.locator('#app.choosing, .pickone')).toHaveCount(0)
  expect(await glowing(page)).toEqual([])
  const plan = () =>
    page.evaluate(() => [
      JSON.parse(localStorage.getItem('pb-vault')!).plan,
      [...document.querySelectorAll('#board button')].map((b) => b.ariaPressed),
    ])
  const before = await plan()
  for (const lane of [1, 2, 3, 4]) await tap(page, lane)
  expect(await plan()).toEqual(before)
  await expect(page.locator('.tabs .pencil')).toHaveCount(pencilled)
  expect(errors).toEqual([])
})

interface Heard {
  cues: string[]
  said: string[]
  banners: number
}
/** Every sound the game asks for, every word out of the raccoon and every win banner, from here on. */
const listen = (page: Page) =>
  page.evaluate(async () => {
    const path = '/src/sound.ts',
      { sound } = (await import(path)) as typeof import('../src/sound'),
      heard: Heard = { cues: [], said: [], banners: 0 },
      play = sound.play.bind(sound)
    Object.assign(window, { heard })
    sound.play = (name, options) => {
      heard.cues.push(name)
      play(name, options)
    }
    new MutationObserver((changes) => {
      for (const node of changes.flatMap((c) => [...c.addedNodes]) as Element[]) {
        if (node.classList?.contains('flair')) heard.banners++
        if (node.classList?.contains('bandit-say')) heard.said.push(node.textContent!.trim())
      }
    }).observe(document, { childList: true, subtree: true })
  })
/** Only what cheers: the note of a symbol that lights does not. */
const cheers = async (page: Page) => {
  const { cues, said, banners } = await page.evaluate(() => (window as unknown as { heard: Heard }).heard)
  return { cues: cues.filter((cue) => ['win', 'fanfare', 'coin'].includes(cue)), said, banners }
}
const silence = { cues: [], said: [], banners: 0 }

test('nothing cheers in Today’s Vault before the lock opens, and nothing at all if it holds', async ({
  browser,
}) => {
  test.setTimeout(180000)
  for (const opens of [false, true]) {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    const { errors } = await open(page, '/#today')
    await sign(page)
    const tonight = await daily(page)
    const balls = opens ? (planned(tonight, 4) ?? planned(tonight, 3))! : planned(tonight, 0)!
    await listen(page)
    await command(page, 'today:crack').click()
    for (const [i, shot] of balls.slice(0, -1).entries()) {
      await ball(page, shot)
      await expect(next(page, i + 2)).toBeVisible({ timeout: 30000 })
      expect(await cheers(page)).toEqual(silence)
    }
    await ball(page, balls.at(-1)!)
    await expect(dialog(page).locator('.verdict')).toHaveText(
      opens ? 'Cracked on ball ' + balls.length : 'The vault held',
      { timeout: 30000 },
    )
    if (opens) expect((await cheers(page)).cues).toEqual(['fanfare'])
    else {
      await page.waitForTimeout(1500)
      expect(await cheers(page)).toEqual(silence)
    }
    expect(errors).toEqual([])
    await page.close()
  }
})

test('Skip is deaf for as long as a double tap takes, on a ball of Today’s Vault too', async ({ page }) => {
  await open(page, '/#today', 'no-preference')
  await lookRound(page)
  await command(page, 'drop').click()
  const skip = page.locator('.skip:visible')
  // As the second half of a double tap, and then as somebody who has seen enough.
  await skip.click()
  await expect(flying(page)).toBeVisible()
  await page.waitForTimeout(450)
  await expect(flying(page)).toBeVisible()
  await skip.click()
  await expect(next(page, 2).or(next(page, 4))).toBeVisible({ timeout: 2500 })
})
