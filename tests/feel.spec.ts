import { test, expect, type Page, type Locator } from '@playwright/test'
import * as bank from '../src/bank'
import { aim } from '../src/aim'
import { hover, lead } from '../src/flight'
import { gateY, initPhysics, shoot, type Path } from '../src/physics'
import { advance, start, type Game } from '../src/rules'
import { twistById, twists } from '../src/games/twist'

// Every new table in these tests is this vault, so the pure rules can say
// what the chalk and the save ought to do on the glass.
const seed = 1
const phone = { width: 390, height: 844 }
const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const dialog = (page: Page) => page.locator('dialog[open]')
const canvas = (page: Page) => page.locator('#board canvas')
const chutes = (page: Page) => page.locator('#board button[aria-keyshortcuts]')
const score = async (page: Page) => Number((await page.locator('#score').innerText()).replace(/\D/g, ''))
const saved = (page: Page): Promise<bank.Bank> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('pb-bank') ?? 'null'))
/** Everything the game keeps: the bank, the wardrobe, each board's ledger and a heist in progress. */
const books = (page: Page) => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()))
/** What the chalk should say for a chute: its number, then the symbols it rings. */
const chalk = (g: Game, lane: number, rail = 1) =>
  [
    lane + 1,
    ...aim(shoot(seed, g.step, lane, rail, 0, g.physics))
      .pins.map((p) => p.id)
      .filter((id) => !g.tags.includes(id)),
  ].join(' ')
const rings = (said: string) => said.split(' ').length - 1
/** How high and how low a ball is while its push is on offer. */
function offered(p: Path, window: number) {
  const ys = p.frames.slice(p.gate - window, p.gate + 1).map((f) => f.y)
  return [Math.floor(Math.min(...ys)), Math.ceil(Math.max(...ys))]
}

test.beforeAll(() => initPhysics())

async function open(page: Page, reducedMotion: 'reduce' | 'no-preference' = 'reduce') {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize(phone)
  await page.emulateMedia({ reducedMotion })
  await page.addInitScript(
    ([raw, vault]) => {
      if (!localStorage.getItem('pb-bank')) localStorage.setItem('pb-bank', raw as string)
      crypto.getRandomValues = ((a: Uint32Array) => a.fill(vault as number)) as typeof crypto.getRandomValues
    },
    [bank.dump(bank.opening()), seed],
  )
  // Real time, until a test holds the clock to make its push.
  await page.clock.install()
  await page.goto('/')
  await expect(command(page, 'drop')).toBeVisible({ timeout: 30000 })
  return errors
}
async function settled(page: Page) {
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(200)
}
// One settled input, as tests/journey.spec.ts makes them.
async function perform(page: Page, control: Locator) {
  await control.click()
  await page.locator('[data-cmd="skip"]:visible').evaluateAll((nodes) => {
    if (!document.querySelector('dialog[open]')) (nodes[0] as HTMLButtonElement | undefined)?.click()
  })
  await settled(page)
}
/** Drop, and hold the page's clock at the moment the arrows come up, so a busy
 * computer cannot miss the window. Returns how low the ball hangs there. */
