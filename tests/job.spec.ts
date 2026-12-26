import { readFileSync } from 'node:fs'
import { test, expect, type Locator, type Page } from '@playwright/test'
import { breathe } from './support'
import * as bank from '../src/bank'
import { encode } from '../src/challenge'
import { cues } from '../src/flight'
import { initPhysics, shoot } from '../src/physics'
import { advance, start, titles, type Action, type Game, type Mode } from '../src/rules'
import { drive, escapePay, startGap, type Chase } from '../src/games/chase'
import { gadget, kitPays, marked, markPay } from '../src/games/kit'
import { asks, awake, fights, food, lost } from '../src/games/hints'
import { band, chutes, raised as heard } from '../src/games/band'
import { allows, missing, onBoard, openDoors, waiting, type Twist } from '../src/games/twist'
import { chance, getawayHere, half, often } from '../src/games/jobodds'
import { venues } from '../src/tricks'
import { figure } from '../src/slips'
import { list as listed } from '../src/today/day'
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
const plain = (html: string) => html.replace(/<.*?>/g, '')
const total = (g: Game) => g.setup + g.bonus
/** What a kit adds to each mark, all its gadgets together. */
const raised = (paid: number[]) => paid.reduce((sum, more) => sum + more, 0)
const drop = (lane: number, rail: number, nudge = 0): Action => ({ type: 'drop', lane, rail, nudge })
const choose = (mode: Mode): Action => ({ type: 'choose', mode })
const safe = (index: number): Action => ({ type: 'pick', index })

const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const dialog = (page: Page) => page.locator('dialog[open]')
const heading = (page: Page) => dialog(page).locator('h2').first()
const plate = (page: Page) => page.locator('#tracker .jobplate')
const bar = (page: Page) => plate(page).locator('.climb strong')
/** The ball as it stands to be let go: the chute that is picked and the way the rail leans. */
const aimedAt = async (page: Page) => ({
  lane: Number(/chute (\d)/i.exec(await command(page, 'drop').innerText())![1]) - 1,
  rail: (await command(page, 'left').getAttribute('aria-pressed')) === 'true' ? -1 : 1,
  nudge: 0,
})
const saved = (page: Page): Promise<bank.Bank> =>
  page.evaluate(() => JSON.parse(localStorage.getItem('pb-bank') ?? 'null'))
