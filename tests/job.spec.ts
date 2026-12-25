import { readFileSync } from 'node:fs'
import { test, expect, type Locator, type Page } from '@playwright/test'
import * as bank from '../src/bank'
import { encode } from '../src/challenge'
import { initPhysics } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import { drive, escapePay, startGap, type Chase } from '../src/games/chase'
import { gadget, kitPays } from '../src/games/kit'
import { asks, awake, food } from '../src/games/hints'
import { allows, type Twist } from '../src/games/twist'
import { chance, half, often } from '../src/games/odds'
import { venues } from '../src/tricks'
import * as job from '../src/job'
import * as tin from '../src/tin'
import { reader } from '../worker/shots'

const phone = { width: 390, height: 844 }
/** The job every test here plays: the page's dice are loaded to deal this one. */
const seed = 2026
// Every shot of every board, worked out ahead: the page deals its vaults from the same table.
const cased = reader(JSON.parse(readFileSync(new URL('../worker/shots.json', import.meta.url), 'utf8')).shots)
/** The five a first job is for, the same for everybody. */
const crew = tin.next(tin.blank(), job.stops)
const full = (name: string) => `${name}, ${tin.worker(name).shop}`
const n = (x: number) => x.toLocaleString('en-US')
const pad = (x: number) => String(x).padStart(4, '0')
const total = (g: Game) => g.setup + g.bonus
const drop = (lane: number, rail: number, nudge = 0): Action => ({ type: 'drop', lane, rail, nudge })
const choose = (mode: 'getaway' | 'reels' | 'wheel' | 'diamond'): Action => ({ type: 'choose', mode })

const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const dialog = (page: Page) => page.locator('dialog[open]')
const heading = (page: Page) => dialog(page).locator('h2').first()
const plate = (page: Page) => page.locator('#tracker .jobplate')
const bar = (page: Page) => plate(page).locator('.climb strong')
const saved = (page: Page): Promise<bank.Bank> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('pb-bank') ?? 'null'))
/** Everything the game keeps but the job itself: the bank, the wardrobe, each board's ledger. */
const ledgers = (page: Page) =>
  page.evaluate(() =>
    JSON.stringify(
      Object.entries(localStorage)
        .filter(([key]) => key !== 'pb-job')
        .sort(),
    ),
  )
const record = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('pb-job') ?? '{}'))
const sheet = async (page: Page): Promise<job.Sheet> => (await record(page)).sheet

/** What the page has been seen and heard to do: win banners, the desk's and the
 * rooms' cues, and every change of the plate, the room's own count and the stamp. */
interface Seen {
  banners: number
  cues: string[]
  frames: { bar: string; gold: boolean; alarms: string; count: number; stamp: boolean; card: string }[]
}
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: Seen }).seen)
const forget = (page: Page) =>
  page.evaluate(() =>
    Object.assign((window as unknown as { seen: Seen }).seen, { banners: 0, cues: [], frames: [] }),
  )

test.beforeAll(() => initPhysics())

/** A job in hand, the way the desk writes one down. */
const desk = (s: job.Sheet, more = {}) => ({
  sheet: s,
  told: false,
  crew,
  also: s.log.map(() => []),
  jobs: 1,
  tier: s.tier,
  books: tin.sign(tin.blank(), crew),
  cleared: [0, 0, 0],
  best: [null, null, null],
  met: [],
  ...more,
})
/** The vault in hand is cracked to the point, and the gadgets are on the table. */
function cracked(s: job.Sheet) {
  const v = job.vault(s, cased)
  return job.settle(s, { ...start(v.seed, undefined, v.twist), phase: 'done', setup: v.target }, cased)
}
/** A job that stands at this vault, each one before it cracked to the point. */
function standing(stop: number, dealt = seed, tier = 0, kit: string[] = []) {
  let s = job.open(dealt, tier)
  while (s.stop < stop) {
    s = cracked(s)
    s = job.pick(s, kit[s.stop] ?? job.offer(s)[0])
  }
  return s
}
/** The first job that offers these gadgets one after the other, and deals the vault
 * after them like this. It stands at that vault. */
function holding(kit: string[], like: (dealt: number, to: job.Stop) => boolean = () => true) {
  let dealt = 1
  while (
    !kit.every((id, stop) => job.offer({ seed: dealt, stop, kit: kit.slice(0, stop) }).includes(id)) ||
    !like(dealt, job.tour(dealt, 0)[kit.length])
  )
    dealt++
  return standing(kit.length, dealt, 0, kit)
}
/** What the cards of an offer say. One that reads others names what it finds in the kit. */
const blurb = (id: string, kit: string[]) => {
  const all = food(gadget(id)!, kit).map((g) => g.name)
  const last = all.pop()
  return (
    gadget(id)!.text + (last ? ` Works with your ${all.length ? all.join(', ') + ' and ' : ''}${last}.` : '')
  )
}
/** The first vault of a job after these inputs. */
const played = (dealt: number, ...actions: Action[]) => job.act(job.open(dealt, 0), actions, cased)

async function open(page: Page, { hash = '#job', still = true, job = {} as object, heists = 0 } = {}) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize(phone)
  if (still) await page.emulateMedia({ reducedMotion: 'reduce' })
  // For the whole context, so that a second tab is the same game.
  await page.context().addInitScript(
    ([raw, dealt, desk]) => {
      if (!localStorage.getItem('pb-bank')) localStorage.setItem('pb-bank', raw as string)
      if (!localStorage.getItem('pb-job')) localStorage.setItem('pb-job', desk as string)
      // Every board and every job drawn on this page is the same one.
      const draw = crypto.getRandomValues.bind(crypto) as (into: unknown) => unknown
      crypto.getRandomValues = ((into: unknown) => {
        if (into instanceof Uint32Array && into.length === 1) into[0] = dealt as number
        else draw(into)
        return into
      }) as typeof crypto.getRandomValues
      const seen: Seen = { banners: 0, cues: [], frames: [] }
      Object.assign(window, { seen })
      document.addEventListener('pb-sound', (e) => seen.cues.push((e as CustomEvent).detail))
      new MutationObserver((changes) => {
        for (const { addedNodes } of changes)
          for (const node of addedNodes) if ((node as Element).classList?.contains('flair')) seen.banners++
      }).observe(document, { childList: true, subtree: true })
      let last = ''
      const look = () => {
        const at = (selector: string) => document.querySelector(selector)
        const frame = {
          bar: at('#tracker .climb.live strong')?.textContent ?? '',
          gold: !!at('#tracker .climb.over'),
          alarms: at('#tracker .jobplate > i')?.textContent ?? '',
          count: Number(at('#room:not([hidden]) .pb-tally')?.textContent ?? 0),
          stamp: !!at('.fallen'),
          card: at('dialog[open] h2')?.textContent ?? '',
        }
        if (JSON.stringify(frame) !== last) {
          seen.frames.push(frame)
          last = JSON.stringify(frame)
        }
        requestAnimationFrame(look)
      }
      requestAnimationFrame(look)
    },
    [bank.dump({ ...bank.opening(), heists }), seed - 1, JSON.stringify(job)] as const,
  )
  await page.goto('/' + hash)
  await ready(page)
  return errors
}
/** The page has started: a card is up, or something on the table can be pressed. */
const ready = (page: Page) =>
  expect(page.locator('dialog[open] h2, #app[data-phase]:not(.flight)').first()).toBeVisible({
    timeout: 30000,
  })
/** Puts another job in the page's hands. */
async function put(page: Page, hand: object) {
  await page.evaluate((raw) => localStorage.setItem('pb-job', raw), JSON.stringify(hand))
  await page.reload()
  await ready(page)
}
/** A card has just come up, and its first moment is deaf to a double tap. */
const settled = (page: Page) =>
  expect(page.locator('dialog[open] > [inert], #controls[inert]')).toHaveCount(0)
async function tap(page: Page, id: string) {
  await settled(page)
  await ((await dialog(page).count()) ? dialog(page).locator(`[data-cmd="${id}"]`) : command(page, id))
    .first()
    .click()
}
// One settled input, as tests/journey.spec.ts makes them.
async function perform(page: Page, control: Locator) {
  await settled(page)
  await control.click()
  await page.locator('[data-cmd="skip"]:visible').evaluateAll((nodes) => {
    if (!document.querySelector('dialog[open]')) (nodes[0] as HTMLButtonElement | undefined)?.click()
  })
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(200)
}
/** A whole heist on a vault, worked out from the rules: four drops without a
 * nudge, each the best or the worst the vault allows next, then the Getaway. */
function line(v: { seed: number; twist?: Twist }, best = true): Game {
  let g = start(v.seed, undefined, v.twist)
  while (g.phase === 'setup') {
    let pick: Game | undefined
    for (let lane = 0; lane < 5; lane++)
      for (const rail of [-1, 1]) {
        if (!allows(g, lane, 0)) continue
        const h = advance(g, drop(lane, rail))
        if (!pick || (best ? h.setup > pick.setup : h.setup < pick.setup)) pick = h
      }
    g = pick!
  }
  return [choose('getaway'), { type: 'volley', wide: true, rail: 1 } as Action].reduce(advance, g)
}
/** What the bar says about a heist: how much of a wage is certain, or what goes in the tin. */
function said(v: job.Vault, g: Game) {
  const over = job.sure(g) - v.target
  return over < 0
    ? `${n(job.sure(g))} of ${n(v.target)} owed to ${crew[v.stop]}`
    : `${crew[v.stop]} is paid · ${n(over)} for the tin`
}
/** Plays inputs `from` to `to` of a worked-out heist on the vault on the table,
 * checking the score and the bar against the rules after each one. */
