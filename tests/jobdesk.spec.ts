import { readFileSync } from 'node:fs'
import { test, expect, type Page } from '@playwright/test'
import { version } from '../src/challenge'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game, type Mode } from '../src/rules'
import { allows } from '../src/games/twist'
import { getawayHere } from '../src/games/jobodds'
import { shift } from '../src/payroll'
import * as job from '../src/job'
import * as tin from '../src/tin'
import { reader } from '../worker/shots'

// What the Job's desk does round a vault: how a job waits, catches up with another tab and
// lets go of a vault that is lost. The vaults themselves are job.spec.ts.
const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
const crew = tin.next(tin.blank(), job.stops)
/** The vault on the table is cracked, `over` past its target. */
function cracked(s: job.Sheet, over = 0) {
  const v = job.vault(s, cased),
    done = { ...start(v.seed, undefined, v.twist), phase: 'done', setup: v.target + over } as Game
  return job.settle(s, done, cased)
}
/** A job that has been played as far as this vault, and `over` past every target. */
function played(stop: number, tier = 0, over = 0) {
  let s = job.open(2026, tier)
  while (s.stop < stop && s.state !== 'done') {
    s = cracked(s, over)
    if (s.state === 'offer') s = job.pick(s, job.offer(s)[0])
  }
  return s
}
const waiting = (stop: number) => desk(played(stop))
/** The way the desk writes a job down. */
const desk = (s: job.Sheet) => ({
  sheet: s,
  told: false,
  crew,
  also: s.log.map(() => []),
  jobs: 1,
  tier: s.tier,
  books: tin.sign(tin.blank(), crew),
})
async function open(page: Page, hash = '', hand: object = waiting(2)) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  // A league that is there and knows nobody, which is enough for Today's Vault to hang its ticket.
  await page.route('**/api/league', (route) =>
    route.request().postDataJSON().op === 'hello'
      ? route.fulfill({ json: { version, day: new Date().toISOString().slice(0, 10) } })
      : route.fulfill({ status: 503, json: { code: 'busy', message: 'Not now.' } }),
  )
  await page.addInitScript((hand) => {
    if (!localStorage.getItem('pb-job')) localStorage.setItem('pb-job', hand)
    localStorage.setItem('pb-preview', 'out')
  }, JSON.stringify(hand))
  await page.goto('/' + hash)
  await expect(page.locator('#app[data-phase]')).toBeVisible({ timeout: 30000 })
  return errors
}

test.use({ viewport: { width: 390, height: 844 } })
test.beforeAll(() => initPhysics())

test('a job that waits hangs beside Today’s Vault, in full view and under the thumb on every screen', async ({
  page,
}) => {
  test.setTimeout(90000)
  const errors = await open(page)
  const waits = page.locator('#tracker .parked'),
    today = page.locator('#today')
  await expect(today).toBeVisible()
  for (const [width, height] of [
    [390, 844],
    [390, 664],
    [360, 640],
    [320, 568],
    [768, 1024],
    [844, 390],
    [667, 375],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height })
    const size = width + 'x' + height
    await expect(waits, size).toContainText('Vault 3 of 5')
    // Nothing lies on any part of either ticket, and the job's is as big as a button.
    // The other one hangs askew, so its corners are not looked at.
    const bare = (ticket: typeof waits, edge: number) =>
      ticket.evaluate((el, edge) => {
        const { left, top, width, height } = el.getBoundingClientRect()
        const at = [edge, 0.3, 0.5, 0.7, 1 - edge]
        return at.every((x) =>
          at.every((y) => el.contains(document.elementFromPoint(left + width * x, top + height * y))),
        )
      }, edge)
    await expect.poll(() => bare(waits, 0.05), size).toBe(true)
    expect(await bare(today, 0.15), size).toBe(true)
    const box = (await waits.boundingBox())!
    expect(Math.min(box.width / 1.5, box.height), size).toBeGreaterThanOrEqual(43.9)
    // It has pushed nothing off the screen.
    await expect(waits, size).toBeInViewport({ ratio: 1 })
    for (const other of [
      '#controls .launch',
      'nav [data-cmd="party"]',
      'nav [data-cmd="options"]',
      '.bandit',
    ])
      await expect(page.locator(other), size + ' ' + other).toBeInViewport({ ratio: 1 })
    // The number of the vault is not cut off by it either.
    const words = waits.locator('small')
    expect(
      await words.evaluate((el) => {
        const range = document.createRange()
        range.setStart(el.firstChild!, 0)
        range.setEnd(el.firstChild!, 'Vault 3 of 5'.length)
        const [text, box] = [range.getBoundingClientRect(), el.getBoundingClientRect()]
        return text.right <= box.right + 1 && text.bottom <= box.bottom + 2
      }),
      size,
    ).toBe(true)
  }
  await waits.click()
  await expect(page.locator('#tracker .jobplate')).toContainText('Vault 3 of 5')
  expect(errors).toEqual([])
})

