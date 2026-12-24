import test from 'node:test'
import assert from 'node:assert/strict'
import { safePoints, tray } from '../src/games/dynamite'

test('sealed tiles shuffle once and detonator doubles in any order', () => {
  const tiles = tray(123, 'wheel')
  assert.deepEqual(tiles, tray(123, 'wheel'))
  assert.notDeepEqual(tiles, tray(123, 'dynamite'))
  assert.deepEqual(
    tiles.sort((a, b) => a - b),
    [2, 40, 50, 60, 70, 80, 90, 100, 120],
  )
  for (const picks of [
    [40, 2, 90],
    [2, 90, 40],
    [40, 90, 2],
  ])
    assert.equal(safePoints(picks), 260)
  assert.equal(safePoints([80, 2]) + 100, 260)
})