async function play(page: Page, v: job.Vault, g: Game, from = 0, to = g.actions.length) {
  let now = g.actions.slice(0, from).reduce(advance, start(v.seed, undefined, v.twist))
  for (const a of g.actions.slice(from, to)) {
    now = advance(now, a)
    if (a.type === 'choose') {
      await expect(heading(page)).toHaveText('Pick a door')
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
    await expect(page.locator('#score')).toHaveText(pad(total(now)))
    if (now.phase !== 'done') await expect(bar(page)).toHaveText(said(v, now))
  }
  return now
}
/** From the start card straight to the first vault. */
async function begin(page: Page, tier: number) {
  await expect(heading(page)).toHaveText('The Job')
  await tap(page, 'job:tier:' + tier)
  await tap(page, 'job:start')
  await expect(dialog(page)).toHaveCount(0)
  await settled(page)
  const s = await sheet(page)
  expect([s.seed, s.tier, s.state, s.stop]).toEqual([seed, tier, 'vault', 0])
  return s
}
const at = (page: Page, where: string) => expect(plate(page).locator('b')).toHaveText(where)

// ─────────────── a job, played

test('one card before the first ball, one between two vaults, and a front page at the end', async ({
  page,
}) => {
  test.setTimeout(300000)
  const errors = await open(page)
  const before = await ledgers(page)
  const untouched = async () => expect(await ledgers(page)).toBe(before)

  // The one card before the first ball: the wire, who it is for and what each is owed, the rules, the scales.
  const plan = job.tour(seed, 0)
  const owed = dialog(page).locator('.owed li')
  await expect(dialog(page).locator('.dot')).toContainText('Vanderhoard shut the works and kept our wages')
  await expect(owed).toHaveText(crew.map((name, i) => `${full(name)}is owed ${n(plan[i].target)}`))
  await expect(dialog(page).locator('.howto')).toContainText('The third ends the job.')
  await expect(dialog(page)).toContainText('No chips, no clock.')
  // A scale is named in plain words, and the figures on the card are always the ones it would start.
  await expect(dialog(page).locator('.scale b')).toHaveText([
    'First job',
    'A proper night’s work',
    'Only if you mean it',
  ])
  await tap(page, 'job:tier:2')
  await expect(owed.last()).toContainText('is owed ' + n(job.tour(seed, 2)[4].target))
  let s = await begin(page, 0)
  expect((await record(page)).crew).toEqual(crew)

  // Vault one: whose wages it holds, Dot's first drop, and nothing is bought into.
  let v = job.vault(s, cased)
  await at(page, 'Vault 1 of 5')
  await expect(plate(page)).toContainText('Alarms 0 / 3')
  await expect(bar(page)).toHaveText(`0 of ${n(v.target)} owed to ${crew[0]}`)
  const tip = job.tip(v)
  await expect(plate(page)).toContainText(
    `Dot: chute ${tip.lane + 1}, rail ${tip.rail < 0 ? 'left' : 'right'}, no nudge pays ${tip.points}. Nothing pays more.`,
  )
  await expect(page.locator('#best')).toHaveText('Target ' + n(v.target))
  await expect(page.locator('#app')).toHaveAttribute('data-venue', String(v.venue))
  await expect(page.locator('.stake')).toHaveCount(0)
  for (const el of [plate(page), command(page, 'drop')]) await expect(el).toBeInViewport({ ratio: 1 })
  expect(new URL(page.url()).hash).toBe('#job')

  // Her drop pays what she said. The marks are explained once she has had her say.
  let g = line(v)
  expect(g.actions[0]).toEqual(drop(tip.lane, tip.rail))
  await play(page, v, g, 0, 1)
  await expect(page.locator('#score')).toHaveText(pad(tip.points))
  await expect(plate(page)).toContainText('Ringed symbol +150. Framed cup +200.')
  await play(page, v, g, 1)

  let books = tin.sign(tin.blank(), crew)
  let take = 0
  for (let stop = 0; stop < job.stops - 1; stop++) {
    // One card between two vaults: the wire from whoever was paid, the figures, what comes next, the gadgets.
    const e = { score: total(g), target: v.target }
    take += e.score
    const paid = tin.pay(books, crew, crew[stop], e.score - e.target)
    books = paid.books
    const card = async () => {
      await expect(heading(page)).toHaveText('Paid in full')
      await expect(dialog(page).locator('.strip').first()).toHaveText(
        `${full(crew[stop])}. ${tin.worker(crew[stop]).says}`,
      )
      await expect(dialog(page).locator('.also')).toHaveText(
        paid.also.length ? [`Also paid: ${paid.also.map((name) => full(name) + '.').join(' ')}`] : [],
      )
      await expect(dialog(page).locator('.figures')).toHaveText(
        `${n(e.score)} taken, ${n(e.target)} owed. ${n(e.score - e.target)} went in the tin. The tin holds ${n(books.tin)} of ${n(tin.full)}.`,
      )
    }
    await card()
    const lines = await dialog(page).locator('.line strong').allTextContents()
    expect(lines.reduce((sum, text) => sum + Number(text.replace(/\D/g, '')), 0)).toBe(e.score)
    const next = plan[stop + 1]
    await expect(dialog(page).locator('.ahead')).toHaveText(
      `${stop === job.stops - 2 ? 'The last vault' : 'Next'}: ${full(crew[stop + 1])}, is owed ${n(next.target)} at ${venues[next.venue].name}.` +
        (next.contract ? `New contract: ${next.contract.name}. ${next.contract.blurb}` : ''),
    )
    s = await sheet(page)
    expect(s.state).toBe('offer')
    const cards = job.offer(s)
    const gadgets = dialog(page).locator('.gadget')
    await expect(gadgets).toHaveCount(3)
    for (const [i, id] of cards.entries()) {
      await expect(gadgets.nth(i)).toHaveAttribute('data-cmd', 'job:take:' + id)
      await expect(gadgets.nth(i).locator('b')).toHaveText(gadget(id)!.name)
      await expect(gadgets.nth(i).locator('span')).toHaveText(blurb(id, s.kit))
    }
    if (!stop) {
      // A refresh comes back to the card, and nobody is paid twice for it.
      await page.reload()
      await ready(page)
      await card()
      expect((await record(page)).books).toEqual(books)
    }
    await tap(page, 'job:take:' + cards[0])

    // The gadget opens the next vault. No other card stands before its first ball.
    await expect(dialog(page)).toHaveCount(0)
    await settled(page)
    s = await sheet(page)
    v = job.vault(s, cased)
    expect([s.state, s.stop, s.kit.length, v.twist.kit]).toEqual(['vault', stop + 1, stop + 1, s.kit])
    await at(page, s.stop === job.stops - 1 ? 'The last vault' : `Vault ${s.stop + 1} of 5`)
    if (v.contract) await expect(plate(page)).toContainText(v.contract.name + '. ' + v.contract.blurb)
    await expect(plate(page).locator('.token')).toHaveCount(s.kit.length)
    // The slips are explained once, over the first vault they hang in.
    if (!stop) await expect(plate(page)).toContainText('your kit pays')
    for (const el of [plate(page), command(page, 'drop')]) await expect(el).toBeInViewport({ ratio: 1 })
    g = line(v)
    expect(total(g)).toBeGreaterThanOrEqual(v.target)
    if (stop) {
      await play(page, v, g)
      continue
    }
    // Vault two, one drop in: a refresh comes back to the same board, score, aim and drops left.
    const mid = await play(page, v, g, 0, 1)
    await page.reload()
    await ready(page)
    await expect(dialog(page)).toHaveCount(0)
    await at(page, 'Vault 2 of 5')
    await expect(page.locator('#score')).toHaveText(pad(mid.setup))
    await expect(bar(page)).toHaveText(said(v, mid))
    await expect(page.locator('.balls .full')).toHaveCount(3)
    const last = g.actions[0] as Extract<Action, { type: 'drop' }>
    await expect(command(page, last.rail < 0 ? 'left' : 'right')).toHaveAttribute('aria-pressed', 'true')
    // The job sheet is one tap away, and steps back to the heist it was opened over.
    await tap(page, 'job:sheet')
    await expect(heading(page)).toHaveText('Job sheet')
    const stops = dialog(page).locator('.stops li:not(.head)')
    await expect(stops.locator('span')).toHaveText(crew)
    await expect(stops.locator('em')).toHaveText(plan.map((to) => n(to.target)))
    await expect(stops.locator('strong')).toHaveText([n(e.score), '☞', '', '', ''])
    await expect(dialog(page).locator('.sum')).toContainText(
      `The tin holds ${n(books.tin)} of ${n(tin.full)}.`,
    )
    await expect(command(page, 'job:next')).toHaveText('Back to vault 2')
    await tap(page, 'job:next')
    await expect(dialog(page)).toHaveCount(0)
    await play(page, v, g, 1)
  }

  // The front page: who was paid, the take, a line a vault, the kit and the scale's stamp.
  take += total(g)
  books = tin.pay(books, crew, crew[4], total(g) - v.target).books
  const paper = dialog(page).locator('.press')
  await expect(paper.locator('h2')).toHaveText('Night shift collects its wages')
  await expect(paper.locator('.last')).toContainText('All five paid stop ' + crew.join(', '))
  await expect(paper.locator('[data-take]')).toHaveText(n(take))
  s = await sheet(page)
  expect([s.state, s.kit.length, s.alarms, job.take(s)]).toEqual(['done', 4, 0, take])
  const haul = paper.locator('.haul li:not(.head)')
  await expect(haul.locator('span')).toHaveText(plan.map((to) => venues[to.venue].name))
  await expect(haul.locator('strong')).toHaveText(s.log.map((e) => n(e.score)))
  await expect(paper.locator('.facts')).toContainText('Alarms: 0 of 3.')
  await expect(paper.locator('.facts')).toContainText(
    'Carried: ' + s.kit.map((id) => gadget(id)!.name).join(', '),
  )
  await expect(paper.locator('.stamp b')).toHaveText(job.tiers[0].stamp)
  expect((await record(page)).books).toEqual(books)
  // The whole job again from its seed, its tier and its inputs: the same sheet.
  expect(job.replay(seed, 0, s.inputs, cased)).toEqual(s)
  await page.reload()
  await ready(page)
  await expect(paper.locator('[data-take]')).toHaveText(n(take))
  expect((await record(page)).cleared).toEqual([1, 0, 0])

  // A new job is for the next five in line, on the next scale up, with the last one's best to beat.
  await tap(page, 'job:new')
  await expect(heading(page)).toHaveText('The Job')
  await expect(owed.first()).toContainText(tin.next(books, 5)[0])
  expect(tin.next(books, 5).some((name) => crew.includes(name))).toBe(false)
  await expect(command(page, 'job:tier:1')).toHaveAttribute('aria-pressed', 'true')
  await expect(command(page, 'job:tier:0').locator('.best')).toHaveText(`Best ${n(take)}, 0 alarms`)
  await tap(page, 'job:home')
  await expect(dialog(page)).toHaveCount(0)
  await expect(plate(page)).toHaveCount(0)
  await expect(page.locator('.stake')).toBeVisible()
  await expect(page.locator('#score')).toHaveText('0000')
  expect(new URL(page.url()).hash).toBe('')
  await untouched()
  expect(errors).toEqual([])
})

test('three alarms end a job plainly, on a front page of its own', async ({ page }) => {
  test.setTimeout(240000)
  const errors = await open(page)
  const before = await ledgers(page)
  let s = await begin(page, 2)
  const { target, venue } = job.tour(seed, 2)[0]
  const boards = new Set<number>()
  let score = 0
  for (let alarm = 1; alarm <= job.alarms; alarm++) {
    s = await sheet(page)
    const v = job.vault(s, cased)
    boards.add(v.seed)
    expect([s.stop, s.attempt, s.alarms, v.target]).toEqual([0, alarm - 1, alarm - 1, target])
    await at(page, 'Vault 1 of 5')
    await expect(plate(page)).toContainText(`Alarms ${alarm - 1} / 3`)
    // The worst line the rules allow falls short of the top scale's target.
    const g = line(v, false)
    score = total(g)
    expect(score).toBeLessThan(target)
    // The last ball does not ring the next alarm before it lands.
    await play(page, v, g, 0, g.actions.length - 1)
    await expect(plate(page)).toContainText(`Alarms ${alarm - 1} / 3`)
    await play(page, v, g, g.actions.length - 1)
    if (alarm === job.alarms) break
    // A miss is the score, the target and the gap, who is still owed, and what comes next.
    await expect(heading(page)).toHaveText(`Alarm ${alarm} of 3`)
    await expect(dialog(page).locator('.climb strong')).toHaveText(`${n(score)} of ${n(target)}`)
    await expect(dialog(page).locator('.climb')).not.toHaveClass(/over/)
    await expect(dialog(page)).toContainText(
      `${n(score)} scored, ${n(target)} needed, ${n(target - score)} short.`,
    )
    await expect(dialog(page).locator('.debt')).toHaveText(`Still owed: ${full(crew[0])}.`)
    await expect(dialog(page)).toContainText(
      alarm === 1 ? 'Alarm 3 ends the job.' : 'One more alarm ends the job.',
    )
    // Enter deals it again: the keyboard starts on the one next step.
    await settled(page)
    await expect(command(page, 'job:next')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(dialog(page)).toHaveCount(0)
    await settled(page)
  }
  // Three deals of the stop, three different boards, and not one of the misses was cheered.
  expect(boards.size).toBe(job.alarms)
  const { banners, cues } = await seen(page)
  expect(banners).toBe(0)
  expect(cues.filter((cue) => ['win', 'fanfare'].includes(cue))).toEqual([])

  // The third alarm has a front page too: how far the night got, who is still owed, and the gap.
  const paper = dialog(page).locator('.press.early')
  const page1 = async () => {
    await expect(paper.locator('h2')).toHaveText('Bells at the Works, nobody paid yet')
    await expect(paper.locator('.last')).toContainText('Nobody paid yet stop Still owed ' + crew.join(', '))
    await expect(paper.locator('[data-take]')).toHaveText('0')
    await expect(paper.locator('.held')).toHaveText(
      `${venues[venue].name} held, ${n(target - score)} short${n(target)}${n(score)}`,
    )
    await expect(paper.locator('.stamp')).toHaveText('Carried over5 names still owed')
  }
  await page1()
  s = await sheet(page)
  expect([s.state, s.alarms, s.log.length, job.take(s)]).toEqual(['off', 3, 3, 0])
  expect(job.replay(seed, 2, s.inputs, cased)).toEqual(s)
  await page.reload()
  await ready(page)
  await page1()

  // The next job costs nothing and starts at once, for the next five in line. These come round again.
  await tap(page, 'job:new')
  await expect(heading(page)).toHaveText('The Job')
  await expect(dialog(page).locator('.best')).toHaveCount(0)
  await tap(page, 'job:start')
  await expect(dialog(page)).toHaveCount(0)
  await at(page, 'Vault 1 of 5')
  expect(await ledgers(page)).toBe(before)
  expect(errors).toEqual([])
})

// ─────────────── the target line

/** Seed 138: 350 of 650 with the wheel open. Its second spin of three crosses. */
const wheel = [drop(4, 1), drop(4, -1), drop(0, 1), drop(0, -1)]
/** Seed 574: 415 of 550 with the reels and the lock open. The reels end 15 short. */
const short = [drop(0, 1), drop(2, 1), drop(4, -1), drop(2, -1)]
/** Seed 34: 310 of 600 with nothing open but the Getaway. */
const poor = [drop(4, 1), drop(4, -1), drop(0, 1), drop(0, -1)]

test('the bar climbs with what the room has shown, and the target falls there and then, never sooner', async ({
  page,
}) => {
  test.setTimeout(150000)
  // With the motion on: this is about the moment itself.
  const at4 = played(138, ...wheel, choose('wheel'))
  const v = job.vault(at4, cased),
    setup = job.heist(at4, cased).setup
  const errors = await open(page, { still: false, job: desk(at4) })
  await expect(bar(page)).toHaveText(`${n(setup)} of ${n(v.target)} owed to ${crew[0]}`)
  const spin = async (s: job.Sheet) => {
    const after = job.act(s, [...s.actions, { type: 'wheel' }], cased)
    await forget(page)
    await page.locator('#room .pb-spin').click()
    await expect(bar(page)).toHaveText(said(v, job.heist(after, cased)), { timeout: 30000 })
    await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
    return { after, seen: await seen(page) }
  }
  const figure = (text: string) => Number(/[\d,]+(?= of)/.exec(text)?.[0].replace(/,/g, '') ?? NaN)

  // The first spin pays, and the vault still stands: the bar climbs, and nobody cheers.
  const first = await spin(at4)
  expect(job.sure(job.heist(first.after, cased))).toBeLessThan(v.target)
  expect(first.seen.frames.some((f) => f.gold || f.stamp)).toBe(false)
  expect(new Set(first.seen.frames.map((f) => f.bar)).size).toBeGreaterThan(4)
  expect([first.seen.banners, first.seen.cues.filter((cue) => ['win', 'fanfare'].includes(cue))]).toEqual([
    0,
    [],
  ])

  // The second crosses. The bar is never ahead of the room's own count, and it
  // turns gold, wears the stamp and sounds in the same frame that count gets there.
  const second = await spin(first.after)
  const { frames, cues, banners } = second.seen
  const gold = frames.findIndex((f) => f.gold)
  expect(gold).toBeGreaterThan(0)
  for (const f of frames.slice(0, gold)) {
    expect(f.stamp).toBe(false)
    expect(figure(f.bar)).toBeLessThanOrEqual(setup + f.count)
    expect(setup + f.count).toBeLessThan(v.target)
  }
  expect(setup + frames[gold].count).toBeGreaterThanOrEqual(v.target)
  expect(frames[gold].stamp).toBe(true)
  expect(cues.filter((cue) => cue === 'fanfare')).toHaveLength(1)
  // One moment, said once: no banner on top of it.
  expect(banners).toBe(0)
  // The bar only ever climbs.
  const climbed = [...first.seen.frames, ...frames].map((f) => figure(f.bar)).filter((x) => !isNaN(x))
  expect(climbed).toEqual([...climbed].sort((a, b) => a - b))
  // It counts on for the tin, and from here on the player may stop.
  await expect(bar(page)).toContainText('for the tin')
  await expect(command(page, 'job:go')).toBeVisible()
  expect(errors).toEqual([])
})

test('a last ball that gets there says so before the doors open over it', async ({ page }) => {
  // Three drops in, and the fourth crosses.
  let dealt = 1
  const find = () => {
    for (; ; dealt++) {
      const v = job.deal(dealt, 0, 0, 0, [], cased)
      for (let lane = 0; lane < 5; lane++) {
        const g = [0, 1, 2, 3].map(() => drop(lane, 1)).reduce(advance, start(v.seed, undefined, v.twist))
        const before = g.actions.slice(0, 3).reduce(advance, start(v.seed, undefined, v.twist))
        if (before.setup < v.target && g.setup >= v.target) return { v, g, before }
      }
    }
  }
  const { v, g, before } = find()
  const errors = await open(page, { still: false, job: desk(played(dealt, ...before.actions)) })
  await expect(bar(page)).toHaveText(said(v, before))
  await forget(page)
  await command(page, 'drop').click()
  await expect(heading(page)).toHaveText('Pick a door', { timeout: 30000 })
  const { frames } = await seen(page)
  const card = frames.findIndex((f) => f.card === 'Pick a door')
  // Gold and stamped on the open board, at the touch that did it, and the rest
  // of the ball counted for the tin, all before the card covers it.
  const gold = frames.findIndex((f) => f.gold)
  expect(gold).toBeLessThan(card)
  expect(frames[gold].stamp).toBe(true)
  expect(frames[card - 1].bar).toBe(said(v, g))
  await expect(dialog(page).locator('.jobdoor')).toContainText('Cracked already. The room is a bonus')
  expect(errors).toEqual([])
})

test('a vault that is missed is never cheered, whatever its drops paid and whichever room it ends in', async ({
  page,
}) => {
  test.setTimeout(150000)
  const errors = await open(page, { job: desk(job.open(27, 0)) })
  const quiet = async () => {
    const { banners, cues } = await seen(page)
    expect(banners).toBe(0)
    expect(cues.filter((cue) => ['win', 'fanfare'].includes(cue))).toEqual([])
  }
  // A first ball worth 470 of the 550 is well over what earns a banner on an ordinary heist.
  const v = job.deal(27, 0, 0, 0, [], cased)
  const g = advance(start(v.seed, undefined, v.twist), drop(4, 1))
  expect([g.setup, v.target]).toEqual([470, 550])
  await play(page, v, g)
  await quiet()

  const spin = '.pb-spin',
    road = (lane: number) => `.pb-lane[data-lane="${lane}"]`,
    steer = (lane: number): Action => ({ type: 'steer', lane })
  for (const [dealt, before, room, buttons] of [
    [
      574,
      [...short, choose('reels')],
      [{ type: 'spin' }, { type: 'spin' }, { type: 'spin' }],
      [spin, spin, spin],
    ],
    [34, [...poor, choose('getaway'), { type: 'chase' }], [0, 2, 0].map(steer), [0, 2, 0].map(road)],
    [462, [drop(3, 1), drop(3, -1), drop(1, -1), drop(1, 1), choose('wheel')], [{ type: 'wheel' }], [spin]],
  ] as [number, Action[], Action[], string[]][]) {
    const missed = played(dealt, ...before, ...room).log[0]
    expect(job.cracked(missed)).toBe(false)
    await put(page, desk(played(dealt, ...before)))
    for (const button of buttons) await perform(page, page.locator('#room ' + button))
    await expect(heading(page)).toHaveText('Alarm 1 of 3')
    await expect(dialog(page)).toContainText(`${n(missed.target - missed.score)} short.`)
    await quiet()
  }
  expect(errors).toEqual([])
})

test('a chase that hit something on the way is no clean escape', async ({ page }) => {
  const roads = [0, 2, 0]
  const steer = (lane: number): Action => ({ type: 'steer', lane })
  const s = played(34, ...poor, choose('getaway'), { type: 'chase' }, ...roads.slice(0, 2).map(steer))
  let at: Chase = { route: [], turbo: false, gap: startGap },
    crashes = 0
  for (const lane of roads) {
    const leg = drive(job.vault(s, cased).seed, at, lane)
    at = leg.state
    crashes += Number(leg.crash)
  }
  expect(crashes).toBeGreaterThan(0)
  // With the motion on, because it is the last thing the room says before the alarm.
  const errors = await open(page, { still: false, job: desk(s) })
  await forget(page)
  // The lead is paid at the end, and says so while there is still a road to pick.
  const lead = (job.heist(s, cased).chase.gap * escapePay * job.getaway) / 100
  await expect(page.locator('#room .pb-gap b')).toHaveText('+' + lead)
  await page.locator('#room .pb-lane[data-lane="0"]').click()
  await expect(page.locator('#room')).toContainText('Got away', { timeout: 30000 })
  await expect(heading(page)).toHaveText('Alarm 1 of 3', { timeout: 30000 })
  // The alarm is on the record already, and does not ring on the plate before the chase is over.
  const { frames } = await seen(page)
  const over = frames.findIndex((f) => f.card)
  expect(over).toBeGreaterThan(3)
  expect(new Set(frames.slice(0, over).map((f) => f.alarms))).toEqual(new Set(['Alarms 0 / 3']))
  expect(errors).toEqual([])
})

test('from the moment the target falls the player may take it and go, and a full tin pays more people at once', async ({
  page,
}) => {
  test.setTimeout(120000)
  // Two balls that crack the vault, with a tin that only needs a little more.
  const v = job.deal(seed, 0, 0, 0, [], cased)
  const g = line(v)
  const falls = [1, 2, 3, 4].find(
    (k) => job.sure(g.actions.slice(0, k).reduce(advance, start(v.seed, undefined, v.twist))) >= v.target,
  )!
  expect(falls).toBeLessThan(4)
  const books = { ...tin.sign(tin.blank(), crew), tin: 2 * tin.full - 5 - (tin.full - 1) }
  const errors = await open(page, { job: desk(played(seed, ...g.actions.slice(0, falls - 1)), { books }) })
  await expect(command(page, 'job:go')).toHaveCount(0)
  // The ball that gets there puts the button on the board. The rest of the balls stay a choice.
  const now = await play(page, v, g, falls - 1, falls)
  await expect(command(page, 'job:go')).toHaveText('Take it and go')
  await expect(command(page, 'drop')).toBeEnabled()
  await tap(page, 'job:go')
  await expect(heading(page)).toHaveText('Paid in full')
  const over = now.setup - v.target
  const paid = tin.pay(books, crew, crew[0], over)
  expect(paid.also).toHaveLength(1)
  await expect(dialog(page).locator('.also')).toHaveText(`Also paid: ${full(paid.also[0])}.`)
  await expect(dialog(page).locator('.figures')).toContainText(
    `${n(now.setup)} taken, ${n(v.target)} owed. ${n(over)} went in the tin. The tin holds ${n(paid.books.tin)} of ${n(tin.full)}.`,
  )
  const s = await sheet(page)
  expect(s.inputs.at(-1)).toEqual({ type: 'go' })
  expect([s.state, s.log[0].score]).toEqual(['offer', now.setup])

  // At the doors of a cracked vault the same button stands on the card.
  await put(page, desk(played(seed, ...g.actions.slice(0, 4))))
  await expect(heading(page)).toHaveText('Pick a door')
  await tap(page, 'job:go')
  await expect(heading(page)).toHaveText('Paid in full')
  expect((await sheet(page)).log[0].score).toBe(g.setup)

  // And in the middle of a room, for what the room has paid for certain.
  const spun = played(138, ...wheel, choose('wheel'), { type: 'wheel' }, { type: 'wheel' })
  await put(page, desk(spun))
  await tap(page, 'job:go')
  await expect(heading(page)).toHaveText('Paid in full')
  expect((await sheet(page)).log[0].score).toBe(job.sure(job.heist(spun, cased)))
  expect(errors).toEqual([])
})

test('a vault that is lost can be called off from the job sheet, which says what that costs', async ({
  page,
}) => {
  test.setTimeout(120000)
  const errors = await open(page, { job: desk(job.open(4, 0)) })
  // Not before a ball has been played on it.
  await tap(page, 'job:sheet')
  await expect(command(page, 'job:quit')).toHaveCount(0)
  await tap(page, 'job:next')
  const first = await sheet(page)
  await perform(page, command(page, 'drop'))
  await tap(page, 'job:sheet')
  await dialog(page).locator('.quit summary', { hasText: 'Call vault 1 off' }).click()
  await expect(dialog(page).locator('.quit').first()).toContainText(
    'It rings alarm 1 of 3, as falling short would. The vault is dealt again at once.',
  )
  await tap(page, 'job:quit')
  // Straight onto the next deal, with no card in between.
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#toast')).toHaveText('Alarm 1 of 3 · Dealt again')
  await expect(plate(page)).toContainText('Alarms 1 / 3')
  await expect(page.locator('.balls .full')).toHaveCount(4)
  const again = await sheet(page)
  expect([again.stop, again.attempt, again.alarms, again.actions]).toEqual([0, 1, 1, []])
  expect(job.vault(again, cased).seed).not.toBe(job.vault(first, cased).seed)

  // From the doors too. The third says that it ends the job, and ends it on the front page.
  let s = job.open(4, 0)
  for (const lane of [0, 1]) s = job.quit(job.act(s, [drop(lane, 1)], cased), cased)
  s = job.act(s, line(job.vault(s, cased), false).actions.slice(0, 4), cased)
  expect([s.alarms, job.heist(s, cased).phase]).toEqual([2, 'doors'])
  await put(page, desk(s))
  await expect(heading(page)).toHaveText('Pick a door')
  await tap(page, 'job:sheet')
  await dialog(page).locator('.quit summary', { hasText: 'Call vault 1 off' }).click()
  await expect(dialog(page).locator('.quit').first()).toContainText('That is the third, and it ends the job.')
  await tap(page, 'job:quit')
  await expect(dialog(page).locator('.press.early h2')).toHaveText('Bells at the Works, nobody paid yet')
  expect(errors).toEqual([])
})

test('each door says how often it pays what the vault still needs, from the measured table', async ({
  page,
}) => {
  test.setTimeout(120000)
  const s = played(574, ...short),
    v = job.vault(s, cased),
    need = v.target - job.heist(s, cased).setup
  const errors = await open(page, { job: desk(s) })
  const door = (mode: string) => dialog(page).locator(`.doorlist > [data-cmd="choose:${mode}"]`)
  const card = async () => {
    await expect(heading(page)).toHaveText('Pick a door')
    await expect(dialog(page).locator('.jobdoor')).toContainText(`${n(need)} to go.`)
    await expect(dialog(page).locator('.doorlist > button')).toHaveCount(3)
    for (const mode of ['getaway', 'reels', 'diamond'] as const)
      await expect(door(mode)).toContainText(
        `${n(need)} or more: ${often(chance(mode, v.venue, v.twist, need))}`,
      )
    // The one door nobody has to open pays half on a job, and says so.
    await expect(door('getaway')).toContainText('Pays 50%.')
    await expect(door('reels')).not.toContainText('Pays')
  }
  await card()
  // The sheet opens over the doors and steps back to them.
  await tap(page, 'job:sheet')
  await expect(command(page, 'job:next')).toHaveText('Back to vault 1')
  await tap(page, 'job:next')
  await card()

  // When nothing behind them is likely to be enough, the card says that as plainly.
  const far = played(34, ...poor)
  expect(chance('getaway', job.vault(far, cased).venue, job.vault(far, cased).twist, 290)).toBeLessThan(0.15)
  await put(page, desk(far))
  await expect(dialog(page).locator('.jobdoor')).toContainText('290 to go. Every open door is a long shot.')
  await expect(command(page, 'job:go')).toHaveCount(0)

  // Cracked already: the room is a bonus, and a door says what it pays half of the time.
  const open4 = job.deal(seed, 0, 0, 0, [], cased)
  await put(page, desk(played(seed, ...line(open4).actions.slice(0, 4))))
  await expect(dialog(page).locator('.jobdoor')).toContainText('Cracked already. The room is a bonus')
  await expect(door('getaway')).toContainText(
    `${n(half('getaway', open4.venue, open4.twist))} or more: half of the time`,
  )
  expect(errors).toEqual([])
})

// ─────────────── nothing is lost on the way

test('every way out of a vault but “Park the job” comes back to it, and parking loses nothing', async ({
  page,
}) => {
  test.setTimeout(150000)
  let s = standing(1)
  const v = job.vault(s, cased),
    g = line(v)
  s = job.act(s, g.actions.slice(0, 2), cased)
  const errors = await open(page, { job: desk(s) })
  const before = await ledgers(page)
  const back = async () => {
    await expect(dialog(page)).toHaveCount(0)
    await at(page, 'Vault 2 of 5')
    await expect(page.locator('#score')).toHaveText(pad(job.heist(s, cased).setup))
    await expect(page.locator('.balls .full')).toHaveCount(2)
    expect(new URL(page.url()).hash).toBe('#job')
    expect(await sheet(page)).toEqual(s)
  }
  await back()

  // The map pin: a job picks its own locations, and none can be pressed.
  await command(page, 'places').first().click()
  await expect(heading(page)).toHaveText('Pick a location')
  await expect(dialog(page)).toContainText('This heist picks its own location. Park the job to choose yours.')
  await expect(dialog(page).locator('.place:enabled')).toHaveCount(0)
  await command(page, 'close').first().click()
  await back()

  // Practice, played to its end, left in the middle, and left by a refresh.
  const practise = async () => {
    await page.locator('nav [data-cmd="practice"]').click()
    await command(page, 'try:getaway').click()
    await expect(page.locator('#best')).toHaveText('Practice mode')
    await expect(plate(page)).toHaveCount(0)
  }
  await practise()
  await perform(page, command(page, 'drop'))
  await dialog(page).locator('[data-cmd="done"]').click()
  await back()
  await practise()
  await command(page, 'options').click()
  await expect(dialog(page).locator('[data-cmd="leave"]')).toHaveText('Exit practice')
  await dialog(page).locator('[data-cmd="leave"]').click()
  await back()
  await practise()
  await page.reload()
  await ready(page)
  await back()

  // A heist of the Lab's is played and left.
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await command(page, 'lab:dead-centre').click()
  await expect(page.locator('#best')).toHaveText('Lab heist')
  await command(page, 'options').click()
  await expect(dialog(page).locator('[data-cmd="leave"]')).toHaveText('Exit heist')
  await dialog(page).locator('[data-cmd="leave"]').click()
  await back()

  // A friend's code waits for the job to be parked.
  await command(page, 'options').click()
  await page.locator('#code').fill('/' + encode(line({ seed: 77 })))
  await command(page, 'join').click()
  await expect(page.locator('#invalid')).toHaveText('Park the job first.')
  await command(page, 'close').first().click()
  await back()

  // Parked from the Settings: the ordinary table, with the job waiting on it, one tap away.
  await command(page, 'options').click()
  await expect(dialog(page).locator('[data-cmd="leave"]')).toHaveCount(0)
  await dialog(page).locator('[data-cmd="frame:exit"]').click()
  const waits = page.locator('#tracker .parked')
  const parked = async () => {
    await expect(dialog(page)).toHaveCount(0)
    await expect(plate(page)).toHaveCount(0)
    await expect(page.locator('.stake')).toBeVisible()
    expect(new URL(page.url()).hash).toBe('')
    await expect(waits).toHaveText('Your job waitsVault 2 of 5, for ' + crew[1])
    expect(await sheet(page)).toEqual(s)
  }
  await parked()
  await waits.click()
  await back()

  // Parked in the middle of a room, where the button used to say “Exit heist”.
  const room = played(138, ...wheel, choose('wheel'), { type: 'wheel' })
  await put(page, desk(room))
  await expect(page.locator('#room .pb-spin')).toBeVisible()
  const bonus = await page.locator('#score').innerText()
  await expect(page.locator('#controls [data-cmd="leave"]')).toHaveCount(0)
  await page.locator('#controls [data-cmd="frame:exit"]').click()
  await expect(waits).toHaveText('Your job waitsVault 1 of 5, for ' + crew[0])
  await waits.click()
  await expect(page.locator('#room .pb-spin')).toBeVisible()
  await expect(page.locator('#score')).toHaveText(bonus)
  expect(await sheet(page)).toEqual(room)
  // Not a chip was staked, spent or won on any of it.
  expect(await ledgers(page)).toBe(before)
  expect(errors).toEqual([])
})

test('a job in hand waits on the front door, and steps back while chips are on the table', async ({
  page,
}) => {
  test.setTimeout(90000)
  const s = job.act(standing(2), [drop(1, 1)], cased)
  const errors = await open(page, { hash: '', job: desk(s) })
  const waits = page.locator('#tracker .parked')
  await expect(waits).toHaveText('Your job waitsVault 3 of 5, for ' + crew[2])
  await expect(waits).toBeInViewport({ ratio: 1 })
  await expect(command(page, 'drop')).toBeInViewport({ ratio: 1 })
  await command(page, 'options').click()
  await expect(dialog(page).locator('.parked')).toBeVisible()
  await dialog(page).locator('.parked').click()
  await at(page, 'Vault 3 of 5')
  await tap(page, 'job:sheet')
  await tap(page, 'job:home')
  await expect(waits).toBeVisible()

  // A buy-in puts it away until that heist is over.
  await perform(page, command(page, 'drop'))
  expect((await saved(page)).ride).not.toBeNull()
  await expect(waits).toHaveCount(0)
  await page.evaluate(() => (location.hash = '#job'))
  await expect(dialog(page)).toContainText('Finish your heist first. Your buy-in is on the table.')
  await command(page, 'close').last().click()
  expect(await sheet(page)).toEqual(s)
  expect(errors).toEqual([])
})

test('a friend’s challenge is still there after a look at the Job, refresh or no refresh', async ({
  page,
}) => {
  test.setTimeout(90000)
  const rival = line({ seed: 77 })
  const hash = encode(rival)
  const errors = await open(page, { hash })
  const challenged = async () => {
    await expect(page.locator('#best')).toHaveText('Rival ' + total(rival))
    expect(new URL(page.url()).hash).toBe(hash)
  }
  await challenged()
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await dialog(page).locator('.jobcard').click()
  await expect(heading(page)).toHaveText('The Job')
  expect(new URL(page.url()).hash).toBe('#job')
  await tap(page, 'job:home')
  await challenged()
  // The same with a refresh while the job is in front, and again after it.
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await dialog(page).locator('.jobcard').click()
  await page.reload()
  await ready(page)
  await expect(heading(page)).toHaveText('The Job')
  await tap(page, 'job:home')
  await challenged()
  await page.reload()
  await ready(page)
  await challenged()
  expect(errors).toEqual([])
})

for (const way of ['the arrow button', 'a tap on the glass'])
  test(`a nudge by ${way} is on the record the moment it is made, and a refresh cannot take it back`, async ({
    page,
  }) => {
    const v = job.vault(job.open(seed, 0), cased)
    const errors = await open(page, { still: false, job: desk(job.open(seed, 0)) })
    const nudge = async () => {
      if (way === 'the arrow button') return command(page, 'nudge:1').click()
      // The glass answers from the moment the arrows are drawn on it.
      const face = (await page.locator('.face').boundingBox())!
      while (!(await page.locator('#app.nudged').count())) {
        await page.mouse.click(face.x + face.width * 0.8, face.y + face.height * 0.5)
        await page.waitForTimeout(30)
      }
    }
    await settled(page)
    await command(page, 'drop').click()
    await nudge()
    await expect(command(page, 'nudge:1')).toHaveClass(/hit/)
    const noted = await page.evaluate(() => ({
      actions: JSON.parse(localStorage.getItem('pb-job')!).sheet.actions,
      flying: document.querySelector('#app')!.classList.contains('flight'),
    }))
    // Written down with the ball still in the air.
    expect(noted).toEqual({ actions: [drop(2, 1, 1)], flying: true })
    await page.reload()
    await ready(page)
    const expected = advance(start(v.seed, undefined, v.twist), drop(2, 1, 1)).setup
    await expect(page.locator('#score')).toHaveText(pad(expected))
    await expect(page.locator('.balls .full')).toHaveCount(3)

    // The staked heist keeps its record the same way.
    await tap(page, 'job:sheet')
    await tap(page, 'job:home')
    await page.waitForTimeout(200)
    await command(page, 'drop').click()
    await nudge()
    await expect(command(page, 'nudge:1')).toHaveClass(/hit/)
    const [flying, run] = await page.evaluate(() => [
      document.querySelector('#app')!.classList.contains('flight'),
      Object.values(localStorage).find((raw) => raw.includes('"nudge":1') && !raw.includes('"sheet"')),
    ])
    expect(flying).toBe(true)
    expect(run).toContain('"nudge":1')
    expect(errors).toEqual([])
  })

test('the second half of a double tap picks no gadget and skips no ball', async ({ page }) => {
  test.setTimeout(90000)
  const v = job.deal(seed, 0, 0, 0, [], cased),
    g = line(v)
  // A cracked vault, taken with a quick double tap that lands on the first card it can.
  const errors = await open(page, { still: false, job: desk(played(seed, ...g.actions.slice(0, 4))) })
  await settled(page)
  await dialog(page).locator('[data-cmd="job:go"]').click()
  await expect(heading(page)).toHaveText('Paid in full')
  const card = (await dialog(page).locator('.gadget').first().boundingBox())!
  await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2)
  await expect(heading(page)).toHaveText('Paid in full')
  expect(await sheet(page)).toMatchObject({ state: 'offer', kit: [] })
  // A moment later the same tap is a choice.
  await settled(page)
  await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2)
  await expect(dialog(page)).toHaveCount(0)
  await settled(page)
  expect((await sheet(page)).kit).toHaveLength(1)

  // DROP, twice: Skip has come up under the thumb, and the ball flies on.
  const button = (await command(page, 'drop').boundingBox())!
  const press = () => page.mouse.click(button.x + button.width / 2, button.y + button.height / 2)
  await press()
  await expect(page.locator('#app.flight')).toBeVisible()
  await press()
  await page.waitForTimeout(250)
  await expect(page.locator('#app.flight')).toBeVisible()
  expect((await sheet(page)).actions).toHaveLength(1)
  // Pressed on purpose it still skips.
  await page.waitForTimeout(300)
  await command(page, 'skip').click()
  await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 3000 })
  expect(errors).toEqual([])
})

