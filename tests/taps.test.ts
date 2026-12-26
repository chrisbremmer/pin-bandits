import test from 'node:test'
import assert from 'node:assert/strict'
import { early, points, Press, reach, same, settle, type Control } from '../src/taps'

const button = (name: string): Control => ({ node: {}, name })
const all = (what?: Control) => points.map(() => what)
const drop = button('drop'),
  skip = button('skip')
const pressed = (at = 1000) => new Press(200, 600, at, drop, all(drop))

test('what comes up under the finger waits, counted from when it came up', () => {
  const p = pressed()
  p.look(1300, all(skip))
  assert.equal(p.stray(200, 600, 1301, skip), true)
  assert.equal(p.stray(200, 600, 1300 + settle - 1, skip), true)
  assert.equal(p.stray(200, 600, 1300 + settle, skip), false)
})

test('looking again and taps that are ignored do not start the wait again', () => {
  const p = pressed()
  p.look(1010, all(skip))
  for (let now = 1050; now < 1010 + settle; now += 50) {
    p.at = now
    p.look(now, all(button('skip')))
    assert.equal(p.stray(200, 600, now, skip), true)
  }
  assert.equal(p.stray(200, 600, 1010 + settle, skip), false)
})

test('the same button again is always meant, also when it was drawn anew', () => {
  const p = pressed()
  p.look(1010, all(button('drop')))
  assert.equal(p.stray(200, 600, 1020, button('drop')), false)
  // A hold on a reel changes its words and stays the same button.
  const reel = button('Hold')
  const q = new Press(0, 0, 0, { ...reel }, all({ ...reel }))
  q.look(5, all({ node: reel.node, name: 'Held' }))
  assert.equal(q.stray(0, 0, 10, { node: reel.node, name: 'Held' }), false)
})

test('a button that was there all along, or is somewhere else, answers at once', () => {
  const rail = button('left')
  const beside = points.map(([x]) => (x > 0 ? rail : drop))
  const p = new Press(200, 600, 1000, drop, beside)
  p.look(
    1010,
    beside.map((c) => (c === drop ? skip : c)),
  )
  assert.equal(p.stray(200 + reach, 600, 1100, rail), false)
  assert.equal(p.stray(200, 600, 1100, skip), true)
  assert.equal(p.stray(200 + reach, 600 - reach, 1100, skip), true)
  assert.equal(p.stray(200 + reach + 1, 600, 1100, skip), false)
})

test('a door that moves up under the finger waits, though its lower half was near already', () => {
  const door = button('choose:wheel')
  const p = new Press(
    200,
    600,
    0,
    button('raise'),
    points.map(([, y]) => (y > 0 ? door : undefined)),
  )
  p.look(8, all(door))
  assert.equal(p.stray(200, 610, 200, door), true)
  assert.equal(p.stray(200, 610, 8 + settle, door), false)
})

test('a gap where the pressed button was makes its neighbours wait too', () => {
  const raise = button('raise'),
    door = button('choose:wheel')
  const under = (centre?: Control) => points.map(([x, y]) => (y > 0 ? door : x || y ? undefined : centre))
  const p = new Press(200, 600, 0, raise, under(raise))
  p.look(8, under())
  // The gap is as old as it is, however often somebody looks.
  p.look(300, under())
  assert.equal(p.stray(200, 604, 300, door), true)
  assert.equal(p.stray(200, 604, 8 + settle, door), false)
  assert.equal(p.stray(200, 630, 300, door), false)
})

test('a near miss does not hold back the button it missed', () => {
  const beside = points.map(([x]) => (x > 0 ? drop : undefined))
  const p = new Press(200, 600, 0, undefined, beside)
  p.look(100, beside)
  assert.equal(p.stray(208, 600, 120, drop), false)
})

test('a tap on nothing is never swallowed, and what it uncovers waits', () => {
  const p = new Press(200, 600, 0, undefined, all())
  assert.equal(p.stray(200, 600, 50, undefined), false)
  p.look(100, all(drop))
  assert.equal(p.stray(200, 600, 250, drop), true)
})

test('a tap made before the page was drawn anew counts as early', () => {
  const p = pressed()
  p.look(1450, all(skip))
  assert.equal(p.stray(200, 600, 1200, skip), true)
})

test('keys wait on a button that the page put under them, and not on the one pressed last', () => {
  const next = button('fresh')
  assert.equal(early(100 + settle, 101, next, drop), true)
  assert.equal(early(101 + settle, 101, next, drop), false)
  assert.equal(early(200, 101, next, button('fresh')), false)
  // Tab brought the player here.
  assert.equal(early(200, -Infinity, next, drop), false)
  assert.equal(same(undefined, undefined), false)
})
