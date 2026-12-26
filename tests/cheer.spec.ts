import { test, expect, type Page } from '@playwright/test'
import * as bank from '../src/bank'
import { decode, replay, version } from '../src/challenge'
import { initPhysics } from '../src/physics'
import { physical, type Action } from '../src/rules'

const command = (page: Page, id: string) => page.locator('[data-cmd="' + id + '"]')
declare global {
  interface Window {
    heard: string[]
    seen: string[]
    words: string[]
  }
}
test.beforeAll(async () => {
  await initPhysics()
})

/** Notes every sound, every celebration, what flies through the air and what the raccoon says. */
async function witness(page: Page) {
  await page.addInitScript(() => {
    window.heard = []
    window.seen = []
    window.words = []
    const marks = '.flair, [class*="fl-"], .payout, .vt, .pb-chip, .pb-flag, .pb-plain'
    const note = (el: Element) => {
      if (el.matches(marks)) window.seen.push(el.getAttribute('class')!)
      if (el.matches('.pb-chip') && el.innerHTML.includes('#ffd45e')) window.seen.push('gold')
      if (el.matches('.bandit-say')) window.words.push(el.textContent!.trim())
    }
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'attributes') note(m.target as Element)
        for (const node of m.addedNodes)
          if (node instanceof Element) for (const el of [node, ...node.querySelectorAll('*')]) note(el)
      }
    }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] })
    // Coins are the only bits with this brown in them.
    const kinds = new WeakMap<object, boolean>()
    const draw = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = function (
      this: CanvasRenderingContext2D,
      ...a: unknown[]
    ) {
      const bit = a[0] as HTMLCanvasElement
      if (this.canvas.className === 'flair-bits') {
        if (!kinds.has(bit)) {
          const { data } = bit.getContext('2d')!.getImageData(0, 0, bit.width, bit.height)
          let coin = false
          for (let i = 0; i < data.length; i += 4)
            coin ||= data[i] === 0x9a && data[i + 1] === 0x54 && data[i + 2] === 0x10
          kinds.set(bit, coin)
        }
        window.seen.push(kinds.get(bit) ? 'coins' : 'bits')
      }
      return draw.apply(this, a as Parameters<typeof draw>)
    } as typeof draw
  })
}
/** Opens a heist as a refresh would find it, with only the end of it left to play. */
async function resume(page: Page, code: string, from: number, ride: Partial<bank.Ride> = {}, hash = '') {
  const run = decode(code)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await witness(page)
  const saved = {
    ...bank.opening(),
    chips: 10000,
    seen: [run.seed],
    ride: { seed: run.seed, stake: 100, raised: false, ...ride },
  }
  await page.addInitScript(
    ([purse, log]) => {
      localStorage.setItem('pb-bank', purse)
      localStorage.setItem('pb-run', log)
    },
    [
      bank.dump(saved),
      JSON.stringify({ version, seed: run.seed, actions: run.actions.slice(0, from) }),
    ] as const,
  )
  await page.goto('/' + hash)
  await expect(page.locator('#chips b').first()).toBeVisible({ timeout: 15000 })
  await page.evaluate(async () => {
    const path = '/src/sound.ts'
    const { sound } = (await import(path)) as typeof import('../src/sound')
    const play = sound.play
    sound.play = (name, ...rest) => {
      window.heard.push(name)
      play.call(sound, name, ...rest)
    }
  })
  return { run, frames: replay(run), errors }
}
async function perform(page: Page, a: Action) {
  const room = (selector: string, n = 0) => page.locator('#room ' + selector).nth(n)
  if (a.type === 'choose') await command(page, 'choose:' + a.mode).click()
  else if (a.type === 'steer') await room('.pb-lane', a.lane).click()
  else if (a.type === 'pick') await room('.pb-safe', a.index).click()
  else if (a.type === 'tunnel') await room('.pb-doorway', a.room).click()
  else if (a.type === 'upgrade') await room(`[data-tool="${a.tool}"]`).click()
  else if (a.type === 'gild') {
    await room('.pb-mould', a.cup).click()
    await room('.pb-spin').click()
  } else if (a.type === 'drop' || a.type === 'volley') {
    if (a.type === 'drop') await page.keyboard.press(String(a.lane + 1))
    else if (!(await page.locator('#app[data-phase="gold"]').count()))
      await command(page, a.wide ? 'wide' : 'tight').click()
    await command(page, a.rail < 0 ? 'left' : 'right').click()
    await command(page, 'drop').click()
  } else await room('.pb-spin').click()
  // Every reveal ends on a fresh control or on a dialog.
  await expect(page.locator('#app:not(.flight), dialog[open]').first()).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(500)
}
const notes = (page: Page) =>
  page.evaluate(() => ({ heard: window.heard, seen: window.seen, words: window.words }))
