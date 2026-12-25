import { readFileSync } from 'node:fs'
import { test, expect, type Page, type Locator } from '@playwright/test'
import * as bank from '../src/bank'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { gadget } from '../src/games/kit'
import { allows } from '../src/games/twist'
import { venues } from '../src/tricks'
import * as job from '../src/job'
import { reader } from '../worker/shots'

const phone = { width: 390, height: 844 }
/** The job every test here plays: the page's dice are loaded to deal this one. */
const seed = 2026
// Every shot of every board, worked out ahead: the page deals its vaults from the same table.
const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
const n = (x: number) => x.toLocaleString('en-US')
const pad = (x: number) => String(x).padStart(4, '0')
const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const dialog = (page: Page) => page.locator('dialog[open]')
const plate = (page: Page) => page.locator('#tracker .jobplate')
const saved = (page: Page): Promise<bank.Bank> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('pb-bank') ?? 'null'))
/** Everything the game keeps but the job itself: the bank, the wardrobe, each board's ledger. */
const books = (page: Page) =>
  page.evaluate(() =>
    JSON.stringify(
      Object.entries(localStorage)
        .filter(([key]) => key !== 'pb-job')
        .sort(),
    ),
  )
const sheet = (page: Page): Promise<job.Sheet> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('pb-job') ?? '{}').sheet)
/** How many win banners the page has shown. */
const banners = (page: Page) => page.evaluate(() => (window as unknown as { banners: number }).banners)

test.beforeAll(() => initPhysics())

async function open(page: Page, hash = '#job', still = true) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize(phone)
  if (still) await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript(
    ([raw, dealt]) => {
      if (!localStorage.getItem('pb-bank')) localStorage.setItem('pb-bank', raw as string)
      // Every board and every job drawn on this page is the same one.
      const draw = crypto.getRandomValues.bind(crypto) as (into: unknown) => unknown
      crypto.getRandomValues = ((into: unknown) => {
        if (into instanceof Uint32Array && into.length === 1) into[0] = dealt as number
        else draw(into)
        return into
      }) as typeof crypto.getRandomValues
      const seen = window as unknown as { banners: number }
      seen.banners = 0
      new MutationObserver((changes) => {
        for (const { addedNodes } of changes)
          for (const node of addedNodes) if ((node as Element).classList?.contains('flair')) seen.banners++
      }).observe(document, { childList: true, subtree: true })
    },
    [bank.dump(bank.opening()), seed] as const,
  )
  await page.goto('/' + hash)
  await expect(hash === '#job' ? dialog(page).locator('h2') : command(page, 'drop')).toBeVisible({
    timeout: 30000,
  })
  return errors
}
// One settled input, as tests/journey.spec.ts makes them.
async function perform(page: Page, control: Locator) {
  await control.click()
  await page.locator('[data-cmd="skip"]:visible').evaluateAll((nodes) => {
    if (!document.querySelector('dialog[open]')) (nodes[0] as HTMLButtonElement | undefined)?.click()
  })
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(200)
}
/** A whole heist on a vault, worked out from the rules: four drops without a
 * nudge, each the best or the worst the vault allows next, then the Getaway. */
function line(v: job.Vault, best = true): Game {
  let g = start(v.seed, undefined, v.twist)
  while (g.phase === 'setup') {
    let pick: Game | undefined
    for (let lane = 0; lane < 5; lane++)
      for (const rail of [-1, 1]) {
        if (!allows(g, lane, 0)) continue
        const h = advance(g, { type: 'drop', lane, rail })
        if (!pick || (best ? h.setup > pick.setup : h.setup < pick.setup)) pick = h
      }
    g = pick!
  }
  return (
    [
      { type: 'choose', mode: 'getaway' },
      { type: 'volley', wide: true, rail: 1 },
    ] as Action[]
  ).reduce(advance, g)
}
/** Plays inputs `from` to `to` of a worked-out heist on the vault on the table,
 * checking the score on the board against the rules after each one. */
