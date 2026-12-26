import { test, expect, type Page, type Locator } from '@playwright/test'
import { breathe } from './support'
import * as bank from '../src/bank'
import { cups as printed } from '../src/games/setup'
import { nudgesLeft, twistById, twists } from '../src/games/twist'
import { initPhysics } from '../src/physics'
import { advance, start } from '../src/rules'

const phone = { width: 390, height: 844 }
const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const dialog = (page: Page) => page.locator('dialog[open]')
const saved = (page: Page): Promise<bank.Bank> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('pb-bank') ?? 'null'))
/** Everything the game keeps: the bank, the wardrobe, each board's ledger and a heist in progress. */
const books = (page: Page) => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()))

async function open(page: Page, hash = '', seen: number[] = []) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize(phone)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(
    (raw) => {
      if (!localStorage.getItem('pb-bank')) localStorage.setItem('pb-bank', raw)
    },
    bank.dump({ ...bank.opening(), seen }),
  )
  await page.goto('/' + hash)
  await expect(command(page, 'drop')).toBeVisible({ timeout: 30000 })
  return errors
}
// One settled input, as tests/journey.spec.ts makes them.
async function perform(page: Page, control: Locator) {
  await control.click()
  await page.locator('[data-cmd="skip"]:visible').evaluateAll((nodes) => {
    if (!document.querySelector('dialog[open]')) (nodes[0] as HTMLButtonElement | undefined)?.click()
  })
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
  await breathe(page)
}
async function pick(page: Page, id: string, label = 'Lab heist') {
  await command(page, 'lab:' + id).click()
  await expect(dialog(page)).toHaveCount(0)
  const twist = twistById(id)!
  await expect(page.locator('#tracker .twist b')).toHaveText(twist.name)
  await expect(page.locator('#tracker .twist span')).toHaveText(twist.blurb)
  await expect(page.locator('#best')).toHaveText(label)
  await expect(page.locator('#score')).toHaveText('0000')
  // Nothing to buy into, and nothing pushed off the screen by the plate.
  await expect(page.locator('.stake')).toHaveCount(0)
  for (const el of [page.locator('#tracker .twist'), command(page, 'drop')])
    await expect(el).toBeInViewport({ ratio: 1 })
  return twist
}
async function getaway(page: Page) {
  await perform(page, command(page, 'choose:getaway'))
  await expect(command(page, 'drop')).toBeVisible()
  await perform(page, command(page, 'drop'))
  await expect(dialog(page).locator('h2')).toHaveText('Lab heist', { timeout: 15000 })
}

test('a Lab heist plays to its result on a phone and leaves the books alone', async ({ page }) => {
  // A friend's challenge on a vault this player knows: free play, one drop in.
  const errors = await open(page, '#pb3.0.2363akz', [0])
  const rival = (await page.locator('#best').textContent())!
  expect(rival).toMatch(/^Rival \d+$/)
  await expect(page.locator('.stake.free')).toBeVisible()
  await perform(page, command(page, 'drop'))
  const score = (await page.locator('#score').textContent())!
  expect(Number(score)).toBeGreaterThan(0)
  const before = await books(page)
  const { chips, heists } = await saved(page)
  expect([chips, heists]).toEqual([1000, 0])

  await command(page, 'options').click()
  await expect(dialog(page).locator('button').last()).toHaveAttribute('data-cmd', 'lab')
  await command(page, 'lab').click()
  await expect(dialog(page).locator('h2')).toHaveText('The Lab')
  const rows = dialog(page).locator('.labrow')
  await expect(rows).toHaveCount(twists.length)
  for (const [i, t] of twists.entries()) {
    await expect(rows.nth(i).locator('b')).toHaveText(t.name)
    await expect(rows.nth(i).locator('small')).toHaveText(t.blurb)
  }

  const twist = await pick(page, 'short-fuse')
  await expect(page.locator('.balls b')).toHaveCount(3)
  for (let i = 0; i < 3; i++) await perform(page, command(page, 'drop'))
  // Three drops open the vault, with no chips to double.
  await expect(dialog(page)).toContainText('Vault open!')
  await expect(command(page, 'raise')).toHaveCount(0)
  await getaway(page)

  const results = dialog(page)
  await expect(results.locator('.twist b')).toHaveText(twist.name)
  await expect(results.locator('.twist span')).toHaveText(twist.blurb)
  const total = Number((await results.locator('.total').innerText()).replace(/\D/g, ''))
  expect(total).toBeGreaterThan(0)
  await expect(page.locator('#score')).toHaveText(String(total).padStart(4, '0'))
  await expect(results).toContainText('Score breakdown')
  const lines = await results.locator('.line strong').allInnerTexts()
  expect(lines.reduce((n, text) => n + Number(text), 0)).toBe(total)
  // Its own three buttons, and none of the bank's.
  await expect(results.locator('button')).toHaveCount(3)
  for (const name of ['again', 'pick', 'back']) await expect(command(page, 'frame:' + name)).toBeVisible()
  await expect(results).toContainText('No chips moved and no record kept')

  expect(await saved(page)).toMatchObject({ chips, heists, ride: null })
  expect(await books(page)).toBe(before)
  await expect(page.locator('#chips')).toHaveText(bank.chips(chips))

  // Back to the game: the challenge is on the table as it was left, one drop in.
  await command(page, 'frame:back').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#best')).toHaveText(rival)
  await expect(page.locator('#score')).toHaveText(score)
  await expect(page.locator('.balls .full')).toHaveCount(3)
  await expect(page.locator('#app')).toHaveAttribute('data-venue', '0')
  await expect(page.locator('#tracker .twist')).toHaveCount(0)
  await expect(page.locator('#app')).not.toHaveClass(/twisted/)
  expect(await books(page)).toBe(before)
  expect(errors).toEqual([])
})

