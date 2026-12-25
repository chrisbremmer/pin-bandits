import { readFileSync } from 'node:fs'
import { test, expect, type Browser, type Page } from '@playwright/test'
import { initPhysics } from '../src/physics'
import { advance, start, type Game } from '../src/rules'
import { allows } from '../src/games/twist'
import * as job from '../src/job'
import * as night from '../src/night'
import * as tin from '../src/tin'
import { reader } from '../worker/shots'

const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
const today = '2026-12-25',
  tomorrow = '2026-12-26'
const n = (x: number) => x.toLocaleString('en-US')

test.beforeAll(() => initPhysics())

const dialog = (page: Page) => page.locator('dialog[open]')
const command = (page: Page, id: string) => page.locator(`[data-cmd="${id}"]`)
const plate = (page: Page) => page.locator('#tracker .jobplate b')
const settled = (page: Page) =>
  expect(page.locator('dialog[open] > [inert], #controls[inert]')).toHaveCount(0)
async function tap(page: Page, id: string) {
  await settled(page)
  await dialog(page).locator(`[data-cmd="${id}"]`).click()
}
const record = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('pb-job') ?? '{}'))

/** A player of their own: another browser, another device, the same evening. */
async function player(
  browser: Browser,
  { desk = {}, day = today, size = { width: 390, height: 844 }, shares = false } = {},
) {
  const context = await browser.newContext({
    viewport: size,
    reducedMotion: 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
  })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.clock.setFixedTime(new Date(day + 'T20:00:00'))
  await page.addInitScript(
    ([raw, shares]) => {
      if (!localStorage.getItem('pb-job')) localStorage.setItem('pb-job', raw as string)
      const sent: ShareData[] = []
      Object.assign(window, { sent })
      Object.defineProperty(navigator, 'share', {
        value: shares ? async (what: ShareData) => void sent.push(what) : undefined,
      })
    },
    [JSON.stringify(desk), shares] as const,
  )
  return { page, errors, context }
}
const sent = (page: Page) => page.evaluate(() => (window as unknown as { sent: ShareData[] }).sent)
const visit = async (page: Page, to = '/#job') => {
  await page.goto(to)
  await expect(page.locator('dialog[open] h2, .jobplate').first()).toBeVisible({ timeout: 30000 })
}

/** The best ball a vault allows, nudged or not. */
const best = (g: Game) =>
  [0, 1, 2, 3, 4]
    .flatMap((lane) => [-1, 1].flatMap((rail) => [0, -1, 1].map((nudge) => ({ lane, rail, nudge }))))
    .filter(({ lane, nudge }) => allows(g, lane, nudge))
    .map((ball) => advance(g, { type: 'drop', ...ball }))
    .reduce((a, b) => (job.sure(b) > job.sure(a) ? b : a))
/** A night on its last vault, whose wage is on the table already: one press from the front page.
 * Where the best four balls fall short, another gadget is tried, and then an alarm. */
function nearly(day: string) {
  const from = (s: job.Sheet): job.Sheet | undefined => {
    if (s.state === 'off') return
    if (s.state === 'offer') {
      for (const id of job.offer(s)) {
        const end = from(job.pick(s, id))
        if (end) return end
      }
      return
    }
    const v = job.vault(s, cased)
    let g = start(v.seed, undefined, v.twist)
    while (g.phase === 'setup' && job.sure(g) < v.target) g = best(g)
    const there = job.settle(s, g, cased)
    if (job.sure(g) < v.target) return from(job.quit(there, cased))
    return s.stop === job.stopsOn(s.tier) - 1 ? there : from(job.go(there, cased))
  }
  const end = from(job.open(night.seed(day), job.tonight))
  if (!end) throw Error('This night needs a better player: ' + day)
  return end
}
const inHand = (s: job.Sheet, day?: string, crew = day ? night.crew(day) : tin.next(tin.blank(), 5)) => ({
  ...(day && { night: day }),
  sheet: s,
  told: false,
  crew,
  also: s.log.map(() => []),
  jobs: 1,
  tier: s.tier,
  books: tin.sign(tin.blank(), crew),
  cleared: [0, 0, 0, 0],
  best: [null, null, null, null],
  met: [],
})
/** One ball, and then the vault is called off. It costs an alarm, as falling short would. */
async function callOff(page: Page) {
  await settled(page)
  await command(page, 'drop').click()
  await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
  await settled(page)
  await command(page, 'job:sheet').first().click()
  await settled(page)
  await dialog(page).locator('summary', { hasText: 'off' }).click()
  await tap(page, 'job:quit')
}