async function play(page: Page, v: job.Vault, g: Game, from = 0, to = g.actions.length) {
  let now = g.actions.slice(0, from).reduce(advance, start(v.seed, undefined, v.twist))
  for (const a of g.actions.slice(from, to)) {
    now = advance(now, a)
    if (a.type === 'choose') {
      await expect(dialog(page)).toContainText('Vault open!')
      // Nothing is staked, so there is nothing to double.
      await expect(command(page, 'raise')).toHaveCount(0)
      await perform(page, command(page, 'choose:' + a.mode))
      continue
    }
    await expect(command(page, 'drop')).toBeVisible()
    if (a.type === 'drop') await page.keyboard.press(String(a.lane + 1))
    const side = a.type !== 'drop' || a.rail > 0 ? 'right' : 'left'
    await page.keyboard.press(side === 'left' ? 'ArrowLeft' : 'ArrowRight')
    await expect(command(page, side)).toHaveAttribute('aria-pressed', 'true')
    await perform(page, command(page, 'drop'))
    await expect(page.locator('#score')).toHaveText(pad(now.setup + now.bonus))
    if (now.phase === 'setup')
      await expect(plate(page).locator('.climb strong')).toHaveText(`${n(now.setup)} / ${n(v.target)}`)
  }
  return now
}
/** From the tier card to the first vault's job sheet. */
async function begin(page: Page, tier: number) {
  await expect(dialog(page).locator('h2')).toHaveText('The Job')
  await expect(dialog(page).locator('.tier')).toHaveCount(job.tiers.length)
  await command(page, 'job:tier:' + tier).click()
  await expect(dialog(page).locator('h2')).toHaveText('Telegram')
  const s = await sheet(page)
  expect([s.seed, s.tier, s.state, s.stop]).toEqual([seed, tier, 'vault', 0])
  return s
}

