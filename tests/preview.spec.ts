import { test, expect, type Page } from '@playwright/test'

// The door to the 3.0 prototypes, as somebody meets it who opens the address on a
// phone for the first time. What is behind each button has a file of its own.
test.use({ storageState: { cookies: [], origins: [] }, viewport: { width: 390, height: 844 } })

const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const dialog = (page: Page) => page.locator('dialog[open]')
const heading = (page: Page) => dialog(page).locator('h2').first()
const card = (page: Page) => page.locator('dialog[open] .bill')
const act = (page: Page, id: string) => card(page).locator(`.act[data-cmd="${id}"]`)
/** The ticket on the cabinet, and the one on a card that cannot be closed. */
const ticket = (page: Page) => page.locator('#vault > .pass')
const pinned = (page: Page) => page.locator('dialog[open] > .pass')
const glass = (page: Page) => page.locator('#board canvas')
/** Where the drop feel stands, on the Lab's card. */
const on = (page: Page) => dialog(page).locator('.feel button[aria-pressed="true"]')
const kept = (page: Page) => page.evaluate(() => Object.keys(localStorage).sort())

async function open(page: Page, address = '/#preview') {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(address)
  await expect(command(page, 'drop')).toBeAttached({ timeout: 30000 })
  return errors
}
/** A card that has just come up is deaf for a moment, and so is the table under it. */
const settled = (page: Page) =>
  expect(page.locator('dialog[open] > [inert], #controls[inert]')).toHaveCount(0)
/** Back to the card by the ticket on the cabinet. */
async function back(page: Page) {
  await settled(page)
  await ticket(page).click()
  await expect(card(page)).toBeVisible()
}
async function job(page: Page, whose = 'tonight') {
  await act(page, 'job:' + whose).click()
  await expect(heading(page)).toHaveText('The Job')
  await settled(page)
}

test('the address opens a card with tonight’s job in red on top, and the rest in the order to try them', async ({
  page,
}) => {
  const errors = await open(page)
  await expect(heading(page)).toHaveText('Pin Bandits 3.0')
  const acts = card(page).locator('.act')
  await expect(acts.locator('b')).toHaveText([
    'Tonight’s job',
    'A job of your own',
    'Today’s Vault',
    'Readable drop',
    'The Lab',
  ])
  for (const button of await acts.all()) {
    await expect(button.locator('small')).toHaveText(/\w{3}.*\.$/)
    // A thumb finds it, and the whole card is there without a scroll.
    await expect(button).toBeInViewport({ ratio: 1 })
    expect((await button.boundingBox())!.height).toBeGreaterThan(60)
  }
  await expect(card(page).locator('.act.red b')).toHaveText('Tonight’s job')
  await expect(card(page).locator('p').first()).toHaveText(
    'None of this is for chips. Start with tonight’s job.',
  )
  // Whole on a phone, between the bars of its browser, on its side and on a laptop.
  for (const [width, height] of [
    [390, 844],
    [390, 664],
    [844, 390],
    [667, 375],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height })
    const over = await dialog(page).evaluate((d) => [
      d.scrollWidth - d.clientWidth,
      d.scrollHeight - d.clientHeight,
    ])
    expect(
      over.every((n) => n <= 1),
      `nothing to scroll at ${width}x${height}: ` + over,
    ).toBe(true)
  }
  // The address has done its work, so a reload is a reload and not another card.
  expect(new URL(page.url()).hash).toBe('')
  expect(errors).toEqual([])
})

test('Today’s Vault says in one line on the card why it is shut', async ({ page }) => {
  // What it is like with a league to play in is in together.spec.ts.
  const errors = await open(page)
  const today = act(page, 'today:open')
  await expect(today.locator('em')).toHaveText('No league is running here: npm run pb3 starts one.')
  await expect(today).toBeDisabled()
  await page.route('**/api/league', (route) => route.fulfill({ json: { version: 'any', day: 20812 } }))
  await dialog(page).locator('[data-cmd="close"]').click()
  await back(page)
  await expect(today).toBeEnabled()
  await expect(today.locator('em')).toHaveCount(0)
  // In the league of a real crew nobody is played by the computer.
  await expect(today.locator('small')).not.toContainText('computer')
  expect(errors).toEqual([])
})

