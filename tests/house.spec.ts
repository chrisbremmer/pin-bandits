import { test, expect, type Page } from '@playwright/test'
import * as bank from '../src/bank'
import { version } from '../src/challenge'
import { chance, often, plays } from '../src/games/odds'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { site } from '../src/tricks'

// What the chip table says at the end of a heist, when the buy-in is gone and when it is not.
test.use({ viewport: { width: 390, height: 844 } })
const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const dialog = (page: Page) => page.locator('dialog[open]')
const total = (g: Game) => g.setup + g.bonus
const drops = (...all: number[][]): Action[] =>
  all.map(([lane, rail]) => ({ type: 'drop', lane, rail, nudge: 0 }))
const choose: Action = { type: 'choose', mode: 'getaway' }
const play = (seed: number, actions: Action[]) => actions.reduce(advance, start(seed))
const net = (g: Game) => bank.quote({ seed: g.seed, stake: 100, raised: false }, total(g)).net

test.beforeAll(() => initPhysics())

interface Heard {
  cues: string[]
  said: string[]
  banners: number
}
/** A heist for 100 chips as far as `actions`, and everything that cheers from here on. */
async function table(page: Page, seed: number, actions: Action[], still = true) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: still ? 'reduce' : 'no-preference' })
  await page.addInitScript(
    ([purse, run]) => {
      localStorage.setItem('pb-bank', purse)
      localStorage.setItem('pb-run', run)
    },
    [
      bank.dump({
        ...bank.opening(),
        heists: 5,
        chips: 900,
        seen: [seed],
        ride: { seed, stake: 100, raised: false },
      }),
      JSON.stringify({ version, seed, actions }),
    ],
  )
  await page.goto('/')
  await expect(page.locator('#app')).toHaveAttribute('data-phase', play(seed, actions).phase, {
    timeout: 30000,
  })
  await page.evaluate(async () => {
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
        // Everything the chase calls out over the road.
        if (node.classList?.contains('pb-flag')) heard.said.push(node.textContent!)
      }
    }).observe(document, { childList: true, subtree: true })
  })
  return errors
}
/** Only what cheers. A tick, a coin in a cup or a “Rats!” does not. */
const cheers = async (page: Page) => {
  const { cues, said, banners } = await page.evaluate(() => (window as unknown as { heard: Heard }).heard)
  return {
    cues: cues.filter((cue) => ['win', 'fanfare', 'coin'].includes(cue)),
    said: said.filter((word) => !['Rats!', 'Yikes!'].includes(word)),
    banners,
  }
}

for (const [what, seed, before, wide, rail] of [
  ['loses its buy-in', 1, drops([4, -1], [3, -1], [0, 1], [4, -1]), false, -1],
  ['wins', 0, drops([0, -1], [3, -1], [1, -1], [2, 1]), true, 1],
] as const)
  test(`a heist that ${what} ends that way, whatever its last three balls paid`, async ({ page }) => {
    const actions = [...before, choose],
      last = play(seed, [...actions, { type: 'volley', rail, wide }]),
      wins = what === 'wins'
    // A last play this big has a ribbon of its own on any other table.
    expect(last.bonus).toBeGreaterThanOrEqual(220)
    expect(Math.sign(net(last))).toBe(wins ? 1 : -1)
    const errors = await table(page, seed, actions)
    await command(page, wide ? 'wide' : 'tight').click()
    await page.keyboard.press(rail < 0 ? 'ArrowLeft' : 'ArrowRight')
    await page.waitForTimeout(300)
    await command(page, 'drop').click()
    await page.waitForTimeout(450)
    await page
      .locator('.skip:visible')
      .click({ timeout: 1000 })
      .catch(() => {})
    // The count is on the glass before the card is.
    await expect(page.locator('#score')).toHaveText(String(total(last)).padStart(4, '0'), { timeout: 15000 })
    await expect(dialog(page).locator('.paid')).toHaveClass(wins ? /win/ : /loss/, { timeout: 15000 })
    if (wins) {
      const { cues, said, banners } = await cheers(page)
      expect([cues[0], said.length, banners]).toEqual(['fanfare', 1, 1])
    } else {
      await expect(dialog(page)).toContainText('The house wins')
      expect(await cheers(page)).toEqual({ cues: [], said: [], banners: 0 })
    }
    expect(errors).toEqual([])
  })

