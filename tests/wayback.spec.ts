import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect, type Page } from '@playwright/test'
import { initPhysics } from '../src/physics'
import { advance, start } from '../src/rules'
import { allows } from '../src/games/twist'
import * as job from '../src/job'
import * as night from '../src/night'
import { reader } from '../worker/shots'

// The way back: whoever has been to a night's job types the plain address on another evening.
// The nights themselves are night.spec.ts.
test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } })
const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
const last = '2026-12-25',
  today = '2026-12-26'
const dialog = (page: Page) => page.locator('dialog[open]')
const command = (page: Page, id: string) => page.locator(`[data-cmd="${id}"]`)
const ticket = (page: Page) => page.locator('#tracker .parked')
const settled = (page: Page) =>
  expect(page.locator('dialog[open] > [inert], #controls[inert]')).toHaveCount(0)
async function tap(page: Page, id: string) {
  await settled(page)
  await dialog(page).locator(`[data-cmd="${id}"]`).click()
}
const record = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('pb-job') ?? '{}'))

/** One ball a deal, until the bells end it. */
function lose(s: job.Sheet) {
  while (s.state === 'vault') {
    const v = job.vault(s, cased),
      g = start(v.seed, undefined, v.twist),
      lane = [0, 1, 2, 3, 4].find((lane) => allows(g, lane, 0))!
    s = job.quit(job.act(s, [{ type: 'drop', lane, rail: 1 }], cased), cased)
  }
  return s
}
const lost = (day: string) => lose(job.open(night.seed(day), job.tonight))
/** A go that got into the first vault, by the best ball there is each time, and no further. */
function better(day: string) {
  let s = job.open(night.seed(day), job.tonight)
  while (s.state === 'vault' && !s.stop) {
    const v = job.vault(s, cased)
    let g = start(v.seed, undefined, v.twist)
    while (g.phase === 'setup' && job.sure(g) < v.target)
      g = [0, 1, 2, 3, 4]
        .flatMap((lane) => [-1, 1].map((rail) => ({ lane, rail })))
        .filter(({ lane }) => allows(g, lane, 0))
        .map((ball) => advance(g, { type: 'drop', ...ball }))
        .reduce((a, b) => (job.sure(b) > job.sure(a) ? b : a))
    s = job[job.sure(g) >= v.target ? 'go' : 'quit'](job.settle(s, g, cased), cased)
    if (s.state === 'offer') s = job.pick(s, job.offer(s)[0])
  }
  return lose(s)
}
let mine: job.Sheet, theirs: { name: string; sheet: job.Sheet }
test.beforeAll(async () => {
  await initPhysics()
  mine = lost(last)
  theirs = { name: 'Copper Moth', sheet: better(last) }
})
const gone = (day: string, sheet: job.Sheet) => ({
  link: night.pack({ day, name: 'Smoky Moth', sheet }),
  also: [],
})
/** Somebody who finished last night's job, as a friend had. */
const finished = () => ({
  jobs: 1,
  nights: {
    gone: { [last]: gone(last, mine) },
    mail: { [last]: [night.pack({ day: last, ...theirs })] },
  },
})

/** Opens an address on an evening, in a browser that remembers this much. */
async function open(page: Page, address: string, day: string, kept: Record<string, unknown> = {}) {
  const seen = { errors: [] as string[], asked: 0 }
  page.on('pageerror', (e) => seen.errors.push(e.message))
  page.on('request', (r) => void (r.url().includes('/api/league') && seen.asked++))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.clock.setFixedTime(new Date(day + 'T20:00:00'))
  await page.addInitScript(
    (kept) => {
      for (const [key, value] of Object.entries(kept))
        if (!localStorage.getItem(key)) localStorage[key] = value
    },
    kept as Record<string, string>,
  )
  await visit(page, address)
  return seen
}
async function visit(page: Page, address = '/') {
  await page.goto(address)
  await expect(page.locator('#app[data-phase]')).toBeVisible({ timeout: 30000 })
}
const desk = (hand: object) => ({ 'pb-job': JSON.stringify(hand) })
/** Tonight's start card, and not the one about chips. */
async function met(page: Page) {
  await expect(dialog(page).locator('.wire header')).toContainText('Tonight, 26 December')
  await expect(dialog(page).locator('.owed b')).toHaveText(night.crew(today))
  await expect(command(page, 'job:start')).toBeInViewport({ ratio: 1 })
  await expect(command(page, 'job:start')).toHaveClass(/red/)
}