test('a second tab of the job never undoes what the first one did, nor the first the second', async ({
  page,
}) => {
  test.setTimeout(150000)
  let s = standing(1)
  const errors = await open(page, { job: desk(s) })
  const other = await page.context().newPage()
  other.on('pageerror', (e) => errors.push(e.message))
  await other.setViewportSize(phone)
  await other.emulateMedia({ reducedMotion: 'reduce' })
  // This tab hears nothing of the other's, as when a phone has put it to sleep.
  await other.addInitScript(() => {
    const deaf = window as unknown as { deaf: boolean }
    addEventListener('storage', (e) => deaf.deaf && e.stopImmediatePropagation())
  })
  await other.goto('/#job')
  await ready(other)
  await at(other, 'Vault 2 of 5')

  // Two balls in one tab stand on the other's table a moment later.
  const v = job.vault(s, cased),
    g = line(v)
  const two = await play(page, v, g, 0, 2)
  await expect(other.locator('#score')).toHaveText(pad(two.setup))
  await expect(other.locator('#toast')).toHaveText('The job went on in another tab')
  await expect(other.locator('.balls .full')).toHaveCount(2)

  // Asleep, it misses the third. The ball it then plays on the old table counts for nothing.
  await other.evaluate(() => Object.assign(window, { deaf: true }))
  const three = await play(page, v, g, 2, 3)
  s = await sheet(page)
  await expect(other.locator('#score')).toHaveText(pad(two.setup))
  await perform(other, command(other, 'drop'))
  await expect(other.locator('#score')).toHaveText(pad(three.setup))
  await expect(other.locator('.balls .full')).toHaveCount(1)
  expect(await sheet(page)).toEqual(s)
  expect(errors).toEqual([])
})