test('a job plays from the telegram to the front page on a phone, through a refresh, and leaves the books alone', async ({
  page,
}) => {
  test.setTimeout(300000)
  const errors = await open(page)
  const before = await books(page)
  const { chips, heists } = await saved(page)
  expect([chips, heists]).toEqual([1000, 0])
  const untouched = async () => {
    expect(await saved(page)).toMatchObject({ chips, heists, ride: null })
    expect(await books(page)).toBe(before)
  }

  // Every scale says what it asks before it is picked.
  for (const [i, t] of job.tiers.entries()) {
    await expect(command(page, 'job:tier:' + i)).toContainText(t.name)
    await expect(command(page, 'job:tier:' + i)).toContainText(
      `First vault near ${n(t.targets[0])}, last near ${n(t.targets[4])}`,
    )
  }
  await expect(dialog(page)).toContainText('No chips in, no chips out, no clock.')
  let s = await begin(page, 0)
  const plan = job.tour(seed, 0)
  const first = job.vault(s, cased)

  // The telegram names a first drop, and what it says is true.
  const tip = job.tip(first)
  expect(tip.nudge).toBe(0)
  await expect(dialog(page).locator('.tip')).toHaveText(
    `FIRST CALL ${venues[first.venue].name.toUpperCase()} STOP CHUTE ${tip.lane + 1} RAIL ${tip.rail < 0 ? 'LEFT' : 'RIGHT'} NO NUDGE PAYS ${tip.points} ON THE FIRST DROP STOP NO FIRST DROP THERE PAYS MORE STOP`,
  )
  await command(page, 'job:next').click()

  // The job sheet: five stops with their targets, both contracts, nothing scored yet.
  await expect(dialog(page).locator('h2')).toHaveText('Job sheet')
  const stops = dialog(page).locator('.stops li:not(.head)')
  await expect(stops).toHaveCount(job.stops)
  for (const [i, at] of plan.entries()) {
    await expect(stops.nth(i).locator('span')).toHaveText(venues[at.venue].name)
    await expect(stops.nth(i).locator('em')).toHaveText(n(at.target))
    await expect(stops.nth(i).locator('small i')).toHaveText(at.contract ? [at.contract.name] : [])
  }
  await expect(dialog(page).locator('.bells')).toContainText('0 of 3. The third ends the job.')
  await expect(dialog(page).locator('.sum strong')).toHaveText('0')
  await expect(command(page, 'job:next')).toHaveText('Open vault 1 · ' + venues[first.venue].name)
  await command(page, 'job:next').click()

  // Vault one: the target is printed before the first drop, and nothing is bought into.
  await expect(dialog(page)).toHaveCount(0)
  await expect(plate(page).locator('b')).toHaveText('Vault 1 of 5')
  await expect(plate(page)).toContainText('Alarms 0 / 3')
  await expect(plate(page)).toContainText('Ringed symbol +150. Framed cup +200.')
  await expect(plate(page).locator('.climb strong')).toHaveText(`0 / ${n(first.target)}`)
  await expect(page.locator('#best')).toHaveText('Target ' + n(first.target))
  await expect(page.locator('#app')).toHaveAttribute('data-venue', String(first.venue))
  await expect(page.locator('.stake')).toHaveCount(0)
  for (const el of [plate(page), command(page, 'drop')]) await expect(el).toBeInViewport({ ratio: 1 })
  expect(new URL(page.url()).hash).toBe('#job')

  // A line worked out from the rules cracks it, and its first drop is the telegram's.
  let g = line(first)
  expect(g.actions[0]).toEqual({ type: 'drop', lane: tip.lane, rail: tip.rail })
  expect(g.setup + g.bonus).toBeGreaterThanOrEqual(first.target)
  await play(page, first, g, 0, 1)
  await expect(page.locator('#score')).toHaveText(pad(tip.points))
  await play(page, first, g, 1)
  let total = g.setup + g.bonus
  await expect(dialog(page).locator('h2')).toHaveText('Vault cracked')
  await expect(dialog(page).locator('.total')).toHaveText(n(total) + ' PTS')
  await expect(dialog(page)).toContainText(
    `Target ${n(first.target)}. Cleared by ${n(total - first.target)}.`,
  )
  // A cracked vault may celebrate its last ball. See the alarms below for one that may not.
  expect(await banners(page)).toBeGreaterThan(0)
  const lines = await dialog(page).locator('.line strong').allTextContents()
  expect(lines.reduce((sum, text) => sum + Number(text.replace(/\D/g, '')), 0)).toBe(total)
  await untouched()

  // One of three gadgets, each with what it would have paid on the vault just cracked.
  await command(page, 'job:next').click()
  await expect(dialog(page).locator('h2')).toHaveText('Pick a gadget')
  await expect(dialog(page)).toContainText(
    'These are 3 of the 12 you do not hold, each as likely to turn up as any other.',
  )
  s = await sheet(page)
  expect(s.state).toBe('offer')
  const cards = job.offer(s)
  await expect(dialog(page).locator('.gadget')).toHaveCount(3)
  for (const [i, id] of cards.entries()) {
    const card = dialog(page).locator('.gadget').nth(i)
    await expect(card).toHaveAttribute('data-cmd', 'job:take:' + id)
    await expect(card.locator('b')).toHaveText(gadget(id)!.name)
    await expect(card.locator('span')).toHaveText(gadget(id)!.text)
    await expect(card.locator('small')).toHaveText(
      'On the vault you just cracked: +' + n(job.wouldPay(first, g.actions, id)),
    )
  }
  // A refresh on a card comes back to that card.
  await page.reload()
  await expect(dialog(page).locator('h2')).toHaveText('Pick a gadget', { timeout: 30000 })
  await expect(dialog(page).locator('.gadget').first()).toHaveAttribute('data-cmd', 'job:take:' + cards[0])
  await command(page, 'job:take:' + cards[0]).click()

  // The sheet again: vault one scored, the gadget in the kit, the next stop up.
  await expect(dialog(page).locator('h2')).toHaveText('Job sheet')
  await expect(stops.nth(0)).toHaveClass(/done/)
  await expect(stops.nth(0).locator('strong')).toHaveText(n(total))
  await expect(dialog(page).locator('.tool b')).toHaveText([gadget(cards[0])!.name])
  await expect(dialog(page).locator('.sum strong')).toHaveText(n(total))
  await command(page, 'job:next').click()
  await expect(dialog(page)).toHaveCount(0)

  // Vault two, two drops in: a refresh comes back to the same board, score and drops left.
  s = await sheet(page)
  let v = job.vault(s, cased)
  expect([s.stop, s.kit, v.twist.kit]).toEqual([1, [cards[0]], [cards[0]]])
  g = line(v)
  const mid = await play(page, v, g, 0, 2)
  const kit = await plate(page).locator('.kitline').innerText()
  expect(kit).toContain(gadget(cards[0])!.name)
  await page.reload()
  await expect(command(page, 'drop')).toBeVisible({ timeout: 30000 })
  await expect(dialog(page)).toHaveCount(0)
  await expect(plate(page).locator('b')).toHaveText('Vault 2 of 5')
  await expect(page.locator('#score')).toHaveText(pad(mid.setup))
  await expect(plate(page).locator('.climb strong')).toHaveText(`${n(mid.setup)} / ${n(v.target)}`)
  await expect(plate(page).locator('.kitline')).toContainText(gadget(cards[0])!.name)
  await expect(page.locator('.balls .full')).toHaveCount(2)
  await expect(page.locator('#best')).toHaveText('Target ' + n(v.target))
  await expect(page.locator('#app')).toHaveAttribute('data-venue', String(v.venue))
  expect(new URL(page.url()).hash).toBe('#job')
  expect((await sheet(page)).actions).toEqual(g.actions.slice(0, 2))
  // The sheet opens over a heist in progress and steps back to it.
  await plate(page).click()
  await expect(dialog(page).locator('h2')).toHaveText('Job sheet')
  await expect(command(page, 'job:next')).toHaveText('Back to vault 2')
  await command(page, 'job:next').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#score')).toHaveText(pad(mid.setup))
  // Carrying on from the same place: the last two drops score what the rules say.
  await play(page, v, g, 2)
  await expect(dialog(page).locator('h2')).toHaveText('Vault cracked')
  await expect(dialog(page).locator('.total')).toHaveText(n(g.setup + g.bonus) + ' PTS')
  total += g.setup + g.bonus

  // Vaults three to five, the contracts among them, with a kit that grows to four.
  for (let stop = 2; stop < job.stops; stop++) {
    await command(page, 'job:next').click()
    await expect(dialog(page).locator('h2')).toHaveText('Pick a gadget')
    const at = plan[stop]
    const last = stop === job.stops - 1
    await expect(dialog(page).locator('.ahead')).toContainText(
      `${last ? 'The last vault' : 'Next'}: ${venues[at.venue].name}, target ${n(at.target)}.` +
        (at.contract ? ` Contract: ${at.contract.name}. ${at.contract.blurb}` : ' No contract.'),
    )
    await dialog(page).locator('.gadget').first().click()
    await expect(dialog(page).locator('.tool')).toHaveCount(stop)
    await expect(command(page, 'job:next')).toHaveText(
      `Open ${last ? 'the last vault' : 'vault ' + (stop + 1)} · ${venues[at.venue].name}`,
    )
    await command(page, 'job:next').click()
    await expect(dialog(page)).toHaveCount(0)
    s = await sheet(page)
    v = job.vault(s, cased)
    expect([s.stop, s.kit.length, s.alarms]).toEqual([stop, stop, 0])
    await expect(plate(page).locator('b')).toHaveText(last ? 'The last vault' : `Vault ${stop + 1} of 5`)
    // A contract is printed on the vault before the first drop.
    if (at.contract) await expect(plate(page)).toContainText(at.contract.name + '. ' + at.contract.blurb)
    for (const id of s.kit) await expect(plate(page).locator('.kitline')).toContainText(gadget(id)!.name)
    for (const el of [plate(page), command(page, 'drop')]) await expect(el).toBeInViewport({ ratio: 1 })
    g = line(v)
    expect(g.setup + g.bonus).toBeGreaterThanOrEqual(v.target)
    await play(page, v, g)
    await expect(dialog(page).locator('h2')).toHaveText(last ? 'The last door is open' : 'Vault cracked')
    await expect(dialog(page).locator('.total')).toHaveText(n(g.setup + g.bonus) + ' PTS')
    total += g.setup + g.bonus
    await untouched()
  }

  // The front page: the take, a line a vault, the kit and the scale's stamp.
  await expect(command(page, 'job:next')).toHaveText('Read the morning paper')
  await command(page, 'job:next').click()
  const paper = dialog(page).locator('.press')
  await expect(paper.locator('h2')).toHaveText('Night shift collects its back pay')
  await expect(paper.locator('[data-take]')).toHaveText(n(total))
  const haul = paper.locator('.haul li[data-sum]')
  await expect(haul).toHaveCount(job.stops)
  s = await sheet(page)
  expect([s.state, s.kit.length, s.alarms, job.take(s)]).toEqual(['done', 4, 0, total])
  for (const [i, e] of s.log.entries()) {
    await expect(haul.nth(i).locator('span')).toHaveText(venues[plan[i].venue].name)
    await expect(haul.nth(i).locator('em')).toHaveText(n(e.target))
    await expect(haul.nth(i).locator('strong')).toHaveText(n(e.score))
  }
  await expect(haul.last()).toHaveAttribute('data-sum', String(total))
  await expect(paper.locator('.facts')).toContainText('Alarms heard: 0 of 3.')
  await expect(paper.locator('.facts')).toContainText(
    'Carried: ' + s.kit.map((id) => gadget(id)!.name).join(', '),
  )
  await expect(paper.locator('.stamp b')).toHaveText(job.tiers[0].stamp)
  // The whole job again from its seed, its tier and its inputs: the same sheet.
  expect(job.replay(seed, 0, s.inputs, cased)).toEqual(s)
  // The paper is still there after a refresh, and so is every chip.
  await page.reload()
  await expect(paper.locator('[data-take]')).toHaveText(n(total), { timeout: 30000 })
  await untouched()
  await expect(page.locator('#chips')).toHaveText(bank.chips(chips))

  // A new job is free, the cleared scale wears its stamp, and the game is as it was left.
  await command(page, 'job:new').click()
  await expect(dialog(page).locator('h2')).toHaveText('The Job')
  await expect(command(page, 'job:tier:0').locator('.stamp')).toHaveText(job.tiers[0].stamp + '×1')
  await expect(dialog(page).locator('.stamp')).toHaveCount(1)
  await command(page, 'job:home').click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(plate(page)).toHaveCount(0)
  await expect(page.locator('.stake')).toBeVisible()
  await expect(page.locator('#score')).toHaveText('0000')
  expect(new URL(page.url()).hash).toBe('')
  await untouched()
  expect(errors).toEqual([])
})

