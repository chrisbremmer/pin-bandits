import { test, expect, type Page } from '@playwright/test'
import { breathe } from './support'
import { aim, aimY } from '../src/aim'
import { initPhysics, shoot } from '../src/physics'
import { advance, start, type Action, type Game } from '../src/rules'
import * as job from '../src/job'

// What every heist played through a frame has in common, whoever supplies it.
// The Job's own screens are job.spec.ts and the Lab's lab.spec.ts.
const phone = { width: 390, height: 844 }
const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
const dialog = (page: Page) => page.locator('dialog[open]')
const drop = (lane: number, rail = 1): Action => ({ type: 'drop', lane, rail })
const n = (x: number) => x.toLocaleString('en-US')
const total = (g: Game) => g.setup + g.bonus
/** Every way to drop the next ball, the best paid first. */
const drops = (g: Game) =>
  [0, 1, 2, 3, 4]
    .flatMap((lane) => [1, -1].map((rail) => advance(g, drop(lane, rail))))
    .sort((a, b) => b.setup - a.setup)

const chutes = (page: Page) => page.locator('#board button[aria-keyshortcuts]')
const canvas = (page: Page) => page.locator('#board canvas')
/** A tap on the glass, in parts of its width and height. */
async function tap(page: Page, x: number, y: number) {
  const box = (await canvas(page).boundingBox())!
  await page.mouse.click(box.x + box.width * x, box.y + box.height * y)
}
const aimed = (page: Page, lane: number) =>
  expect(chutes(page).nth(lane)).toHaveAttribute('aria-pressed', 'true')

test.beforeAll(() => initPhysics())

/** A phone whose dice always fall on `n`, so the rules can say what is on the table. */
async function open(page: Page, hash: string, n: number) {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize(phone)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.addInitScript((n) => {
    crypto.getRandomValues = ((into: Uint32Array) => into.fill(n)) as typeof crypto.getRandomValues
  }, n)
  await page.goto('/' + hash)
  await expect(command(page, 'drop')).toBeAttached({ timeout: 30000 })
  return errors
}
/** A card that has just come up is deaf for a moment, and so is the table under it. */
async function settled(page: Page) {
  await expect(page.locator('dialog[open] > [inert], #controls[inert]')).toHaveCount(0)
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
  await breathe(page)
}
/** The first vault of a job, as the page deals it. */
async function firstVault(page: Page, scale = 0) {
  await expect(dialog(page).locator('h2').first()).toHaveText('The Job')
  await settled(page)
  // The dice deal a job of one's own. Tonight's is the same for everybody.
  await command(page, 'job:turn:own').click()
  await settled(page)
  await command(page, 'job:tier:' + scale).click()
  await dialog(page).locator('[data-cmd="job:start"]').click()
  await expect(page.locator('#tracker .jobplate b')).toHaveText('Vault 1 of 5')
  await settled(page)
}
const counted = (page: Page, g: Game) =>
  expect(page.locator('#score')).toHaveText(String(total(g)).padStart(4, '0'), { timeout: 30000 })
/** The ball that led to `g`, picked by keys, and the points it was given. */
async function ball(page: Page, g: Game) {
  const { lane, rail } = g.actions.at(-1) as { lane: number; rail: number }
  await page.keyboard.press(String(lane + 1))
  await page.keyboard.press(rail < 0 ? 'ArrowLeft' : 'ArrowRight')
  await command(page, 'drop').click()
  // Skip is deaf to the second half of a double tap.
  await page.waitForTimeout(450)
  await page
    .locator('.skip:visible')
    .click({ timeout: 1000 })
    .catch(() => {})
  await counted(page, g)
}

interface Heard {
  cues: string[]
  said: string[]
  banners: number
}
/** Every sound the game asks for, every word out of the raccoon and every win banner, from here on. */
const listen = (page: Page) =>
  page.evaluate(async () => {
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
      }
    }).observe(document, { childList: true, subtree: true })
  })
/** Only what cheers: a tick, a coin or a “Rats!” does not. */
const cheers = async (page: Page) => {
  const { cues, said, banners } = await page.evaluate(() => (window as unknown as { heard: Heard }).heard)
  return {
    cues: cues.filter((cue) => ['win', 'fanfare'].includes(cue)),
    said: said.filter((word) => !['Rats!', 'Yikes!'].includes(word)),
    banners,
  }
}
const silence = { cues: [], said: [], banners: 0 }
const rich = ['Holy moly!', 'We’re rich!', 'Jackpot!']