test('“New job” on an old end card leaves the job that is running alone', async ({ page }) => {
  test.setTimeout(90000)
  let off = job.open(4, 0)
  while (off.state !== 'off') off = job.quit(job.act(off, [drop(0, 1)], cased), cased)
  const errors = await open(page, { job: desk(off) })
  await expect(dialog(page).locator('.press.early')).toBeVisible()
  // Another tab has long started the next one, and this one has slept through it.
  const running = job.act(standing(1), [drop(1, 1)], cased)
  await page.evaluate(
    (raw) => localStorage.setItem('pb-job', raw),
    JSON.stringify(desk(running, { jobs: 2 })),
  )
  await tap(page, 'job:new')
  await expect(dialog(page)).toHaveCount(0)
  await at(page, 'Vault 2 of 5')
  await expect(page.locator('#toast')).toHaveText('The job went on in another tab')
  expect(await sheet(page)).toEqual(running)

  // And a buy-in made in another tab does not strand the vault that is open here.
  const other = await page.context().newPage()
  await other.goto('/')
  await ready(other)
  await other.emulateMedia({ reducedMotion: 'reduce' })
  await perform(other, command(other, 'drop'))
  expect((await saved(page)).ride).not.toBeNull()
  await tap(page, 'job:sheet')
  await expect(heading(page)).toHaveText('Job sheet')
  await tap(page, 'job:next')
  await perform(page, command(page, 'drop'))
  expect((await sheet(page)).actions).toHaveLength(2)
  expect(errors).toEqual([])
})