test('a night is played, sent, opened on another device, played there, and the two stand side by side', async ({
  browser,
}) => {
  test.setTimeout(150000)
  const whole = job.go(nearly(today), cased)

  // One of them is a press away from the front page.
  const a = await player(browser, {
    desk: inHand(nearly(today), today),
    size: { width: 1366, height: 768 },
    shares: true,
  })
  await visit(a.page)
  await expect(plate(a.page)).toHaveText('The last vault')
  await command(a.page, 'job:go').first().click()
  await expect(dialog(a.page).locator('.press')).toContainText('25 December')
  await expect(dialog(a.page).locator('.beside')).toHaveCount(0)

  // What goes out is one line and a link, under a name that was there to be read beforehand.
  const said = await command(a.page, 'job:send').locator('small').innerText()
  const name = said.replace('signed ', '')
  await tap(a.page, 'job:send')
  await expect.poll(async () => (await sent(a.page)).length).toBe(1)
  const [{ text, url }] = await sent(a.page)
  expect(text).toBe(night.line({ day: today, sheet: whole }, true))
  expect(text).toContain('Tonight’s job, 25 December: all three paid, ' + n(job.take(whole)))
  const link = new URL(url!)
  expect(link.hash).toBe(night.pack({ day: today, name, sheet: whole }))
  expect(link.hash.length).toBeLessThan(200)

  // The other opens it. The same three vaults wait, and how they were done is not said.
  const b = await player(browser)
  await visit(b.page, '/' + link.hash)
  const card = dialog(b.page)
  await expect(card.locator('.letter p')).toHaveText(
    `${name} has done this job: all three paid, ${n(job.take(whole))}.`,
  )
  await expect(card.locator('.letter')).toContainText('sealed until your own go is over')
  await expect(card.locator('.owed b')).toHaveText(night.crew(today))
  expect(new URL(b.page.url()).hash).toBe('#job')
  await expect(card.locator('.scale').first()).toBeHidden()
  await tap(b.page, 'job:start')
  const s = (await record(b.page)).sheet
  expect([s.seed, s.tier]).toEqual([whole.seed, job.tonight])
  for (let i = 0; i < 3; i++) await callOff(b.page)

  const rows = card.locator('.beside tbody')
  await expect(rows).toHaveCount(2)
  await expect(rows.first()).toContainText('You')
  await expect(rows.last().locator('th')).toHaveText(name)
  await expect(rows.last().locator('td').nth(3)).toHaveText(n(job.take(whole)))
  await expect(card.locator('.beside > p')).toHaveText(`${name} paid all three, and you paid nobody yet.`)

  // Back it goes, over the clipboard this time, and there it shows at once.
  await tap(b.page, 'job:send')
  await expect(command(b.page, 'job:send')).toContainText('copied')
  const answer = await b.page.evaluate(() => navigator.clipboard.readText())
  expect(answer).toMatch(/^Tonight’s job, 25 December: three alarms before anybody was paid\. The same/)
  await a.page.evaluate((hash) => (location.hash = hash), new URL(answer.split(' ').at(-1)!).hash)
  await expect(dialog(a.page).locator('.beside tbody')).toHaveCount(2)
  await expect(dialog(a.page).locator('.beside > p')).toContainText('You paid all three')
  expect(new URL(a.page.url()).hash).toBe('#job')

  // The go that counts has been. A practice changes neither it nor the books.
  const { books, nights } = await record(b.page)
  await tap(b.page, 'job:again')
  await expect(b.page.locator('#best')).toContainText('practice')
  await command(b.page, 'drop').click()
  await expect(b.page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
  await settled(b.page)
  await command(b.page, 'job:sheet').first().click()
  await expect(dialog(b.page).locator('.practice')).toBeVisible()
  await tap(b.page, 'job:home')
  await expect(dialog(b.page)).toHaveCount(0)
  const after = await record(b.page)
  expect([after.books, after.nights, after.practice]).toEqual([books, nights, undefined])
  expect([a.errors, b.errors]).toEqual([[], []])
  await a.context.close()
  await b.context.close()
})

test('a job in hand from before is kept, and a night can be put down and picked up on another day', async ({
  browser,
}) => {
  // Two vaults into a job of their own, as the desk wrote one down before there were nights.
  let own = job.open(2026, 1)
  for (let i = 0; i < 2; i++) {
    const v = job.vault(own, cased)
    own = job.settle(own, { ...start(v.seed, undefined, v.twist), phase: 'done', setup: v.target }, cased)
    own = job.pick(own, job.offer(own)[0])
  }
  const before = {
    ...inHand(own),
    best: [null, { take: 9000, alarms: 1 }, null, null],
    cleared: [0, 1, 0, 0],
  }
  const { page, errors, context } = await player(browser, { desk: before })
  await visit(page)
  await expect(plate(page)).toHaveText('Vault 3 of 5')
  // The house rule of that vault is news, and is written down as met. Nothing else has changed.
  const { met: _, ...rest } = before
  expect(await record(page)).toMatchObject(rest)

  // A refresh comes back to it. The front door is tonight's, and their own waits beside it.
  await page.reload()
  await expect(plate(page)).toHaveText('Vault 3 of 5')
  await command(page, 'job:sheet').first().click()
  await tap(page, 'job:turn:' + today)
  await expect(dialog(page).locator('.wire header')).toContainText('Tonight, 25 December')
  await expect(dialog(page).locator('[data-cmd="job:turn:own"]')).toContainText('Vault 3 of 5')
  await tap(page, 'job:start')
  await expect(plate(page)).toHaveText('Vault 1 of 3')
  await command(page, 'drop').click()
  await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
  const ball = (await record(page)).sheet.inputs

  // The next evening has a job of its own, and what was begun the night before is still there.
  await page.clock.setFixedTime(new Date(tomorrow + 'T20:00:00'))
  await command(page, 'job:sheet').first().click()
  await tap(page, 'job:turn:' + tomorrow)
  await expect(dialog(page).locator('.owed b')).toHaveText(night.crew(tomorrow))
  await tap(page, 'job:turn:' + today)
  await expect(plate(page)).toHaveText('Vault 1 of 3')
  expect(await record(page)).toMatchObject({ night: today, sheet: { inputs: ball } })
  await command(page, 'job:sheet').first().click()
  await expect(dialog(page)).toContainText('The night of 25 December')
  await tap(page, 'job:turn:own')
  await expect(plate(page)).toHaveText('Vault 3 of 5')
  const { sheet, best, cleared } = await record(page)
  expect({ sheet, best, cleared }).toEqual({
    sheet: before.sheet,
    best: before.best,
    cleared: before.cleared,
  })
  expect(errors).toEqual([])
  await context.close()
})

test('a link that is not whole says so in a sentence, and one of another night opens that night', async ({
  browser,
}) => {
  const other = '2026-12-23',
    link = night.pack({ day: other, name: 'Smoky Pigeon', sheet: job.go(nearly(other), cased) })
  const { page, errors, context } = await player(browser)
  await visit(page, '/' + link.slice(0, 40) + link.slice(41))
  await expect(dialog(page).locator('.refused')).toHaveText(night.broken)
  await expect(dialog(page).locator('.wire header')).toContainText('Tonight, 25 December')
  await expect(dialog(page).locator('.letter')).toHaveCount(0)

  await page.evaluate((hash) => (location.hash = hash), link.replace(job.edition, 'pb3-job1'))
  await expect(dialog(page).locator('.refused')).toHaveText(night.foreign)

  // As some mail programs write it.
  expect(link).toContain('!')
  await page.evaluate((hash) => (location.hash = hash), link.replaceAll('!', '%21'))
  await expect(dialog(page).locator('.wire header')).toContainText('The night of 23 December')
  await expect(dialog(page).locator('.letter')).toContainText('Smoky Pigeon has done this job')
  await expect(dialog(page).locator('.refused')).toHaveCount(0)
  await expect(command(page, 'job:start')).toHaveText('The job of 23 December')
  // On to tonight's. A card that is still up at midnight turns with the day.
  await tap(page, 'job:turn:' + today)
  await expect(dialog(page).locator('.wire header')).toContainText('Tonight, 25 December')
  await page.clock.setFixedTime(new Date(tomorrow + 'T00:00:05'))
  await expect(dialog(page).locator('.wire header')).toContainText('Tonight, 26 December')
  await expect(dialog(page).locator('.owed b')).toHaveText(night.crew(tomorrow))
  expect(errors).toEqual([])
  await context.close()
})