test('each button reaches its prototype, and the ticket leads back from there', async ({ page }) => {
  test.setTimeout(90000)
  const errors = await open(page)

  // A job of one's own, for somebody who can play already: it opens on the middle scale. The
  // Job's cards have no way to close them, so the ticket is on the card.
  await job(page, 'own')
  await expect(command(page, 'job:tier:1')).toHaveAttribute('aria-pressed', 'true')
  await expect(command(page, 'job:tier:1')).toContainText('Journeyman')
  await pinned(page).click()
  await expect(card(page)).toBeVisible()
  // Tonight's is the same for everybody.
  await job(page)
  await expect(command(page, 'job:start')).toHaveText('Tonight’s job')
  await command(page, 'job:start').click()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 3')
  await expect(dialog(page)).toHaveCount(0)
  await back(page)

  // The Lab. The Job has its own door, and is not in here again.
  await act(page, 'lab').click()
  await expect(heading(page)).toHaveText('The Lab')
  await expect(dialog(page).locator('.jobcard')).toHaveCount(0)
  await dialog(page).locator('[data-cmd="close"]').click()
  await back(page)
  await act(page, 'lab:readable').click()
  await expect(page.locator('#best')).toHaveText('Lab · the save')
  await expect(glass(page)).toHaveAttribute('data-aim', /^3/)
  await back(page)
  await act(page, 'lab').click()
  await command(page, 'lab:moonshine-run').click()
  await expect(page.locator('#tracker .twist b')).toHaveText('Moonshine Run')
  await back(page)

  // Closing the card gives back the heist behind it, and the Job is where it was left.
  await dialog(page).locator('[data-cmd="close"]').click()
  await expect(page.locator('#tracker .twist b')).toHaveText('Moonshine Run')
  await back(page)
  await expect(act(page, 'job:tonight').locator('em')).toHaveText('It waits at vault 1 of 3.')
  await act(page, 'job:tonight').click()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 3')
  await expect(dialog(page)).toHaveCount(0)
  expect(errors).toEqual([])
})

test('tonight’s job and one of your own each keep their place behind their own button', async ({ page }) => {
  test.setTimeout(90000)
  const errors = await open(page)
  const at = (id: string) => act(page, 'job:' + id).locator('em')
  await expect(card(page).locator('em').filter({ hasText: 'Vault' })).toHaveCount(0)
  await job(page, 'own')
  await command(page, 'job:start').click()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 5')
  await back(page)
  await expect(at('own')).toHaveText('It waits at vault 1 of 5.')
  await expect(at('tonight')).toHaveCount(0)
  // Somebody who has begun knows where to start.
  await expect(card(page).locator('p').first()).toHaveText('None of this is for chips.')

  // The one puts the other down and never ends it, and a refresh knows both.
  await job(page)
  await command(page, 'job:start').click()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 3')
  await page.reload()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 3', { timeout: 30000 })
  await back(page)
  await expect(at('own')).toHaveText('It waits at vault 1 of 5.')
  await expect(at('tonight')).toHaveText('It waits at vault 1 of 3.')
  await act(page, 'job:own').click()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 5')
  await expect(dialog(page)).toHaveCount(0)
  await back(page)
  await act(page, 'job:tonight').click()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 3')
  await expect(dialog(page)).toHaveCount(0)
  expect(errors).toEqual([])
})