test.describe('a goal in print', () => {
  /** The first job on a scale whose first vault can go the way `play` wants it. The
   * rules look it up, so a new target finds itself another vault. */
  function find(scale: number, play: (g: Game, target: number) => Game[] | undefined) {
    // A job is one more than the dice.
    for (let dice = 1; dice < 99; dice++) {
      const { seed, twist, target } = job.deal(dice + 1, scale, 0, 0, []),
        games = play(start(seed, undefined, twist), target)
      if (games) return { dice, target, games }
    }
    throw new Error('No vault goes that way')
  }
  // Worth a fanfare and a “Jackpot!” on an ordinary table.
  const big = 400

  test('a big ball on the way to a miss is counted, and never cheered', async ({ page }) => {
    // Most of it goes into looking for the vault.
    test.setTimeout(150000)
    const { dice, target, games } = find(2, (g, target) => {
      const games = [drops(g)[0]]
      if (games[0].setup < big) return
      while (games.at(-1)!.phase === 'setup') games.push(drops(games.at(-1)!).at(-1)!)
      const way: Action[] = [
        { type: 'choose', mode: 'getaway' },
        { type: 'volley', wide: false, rail: -1 },
      ]
      games.push(way.reduce(advance, games.at(-1)!))
      return total(games.at(-1)!) < target ? games : undefined
    })
    const [first, ...rest] = games.slice(0, -1),
      score = total(games.at(-1)!)

    const errors = await open(page, '#job', dice)
    await firstVault(page, 2)
    await listen(page)
    await ball(page, first)
    // What the ball paid is said, once and plainly.
    await expect(page.locator('.scorebox .gain')).toHaveText('+' + first.setup)
    expect(await cheers(page)).toEqual(silence)
    for (const g of rest) {
      await settled(page)
      await ball(page, g)
    }
    // The sum is not made, so the card counts the ways out that are left, if one can make it.
    await expect(dialog(page).locator('h2').first()).toHaveText(/^((One way|Two ways) out|Out of reach)$/)
    await settled(page)
    await command(page, 'choose:getaway').click()
    await settled(page)
    await command(page, 'tight').click()
    await command(page, 'left').click()
    await command(page, 'drop').click()
    await expect(dialog(page).locator('h2').first()).toHaveText('Alarm 1 of 3', { timeout: 30000 })
    // Who is still owed, and not by how much it was missed.
    await expect(dialog(page).locator('.debt')).toHaveText(/^Still owed: .+\.$/)
    await expect(dialog(page)).not.toContainText(/\bshort\b|\bscored\b|\bneeded\b|almost|nearly/i)
    await expect(dialog(page)).not.toContainText(new RegExp(`(?<![\\d,])${n(target - score)}(?![\\d,])`))
    expect(await cheers(page)).toEqual(silence)
    expect(errors).toEqual([])
  })

  test('the fanfare and the raccoon wait for the ball that gets there', async ({ page }) => {
    const { dice, games } = find(0, (g, target) => {
      for (const first of drops(g).filter((h) => h.setup >= big && h.setup < target))
        for (const there of drops(first)) if (there.setup >= target) return [first, there]
    })
    const errors = await open(page, '#job', dice)
    await firstVault(page)
    await listen(page)
    await ball(page, games[0])
    expect(await cheers(page)).toEqual(silence)

    await settled(page)
    await ball(page, games[1])
    await expect(page.locator('.fallen')).toContainText('Vault cracked')
    await settled(page)
    const { cues, said, banners } = await cheers(page)
    // One moment, said once: the stamp is the banner.
    expect([cues, said.length, banners]).toEqual([['fanfare'], 1, 0])
    expect(rich).toContain(said[0])
    expect(errors).toEqual([])
  })
})

