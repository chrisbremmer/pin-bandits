import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Member, View } from '../src/party/api'
import { emptyBook, friendRows, headline, readBook, roundRows, table, tally } from '../src/party/standings'

const member = (id: number, name: string, scores: (number | null)[], more: Partial<Member> = {}): Member => ({
  id,
  name,
  scores,
  viewer: false,
  waiting: false,
  gone: false,
  online: true,
  stage: 'done',
  drop: 4,
  ...more,
})
const room = (members: Member[], more: Partial<View> = {}): View => ({
  boot: 'x',
  id: 1,
  host: 1,
  code: 'ABCDEFGHJK',
  match: 1,
  round: members[0].scores.length,
  rounds: 5,
  route: [0, 1, 2, 3, 4],
  seed: 5,
  done: true,
  over: false,
  revision: 1,
  emotes: [],
  members,
  ...more,
})

test('equal totals share a place and the next place is skipped', () => {
  const view = room([
    member(1, 'Ada', [100, 300]),
    member(2, 'Bo', [300, 100]),
    member(3, 'Cy', [200, 100]),
    member(4, 'Vi', [], { viewer: true }),
  ])
  assert.deepEqual(
    table(view).map((r) => [r.member.name, r.total, r.place, r.tied]),
    [
      ['Ada', 400, 1, true],
      ['Bo', 400, 1, true],
      ['Cy', 300, 3, false],
    ],
  )
  assert.equal(headline(table(view), 2), 'You and Ada tie for first')
  assert.equal(headline(table(view), 3), 'Ada and Bo tie for first')
  assert.equal(headline(roundRows(view, 1), 1), 'Bo wins by 100')
  assert.equal(headline(roundRows(room([member(1, 'A', [5]), member(2, 'B', [5])]), 1), 1), 'Dead heat')
})

test('someone who never finished is neither ranked first nor beaten by a margin', () => {
  const view = room([member(1, 'Ada', [0]), member(2, 'Bo', [null], { gone: true, stage: 'setup' })])
  assert.equal(headline(table(view), 1), 'You win')
  assert.equal(roundRows(view, 1).length, 1)
  assert.equal(headline([], 1), 'Nobody finished')
  assert.deepEqual(tally(emptyBook(), view), emptyBook(), 'an empty chair is not a win')
})

test('the friends ledger counts each settled round once', () => {
  const one = room([member(1, 'Ada', [100]), member(2, 'Bo', [250])])
  let book = tally(emptyBook(), one)
  assert.equal(tally(book, one), book, 'polling again changes nothing')
  const live = room([member(1, 'Ada', [100, null]), member(2, 'Bo', [250, 90])], { done: false })
  assert.equal(tally(book, live), book, 'an open round is not counted')
  // A missed round is recovered from the table. Names fold by case.
  const two = room([member(1, 'ADA', [100, 90, 400]), member(2, 'Bo', [250, 90, 10])])
  book = tally(book, two)
  assert.deepEqual(friendRows(book), [
    { name: 'ADA', wins: 1, ties: 1, best: 400, rounds: 3 },
    { name: 'Bo', wins: 1, ties: 1, best: 250, rounds: 3 },
  ])
  const rematch = tally(book, { ...one, match: 2 })
  assert.equal(friendRows(rematch)[0].name, 'Bo')
  assert.deepEqual(readBook(JSON.stringify(rematch)), rematch)
  const proto = tally(emptyBook(), room([member(1, '__proto__', [1]), member(2, 'constructor', [2])]))
  assert.equal(proto.seen.length, 1)
})

test('damaged storage starts an empty ledger', () => {
  for (const text of [undefined, null, '', '{', '5', 'null', '[]', '{"friends":null}'])
    assert.deepEqual(readBook(text), emptyBook())
  const odd = readBook(
    '{"friends":{"a":{"name":"Al","wins":"<b>","best":-4,"rounds":2},"b":7},"seen":[1,"x"]}',
  )
  assert.deepEqual(odd, {
    friends: { al: { name: 'Al', wins: 0, ties: 0, best: 0, rounds: 2 } },
    seen: ['x'],
  })
})
