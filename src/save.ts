import { load, stakes, today, wares, type Bank } from './bank'
import { spell, unspell } from './challenge'
import type { Action } from './rules'
import { allModes, loadWardrobe, outfits, trails, type Store } from './wardrobe'

// One player's chips, looks and running heist as a piece of text that survives a
// chat message, a mail or a note. Names, friends, party seats and antes belong to
// the device and never go in.
export interface Run {
  version: string
  seed: number
  actions: Action[]
}
export interface Save {
  /** The day it was made, as YYYY-MM-DD. */
  day: string
  bank: Bank
  wardrobe: Store
  run?: Run
}

// Letters and digits only: no chat app reads those as markup, a link or a smiley.
const digits = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'
// The shape around the body is the same in every version, so an old page can tell
// a newer save from a damaged one: mark, length of the body, checksum, body.
const mark = 'PBSAVE'
const version = 1
// The newest boards and runs only. With every look, full lists and a heist on the
// table the text stays under 1,900 characters, and a Discord message holds 2,000.
// It is enough: a known board only comes back by a rematch or a friend's link, and
// 200 boards are months of play. A run can only be counted twice right after it.
export const boards = 200
export const runs = 16
/** More inputs than any heist takes. */
const longest = 60

const missing = 'There is no Pin Bandits save in that text. Copy the whole message and try again.'
const torn = 'Part of this save is missing or changed. Copy the whole text and try again.'
const newer = 'This save is from a newer version of the game. Reload the page and try again.'

function fixed(n: number, width: number) {
  let out = ''
  for (; width > 0; width--) {
    out = digits[n % 62] + out
    n = Math.floor(n / 62)
  }
  return out
}
/** A number of any size: how many digits, then the digits. */
function num(n: number) {
  let width = 0
  for (let x = n; x > 0; x = Math.floor(x / 62)) width++
  return digits[width] + fixed(n, width)
}
const value = (s: string) => [...s].reduce((n, c) => n * 62 + digits.indexOf(c), 0)
/** CRC-32. It notices every change of a single character. */
function sum(text: string) {
  let c = -1
  for (let i = 0; i < text.length; i++) {
    c ^= text.charCodeAt(i)
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0)
  }
  return fixed(~c >>> 0, 6)
}

// Looks, outfits, trails and bonuses are written as their place in the game's own
// lists. Append to those lists only. A place past the end is from a newer game.
const flags = <T>(all: readonly T[], on: (x: T) => boolean) =>
  all.reduce((n, x, i) => n + (on(x) ? 2 ** i : 0), 0)
const place = (all: readonly { id: string }[], id: string) =>
  Math.max(
    0,
    all.findIndex((x) => x.id === id),
  )