test('bricked-up doors read as shut, and Again and Another twist stay in the Lab', async ({ page }) => {
  const errors = await open(page)
  const before = await books(page)
  await command(page, 'options').click()
  await command(page, 'lab').click()
  const twist = await pick(page, 'demolition-night')
  await expect(page.locator('.openlist')).toContainText('/ 4 unlocked')
  for (let i = 0; i < 4; i++) await perform(page, command(page, 'drop'))
  const shut = dialog(page).locator('.door.shut')
  await expect(shut).toHaveCount(2)
  for (const door of await shut.all()) {
    await expect(door).toBeDisabled()
    await expect(door).toContainText('Bricked up · ' + twist.name)
  }
  await expect(command(page, 'choose:reels')).toBeDisabled()
  await expect(command(page, 'choose:diamond')).toBeDisabled()
  await getaway(page)

  // Again: the same twist on a new table.
  await command(page, 'frame:again').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#tracker .twist b')).toHaveText(twist.name)
  await expect(page.locator('#score')).toHaveText('0000')
  await expect(page.locator('.balls .full')).toHaveCount(4)
  await expect(page.locator('#best')).toHaveText('Lab heist')
  // Another twist: back to the list, straight from a heist in progress.
  await perform(page, command(page, 'drop'))
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await expect(dialog(page).locator('.labrow')).toHaveCount(twists.length)
  await pick(page, 'burned-bridges')
  await perform(page, command(page, 'drop'))
  // The chute just used is boarded up, and the next one is already picked.
  const chutes = page.locator('#board button[aria-keyshortcuts]')
  await expect(chutes).toHaveCount(5)
  await expect(chutes.nth(2)).toBeDisabled()
  await expect(chutes.nth(2)).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('#board button[aria-pressed="true"]')).toBeEnabled()
  await page.keyboard.press('3')
  await expect(chutes.nth(2)).toHaveAttribute('aria-pressed', 'false')

  // Leaving from Settings ends the Lab heist and nothing else.
  await command(page, 'options').click()
  await command(page, 'leave').click()
  await expect(page.locator('#tracker .twist')).toHaveCount(0)
  await expect(page.locator('.stake')).toBeVisible()
  expect(await books(page)).toBe(before)
  expect(errors).toEqual([])
})

test('practice gives a Lab heist its table back, as it was left', async ({ page }) => {
  const errors = await open(page)
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await pick(page, 'moonshine-run')
  await page.keyboard.press('4')
  await page.keyboard.press('ArrowLeft')
  await perform(page, command(page, 'drop'))
  await page.keyboard.press('2')
  const score = (await page.locator('#score').textContent())!
  expect(Number(score)).toBeGreaterThan(0)
  await command(page, 'practice').click()
  await command(page, 'try:wheel').click()
  await expect(page.locator('#best')).not.toHaveText('Lab heist')
  await page.waitForTimeout(1000)
  await command(page, 'leave').first().click()
  await expect(page.locator('#best')).toHaveText('Lab heist')
  await expect(page.locator('#tracker .twist b')).toHaveText('Moonshine Run')
  await expect(page.locator('#score')).toHaveText(score)
  await expect(page.locator('#board button[aria-keyshortcuts]').nth(1)).toHaveAttribute(
    'aria-pressed',
    'true',
  )
  // And the way out of the Lab is still the way out, not back into the practice before it.
  await command(page, 'options').click()
  await dialog(page).locator('[data-cmd="leave"]').first().click()
  await expect(page.locator('#best')).not.toHaveText('Lab heist')
  await expect(page.locator('.stake')).toBeVisible()
  expect(errors).toEqual([])
})