test('a job put aside under the Lab catches up with another tab before its next ball', async ({ page }) => {
  test.setTimeout(90000)
  const errors = await open(page, '#job')
  const command = (on: Page, id: string) => on.locator('[data-cmd="' + id + '"]'),
    balls = (on: Page) => on.locator('.balls .full'),
    settled = (on: Page) =>
      expect(on.locator('dialog[open] > [inert], #controls[inert], #app.flight')).toHaveCount(0, {
        timeout: 30000,
      }),
    actions = () => page.evaluate(() => JSON.parse(localStorage.getItem('pb-job')!).sheet.actions)
  // A chute the watchman leaves open, whichever tab throws.
  const lane = [0, 1, 2, 3, 4].find((i) => i !== job.watched(2026, 2, 0))!
  const throws = async (on: Page, rail: string) => {
    await settled(on)
    await on.keyboard.press(String(lane + 1))
    await command(on, rail).click()
    await command(on, 'drop').click()
    await on.waitForTimeout(300)
    await settled(on)
  }
  await throws(page, 'right')
  await expect(balls(page)).toHaveCount(3)
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await command(page, 'lab:dead-centre').click()
  await expect(page.locator('#best')).toContainText('Lab')

  const other = await page.context().newPage()
  other.on('pageerror', (e) => errors.push(e.message))
  await other.emulateMedia({ reducedMotion: 'reduce' })
  await other.goto('/#job')
  await expect(balls(other)).toHaveCount(3, { timeout: 30000 })
  await throws(other, 'left')
  await expect(balls(other)).toHaveCount(2)
  const thrown = await actions(),
    score = await other.locator('#score').innerText()
  expect(thrown).toHaveLength(2)

  // The Lab is not disturbed. The job is, as soon as it has the table again.
  await page.bringToFront()
  await expect(page.locator('#best')).toContainText('Lab')
  await command(page, 'options').click()
  await page.locator('dialog[open] [data-cmd="leave"]').click()
  await expect(page.locator('#toast')).toHaveText('The job went on in another tab')
  await expect(balls(page)).toHaveCount(2)
  await expect(page.locator('#score')).toHaveText(score)
  await throws(page, 'right')
  const now = await actions()
  expect(now).toHaveLength(3)
  expect(now.slice(0, 2)).toEqual(thrown)
  expect(errors).toEqual([])
})

test('when the only door left cannot pay what a vault needs, the card says so and lets go of it', async ({
  page,
}) => {
  // Four balls thrown blind on the hardest scale, on the first board where that happens.
  const blind = [4, 3, 4, 0].map((lane): Action => ({ type: 'drop', lane, rail: -1 }))
  const opens = (g: Game) => (mode: Mode) => {
    try {
      return !!advance(g, { type: 'choose', mode })
    } catch {
      return false
    }
  }
  const lost = () => {
    for (let seed = 1; ; seed++) {
      const s = job.act(job.open(seed, 2), blind, cased),
        g = job.heist(s, cased),
        need = job.vault(s, cased).target - g.setup
      const rest: Mode[] = ['reels', 'dynamite', 'diamond', 'wheel', 'motherlode']
      if (need > 0 && !rest.some(opens(g)) && !getawayHere(g, cased).chance(need)) return { s, need }
    }
  }
  const { s, need } = lost()
  const errors = await open(page, '#job', desk(s))
  const dialog = page.locator('dialog[open]'),
    off = dialog.locator('[data-cmd="job:quit"]')
  await expect(dialog.locator('h2')).toHaveText('Out of reach')
  await expect(dialog.locator('.jobdoor')).toContainText(
    `${need.toLocaleString('en-US')} to go. The Getaway never pays that much here.`,
  )
  await expect(dialog.locator('[data-cmd="choose:getaway"]')).toContainText(
    `${need.toLocaleString('en-US')} or more: never on this board`,
  )
  // The way on is the way out, over the door. The door is still there for whoever likes a drive.
  await expect(off).toHaveClass(/red/)
  await expect(off).toHaveText('Call this vault offAlarm 1 of 3. The vault is dealt again.')
  await expect(off).toBeInViewport({ ratio: 1 })
  await expect(dialog.locator('> [inert]')).toHaveCount(0)
  await off.click()
  await expect(dialog).toHaveCount(0)
  await expect(page.locator('#toast')).toHaveText('Alarm 1 of 3 · Dealt again')
  await expect(page.locator('.balls .full')).toHaveCount(4)
  expect(errors).toEqual([])
})