test('a heist with nothing to reach still cheers a big ball', async ({ page }) => {
  // The Lab prints no goal, so nothing it cheers can turn into a miss.
  const dealt = 12,
    g = advance(start(dealt), drop(1))
  expect(g.setup).toBe(275)
  const errors = await open(page, '', dealt)
  await page.keyboard.press('Escape')
  await dialog(page).locator('[data-cmd="lab"]').click()
  await command(page, 'lab:plain').click()
  await listen(page)
  await ball(page, g)
  await settled(page)
  const { cues, said, banners } = await cheers(page)
  expect([cues, said.length, banners]).toEqual([['win'], 1, 1])
  // It is read out once, and is not left lying about for whoever reads on.
  await expect(page.locator('.flair-say')).toHaveText(/, 275 points$/)
  await expect(page.locator('.flair-say')).toHaveText('', { timeout: 10000 })
  expect(errors).toEqual([])
})

test.describe('the thumb', () => {
  /** What the aim line says for a chute: its number, then the symbols it rings. */
  const line = (g: Game, lane: number) =>
    [lane + 1, ...aim(shoot(g.seed, g.step, lane, 1, 0), aimY).pins.map((p) => p.id)]
      .filter((id, i) => !i || !g.tags.includes(id))
      .join(' ')

  test('between drops a tap low on the glass picks the chute above it, and its line follows', async ({
    page,
  }) => {
    const errors = await open(page, '#job', 100)
    await firstVault(page)
    const v = job.deal(101, 0, 0, 0, []),
      table = start(v.seed, undefined, v.twist)
    // Down where the thumb is, just above the cups, and off to one side of each chute.
    for (const [lane, x] of [
      [4, 0.88],
      [0, 0.12],
      [3, 0.63],
      [1, 0.4],
      [2, 0.5],
    ]) {
      await tap(page, x, 0.86)
      await aimed(page, lane)
      await expect(canvas(page)).toHaveAttribute('data-aim', line(table, lane))
    }
    // The chute that is lit is the one that drops.
    await tap(page, 0.02, 0.6)
    await command(page, 'drop').click()
    await counted(page, advance(table, drop(0)))
    expect(errors).toEqual([])
  })

  test('a tap meant for the ball never moves the aim', async ({ page }) => {
    const errors = await open(page, '#job', 100)
    await firstVault(page)
    await tap(page, 0.5, 0.8)
    // Taps made in the page, at the very frame they are about.
    await page.evaluate(() => {
      const glass = document.querySelector<HTMLCanvasElement>('#board canvas')!,
        flying = () => document.querySelector('#app')!.classList.contains('flight'),
        brass = () => [...document.querySelectorAll('#board button[aria-keyshortcuts]')]
      const at = (x: number) => {
        const r = glass.getBoundingClientRect()
        return { clientX: r.left + r.width * x, clientY: r.top + r.height * 0.8, bubbles: true }
      }
      const until = (done: () => boolean) =>
        new Promise<void>((go) => {
          const look = () => (done() ? go() : requestAnimationFrame(look))
          look()
        })
      Object.assign(window, {
        press: (x: number) =>
          glass.dispatchEvent(new PointerEvent('pointerdown', { ...at(x), isPrimary: true })),
        lift: (x: number) => glass.dispatchEvent(new MouseEvent('click', { ...at(x), detail: 1 })),
        /** The chute that is lit, and a tap on the brass of one. */
        lit: () => brass().findIndex((b) => b.getAttribute('aria-pressed') === 'true'),
        chute: (lane: number) => {
          for (const type of ['pointerdown', 'click'])
            brass()[lane].dispatchEvent(new PointerEvent(type, { isPrimary: true, bubbles: true, detail: 1 }))
        },
        offered: () => until(() => !!glass.dataset.nudge),
        down: () => until(() => !flying()),
      })
    })
    type Hand = Record<'press' | 'lift' | 'chute', (x: number) => void> &
      Record<'offered' | 'down', () => Promise<void>> & { lit(): number }
    const last = () =>
      page.evaluate(() => JSON.parse(localStorage.getItem('pb-job')!).sheet.actions.at(-1) as Action)

    // On the way down a tap is the nudge, and only that.
    await command(page, 'drop').click()
    await page.evaluate(async () => {
      const hand = window as unknown as Hand
      await hand.offered()
      hand.press(0.9)
      hand.lift(0.9)
      await hand.down()
    })
    expect(await last()).toMatchObject({ lane: 2, nudge: 1 })
    await aimed(page, 2)

    // Just too late for the nudge: the ball is in its cup, and the next drop is on the glass already.
    // A chute itself is never anything but an aim, and answers in that same moment.
    await settled(page)
    await command(page, 'drop').click()
    const lit = await page.evaluate(async () => {
      const hand = window as unknown as Hand
      await hand.down()
      hand.press(0.1)
      hand.lift(0.1)
      const after = hand.lit()
      hand.chute(4)
      return [after, hand.lit()]
    })
    expect(lit).toEqual([2, 4])

    // Pressed while the next ball was falling, well clear of the last one, and let go long after.
    await settled(page)
    await page.waitForTimeout(500)
    await command(page, 'drop').click()
    await page.evaluate(async () => {
      const hand = window as unknown as Hand
      hand.press(0.1)
      await hand.down()
      await new Promise((go) => setTimeout(go, 700))
      hand.lift(0.1)
    })
    await aimed(page, 4)
    // From then on a tap is an aim again.
    await tap(page, 0.1, 0.8)
    await aimed(page, 0)
    expect(errors).toEqual([])
  })

  test('an ordinary table takes its chute from the chutes alone', async ({ page }) => {
    const errors = await open(page, '', 12)
    await page.keyboard.press('Escape')
    await dialog(page).locator('[data-cmd="close"]').click()
    await tap(page, 0.9, 0.8)
    await aimed(page, 2)
    await chutes(page).nth(4).click()
    await aimed(page, 4)
    // Nor does it ask for one.
    await expect(page.locator('#app')).not.toHaveClass(/choosing/)
    await expect(page.locator('.pickone')).toHaveCount(0)
    await expect(command(page, 'drop')).toHaveText('Drop')

    // Whoever has been to #preview has learned to tap under a chute, and may do so here.
    // It is not asked for.
    await page.evaluate(() => (location.hash = '#preview'))
    await dialog(page).locator('.bill').waitFor()
    await settled(page)
    await dialog(page).locator('[data-cmd="close"]').click()
    await tap(page, 0.12, 0.8)
    await aimed(page, 0)
    await expect(command(page, 'drop')).toHaveText('Dropchute 1')
    await expect(page.locator('.stake')).toBeVisible()
    await expect(page.locator('#app')).not.toHaveClass(/choosing/)
    expect(errors).toEqual([])
  })
})