// ─────────────── what stands on the table and on the cards

test('the fullest plate leaves the chutes and the Drop button clear on every screen, whatever the contract', async ({
  page,
}) => {
  test.setTimeout(240000)
  const errors = await open(page, { job: desk(standing(0)) })
  for (const id of job.contracts) {
    // Dead Centre is never the last vault's. Every other one is met there, with the kit full.
    const stop = id === 'dead-centre' ? 2 : 4
    let dealt = 1
    while (job.tour(dealt, 0)[stop].contract!.id !== id) dealt++
    const s = standing(stop, dealt),
      v = job.vault(s, cased)
    await page.setViewportSize(phone)
    await put(page, desk(job.act(s, line(v).actions.slice(0, 1), cased)))
    await expect(plate(page)).toContainText(v.contract!.name)
    for (const [width, height] of [
      [320, 568],
      [360, 640],
      [360, 660],
      [360, 740],
      [375, 667],
      [390, 844],
      [667, 375],
      [844, 390],
      [1366, 768],
    ]) {
      const where = `${id} at ${width} × ${height}`
      await page.setViewportSize({ width, height })
      // The plate is measured once it has been laid out again.
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
      )
      for (const el of [plate(page), command(page, 'drop')])
        await expect(el, where).toBeInViewport({ ratio: 1 })
      const [brass, face] = await Promise.all([
        plate(page).boundingBox(),
        page.locator('.face').boundingBox(),
      ])
      const beside = brass!.x >= face!.x + face!.width || brass!.x + brass!.width <= face!.x
      expect(beside || brass!.y + brass!.height <= face!.y + 1, where).toBe(true)
      // The contract, the alarms and the line to reach are never what gives way.
      for (const part of ['span', 'i', '.climb'])
        await expect(plate(page).locator(part).first(), where).toBeVisible()
    }
  }
  expect(errors).toEqual([])
})

