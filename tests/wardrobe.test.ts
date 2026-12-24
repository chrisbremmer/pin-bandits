import test from 'node:test'
import assert from 'node:assert/strict'
import type { Game } from '../src/rules'
import {
  allModes,
  earnedPanel,
  equip,
  loadWardrobe,
  outfits,
  owns,
  progress,
  recordRun,
  saveable,
  trailColors,
  trails,
  wardrobePanel,
} from '../src/wardrobe'

// Only the receipt fields matter here; physics has its own tests.
let turn = 0
const heist = (over: Partial<Game> = {}) =>
  ({
    seed: 10,
    practice: false,
    phase: 'done',
    mode: 'getaway',
    setup: 300,
    bonus: 200,
    tags: [0, 1],
    actions: [{ type: 'pick', index: turn++ }],
    ...over,
  }) as Game
const ids = (found: { id: string }[]) => found.map((x) => x.id)
const at = (store: ReturnType<typeof loadWardrobe>, id: string) =>
  progress(store).find((p) => p.item.id === id)!

test('a new player owns the starter outfit and trail only', () => {
  const s = loadWardrobe(null)
  assert.deepEqual(
    ids(
      progress(s)
        .filter((p) => p.earned)
        .map((p) => p.item),
    ),
    ['overalls', 'chrome'],
  )
  assert.equal(s.outfit, 'overalls')
  assert.equal(s.trail, 'chrome')
})

test('each goal pays out on exactly the heist that meets it', () => {
  const s = loadWardrobe('')
  assert.deepEqual(ids(recordRun(s, heist({ seed: 1 }))), ['showman'])
  assert.deepEqual(ids(recordRun(s, heist({ seed: 2 }))), ['bubbles'])
  assert.deepEqual(ids(recordRun(s, heist({ seed: 4 }))), ['ember'])
  assert.deepEqual(ids(recordRun(s, heist({ seed: 0 }))), [])
  assert.equal(at(s, 'astronaut').have, 4)
  assert.equal(at(s, 'pirate').have, 2000)
  assert.deepEqual(ids(recordRun(s, heist({ seed: 3 }))), ['astronaut'])
  assert.deepEqual(ids(recordRun(s, heist({ setup: 999, bonus: 0 }))), ['pirate'])
  assert.equal(at(s, 'neon').have, 999)
  assert.deepEqual(ids(recordRun(s, heist({ setup: 600, bonus: 400 }))), ['neon'])
  assert.deepEqual(ids(recordRun(s, heist({ mode: 'motherlode' }))), ['imp'])
  assert.deepEqual(ids(recordRun(s, heist({ tags: [0, 1, 2, 3, 4, 5, 6, 7] }))), ['confetti'])
  for (const mode of ['reels', 'dynamite', 'diamond'] as const)
    assert.deepEqual(recordRun(s, heist({ mode })), [])
  assert.equal(at(s, 'stardust').have, 5)
  assert.deepEqual(ids(recordRun(s, heist({ mode: 'wheel' }))), ['stardust'])
  assert.deepEqual(recordRun(s, heist(), { rivalScore: 500 }), [], 'a tie is not a win')
  assert.deepEqual(ids(recordRun(s, heist(), { rivalScore: 499 })), ['gold'])
  assert.ok(progress(s).every((p) => p.earned))
})

test('a run counts once, even after saving and reloading', () => {
  let s = loadWardrobe()
  const g = heist({ seed: 1 })
  assert.equal(recordRun(s, g).length, 1)
  const saved = saveable(s)
  assert.deepEqual(recordRun(s, g, { rivalScore: 0 }), [])
  assert.equal(saveable(s), saved)
  s = loadWardrobe(saved)
  assert.equal(saveable(s), saved)
  assert.deepEqual(recordRun(s, structuredClone(g)), [])
  assert.equal(saveable(s), saved)
})

test('practice and unfinished heists write nothing', () => {
  const s = loadWardrobe(),
    blank = saveable(s)
  recordRun(s, heist({ practice: true, seed: 1 }))
  recordRun(s, heist({ phase: 'doors', seed: 1 }))
  recordRun(s, heist({ mode: null, seed: 1 }))
  assert.equal(saveable(s), blank)
})

test('only earned items can be equipped', () => {
  const s = loadWardrobe()
  assert.equal(equip(s, 'pirate'), false)
  assert.equal(equip(s, 'toString'), false)
  assert.equal(s.outfit, 'overalls')
  recordRun(s, heist({ seed: 1 }))
  recordRun(s, heist({ seed: 4 }))
  assert.ok(equip(s, 'showman'))
  assert.ok(equip(s, 'ember'))
  assert.equal(s.outfit, 'showman')
  assert.deepEqual(trailColors(s), trails.find((t) => t.id === 'ember')!.colors)
  const back = loadWardrobe(saveable(s))
  assert.equal(back.outfit, 'showman')
  assert.equal(back.trail, 'ember')
})

test('damaged or edited data keeps what is valid and drops the rest', () => {
  const blank = saveable(loadWardrobe())
  for (const bad of ['', '{', 'null', '[]', '7', '"x"', '{"stats":[]}', '{"stats":null,"seen":{}}'])
    assert.equal(saveable(loadWardrobe(bad)), blank, bad)
  const s = loadWardrobe(
    JSON.stringify({
      outfit: 'imp',
      trail: '__proto__',
      seen: [1, null, 'ok', 'x'.repeat(99)],
      stats: {
        heists: -4,
        haul: '9999',
        best: 1e99,
        tags: 40,
        wins: 1.7,
        venues: [1, 'a', null],
        modes: ['reels', 'reels', 'cheat', 3],
      },
    }),
  )
  assert.deepEqual(s.stats, {
    heists: 0,
    haul: 0,
    best: 1e9,
    tags: 9,
    wins: 1,
    venues: [1, 0, 0, 0, 0],
    modes: ['reels'],
  })
  assert.equal(s.outfit, 'overalls', 'a locked costume does not stay on')
  assert.equal(s.trail, 'chrome')
  assert.deepEqual(s.seen, ['ok'])
})

test('run history stays bounded', () => {
  const s = loadWardrobe()
  for (let i = 0; i < 260; i++) recordRun(s, heist())
  assert.equal(s.stats.heists, 260)
  assert.equal(s.seen.length, 200)
  assert.ok(saveable(s).length < 6000)
})

test('the rack offers earned items and shows exact progress on the rest', () => {
  const s = loadWardrobe()
  recordRun(s, heist({ seed: 1 }))
  const html = wardrobePanel(s)
  for (const x of outfits) assert.ok(html.includes(`data-cmd="wear:${x.id}"`))
  for (const x of trails) assert.ok(html.includes(`data-cmd="trail:${x.id}"`))
  assert.equal((html.match(/disabled/g) ?? []).length, outfits.length + trails.length - 3)
  assert.ok(html.includes('500 / 3,000'))
  assert.ok(html.includes('1 / 5'))
  assert.equal(earnedPanel([]), '')
  assert.ok(earnedPanel(recordRun(s, heist({ seed: 4 }))).includes('data-cmd="trail:ember"'))
})

test('ids are unique and trails carry one to three hex colours', () => {
  const all = [...outfits, ...trails].map((x) => x.id)
  assert.equal(new Set(all).size, all.length)
  for (const t of trails) {
    assert.ok(t.colors.length >= 1 && t.colors.length <= 3)
    for (const c of t.colors) assert.match(c, /^#[0-9a-f]{6}$/)
  }
  assert.equal(allModes.length, 6)
  assert.ok(owns(loadWardrobe(), 'chrome'))
})