const forget = (page: Page) =>
  page.evaluate(() => {
    window.heard = []
    window.seen = []
    window.words = []
  })
async function quiet(page: Page) {
  const { heard, seen, words } = await notes(page)
  expect(heard.length).toBeGreaterThan(0)
  expect(heard.filter((x) => ['win', 'fanfare', 'gild', 'coin'].includes(x))).toEqual([])
  const shown = [...new Set(seen)]
  expect(shown.filter((x) => /flair |fl-|payout|coins|gold/.test(x) && !x.includes('vt'))).toEqual([])
  expect(words.filter((x) => !['Rats!', 'Yikes!'].includes(x))).toEqual([])
  return { heard, seen, words }
}

// Real losing heists. Each ends on its biggest action, a second before the page says who won.
const losing = {
  chase: ['#pb3.x9tj25.!e!e!f5a!1!3!2!4z', 100],
  dynamite: ['#pb3.7kj8t8.6!o!o9c-WU!rVz', 500],
  diamond: ['#pb3.1cxwnb.2952d!t~~~~~!s~~z', 5000],
  reels: ['#pb3.yl865e.0!795bNNNz', 500],
  wheel: ['#pb3.51jykh.!c!e73e!0Nz', 500],
  getaway: ['#pb3.ry.1919ahz', 100],
} as const
for (const [name, [code, stake]] of Object.entries(losing))
  test(name + ' stays quiet when the house wins', async ({ page }) => {
    const { actions } = decode(code)
    const from = Math.max(4, actions.length - 3)
    const { errors } = await resume(page, code, from, { stake, raised: name === 'diamond' })
    for (const a of actions.slice(from)) await perform(page, a)
    await expect(page.locator('dialog[open]')).toContainText('The house wins')
    const { seen, words } = await quiet(page)
    if (name !== 'getaway') expect(seen.some((x) => x.includes('pb-plain'))).toBe(true)
    // The raccoon never laughs at a loss, and does not always speak.
    expect(words.length).toBeLessThan(4)
    expect(errors).toEqual([])
  })

test('the pour throws no coins until the golden balls have paid', async ({ page }) => {
  const code = '#pb3.jkk9h5.2!8!k8fN!wkz'
  const { run } = await resume(page, code, 4, { stake: 5000 })
  for (const a of run.actions.slice(4, 7)) await perform(page, a)
  const { heard, seen } = await quiet(page)
  expect(heard).toContain('pour')
  expect(seen.filter((x) => x.startsWith('vt vt-gold')).length).toBeGreaterThan(0)
  expect(seen).toContain('bits')
  await perform(page, run.actions[7])
  await expect(page.locator('dialog[open]')).toContainText('haul!')
  const after = await notes(page)
  expect(after.heard).toContain('fanfare')
  expect(after.seen).toContain('coins')
})

test('a small shot over the line is announced once', async ({ page }) => {
  const { run, frames } = await resume(page, '#pb3.knf03o.!d7!l2ag704z', 7)
  expect(physical(frames[7])).toBe(true)
  await command(page, 'right').click()
  await page.keyboard.press(String((run.actions[7] as { lane: number }).lane + 1))
  await command(page, (run.actions[7] as { rail: number }).rail < 0 ? 'left' : 'right').click()
  await command(page, 'drop').click()
  await expect(page.locator('.fl-1 .fl-label')).toHaveText('You’re ahead!', { timeout: 30000 })
  await expect(page.locator('.fl-1 .fl-num span')).toHaveText('+80')
  await expect(page.locator('.flair')).toHaveCount(0)
  expect((await notes(page)).heard).toContain('win')
  await page.waitForTimeout(500)
  await forget(page)
  await perform(page, run.actions[8])
  await expect(page.locator('dialog[open]')).toContainText('Clean getaway')
  const { heard, seen } = await notes(page)
  expect(heard).not.toContain('win')
  expect(seen).toContain('coins')
  expect(seen.filter((x) => x.startsWith('flair fl-'))).toEqual([])
})