test('the kit stands on the plate, and the tokens, the slips and the rules say the same of every drop', async ({
  page,
}) => {
  test.setTimeout(150000)
  const kit = ['left-glove', 'hand-mirror', 'kid-gloves', 'left-shim']
  const s = job.act(
    holding(kit, (_, to) => to.contract!.id === 'steady-hands'),
    [drop(0, 1)],
    cased,
  )
  const errors = await open(page, { job: desk(s) })
  const small = { width: 360, height: 640 }
  await page.setViewportSize(small)
  const tokens = plate(page).locator('.token')
  const slips = (id: string) => command(page, id).locator('.slip')
  const lit = () => tokens.evaluateAll((all) => all.map((el) => (el.classList.contains('lit') ? 1 : 0)))
  const asleep = () => tokens.evaluateAll((all) => all.map((el) => (el.classList.contains('asleep') ? 1 : 0)))
  const holds = async (s: job.Sheet) => {
    const g = job.heist(s, cased)
    for (const rail of [-1, 1])
      for (let lane = 0; lane < 5; lane++) {
        await page.keyboard.press(String(lane + 1))
        await page.keyboard.press(rail < 0 ? 'ArrowLeft' : 'ArrowRight')
        const said = asks(g, { lane, rail })
        expect(await lit()).toEqual(kitPays(g, { lane, rail, nudge: 0 }).map((points) => (points ? 1 : 0)))
        // The board says the same to somebody who cannot see it.
        const chutes = said.chutes.flatMap((points, i) => (points ? [`${points} from chute ${i + 1}`] : []))
        const label = expect(page.locator('canvas[aria-label]'))
        const words = chutes.length ? `Your kit pays ${chutes.join(', ')}.` : 'Your kit'
        await (chutes.length ? label : label.not).toHaveAttribute('aria-label', new RegExp(words))
        for (const [i, id] of ['left', 'right'].entries())
          await expect(slips(id)).toHaveText(said.rail[i].points > 0 ? ['+' + said.rail[i].points] : [])
      }
    expect(await asleep()).toEqual(kit.map((id) => (awake(g).includes(gadget(id)!) ? 0 : 1)))
  }
  await holds(s)
  expect(await asleep()).toEqual([0, 0, 0, 0])
  // Four tokens and the alarms share one row with the title, inside the plate.
  const [brass, ...row] = await plate(page)
    .locator('xpath=self::* | *[self::b or self::i] | *[contains(@class, "tokens")]')
    .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().toJSON() as DOMRect))
  expect(row).toHaveLength(3)
  for (const box of row) {
    expect(box.left).toBeGreaterThanOrEqual(brass.left)
    expect(box.right).toBeLessThanOrEqual(brass.right)
    expect(box.top).toBeLessThan(row[0].bottom)
    expect(box.bottom).toBeGreaterThan(row[0].top)
  }
  await expect(tokens).toHaveCount(4)

  // Steady Hands allows one nudge. Once it is spent, the gadgets that live on nudges are crossed out.
  const spent = job.act(s, [drop(4, 1, 1)], cased)
  await put(page, desk(spent))
  await holds(spent)
  expect(await asleep()).toEqual([0, 0, 1, 1])
  await expect(plate(page)).toHaveAttribute('aria-label', /Left Shim cannot pay again on this vault\./)
  await tap(page, 'job:sheet')
  await expect(dialog(page).locator('.tool > span')).toHaveText(
    kit.map(
      (id, i) =>
        `${gadget(id)!.name}. ${gadget(id)!.text}${i > 1 ? ' It cannot pay again on this vault.' : ''}`,
    ),
  )
  expect(errors).toEqual([])
})

