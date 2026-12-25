import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { allows } from '../src/games/twist'
import { venues } from '../src/tricks'
import * as job from '../src/job'
import * as night from '../src/night'
import * as tin from '../src/tin'
import { reader } from '../worker/shots'

// The desk of a job is job.spec.ts. This is the same desk with a night's job on it:
// three vaults, and every number, word and list that goes by how many there are.
const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
const seed = 2026
const crew = tin.next(tin.blank(), 3)
const plan = job.tour(seed, job.tonight)
const n = (x: number) => x.toLocaleString('en-US')
const full = (name: string) => `${name}, ${tin.worker(name).shop}`
const command = (page: Page, id: string) => page.locator(`[data-cmd="${id}"]`)
const dialog = (page: Page) => page.locator('dialog[open]')
const plate = (page: Page) => page.locator('#tracker .jobplate')

test.beforeAll(() => initPhysics())

/** A night's job in hand, the way the desk writes one down. */
const desk = (sheet: job.Sheet, more = {}) => ({
  sheet,
  told: !!sheet.log.length,
  crew,
  also: sheet.log.map(() => []),
  jobs: 2,
  books: tin.sign(tin.blank(), crew),
  ...more,
})
/** The vault in hand, finished with this many points over its target. */
function finish(s: job.Sheet, over: number) {
  const v = job.vault(s, cased)
  return job.settle(
    s,
    { ...start(v.seed, undefined, v.twist), phase: 'done', setup: v.target + over } as Game,
    cased,
  )
}
const next = (s: job.Sheet) => job.pick(s, job.offer(s)[0])

/** Opens the page on this desk, or puts it in the hands of a page that is open. */
async function open(page: Page, hand: object) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  if (page.url() === 'about:blank') await page.goto('/')
  await page.evaluate((raw) => localStorage.setItem('pb-job', raw), JSON.stringify(hand))
  await page.goto('about:blank')
  await page.goto('/#job')
  await expect(page.locator('dialog[open] h2, #app[data-phase]:not(.flight) .jobplate').first()).toBeVisible({
    timeout: 30000,
  })
  await settled(page)
}
/** A card has just come up, and its first moment is deaf to a double tap. */
const settled = (page: Page) =>
  expect(page.locator('dialog[open] > [inert], #controls[inert]')).toHaveCount(0)
const count = /\bfive\b|\bfifth\b|\bof 5\b/i
/** Nothing in sight, and nothing read aloud, still counts to five. */
async function counted(page: Page) {
  const words = await page.locator('dialog[open], .jobplate').evaluateAll((all) =>
    all
      .flatMap((el) => [el, ...el.querySelectorAll('*')])
      .flatMap((el) => [
        el.matches('dialog, .jobplate') ? el.textContent! : '',
        ...['aria-label', 'title', 'alt'].map((name) => el.getAttribute(name) ?? ''),
      ])
      .join('\n'),
  )
  expect(words).not.toMatch(count)
  return words
}

test('the start card of a night’s job has three names, what each is owed, and no scale to pick', async ({
  page,
}) => {
  const day = '2026-12-25',
    seed = night.seed(day),
    crew = night.crew(day),
    plan = job.tour(seed, job.tonight)
  await page.clock.setFixedTime(new Date(day + 'T20:00:00'))
  // The wire of a later night first, and then that of the very first.
  await open(page, { jobs: 1 })
  await counted(page)
  await open(page, { tier: 1 })
  await expect(dialog(page).locator('h2').first()).toHaveText('The Job')
  await expect(dialog(page).locator('.owed li')).toHaveText(
    crew.map((name, i) => `${full(name)}is owed ${n(plan[i].target)}`),
  )
  await expect(dialog(page).locator('.howto')).toContainText('Three vaults, four balls each.')
  await expect(dialog(page).locator('.scale').first()).toBeHidden()
  await counted(page)
  await command(page, 'job:start').click()
  await expect(plate(page).locator('b')).toHaveText('Vault 1 of 3')
  await expect(plate(page)).toHaveAttribute('aria-label', /^Vault 1 of 3\. /)
  const record = await page.evaluate(() => JSON.parse(localStorage.getItem('pb-job')!))
  expect([record.sheet.seed, record.sheet.tier, record.crew]).toEqual([seed, job.tonight, crew])
  // The scale somebody picked for jobs of their own is still theirs.
  expect(record.tier).toBe(1)
})