export const longDay = (day: string) =>
  new Date(day + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** What gets copied: one line in words for whoever finds it later, then the code. */
export function pack({ bank: b, wardrobe: w, run }: Omit<Save, 'day'>, day = today()): string {
  const s = w.stats
  const date = (d: string) => num(/^\d{4}-\d\d-\d\d$/.test(d) ? Number(d.replaceAll('-', '')) : 0)
  const log = b.ride && run?.seed === b.ride.seed ? spell(run.actions) : ''
  const seen = b.seen.slice(-boards),
    counted = w.seen.filter((x) => /^[0-9a-z]+$/.test(x)).slice(-runs)
  const body = [
    num(version),
    date(day),
    ...[b.chips, b.peak, stakes.indexOf(b.stake as never), b.heists, b.won].map(num),
    ...[Math.round(b.best * 100), b.biggest, b.meter, b.crates].map(num),
    num(flags(wares, (x) => b.owned.includes(x.id))),
    num(place(wares, b.ball)),
    num(place(wares, b.finish)),
    date(b.daily.day),
    num(b.daily.rung),
    b.ride
      ? num(1 + Number(b.ride.raised)) + num(b.ride.seed) + num(stakes.indexOf(b.ride.stake as never))
      : num(0),
    num(seen.length),
    ...seen.map((x) => fixed(x, 6)),
    num(place(outfits, w.outfit)),
    num(place(trails, w.trail)),
    ...[s.heists, s.haul, s.best, s.tags, s.wins, ...s.venues].map(num),
    num(flags(allModes, (m) => s.modes.includes(m))),
    num(counted.length),
    ...counted.map((x) => digits[x.length] + x),
    log && log.length <= longest
      ? num(Number(run!.version.replace(/\D/g, ''))) +
        num(log.length) +
        [...log].map((c) => fixed(c.charCodeAt(0), 2)).join('')
      : num(0),
  ].join('')
  const size = fixed(body.length, 3)
  return `Pin Bandits save, ${b.chips.toLocaleString('en-US')} chips, ${longDay(day)}\n${mark}${size}${sum(size + body)}${body}`
}

/** The save in a piece of text, or a sentence that says why there is none. */
export function unpack(text: string): Save | string {
  // Mail wraps and quotes, chats add spaces. None of that is part of a code.
  const plain = text.replace(/[^0-9A-Za-z]/g, '')
  let why = missing
  for (let at = plain.indexOf(mark); at >= 0; at = plain.indexOf(mark, at + 1)) {
    const code = plain.slice(at + mark.length)
    const size = code.slice(0, 3),
      body = code.slice(9, 9 + value(size))
    if (body.length < value(size) || code.slice(3, 9) !== sum(size + body)) {
      why = torn
      continue
    }
    const found = parse(body)
    if (typeof found !== 'string') return found
    why = found
  }
  return why
}

function parse(body: string): Save | string {
  let at = 0
  const text = (n: number) => body.slice(at, (at += n))
  const next = () => value(text(value(text(1))))
  const many = <T>(n: number, one: () => T) => Array.from({ length: n }, one)
  const date = () => {
    const d = next()
    return d ? String(d).replace(/^(....)(..)(..)$/, '$1-$2-$3') : ''
  }
  let unknown = false
  const pick = <T>(all: readonly T[]) => {
    const i = next()
    unknown ||= i >= all.length
    return all[i]
  }
  const picks = <T>(all: readonly T[]) => {
    const n = next()
    unknown ||= n >= 2 ** all.length
    return all.filter((_, i) => Math.floor(n / 2 ** i) % 2)
  }
  if (next() !== version) return newer
  const day = date()
  const bank = {
    v: 1,
    chips: next(),
    peak: next(),
    stake: pick(stakes),
    heists: next(),
    won: next(),
    best: next() / 100,
    biggest: next(),
    meter: next(),
    crates: next(),
    owned: picks(wares).map((w) => w.id),
    ball: pick(wares)?.id,
    finish: pick(wares)?.id,
    daily: { day: date(), rung: next() },
    ride: ((bets) => (bets ? { raised: bets > 1, seed: next(), stake: pick(stakes) } : null))(next()),
    seen: many(next(), () => value(text(6))),
  }
  const wardrobe = {
    v: 1,
    outfit: pick(outfits)?.id,
    trail: pick(trails)?.id,
    stats: {
      heists: next(),
      haul: next(),
      best: next(),
      tags: next(),
      wins: next(),
      venues: many(5, next),
      modes: picks(allModes),
    },
    seen: many(next(), () => text(value(text(1)))),
  }
  const rules = next()
  const log = rules ? String.fromCharCode(...many(next(), () => value(text(2)))) : ''
  if (unknown) return newer
  let run: Run | undefined
  try {
    if (bank.ride && rules) run = { version: 'pb' + rules, seed: bank.ride.seed, actions: unspell(log) }
  } catch {
    /* Without its log the buy-in is refunded. */
  }
  // The same gate as every stored save: no impossible value gets past it.
  return { day, bank: load(JSON.stringify(bank)), wardrobe: loadWardrobe(JSON.stringify(wardrobe)), run }
}