test('a first gadget is explained all through its first vault, by what the drop in hand can pay it', async ({
  page,
}) => {
  const slip = 'The number on a slip is what your kit pays on this drop.',
    none = 'No number on a slip: your kit pays nothing on this drop.'
  const errors = await open(page)
  for (const [id, made, words] of [
    ['left-glove', [], slip],
    // One chute right of nothing, then of chute 1.
    ['right-boot', [], none],
    ['right-boot', [drop(0, 1)], slip],
    ['rubber-mallet', [drop(0, 1), drop(1, 1)], none],
    ['rubber-mallet', [drop(0, 1), drop(1, 1), drop(0, -1)], 'On this drop your kit pays for a nudge.'],
  ] as [string, Action[], string][]) {
    await put(page, desk(job.act(holding([id]), made, cased)))
    await expect(plate(page).locator('> span:not(.tokens, .climb)')).toHaveText(words)
  }
  // Somebody on a second job knows.
  await put(page, desk(job.act(holding(['right-boot']), [drop(0, 1)], cased), { jobs: 2 }))
  await at(page, 'Vault 2 of 5')
  await expect(plate(page)).not.toContainText('your kit pays')
  expect(errors).toEqual([])
})

test('a nudge says what it is worth to the kit, wakes its token, and the kit is counted up gadget by gadget', async ({
  page,
}) => {
  test.setTimeout(120000)
  const kit = ['left-shim', 'spirit-level', 'plumb-bob', 'doorstop']
  // From chute 3 with the rail to the left, after a drop that leaned left as well: a push to the left pays all four.
  const s = job.act(
    holding(kit, (_, to) => to.contract!.id !== 'steady-hands'),
    [drop(2, -1, -1)],
    cased,
  )
  const g = job.heist(s, cased),
    next = { type: 'drop' as const, lane: 2, rail: -1, nudge: -1 }
  const paid = kitPays(g, next),
    before = kitPays(g, { ...next, nudge: 0 })
  expect(paid.every(Boolean)).toBe(true)
  const more = paid.map((points, i) => points - before[i]).reduce((a, b) => a + b)
  expect(more).toBeGreaterThan(0)
  const errors = await open(page, { still: false, job: desk(s) })
  // When a token hops, and what the bar has got to by then.
  await page.evaluate(() => {
    const hops: { at: number; bar: string; hopping: number; slips: { left: number; right: number }[] }[] = []
    Object.assign(window, { hops })
    new MutationObserver((changes) => {
      if (changes.some((c) => (c.target as Element).classList.contains('hop')))
        hops.push({
          at: performance.now(),
          bar: document.querySelector('#tracker .climb.live strong')!.textContent!,
          hopping: document.querySelectorAll('.token.hop').length,
          slips: [...document.querySelectorAll('.token .slip')].map((el) =>
            el.getBoundingClientRect().toJSON(),
          ),
        })
    }).observe(document, { subtree: true, attributeFilter: ['class'] })
  })
  type Hops = {
    hops: { at: number; bar: string; hopping: number; slips: { left: number; right: number }[] }[]
  }
  const hops = () => page.evaluate(() => (window as unknown as Hops).hops)
  const v = job.vault(s, cased)
  const fall = async (a: Action) => {
    const from = job.heist(await sheet(page), cased)
    await settled(page)
    const { lane, rail } = a as Extract<Action, { type: 'drop' }>
    await page.keyboard.press(String(lane + 1))
    await page.keyboard.press(rail < 0 ? 'ArrowLeft' : 'ArrowRight')
    await page.evaluate(() => ((window as unknown as Hops).hops.length = 0))
    await command(page, 'drop').click()
    return { from, to: advance(from, a) }
  }
  const { to } = await fall(next)
  await expect(command(page, 'nudge:-1').locator('.slip')).toHaveText('+' + more)
  expect(
    await plate(page)
      .locator('.token')
      .evaluateAll((all) => all.map((el) => el.classList.contains('lit'))),
  ).toEqual(before.map(Boolean))
  await command(page, 'nudge:-1').click()
  await expect(plate(page).locator('.token.lit')).toHaveCount(4)
  await expect(page.locator('.nudges .slip')).toHaveCount(0)
  await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
  // One after the other, on the same bar the ball has just filled, and all of it within a second.
  const all = await hops()
  const short = (points: number) => `${n(points)} of ${n(v.target)} owed to ${crew[v.stop]}`
  const sum = paid.reduce((a, b) => a + b)
  let shown = to.setup - sum
  expect(all.map((h) => h.hopping)).toEqual([1, 2, 3, 4])
  expect(all.map((h) => h.bar)).toEqual(paid.map((points) => short((shown += points))))
  expect(all.at(-1)!.at - all[0].at).toBeLessThan(900)
  // Every figure stays up and none covers its neighbour's.
  const { slips } = all.at(-1)!
  expect(slips).toHaveLength(4)
  for (const [i, { left }] of slips.slice(1).entries()) expect(slips[i].right).toBeLessThanOrEqual(left)
  await expect(page.locator('#score')).toHaveText(pad(to.setup))
  await expect(page.locator('.token .slip')).toHaveCount(0)

  // Any key counts the rest at once.
  await page.evaluate(() =>
    new MutationObserver((_, watch) => {
      if (!document.querySelector('.token.hop')) return
      watch.disconnect()
      dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }))
    }).observe(document, { subtree: true, attributeFilter: ['class'] }),
  )
  const last = await fall(drop(2, 1))
  await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
  const quick = await hops()
  expect(kitPays(last.from, { lane: 2, rail: 1, nudge: 0 }).filter(Boolean).length).toBeGreaterThan(1)
  expect(quick.at(-1)!.at - quick[0].at).toBeLessThan(120)
  await expect(page.locator('#score')).toHaveText(pad(last.to.setup))
  expect(errors).toEqual([])
})

test('an offer shows three gadgets by their token, and says what one that reads the kit will find in it', async ({
  page,
}) => {
  const kit = ['left-glove', 'hand-mirror']
  let dealt = 1
  const offered = (stop: number) => job.offer({ seed: dealt, stop, kit: kit.slice(0, stop) })
  while (!kit.every((id, stop) => offered(stop).includes(id)) || !offered(2).includes('ring-of-keys')) dealt++
  const s = cracked(standing(2, dealt, 0, kit))
  const errors = await open(page, { job: desk(s, { told: true }) })
  await expect(heading(page)).toHaveText('Paid in full')
  const cards = dialog(page).locator('.gadget')
  await expect(cards.locator('span')).toHaveText(job.offer(s).map((id) => blurb(id, kit)))
  await expect(cards.locator('.token')).toHaveCount(3)
  await expect(dialog(page).locator('[data-cmd="job:take:ring-of-keys"]')).toContainText(
    'Works with your Left Glove and Hand Mirror.',
  )
  await expect(dialog(page).locator('.inkit')).toHaveText(/In your kit:\s*1\s*Left Glove\s*Hand Mirror/)
  // Nothing here says which one would have paid more.
  await expect(dialog(page)).not.toContainText('just cracked')
  // On every screen all three are seen before one is picked, and their words stay on the card.
  const inSight = async () => {
    for (const size of [phone, { width: 360, height: 640 }, { width: 1366, height: 768 }]) {
      await page.setViewportSize(size)
      await page.waitForTimeout(100)
      for (const card of await cards.all()) {
        await expect(card).toBeInViewport({ ratio: 1 })
        expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
      }
    }
  }
  await inSight()
  // The fullest card: a new contract on the last vault, and two gadgets that work with a kit of three.
  const three = [...kit, 'kid-gloves']
  dealt = 1
  const last = (stop: number) => job.offer({ seed: dealt, stop, kit: three.slice(0, stop) })
  while (
    !three.every((id, stop) => last(stop).includes(id)) ||
    !['matched-set', 'strong-arm'].every((id) => last(3).includes(id))
  )
    dealt++
  await put(page, desk(cracked(standing(3, dealt, 0, three)), { told: true }))
  await expect(dialog(page).locator('.ahead .new')).toBeVisible()
  await expect(cards.locator('em')).toHaveCount(2)
  await inSight()
  expect(errors).toEqual([])
})

test('what a drop has unlocked and added is said clear of the board, the drops, the target and the way out', async ({
  page,
}) => {
  test.setTimeout(90000)
  // A vault cracked with a ball to spare, so there is a way out to cover.
  const v = job.deal(seed, 0, 0, 0, [], cased)
  const errors = await open(page, { job: desk(played(seed, ...line(v).actions.slice(0, 3))) })
  await expect(command(page, 'job:go')).toBeVisible()
  for (const [width, height] of [
    [320, 568],
    [360, 640],
    [390, 844],
    [844, 390],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height })
    const covered = await page.evaluate(() => {
      const toast = document.querySelector('#toast')!,
        gain = document.createElement('b')
      toast.textContent = 'Unlocked • The Vault Reels + The Big Score + The Motherlode'
      gain.className = 'gain'
      gain.textContent = '+1240'
      gain.style.animation = 'none'
      document.querySelector('.scorebox')!.append(gain)
      const over = (a: Element, b: Element) => {
        const [p, q] = [a.getBoundingClientRect(), b.getBoundingClientRect()]
        return p.left < q.right && q.left < p.right && p.top < q.bottom && q.top < p.bottom
      }
      const all = ['.face', '.jobplate', '.balls', '#best', '[data-cmd="job:go"]']
      const hit = [toast, gain].flatMap((el) => all.filter((of) => over(el, document.querySelector(of)!)))
      gain.remove()
      return hit
    })
    expect(covered, `${width} × ${height}`).toEqual([])
  }
  expect(errors).toEqual([])
})