test('every card of a night’s job counts to three', async ({ page }) => {
  test.setTimeout(120000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))

  // The ? and the job sheet, over the first vault.
  await open(page, desk(job.open(seed, job.tonight)))
  await command(page, 'guide').first().click()
  const about = dialog(page).locator('.venue-line')
  await expect(about.filter({ hasText: 'Contracts' })).toHaveText(
    'Contracts The last vault has a rule of its own.',
  )
  // The rooms have numbers of their own: five golden balls, five gems.
  expect((await about.allInnerTexts()).join('\n')).not.toMatch(count)
  await command(page, 'close').first().click()
  await command(page, 'job:sheet').first().click()
  await expect(dialog(page).locator('header small').last()).toHaveText(job.scales[job.tonight].name)
  await expect(dialog(page).locator('.stops li:not(.head) span')).toHaveText(crew)
  await expect(dialog(page).locator('.stops li:not(.head) em')).toHaveText(plan.map((to) => n(to.target)))
  await expect(command(page, 'job:next')).toHaveText('Back to vault 1')
  await counted(page)

  // One vault cracked: two to go, and a gadget to pick.
  let s = finish(job.open(seed, job.tonight), 100)
  await open(page, desk(s))
  await expect(dialog(page).locator('header small')).toHaveText(
    `Vault 1 of 3 · ${venues[plan[0].venue].name}`,
  )
  await expect(dialog(page).locator('.ahead')).toHaveText(new RegExp(`^Next: ${crew[1]} is owed`))
  await expect(dialog(page).locator('.gadget')).toHaveCount(3)
  await counted(page)
  // It waits on the front door as the second of three.
  await command(page, 'job:home').click()
  await command(page, 'options').click()
  await expect(dialog(page).locator('[data-cmd="job:resume"] small')).toHaveText(
    `Vault 2 of 3, for ${crew[1]}`,
  )

  // The second held once, and is dealt again.
  s = finish(next(s), -200)
  await open(page, desk(s))
  await expect(dialog(page).locator('.where')).toHaveText(`Vault 2 of 3 · ${venues[plan[1].venue].name}`)
  expect(await counted(page)).not.toMatch(/\b200\b/)
  s = finish(s, 50)
  await open(page, desk(s))
  // The third is the last vault, and the only one with a house rule.
  await expect(dialog(page).locator('.ahead')).toContainText(`The last vault: ${crew[2]} is owed`)
  await expect(dialog(page).locator('.ahead')).toContainText(
    `New contract: ${plan[2].contract!.name}. ${job.rule(plan[2])}`,
  )
  await expect(dialog(page).locator('.gadget')).toHaveCount(3)
  await counted(page)
  await command(page, 'job:take:' + job.offer(s)[0]).click()
  await expect(plate(page).locator('b')).toHaveText('The last vault')
  await expect(plate(page).locator('.token')).toHaveCount(2)
  await expect(plate(page)).toContainText(plan[2].contract!.name)
  await counted(page)
  await settled(page)
  await command(page, 'job:sheet').first().click()
  await expect(command(page, 'job:next')).toHaveText('Back to the last vault')
  expect(errors).toEqual([])
})