test('the next evening the plain address opens on tonight’s job, with last night and the score over it', async ({
  page,
}) => {
  const { errors } = await open(page, '/', today, desk(finished()))
  await met(page)
  const since = dialog(page).locator('.since')
  await expect(since.locator('b')).toHaveText('Last night, you and Copper Moth')
  await expect(since.locator('p')).toHaveText(night.between(mine, theirs, cased))
  await expect(since.locator('small')).toHaveText('One night: you 0, Copper Moth 1.')
  // Played from there, and a ticket for as long as it is not done.
  await tap(page, 'job:start')
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 3')
  await page.locator('nav [data-cmd="options"]').click()
  await dialog(page).locator('[data-cmd="frame:exit"]').click()
  await expect(ticket(page)).toHaveText('Tonight’s job waitsVault 1 of 3, for ' + night.crew(today)[0])
  expect(errors).toEqual([])
})

test('a friend’s link is all it takes to be met by tonight’s job on the evening after it', async ({
  page,
}) => {
  const { errors } = await open(page, '/' + night.pack({ day: last, ...theirs }), last)
  await expect(dialog(page).locator('.letter')).toContainText('Copper Moth')
  // Put away without a ball. The evening goes on with the other game, which says what it is.
  await tap(page, 'job:home')
  await expect(dialog(page).locator('.intro')).toBeVisible()
  await dialog(page).locator('.red').click()
  await expect(ticket(page)).toContainText('Three vaults, not begun')

  await page.clock.setFixedTime(new Date(today + 'T20:00:00'))
  await visit(page)
  await met(page)
  await expect(dialog(page).locator('.intro')).toHaveCount(0)
  // Nobody is told of a night they did not play.
  await expect(dialog(page).locator('.since')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('tonight’s job is offered once an evening, and from then on its ticket leads to it', async ({
  page,
}) => {
  const { errors } = await open(page, '/', today, { 'pb-intro': '1', ...desk(finished()) })
  await met(page)
  await tap(page, 'job:home')
  await expect(dialog(page)).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('')
  for (let i = 0; i < 2; i++) {
    await expect(ticket(page)).toHaveText('Tonight’s jobThree vaults, not begun')
    await expect(ticket(page)).toBeInViewport({ ratio: 1 })
    await page.reload()
    await expect(command(page, 'drop')).toBeVisible({ timeout: 30000 })
    await page.waitForTimeout(300)
    await expect(dialog(page)).toHaveCount(0)
  }
  await ticket(page).click()
  await met(page)
  // Going over to a job of one's own is an answer as well, and that job has the ticket while it waits.
  await tap(page, 'job:turn:own')
  await tap(page, 'job:start')
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 5')
  await visit(page)
  await expect(ticket(page)).toContainText('Your job waits')
  await expect(dialog(page)).toHaveCount(0)

  // The evening after that it is offered again, over whatever waits, and that is still there.
  await page.clock.setFixedTime(new Date('2026-12-27T20:00:00'))
  await visit(page)
  await expect(dialog(page).locator('.wire header')).toContainText('Tonight, 27 December')
  await expect(command(page, 'job:turn:own')).toContainText('Your own job waits')
  await tap(page, 'job:home')
  await expect(ticket(page)).toHaveText('Tonight’s jobThree vaults, not begun')
  expect(errors).toEqual([])
})

test('once tonight’s job is done its ticket is quiet, and leads to the front page', async ({ page }) => {
  const { nights } = finished()
  const { errors } = await open(page, '/', today, {
    'pb-intro': '1',
    ...desk({ jobs: 2, nights: { ...nights, gone: { ...nights.gone, [today]: gone(today, lost(today)) } } }),
  })
  await expect(ticket(page)).toHaveClass(/done/)
  await expect(ticket(page)).toHaveText('Tonight’s jobDone. Its front page')
  await expect(dialog(page)).toHaveCount(0)
  await ticket(page).click()
  await expect(dialog(page).locator('.press header')).toContainText('26 December')
  expect(errors).toEqual([])
})

test('whoever has never opened the Job meets the game as it is', async ({ page }) => {
  const seen = await open(page, '/', last)
  for (const day of [last, today]) {
    await page.clock.setFixedTime(new Date(day + 'T20:00:00'))
    await visit(page)
    await expect(dialog(page).locator('.intro')).toBeVisible()
    await expect(ticket(page)).toHaveCount(0)
  }
  await dialog(page).locator('.red').click()
  await visit(page)
  await expect(command(page, 'drop')).toBeVisible()
  await page.waitForTimeout(300)
  await expect(dialog(page)).toHaveCount(0)
  await expect(ticket(page)).toHaveCount(0)
  expect(await page.evaluate(() => Object.keys(localStorage))).not.toContain('pb-job')
  expect(seen.asked).toBe(0)
  expect(seen.errors).toEqual([])
})

test('tonight’s job lies over no invitation, no heist with chips on it and no run of Today’s Vault', async ({
  page,
}) => {
  const known = { 'pb-intro': '1', ...desk(finished()) }
  const { errors } = await open(page, '/#party.ABCDEFGH23', today, known)
  await expect(page.locator('.party-on, dialog[open], #party').first()).toBeAttached()
  await expect(dialog(page).filter({ hasText: 'Tonight, 26 December' })).toHaveCount(0)
  expect((await record(page)).nights.offered).toBeUndefined()

  // A run of the vault that waits is what the evening goes on with.
  await page.evaluate(() => localStorage.setItem('pb-vault', '{"runs":[{"who":"","day":"2026-12-26"}]}'))
  await visit(page)
  await expect(ticket(page)).toHaveText('Tonight’s jobThree vaults, not begun')
  await page.waitForTimeout(300)
  await expect(dialog(page)).toHaveCount(0)
  await page.evaluate(() => localStorage.removeItem('pb-vault'))

  await page.evaluate(() => {
    // As if tonight's had been offered already, for one ball at the ordinary table.
    const hand = JSON.parse(localStorage.getItem('pb-job')!)
    localStorage.setItem(
      'pb-job',
      JSON.stringify({ ...hand, nights: { ...hand.nights, offered: '2026-12-26' } }),
    )
  })
  await visit(page)
  await command(page, 'drop').click()
  await expect(page.locator('.balls .full')).toHaveCount(3)
  await page.evaluate(() => {
    const hand = JSON.parse(localStorage.getItem('pb-job')!)
    delete hand.nights.offered
    localStorage.setItem('pb-job', JSON.stringify(hand))
  })
  await visit(page)
  await expect(page.locator('.balls .full')).toHaveCount(3)
  await page.waitForTimeout(300)
  await expect(dialog(page)).toHaveCount(0)
  expect((await record(page)).nights.offered).toBeUndefined()
  expect(errors).toEqual([])
})

/** A night cracked to its end by the best balls there are, with another gadget where they fall short. */
function won(day: string, picks: (all: string[]) => string[]) {
  const from = (s: job.Sheet): job.Sheet | undefined => {
    if (s.state === 'done') return s
    if (s.state === 'off') return
    if (s.state === 'offer') {
      for (const id of picks(job.offer(s))) {
        const end = from(job.pick(s, id))
        if (end) return end
      }
      return
    }
    const v = job.vault(s, cased)
    let g = start(v.seed, undefined, v.twist)
    while (g.phase === 'setup' && job.sure(g) < v.target)
      g = [0, 1, 2, 3, 4]
        .flatMap((lane) => [-1, 1].flatMap((rail) => [0, -1, 1].map((nudge) => ({ lane, rail, nudge }))))
        .filter(({ lane, nudge }) => allows(g, lane, nudge))
        .map((ball) => advance(g, { type: 'drop', ...ball }))
        .reduce((a, b) => (job.sure(b) > job.sure(a) ? b : a))
    return from(job[job.sure(g) >= v.target ? 'go' : 'quit'](job.settle(s, g, cased), cased))
  }
  const end = from(job.open(night.seed(day), job.tonight))
  if (!end) throw Error('This night needs a better player: ' + day)
  return end
}
test('the page of a second night opens at its top, with every way on in view, and says what settles it', async ({
  page,
}) => {
  const here = won(today, (all) => all),
    there = won(today, (all) => all.reverse()),
    { nights } = finished()
  const seen = await open(page, '/' + night.pack({ day: today, name: theirs.name, sheet: there }), today, {
    'pb-intro': '1',
    ...desk({
      jobs: 2,
      night: today,
      sheet: here,
      told: true,
      crew: night.crew(today),
      also: here.log.map((_, i) => (i ? [] : ['Tobias Damper'])),
      nights: { ...nights, gone: { ...nights.gone, [today]: gone(today, here) }, offered: today },
    }),
  })
  const card = dialog(page)
  for (const [width, height] of [
    [390, 844],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height })
    // Another address each time, so that it is a page opened afresh.
    await visit(page, `/?${width}` + night.pack({ day: today, name: theirs.name, sheet: there }))
    await expect(card.locator('.reply')).toContainText(theirs.name)
    await settled(page)
    for (const part of ['.press > header', '.reply', '.actions .red', '.way >> nth=0', '.past button'])
      await expect(card.locator(part), `${part} at ${width} by ${height}`).toBeInViewport({ ratio: 1 })
  }
  // The table has the figures that decide, and the order they are gone by.
  await card.locator('.rest summary').click()
  const table = card.locator('.beside table')
  await expect(table.locator('caption')).toHaveText(
    'Vaults count first, then fewer alarms, then the points made with the balls.',
  )
  for (const [name, sheet] of [
    ['You', here],
    [theirs.name, there],
  ] as const)
    await expect(table.locator('tbody', { hasText: name })).toContainText(
      `${night.aimed(sheet, cased).toLocaleString('en-US')} with the balls.`,
    )
  // Whoever cracked nothing has no figure to be compared by.
  await command(page, 'job:turn:' + last).click()
  await card.locator('.rest summary').click()
  await expect(table.locator('tbody', { hasText: theirs.name })).toContainText('with the balls.')
  await expect(table.locator('tbody', { hasText: 'You' })).toContainText('No gadgets.')
  await expect(table.locator('tbody', { hasText: 'You' })).not.toContainText('with the balls')
  expect(seen.errors).toEqual([])
})

// The built page, from the server that `npm run pb3` runs. Run `npm run build` first.
test('where a demo has moved its clock on, a fresh page goes by it from its first card', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'pb-wayback-')),
    file = join(dir, 'pb3.json')
  writeFileSync(file, JSON.stringify({ demo: 4, skipped: 1 }))
  const server = spawn(
    process.execPath,
    ['--import', 'tsx', 'server/party.mjs', '--preview', '--port', '0'],
    { env: { ...process.env, HOST: '', LEAGUE_DATA: file } },
  )
  const ended = new Promise((resolve) => server.once('exit', resolve))
  try {
    const base = await new Promise<string>((resolve, reject) => {
      let said = ''
      server.stdout.on('data', (chunk) => {
        const at = /^Open (http:\/\/localhost:\d+)\/#preview$/m.exec((said += chunk))
        if (at) resolve(at[1])
      })
      void ended.then(() => reject(Error('The server stopped')))
    })
    const d = new Date(),
      two = (n: number) => String(n).padStart(2, '0')
    d.setDate(d.getDate() + 1)
    const next = [d.getFullYear(), two(d.getMonth() + 1), two(d.getDate())].join('-')
    const head = dialog(page).locator('.wire header')
    // No league answers this page, so it cannot have waited for one.
    await page.route('**/api/league', (route) => route.abort())
    for (const address of ['#job', night.pack({ day: next, name: 'Copper Moth', sheet: lost(next) }), '']) {
      await page.goto('about:blank')
      await visit(page, base + '/' + address)
      await expect(head).toContainText('Tonight, ' + night.date(next))
    }
    await expect(dialog(page).locator('.letter')).toContainText('Copper Moth')
  } finally {
    server.kill()
    await ended
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
  }
})
