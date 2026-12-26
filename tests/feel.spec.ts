import { test, expect, type Page, type Locator } from '@playwright/test'
import { breathe } from './support'
import * as bank from '../src/bank'
import { aim, aimY, saveAimY } from '../src/aim'
import { lead } from '../src/flight'
import { cups, gateY, initPhysics, saveGate, shoot, type Path } from '../src/physics'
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
    ...aim(shoot(seed, g.step, lane, rail, 0, g.physics), g.physics ? saveAimY : aimY)
      .pins.map((p) => p.id)
      .filter((id) => !g.tags.includes(id)),
  ].join(' ')
const rings = (said: string) => said.split(' ').length - 1
/** How high and how low a ball is while today's push is on offer. */
function offered(p: Path) {
  const ys = p.frames.slice(p.gate - lead, p.gate + 1).map((f) => f.y)
  return [Math.floor(Math.min(...ys)), Math.ceil(Math.max(...ys))]
}

test.beforeAll(() => initPhysics())

async function open(page: Page, reducedMotion: 'reduce' | 'no-preference' = 'reduce', size = phone) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize(size)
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
  await breathe(page)
}
// One settled input, as tests/journey.spec.ts makes them.
async function perform(page: Page, control: Locator) {
  await control.click()
  await page.locator('[data-cmd="skip"]:visible').evaluateAll((nodes) => {
    if (!document.querySelector('dialog[open]')) (nodes[0] as HTMLButtonElement | undefined)?.click()
  })
  await settled(page)
}
/** Hold the page's clock, so a busy computer cannot miss a window. */
const hold = async (page: Page) =>
  // Paused a few seconds on, so that a slow round trip never asks for the past.
  page.clock.pauseAt((await page.evaluate(() => Date.now())) + 5000)
