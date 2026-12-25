import test from 'node:test'
import assert from 'node:assert/strict'
import { shift } from '../src/payroll'
import { blank, full, next, owed, pay, read, sign, worker, type Books } from '../src/tin'

const names = shift.map((w) => w.name)
const shops = (crew: string[]) => new Set(crew.map((name) => worker(name).shop)).size

/** The books after a job that paid all of these. */
const settle = (books: Books, crew: string[]) =>
  crew.reduce((sum, name) => pay(sum, crew, name, 0).books, sign(books, crew))

test('nobody who has been paid comes back until everybody has had a turn', () => {
  let books = blank()
  const seen: string[] = []
  for (let job = 0; job < names.length / 5; job++) {
    const crew = next(books, 5)
    assert.equal(shops(crew), 5, 'five on a sheet, five shops: ' + crew)
    seen.push(...crew)
    books = settle(books, crew)
  }
  assert.deepEqual([...seen].sort(), [...names].sort())
  // The same for everybody: the first name on the first sheet does not depend on anything.
  assert.equal(seen[0], 'Rufus Twang')
  assert.deepEqual(next(books, 5), seen.slice(0, 5))
})

test('whoever is still owed heads the very next sheet, and one wage settles it', () => {
  const crew = next(blank(), 5)
  // One paid, and then the third alarm.
  let books = pay(sign(blank(), crew), crew, crew[0], 0).books
  assert.deepEqual(
    crew.map((name) => owed(books, name)),
    [false, true, true, true, true],
  )
  const again = next(books, 5)
  assert.deepEqual(again.slice(0, 4), crew.slice(1))
  assert.ok(!crew.includes(again[4]), 'and one new name')
  // Lost again without a wage: the same names, for one wage each and not for two.
  books = sign(books, again)
  assert.deepEqual(next(sign(books, next(books, 5)), 5).slice(0, 5), again)
  for (const name of again) books = pay(books, again, name, 0).books
  assert.ok(!names.some((name) => owed(books, name)))
  assert.ok(!next(books, 5).some((name) => [...crew, ...again].includes(name)))
})

test('a full tin settles an old debt before it pays anybody new', () => {
  const crew = next(blank(), 5)
  const lost = sign(blank(), crew)
  // A job for five others, while the first five are still owed.
  const others = next(lost, 10).slice(5)
  const { books, also } = pay(sign(lost, others), others, others[0], 6 * full)
  assert.deepEqual(also.slice(0, 5), crew)
  assert.ok(!crew.some((name) => owed(books, name)))
  assert.ok(![...crew, ...others].includes(also[5]))
})

test('every full tin pays the next in line, there and then, and never somebody on the sheet', () => {
  const crew = next(blank(), 5)
  const books = sign(blank(), crew)
  const line = next(books, 4, crew)
  // Under a full tin nobody else is paid, and nothing is lost.
  const some = pay(books, crew, crew[0], full - 1)
  assert.deepEqual([some.also, some.books.tin], [[], full - 1])
  assert.deepEqual(some.books.paid, { [crew[0]]: 1 })
  // One more point fills it.
  const one = pay(some.books, crew, crew[1], 1)
  assert.deepEqual([one.also, one.books.tin], [[line[0]], 0])
  // A really big win pays three people at once, in line, and keeps the change.
  const three = pay(one.books, crew, crew[2], 3 * full + 40)
  assert.deepEqual([three.also, three.books.tin], [line.slice(1, 4), 40])
  for (const name of three.also) assert.deepEqual([three.books.turns[name], three.books.paid[name]], [1, 1])
  assert.ok(!line.some((name) => crew.includes(name)))
  // A tin that fills more often than there are people starts the line again.
  const all = pay(books, crew, crew[0], 60 * full).also
  assert.equal(all.length, 60)
  assert.equal(new Set(all.slice(0, names.length - 5)).size, names.length - 5)
  assert.ok(!all.some((name) => crew.includes(name)))
  // What was handed in is never changed.
  assert.deepEqual(books, sign(blank(), crew))
})

test('saved books keep what makes sense and drop the rest', () => {
  const books: Books = { turns: { 'Rufus Twang': 2 }, paid: { 'Rufus Twang': 1 }, tin: 340 }
  assert.deepEqual(read(JSON.parse(JSON.stringify(books))), books)
  assert.deepEqual(read({ turns: { 'Rufus Twang': -1, '<b>': 3 }, paid: [4], tin: 2.5 }), blank())
  // A tin that is worth less than it was, after a re-tune, never pays out by itself.
  assert.equal(read({ tin: 5 * full + 7 }).tin, 7)
  for (const junk of [undefined, null, 7, 'x', []]) assert.deepEqual(read(junk), blank())
  assert.throws(() => worker('Cornelius Vanderhoard'))
})