test('three alarms end a job plainly, and a new one is free', async ({ page }) => {
  test.setTimeout(240000)
  const errors = await open(page)
  const before = await books(page)
  const { chips, heists } = await saved(page)
  let s = await begin(page, 2)
  await command(page, 'job:next').click()
  await command(page, 'job:next').click()
  await expect(dialog(page)).toHaveCount(0)
  const target = job.tour(seed, 2)[0].target
  const boards = new Set<number>()

  for (let alarm = 1; alarm <= job.alarms; alarm++) {
    s = await sheet(page)
    const v = job.vault(s, cased)
    boards.add(v.seed)
    expect([s.stop, s.attempt, s.alarms, v.target]).toEqual([0, alarm - 1, alarm - 1, target])
    await expect(plate(page).locator('b')).toHaveText('Vault 1 of 5')
    await expect(plate(page)).toContainText(`Alarms ${alarm - 1} / 3`)
    await expect(plate(page).locator('.climb strong')).toHaveText(`0 / ${n(target)}`)
    // The worst line the rules allow falls short of the top scale's target.
    const g = line(v, false)
    const score = g.setup + g.bonus
    expect(score).toBeLessThan(target)
    await play(page, v, g, 0, g.actions.length - 1)
    await expect(dialog(page)).toHaveCount(0)
    // The last ball pays enough for a fanfare, and a missed vault does not get one.
    const paid = g.events
      .filter((e) => e.action === g.actions.length - 1)
      .reduce((sum, e) => sum + e.points, 0)
    expect(paid).toBeGreaterThanOrEqual(220)
    const cheered = await banners(page)
    await play(page, v, g, g.actions.length - 1)
    const card = dialog(page)
    await expect(card.locator('h2')).toHaveText(alarm < job.alarms ? 'Alarm' : 'The job is off')
    expect(await banners(page)).toBe(cheered)
    await expect(card.locator('.cracked')).toHaveCount(0)
    const short = `${n(score)} scored, ${n(target)} needed, ${n(target - score)} short.`
    // A miss is the score, the target and the gap, without a winner's total.
    await expect(card.locator('.total')).toHaveCount(0)
    await expect(card.locator('.climb strong')).toHaveText(`${n(score)} / ${n(target)}`)
    await expect(card.locator('.climb')).not.toHaveClass(/over/)
    if (alarm < job.alarms) {
      await expect(card.locator('h2')).toHaveText('Alarm')
      await expect(card).toContainText(short)
      await expect(card).toContainText(
        `Alarm ${alarm} of 3. The vault is dealt again: a new board, the same target, the same kit.`,
      )
      if (alarm === 1) {
        // The sheet counts the alarm against the stop it rang at.
        await command(page, 'job:sheet').click()
        await expect(card.locator('.rang')).toHaveText('Alarms here: 1')
        await expect(card.locator('.bells i.on')).toHaveCount(1)
        await expect(command(page, 'job:next')).toContainText('Deal vault 1 again')
      }
      await command(page, 'job:next').click()
      await expect(dialog(page)).toHaveCount(0)
    } else {
      await expect(card.locator('h2')).toHaveText('The job is off')
      await expect(card).toContainText('Third alarm. ' + short)
      await expect(card).toContainText(
        'No vault was cracked this time. Nothing was staked and nothing is owed.',
      )
      await expect(card).toContainText('A new job is always free.')
      await expect(command(page, 'job:next')).toHaveCount(0)
    }
  }
  // Three deals of the stop, three different boards.
  expect(boards.size).toBe(job.alarms)
  s = await sheet(page)
  expect([s.state, s.alarms, s.log.length, job.take(s)]).toEqual(['off', 3, 3, 0])
  expect(job.replay(seed, 2, s.inputs, cased)).toEqual(s)

  // It stays ended after a refresh, costs nothing, and the next one starts at once.
  await page.reload()
  await expect(dialog(page).locator('h2')).toHaveText('The job is off', { timeout: 30000 })
  expect(await saved(page)).toMatchObject({ chips, heists, ride: null })
  expect(await books(page)).toBe(before)
  await command(page, 'job:new').click()
  await expect(dialog(page).locator('h2')).toHaveText('The Job')
  // No scale was cleared, so none is stamped.
  await expect(dialog(page).locator('.stamp')).toHaveCount(0)
  await begin(page, 1)
  expect(await books(page)).toBe(before)
  expect(errors).toEqual([])
})