test('a pursuit that ends in the alarm is told what it paid, and is no escape', async ({ page }) => {
  // A drive without a scratch, and the vault stays short all the same.
  const drops = [1, 1, 4, 3].map((lane): Action => ({ type: 'drop', lane, rail: -1 }))
  const on: Action[] = [{ type: 'choose', mode: 'getaway' }, { type: 'chase' }]
  const scratchless = () => {
    for (let seed = 26; ; seed++)
      for (let i = 0; i < 27; i++) {
        const lanes = [i % 3, Math.floor(i / 3) % 3, Math.floor(i / 9)]
        const drive = lanes.map((lane): Action => ({ type: 'steer', lane }))
        const s = job.act(job.open(seed, 0), [...drops, ...on, ...drive.slice(0, 2)], cased),
          before = job.heist(s, cased)
        if (before.phase !== 'chase') continue
        const after = advance(before, drive[2])
        if (
          after.events.some((e) => e.label === 'Clean escape') &&
          job.sure(after) < job.vault(s, cased).target
        )
          return { s, lane: lanes[2], paid: after.bonus }
      }
  }
  const { s, lane, paid } = scratchless()
  const errors = await open(page, '#job', desk(s))
  // With the motion on, for the flag that flies over the road.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.reload()
  await expect(page.locator('#room .pb-lane').first()).toBeVisible({ timeout: 30000 })
  await page.evaluate(() => {
    const said: string[] = []
    Object.assign(window, { said })
    new MutationObserver((changes) => {
      for (const { addedNodes, target } of changes)
        for (const node of addedNodes)
          if ((target as Element).closest?.('#room')) said.push(node.textContent ?? '')
    }).observe(document.body, { childList: true, subtree: true })
  })
  await expect(page.locator('#controls[inert]')).toHaveCount(0)
  await page.locator(`#room .pb-lane[data-lane="${lane}"]`).click()
  await expect(page.locator('#room .pb-readout')).toHaveText(`End of the road · ${paid} pts`, {
    timeout: 30000,
  })
  await expect(page.locator('dialog[open] h2').first()).toHaveText('Alarm 1 of 3', { timeout: 30000 })
  const said = (await page.evaluate(() => (window as unknown as { said: string[] }).said)).join('\n')
  expect(said).toMatch(/Lead \+\d+/)
  expect(said).not.toMatch(/escape|got away/i)
  expect(errors).toEqual([])
})

test('the front page of a job keeps still under its stamp, whatever the scale and the phone', async ({
  page,
}) => {
  const s = played(job.stops, 2, 700)
  const errors = await open(page, '#job', {
    ...desk(s),
    cleared: [0, 0, 1],
    best: [null, null, { take: job.take(s), alarms: 0 }],
  })
  const dialog = page.locator('dialog[open]'),
    seal = dialog.locator('.press .stamp')
  await expect(dialog.locator('[data-take]')).toHaveText(/^\d\d,\d{3}$/)
  await expect(dialog.locator('.facts')).toContainText(
    'Your first on this scale, so that is the take to beat.',
  )
  for (const tier of job.tiers)
    for (const width of [320, 360, 390, 414]) {
      await page.setViewportSize({ width, height: 844 })
      // The widest take there is, beside the stamp of every scale.
      await seal.evaluate(
        (el, [cls, name, note]) => {
          el.setAttribute('class', 'stamp ' + cls)
          el.innerHTML = `<b>${name}</b><small>${note}</small>`
        },
        ['s' + job.tiers.indexOf(tier), tier.stamp, tier.name],
      )
      const [stamp, take, paper] = await Promise.all(
        [seal, dialog.locator('[data-take]'), dialog.locator('.press')].map(
          async (l) => (await l.boundingBox())!,
        ),
      )
      expect(stamp.x, `${tier.stamp} at ${width}`).toBeGreaterThanOrEqual(take.x + take.width)
      expect(stamp.x + stamp.width, `${tier.stamp} at ${width}`).toBeLessThanOrEqual(paper.x + paper.width)
    }
  // The page brings its stamp into view as it lands, and goes up or down for it and never sideways.
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.setViewportSize({ width: 360, height: 640 })
  await page.reload()
  await expect(dialog.locator('.press.counting')).toBeVisible({ timeout: 30000 })
  await expect(dialog.locator('.press:not(.counting)')).toBeVisible({ timeout: 30000 })
  await expect(seal).toBeInViewport({ ratio: 1 })
  expect(await dialog.evaluate((el) => [el.scrollLeft, el.scrollWidth - el.clientWidth])).toEqual([0, 0])
  expect(errors).toEqual([])
})

