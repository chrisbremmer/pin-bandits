import { readFileSync } from 'node:fs'
import { test, expect, type Browser, type Page } from '@playwright/test'
import { initPhysics } from '../src/physics'
import { advance, start, type Game } from '../src/rules'
import { allows, missing, openDoors } from '../src/games/twist'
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
  {
    desk = {},
    day = today,
    size = { width: 390, height: 844 },
    shares = false,
    fresh = false,
    moves = false,
  } = {},
) {
  const context = await browser.newContext({
    viewport: size,
    reducedMotion: moves ? 'no-preference' : 'reduce',
    permissions: ['clipboard-read', 'clipboard-write'],
    ...(fresh && { storageState: { cookies: [], origins: [] } }),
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
/** A go that is over at the vault after these: one ball a deal there, and it is called off. */
function lost(day: string, paid: number) {
  const { inputs } = nearly(day)
  let at = 0
  for (let k = 0; k < paid; at++) if (inputs[at].type === 'gadget') k++
  let s = job.replay(night.seed(day), job.tonight, inputs.slice(0, at), cased)
  while (s.state === 'vault') {
    const v = job.vault(s, cased),
      g = start(v.seed, undefined, v.twist),
      lane = [0, 1, 2, 3, 4].find((lane) => allows(g, lane, 0))!
    s = job.quit(job.act(s, [{ type: 'drop', lane, rail: 1 }], cased), cased)
  }
  return s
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
  const page1 = dialog(a.page).locator('.press')
  await expect(page1).toContainText('25 December')
  await expect(page1.locator('.names b')).toHaveText(night.crew(today))
  await expect(page1.locator('.names .stamp')).toHaveText(['Paid', 'Paid', 'Paid'])
  await expect(page1.locator('.morrow')).toHaveText('Tomorrow. ' + night.special(tomorrow))
  await expect(page1.locator('.reply')).toHaveCount(0)

  // What goes out is one line and a link, under a name that was there to be read beforehand.
  const said = await command(a.page, 'job:send').locator('small').innerText()
  const name = said.replace('you are ', '')
  await tap(a.page, 'job:send')
  await expect.poll(async () => (await sent(a.page)).length).toBe(1)
  const [{ text, url }] = await sent(a.page)
  expect(text).toBe(night.line({ day: today, name, sheet: whole }, true, cased))
  expect(text).toContain('Pin Bandits tonight')
  expect(text).toContain(n(job.take(whole)) + ' points')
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

  // The envelope is open, and stands on the first screen: one sentence on the two of them, and how they stand.
  const mine = (await record(b.page)).sheet,
    reply = card.locator('.reply')
  await expect(reply).toBeInViewport({ ratio: 1 })
  await expect(reply.locator('b')).toHaveText(name)
  await expect(reply.locator('p')).toHaveText(night.between(mine, { name, sheet: whole }, cased))
  await expect(reply.locator('small')).toHaveText(`One night: you 0, ${name} 1.`)
  // A vault that stayed shut says how much was missing, each time it was dealt.
  const [first, ...others] = await card.locator('.names li').allInnerTexts()
  for (const { short } of night.stuck(mine)) expect(first).toContain(n(short))
  for (const other of others) expect(other).toContain('Nobody got there')
  const rows = card.locator('.beside tbody')
  await expect(rows).toHaveCount(2)
  await expect(rows.first().locator('th')).toHaveText(name)
  await expect(rows.last().locator('th')).toHaveText('You')

  // Back it goes, over the clipboard this time, and there it shows at once.
  const other = (await command(b.page, 'job:send').locator('small').innerText()).replace('you are ', '')
  await tap(b.page, 'job:send')
  await expect(command(b.page, 'job:send')).toContainText('copied')
  const answer = await b.page.evaluate(() => navigator.clipboard.readText())
  expect(answer.startsWith(night.line({ day: today, name: other, sheet: mine }, true, cased) + ' ')).toBe(
    true,
  )
  await a.page.evaluate((hash) => (location.hash = hash), new URL(answer.split(' ').at(-1)!).hash)
  await expect(page1.locator('.reply small')).toHaveText(/^One night: you 1, \w+ \w+ 0\.$/)
  await expect(page1.locator('.beside tbody')).toHaveCount(2)
  expect(new URL(a.page.url()).hash).toBe('#job')

  // The go that counts has been. A practice changes neither it nor the books.
  const { books, nights } = await record(b.page)
  await tap(b.page, 'job:again:0')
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

  await page.evaluate((hash) => (location.hash = hash), link)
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

/** A night somebody has finished, the way the desk files it. */
const filed = (day: string, sheet = job.go(nearly(day), cased), more = {}) => ({
  link: night.pack({ day, name: 'Copper Fox', sheet }),
  also: [],
  ...more,
})

test('a letter stays open when its night is over, and other nights are found again from the card', async ({
  browser,
}) => {
  const [before, last] = ['2026-12-23', '2026-12-24'],
    from = (day: string) => night.pack({ day, name: 'Smoky Pigeon', sheet: job.go(nearly(day), cased) })
  const { page, errors, context } = await player(browser, {
    desk: {
      jobs: 1,
      nights: { gone: { [last]: filed(last, undefined, { tin: 1234 }) }, mail: { [before]: [from(before)] } },
    },
  })
  await visit(page, '/' + new URL(from(today), 'http://x').hash)
  const card = dialog(page),
    others = card.locator('.past button')
  await expect(card.locator('.wire header')).toContainText('Tonight, 25 December')
  await expect(card.locator('.once')).toHaveText('The same job for everybody tonight. One go counts.')
  await expect(others).toHaveText(['24 Decemberdone', '23 Decembera letter'])

  // The night turns over the open letter. It stays, and only its night has another name.
  await page.clock.setFixedTime(new Date(tomorrow + 'T00:00:05'))
  await expect(card.locator('.wire header')).toContainText('The night of 25 December')
  await expect(card.locator('.letter')).toContainText('Smoky Pigeon has done this job')
  await expect(card.locator('.once')).toHaveText('The same job for everybody that night. One go counts.')
  await page.reload()
  await expect(card.locator('.letter')).toContainText('Smoky Pigeon', { timeout: 30000 })

  // On to tonight's, and from there back to a letter, and to the page of a night that is done.
  await tap(page, 'job:turn:' + tomorrow)
  await expect(others).toHaveText(['25 Decembera letter', '24 Decemberdone', '23 Decembera letter'])
  await tap(page, 'job:turn:' + before)
  await expect(card.locator('.wire header')).toContainText('The night of 23 December')
  await expect(card.locator('.letter')).toContainText('Smoky Pigeon has done this job')
  await tap(page, 'job:turn:' + last)
  await expect(card.locator('.press header')).toContainText('24 December')
  // It has the figures of its own night, whatever the tin has come to since.
  await expect(card.locator('.press')).toContainText('The tin holds 1,234 of 2,000.')
  expect(errors).toEqual([])
  await context.close()
})

test('whoever has been paid comes back for the next week, and nobody is promised a sheet they are not on', async ({
  browser,
}) => {
  const crew = night.crew(tomorrow),
    [one, two] = crew,
    // The tin has paid the first of them, and the second has waited since a vault that held.
    books = tin.sign({ ...tin.blank(), turns: { [one]: 1 }, paid: { [one]: 1 } }, [two])
  const { page, errors, context } = await player(browser, {
    desk: { jobs: 1, books, nights: { gone: { [today]: filed(today, lost(today, 1)) } } },
    day: tomorrow,
  })
  await visit(page)
  const owed = dialog(page).locator('.owed em'),
    [a, b, c] = job.tour(night.seed(tomorrow), job.tonight).map((to) => n(to.target))
  await expect(owed).toHaveText([`is owed another ${a}`, `is still owed ${b}`, `is owed ${c}`])
  await expect(dialog(page).locator('.weeks')).toHaveText(
    'Everybody is owed for many weeks. Whoever has been paid is owed the next one.',
  )
  // Two of last night's are still owed, and tonight's sheet has three others.
  await tap(page, 'job:turn:' + today)
  await expect(dialog(page).locator('.press')).toContainText(night.crew(today)[1])
  await expect(dialog(page).locator('.press')).not.toContainText('next sheet')
  expect(errors).toEqual([])
  await context.close()
})

test('the last vault that held gets a page, and is practised as it was dealt', async ({ browser }) => {
  const sheet = lost(today, 2),
    [last] = night.crew(today).slice(-1)
  const { page, errors, context } = await player(browser, {
    desk: { ...inHand(sheet, today), told: true, nights: { gone: { [today]: filed(today, sheet) } } },
  })
  await visit(page)
  const card = dialog(page)
  await expect(card.locator('.press h2')).toHaveText('Two paid before the bells')
  await expect(card.locator('.press .deck')).toContainText('That last door can be learned.')
  await expect(card.locator('.names .held')).toContainText(last)
  await expect(card.locator('.names .held')).toContainText(n(night.stuck(sheet).at(-1)!.short))
  // The other ways on stand under the row that stays in reach, and never behind it.
  await settled(page)
  for (const way of await card.locator('.way').all()) {
    await way.scrollIntoViewIfNeeded()
    const free = await way.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(x + width / 2, y + height / 2))
    })
    expect(free).toBe(true)
  }

  const kept = await record(page)
  await tap(page, 'job:again:2')
  await expect(plate(page)).toHaveText('The last vault')
  const hand = await record(page)
  expect(hand.practice).toBe(true)
  // The board of the go that counts, with the kit it had by then.
  const dealt = sheet.log.findIndex((e) => e.stop === 2)
  expect(hand.sheet).toMatchObject({ stop: 2, attempt: 0, kit: sheet.kit, log: sheet.log.slice(0, dealt) })
  for (let i = hand.sheet.alarms; i < job.alarms; i++) await callOff(page)
  await expect(card.locator('.practice')).toBeVisible()
  await expect(card.locator('.reply, .morrow')).toHaveCount(0)
  await tap(page, 'job:again')
  await expect(plate(page)).toHaveText('The last vault')
  await command(page, 'job:sheet').first().click()
  await tap(page, 'job:turn:' + today)
  await expect(card.locator('.press h2')).toHaveText('Two paid before the bells')
  const { nights, books } = await record(page)
  expect([nights.gone, books]).toEqual([kept.nights.gone, kept.books])
  expect(errors).toEqual([])
  await context.close()
})

test('friends stand in the order of how it went, and the next night begins with the last one', async ({
  browser,
}) => {
  const last = '2026-12-24',
    whole = job.go(nearly(today), cased),
    goes = [
      { name: 'Quiet Magpie', sheet: lost(today, 1) },
      { name: 'Smoky Moth', sheet: lost(today, 0) },
      { name: 'Dapper Fox', sheet: whole },
      { name: 'Rusty Otter', sheet: lost(today, 1) },
      { name: 'Lucky Teacup', sheet: lost(today, 0) },
      { name: 'Velvet Hatpin', sheet: whole },
    ],
    mail = goes.map((go) => night.pack({ day: today, ...go })),
    mine = lost(today, 2)
  const { page, errors, context } = await player(browser, {
    desk: {
      ...inHand(mine, today),
      told: true,
      nights: {
        gone: { [today]: filed(today, mine), [last]: filed(last) },
        mail: {
          [today]: mail,
          [last]: [night.pack({ day: last, name: 'Quiet Magpie', sheet: lost(last, 1) })],
        },
      },
    },
  })
  await visit(page)
  const card = dialog(page),
    table = card.locator('.reply tbody tr')
  const order = night.ranked([{ name: 'You', sheet: mine }, ...goes], cased).map((go) => go.name)
  expect(order.indexOf('You')).toBe(2)
  await expect(table.locator('th')).toHaveText(order.slice(0, 5).map((name, i) => `${i + 1} ${name}`))
  await expect(card.locator('.reply .me th')).toHaveText('3 You')
  // The rest is behind one tap.
  await expect(card.locator('.beside')).toBeHidden()
  await card.locator('.rest summary').click()
  await expect(card.locator('.beside tbody')).toHaveCount(7)
  await expect(card.locator('.beside p').first()).toContainText('Two nights: you 2, Quiet Magpie 0.')

  await page.clock.setFixedTime(new Date(tomorrow + 'T20:00:00'))
  await page.reload()
  await expect(card.locator('.since')).toHaveText(
    `Last night${order[0]} did best, then ${order[1]} and you.`,
    { timeout: 30000 },
  )
  await expect(card.locator('.wire .strip')).toHaveText('Tonight ' + night.special(tomorrow))
  expect(errors).toEqual([])
  await context.close()
})

test('one name for everything a player signs, and another for one tap until a line has gone out', async ({
  browser,
}) => {
  const { page, errors, context } = await player(browser, {
    desk: {
      ...inHand(lost(today, 1), today),
      told: true,
      nights: { gone: { [today]: filed(today, lost(today, 1)) } },
    },
  })
  await visit(page)
  const name = async () =>
    (await dialog(page).locator('.sendoff small').innerText()).replace(/^(you are|signed) /, '')
  const was = await name(),
    seen = new Set([was])
  for (let i = 0; i < 4; i++) {
    await tap(page, 'job:reroll')
    seen.add(await name())
  }
  expect(seen.size).toBeGreaterThan(1)
  const kept = await name()
  await page.reload()
  await expect.poll(name).toBe(kept)
  await tap(page, 'job:send')
  await expect(command(page, 'job:send')).toContainText('copied')
  await expect(command(page, 'job:reroll')).toHaveCount(0)
  await page.reload()
  await expect.poll(name).toBe(kept)
  await expect(command(page, 'job:reroll')).toHaveCount(0)
  // The league signs with the same one, and has the last word on it.
  await page.evaluate(() =>
    localStorage.setItem(
      'pb-league',
      JSON.stringify({ id: 1, token: 'a'.repeat(64), name: 'Dusty Lantern' }),
    ),
  )
  await page.reload()
  await expect.poll(name).toBe('Dusty Lantern')
  expect(errors).toEqual([])
  await context.close()
})

test('whoever comes back by the plain address to a night half way is led to it first', async ({
  browser,
}) => {
  const half = job.replay(night.seed(today), job.tonight, nearly(today).inputs.slice(0, 2), cased)
  // Somebody who has never seen the main game, and its card about chips.
  const { page, errors, context } = await player(browser, { desk: inHand(half, today), fresh: true })
  await page.goto('/')
  const card = dialog(page)
  await expect(card.locator('h2')).toHaveText('Tonight’s job waits', { timeout: 30000 })
  await expect(card).toContainText('Vault 1 of 3, for ' + night.crew(today)[0])
  await card.locator('.red').click()
  await expect(plate(page)).toHaveText('Vault 1 of 3')
  expect((await record(page)).sheet.inputs).toEqual(half.inputs)
  // The main game is one tap from the same card, and explains itself there.
  await page.goto('/')
  await card.locator('[data-cmd="close"]').click()
  await expect(card.locator('.intro')).toBeVisible()
  // On the next evening tonight's is on that card as well.
  await page.clock.setFixedTime(new Date(tomorrow + 'T20:00:00'))
  await page.goto('/')
  await expect(card.locator('h2')).toHaveText('The job of 25 December waits', { timeout: 30000 })
  await card.locator('[data-cmd="job:tonight"]').click()
  await expect(card.locator('.wire header')).toContainText('Tonight, 26 December')
  // Days later nobody has to say no to it once more. It waits on the card of tonight's.
  await page.clock.setFixedTime(new Date('2026-12-28T20:00:00'))
  await page.goto('/')
  await expect(card.locator('.wire header')).toContainText('Tonight, 28 December', { timeout: 30000 })
  await expect(card.locator('.ways')).toContainText('The job of 25 DecemberVault 1 of 3')
  expect(errors).toEqual([])
  await context.close()
})

test('a throw that pays and still leaves a vault short throws no gold', async ({ browser }) => {
  test.setTimeout(90000)
  const s = job.open(night.seed(today), job.tonight),
    v = job.vault(s, cased),
    lanes = [0, 1, 2, 3, 4]
  // Four balls that leave the Getaway alone, where a wide throw is not enough.
  const at = lanes
    .flatMap((a) => lanes.flatMap((b) => lanes.flatMap((c) => lanes.map((d) => [a, b, c, d]))))
    .map((all) => all.map((lane) => ({ type: 'drop' as const, lane, rail: 1 })))
    .find((balls) => {
      let g = start(v.seed, undefined, v.twist)
      for (const ball of balls) {
        if (!allows(g, ball.lane, 0)) return false
        g = advance(g, ball)
      }
      if (openDoors(g).length !== 1 || !missing(g)) return false
      const thrown = advance(advance(g, { type: 'choose', mode: 'getaway' }), {
        type: 'volley',
        wide: true,
        rail: 1,
      })
      return thrown.bonus > 0 && missing(g) > thrown.bonus
    })!
  const { page, errors, context } = await player(browser, {
    desk: inHand(job.act(s, at, cased), today),
    moves: true,
  })
  await visit(page)
  await tap(page, 'choose:getaway')
  await expect(dialog(page)).toHaveCount(0)
  await settled(page)
  await page.evaluate(() => {
    const seen = Object.assign(window, { gold: 0 })
    new MutationObserver((all) => {
      for (const { addedNodes } of all)
        for (const node of addedNodes) if ((node as Element).matches?.('.flair-bits')) seen.gold++
    }).observe(document.querySelector('.face')!, { childList: true, subtree: true })
  })
  // The way in is shown first, and a press before that is over does nothing.
  await expect(async () => {
    await command(page, 'drop').first().click({ timeout: 1000 })
    await expect(page.locator('#app.flight, dialog[open]').first()).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 30000 })
  await expect(dialog(page).locator('h2')).toHaveText('Alarm 1 of 3', { timeout: 30000 })
  expect(await page.evaluate(() => (window as unknown as { gold: number }).gold)).toBe(0)
  expect(errors).toEqual([])
  await context.close()
})