test('a nudge in a job is on the record the moment it is made, and a refresh cannot take it back', async ({
  page,
}) => {
  const errors = await open(page, '#job', false)
  const s = await begin(page, 0)
  const v = job.vault(s, cased)
  await command(page, 'job:next').click()
  await command(page, 'job:next').click()
  await expect(dialog(page)).toHaveCount(0)
  await command(page, 'drop').click()
  await command(page, 'nudge:1').click()
  await expect(command(page, 'nudge:1')).toHaveClass(/hit/)
  const noted = await page.evaluate(() => ({
    actions: JSON.parse(localStorage.getItem('pb-job')!).sheet.actions,
    flying: document.querySelector('#app')!.classList.contains('flight'),
  }))
  // Written down with the ball still in the air.
  expect(noted).toEqual({ actions: [{ type: 'drop', lane: 2, rail: 1, nudge: 1 }], flying: true })
  await page.reload()
  const expected = advance(start(v.seed, undefined, v.twist), noted.actions[0]).setup
  await expect(page.locator('#score')).toHaveText(pad(expected), { timeout: 30000 })
  await expect(plate(page).locator('b')).toHaveText('Vault 1 of 5')
  await expect(page.locator('.balls .full')).toHaveCount(3)
  expect(errors).toEqual([])
})

