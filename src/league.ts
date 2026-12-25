// The league as a page sees it: who this browser is, what each operation
// takes and what it answers. No screen lives here. The server side, and the
// reasons behind the three steps of a day, are in server/league.mjs.
import { version } from './challenge'
import { Fault } from './party/api'
import type { Action, Twist } from './rules'

/** `absent` means nothing here speaks the league protocol, `offline` that it
 * did not answer this time, `aborted` that the caller gave up. Every other
 * code and message comes from the server, worded for a player: `token` (the
 * league does not know this browser), `name`, `crew`, `day`, `full`, `sealed`,
 * `illegal`, `unfinished`, `counted` (that run is in already), `diverged` (the
 * league has the run going another way, so ask `daily` for it), `version`,
 * `busy`, `closed` (this server keeps no league), `invalid` and `server` (it
 * tripped over itself, and may not the next time). */
export { Fault }

/** A player. The token is the only key to them, so it stays in this browser. */
export interface Identity {
  id: number
  token: string
  name: string
}
export interface Crew {
  code: string
  name: string
}
export interface Joined extends Crew {
  size: number
}
/** One day's vault. `start(seed, undefined, rules)` is the heist everybody plays. */
export interface Board {
  seed: number
  /** An id from the twist catalogue, or null for the game as printed. */
  twist: string | null
  /** That twist's rules as they were on the day. The catalogue may have changed since. */
  rules?: Twist
}
export type Stage = 'blind' | 'intel' | 'done'
export interface Daily extends Board {
  day: string
  /** The median of a few hundred heists nobody steered on this vault. */
  par: number
  /** Three scores such heists reach about one time in two, in five and in twenty. The first is the par. */
  lines: Line[]
  /** `blind` before my first finished run, `intel` after it, `done` after my second. */
  stage: Stage
  blind?: number
  inside?: number
  /** My best practice run, once both counted runs are in. */
  best?: number
  /** When my lookouts report, in milliseconds since 1970. Present once the blind run is in. */
  lookoutsAt?: number
  /** The counted run I began with `play` and have not finished. Carry on from here. */
  playing?: Action[]
}
/** `reached` of `of` simulated heists got to this score. */
export interface Line {
  score: number
  reached: number
  of: number
}
/** The two runs that count. Every later one is practice. */
export type Counted = 'blind' | 'inside'
export interface Submitted {
  kind: Counted | 'practice'
  score: number
  par: number
}
/** A counted run under way, as far as the league has it. */
export interface Playing {
  kind: Counted
  playing: Action[]
}
export interface Member {
  id: number
  /** With a number behind it, as in Chris (2), for the second of two crewmates
   * who go by one name. No name can hold a bracket, so nobody can fake one. */
  name: string
  you: boolean
  /** Played by this computer so one person can see a living crew. */
  standin: boolean
  /** Left the crew. What they played or brought while they were in it stays on
   * the table, listed after the members. */
  gone?: true
}
/** A day is sealed while it can still be played and the asker has no blind run
 * on it. Sealed, each run says only whether it was played. Open, it is a score,
 * or null where there is no run. */
type Rows<Row> =
  | { sealed: true; rows: (Row & { blind: boolean; inside: boolean })[] }
  | { sealed: false; rows: (Row & { blind: number | null; inside: number | null })[] }
export interface Row extends Member {
  /** Times a crewmate's inside job repeated a drop this player made first. */
  scout: number
}
/** The members in the order they joined, then whoever left. `crack` is the
 * score one inside job has to reach for this crew to have cracked the vault. */
export type Table = { day: string; crew: Crew; par: number; crack: number } & Rows<Row>
export interface Route {
  id: number
  name: string
  standin?: true
  gone?: true
  /** Played before they joined. An inside job like that repeats nobody's drops, so it earns no marks. */
  brought?: true
  kind: Counted
  score: number
  /** Replays exactly on the day's board. */
  actions: Action[]
}
/** One setup shot. `shoot(seed, step, chute, rail, nudge)` shows what it does. */
export interface Shot {
  step: number
  chute: number
  rail: number
  nudge: number
}
/** Carries the board too, because `daily` stops answering when a day is over. */
export interface Intel extends Board {
  /** Every counted run in the crew, my own included, in the order the crew got to see them. */
  routes: Route[]
  /** Three shots nobody in the crew has shown, once the wait is over. */
  lookouts: { ready: false; at: number } | { ready: true; at: number; shots: Shot[] }
}
export interface Week {
  crew: Crew
  /** Seven days, oldest first. A day nobody was dealt has no par, and stays sealed. */
  days: ({ day: string; par?: number; crack?: number } & Rows<{ id: number }>)[]
  /** `take` adds up the best four blind scores of the days that are not sealed.
   * So two crewmates read the same sums, except for days still being played. */
  members: (Member & { played: number; scout: number; take: number })[]
}

/** Said by a server started with --demo, and by no other: its clock, which may
 * run days ahead, and a crew of stand-ins to join. See server/demo.mjs. */
export interface Demo {
  now: number
  crew: Crew
}

