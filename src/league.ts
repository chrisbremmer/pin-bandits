// The league as a page sees it: who this browser is, what each operation
// takes and what it answers. No screen lives here. The server side, and the
// reasons behind the two runs of a day, are in server/league.mjs.
import { version } from './challenge'
import { Fault } from './party/api'
import type { Action, Twist } from './rules'

/** `absent` means nothing here speaks the league protocol, `offline` that it
 * did not answer this time, `aborted` that the caller gave up. Every other
 * code and message comes from the server, worded for a player: `token` (the
 * league does not know this browser), `name`, `crew`, `day`, `full`, `sealed`,
 * `illegal`, `counted` (that run is in already), `diverged` (the league has the
 * run going another way, so ask `daily` for it), `version`, `busy`, `closed`
 * (this server keeps no league), `invalid` and `server` (it tripped over
 * itself, and may not the next time). */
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
/** One day's vault. `start(seed, undefined, rules)` is the run that counts, and the
 * rules carry tonight's lock. */
export interface Board {
  day: string
  seed: number
  rules: Twist
  /** The day is over everywhere, so a run on it is a late one and nobody's but the player's. */
  over?: true
}
/** The half of a vault somebody looks at, by its first ball: 0 for balls 1 and 2,
 * 2 for balls 3 and 4. On a night when ball 1 is everybody's own it is 1 or 2, and ball 3
 * is in both. A look is `start(seed, undefined, { ...rules, look: from })`. */
export type From = 0 | 1 | 2
/** `look` until this player's two free balls are in, then `glass` until their run
 * is. What is open to them goes by it. */
export type Stage = 'look' | 'glass' | 'done'
/** The two runs of a day. The first counts for nothing, and there is one of each. */
export type Kind = 'look' | 'crack'
/** Another player as a crew sees them. */
export interface Face {
  id: number
  /** With a number behind it, as in Quiet Moth (2), for the second of two crewmates
   * who go by one name. */
  name: string
  /** Played by this computer so one person can see a living crew. */
  standin?: true
  /** Left the crew. What they played while they were in it stays. */
  gone?: true
}
/** What Mabel phoned in: how many lines for each ball. `works` where she looked them up:
 * one of her two on each ball is on a way that opens this lock. */
export interface Rung {
  lines: number[]
  works?: true
}
/** What a run came to. `ball` is the ball that opened the lock, or 0 where it held. */
export interface Result {
  ball: number
  /** Whose chalk each ball went down: a player's id, 0 for Mabel's, null where
   * nobody had been. */
  by: (number | null)[]
  /** What there was to go by when they went in. */
  on: { friends: number; mabel: boolean }
  /** The fewest balls that chalk could open the lock in for certain, or 0 where it
   * could not. Missing on a run from before the league took it down. */
  sure?: number
  /** How often somebody without a plan opens it with that chalk. */
  chance?: number
}
export interface Daily extends Board {
  stage: Stage
  from: From
  /** Friends who have looked at each of the two halves. */
  seen: [number, number]
  /** The same friends by name, first come first. Without a name of one's own it takes an
   * invitation to hear them.
   * `found` is what each was the first to light, once I may read the chalk. */
  looks: (Face & { from: From; at: number; found?: number[] })[]
  /** What my look could still do for them, before I have looked: light a symbol that
   * nobody has, or find a way to light them all for certain, or a shorter one than there
   * is. Empty when it is all found, and missing when nobody has been. */
  job?: { missing?: number[]; way?: 'any' | 'shorter' }
  /** My two balls, once I have looked. */
  look?: Action[]
  /** The wanted symbols I lit and nobody who had been before me did. */
  found?: number[]
  /** When I looked. */
  at?: number
  /** Missing where Mabel has not rung. She does it right after my look, or not at all. */
  mabel?: Rung
  /** My run, once the lock has opened or held. */
  crack?: Result & { late?: true; actions: Action[] }
  /** The run that opened it after all, on a later day than the one it held on. */
  paid?: Result & { actions: Action[] }
  /** The fewest balls that open it, down whatever chutes, once my run is in. */
  best?: number
  /** How many of the people on the payroll I have paid, once my run is in. */
  payroll?: number
  /** What tomorrow brings, once my run is in: where, and the picture. */
  next?: { place: number; blurb: string }
  /** The run I am in the middle of. Carry on from here. The last ball of it may still
   * be in the air, and `again` means that it goes back for a vault that held. */
  playing?: { kind: Kind; actions: Action[]; air?: true; again?: true }
  /** The crew behind an invitation, for somebody who has not signed yet. */
  crew?: Crew
}
/** A run as far as the league has it. `playing` goes when the run is over. */
export interface Taken {
  kind: Kind
  from: From
  playing?: Action[]
  ball?: number
}
export interface Throw {
  lane: number
  rail: number
  nudge: number
}
/** One line of chalk: a shot somebody threw on `ball`, and the wanted symbols it lights. */
export interface Chalk extends Face, Throw {
  ball: number
  lit: number[]
  you?: true
  /** Whoever threw the very same shot after them. */
  also?: (Face & { you?: true })[]
  /** In the openings: nobody had chalked it before. */
  own?: true
}
/** What the glass is typically like once this many more friends have looked: how often the
 * lock opens for whoever only presses Drop, and how often a shorter certain way has turned
 * up. */