test('the fullest plate leaves the board and the Drop button in view on every screen', async ({ page }) => {
  // The last vault, one drop in: a contract, four gadgets and what they just paid.
  let s = job.open(seed, 0)
  while (s.stop < job.stops - 1)
    s = s.state === 'offer' ? job.pick(s, job.offer(s)[0]) : job.settle(s, line(job.vault(s, cased)), cased)
  s = job.act(s, line(job.vault(s, cased)).actions.slice(0, 1), cased)
  await page.addInitScript(
    (raw) => localStorage.setItem('pb-job', raw),
    JSON.stringify({ sheet: s, card: 'sheet', story: true, cleared: [0, 0, 0], would: {} }),
  )
  const errors = await open(page)
  await expect(command(page, 'job:next')).toHaveText('Back to the last vault')
  await command(page, 'job:next').click()
  await expect(dialog(page)).toHaveCount(0)
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [390, 844],
    [667, 375],
    [844, 390],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height })
    for (const el of [plate(page), page.locator('.face'), command(page, 'drop')])
      await expect(el, width + ' × ' + height).toBeInViewport({ ratio: 1 })
    // The contract and the line to reach are never what gives way.
    await expect(plate(page)).toContainText(job.tour(seed, 0)[s.stop].contract!.blurb)
    await expect(plate(page).locator('.climb')).toBeVisible()
  }
  expect(errors).toEqual([])
})

