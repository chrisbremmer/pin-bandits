import type { Member, View } from './api'

export interface Row {
  member: Member
  scores: (number | null)[]
  total: number
  /** Equal totals share a place, and the next place is skipped: 1, 1, 3. */
  place: number
  tied: boolean
  /** Finished every round played so far. */
  complete: boolean
}

function rank(rows: Omit<Row, 'place' | 'tied'>[]): Row[] {
  const sorted = [...rows].sort((a, b) => b.total - a.total || a.member.id - b.member.id)
  return sorted.map((row) => ({
    ...row,
    place: 1 + sorted.filter((r) => r.total > row.total).length,
    tied: sorted.filter((r) => r.total === row.total).length > 1,
  }))
}
const seated = (view: View) => view.members.filter((m) => !m.viewer)

/** Totals over the match so far. Ties stay ties, with no hidden tiebreak. */
export function table(view: View): Row[] {
  return rank(
    seated(view).map((member) => ({
      member,
      scores: member.scores,
      total: member.scores.reduce<number>((sum, n) => sum + (n ?? 0), 0),
      complete: member.scores.length > 0 && member.scores.every((n) => n !== null),
    })),
  )
}
/** One round on its own. Players who never finished it are left out. */
export function roundRows(view: View, round: number): Row[] {
  return rank(
    seated(view)
      .filter((m) => typeof m.scores[round - 1] === 'number')
      .map((member) => {
        const n = member.scores[round - 1]!
        return { member, scores: [n], total: n, complete: true }
      }),
  )
}

export function names(list: string[]) {
  return list.length < 2 ? (list[0] ?? '') : list.slice(0, -1).join(', ') + ' and ' + list.at(-1)
}
export function headline(rows: Row[], me: number, match = true): string {
  const finishers = rows.filter((r) => r.scores.some((n) => n !== null))
  if (!finishers.length) return 'Nobody finished'
  const first = finishers.filter((r) => r.place === 1)
  const call = (r: Row) => (r.member.id === me ? 'You' : r.member.name)
  if (first.length > 1) {
    if (first.length === finishers.length) return 'Dead heat'
    // Put yourself first: "You and Bo tie".
    const who = [...first].sort((a, b) => Number(b.member.id === me) - Number(a.member.id === me))
    return names(who.map(call)) + ' tie for first'
  }
  const [best, next] = finishers
  const win = best.member.id === me ? 'You win' : best.member.name + ' wins'
  if (!next) return win + (match ? '' : ' the round')
  return win + ' by ' + (best.total - next.total)
}

// ---- Friends on this device -------------------------------------------------
export interface Friend {
  name: string
  wins: number
  ties: number
  best: number
  rounds: number
}
export interface Book {
  friends: Record<string, Friend>
  seen: string[]
}
export const emptyBook = (): Book => ({ friends: {}, seen: [] })

/** Adds every settled round that this book has not counted. A round counts once
 * however often the room is polled, refreshed or opened in a second tab. */
export function tally(book: Book, view: View): Book {
  const settled = view.done ? view.round : view.round - 1
  let next = book
  for (let round = 1; round <= settled; round++) {
    const id = [view.code, view.match, round].join('.')
    const rows = roundRows(view, round)
    if (next.seen.includes(id) || rows.length < 2) continue
    const friends = { ...next.friends }
    for (const row of rows) {
      const key = row.member.name.toLocaleLowerCase('en')
      const old = Object.hasOwn(friends, key) ? friends[key] : undefined
      const top = row.place === 1
      friends[key] = {
        name: row.member.name,
        wins: (old?.wins ?? 0) + Number(top && !row.tied),
        ties: (old?.ties ?? 0) + Number(top && row.tied),
        best: Math.max(old?.best ?? 0, row.total),
        rounds: (old?.rounds ?? 0) + 1,
      }
    }
    next = { friends, seen: [...next.seen, id].slice(-200) }
  }
  return next
}
export function friendRows(book: Book): Friend[] {
  return Object.values(book.friends).sort(
    (a, b) => b.wins - a.wins || b.ties - a.ties || b.best - a.best || a.name.localeCompare(b.name),
  )
}
/** Storage belongs to the visitor, so read it as untrusted. */
export function readBook(text: string | null | undefined): Book {
  try {
    const raw = JSON.parse(text ?? '')
    const count = (n: unknown) => (Number.isSafeInteger(n) && (n as number) >= 0 ? (n as number) : 0)
    const friends: Record<string, Friend> = {}
    for (const f of Object.values(raw.friends) as Friend[]) {
      if (typeof f?.name !== 'string' || !f.name || f.name.length > 40) continue
      friends[f.name.toLocaleLowerCase('en')] = {
        name: f.name,
        wins: count(f.wins),
        ties: count(f.ties),
        best: count(f.best),
        rounds: count(f.rounds),
      }
    }
    const seen = Array.isArray(raw.seen) ? raw.seen.filter((s: unknown) => typeof s === 'string') : []
    return { friends, seen: seen.slice(-200) }
  } catch {
    return emptyBook()
  }
}