test('a chase that gets away and still loses the buy-in says what the lead paid, and no more', async ({
  page,
}) => {
  test.setTimeout(60000)
  const roads: Action[] = [2, 2, 2].map((lane) => ({ type: 'steer', lane })),
    actions = [...drops([0, -1], [3, -1], [1, -1], [2, 1]), choose, { type: 'chase' } as Action],
    last = play(0, [...actions, ...roads])
  expect(last.events.some((e) => e.label === 'Clean escape')).toBe(true)
  expect(net(last)).toBeLessThan(0)
  const errors = await table(page, 0, [...actions, ...roads.slice(0, 2)], false)
  await page.locator('.pb-lane').nth(2).click()
  await expect(page.locator('#room')).toContainText('End of the road', { timeout: 30000 })
  await expect(dialog(page).locator('.paid')).toHaveClass(/loss/, { timeout: 15000 })
  const { cues, said, banners } = await cheers(page)
  expect([cues, banners]).toEqual([[], 0])
  expect(said).toContainEqual(expect.stringMatching(/^Lead \+\d+$/))
  expect(said.join()).not.toMatch(/Escape|escape/)
  expect(errors).toEqual([])
})

test('a long lead stands clear of the mirror on a phone, with what it would pay', async ({ page }) => {
  // The first board on which Turbo has pulled a length ahead with a fork still to come.
  const ahead = (g: Game): Game | undefined =>
    g.phase === 'done'
      ? undefined
      : g.chase.gap > 2
        ? g
        : [0, 1, 2].map((lane) => ahead(advance(g, { type: 'steer', lane }))).find(Boolean)
  const way = [...drops([0, -1], [3, -1], [1, -1], [2, 1]), choose, { type: 'chase' } as Action]
  let seed = 0,
    at: Game | undefined
  while (!(at = ahead(play(seed, way)))) seed++
  const errors = await table(page, seed, at.actions)
  await expect(page.locator('.pb-gap .lit')).toHaveCount(3)
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: width * 2 })
    const [lead, glass] = await Promise.all([
      page.locator('.pb-gap').boundingBox(),
      page.locator('.pb-drive canvas').boundingBox(),
    ])
    // The mirror is painted, and takes the middle two fifths of the picture and its frame.
    expect(lead!.x, String(width)).toBeGreaterThan(glass!.x + glass!.width * 0.706)
    expect(lead!.x + lead!.width).toBeLessThan(glass!.x + glass!.width)
  }
  expect(errors).toEqual([])
})

test('a tap on the glass nudges the ball without a jolt, as it always has, and a refresh keeps it', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, { jolts: 0 })
    navigator.vibrate = () => !!++(window as unknown as { jolts: number }).jolts
  })
  const errors = await table(page, 1, drops([4, -1]), false)
  const jolts = () => page.evaluate(() => (window as unknown as { jolts: number }).jolts)
  const run = () => page.evaluate(() => JSON.parse(localStorage.getItem('pb-run')!).actions)
  const glass = page.locator('#board canvas')
  await command(page, 'drop').click()
  await expect(glass).toHaveAttribute('data-nudge', /./, { timeout: 15000 })
  const box = (await glass.boundingBox())!
  await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.6)
  await expect.poll(async () => (await run())[1].nudge).toBe(-1)
  expect(await jolts()).toBe(0)
  await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 15000 })
  // The arrows beside Drop have one, and that has not changed either.
  await page.waitForTimeout(300)
  await command(page, 'drop').click()
  await expect(glass).toHaveAttribute('data-nudge', /./, { timeout: 15000 })
  await page.keyboard.press('ArrowRight')
  await expect.poll(jolts).toBe(1)
  expect(errors).toEqual([])
})

test('the doors say how often each brings the buy-in back, once somebody has seen the prototypes', async ({
  page,
}) => {
  const before = drops([4, -1], [3, -1], [0, 1], [4, -1]),
    g = play(1, before),
    even = bank.breakEven(bank.tableFor(100)) - g.setup,
    getaway = command(page, 'choose:getaway')
  expect(even).toBeGreaterThan(0)
  const errors = await table(page, 1, before)
  // The game that everybody has: what a room is like, and no numbers.
  await expect(dialog(page).locator('h2')).toHaveText('Vault open!')
  await expect(getaway).toContainText('Three-ball volley, a precision job or a police chase.')
  await expect(dialog(page)).not.toContainText('Counted over')

  await page.addInitScript(() => localStorage.setItem('pb-preview', 'away'))
  await page.reload()
  await expect(dialog(page).locator('h2')).toHaveText('Vault open!', { timeout: 30000 })
  await expect(getaway.locator('small')).toHaveText(
    `Gets your chips back ${often(chance('getaway', site(1), null, even))}.`,
  )
  // They stand with the one chance to double, before anybody takes it.
  await expect(command(page, 'raise')).toBeVisible()
  await expect(dialog(page)).toContainText(`Counted over ${plays.toLocaleString('en-US')} plays of each room`)
  expect(errors).toEqual([])
})