test('the card with the gadgets on it fades out at the foot only where it goes on', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 768 })
  const errors = await open(page, '#job', desk(cracked(played(0))))
  const dialog = page.locator('dialog[open]')
  await expect(dialog.locator('.gadgets')).toBeVisible()
  const foot = () =>
    dialog.evaluate((el) => [
      el.scrollHeight > el.clientHeight,
      Number(getComputedStyle(el, ':after').opacity),
    ])
  await expect.poll(foot).toEqual([false, 0])
  await page.setViewportSize({ width: 320, height: 568 })
  await expect.poll(foot).toEqual([true, 1])
  await dialog.evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect.poll(foot).toEqual([true, 0])
  expect(errors).toEqual([])
})

test('the start card shows everybody who has been paid, and the scale after the last one cleared', async ({
  page,
}) => {
  const card = page.locator('dialog[open]')
  const errors = await open(page, '#job', {})
  await expect(card.locator('.scale')).toHaveCount(3)
  await expect(card.locator('.wall, .scale em')).toHaveCount(0)
  // The stop of a telegram is a full stop for whoever has never had one.
  const stop = card.locator('.strip i').first()
  await expect(stop).toHaveText('stop')
  expect(await stop.evaluate((el) => getComputedStyle(el, ':before').content)).toBe('"."')

  // Three jobs later. One name was missed, and heads the next sheet.
  let books = tin.blank()
  const paid = new Set<string>()
  for (let k = 0; k < 3; k++) {
    const five = tin.next(books, 5)
    books = tin.sign(books, five)
    for (const name of k ? five : five.slice(1)) {
      books = tin.pay(books, five, name, 0).books
      paid.add(name)
    }
  }
  const later = { books, jobs: 3, tier: 1, cleared: [1, 1, 0] }
  await page.evaluate((hand) => localStorage.setItem('pb-job', hand), JSON.stringify(later))
  await page.reload()
  const wall = card.locator('.wall')
  await expect(wall.locator('summary')).toHaveText(`Paid so far: ${paid.size} of ${shift.length}`)
  await wall.locator('summary').click()
  await expect(wall.locator('li')).toHaveCount(shift.length)
  await expect(wall.locator('.done')).toHaveText(
    shift.filter((w) => paid.has(w.name)).map((w) => new RegExp(`^${w.name} paid`)),
  )
  await expect(card.locator('.scale em')).toHaveText(['Next for you'])
  await expect(card.locator('[data-cmd="job:tier:2"] em')).toHaveCount(1)
  expect(errors).toEqual([])
})

test('the last vault says that everyone is paid, and its plate is read out as it stands', async ({
  page,
}) => {
  // The first ball that makes the sum, with the ones before it played already.
  const s = played(job.stops - 1),
    v = job.vault(s, cased)
  const balls: Extract<Action, { type: 'drop' }>[] = []
  let g = start(v.seed, undefined, v.twist)
  while (g.setup < v.target) {
    const [best] = [0, 1, 2, 3, 4]
      .flatMap((lane) => [-1, 1].map((rail) => ({ type: 'drop' as const, lane, rail })))
      .filter((a) => allows(g, a.lane, 0, a.rail))
      .sort((a, b) => advance(g, b).setup - advance(g, a).setup)
    balls.push(best)
    g = advance(g, best)
  }
  const last = balls.pop()!
  const errors = await open(page, '#job', desk(job.act(s, balls, cased)))
  await expect(page.locator('.jobplate')).toContainText('The last vault')
  await page.evaluate(() => {
    const [said, stale]: string[][] = [[], []]
    Object.assign(window, { said, stale })
    new MutationObserver(() => {
      const plate = document.querySelector('.jobplate')!,
        bar = plate.querySelector('.climb strong')!.textContent!,
        mark = document.querySelector('.fallen')?.textContent
      // The stamp, and what the score stands at as it comes down.
      if (mark && !said.length) said.push(mark, document.querySelector('#score')!.textContent!)
      if (!plate.getAttribute('aria-label')!.includes(bar)) stale.push(bar)
    }).observe(document.body, { childList: true, subtree: true })
  })
  await page.keyboard.press(String(last.lane + 1))
  await page.keyboard.press(last.rail < 0 ? 'ArrowLeft' : 'ArrowRight')
  await page.locator('#controls [data-cmd="drop"]').click()
  const go = page.locator('#tracker [data-cmd="job:go"]')
  await expect(go).toBeVisible({ timeout: 30000 })
  const heard = () =>
    page.evaluate(() => {
      const { said, stale } = window as unknown as Record<string, string[]>
      return { said, stale }
    })
  const { said, stale } = await heard()
  expect(said[0]).toBe(`Everyone paid${crew.at(-1)} was the last`)
  expect(Number(said[1])).toBeGreaterThanOrEqual(v.target)
  expect(stale).toEqual([])
  // What leads on has the colour of whatever leads on.
  const colour = (el: Element) => getComputedStyle(el).color
  if (balls.length < 3)
    expect(await go.evaluate(colour)).toBe(await page.locator('#controls [data-cmd="drop"]').evaluate(colour))
  expect(errors).toEqual([])
})