/** Everything the game keeps but the job itself: the bank, the wardrobe, each board's ledger. */
const ledgers = (page: Page) =>
  page.evaluate(() =>
    JSON.stringify(
      Object.entries(localStorage)
        .filter(([key]) => !key.startsWith('pb-job'))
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
/** How many vaults a search looks at. One that finds nothing is to say so, not to go on for ever. */
const enough = 3000
const none = () => new Error('No vault goes that way')
/** The first job that offers these gadgets one after the other, and deals the vault
 * after them like this. It stands at that vault. */
function holding(kit: string[], like: (dealt: number, to: job.Stop) => boolean = () => true, tier = 0) {
  for (let dealt = 1, looked = 0; looked < enough; dealt++) {
    if (!kit.every((id, stop) => job.offer({ seed: dealt, stop, kit: kit.slice(0, stop) }).includes(id)))
      continue
    if (like(dealt, job.tour(dealt, tier)[kit.length])) return standing(kit.length, dealt, tier, kit)
    looked++
  }
  throw none()
}
/** What the cards of an offer say: the gadget, what it reads in the kit and what it cannot do with it. */
const blurb = (id: string, s: job.Sheet) => {
  const card = gadget(id)!,
    v = job.vault(job.pick(s, id), cased)
  const list = (all: { name: string }[], word: string) =>
    [
      ...all.slice(0, -2).map((g) => g.name),
      all
        .slice(-2)
        .map((g) => g.name)
        .join(` ${word} `),
    ].join(', ')
  const [works, foes] = [food(card, s.kit), fights(card, s.kit)]
  // The deals on which a chute that the card is about is shut.
  const barred = rounds(s.seed, s.stop + 1, s.alarms).flatMap((lane, i) =>
    chutes(card).includes(lane)
      ? [`chute ${lane + 1} is shut on the ${['first', 'second', 'third'][i]} deal`]
      : [],
  )
  return (
    card.text +
    (works.length ? ` Works with your ${list(works, 'and')}.` : '') +
    (foes.length ? ` No vault pays both this and your ${list(foes, 'or')}.` : '') +
    (barred.length ? ` ${barred.join(', ').replace('c', 'C')}.` : '') +
    (barred.length || awake(start(v.seed, undefined, v.twist)).includes(card)
      ? ''
      : ' It sleeps at the next vault.')
  )
}
/** The chutes the watchman shuts at a vault: one for each deal there can still be of it. */
const rounds = (dealt: number, stop: number, alarms = 0, attempt = 0) =>
  Array.from({ length: job.alarms - alarms }, (_, i) => job.watched(dealt, stop, attempt + i)!)
/** The same as every card says it. */
const shuts = (...at: Parameters<typeof rounds>) => {
  const [now, ...then] = rounds(...at).map((lane) => `chute ${lane + 1}`)
  return `The watchman ${at[3] ? 'has moved, and shuts' : 'shuts'} ${now}${then.length ? `, after ${at[3] ? 'another' : 'an'} alarm ${then.join(', then ')}` : ''}.`
}
/** A chute the watchman leaves open, the first of them or a later one. */
const free = (s: job.Sheet, i = 0) =>
  [0, 1, 2, 3, 4].filter((lane) => lane !== job.watched(s.seed, s.stop, s.attempt))[i]
/** The first vault of a job after these inputs. */
const played = (dealt: number, ...actions: Action[]) => job.act(job.open(dealt, 0), actions, cased)
/** The first job whose first vault can stand at the doors like this after four plain drops,
 * no chute twice and the rail as it was. */
function stands(is: (g: Game, v: job.Vault) => boolean) {
  const balls = [0, 1, 2, 3, 4].flatMap((first) =>
    [1, -1].map((rail) => [0, 2, 4, 1].map((k) => drop((first + k) % 5, rail))),
  )
  for (let dealt = 1; dealt < enough; dealt++) {
    const v = job.deal(dealt, 0, 0, 0, [], cased)
    for (const four of balls) {
      const g = four.reduce(advance, start(v.seed, undefined, v.twist))
      if (is(g, v)) return { s: played(dealt, ...four), dealt, four, v, g }
    }
  }
  throw none()
}
/** How often a door pays some points or more, as its card prints it. The Getaway is asked on
 * the board it stands behind, the other rooms in the measured table. */
const share = (mode: Mode, g: Game, points: number) =>
  mode === 'getaway' ? getawayHere(g, cased).chance(points) : chance(mode, g.seed % 5, g.twist, points)
const evenly = (mode: Mode, g: Game) =>
  mode === 'getaway' ? getawayHere(g, cased).half : half(mode, g.seed % 5, g.twist)
/** How often a door makes what is missing. */
const makes = (g: Game, mode: Mode) => share(mode, g, missing(g))
/** The name of the card at the doors: it counts the ways out until the sum is made. A Getaway
 * that never pays that much on this board is none. */
const titled = (g: Game) => {
  const ways = openDoors(g).filter((m) => m !== 'getaway' || makes(g, m))
  return missing(g) ? ['Out of reach', 'One way out', 'Two ways out'][ways.length] : 'Pick a door'
}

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
          bar: at('#tracker .climb strong')?.textContent ?? '',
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
/** The page has started: a card is up, or something on the table can be pressed. The way in is
 * tonight's job. These dice deal a job of one's own, which is one card further. */
async function ready(page: Page) {
  await expect(page.locator('dialog[open] h2, #app[data-phase]:not(.flight)').first()).toBeVisible({
    timeout: 30000,
  })
  if (await dialog(page).locator('.scales ~ .ways [data-cmd="job:turn:own"]').count())
    await tap(page, 'job:turn:own')
}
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
  await breathe(page)
}
/** A whole heist on a vault, worked out from the rules: four drops without a
 * nudge, each the best or the worst the vault allows next, then the Getaway. */
function line(v: { seed: number; twist?: Twist }, best: boolean | boolean[] = true): Game {
  let g = start(v.seed, undefined, v.twist)
  while (g.phase === 'setup') {
    const most = Array.isArray(best) ? best[g.step] : best
    let pick: Game | undefined
    for (let lane = 0; lane < 5; lane++)
      for (const rail of [-1, 1]) {
        if (!allows(g, lane, 0)) continue
        const h = advance(g, drop(lane, rail))
        if (!pick || (most ? h.setup > pick.setup : h.setup < pick.setup)) pick = h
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
    const was = now
    now = advance(now, a)
    if (a.type === 'choose') {
      await expect(heading(page)).toHaveText(titled(was))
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
/** After a vault that held neither the card, nor the plate behind it, nor what a screen
 * reader hears of the two says how much it was short of. One soft knock is all it gets. */
async function unsaid(page: Page, { score, target }: Pick<job.Entry, 'score' | 'target'>) {
  const words = await page.locator('dialog[open], .jobplate').evaluateAll((all) =>
    all
      .flatMap((el) => [el, ...el.querySelectorAll('*')])
      .flatMap((el) => [
        el.matches('dialog, .jobplate') ? el.textContent! : '',
        ...['aria-label', 'title', 'alt'].map((name) => el.getAttribute(name) ?? ''),
      ])
      .join('\n'),
  )
  // What a room pays is said in percent, and may be the same figure.
  for (const points of [score, target - score])
    expect(words).not.toMatch(new RegExp(`(?<![\\d,])${n(points)}(?![\\d,%])`))
  expect(words).not.toMatch(/\bshort\b|\bscored\b|\bneeded\b|almost|nearly/i)
  await expect(dialog(page).locator('.climb, .line')).toHaveCount(0)
  if (await plate(page).count()) {
    await expect(bar(page)).toHaveText(/^Still owed to /)
    await expect(plate(page).locator('.climb u')).toHaveCSS('width', '0px')
  }
  expect((await seen(page)).cues.at(-1)).toBe('stop')
}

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
    'If you know the boards',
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
    `Dot: tap chute ${tip.lane + 1}, ${tip.rail < 0 ? 'tilt the rail left' : 'leave the rail right'}, press Drop. That pays ${tip.points}.`,
  )
  await expect(page.locator('#best')).toHaveText('Target ' + n(v.target))
  await expect(page.locator('#app')).toHaveAttribute('data-venue', String(v.venue))
  await expect(page.locator('.stake')).toHaveCount(0)
  for (const el of [plate(page), command(page, 'drop')]) await expect(el).toBeInViewport({ ratio: 1 })
  expect(new URL(page.url()).hash).toBe('#job')

  // Her drop pays what she said. Then a line a ball: the nudge, the marks and what the symbols are for.
  // Two dull balls in the middle leave the last one something to do.
  let g = line(v, [true, false, false, true])
  expect(g.actions[0]).toEqual(drop(tip.lane, tip.rail))
  await play(page, v, g, 0, 1)
  await expect(page.locator('#score')).toHaveText(pad(tip.points))
  await expect(plate(page)).toContainText(
    'Dot: when time slows, tap an arrow and the ball is nudged that way.',
  )
  await play(page, v, g, 1, 2)
  await expect(plate(page)).toContainText(
    'Dot: two marks pay extra, the ringed symbol 150 and the framed cup 200.',
  )
  await play(page, v, g, 2, 3)
  // With one ball to go she names the ways out, and so does the list of doors beside the symbols.
  const three = g.actions.slice(0, 3).reduce(advance, start(v.seed, undefined, v.twist))
  expect([missing(three) > 0, openDoors(three).length]).toEqual([true, 1])
  await expect(plate(page)).toContainText('Dot: if this one falls short, you have one throw in the Getaway.')
  await expect(command(page, 'keys').last()).toHaveText('Three bolts light a second way out')
  await play(page, v, g, 3)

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
      // What the tin holds is told once, and folded away with the figures from then on.
      const holds = `The tin holds ${n(books.tin)} of ${n(tin.full)}`
      await expect(dialog(page).locator('.figures')).toHaveText(
        `${n(e.score)} taken, ${n(e.target)} owed. ${n(e.score - e.target)} went in the tin.` +
          (paid.also.length
            ? ` That filled it, and it paid ${listed(paid.also)} too.`
            : stop
              ? ''
              : ` ${holds}, and a full one pays one more name.`),
      )
      await expect(dialog(page).locator('.foot details p')).toHaveText(holds + '.')
    }
    await card()
    const lines = await dialog(page).locator('.line strong').allTextContents()
    expect(lines.reduce((sum, text) => sum + Number(text.replace(/\D/g, '')), 0)).toBe(e.score)
    const next = plan[stop + 1]
    await expect(dialog(page).locator('.ahead')).toHaveText(
      `${stop === job.stops - 2 ? 'The last vault' : 'Next'}: ${crew[stop + 1]} is owed ${n(next.target)} at ${venues[next.venue].name}. ${shuts(seed, stop + 1)}` +
        (next.contract ? `New contract: ${next.contract.name}. ${job.rule(next)}` : ''),
    )
    s = await sheet(page)
    expect(s.state).toBe('offer')
    const cards = job.offer(s)
    const gadgets = dialog(page).locator('.gadget')
    await expect(gadgets).toHaveCount(3)
    for (const [i, id] of cards.entries()) {
      await expect(gadgets.nth(i)).toHaveAttribute('data-cmd', 'job:take:' + id)
      await expect(gadgets.nth(i).locator('b')).toHaveText(gadget(id)!.name)
      await expect(gadgets.nth(i).locator('span')).toHaveText(blurb(id, s))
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
    if (v.contract) await expect(plate(page)).toContainText(v.contract.name + '. ' + job.rule(v))
    await expect(plate(page).locator('.token')).toHaveCount(s.kit.length)
    // What the first ball does for the kit is said before it is let go, for the chute and the
    // rail that still stand as the last ball of the vault before left them.
    await expect(plate(page).locator('.wakes')).toHaveText(
      plain(band(job.heist(s, cased), await aimedAt(page))),
    )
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
    // The vault it stands at says what the watchman shuts, set apart from the name of the place.
    await expect(stops.nth(1).locator('small')).toHaveText(`${venues[v.venue].name} · ${shuts(seed, 1)}`)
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
  await expect(paper.locator('.due')).toHaveText(
    `${n(plan.reduce((sum, to) => sum + to.target, 0))} of it was owed`,
  )
  const close = s.log.reduce((a, b) => (b.score - b.target < a.score - a.target ? b : a))
  await expect(paper.locator('.facts')).toContainText(
    `Closest: ${n(close.score - close.target)} over at ${venues[plan[close.stop].venue].name}.`,
  )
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
  expect((await record(page)).cleared).toEqual([1, 0, 0, 0])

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
    // A miss is the alarm that rang, who is still owed, and what comes next.
    await expect(heading(page)).toHaveText(`Alarm ${alarm} of 3`)
    await unsaid(page, { score, target })
    await expect(dialog(page).locator('.debt')).toHaveText(`Still owed: ${full(crew[0])}.`)
    await expect(dialog(page)).toContainText(
      alarm === 1 ? 'Alarm 3 ends the job.' : 'One more alarm ends the job.',
    )
    // Dot has a word for it, and it is a hint or a joke, never how close it was.
    await expect(dialog(page).locator('.note')).toHaveText(/^“.+” Dot$/)
    await expect(dialog(page).locator('.note')).not.toContainText(/almost|close|nearly/i)
    // The way out stands beside the way on, as large as that is.
    const [on, out] = await dialog(page)
      .locator('.actions button')
      .evaluateAll((all) => all.map((el) => el.getBoundingClientRect()))
    await expect(dialog(page).locator('.actions button')).toHaveText(['Deal it again', 'Park the job'])
    expect(out.top).toBeCloseTo(on.top, 0)
    expect(out.width).toBeCloseTo(on.width, 0)
    expect(out.height).toBeCloseTo(on.height, 0)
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
  expect(cues).toEqual(['stop', 'stop', 'stop'])

  // The third alarm has a front page too: how far the night got and who is still owed.
  const paper = dialog(page).locator('.press.early')
  const page1 = async () => {
    await expect(paper.locator('h2')).toHaveText('Bells at the Works, nobody paid yet')
    await expect(paper.locator('.last')).toContainText('Nobody paid yet stop Still owed ' + crew.join(', '))
    await expect(paper.locator('[data-take]')).toHaveText('0')
    await expect(paper.locator('.held')).toHaveText(`${venues[venue].name}${n(target)}Held`)
    await expect(paper.locator('.stamp')).toHaveText('Carried over5 names still owed')
  }
  await page1()
  await unsaid(page, { score, target })
  s = await sheet(page)
  expect([s.state, s.alarms, s.log.length, job.take(s)]).toEqual(['off', 3, 3, 0])
  expect(job.replay(seed, 2, s.inputs, cased)).toEqual(s)
  await page.reload()
  await ready(page)
  await page1()

  // The next job costs nothing and starts at once, for the five who are still owed.
  await tap(page, 'job:new')
  await expect(heading(page)).toHaveText('The Job')
  await expect(dialog(page).locator('.owed b')).toHaveText(crew)
  await expect(dialog(page).locator('.owed em').first()).toHaveText(/^is still owed /)
  await expect(dialog(page).locator('.best')).toHaveCount(0)
  await tap(page, 'job:start')
  await expect(dialog(page)).toHaveCount(0)
  await at(page, 'Vault 1 of 5')
  expect(await ledgers(page)).toBe(before)
  expect(errors).toEqual([])
})

// ─────────────── the target line

/** A vault that is short with both ways out, and whose second safe makes the sum. */
const blown = () =>
  stands((g, v) => {
    if (!missing(g) || !openDoors(g).includes('dynamite')) return false
    const [one, two] = [1, 2].map((k) => safes.slice(0, k + 1).reduce(advance, g))
    // The second safe has a way to climb before the target falls, so that the climb can be seen.
    return (
      job.sure(one) > g.setup && job.sure(one) < v.target - 99 && job.sure(two) >= v.target && two.tunnel < 0
    )
  })
/** The hall of safes and two of them, at opposite corners. No keg in one reaches the other. */
const safes = [choose('dynamite'), safe(0), safe(8)]
/** Short, with machines lit that wait for the sum and nothing but the Getaway open, which will do. */
const shut = () =>
  stands((g) => openDoors(g).length === 1 && waiting(g).length > 1 && makes(g, 'getaway') > 0.3)
/** Short by more than the Getaway pays most of the time, and nothing else is open. */
const poor = () =>
  stands((g) => {
    const p = missing(g) && openDoors(g).length === 1 ? makes(g, 'getaway') : 0
    return p > 0 && p < 0.15
  })

test('the bar climbs with what the room has shown, and the target falls there and then, never sooner', async ({
  page,
}) => {
  test.setTimeout(150000)
  // With the motion on: this is about the moment itself.
  const { dealt, four, v, g } = blown(),
    { setup } = g
  const at4 = played(dealt, ...four, safes[0])
  const errors = await open(page, { still: false, job: desk(at4) })
  await expect(bar(page)).toHaveText(`${n(setup)} of ${n(v.target)} owed to ${crew[0]}`)
  const blow = async (s: job.Sheet, a: Action) => {
    const after = job.act(s, [...s.actions, a], cased)
    await forget(page)
    await page
      .locator('#room .pb-safe')
      .nth((a as { index: number }).index)
      .click()
    await expect(bar(page)).toHaveText(said(v, job.heist(after, cased)), { timeout: 30000 })
    await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
    return { after, seen: await seen(page) }
  }
  const figure = (text: string) => Number(/[\d,]+(?= of)/.exec(text)?.[0].replace(/,/g, '') ?? NaN)

  // The first safe pays, and the vault still stands: the bar climbs, and nobody cheers.
  const first = await blow(at4, safes[1])
  expect(job.sure(job.heist(first.after, cased))).toBeLessThan(v.target)
  expect(first.seen.frames.some((f) => f.gold || f.stamp)).toBe(false)
  // A safe is counted up in a third of a second, so a slow page shows only some of the figures between.
  expect(new Set(first.seen.frames.map((f) => f.bar)).size).toBeGreaterThan(2)
  expect([first.seen.banners, first.seen.cues.filter((cue) => ['win', 'fanfare'].includes(cue))]).toEqual([
    0,
    [],
  ])

  // The second crosses. The bar is never ahead of the room's own count, and it
  // turns gold, wears the stamp and sounds in the same frame that count gets there.
  const second = await blow(first.after, safes[2])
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
  await expect(dialog(page).locator('.jobdoor')).toContainText('Paid already.')
  expect(errors).toEqual([])
})

test('a last ball that cracks the vault high up is still counted to the end before the doors come', async ({
  page,
}) => {
  // The sum is made more than two seconds before this ball is in a cup.
  let dealt = 1
  const find = () => {
    for (; dealt < enough; dealt++) {
      const v = job.deal(dealt, 0, 0, 0, [], cased)
      for (let lane = 0; lane < 5; lane++) {
        const before = [0, 1, 2].map(() => drop(lane, 1)).reduce(advance, start(v.seed, undefined, v.twist))
        if (before.setup >= v.target) continue
        const { seed, step, tags } = before
        const paid = cues([shoot(seed, step, lane, 1, 0)], {
          ...{ seed, step, tags, hits: [], gold: -1, theme: 'setup' },
          ...onBoard(before),
        }).filter((c) => c.points)
        let sum = before.setup
        const made = paid.find((c) => (sum += c.points) >= v.target)
        if (made && paid.at(-1)!.time - made.time > 130) return { g: advance(before, drop(lane, 1)), before }
      }
    }
    throw none()
  }
  const { g, before } = find()
  const errors = await open(page, { still: false, job: desk(played(dealt, ...before.actions)) })
  await settled(page)
  await page.evaluate(() => {
    const times: Record<string, number> = {}
    Object.assign(window, { times })
    const look = () => {
      times[document.querySelector('#score')!.textContent!] ??= performance.now()
      if (document.querySelector('dialog[open]')) times.card ??= performance.now()
      else requestAnimationFrame(look)
    }
    look()
  })
  await command(page, 'drop').click()
  await expect(heading(page)).toHaveText('Pick a door', { timeout: 30000 })
  const times = await page.evaluate(() => (window as unknown as { times: Record<string, number> }).times)
  // The drums have come to rest on it, and there was time to read it.
  expect(times.card - times[pad(total(g))]).toBeGreaterThan(500)
  expect(errors).toEqual([])
})

test('a last ball that falls short is counted to the end before the doors open over it', async ({ page }) => {
  // The plan of a whole vault is kept, and its last ball strikes a mark with it. On the Master
  // Scale that can still fall short.
  const before = [drop(3, 1), drop(0, 1, 1), drop(2, 1)]
  const at = (dealt: number) => job.act(standing(1, dealt, 2, ['rubber-mallet']), before, cased)
  const s = at(
    holding(
      ['rubber-mallet'],
      (dealt, to) => {
        if (job.watched(dealt, 1) !== 4) return false
        const g = advance(job.heist(at(dealt), cased), drop(1, 1))
        return job.sure(g) < to.target && g.events.some((e) => e.label === 'Rubber Mallet')
      },
      2,
    ).seed,
  )
  const v = job.vault(s, cased),
    g = advance(job.heist(s, cased), drop(1, 1))
  expect([g.phase, job.sure(g) < v.target]).toEqual(['doors', true])
  const errors = await open(page, { still: false, job: desk(s, { jobs: 2 }) })
  await settled(page)
  await page.keyboard.press('2')
  await page.evaluate(() => {
    const times: Record<string, number> = {}
    Object.assign(window, { times })
    const look = () => {
      const bar = document.querySelector('#tracker .climb strong')?.textContent ?? ''
      if (bar) times[bar] ??= performance.now()
      if (document.querySelector('dialog[open]')) times.card ??= performance.now()
      else requestAnimationFrame(look)
    }
    look()
  })
  await command(page, 'drop').click()
  await expect(heading(page)).toHaveText(titled(g), { timeout: 30000 })
  const times = await page.evaluate(() => (window as unknown as { times: Record<string, number> }).times)
  expect(times.card - times[said(v, g)]).toBeGreaterThan(600)
  expect(errors).toEqual([])
})

test('a vault that is missed is never cheered, whatever its drops paid and whichever room it ends in', async ({
  page,
}) => {
  test.setTimeout(150000)
  // A first ball that pays most of a wage is well over what earns a banner on an ordinary heist.
  const big = drop(2, 1)
  const first = (dealt: number) => {
    const v = job.deal(dealt, 0, 0, 0, [], cased)
    return { v, g: advance(start(v.seed, undefined, v.twist), big) }
  }
  let rich = 1
  while (first(rich).g.setup < 500 || first(rich).g.setup >= first(rich).v.target) rich++
  const errors = await open(page, { job: desk(job.open(rich, 0)) })
  const quiet = async () => {
    const { banners, cues } = await seen(page)
    expect(banners).toBe(0)
    expect(cues.filter((cue) => ['win', 'fanfare'].includes(cue))).toEqual([])
  }
  await play(page, first(rich).v, first(rich).g)
  await quiet()

  // The three ways out through the Getaway, each of them short once more.
  const steer = (lane: number): Action => ({ type: 'steer', lane })
  const rooms: Action[][] = [
    [{ type: 'chase' }, steer(0), steer(2), steer(0)],
    [{ type: 'quiet' }, drop(0, 1), drop(2, 1), drop(4, 1)],
    [{ type: 'volley', wide: true, rail: 1 }],
  ]
  for (const room of rooms) {
    const way = [choose('getaway'), ...room]
    const { dealt, four } = stands((g, v) => !!missing(g) && job.sure(way.reduce(advance, g)) < v.target)
    // A volley is thrown from the room itself. The other two are games of their own behind it.
    const inside = room.length > 1 ? 2 : 1,
      missed = played(dealt, ...four, ...way).log[0]
    expect(job.cracked(missed)).toBe(false)
    await put(page, desk(played(dealt, ...four, ...way.slice(0, inside))))
    for (const a of way.slice(inside)) {
      if (a.type === 'steer') {
        await perform(page, page.locator(`#room .pb-lane[data-lane="${a.lane}"]`))
        continue
      }
      await settled(page)
      if (a.type === 'drop') await page.keyboard.press(String(a.lane + 1))
      await page.keyboard.press('ArrowRight')
      await perform(page, command(page, 'drop'))
    }
    await expect(heading(page)).toHaveText('Alarm 1 of 3')
    await unsaid(page, missed)
    await quiet()
  }
  expect(errors).toEqual([])
})

test('a chase that hit something on the way is no clean escape', async ({ page }) => {
  const roads = [0, 2, 0]
  const steer = (lane: number): Action => ({ type: 'steer', lane })
  const way = [choose('getaway'), { type: 'chase' }, ...roads.map(steer)] as Action[]
  const crashes = (dealt: number) => {
    let at: Chase = { route: [], turbo: false, gap: startGap }
    return roads.filter((lane) => {
      const leg = drive(dealt, at, lane)
      at = leg.state
      return leg.crash
    }).length
  }
  const { dealt, four } = stands((g, v) => {
    if (!missing(g)) return false
    const last = way.slice(0, 4).reduce(advance, g),
      end = way.reduce(advance, g)
    // The last road pays, so that there is something to count before the alarm.
    return end.bonus >= last.bonus + 100 && job.sure(end) < v.target && crashes(v.seed) > 0
  })
  const s = played(dealt, ...four, ...way.slice(0, 4))
  // With the motion on, because it is the last thing the room says before the alarm.
  const errors = await open(page, { still: false, job: desk(s) })
  await forget(page)
  // The lead is paid at the end, and says so while there is still a road to pick.
  const lead = (job.heist(s, cased).chase.gap * escapePay * job.getaway) / 100
  await expect(page.locator('#room .pb-gap b')).toHaveText('+' + lead)
  await page.locator('#room .pb-lane[data-lane="0"]').click()
  await expect(page.locator('#room')).toContainText('End of the road', { timeout: 30000 })
  await expect(heading(page)).toHaveText('Alarm 1 of 3', { timeout: 30000 })
  // The alarm is on the record already, and does not ring on the plate before the chase is over.
  const { frames } = await seen(page)
  const over = frames.findIndex((f) => f.card)
  expect(over).toBeGreaterThan(1)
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
  await expect(dialog(page).locator('.figures')).toHaveText(
    `${n(now.setup)} taken, ${n(v.target)} owed. ${n(over)} went in the tin. That filled it, and it paid ${paid.also[0]} too.`,
  )
  await expect(dialog(page).locator('.foot details p')).toHaveText(
    `The tin holds ${n(paid.books.tin)} of ${n(tin.full)}.`,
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
  const { dealt, four } = blown(),
    opened = played(dealt, ...four, ...safes)
  await put(page, desk(opened))
  await tap(page, 'job:go')
  await expect(heading(page)).toHaveText('Paid in full')
  expect((await sheet(page)).log[0].score).toBe(job.sure(job.heist(opened, cased)))

  // Not by the second half of a double tap, though: a room picked brings the button up under it.
  const away = played(seed, ...g.actions.slice(0, 4), choose('getaway'))
  await put(page, desk(away))
  await settled(page)
  await page.evaluate(async () => {
    document.querySelector<HTMLElement>('[data-cmd="quiet"]')!.click()
    await new Promise((done) => setTimeout(done, 100))
    document.querySelector<HTMLElement>('[data-cmd="job:go"]')!.click()
  })
  await expect(page.locator('#app')).toHaveAttribute('data-phase', 'quiet')
  expect((await sheet(page)).state).toBe('vault')
  await page.waitForTimeout(600)
  await tap(page, 'job:go')
  await expect(heading(page)).toHaveText('Paid in full')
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
  // Escape puts the sheet away like any other card.
  await tap(page, 'job:sheet')
  await expect(command(page, 'job:next')).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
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
  await expect(heading(page)).toHaveText(titled(job.heist(s, cased)))
  await tap(page, 'job:sheet')
  await dialog(page).locator('.quit summary', { hasText: 'Call vault 1 off' }).click()
  await expect(dialog(page).locator('.quit').first()).toContainText('That is the third, and it ends the job.')
  await tap(page, 'job:quit')
  await expect(dialog(page).locator('.press.early h2')).toHaveText('Bells at the Works, nobody paid yet')

  // Where the way out is a long shot, calling it off stands on the card as well, and says the same.
  await put(page, desk(poor().s))
  await expect(dialog(page).locator('.jobdoor')).toContainText('It is a long shot.')
  await expect(command(page, 'job:quit')).toHaveText(
    'Call this vault offAlarm 1 of 3. The vault is dealt again.',
  )
  await tap(page, 'job:quit')
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#toast')).toHaveText('Alarm 1 of 3 · Dealt again')
  expect(await sheet(page)).toMatchObject({ stop: 0, attempt: 1, alarms: 1, actions: [] })
  // With a door that may well do, it is not suggested.
  await put(page, desk(shut().s))
  await expect(heading(page)).toHaveText('One way out')
  await expect(command(page, 'job:quit')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('a short vault names its ways out, how often each makes the sum, and the machines that wait', async ({
  page,
}) => {
  test.setTimeout(120000)
  // Both ways out, with a machine lit beside them.
  const { s, v, g } = stands((g) => !!missing(g) && openDoors(g).length === 2 && waiting(g).length === 1),
    need = v.target - g.setup
  const errors = await open(page, { job: desk(s) })
  const door = (mode: string) => dialog(page).locator(`.doorlist > [data-cmd="choose:${mode}"]`)
  const waits = dialog(page).locator('.waits')
  const card = async () => {
    await expect(heading(page)).toHaveText('Two ways out')
    await expect(dialog(page).locator('.jobdoor')).toContainText(`${n(need)} to go.`)
    await expect(dialog(page).locator('.doorlist > button')).toHaveCount(2)
    for (const mode of ['getaway', 'dynamite'] as const)
      await expect(door(mode)).toContainText(
        `${n(need)} or more: ${often(share(mode, job.heist(s, cased), need))}`,
      )
    // The one door nobody has to open pays half on a job, and says so.
    await expect(door('getaway')).toContainText('Pays half.')
    await expect(door('dynamite')).not.toContainText('Pays')
    // The machine is in sight and says when it opens. There is nothing to press.
    const [lit] = waiting(g)
    await expect(waits).toHaveText(
      `${titles[lit]} is lit. The machines open once the ${n(v.target)} owed are made.`,
    )
    await expect(door(lit)).toHaveCount(0)
  }
  await card()
  // The sheet opens over the doors and steps back to them.
  await tap(page, 'job:sheet')
  await expect(command(page, 'job:next')).toHaveText('Back to vault 1')
  await tap(page, 'job:next')
  await card()

  // Doors that would both do say what each brings in half of the time as well.
  const close = stands(
    (g) => !!missing(g) && openDoors(g).length === 2 && openDoors(g).every((m) => makes(g, m) > 0.95),
  )
  await put(page, desk(close.s))
  for (const m of openDoors(close.g)) {
    await expect(door(m)).toContainText('or more: nearly every time')
    await expect(door(m)).toContainText(`${n(evenly(m, close.g))} or more: half of the time`)
  }

  // Where the Getaway never pays that much, the safes are the one way out, and it is not offered.
  const safes = stands((g) => !!missing(g) && openDoors(g).length === 2 && !makes(g, 'getaway'))
  await put(page, desk(safes.s))
  await expect(heading(page)).toHaveText('One way out')
  await expect(dialog(page).locator('.jobdoor')).toContainText('to go. A safe you pick can make it.')
  await expect(door('getaway')).toContainText(`${n(missing(safes.g))} or more: never on this board`)

  // With the Getaway alone there is one way out, and more than one machine that waits.
  const one = shut()
  await put(page, desk(one.s))
  await expect(heading(page)).toHaveText('One way out')
  await expect(dialog(page).locator('.jobdoor')).toContainText('to go. A throw can make it.')
  await expect(dialog(page).locator('.doorlist > button')).toHaveCount(1)
  for (const m of waiting(one.g)) await expect(waits).toContainText(titles[m])
  await expect(waits).toContainText(
    `are lit. The machines open once the ${n(one.g.twist!.owed!)} owed are made.`,
  )

  // When it is not likely to be enough, the card says that as plainly.
  const far = poor()
  await put(page, desk(far.s))
  await expect(dialog(page).locator('.jobdoor')).toContainText(
    `${n(missing(far.g))} to go. It is a long shot.`,
  )
  await expect(command(page, 'job:go')).toHaveCount(0)

  // Paid already: every lit door is open, and says what it pays half of the time.
  const open4 = job.deal(seed, 0, 0, 0, [], cased),
    at4 = played(seed, ...line(open4).actions.slice(0, 4)),
    over = job.sure(job.heist(at4, cased)) - open4.target
  const doors = async (books: tin.Books) => {
    await put(page, desk(at4, { books }))
    const after = tin.pay(books, crew, crew[0], over).books
    const left = tin.full - after.tin
    await expect(dialog(page).locator('.jobdoor')).toContainText(
      `Paid already. The room is extra, and what is over goes in the tin. A full tin pays one more name: ${n(left)} more, and that is ${tin.next(after, 1, crew)[0]}.`,
    )
    await expect(heading(page)).toHaveText('Pick a door')
    await expect(waits).toHaveCount(0)
    const lit = openDoors(job.heist(at4, cased))
    await expect(dialog(page).locator('.doorlist > button')).toHaveCount(lit.length)
    return left
  }
  const signed = tin.sign(tin.blank(), crew)
  await doors(signed)
  await expect(door('getaway')).toContainText(
    `${n(evenly('getaway', job.heist(at4, cased)))} or more: half of the time`,
  )
  // With the tin in reach of a room, that is what the doors are weighed by.
  const left = await doors({ ...signed, tin: tin.full - over - 100 })
  expect(left).toBe(100)
  await expect(door('getaway')).toContainText(
    `100 or more fills the tin: ${often(share('getaway', job.heist(at4, cased), 100))}`,
  )

  // On a later vault it names what the balls have put in, because the plate counts on from there.
  const later = () => {
    for (let dealt = 1; dealt < enough; dealt++) {
      const s = standing(1, dealt),
        v = job.vault(s, cased),
        to = job.act(s, line(v).actions.slice(0, 4), cased),
        more = job.sure(job.heist(to, cased)) - v.target
      if (more > 0) return { to, more }
    }
    throw none()
  }
  const { to, more } = later(),
    held = tin.pay(signed, crew, crew[1], more).books
  await put(page, desk(to, { books: signed }))
  await expect(bar(page)).toHaveText(`${crew[1]} is paid · ${n(more)} for the tin`)
  await expect(dialog(page).locator('.jobdoor')).toContainText(
    `With the ${n(more)} from your balls in it, ${n(tin.full - held.tin)} more fills it, and that pays ${tin.next(held, 1, crew)[0]}.`,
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
  const { dealt, four } = blown(),
    room = played(dealt, ...four, ...safes.slice(0, 2))
  await put(page, desk(room))
  await expect(page.locator('#room .pb-safe.pb-open')).toHaveCount(1)
  const bonus = await page.locator('#score').innerText()
  await expect(page.locator('#controls [data-cmd="leave"]')).toHaveCount(0)
  await page.locator('#controls [data-cmd="frame:exit"]').click()
  await expect(waits).toHaveText('Your job waitsVault 1 of 5, for ' + crew[0])
  await waits.click()
  await expect(page.locator('#room .pb-safe.pb-open')).toHaveCount(1)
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
  const s = job.act(standing(2), [drop(free(standing(2)), 1)], cased)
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
      // The glass answers from the moment the arrows are drawn on it. The chip table does not
      // jolt under a tap, so it is the arrow that says the nudge was taken.
      const face = (await page.locator('.face').boundingBox())!
      while (!(await page.locator('[data-cmd="nudge:1"].hit').count())) {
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
    // The ball landed while nobody was looking, so the page says what it paid. Once.
    await expect(page.locator('#toast')).toHaveText('Your last ball paid ' + n(expected))
    await page.reload()
    await ready(page)
    await expect(page.locator('#score')).toHaveText(pad(expected))
    await expect(page.locator('#toast')).toHaveText('')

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
  // A cracked vault, taken with a quick double tap that lands on the first card it can. Where
  // that will lie is looked up beforehand: a slow browser would take longer than two taps do.
  const paid = desk(played(seed, ...g.actions.slice(0, 4))),
    errors = await open(page, { still: false, job: paid })
  await tap(page, 'job:go')
  await settled(page)
  const card = (await dialog(page).locator('.gadget').first().boundingBox())!
  await put(page, paid)
  await tap(page, 'job:go')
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
  const running = job.act(standing(1), [drop(free(standing(1)), 1)], cased)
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
      [1366, 650],
      [1366, 625],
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

test('a cracked vault with four gadgets keeps Drop, the rail and the menu on a low laptop screen', async ({
  page,
}) => {
  test.setTimeout(120000)
  const errors = await open(page, { job: desk(standing(0)) })
  for (const id of job.contracts.filter((id) => id !== 'dead-centre')) {
    const three = (dealt: number) => {
      const s = standing(4, dealt)
      return job.act(s, line(job.vault(s, cased)).actions.slice(0, 3), cased)
    }
    // A deal of this contract that three drops can crack.
    let dealt = 1
    while (
      job.tour(dealt, 0)[4].contract!.id !== id ||
      job.sure(job.heist(three(dealt), cased)) < job.tour(dealt, 0)[4].target
    )
      dealt++
    await put(page, desk(three(dealt), { jobs: 2 }))
    for (const [width, height] of [
      [1366, 768],
      [1366, 657],
      [1366, 625],
      [1280, 720],
    ]) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(100)
      for (const el of ['nav', '.jobplate', '.takeit', '.tilt', '[data-cmd="drop"]'])
        await expect(page.locator(el).first(), `${el}, ${id} at ${width} × ${height}`).toBeInViewport({
          ratio: 1,
        })
    }
  }
  expect(errors).toEqual([])
})

test('the kit stands on the plate, and the tokens, the slips and the rules say the same of every drop', async ({
  page,
}) => {
  test.setTimeout(150000)
  const kit = ['pair-of-gloves', 'floor-plan', 'door-shim', 'ring-of-keys']
  const s = job.act(
    holding(kit, (dealt, to) => to.contract!.id === 'steady-hands' && job.watched(dealt, 4) === 3),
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
  const risk = () => tokens.evaluateAll((all) => all.map((el) => (el.classList.contains('risk') ? 1 : 0)))
  const holds = async (s: job.Sheet) => {
    const g = job.heist(s, cased)
    // The watchman's chute cannot be picked, by its key or otherwise.
    for (const rail of [-1, 1])
      for (const lane of [0, 1, 2, 4]) {
        await page.keyboard.press(String(lane + 1))
        await page.keyboard.press('4')
        await page.keyboard.press(rail < 0 ? 'ArrowLeft' : 'ArrowRight')
        const said = asks(g, { lane, rail }),
          paid = kitPays(g, { lane, rail, nudge: 0 })
        expect(await lit()).toEqual(paid.map((points) => (points ? 1 : 0)))
        // A plan that this drop would end is ringed red before the ball is let go.
        const gone = lost(g, { lane, rail, nudge: 0 })
        expect(await risk()).toEqual(kit.map((id) => (gone.includes(gadget(id)!) ? 1 : 0)))
        // The board says the same to somebody who cannot see it.
        const label = expect(page.locator('canvas[aria-label]'))
        const from = said.chutes.flatMap((more, i) => (more ? [`${more} from chute ${i + 1}`] : [])),
          words = 'Both marks go up by'
        await (from.length ? label : label.not).toHaveAttribute(
          'aria-label',
          new RegExp(from.length ? `${words} ${from.join(', ')}\\.` : words),
        )
        await label.toHaveAttribute('aria-label', /The watchman shuts chute 4\./)
        await label.toHaveAttribute(
          'aria-label',
          new RegExp(`pays ${150 + raised(paid)} more, and cup \\d ${200 + raised(paid)} more`),
        )
        // On a button the ring with the plus in it is a picture.
        for (const [i, id] of ['left', 'right'].entries()) {
          const words = figure(said.rail[i].lift).slice(1)
          await expect(slips(id)).toHaveText(words ? [words] : [])
        }
      }
    expect(await asleep()).toEqual(kit.map((id) => (awake(g).includes(gadget(id)!) ? 0 : 1)))
  }
  // The chute of the first ball is still picked, and a second ball there would end the plan of
  // four chutes. That is nobody's choice yet, so nothing is red before the ball is set.
  expect(lost(job.heist(s, cased), { lane: 0, rail: 1, nudge: 0 }).map((g) => g.id)).toEqual(['floor-plan'])
  expect(await risk()).toEqual([0, 0, 0, 0])
  await page.keyboard.press('2')
  expect(await risk()).toEqual([0, 0, 0, 0])
  await page.keyboard.press('1')
  expect(await risk()).toEqual([0, 1, 0, 0])
  // It says so in words, over the title beside the tokens and clear of them.
  const ends = plate(page).locator('.ends')
  await expect(ends).toHaveText('Ends the plan')
  const [words, slot] = [(await ends.boundingBox())!, (await plate(page).locator('.tokens').boundingBox())!]
  expect(words.x).toBeGreaterThan(0)
  expect(words.x + words.width).toBeLessThanOrEqual(slot.x)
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

  // Steady Hands allows one nudge. Once it is spent, a gadget that lives on nudges is crossed out,
  // and so is a plan of four chutes once one of them has been used twice.
  await page.keyboard.press('1')
  await expect(plate(page)).toHaveAttribute(
    'aria-label',
    /Floor Plan cannot pay on this vault any more after this drop\./,
  )
  const spent = job.act(s, [drop(0, 1), drop(0, 1, 1)], cased)
  await put(page, desk(spent))
  await holds(spent)
  expect(await asleep()).toEqual([0, 1, 1, 0])
  await expect(plate(page)).toHaveAttribute('aria-label', /Door Shim sleeps for the rest of this vault\./)
  await tap(page, 'job:sheet')
  await expect(dialog(page).locator('.tool > span')).toHaveText(
    kit.map(
      (id, i) =>
        `${gadget(id)!.name}. ${gadget(id)!.text}` +
        (id === 'ring-of-keys' ? ' Works with your Pair of Gloves, Floor Plan and Door Shim.' : '') +
        ([1, 2].includes(i) ? ' It cannot pay on this vault any more.' : ''),
    ),
  )
  expect(errors).toEqual([])
})

test('the plate says of every chute what a ball from there does for the kit, and if that is nothing, why', async ({
  page,
}) => {
  test.setTimeout(120000)
  const errors = await open(page)
  const wakes = plate(page).locator('.wakes')
  const spot = (id: string) => page.locator(id).evaluate((el) => el.getBoundingClientRect().top)
  for (const [kit, made, watch] of [
    // Nothing to move from yet, then a move, then its chute is shut on this deal.
    [['plumb-bob'], 0, 3],
    [['plumb-bob'], 1, 3],
    [['plumb-bob'], 1, 2],
    [['right-boot'], 0, 3],
    [['door-shim'], 0, 3],
    [['rubber-mallet'], 2, 3],
    [['rubber-mallet'], 3, 3],
    [['floor-plan'], 1, 3],
    [['floor-plan', 'knee-pads'], 3, 3],
  ] as const) {
    const s = holding([...kit], (dealt) => job.watched(dealt, kit.length) === watch),
      now = job.act(
        s,
        [0, 1, 0].slice(0, made).map((lane) => drop(lane, 1)),
        cased,
      ),
      g = job.heist(now, cased)
    for (const [width, height] of [
      [360, 640],
      [1366, 768],
    ]) {
      await page.setViewportSize({ width, height })
      await put(page, desk(now, { jobs: 2 }))
      const stood = await spot('[data-cmd="drop"]'),
        one = await wakes.evaluate((el) => el.getBoundingClientRect().height)
      for (const lane of [0, 1, 2, 3, 4].filter((lane) => lane !== watch)) {
        await page.keyboard.press(String(lane + 1))
        const set = { lane, rail: 1, nudge: 0 },
          name = `${kit} after ${made}, chute ${lane + 1} at ${width}`
        await expect(wakes, name).toHaveText(plain(band(g, set)))
        // A price stands there only for a ball that gets it.
        expect(/the marks pay/.test(await wakes.innerText()), name).toBe(raised(kitPays(g, set)) > 0)
        // Whatever it says takes as much room, so Drop stays where the thumb is.
        expect(Math.abs((await spot('[data-cmd="drop"]')) - stood), name).toBeLessThan(1)
        expect(await wakes.evaluate((el) => el.getBoundingClientRect().height), name).toBe(one)
      }
      // One line on a phone.
      if (width === 360) expect(one).toBeLessThan(20)
    }
  }
  expect(errors).toEqual([])
})

test('a nudge that wakes a gadget changes the line on the plate, and one that wakes nothing says so', async ({
  page,
}) => {
  const s = holding(['door-shim'], (dealt) => job.watched(dealt, 1) === 4)
  const errors = await open(page, { job: desk(s, { jobs: 2 }) })
  const wakes = plate(page).locator('.wakes')
  await page.keyboard.press('2')
  await expect(wakes).toHaveText('Door Shim: asleep until you nudge right.')
  for (const [way, says] of [
    ['1', plain(heard(['door-shim'], [140]))],
    ['-1', 'This ball wakes nothing.'],
  ]) {
    await put(page, desk(s, { jobs: 2 }))
    await page.keyboard.press('2')
    await tap(page, 'drop')
    await command(page, 'nudge:' + way).click({ timeout: 30000 })
    await expect(wakes).toHaveText(says)
  }
  expect(errors).toEqual([])
})

test('the ? explains the Job while one is on the table, and the ordinary game otherwise', async ({
  page,
}) => {
  const errors = await open(page, { job: desk(standing(2), { jobs: 2 }) })
  const v = job.vault(standing(2), cased)
  await command(page, 'guide').first().click()
  await expect(heading(page)).toHaveText('How to play')
  for (const words of [
    'The ringed symbol pays 150 more, lit or not, and the framed cup 200.',
    'both marks pay more for that ball, and only a mark pays it out.',
    'He shuts one chute from the second vault on. An alarm moves him to another.',
    `${venues[v.venue].name} ${venues[v.venue].blurb}`,
    `${v.contract!.name} ${job.rule(v)}`,
    '3 moons',
  ])
    await expect(dialog(page)).toContainText(words)
  await expect(dialog(page)).not.toContainText('Buy in')
  await command(page, 'close').first().click()
  await at(page, 'Vault 3 of 5')
  await tap(page, 'job:sheet')
  await tap(page, 'job:home')
  await command(page, 'guide').first().click()
  await expect(dialog(page)).toContainText('Buy in. Pick your chips.')
  expect(errors).toEqual([])
})

test('Space drops the ball after a look at the job sheet, and presses a button the Tab key has come to', async ({
  page,
}) => {
  const errors = await open(page, { job: desk(standing(0)) })
  await plate(page).click()
  await expect(heading(page)).toHaveText('Job sheet')
  await settled(page)
  await command(page, 'job:next').click()
  await expect(dialog(page)).toHaveCount(0)
  await page.keyboard.press('Space')
  await expect(page.locator('#app.flight')).toBeVisible()
  await expect(dialog(page)).toHaveCount(0)
  await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
  expect((await sheet(page)).actions).toHaveLength(1)
  await settled(page)
  // Somebody who walks the page with Tab means the button they stand on.
  await command(page, 'left').focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Shift+Tab')
  await expect(command(page, 'left')).toBeFocused()
  await page.keyboard.press('Space')
  await expect(command(page, 'left')).toHaveAttribute('aria-pressed', 'true')
  expect((await sheet(page)).actions).toHaveLength(1)
  expect(errors).toEqual([])
})

test('a nudge says how far it would raise the marks, and wakes its token', async ({ page }) => {
  const kit = ['right-boot', 'door-shim', 'ring-of-keys', 'strong-arm']
  // One chute on, with the rail to the right: a push to the right wakes all four.
  const s = job.act(
    holding(kit, (dealt, to) => to.contract!.id !== 'steady-hands' && job.watched(dealt, 4) === 0),
    [drop(1, 1)],
    cased,
  )
  const g = job.heist(s, cased),
    next = { type: 'drop' as const, lane: 2, rail: 1, nudge: 1 }
  const paid = kitPays(g, next),
    before = kitPays(g, { ...next, nudge: 0 })
  expect(paid.every(Boolean)).toBe(true)
  const more = raised(paid) - raised(before)
  const errors = await open(page, { still: false, job: desk(s) })
  await settled(page)
  await page.keyboard.press('3')
  await page.keyboard.press('ArrowRight')
  await command(page, 'drop').click()
  await expect(command(page, 'nudge:1').locator('.slip')).toHaveText(String(more))
  // The arrow on the slip is as small as its number, and the one on the button stays in view.
  const tall = async (at: Locator) => (await at.boundingBox())!.height
  const button = command(page, 'nudge:1')
  expect(await tall(button.locator('.slip'))).toBeLessThan((await tall(button)) / 2)
  const lit = () =>
    plate(page)
      .locator('.token')
      .evaluateAll((all) => all.map((el) => el.classList.contains('lit')))
  expect(await lit()).toEqual(before.map(Boolean))
  await command(page, 'nudge:1').click()
  await expect(plate(page).locator('.token.lit')).toHaveCount(4)
  await expect(page.locator('.nudges .slip')).toHaveCount(0)
  // They stay lit whatever the ball strikes: only a mark pays them out.
  while (await page.locator('#app.flight').count()) {
    if (await page.locator('.nudges, #app.flight').count())
      expect(await plate(page).locator('.token.lit').count()).toBe(4)
    await page.waitForTimeout(80)
  }
  await expect(page.locator('#score')).toHaveText(pad(advance(g, next).setup))
  expect(errors).toEqual([])
})

test('a plan kept over the whole vault pays through a mark its last ball strikes, and nothing where it strikes none', async ({
  page,
}) => {
  test.setTimeout(90000)
  // Four chutes and one nudge. On the Master Scale a mark struck with it can still fall short.
  const before = [drop(3, 1), drop(0, 1, 1), drop(2, 1)],
    last = drop(1, 1)
  const errors = await open(page)
  for (const [id, more, struck] of [
    ['rubber-mallet', 650, 1],
    ['rubber-mallet', 650, 0],
    ['floor-plan', 900, 0],
  ] as const) {
    const at = (dealt: number) => job.act(standing(1, dealt, 2, [id]), before, cased)
    const by = (g: Game, label: string) => g.events.filter((e) => e.action === 3 && e.label.startsWith(label))
    const { seed: dealt } = holding(
      [id],
      (dealt, to) => {
        if (job.watched(dealt, 1) !== 4) return false
        const g = advance(job.heist(at(dealt), cased), last)
        return by(g, 'Marked').length === struck && job.sure(g) < to.target
      },
      2,
    )
    const s = at(dealt),
      now = job.heist(s, cased),
      to = advance(now, last)
    expect(kitPays(now, { lane: 1, rail: 1, nudge: 0 })).toEqual([more])
    expect(by(to, gadget(id)!.name).map((e) => e.points)).toEqual(struck ? [more] : [])
    await put(page, desk(s))
    await settled(page)
    await page.keyboard.press('2')
    await page.keyboard.press('ArrowRight')
    await expect(plate(page).locator('.token.lit')).toHaveCount(1)
    await command(page, 'drop').click()
    await expect(heading(page)).toHaveText(titled(to), { timeout: 30000 })
    await expect(bar(page)).toHaveText(said(job.vault(s, cased), to))
  }
  expect(errors).toEqual([])
})

test('a struck mark pays on the spot what its tag says, and the rest when a nudge wakes a gadget', async ({
  page,
}) => {
  const kit = ['right-boot', 'door-shim'],
    next = { type: 'drop' as const, lane: 3, rail: 1, nudge: 1 }
  // The ball strikes the ringed symbol well before the nudge, with the boot
  // paying and the shim still asleep, and nothing else pays in between.
  let s: job.Sheet, now: Game, struck: number
  holding(kit, (dealt) => {
    if ([2, 3].includes(job.watched(dealt, 2)!)) return false
    s = job.act(standing(2, dealt, 0, kit), [drop(2, 1)], cased)
    now = job.heist(s, cased)
    const { seed, step, tags } = now
    const list = cues([shoot(seed, step, next.lane, next.rail, next.nudge)], {
      ...{ seed, step, tags, hits: [], gold: -1, theme: 'setup' },
      ...onBoard(now),
    })
    const hit = list.find((c) => c.pin?.id === marked(now).mark![0]),
      gate = list.find((c) => c.kind === 'gate')!
    if (!hit || hit.time > gate.time - 45) return false
    const early = list.filter((c) => c.points && c.time < gate.time)
    struck = early.reduce((sum, c) => sum + c.points, now.setup) + markPay.symbol
    return early.every((c) => c.time === hit.time || c.time < hit.time - 20)
  })
  const v = job.vault(s!, cased)
  const [asleep, woken] = [0, 1].map((nudge) => raised(kitPays(now, { ...next, nudge })))
  expect([asleep, woken]).toEqual([450, 590])
  const errors = await open(page, { still: false, job: desk(s!) })
  await settled(page)
  await page.keyboard.press('4')
  await page.keyboard.press('ArrowRight')
  await forget(page)
  await command(page, 'drop').click()
  await expect(command(page, 'nudge:1')).toBeVisible()
  const bars = async () => (await seen(page)).frames.map((f) => f.bar)
  const says = (points: number) => `${n(points)} of ${n(v.target)} owed to ${crew[v.stop]}`
  await expect.poll(bars).toContain(says(struck! + asleep))
  await command(page, 'nudge:1').click()
  await expect.poll(bars).toContain(says(struck! + woken))
  await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
  await expect(bar(page)).toHaveText(said(v, advance(now!, next)))
  expect(errors).toEqual([])
})

test('a gadget that was awake says why it paid nothing, once the last ball is in', async ({ page }) => {
  test.setTimeout(90000)
  const none = page.locator('#board canvas[data-none]')
  const errors = await open(page, { still: false })
  // The chute right of the last one wakes the boot. The other way it sleeps.
  for (const [lane, struck] of [
    [3, false],
    [3, true],
    [1, false],
  ] as const) {
    const at = (dealt: number) => job.act(standing(1, dealt, 0, ['right-boot']), [drop(2, 1)], cased)
    const { seed: dealt } = holding(['right-boot'], (dealt) => {
      if ([1, 2, 3].includes(job.watched(dealt, 1)!)) return false
      const now = job.heist(at(dealt), cased),
        then = advance(now, drop(lane, 1)),
        paid = then.events.slice(now.events.length)
      // What makes the sum has a moment of its own, and other coins.
      if (job.sure(then) >= job.vault(at(dealt), cased).target) return false
      return paid.some((e) => e.label.startsWith('Marked')) === struck
    })
    const now = job.heist(at(dealt), cased)
    expect(kitPays(now, { lane, rail: 1, nudge: 0 })).toEqual([lane === 3 ? 450 : 0])
    await put(page, desk(at(dealt)))
    await settled(page)
    await page.keyboard.press(String(lane + 1))
    await page.keyboard.press('ArrowRight')
    await page.evaluate(() => {
      const seen = { gold: 0 }
      Object.assign(window, { seen })
      const look = () => {
        if (document.querySelector('.face .flair-bits')) seen.gold++
        requestAnimationFrame(look)
      }
      look()
    })
    await command(page, 'drop').click()
    await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
    await expect(none).toHaveCount(lane === 3 && !struck ? 1 : 0)
    if (await none.count()) await expect(none).toHaveAttribute('data-none', 'No mark struck')
    // Every one of these balls paid something. No gold flies over the words that say it was no mark.
    const gold = () => page.evaluate(() => (window as unknown as { seen: { gold: number } }).seen.gold)
    if (lane === 3 && !struck) {
      await page.waitForTimeout(700)
      expect(await gold()).toBe(0)
    } else await expect.poll(gold).toBeGreaterThan(0)
  }
  expect(errors).toEqual([])
})

test('an offer shows three gadgets by their token, and says what one that reads the kit will find in it', async ({
  page,
}) => {
  const kit = ['pair-of-gloves', 'hand-mirror']
  let dealt = 1
  const offered = (stop: number) => job.offer({ seed: dealt, stop, kit: kit.slice(0, stop) })
  while (!kit.every((id, stop) => offered(stop).includes(id)) || !offered(2).includes('ring-of-keys')) dealt++
  const s = cracked(standing(2, dealt, 0, kit))
  const errors = await open(page, { job: desk(s, { told: true }) })
  await expect(heading(page)).toHaveText('Paid in full')
  const cards = dialog(page).locator('.gadget')
  await expect(cards.locator('span')).toHaveText(job.offer(s).map((id) => blurb(id, s)))
  await expect(cards.locator('.token')).toHaveCount(3)
  await expect(dialog(page).locator('[data-cmd="job:take:ring-of-keys"]')).toContainText(
    'Works with your Pair of Gloves and Hand Mirror.',
  )
  await expect(dialog(page).locator('.inkit')).toHaveText(/In your kit:\s*1·5\s*Pair of Gloves\s*Hand Mirror/)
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
  const three = [...kit, 'door-shim']
  dealt = 1
  const last = (stop: number) => job.offer({ seed: dealt, stop, kit: three.slice(0, stop) })
  while (
    !three.every((id, stop) => last(stop).includes(id)) ||
    !['matched-set', 'strong-arm'].every((id) => last(3).includes(id))
  )
    dealt++
  await put(page, desk(cracked(standing(3, dealt, 0, three)), { told: true }))
  await expect(dialog(page).locator('.ahead .new')).toBeVisible()
  await expect(cards.filter({ hasText: 'Works with your' })).toHaveCount(2)
  await inSight()
  // At the size of most phones the way out is on the screen as well, and no card is cut.
  await page.setViewportSize(phone)
  await expect(command(page, 'job:home')).toBeInViewport({ ratio: 1 })
  // A card that cannot pay beside one in the kit says so, before it is picked.
  dealt = 1
  const foe = ['floor-plan']
  while (
    !job.offer({ seed: dealt, stop: 0, kit: [] }).includes('floor-plan') ||
    !job.offer({ seed: dealt, stop: 1, kit: foe }).includes('return-ticket')
  )
    dealt++
  await put(page, desk(cracked(standing(1, dealt, 0, foe)), { told: true }))
  await expect(dialog(page).locator('[data-cmd="job:take:return-ticket"]')).toContainText(
    'No vault pays both this and your Floor Plan.',
  )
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
  for (let lanes = 0; !g && lanes < 64; lanes++) {
    const path = [lanes % 4, Math.floor(lanes / 4) % 4, Math.floor(lanes / 16) % 4].map((i) => free(cut, i))
    const h = path.map((lane) => drop(lane, 1)).reduce(advance, start(v.seed, undefined, v.twist))
    if ([6, 7, 8].every((id) => h.tags.includes(id))) g = h
  }
  await put(page, desk(job.act(cut, g!.actions.slice(0, 1), cased)))
  await expect(plate(page)).toContainText(/Tag all three bolts for 250 more\. [012] of 3\./)
  await put(page, desk(job.act(cut, g!.actions, cased)))
  await expect(plate(page)).toContainText('Cut the Power. Done, for 250.')
  await expect(plate(page)).not.toContainText('Tag all three')

  const steady = deal('steady-hands', 4),
    lane = free(steady)
  await put(page, desk(job.act(steady, [drop(lane, 1)], cased)))
  await expect(plate(page)).toContainText('One nudge for the whole heist.')
  await put(page, desk(job.act(steady, [drop(lane, 1, 1)], cased)))
  await expect(plate(page)).toContainText('Steady Hands. Your nudge is spent.')
  await expect(plate(page)).not.toContainText('Save it')
  // No chips ride on a job: the score has the drums, and the chips are back on the ordinary tables.
  await expect(page.locator('#chips')).toBeHidden()
  await expect(page.locator('#score')).toHaveText(
    pad(total(job.heist(job.act(steady, [drop(lane, 1, 1)], cased), cased))),
  )
  // Only the alarms wear the red pill. The bar is plain words from end to end.
  const words = bar(page).locator('i').first()
  expect(await words.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe('rgba(0, 0, 0, 0)')
  // A room has no marks and no kit, so the plate does not speak of them there.
  const { dealt, four } = blown()
  await put(page, desk(played(dealt, ...four, safes[0])))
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
      { ...standing(1), edition: standing(1).edition.replace(/job\d+/, 'job6'), kit: ['swag-bag'] },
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
  // Another scale changes the figures and nothing else: a card scrolled down stays where it was.
  await page.setViewportSize({ width: 360, height: 560 })
  const card = dialog(page)
  await settled(page)
  await card.evaluate((el) => {
    el.scrollTop = 120
    // Not the test's own click, which would scroll the button into view first.
    el.querySelector<HTMLElement>('[data-cmd="job:tier:2"]')!.click()
  })
  await expect(command(page, 'job:tier:2')).toHaveAttribute('aria-pressed', 'true')
  expect(await card.evaluate((el) => el.scrollTop)).toBe(120)
  await page.setViewportSize(phone)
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
  await put(page, desk(shut().s))
  await expect(heading(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(heading(page)).toHaveText('One way out')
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

  // Not a figure of it shows before the count has got to it.
  await page.addInitScript(() => {
    const look = () => {
      const row = document.querySelector('.haul li[data-sum]')
      if (!row) return requestAnimationFrame(look)
      const shown = [getComputedStyle(row).opacity, document.querySelector('[data-take]')!.textContent]
      Object.assign(window, { shown })
    }
    look()
  })
  // Turned in the middle of the count: not another chime over whatever comes next.
  await page.reload()
  await ready(page)
  await settled(page)
  await expect(dialog(page).locator('.press.counting')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { shown: string[] }).shown)).toEqual(['0', '0'])
  await tap(page, 'job:home')
  await expect(dialog(page)).toHaveCount(0)
  await forget(page)
  await page.waitForTimeout(1500)
  expect((await seen(page)).cues.filter((cue) => ['cup', 'fanfare'].includes(cue))).toEqual([])
  expect(errors).toEqual([])
})

test('the last page of a job on the Master Scale fits a phone, whatever the take', async ({ page }) => {
  let done = standing(4, seed, 2)
  const v = job.vault(done, cased)
  done = job.settle(
    done,
    { ...start(v.seed, undefined, v.twist), phase: 'done', setup: v.target + 9000 },
    cased,
  )
  expect(job.take(done)).toBeGreaterThan(9999)
  const errors = await open(page, { still: false, job: desk(done, { cleared: [1, 1, 1] }) })
  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 640 })
    await page.reload()
    await ready(page)
    await dialog(page).locator('.press').click()
    await expect(dialog(page).locator('.press:not(.counting)')).toBeVisible({ timeout: 10000 })
    await page.waitForTimeout(700)
    const [wide, aside] = await dialog(page).evaluate((el) => [
      el.scrollWidth - el.clientWidth,
      el.scrollLeft,
    ])
    expect([width, wide, aside]).toEqual([width, 0, 0])
    await expect(dialog(page).locator('.stamp')).toBeInViewport({ ratio: 1 })
  }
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