test('somebody who does not want to read twelve rows has one dealt, and another one the next time', async ({
  page,
}) => {
  // Dice that always fall on the same number would deal the same twist twice.
  await page.addInitScript(() => {
    crypto.getRandomValues = ((into: Uint32Array) => into.fill(7)) as typeof crypto.getRandomValues
  })
  const errors = await open(page)
  const names: string[] = []
  for (let i = 0; i < 3; i++) {
    await command(page, 'options').click()
    await command(page, 'lab').click()
    await expect(command(page, 'lab:any')).toBeInViewport({ ratio: 1 })
    await command(page, 'lab:any').click()
    await expect(dialog(page)).toHaveCount(0)
    names.push((await page.locator('#tracker .twist b').textContent())!)
  }
  expect(twists.map((t) => t.name)).toEqual(expect.arrayContaining(names))
  expect(names[1]).not.toBe(names[0])
  expect(names[2]).not.toBe(names[1])
  expect(errors).toEqual([])
})

test('a refresh leaves a Lab heist on its table, and another tab knows nothing of it', async ({
  page,
  context,
}) => {
  const errors = await open(page)
  const before = await books(page)
  const enter = async () => {
    await command(page, 'options').click()
    await command(page, 'lab').click()
  }
  await enter()
  await pick(page, 'steady-hands')
  await page.keyboard.press('4')
  await perform(page, command(page, 'drop'))
  const state = () =>
    page.evaluate(() =>
      ['#best', '#score', '#tracker', '#app'].map((at) => {
        const el = document.querySelector<HTMLElement>(at)!
        return at === '#app' ? el.dataset.venue : el.textContent
      }),
    )
  const was = await state()
  await page.reload()
  await expect(page.locator('#tracker .twist b')).toHaveText('Steady Hands', { timeout: 30000 })
  expect(await state()).toEqual(was)
  // It is in none of the books, and a new tab starts at the chip table.
  expect(await books(page)).toBe(before)
  const other = await context.newPage()
  await other.goto('/')
  await expect(other.locator('.stake')).toBeVisible({ timeout: 30000 })
  await expect(other.locator('#tracker .twist')).toHaveCount(0)
  await other.close()

  // Whoever has left the Lab has left it.
  await command(page, 'options').click()
  await dialog(page).locator('[data-cmd="leave"]').first().click()
  await expect(page.locator('.stake')).toBeVisible()
  await page.reload()
  await expect(page.locator('.stake')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('#tracker .twist')).toHaveCount(0)

  // A friend's challenge that the same tab is sent to goes first.
  await enter()
  await pick(page, 'steady-hands')
  await page.goto('/lookout.webp')
  await page.goto('/#pb3.0.2363akz')
  await expect(page.locator('#toast')).toContainText('Rival score', { timeout: 30000 })
  await expect(page.locator('#tracker .twist')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('“Not now” on the Job’s card leads to a table, and not back to a result from before', async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem('pb-preview', 'out'))
  const errors = await open(page)
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await pick(page, 'short-fuse', 'Lab · aim line')
  for (let i = 0; i < 3; i++) await perform(page, command(page, 'drop'))
  await getaway(page)
  await dialog(page).locator(':scope > .pass').click()
  await page.locator('.bill .act[data-cmd="job:tonight"]').click()
  await expect(dialog(page).locator('h2').first()).toHaveText('The Job')
  await command(page, 'job:home').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('.stake')).toBeVisible()
  expect(errors).toEqual([])
})

test('the Lab waits while chips are on the table', async ({ page }) => {
  const errors = await open(page)
  await perform(page, command(page, 'drop'))
  const staked = await saved(page)
  expect(staked.ride).not.toBeNull()
  const score = await page.locator('#score').innerText()
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await expect(dialog(page)).toContainText('Finish your heist first')
  await expect(dialog(page).locator('.labrow')).toHaveCount(0)
  // A link or a stray command cannot start one either.
  await page.evaluate(() => {
    const button = document.querySelector<HTMLElement>('dialog [data-cmd="close"]')!
    button.dataset.cmd = 'lab:dead-centre'
    button.click()
  })
  await expect(dialog(page)).toContainText('Finish your heist first')
  await expect(page.locator('#tracker .twist')).toHaveCount(0)
  await command(page, 'close').last().click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#score')).toHaveText(score)
  await expect(page.locator('.balls .full')).toHaveCount(3)
  expect(await saved(page)).toEqual(staked)
  expect(errors).toEqual([])
})