async function hang(page: Page) {
  // Paused a few seconds on, so that a slow round trip never asks for the past.
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5000)
  await command(page, 'drop').click()
  let low = 0
  for (let i = 0; i < 500 && !low; i++) {
    await page.clock.runFor(20)
    low = Number(await canvas(page).getAttribute('data-nudge'))
  }
  return low
}
/** Let the clock go and the ball land. One push a drop: the offer is over once it is taken. */
async function land(page: Page) {
  await page.clock.runFor(40)
  await expect(canvas(page)).not.toHaveAttribute('data-nudge')
  await page.clock.resume()
  await settled(page)
}
/** A drop pushed with the button under the board while the ball hangs. */
async function push(page: Page, way: -1 | 1) {
  const low = await hang(page)
  await command(page, 'nudge:' + way).click()
  await expect(command(page, 'nudge:' + way)).toHaveClass(/hit/)
  await land(page)
  return low
}
/** The glass showed the ball the rules scored: the same cup and the same points. */
async function agrees(page: Page, g: Game) {
  await expect(canvas(page)).toHaveAttribute('data-cup', String(g.paths[0].cup))
  await expect.poll(() => score(page), { timeout: 5000 }).toBe(g.setup)
}
async function lab(page: Page) {
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await expect(dialog(page).locator('h2')).toHaveText('The Lab')
  await expect(dialog(page).locator('.labrow')).toHaveCount(twists.length)
}
async function getaway(page: Page, g: Game) {
  await expect(dialog(page)).toContainText('Vault open!')
  await perform(page, command(page, 'choose:getaway'))
  await expect(command(page, 'drop')).toBeVisible()
  // Chalk is for picking one chute. A volley has none.
  await expect(canvas(page)).not.toHaveAttribute('data-aim')
  await perform(page, command(page, 'drop'))
  await expect(dialog(page).locator('h2')).toHaveText('Lab heist', { timeout: 15000 })
  const done = advance(advance(g, { type: 'choose', mode: 'getaway' }), {
    type: 'volley',
    rail: 1,
    wide: true,
  })
  expect(done.phase).toBe('done')
  await expect(dialog(page).locator('.total')).toHaveText(new RegExp('^' + (done.setup + done.bonus) + '\\s'))
  await expect(dialog(page)).toContainText('No chips moved and no record kept')
  return done
}

test('the readable drop: chalk to aim by, a save above the cups, and the books untouched', async ({
  page,
}) => {
  const errors = await open(page)
  const before = await books(page)
  const { chips, heists } = await saved(page)
  expect([chips, heists]).toEqual([1000, 0])
  // The game as shipped has no chalk on the glass.
  await expect(canvas(page)).not.toHaveAttribute('data-aim')

  await lab(page)
  await expect(command(page, 'lab:readable')).toContainText('The readable drop')
  await expect(command(page, 'lab:readable')).toBeInViewport({ ratio: 1 })
  await command(page, 'lab:readable').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#best')).toHaveText('Lab · the save')
  await expect(page.locator('#tracker .goal')).toContainText('Your nudge waits above the cups.')
  await expect(page.locator('#score')).toHaveText('0000')
  await expect(page.locator('#app')).toHaveAttribute('data-venue', String(seed % 5))
  await expect(page.locator('#tracker .twist')).toHaveCount(0)
  await expect(page.locator('.stake')).toHaveCount(0)
  for (const el of [page.locator('#board'), command(page, 'drop')])
    await expect(el).toBeInViewport({ ratio: 1 })

  // The chalk. Each chute's line is the shot a drop will ask for, and the
  // chosen chute says which symbols its first bounces tag.
  let g = start(seed, undefined, null, 'save')
  const said = [0, 1, 2, 3, 4].map((lane) => chalk(g, lane))
  expect(said.some((s) => rings(s) > 0)).toBe(true)
  for (const lane of [0, 1, 3, 4, 2]) {
    await chutes(page).nth(lane).click()
    await expect(canvas(page)).toHaveAttribute('data-aim', said[lane])
    await expect(canvas(page)).toHaveAttribute(
      'aria-label',
      new RegExp('The chalk line from this chute tags ' + rings(said[lane]) + ' more\\.$'),
    )
  }
  // The rail is below the line. Tilting it rubs nothing out.
  await command(page, 'left').click()
  await expect(canvas(page)).toHaveAttribute('data-aim', said[2])
  await command(page, 'right').click()
  await expect(command(page, 'right')).toHaveAttribute('aria-pressed', 'true')

  // The save. On this vault chute 3 comes down a cup right of the richer one,
  // near enough to the divider for a push to carry it over.
  const free = shoot(seed, 0, 2, 1, 0, 'save')
  const pushed = advance(g, { type: 'drop', lane: 2, rail: 1, nudge: -1 })
  const untouched = advance(g, { type: 'drop', lane: 2, rail: 1 })
  expect(pushed.paths[0].cup).toBe(untouched.paths[0].cup - 1)
  const low = await push(page, -1)
  // The arrows come up where the cup is decided, long past the printed gate.
  const [top, bottom] = offered(free, hover.lead)
  expect(top).toBeGreaterThan(gateY + 150)
  expect(low).toBeGreaterThanOrEqual(top)
  expect(low).toBeLessThanOrEqual(bottom)
  await agrees(page, pushed)
  expect(pushed.setup).not.toBe(untouched.setup)
  g = pushed

  // Follow the line for the rest: the chute that rings most. Each board is
  // chalked afresh, and the score stays the pure rules' to the point.
  while (g.phase === 'setup') {
    let best = 0
    for (const lane of [0, 1, 2, 3, 4]) {
      await chutes(page).nth(lane).click()
      await expect(canvas(page)).toHaveAttribute('data-aim', chalk(g, lane))
      if (rings(chalk(g, lane)) > rings(chalk(g, best))) best = lane
    }
    await chutes(page).nth(best).click()
    const ringed = chalk(g, best).split(' ').slice(1).map(Number)
    await perform(page, command(page, 'drop'))
    g = advance(g, { type: 'drop', lane: best, rail: 1 })
    // What was ringed is tagged.
    for (const id of ringed) expect(g.tags).toContain(id)
    await agrees(page, g)
  }
  await expect(command(page, 'raise')).toHaveCount(0)
  g = await getaway(page, g)
  expect(g.physics).toBe('save')

  // Its own buttons, with the way to the same vault on today's drop.
  const results = dialog(page)
  await expect(results.locator('button')).toHaveCount(4)
  for (const name of ['again', 'other', 'pick', 'back'])
    await expect(command(page, 'frame:' + name)).toBeVisible()
  await expect(command(page, 'frame:other')).toContainText('Same vault, other feel')
  await expect(command(page, 'frame:other')).toContainText(
    'Played with the aim line and the save. Next: today’s drop.',
  )
  await expect(command(page, 'frame:pick')).toHaveText('Pick a twist')

  // Nothing was staked and nothing is kept.
  expect(await saved(page)).toMatchObject({ chips, heists, ride: null })
  expect(await books(page)).toBe(before)
  await expect(page.locator('#chips')).toHaveText(bank.chips(chips))

  // The same vault with today's drop: no chalk, and the nudge back at the gate.
  await command(page, 'frame:other').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#best')).toHaveText('Lab heist')
  await expect(page.locator('#score')).toHaveText('0000')
  await expect(page.locator('#app')).toHaveAttribute('data-venue', String(seed % 5))
  await expect(canvas(page)).not.toHaveAttribute('data-aim')
  await expect(page.locator('#tracker .goal')).toHaveText('Tag symbols. Choose your bonus after four drops.')
  const high = await push(page, -1)
  const [above, gate] = offered(shoot(seed, 0, 2, 1), lead)
  expect(gate).toBeLessThan(gateY + 12)
  expect(high).toBeGreaterThanOrEqual(above)
  expect(high).toBeLessThanOrEqual(gate)
  await agrees(page, advance(start(seed), { type: 'drop', lane: 2, rail: 1, nudge: -1 }))

  await command(page, 'options').click()
  await command(page, 'leave').click()
  await expect(page.locator('.stake')).toBeVisible()
  expect(await saved(page)).toMatchObject({ chips, heists, ride: null })
  expect(await books(page)).toBe(before)
  expect(errors).toEqual([])
})

