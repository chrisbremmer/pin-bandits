import test from 'node:test'
import assert from 'node:assert/strict'
import { chain, freeSpins, lamps, lampsPerSpin, maxExtra, payline, spin, tumble } from '../src/games/reels'
import { advance, start } from '../src/rules'

const grid = (...rows: string[]) => rows.map((row) => [...row])

test('runs of three or more pay from either end with one wild double', () => {
  for (const [row, score] of Object.entries({
    SSSBM: 20,
    BMSSS: 20,
    SSSSB: 30,
    BBBBB: 60,
    MWMBS: 40,
    MMWSS: 80,
    WWWWW: 120,
    MWMWM: 120,
    BSSSM: 0,
    MMBSS: 0,
    SSGBM: 20,
    MMGSS: 40,
    BBGBB: 60,
    BWGSM: 40,
  })) {
    assert.equal(payline([...row]).points, score, row)
  }
  assert.deepEqual(payline([...'SSSBM']).cells, [0, 1, 2])
  assert.deepEqual(payline([...'BMSSS']).cells, [2, 3, 4])
  assert.deepEqual(payline([...'MMBSS']).cells, [])
})

test('a wild on the centre line fills its reel, winners clear and survivors fall', () => {
  const input = grid('MSMBS', 'MWMBS', 'BSBBM')
  const rounds = tumble(32, 'reels', 0, input)
  assert.deepEqual(rounds[0].wilds, [1])
  assert.deepEqual(rounds[0].landed, input)
  assert.deepEqual(
    rounds[0].grid.map((row) => row[1]),
    ['W', 'W', 'W'],
  )
  assert.equal(input[0][1], 'S')
  assert.deepEqual(rounds, tumble(32, 'reels', 0, input))
  for (let seed = 0; seed < 400; seed++) {
    const steps = tumble(seed, 'reels', 0, spin(seed, 'reels', 0, []))
    assert.ok(steps.length <= chain.length)
    steps.forEach((step, i) => {
      assert.equal(step.mult, chain[i])
      assert.deepEqual(
        step.lines,
        step.grid.map((row) => payline(row).points * step.mult),
      )
      // No settled reel shows a centre wild that failed to open.
      for (let c = 0; c < 5; c++) if (step.grid[1][c] === 'W') assert.ok(step.grid.every((r) => r[c] === 'W'))
      if (!i) return
      const last = steps[i - 1]
      assert.ok(last.lines.some(Boolean))
      for (let c = 0; c < 5; c++) {
        const kept = last.grid.flatMap((row, r) => (last.wins[r].includes(c) ? [] : [row[c]]))
        assert.deepEqual(step.landed.map((row) => row[c]).slice(3 - kept.length), kept)
      }
    })
    if (steps.length < chain.length) assert.ok(!steps.at(-1)!.lines.some(Boolean))
  }
})

test('a hold keeps the settled column the player saw, cascades and wilds included', () => {
  let cascaded = false,
    expanded = false
  for (let seed = 0; seed < 600; seed++) {
    const first = advance(start(seed, 'reels'), { type: 'spin' })
    const free = advance(first, { type: 'spin' }).stages[0].landed
    for (let hold = 0; hold < 5; hold++) {
      const next = advance(first, { type: 'spin', hold })
      const landed = next.stages[0].landed
      for (let r = 0; r < 3; r++)
        for (let c = 0; c < 5; c++)
          assert.equal(
            landed[r][c],
            c === hold ? first.reels[r][c] : free[r][c],
            'only the held reel differs',
          )
      cascaded ||= first.stages.length > 1
      expanded ||= first.reels.every((row) => row[hold] === 'W')
    }
  }
  assert.ok(cascaded && expanded)
})

test('the golden reel never clears and every cascade step reaches the ledger', () => {
  for (let seed = 0; seed < 200; seed++)
    for (const mode of ['reels', 'motherlode'] as const) {
      const g = advance(start(seed, mode), { type: 'spin' })
      assert.equal(
        g.bonus,
        g.stages.flatMap((s) => s.lines).reduce((a, b) => a + b, 0),
      )
      if (mode === 'motherlode') assert.ok(g.stages.every((s) => s.grid.every((row) => row[2] === 'G')))
    }
})

test('five cascade lamps buy a spin, twice at most', () => {
  assert.deepEqual(lamps(3, 0, 1), { lamps: 4, extra: 0 })
  assert.deepEqual(lamps(4, 0, 3), { lamps: 2, extra: 1 })
  assert.deepEqual(lamps(lampsPerSpin - 1, maxExtra - 1, 3), { lamps: 0, extra: maxExtra })
  assert.deepEqual(lamps(0, maxExtra, 3), { lamps: 0, extra: maxExtra })
  const seen = new Set<number>()
  for (let seed = 0; seed < 600; seed++) {
    let g = start(seed, 'reels'),
      cascades = 0
    while (g.phase === 'reels') {
      g = advance(g, { type: 'spin' })
      cascades += g.stages.length - 1
    }
    assert.equal(g.spins, freeSpins + g.extra)
    assert.equal(g.extra, Math.min(maxExtra, Math.floor(cascades / lampsPerSpin)))
    seen.add(g.extra)
  }
  assert.ok(seen.has(0) && seen.has(1))
})