/** Open the Lab on Midnight Bank's first board, and note the cup values as they are painted. */
async function rigged(page: Page, id: string) {
  await page.addInitScript(() => {
    const real = crypto.getRandomValues.bind(crypto)
    crypto.getRandomValues = <T extends ArrayBufferView | null>(a: T) =>
      a instanceof Uint32Array && a.length === 1 ? (a.fill(0) as unknown as T) : real(a as never)
    const cups: string[] = Array(7).fill('')
    Object.assign(window, { cups })
    const paint = CanvasRenderingContext2D.prototype.fillText
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      if (y === 691) cups[Math.floor((x * 7) / 600)] = text
      return paint.call(this, text, x, y, ...rest)
    }
  })
  const errors = await open(page)
  expect(await painted(page)).toEqual(printed)
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await pick(page, id)
  return errors
}
const painted = (page: Page) =>
  page.evaluate(() => (window as unknown as { cups: string[] }).cups.map(Number))
const points = async (page: Page) => Number(await page.locator('#score').innerText())
/** One setup drop from this chute, with the rail tilted left or right. */
async function shoot(page: Page, chute: number, rail: number) {
  await page.keyboard.press(String(chute))
  await command(page, rail < 0 ? 'left' : 'right').click()
  await perform(page, command(page, 'drop'))
}
async function enter(page: Page, mode: string) {
  await perform(page, command(page, 'choose:' + mode))
  await expect(page.locator('#room .pb-machine')).toBeVisible()
}

test('the cups on the board, and in the Motherlode, are painted with what the twist pays', async ({
  page,
}) => {
  const errors = await rigged(page, 'dead-centre')
  const { cups } = twistById('dead-centre')!
  expect(await painted(page)).toEqual(cups)
  for (const [chute, rail] of [
    [1, -1],
    [1, -1],
    [1, -1],
    [4, 1],
  ])
    await shoot(page, chute, rail)
  await enter(page, 'motherlode')
  await perform(page, page.locator('.pb-spin'))
  await expect(page.locator('.pb-mould span')).toHaveText(cups!.map(String))
  expect(errors).toEqual([])
})

test('Steady Hands counts its nudge, and offers no arrows once it is spent', async ({ page }) => {
  const errors = await rigged(page, 'steady-hands')
  const plate = page.locator('#tracker .twist i')
  await expect(plate).toHaveText('1 nudge left')
  // The controls are drawn as the ball leaves, so read them in the same breath.
  const arrows = (way?: number) =>
    page.evaluate((way) => {
      document.querySelector<HTMLElement>('[data-cmd="drop"]')!.click()
      const seen = document.querySelectorAll('.wait [data-cmd^="nudge:"]').length
      if (way) document.querySelector<HTMLElement>(`[data-cmd="nudge:${way}"]`)!.click()
      return [seen, document.querySelectorAll('.wait [data-cmd="skip"]').length]
    }, way)
  const land = async () => {
    await page
      .locator('[data-cmd="skip"]:visible')
      .evaluateAll((nodes) => (nodes[0] as HTMLButtonElement | undefined)?.click())
    await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
    await page.waitForTimeout(200)
  }
  expect(await arrows()).toEqual([2, 1])
  await land()
  await expect(plate).toHaveText('1 nudge left')
  expect(await arrows(1)).toEqual([2, 1])
  await land()
  await expect(plate).toHaveText('No nudges left')
  expect(await arrows()).toEqual([0, 1])
  await land()
  await expect(page.locator('.balls .full')).toHaveCount(1)
  expect(errors).toEqual([])
})

test('a boosted room shows the prizes that it pays', async ({ page }) => {
  const errors = await rigged(page, 'demolition-night')
  for (const [chute, rail] of [
    [1, -1],
    [1, -1],
    [4, -1],
    [1, 1],
  ])
    await shoot(page, chute, rail)
  const setup = await points(page)
  await enter(page, 'dynamite')
  await expect(page.locator('#tracker .twist i')).toHaveText('Pays 300%')
  await perform(page, page.locator('.pb-safe').first())
  const open = await page.locator('.pb-safe .pb-prize b').allInnerTexts()
  expect(open.length).toBeGreaterThan(0)
  const shown = open.reduce((n, text) => n + Number(text), 0)
  expect(shown).toBeGreaterThan(0)
  expect(await points(page)).toBe(setup + shown)
  await expect(page.locator('.pb-tally')).toHaveText(String(shown))
  const strip = await page.locator('.pb-inventory .pb-picked:not([data-v="1"])').allInnerTexts()
  expect(strip.reduce((n, text) => n + Number(text), 0)).toBe(shown)
  // The points that pop out under the score are in front of the plate.
  await page.evaluate(() => {
    const flag = document.createElement('b')
    flag.className = 'gain'
    flag.textContent = '+120'
    flag.style.cssText = 'animation:none;pointer-events:auto'
    document.querySelector('.scorebox')!.append(flag)
  })
  const hidden = await page.locator('.scorebox .gain').evaluateAll((flags) => {
    const flag = flags.at(-1)!
    const box = flag.getBoundingClientRect()
    return document.elementFromPoint(box.x + box.width / 2, box.bottom - 2) !== flag
  })
  expect(hidden).toBe(false)
  expect(errors).toEqual([])
})