/** Run a held clock until the arrows are up. Returns how low the ball hangs there. */
async function hanging(page: Page) {
  for (let i = 0; i < 500; i++) {
    await page.clock.runFor(20)
    const low = Number(await canvas(page).getAttribute('data-nudge'))
    if (low) return low
  }
  throw Error('The arrows never came up')
}
async function hang(page: Page) {
  await hold(page)
  await command(page, 'drop').click()
  return hanging(page)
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
/** Tap the glass over a cup. */
async function tap(page: Page, cup: number) {
  const glass = (await canvas(page).boundingBox())!
  await page.mouse.click(glass.x + (glass.width * (cup + 0.5)) / 7, glass.y + glass.height * 0.95)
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
  await breathe(page)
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

/** The rest of a Lab heist, dropping down one chute, to its results. */
async function finish(page: Page, g: Game, lane = 2) {
  while (g.phase === 'setup') {
    await perform(page, command(page, 'drop'))
    g = advance(g, { type: 'drop', lane, rail: 1 })
  }
  return getaway(page, g)
}

test('the readable drop: chalk to aim by, two saves above the cups, and the books untouched', async ({
  page,
}) => {
  test.setTimeout(120000)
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
  await expect(page.locator('#score')).toHaveText('0000')
  await expect(page.locator('#app')).toHaveAttribute('data-venue', String(seed % 5))
  await expect(page.locator('#tracker .twist')).toHaveCount(0)
  await expect(page.locator('.stake')).toHaveCount(0)
  for (const el of [page.locator('#board'), command(page, 'drop')])
    await expect(el).toBeInViewport({ ratio: 1 })
  // What to do here is said under the Drop button, ahead of the menu.
  const hint = page.locator('#tracker .goal')
  await expect(hint).toHaveText('The line shows the first bounces. Two saves move a ball one cup over.')
  await expect(hint).toBeInViewport({ ratio: 1 })
  const [said, menu] = [(await hint.boundingBox())!, (await page.locator('nav').boundingBox())!]
  expect(said.y + said.height).toBeLessThanOrEqual(menu.y + 1)

  // The chalk. Each chute's line is the shot a drop will ask for, and the
  // chosen chute says which symbols its first bounces tag.
  let g = start(seed, undefined, null, 'save')
  const lines = [0, 1, 2, 3, 4].map((lane) => chalk(g, lane))
  expect(lines.some((s) => rings(s) > 0)).toBe(true)
  for (const lane of [0, 1, 3, 4, 2]) {
    await chutes(page).nth(lane).click()
    await expect(canvas(page)).toHaveAttribute('data-aim', lines[lane])
    await expect(canvas(page)).toHaveAttribute(
      'aria-label',
      new RegExp(`The line from this chute tags ${rings(lines[lane])} more\\. Saves left: 2\\.$`),
    )
  }
  // The rail is below the line. Tilting it rubs nothing out.
  await command(page, 'left').click()
  await expect(canvas(page)).toHaveAttribute('data-aim', lines[2])
  await command(page, 'right').click()
  await expect(command(page, 'right')).toHaveAttribute('aria-pressed', 'true')

  // The first save. A press on the way down finds both buttons dark and spends nothing.
  const [left, right] = [command(page, 'nudge:-1'), command(page, 'nudge:1')]
  const count = page.locator('.saves span')
  await hold(page)
  await command(page, 'drop').click()
  await page.clock.runFor(400)
  for (const button of [left, right]) await expect(button).toBeDisabled()
  await page.keyboard.press('ArrowLeft')
  await expect(left).not.toHaveClass(/hit/)
  await expect(count).toContainText('2 saves')
  // The arrows come up in the mouth of a cup, long past the printed gate, and
  // each button names what its cup pays.
  const low = await hanging(page)
  expect(low).toBeGreaterThan(saveGate.y - 30)
  expect(low).toBeLessThan(saveGate.y + 10)
  const [stays, moved, other] = [0, -1, 1].map((nudge) =>
    advance(g, { type: 'drop', lane: 2, rail: 1, nudge }),
  )
  await expect(left).toHaveText(String(moved.paths[0].value))
  await expect(right).toHaveText(String(other.paths[0].value))
  await expect(command(page, 'skip')).toContainText('Keep ' + stays.paths[0].value)
  await left.click()
  await expect(left).toHaveClass(/hit/)
  await expect(count).toContainText('1 save')
  await land(page)
  await agrees(page, moved)
  expect(moved.paths[0].cup).toBe(stays.paths[0].cup - 1)
  expect(moved.setup).not.toBe(stays.setup)
  expect(moved.tags).toEqual(stays.tags)
  g = moved

  // The second is asked for on the glass, by tapping the cup next door.
  const free = shoot(seed, 1, 2, 1, 0, 'save')
  const way = cups[free.cup + 1] === undefined ? -1 : 1
  await hang(page)
  await tap(page, free.cup + way)
  await expect(count).toContainText('0 saves')
  await land(page)
  g = advance(g, { type: 'drop', lane: 2, rail: 1, nudge: way })
  await agrees(page, g)

  // Two is all. The third ball comes down without stopping, and the chalk is
  // still there to follow: whatever it rings is tagged.
  while (g.phase === 'setup') {
    await expect(canvas(page)).toHaveAttribute('aria-label', /Saves left: 0\.$/)
    let best = 0
    for (const lane of [0, 1, 2, 3, 4]) {
      await chutes(page).nth(lane).click()
      await expect(canvas(page)).toHaveAttribute('data-aim', chalk(g, lane))
      if (rings(chalk(g, lane)) > rings(chalk(g, best))) best = lane
    }
    await chutes(page).nth(best).click()
    const ringed = chalk(g, best).split(' ').slice(1).map(Number)
    await hold(page)
    await command(page, 'drop').click()
    await expect(page.locator('.nudges')).toHaveCount(0)
    for (let ms = 0; ms < 6000 && (await page.locator('#app.flight').count()); ms += 100) {
      await page.clock.runFor(100)
      await expect(canvas(page)).not.toHaveAttribute('data-nudge')
    }
    await page.clock.resume()
    await settled(page)
    g = advance(g, { type: 'drop', lane: best, rail: 1 })
    for (const id of ringed) expect(g.tags).toContain(id)
    await agrees(page, g)
  }
  await expect(command(page, 'raise')).toHaveCount(0)
  g = await getaway(page, g)
  expect(g.physics).toBe('save')

  // Its own buttons, with the way to the same vault on today's drop.
  await expect(dialog(page).locator('button')).toHaveCount(4)
  for (const name of ['again', 'other', 'pick', 'back'])
    await expect(command(page, 'frame:' + name)).toBeVisible()
  await expect(command(page, 'frame:other')).toContainText('Same vault, other feel')
  await expect(command(page, 'frame:other')).toContainText(
    'Played with the aim line and the save. Next: today’s drop.',
  )
  await expect(command(page, 'frame:pick')).toHaveText('Pick a twist')
  const readable = g.setup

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
  const [above, gate] = offered(shoot(seed, 0, 2, 1))
  expect(gate).toBeLessThan(gateY + 12)
  expect(high).toBeGreaterThanOrEqual(above)
  expect(high).toBeLessThanOrEqual(gate)
  g = advance(start(seed), { type: 'drop', lane: 2, rail: 1, nudge: -1 })
  await agrees(page, g)

  // Its result says what the balls made of the board the other way, without the luck
  // of a room. Again goes back to the feel being tried out instead of staying on today's.
  g = await finish(page, g)
  await expect(dialog(page).locator('.before')).toHaveText(
    `Doors aside, the board paid ${g.setup} now and ${readable} with the aim line and the save.`,
  )
  await expect(command(page, 'frame:again')).toContainText('Line + save')
  await command(page, 'frame:again').click()
  await expect(page.locator('#best')).toHaveText('Lab · the save')

  await command(page, 'options').click()
  await command(page, 'leave').click()
  await expect(page.locator('.stake')).toBeVisible()
  expect(await saved(page)).toMatchObject({ chips, heists, ride: null })
  expect(await books(page)).toBe(before)
  expect(errors).toEqual([])
})

test('the Lab switch sets the feel of every heist, and one vault plays both ways', async ({ page }) => {
  test.setTimeout(120000)
  // Full motion here: the line is drawn in, and the ball hops.
  const errors = await open(page, 'no-preference')
  const before = await books(page)
  await lab(page)
  const feel = dialog(page).locator('.feel button')
  const on = dialog(page).locator('.feel [aria-pressed="true"]')
  await expect(feel).toHaveText(['Today’s', 'Aim line', 'Line + save'])
  await expect(on).toHaveText('Today’s')
  await expect(dialog(page).locator('.feel')).toBeInViewport({ ratio: 1 })
  // The big button is ready for a keyboard, and moves the switch with it.
  await expect(command(page, 'lab:readable')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#best')).toHaveText('Lab · the save')
  await lab(page)
  await expect(on).toHaveText('Line + save')

  // Aim line only: chalk on the glass, and today's physics under it.
  await command(page, 'lab:feel-line').click()
  await expect(on).toHaveText('Aim line')
  await expect(command(page, 'lab:feel-line')).toBeFocused()
  await expect(dialog(page).locator('.labrow')).toHaveCount(twists.length)
  const twist = twistById('short-fuse')!
  await breathe(page)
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
  const line = await finish(page, first)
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
  const today = await finish(page, first)
  expect(today.setup + today.bonus).toBe(line.setup + line.bonus)
  // And the way back to the feel it was compared with.
  await expect(command(page, 'frame:other')).toContainText('Played with today’s drop. Next: the aim line.')
  await expect(command(page, 'frame:again')).toContainText('Aim line')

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
  const free = shoot(seed, 0, 4, 1, 0, 'save')
  const way = cups[free.cup - 1] === undefined ? 1 : -1
  await hang(page)
  await tap(page, free.cup + way)
  await land(page)
  g = advance(g, { type: 'drop', lane: 4, rail: 1, nudge: way })
  expect(g.paths[0].cup).toBe(free.cup + way)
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

  // A heist without a twist takes the switch too, so today's drop can go first
  // and the readable one second, on one vault.
  await lab(page)
  await command(page, 'lab:plain').click()
  await expect(page.locator('#best')).toHaveText('Lab heist')
  await expect(page.locator('#tracker .twist')).toHaveCount(0)
  await finish(page, start(seed))
  await expect(command(page, 'frame:other')).toContainText('Next: the aim line and the save.')
  await command(page, 'frame:other').click()
  await expect(page.locator('#best')).toHaveText('Lab · the save')
  await expect(canvas(page)).toHaveAttribute('data-aim', chalk(start(seed, undefined, null, 'save'), 2))

  await command(page, 'options').click()
  await command(page, 'leave').click()
  await expect(page.locator('#tracker .twist')).toHaveCount(0)
  await expect(page.locator('.stake')).toBeVisible()
  expect(await saved(page)).toMatchObject({ chips: 1000, heists: 0, ride: null })
  expect(await books(page)).toBe(before)
  expect(errors).toEqual([])
})

for (const [width, height, id] of [
  [390, 664, 'readable'],
  [360, 640, 'steady-hands'],
  [844, 390, 'readable'],
  // Phones held sideways, down to the smallest there are.
  [740, 360, 'readable'],
  [667, 375, 'crooked-floor'],
  [640, 360, 'steady-hands'],
  [568, 320, 'readable'],
  [1366, 768, 'crooked-floor'],
] as const)
  test(`the save shows its prices and its count at ${width} by ${height}, ${id}`, async ({ page }) => {
    const errors = await open(page, 'reduce', { width, height })
    await lab(page)
    await command(page, 'lab:feel-save').click()
    await command(page, 'lab:' + id).click()
    const twist = twistById(id) ?? null
    const g = start(seed, undefined, twist, 'save')
    // The count is chalked on the glass before the drop, whatever else has to go.
    await expect(canvas(page)).toHaveAttribute(
      'aria-label',
      new RegExp(`Saves left: ${twist?.nudges ?? 2}\\.$`),
    )
    await hang(page)
    const buttons = [command(page, 'nudge:-1'), command(page, 'nudge:1'), command(page, 'skip')]
    const pays = [-1, 1, 0].map((nudge) => {
      const p = advance(g, { type: 'drop', lane: 2, rail: 1, nudge }).paths[0]
      return ((twist?.cups ?? cups)[p.cup] * p.value) / cups[p.cup]
    })
    const boxes = []
    for (const [i, button] of buttons.entries()) {
      await expect(button).toContainText(String(pays[i]))
      // The widest price there is: the crooked floor's 200 under the neon marker.
      const { scrolls, box } = await button.evaluate((el) => {
        const price = el.querySelector('b')?.firstChild ?? el.firstChild!
        price.textContent = price.textContent!.replace(/\d+/, '400')
        return {
          scrolls: el.scrollWidth > el.clientWidth + 1,
          box: el.getBoundingClientRect().toJSON() as DOMRect,
        }
      })
      expect(scrolls, 'the price fits its button').toBe(false)
      await expect(button).toBeInViewport({ ratio: 1 })
      expect(box.height).toBeGreaterThanOrEqual(34)
      expect(box.width).toBeGreaterThanOrEqual(44)
      boxes.push(box)
    }
    // Three things to press, side by side or stacked, never on top of each other.
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1))
        expect(a.right <= b.left + 1 || b.right <= a.left + 1 || a.bottom <= b.top + 1).toBe(true)
    // Letting it go drops the ball where it hangs, and spends nothing.
    await buttons[2].click()
    await land(page)
    await agrees(page, advance(g, { type: 'drop', lane: 2, rail: 1 }))
    await expect(canvas(page)).toHaveAttribute(
      'aria-label',
      new RegExp(`Saves left: ${twist?.nudges ?? 2}\\.$`),
    )
    expect(errors).toEqual([])
  })

test('a double tap on Drop does not skip the ride, and a tap on the glass is not taken back', async ({
  page,
}) => {
  // The ordinary game, chips and all.
  await open(page)
  await hold(page)
  await command(page, 'drop').click()
  const thumb = (await command(page, 'skip').boundingBox())!
  const [x, y] = [thumb.x + thumb.width / 2, thumb.y + thumb.height / 2]
  await page.clock.runFor(130)
  await page.mouse.click(x, y)
  await page.clock.runFor(130)
  await page.mouse.click(x, y)
  await page.clock.runFor(60)
  // Still the first of the four balls, and still on its way down.
  await expect(page.locator('.balls .full')).toHaveCount(4)
  await expect(page.locator('#app')).toHaveClass(/flight/)
  await expect(canvas(page)).not.toHaveAttribute('data-cup')
  // The nudge is still there to be used. This one is asked for on the glass.
  await hanging(page)
  await tap(page, 1)
  await expect(command(page, 'nudge:-1')).toHaveClass(/hit/)
  // The page goes away before the ball is down. The push has been written down.
  await page.reload()
  const pushed = advance(start(seed), { type: 'drop', lane: 2, rail: 1, nudge: -1 })
  expect(pushed.setup).not.toBe(advance(start(seed), { type: 'drop', lane: 2, rail: 1 }).setup)
  await expect.poll(() => score(page), { timeout: 30000 }).toBe(pushed.setup)
  // A moment later Skip is Skip.
  await hold(page)
  await command(page, 'drop').click()
  await page.clock.runFor(450)
  await command(page, 'skip').click()
  await expect(canvas(page)).toHaveAttribute('data-cup', /\d/)
})

test('an arrow key that comes too late for a save does not tilt the rail', async ({ page }) => {
  await open(page)
  await lab(page)
  await command(page, 'lab:readable').click()
  await hang(page)
  // Left alone, the ball is in its cup and the board handed back before half a second is out.
  let ms = 0
  for (; await page.locator('#app.flight').count(); ms += 20) await page.clock.runFor(20)
  expect(ms).toBeLessThan(2100)
  await page.keyboard.press('ArrowLeft')
  await expect(command(page, 'right')).toHaveAttribute('aria-pressed', 'true')
  await page.clock.runFor(700)
  await page.keyboard.press('ArrowLeft')
  await expect(command(page, 'left')).toHaveAttribute('aria-pressed', 'true')
})