/** The four drops that pay the most one by one, without a nudge, and the Getaway after them. */
function line(v: job.Vault) {
  let g = start(v.seed, undefined, v.twist)
  while (g.phase === 'setup') {
    const ways = [0, 1, 2, 3, 4].flatMap((lane) =>
      [-1, 1].map((rail): Action => ({ type: 'drop', lane, rail, nudge: 0 })),
    )
    g = ways
      .filter((a) => a.type === 'drop' && allows(g, a.lane, 0))
      .map((a) => advance(g, a))
      .reduce((a, b) => (b.setup > a.setup ? b : a))
  }
  return g
}
test('the last vault of a night’s job is played, and its front page has all three paid', async ({ page }) => {
  test.setTimeout(120000)
  // A night whose last vault falls to the balls alone.
  let night = 1
  const standing = (night: number) => {
    let s = job.open(night, job.tonight)
    for (let stop = 0; stop < 2; stop++) s = next(finish(s, 100))
    return s
  }
  const g = () => line(job.vault(standing(night), cased))
  while (g().setup < job.vault(standing(night), cased).target) night++
  const s = standing(night),
    v = job.vault(s, cased),
    run = g()
  await open(page, desk(s, { told: false }))
  await expect(plate(page).locator('b')).toHaveText('The last vault')
  for (const a of run.actions as Extract<Action, { type: 'drop' }>[]) {
    await settled(page)
    await page.keyboard.press(String(a.lane + 1))
    await page.keyboard.press(a.rail < 0 ? 'ArrowLeft' : 'ArrowRight')
    await command(page, 'drop').click()
    await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
    await page.waitForTimeout(200)
  }
  // The target is down, and there is no need for a room.
  await expect(dialog(page).locator('h2')).toHaveText('Pick a door')
  // In its first half second a card takes this for the second half of a double tap.
  await page.waitForTimeout(700)
  await dialog(page).locator('[data-cmd="job:go"]').click()

  const paper = dialog(page).locator('.press')
  await expect(paper.locator('.last')).toContainText(`All three paid stop ${crew.join(', ')} stop`)
  await expect(paper.locator('.haul li:not(.head)')).toHaveCount(3)
  await expect(paper.locator('.haul li:not(.head) em')).toHaveText(
    job.tour(night, job.tonight).map((to) => n(to.target)),
  )
  const { stamp, name } = job.scales[job.tonight]
  await expect(paper.locator('.stamp b')).toHaveText(stamp)
  await expect(paper.locator('.stamp small')).toHaveText(name)
  await expect(paper.locator('[data-take]')).toHaveText(
    n(s.log.reduce((sum, e) => sum + e.score, 0) + run.setup),
  )
  await counted(page)
  // The stamp stays on the paper, on the narrowest screen too.
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const [sheet, mark] = await Promise.all([paper.boundingBox(), paper.locator('.stamp').boundingBox()])
    expect(mark!.x + mark!.width).toBeLessThanOrEqual(sheet!.x + sheet!.width)
  }
  const record = await page.evaluate(() => JSON.parse(localStorage.getItem('pb-job')!))
  expect(record.sheet).toMatchObject({ state: 'done', tier: job.tonight, alarms: 0 })
  expect(record.cleared).toEqual([0, 0, 0, 1])
  // A refresh comes back to it.
  await page.reload()
  await expect(paper.locator('.last')).toContainText('All three paid')
})

test('every front page of a night’s job goes by three, with everybody paid or not', async ({ page }) => {
  test.setTimeout(120000)
  // Every headline of a night that paid them all.
  const done = finish(next(finish(next(finish(job.open(seed, job.tonight), 0)), 0)), 0)
  const heads = new Set<string>()
  for (const nights of [1, 2, 3, 4]) {
    await open(page, desk(done, { cleared: [0, 0, 0, nights] }))
    heads.add(await dialog(page).locator('.press h2').innerText())
    await counted(page)
  }
  expect(heads.size).toBe(4)
  // And the ones that ended early, by how many had been paid. Nobody is told by how much a vault held.
  for (const [paid, wire] of [
    [0, 'Nobody paid yet stop Still owed ' + crew.join(', ')],
    [1, `1 of 3 paid stop ${crew[0]} stop Still owed ${crew.slice(1).join(', ')}`],
    [2, `2 of 3 paid stop ${crew[0]}, ${crew[1]} stop Still owed ${crew[2]}`],
  ] as const) {
    let s = job.open(seed, job.tonight)
    for (let stop = 0; stop < paid; stop++) s = next(finish(s, 0))
    for (const missing of [150, 350, 250]) s = finish(s, -missing)
    expect(s.state).toBe('off')
    await open(page, desk(s))
    const paper = dialog(page).locator('.press.early')
    await expect(paper.locator('.last')).toContainText(wire)
    await expect(paper.locator('.stamp small')).toHaveText(
      paid === 2 ? '1 name still owed' : `${3 - paid} names still owed`,
    )
    const { score, target } = s.log.at(-1)!
    const words = await counted(page)
    for (const points of [score, target - score])
      expect(words).not.toMatch(new RegExp(`(?<![\\d,])${n(points)}(?![\\d,])`))
    expect(words).not.toMatch(/\bshort\b|\bmissing\b|\bneeded\b|almost|nearly/i)
  }
})