test('the plate sits in the middle of the results on a phone', async ({ page }) => {
  await rigged(page, 'short-fuse')
  for (let i = 0; i < 3; i++) await perform(page, command(page, 'drop'))
  await getaway(page)
  const centre = async (el: Locator) => {
    const box = (await el.boundingBox())!
    return box.x + box.width / 2
  }
  const plate = await centre(dialog(page).locator('.twist'))
  expect(Math.abs(plate - (await centre(command(page, 'frame:again'))))).toBeLessThan(2)
})

test('every twist leaves the controls on screen on a phone held sideways', async ({ page }) => {
  await open(page)
  for (const [width, height] of [
    [667, 375],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height })
    for (const twist of twists) {
      await command(page, 'options').click()
      await command(page, 'lab').click()
      await breathe(page)
      await command(page, 'lab:' + twist.id).click()
      await expect(page.locator('#tracker .twist b')).toHaveText(twist.name)
      for (const el of await page.locator('nav button, .launch, .tilt button, #vault, .scorebox').all()) {
        const box = (await el.boundingBox())!
        expect(box.y, twist.id).toBeGreaterThanOrEqual(-1)
        expect(box.y + box.height, twist.id).toBeLessThanOrEqual(height + 1)
      }
    }
  }
})

const labels = { today: 'Lab heist', line: 'Lab · aim line', save: 'Lab · the save' }
for (const feel of ['today', 'line', 'save'] as const)
  test('every entry in the Lab starts, and drops as the rules say: ' + feel, async ({ page }) => {
    test.setTimeout(120000)
    await initPhysics()
    const errors = await rigged(page, 'dead-centre')
    const before = await books(page)
    const list = async () => {
      await command(page, 'options').click()
      await command(page, 'lab').click()
      await breathe(page)
      await command(page, 'lab:feel-' + feel).click()
    }
    await list()
    // One of them leaves the pick to the house, and has a test of its own.
    const entries = dialog(page).locator(
      '[data-cmd^="lab:"]:not([data-cmd^="lab:feel-"], [data-cmd="lab:any"])',
    )
    const ids = await entries.evaluateAll((all) => all.map((el) => (el as HTMLElement).dataset.cmd!.slice(4)))
    expect(ids).toEqual(['readable', 'plain', ...twists.map((t) => t.id)])
    for (const id of ids) {
      // The first entry is the readable drop, wherever the switch stands.
      const own = id === 'readable' ? 'save' : feel
      const twist = twistById(id)
      const g = start(0, undefined, twist, own === 'save' ? 'save' : undefined)
      await breathe(page)
      await command(page, 'lab:' + id).click()
      await expect(dialog(page)).toHaveCount(0)
      await expect(page.locator('#best')).toHaveText(labels[own])
      await expect(page.locator('#tracker .twist b')).toHaveText(twist ? [twist.name] : [])
      // Chalk and saves are on the glass only where this feel has them, and as many as the house deals.
      const glass = page.locator('#board canvas')
      if (own === 'today') await expect(glass).not.toHaveAttribute('data-aim')
      else await expect(glass).toHaveAttribute('data-aim', /^3/)
      const said = (await glass.getAttribute('aria-label'))!.match(/Saves left: (\d)/)?.[1]
      expect(said, id).toBe(own === 'save' ? String(nudgesLeft(g)) : undefined)
      if (twist?.nudges)
        await expect(page.locator('#tracker .twist i')).toHaveText(
          own === 'save' ? '1 save left' : '1 nudge left',
        )
      await shoot(page, 3, 1)
      const { setup } = advance(g, { type: 'drop', lane: 2, rail: 1 })
      await expect(page.locator('#score'), id).toHaveText(String(setup).padStart(4, '0'))
      await list()
    }
    expect(await books(page)).toBe(before)
    expect(errors).toEqual([])
  })