type Key = { token: string }
/** What each operation takes, and what it answers. */
export interface Calls {
  hello: [object, { version: string; day: string; demo?: Demo }]
  enroll: [{ name: string }, Identity]
  me: [Key, { id: number; name: string; standin?: true; crews: Joined[] }]
  crew: [Key & { name: string }, Crew]
  join: [Key & { code: string }, Joined]
  leave: [Key & { crew: string }, { left: true }]
  daily: [Key & { day: string }, Daily]
  // One of the two counted runs as it goes: all its inputs so far, sent after
  // each one. The league keeps the run from its first input, gives it back in
  // `daily` and takes no other start. The last input hands it in.
  play: [Key & { day: string; kind: Counted; actions: Action[] }, Playing | Submitted]
  // A finished run. The league counts a player's first two. Say which one this
  // is, and the same inputs get the same answer however late they are sent
  // again, so a lost answer costs nothing. Without `kind` that holds for half a
  // minute, and after it the same heist is spent as the next run.
  submit: [Key & { day: string; kind?: Counted; actions: Action[] }, Submitted]
  table: [Key & { day: string; crew: string }, Table]
  intel: [Key & { day: string; crew: string }, Intel]
  week: [Key & { day: string; crew: string }, Week]
  /** Demo servers only: turn the league's clock on by a day. */
  tomorrow: [Key, { day: string }]
}
/** A field that every answer to an operation has. JSON without it is somebody else's. */
const signs: { [K in keyof Calls]: keyof Calls[K][1] } = {
  hello: 'day',
  enroll: 'token',
  me: 'crews',
  crew: 'code',
  join: 'size',
  leave: 'left',
  daily: 'stage',
  play: 'kind',
  submit: 'kind',
  table: 'rows',
  intel: 'routes',
  week: 'members',
  tomorrow: 'day',
}

export async function ask<K extends keyof Calls>(
  op: K,
  body: Calls[K][0],
  abort?: AbortSignal,
): Promise<Calls[K][1]> {
  if (location.protocol === 'file:') throw new Fault('No league here.', 'absent')
  const control = new AbortController()
  const cancel = () => control.abort()
  const timer = setTimeout(cancel, 8000)
  abort?.addEventListener('abort', cancel, { once: true })
  // A caller that gave up before asking never hears the event.
  if (abort?.aborted) cancel()
  let response: Response, text: string
  try {
    response = await fetch('/api/league', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version, op, ...body }),
      signal: control.signal,
      cache: 'no-store',
      credentials: 'same-origin',
    })
    // Still on the clock. A connection can die halfway through an answer.
    text = await response.text()
  } catch {
    if (abort?.aborted) throw new Fault('Replaced by a newer request.', 'aborted')
    throw new Fault('The league did not answer.', 'offline')
  } finally {
    clearTimeout(timer)
    abort?.removeEventListener('abort', cancel)
  }
  let data
  try {
    data = JSON.parse(text)
  } catch {
    // A static host answers with a page. A tunnel answers 502 while it restarts.
    throw response.status >= 500
      ? new Fault('The league did not answer.', 'offline')
      : new Fault('No league here.', 'absent')
  }
  if (typeof data?.code === 'string' && typeof data.error === 'string') throw new Fault(data.error, data.code)
  if (response.ok && data && Object.hasOwn(data, signs[op])) return data
  throw new Fault('No league here.', 'absent')
}

// ---- Who this browser is ------------------------------------------------------
const store = 'pb-league'
// What the browser would not keep: private browsing may refuse everything, and
// storage can be full with an older player still in it. This page then goes by
// this for as long as it lives. Otherwise storage is right, whichever tab wrote it.
let unkept: string | undefined

/** The player this browser enrolled as, or undefined. */
export function identity(): Identity | undefined {
  let text: string | null | undefined = unkept
  try {
    text ??= localStorage.getItem(store)
  } catch {
    /* private mode */
  }
  try {
    const x = JSON.parse(text ?? 'null')
    if (
      Number.isSafeInteger(x?.id) &&
      typeof x.name === 'string' &&
      typeof x.token === 'string' &&
      /^[0-9a-f]{64}$/.test(x.token)
    )
      return { id: x.id, token: x.token, name: x.name }
  } catch {
    /* Damaged storage is no identity. */
  }
}
/** Keeps a player in this browser. Pass nothing to forget them, which cannot be undone:
 * the league holds no copy of a token. */
export function remember(who?: Identity) {
  const text = JSON.stringify(who ?? null)
  try {
    if (who) localStorage.setItem(store, text)
    else localStorage.removeItem(store)
    unkept = undefined
  } catch {
    unkept = text
  }
}
/** Enrols under a name and keeps the new player in this browser. */
export async function enroll(name: string): Promise<Identity> {
  const who = await ask('enroll', { name })
  remember(who)
  return who
}
/** Any other operation, asked as the player this browser holds. */
export function mine<K extends Exclude<keyof Calls, 'hello' | 'enroll'>>(
  op: K,
  body: Omit<Calls[K][0], 'token'>,
  abort?: AbortSignal,
): Promise<Calls[K][1]> {
  const who = identity()
  if (!who) return Promise.reject(new Fault('Join the league first.', 'token'))
  return ask(op, { ...body, token: who.token } as Calls[K][0], abort)
}
/** The date on this player's own calendar. Their vault changes at their midnight. */
export function today(now = new Date()) {
  const two = (n: number) => String(n).padStart(2, '0')
  return now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate())
}