test('the Lab switch sets the feel of every twist, and one vault plays both ways', async ({ page }) => {
  // Full motion here: the line is drawn in, and the ball glides into its hover.
  const errors = await open(page, 'no-preference')
  const before = await books(page)
  await lab(page)
  const feel = dialog(page).locator('.feel button')
  const on = dialog(page).locator('.feel [aria-pressed="true"]')
  await expect(feel).toHaveText(['Today’s', 'Aim line', 'Line + save'])
  await expect(on).toHaveText('Today’s')
  await expect(dialog(page).locator('.feel')).toBeInViewport({ ratio: 1 })

  // Aim line only: chalk on the glass, and today's physics under it.
  await command(page, 'lab:feel-line').click()
  await expect(on).toHaveText('Aim line')
  await expect(command(page, 'lab:feel-line')).toBeFocused()
  await expect(dialog(page).locator('.labrow')).toHaveCount(twists.length)
  const twist = twistById('short-fuse')!
  await command(page, 'lab:' + twist.id).click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#best')).toHaveText('Lab · aim line')
  await expect(page.locator('#tracker .twist b')).toHaveText(twist.name)
  for (const el of [page.locator('#tracker .twist'), command(page, 'drop')])
    await expect(el).toBeInViewport({ ratio: 1 })
  let g = start(seed, undefined, twist)
  await expect(canvas(page)).toHaveAttribute('data-aim', chalk(g, 2))
  const first = advance(g, { type: 'drop', lane: 2, rail: 1, nudge: 1 })
  expect(await push(page, 1)).toBeLessThan(gateY + 12)
  await agrees(page, first)
  g = first
  while (g.phase === 'setup') {
    await expect(canvas(page)).toHaveAttribute('data-aim', chalk(g, 2))
    await perform(page, command(page, 'drop'))
    g = advance(g, { type: 'drop', lane: 2, rail: 1 })
  }
  const line = await getaway(page, g)
  await expect(dialog(page).locator('.twist b')).toHaveText(twist.name)
  await expect(command(page, 'frame:other')).toContainText('Played with the aim line. Next: today’s drop.')
  await expect(command(page, 'frame:pick')).toHaveText('Another twist')

  // The same vault and twist without the chalk. The line only draws: the same
  // inputs score the same heist.
  await command(page, 'frame:other').click()
  await expect(page.locator('#best')).toHaveText('Lab heist')
  await expect(page.locator('#tracker .twist b')).toHaveText(twist.name)
  await expect(canvas(page)).not.toHaveAttribute('data-aim')
  expect(await push(page, 1)).toBeLessThan(gateY + 12)
  await agrees(page, first)
  for (let i = 1; i < 3; i++) await perform(page, command(page, 'drop'))
  const today = await getaway(page, g)
  expect(today.setup + today.bonus).toBe(line.setup + line.bonus)
  // And the way back to the feel it was compared with.
  await expect(command(page, 'frame:other')).toContainText('Played with today’s drop. Next: the aim line.')

  // The switch is still where it was put, and the save rides along with a twist.
  await command(page, 'frame:pick').click()
  await expect(on).toHaveText('Aim line')
  await command(page, 'lab:feel-save').click()
  await expect(on).toHaveText('Line + save')
  const bridges = twistById('burned-bridges')!
  await command(page, 'lab:' + bridges.id).click()
  await expect(page.locator('#best')).toHaveText('Lab · the save')
  await expect(page.locator('#tracker .twist b')).toHaveText(bridges.name)
  g = start(seed, undefined, bridges, 'save')
  await chutes(page).nth(4).click()
  await expect(canvas(page)).toHaveAttribute('data-aim', chalk(g, 4))
  // This ball hangs right of the middle of the glass with an arrow either
  // side. A tap on the left arrow pushes left: it is read against the arrows.
  const free = shoot(seed, 0, 4, 1, 0, 'save')
  const arrow = free.frames[free.gate - hover.lead].x - 56
  expect(arrow).toBeGreaterThan(330)
  const low = await hang(page)
  expect(low).toBeGreaterThan(gateY + 150)
  const glass = (await canvas(page).boundingBox())!
  await page.mouse.click(glass.x + (glass.width * arrow) / 600, glass.y + (glass.height * low) / 720)
  await land(page)
  g = advance(g, { type: 'drop', lane: 4, rail: 1, nudge: -1 })
  expect(g.paths[0].cup).toBe(free.cup - 1)
  await agrees(page, g)
  // The chute just used is boarded up. The chalk moves to the one now picked.
  await expect(chutes(page).nth(4)).toBeDisabled()
  const next = Number(
    await page.locator('#board button[aria-pressed="true"]').getAttribute('aria-keyshortcuts'),
  )
  expect(next).not.toBe(5)
  await expect(canvas(page)).toHaveAttribute('data-aim', chalk(g, next - 1))

  // Back in the Lab the switch can be put back, and a twist plays as it always did.
  await lab(page)
  await command(page, 'lab:feel-today').click()
  await expect(on).toHaveText('Today’s')
  await command(page, 'lab:' + twist.id).click()
  await expect(page.locator('#best')).toHaveText('Lab heist')
  await expect(canvas(page)).not.toHaveAttribute('data-aim')

  await command(page, 'options').click()
  await command(page, 'leave').click()
  await expect(page.locator('#tracker .twist')).toHaveCount(0)
  await expect(page.locator('.stake')).toBeVisible()
  expect(await saved(page)).toMatchObject({ chips: 1000, heists: 0, ride: null })
  expect(await books(page)).toBe(before)
  expect(errors).toEqual([])
})