test('the Job opens from the Lab, and waits while chips are on the table', async ({ page }) => {
  const errors = await open(page, '')
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await expect(dialog(page).locator('.jobcard')).toContainText('The Job')
  await dialog(page).locator('.jobcard').click()
  await expect(dialog(page).locator('h2')).toHaveText('The Job')
  await expect(dialog(page).locator('.tier')).toHaveCount(job.tiers.length)
  expect(new URL(page.url()).hash).toBe('#job')
  await command(page, 'job:home').click()
  await expect(dialog(page)).toHaveCount(0)
  expect(new URL(page.url()).hash).toBe('')

  // A buy-in on the table: the Job waits, from the Lab and from the address bar.
  await perform(page, command(page, 'drop'))
  const staked = await saved(page)
  expect(staked.ride).not.toBeNull()
  const score = await page.locator('#score').innerText()
  await command(page, 'options').click()
  await command(page, 'lab').click()
  // The Lab is shut, and the Job with it. The address bar still names the Job.
  await expect(dialog(page)).toContainText('Finish your heist first. Your buy-in is on the table.')
  await expect(dialog(page).locator('.jobcard')).toHaveCount(0)
  await command(page, 'close').last().click()
  await expect(dialog(page)).toHaveCount(0)
  await page.evaluate(() => (location.hash = '#job'))
  await expect(dialog(page)).toContainText('Finish your heist first. Your buy-in is on the table.')
  await command(page, 'close').last().click()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#score')).toHaveText(score)
  await expect(plate(page)).toHaveCount(0)
  expect(await saved(page)).toEqual(staked)
  expect(await sheet(page)).toBeUndefined()
  expect(errors).toEqual([])
})

test.describe('somebody who has never played', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test('comes back to a vault after a refresh, not to the card about buy-ins', async ({ page }) => {
    const errors = await open(page)
    await begin(page, 0)
    await command(page, 'job:next').click()
    await command(page, 'job:next').click()
    await perform(page, command(page, 'drop'))
    const score = await page.locator('#score').innerText()
    await page.reload()
    await expect(page.locator('.balls .full')).toHaveCount(3, { timeout: 30000 })
    await expect(page.locator('#score')).toHaveText(score)
    // The card would open once the page has started, over the vault.
    await page.waitForTimeout(600)
    await expect(dialog(page)).toHaveCount(0)
    await expect(plate(page).locator('b')).toHaveText('Vault 1 of 5')
    expect(errors).toEqual([])
  })
})