test('the plate stops asking for what is done, and for a nudge that is spent', async ({ page }) => {
  test.setTimeout(90000)
  const errors = await open(page, { job: desk(standing(0)) })
  const deal = (id: string, stop: number) => {
    let dealt = 1
    while (job.tour(dealt, 0)[stop].contract!.id !== id) dealt++
    return standing(stop, dealt)
  }
  // Three bolts cut, by whichever drops do it.
  const cut = deal('cut-the-power', 2)
  const v = job.vault(cut, cased)
  let g: Game | undefined
  for (let lanes = 0; !g; lanes++) {
    let h = start(v.seed, undefined, v.twist)
    for (let k = 0, rest = lanes; k < 3; k++, rest = Math.floor(rest / 5)) h = advance(h, drop(rest % 5, 1))
    if ([6, 7, 8].every((id) => h.tags.includes(id))) g = h
  }
  await put(page, desk(job.act(cut, g.actions.slice(0, 1), cased)))
  await expect(plate(page)).toContainText(/Tag all three bolts for 250 more\. [012] of 3\./)
  await put(page, desk(job.act(cut, g.actions, cased)))
  await expect(plate(page)).toContainText('Cut the Power. Done, for 250.')
  await expect(plate(page)).not.toContainText('Tag all three')

  const steady = deal('steady-hands', 4)
  await put(page, desk(job.act(steady, [drop(2, 1)], cased)))
  await expect(plate(page)).toContainText('One nudge for the whole heist.')
  await put(page, desk(job.act(steady, [drop(2, 1, 1)], cased)))
  await expect(plate(page)).toContainText('Steady Hands. Your nudge is spent.')
  await expect(plate(page)).not.toContainText('Save it')
  // No chips ride on a job: the score has the drums, and the chips are back on the ordinary tables.
  await expect(page.locator('#chips')).toBeHidden()
  await expect(page.locator('#score')).toHaveText(
    pad(total(job.heist(job.act(steady, [drop(2, 1, 1)], cased), cased))),
  )
  // Only the alarms wear the red pill. The bar is plain words from end to end.
  const words = bar(page).locator('i').first()
  expect(await words.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
  // A room has no marks and no kit, so the plate does not speak of them there.
  await put(page, desk(played(138, ...wheel, choose('wheel'))))
  await expect(bar(page)).toBeVisible()
  await expect(plate(page)).not.toContainText('Ringed symbol')
  expect(errors).toEqual([])
})

test('a save that makes no sense, or that older rules wrote, opens a new job and keeps the books', async ({
  page,
}) => {
  test.setTimeout(120000)
  let done = standing(4)
  const v = job.vault(done, cased)
  done = job.settle(done, { ...start(v.seed, undefined, v.twist), phase: 'done', setup: v.target }, cased)
  expect(done.state).toBe('done')
  const books = { ...tin.sign(tin.blank(), crew), tin: 340 }
  const errors = await open(page, { job: desk(standing(1), { books }) })
  const missed = { ...done, log: done.log.map((e) => ({ ...e, score: 0 })) }
  for (const [what, broken] of [
    ['an offer with no vault behind it', { ...standing(0), state: 'offer' }],
    ['a front page of nothing', { ...done, log: [] }],
    ['a cleared job that cracked nothing', missed],
    ['a job that is off with nothing to show', { ...done, state: 'off', alarms: 3, log: [] }],
    ['another edition of the rules', { ...standing(1), edition: '2.0.0-job1' }],
    [
      'a job from before the gadgets were changed',
      { ...standing(1), edition: standing(1).edition.replace('job4', 'job2'), kit: ['swag-bag'] },
    ],
    ['a job that is hardly one', { log: [] }],
  ] as const) {
    await put(page, desk(broken as job.Sheet, { books, also: [], cleared: [2, 0, 0] }))
    await expect(heading(page), what).toHaveText('The Job')
    await expect(dialog(page).locator('.shelved'), what).toContainText(
      'The job you had in hand could not be picked up again.',
    )
    // What the player had earned is still theirs.
    expect((await record(page)).books.tin, what).toBe(340)
    await expect(command(page, 'job:tier:1')).toHaveAttribute('aria-pressed', 'true')
  }
  // The next one starts like any other.
  await tap(page, 'job:start')
  await expect(dialog(page)).toHaveCount(0)
  await at(page, 'Vault 1 of 5')
  expect(errors).toEqual([])
})

test('the start card is set for whoever opens it: the first scale for a newcomer, the second for a regular', async ({
  page,
}) => {
  test.setTimeout(90000)
  const errors = await open(page, { heists: 19 })
  await expect(command(page, 'job:tier:0')).toHaveAttribute('aria-pressed', 'true')
  // Twenty heists at the ordinary tables, or one job cleared, and the first scale would be a stroll.
  await page.evaluate(() => {
    const bank = JSON.parse(localStorage.getItem('pb-bank')!)
    localStorage.setItem('pb-bank', JSON.stringify({ ...bank, heists: 20 }))
  })
  await page.reload()
  await ready(page)
  await expect(command(page, 'job:tier:1')).toHaveAttribute('aria-pressed', 'true')
  await expect(command(page, 'job:tier:0')).toHaveAttribute('aria-pressed', 'false')
  // With the rules open, as a newcomer has them, both ways on are in view on a laptop and on a phone.
  for (const [width, height] of [
    [1366, 768],
    [1280, 600],
    [390, 844],
  ]) {
    await page.setViewportSize({ width, height })
    for (const id of ['job:start', 'job:home'])
      await expect(command(page, id), `${id} at ${width}x${height}`).toBeInViewport({ ratio: 1 })
  }
  // Closing the card and coming back is no way to another job.
  const { draft } = await record(page)
  await tap(page, 'job:home')
  await page.evaluate(() => (location.hash = '#job'))
  await expect(heading(page)).toHaveText('The Job')
  expect((await record(page)).draft).toBe(draft)
  expect(errors).toEqual([])
})

test('the keyboard starts on the next step, and on the heading where there is a choice', async ({ page }) => {
  test.setTimeout(90000)
  const errors = await open(page, { job: desk(standing(1)) })
  await tap(page, 'job:sheet')
  await expect(command(page, 'job:next')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog(page)).toHaveCount(0)
  // The doors and the gadgets are choices: nothing is pointed at, and Enter takes nothing.
  await put(page, desk(played(574, ...short)))
  await expect(heading(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(heading(page)).toHaveText('Pick a door')
  const v = job.deal(seed, 0, 0, 0, [], cased)
  await put(page, desk(played(seed, ...line(v).actions)))
  await expect(heading(page)).toHaveText('Paid in full')
  await expect(heading(page)).toBeFocused()
  await page.keyboard.press('Enter')
  expect((await sheet(page)).state).toBe('offer')
  // The board says its marks aloud.
  await put(page, desk(job.open(seed, 0)))
  const [symbol, cup] = v.twist.marks![0]
  await expect(page.locator('canvas[aria-label]')).toHaveAttribute(
    'aria-label',
    new RegExp(
      `A ringed ${['moon', 'star', 'bolt'][Math.floor(symbol / 3)]} pays 150 more, and cup ${cup + 1} 200 more`,
    ),
  )
  expect(errors).toEqual([])
})

test('the front page counts the take up, and falls silent when it is turned', async ({ page }) => {
  test.setTimeout(90000)
  let done = standing(4)
  const v = job.vault(done, cased)
  done = job.settle(
    done,
    { ...start(v.seed, undefined, v.twist), phase: 'done', setup: v.target + 100 },
    cased,
  )
  const hand = desk(done, { cleared: [1, 0, 0], best: [{ take: job.take(done), alarms: 0 }, null, null] })
  const errors = await open(page, { still: false, job: hand })
  const take = dialog(page).locator('[data-take]')
  await expect(dialog(page).locator('.press.counting')).toBeVisible()
  // Vault by vault, up to the whole of it, with the stamp last.
  await expect(take).toHaveText(n(done.log[0].score + done.log[1].score), { timeout: 10000 })
  await expect(dialog(page).locator('.press:not(.counting)')).toBeVisible({ timeout: 10000 })
  await expect(take).toHaveText(n(job.take(done)))
  await expect(dialog(page).locator('.stamp')).toBeInViewport()
  expect((await seen(page)).cues.at(-1)).toBe('fanfare')

  // Turned in the middle of the count: not another chime over whatever comes next.
  await page.reload()
  await ready(page)
  await settled(page)
  await expect(dialog(page).locator('.press.counting')).toBeVisible()
  await tap(page, 'job:home')
  await expect(dialog(page)).toHaveCount(0)
  await forget(page)
  await page.waitForTimeout(1500)
  expect((await seen(page)).cues.filter((cue) => ['cup', 'fanfare'].includes(cue))).toEqual([])
  expect(errors).toEqual([])
})

test('the Job opens from the Lab, and waits while chips are on the table', async ({ page }) => {
  const errors = await open(page, { hash: '' })
  await command(page, 'options').click()
  await command(page, 'lab').click()
  await expect(dialog(page).locator('.jobcard')).toContainText('The Job')
  await dialog(page).locator('.jobcard').click()
  await expect(heading(page)).toHaveText('The Job')
  await expect(dialog(page).locator('.scale')).toHaveCount(job.tiers.length)
  expect(new URL(page.url()).hash).toBe('#job')
  await tap(page, 'job:home')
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
    await perform(page, command(page, 'drop'))
    const score = await page.locator('#score').innerText()
    await page.reload()
    await ready(page)
    await expect(page.locator('.balls .full')).toHaveCount(3)
    await expect(page.locator('#score')).toHaveText(score)
    // The card would open once the page has started, over the vault.
    await page.waitForTimeout(600)
    await expect(dialog(page)).toHaveCount(0)
    await at(page, 'Vault 1 of 5')
    expect(errors).toEqual([])
  })
})