test('a replay is as quiet as its heist was, and a rival’s plays as ever', async ({ page }) => {
  const [code] = losing.chase
  const last = decode(code).actions.length - 1
  const { run } = await resume(page, code, last, {}, code)
  await perform(page, run.actions[last])
  await forget(page)
  await command(page, 'watch:you:' + last).click()
  await expect(page.locator('dialog[open]')).toBeVisible({ timeout: 30000 })
  await quiet(page)
  await forget(page)
  await command(page, 'watch:rival:' + last).click()
  await expect(page.locator('dialog[open]')).toBeVisible({ timeout: 30000 })
  const { heard, seen } = await notes(page)
  expect(heard).toContain('fanfare')
  expect(seen).toContain('gold')
})

test('the last points of a loss are seen before the page that says so', async ({ page }) => {
  const [code, stake] = losing.getaway
  const { run } = await resume(page, code, 5, { stake })
  await page.evaluate(() => {
    const at: Record<string, number> = {}
    new MutationObserver(() => {
      for (const what of ['.gain', 'dialog[open]'])
        if (document.querySelector(what)) at[what] ??= performance.now()
      document.body.dataset.pause = String(at['dialog[open]'] - at['.gain'])
    }).observe(document.querySelector('#app')!, { subtree: true, childList: true, attributes: true })
  })
  await perform(page, run.actions[5])
  await expect(page.locator('dialog[open]')).toContainText('The house wins')
  expect(Number(await page.locator('body').getAttribute('data-pause'))).toBeGreaterThan(700)
})

test('a loss that another tab has settled is not cheered either', async ({ page, context }) => {
  const [code, stake] = losing.chase
  const last = decode(code).actions.length - 1
  const { run } = await resume(page, code, last - 1, { stake })
  const other = await context.newPage()
  await other.emulateMedia({ reducedMotion: 'reduce' })
  await other.goto('/')
  const lane = (p: Page, i: number) =>
    p.locator('#room .pb-lane').nth((run.actions[i] as { lane: number }).lane)
  await expect(lane(other, last - 1)).toBeVisible({ timeout: 15000 })
  await lane(page, last - 1).click()
  // The other tab takes the log over at once and plays the end of it first.
  await other.waitForTimeout(400)
  await lane(other, last).click()
  await expect(other.locator('dialog[open]')).toContainText('The house wins', { timeout: 15000 })
  await expect(page.locator('#app')).toHaveClass(/flight/)
  await expect(page.locator('#app:not(.flight)')).toBeVisible({ timeout: 30000 })
  await page.waitForTimeout(500)
  await perform(page, run.actions[last])
  await quiet(page)
  await forget(page)
  await command(page, 'watch:you:' + last).click()
  await expect(page.locator('dialog[open]')).toBeVisible({ timeout: 30000 })
  await quiet(page)
})

test('practice still cheers points by their size', async ({ page }) => {
  // Chips on another heist do not quiet it.
  await resume(page, losing.wheel[0], 5)
  await command(page, 'practice').click()
  await command(page, 'try:wheel').click()
  await perform(page, { type: 'wheel' })
  const { heard, seen } = await notes(page)
  expect(heard.some((x) => x === 'win' || x === 'fanfare')).toBe(true)
  expect(seen.some((x) => x.includes('pb-plain'))).toBe(false)
})

test('the film of a losing play drops its coins too', async ({ page }) => {
  await page.goto('/notices.txt')
  const alike = await page.evaluate(async () => {
    const path = '/src/clips.ts'
    const { playCard } = (await import(path)) as typeof import('../src/clips')
    await document.fonts.ready
    const cards = [true, false].map((plain) =>
      playCard({
        title: 'Pursuit',
        lines: [['Clean escape', 300]],
        score: 730,
        venue: 0,
        reduced: false,
        plain,
      }),
    )
    await new Promise((r) => setTimeout(r, 500))
    const same = (ms: number) => {
      const [a, b] = cards.map((card) => (card.draw(ms), card.canvas.toDataURL()))
      return a === b
    }
    // Coins only hop while the total lands.
    return [same(cards[0].duration - 1500), same(cards[0].duration - 700)]
  })
  expect(alike).toEqual([true, false])
})