export interface Later {
  friends: number
  open: number
  shorter: number
}
/** What the chalk is good for. `now` is how often this lock opens for somebody who
 * only presses Drop, and `sure` the fewest balls the chalk can open it in for certain,
 * or 0. */
export interface Odds {
  now: number
  sure: number
  /** With one more friend in, and with three, or with as many as can still come today.
   * Missing when nobody can. */
  friends?: Later[]
}
export interface Glass {
  day: string
  from: From
  /** Ball by ball: mine, my friends' in the order they came, then Mabel's. During a
   * run it is the glass as it was at the first ball. */
  lines: Chalk[]
  mabel?: Rung
  /** How many friends have looked. */
  friends: number
  /** The half that whoever looks round next will be given, where that is settled. */
  next?: From
  odds: Odds
}
/** How a vault was opened, for whoever has opened it themselves. */
export interface Openings {
  day: string
  /** Me first, then my friends in the order they came, with the ball it opened on, or 0
   * where it held. */
  runs: (Face & { you?: true; ball: number })[]
  /** What those runs threw, each shot once. */
  lines: Chalk[]
}
/** Runs in a list. Sealed, they say only whether there is one. `late` is one that does not
 * count: the night was over for whoever played it, and what came of it is theirs. */
type Rows<Row> =
  | { sealed: true; rows: (Row & { cracked: boolean })[] }
  | { sealed: false; rows: (Row & (Result | { ball: null; late?: true }))[] }
export interface Member extends Face {
  you: boolean
}
/** The members in the order they joined, then whoever left. A day is sealed while
 * it can still be played and the asker's own run is not in. */
export type Table = { day: string; crew: Crew } & Rows<Member & { looked: boolean }>
export interface Week {
  crew?: Crew
  /** Monday to Sunday. */
  days: ({ day: string } & Rows<{ id: number }>)[]
  /** What the first four nights each of them played came to: the locks opened, and
   * the balls it took. Nights still sealed are left out. */
  members: Sum[]
  /** The same for the week before, without whoever did not play in it. */
  last: Sum[]
  /** What friends made of the night before, first come first, for whoever had their go at
   * it on the night. */
  eve?: { day: string; runs: (Face & Result)[] }
  /** Everybody this player has paid, by their place on the payroll, in that order. */
  paid?: number[]
  /** The nights before this one that can still be played, newest first. `paid` is the
   * ball that opened one after it had held. */
  back: (Board & { stage: Stage; ball?: number; late?: true; paid?: number })[]
}
export interface Sum extends Member {
  played: number
  opened: number
  balls: number
  /** How many of those nights their chalk alone was good for: what somebody without a plan
   * would have opened with it, on average. */
  chance?: number
}

/** Said by a server started with --demo, and by no other: its clock, which may
 * run days ahead, and a crew of stand-ins to join. See server/demo.mjs. */
export interface Demo {
  now: number
  /** Tonight's stand-ins have all been, so there is no evening left to skip to. */
  over: boolean
  crew: Crew
}

type Key = { token: string }
type Day = Key & { day: string }
/** What each operation takes, and what it answers. */
export interface Calls {
  hello: [object, { version: string; day: string; demo?: Demo }]
  enroll: [{ name: string }, Identity]
  me: [Key, Face & { crews: Joined[] }]
  crew: [Key & { name: string }, Crew]
  join: [Key & { code: string }, Joined]
  leave: [Key & { crew: string }, { left: true }]
  /** Without a token it is the front page for anybody, and `crew` an invitation. */
  daily: [{ token?: string; day: string; crew?: string }, Daily]
  /** A run as it goes: all its balls so far, sent as each one leaves its chute, with
   * `air`, and again when it has landed. The league keeps it from its first ball,
   * gives it back in `daily` and takes no other start. No balls at all begins a
   * look, and says which half it is. One that was thrown before its player had a name
   * says so itself, with `from`, or it was balls 1 and 2. */
  play: [Day & { kind: Kind; from?: From; late?: true; air?: true; actions: Action[] }, Taken]
  /** `late` is a page with an old paper that goes back for a vault that held. The shots
   * that opened it are chalk then. */
  glass: [Day & { late?: true }, Glass]
  openings: [Day, Openings]
  /** Has Mabel ring now, if she has anything to bring. */
  ring: [Day, { mabel: Rung | null }]
  table: [Day & { crew: string }, Table]
  week: [Day & { crew?: string }, Week]
  /** Demo servers only: everybody else comes in, or the clock turns by a day. */
  evening: [Key, { day: string }]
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
  glass: 'odds',
  openings: 'runs',
  ring: 'mabel',
  table: 'rows',
  week: 'back',
  evening: 'day',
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