test('every drop asks for its chute, the first time in words, and DROP names the one it would use', async ({
  page,
}) => {
  const errors = await open(page, '#job', 100)
  await firstVault(page)
  const app = page.locator('#app'),
    strip = page.locator('.pickone'),
    button = command(page, 'drop')
  const landed = async () => {
    await page.waitForTimeout(450)
    await command(page, 'skip')
      .click({ timeout: 1000 })
      .catch(() => {})
    await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
    await settled(page)
  }
  await expect(app).toHaveClass(/choosing/)
  await expect(strip).toHaveText('Five ways down. Tap under a chute to pick it.')
  await expect(button).toHaveText('Dropchute 3')
  await tap(page, 0.88, 0.8)
  await expect(app).not.toHaveClass(/choosing/)
  await expect(strip).toHaveCount(0)
  await expect(button).toHaveText('Dropchute 5')

  // The next ball keeps the chute and asks again, by its lamps alone.
  await button.click()
  await expect(app).not.toHaveClass(/choosing/)
  await landed()
  await expect(app).toHaveClass(/choosing/)
  await expect(strip).toHaveCount(0)
  await aimed(page, 4)
  // It never has to be answered.
  await expect(button).toHaveText('Dropchute 5')
  await button.click()
  await landed()
  const actions = await page.evaluate(() => JSON.parse(localStorage.getItem('pb-job')!).sheet.actions)
  expect(actions).toEqual([drop(4), drop(4)])
  // A key is as good an answer as a tap.
  await page.keyboard.press('2')
  await expect(app).not.toHaveClass(/choosing/)
  await expect(button).toHaveText('Dropchute 2')
  // After a refresh the lamps ask again. The words have been said.
  await page.reload()
  await expect(app).toHaveClass(/choosing/, { timeout: 30000 })
  await expect(strip).toHaveCount(0)
  expect(errors).toEqual([])
})