test('one visit leaves a ticket on the cabinet, until it is put away', async ({ page }) => {
  const errors = await open(page)
  await dialog(page).locator('[data-cmd="close"]').click()
  await expect(ticket(page)).toBeInViewport({ ratio: 0.95 })
  // It hangs beside the glass and covers nothing that is pressed.
  const at = (await ticket(page).boundingBox())!,
    pane = (await glass(page).boundingBox())!
  expect(at.x).toBeGreaterThan(pane.x + pane.width - 2)
  for (const el of await page.locator('nav button, .launch, .tilt button, .scorebox').all()) {
    const b = (await el.boundingBox())!
    expect(
      b.x >= at.x + at.width || b.x + b.width <= at.x || b.y >= at.y + at.height || b.y + b.height <= at.y,
    ).toBe(true)
  }

  await page.reload()
  await expect(ticket(page)).toBeVisible({ timeout: 30000 })
  // Only the game's own first card, which this player had not seen yet.
  await expect(card(page)).toHaveCount(0)
  await dialog(page).locator('[data-cmd="close"].red').click()
  await expect(dialog(page)).toHaveCount(0)
  await ticket(page).click()
  await command(page, 'preview:away').click()
  await expect(card(page)).toContainText('An address ending in #preview brings it back.')
  await dialog(page).locator('[data-cmd="close"]').click()
  await expect(ticket(page)).toHaveCount(0)
  // Without the ticket the Lab is the way to the Job again.
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await expect(dialog(page).locator('.jobcard')).toBeVisible()
  await page.reload()
  await expect(command(page, 'drop')).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.pass')).toHaveCount(0)

  // The address typed over a running game does what it does in a new tab.
  await page.evaluate(() => (location.hash = '#preview'))
  await expect(card(page)).toBeVisible()
  await expect(ticket(page)).toHaveCount(1)
  expect(errors).toEqual([])
})

test('without that address there is no ticket, no card and nothing written down', async ({ page }) => {
  const errors = await open(page, '/')
  // The game's own first card, as it always was.
  await expect(dialog(page).locator('.intro')).toBeVisible()
  await expect(command(page, 'preview')).toHaveCount(0)
  await dialog(page).locator('[data-cmd="close"].red').click()
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await expect(on(page)).toHaveText('Today’s')
  // A card without a way to close it is where a ticket would be pinned.
  await command(page, 'job').click()
  await expect(heading(page)).toHaveText('The Job')
  await settled(page)
  await command(page, 'job:turn:own').click()
  await expect(command(page, 'job:tier:0')).toHaveAttribute('aria-pressed', 'true')
  await expect(command(page, 'preview')).toHaveCount(0)
  expect((await kept(page)).filter((key) => ['pb-preview', 'pb-feel'].includes(key))).toEqual([])
  await page.reload()
  await expect(page.locator('dialog[open] h2, .launch').first()).toBeVisible({ timeout: 30000 })
  await expect(page.locator('.pass')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('the drop feel is one setting for the Job and the Lab, and it is remembered', async ({ page }) => {
  test.setTimeout(90000)
  const errors = await open(page)
  // It is in the Lab and nowhere else.
  await expect(card(page).locator('.feel')).toHaveCount(0)
  await act(page, 'lab').click()
  await expect(on(page)).toHaveText('Aim line')
  await dialog(page).locator('[data-cmd="close"]').click()
  await back(page)
  await job(page)
  await command(page, 'job:start').click()
  await expect(glass(page)).toHaveAttribute('data-aim', /^3/)

  // The switch takes the line off the vault on the table, and off the next one.
  await back(page)
  await act(page, 'lab').click()
  await command(page, 'lab:feel-today').click()
  await expect(on(page)).toHaveText('Today’s')
  await dialog(page).locator('[data-cmd="close"]').click()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 3')
  await expect(glass(page)).not.toHaveAttribute('data-aim')
  await page.reload()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 3', { timeout: 30000 })
  await expect(glass(page)).not.toHaveAttribute('data-aim')

  // The Lab goes by it as well.
  await back(page)
  await act(page, 'lab').click()
  await expect(on(page)).toHaveText('Today’s')
  await command(page, 'lab:plain').click()
  await expect(page.locator('#best')).toHaveText('Lab heist')
  await back(page)
  await act(page, 'lab').click()
  await command(page, 'lab:feel-save').click()
  await expect(on(page)).toHaveText('Line + save')
  await command(page, 'lab:feel-line').click()
  await command(page, 'lab:plain').click()
  await expect(page.locator('#best')).toHaveText('Lab · aim line')

  // The readable drop is there to show the save, and leaves the switch where it is.
  await back(page)
  await act(page, 'lab').click()
  await command(page, 'lab:readable').click()
  await expect(page.locator('#best')).toHaveText('Lab · the save')
  await back(page)
  await act(page, 'lab').click()
  await expect(on(page)).toHaveText('Aim line')
  expect(errors).toEqual([])
})
