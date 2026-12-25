// The league in demo mode, so one person on one computer can live in a crew and
// through several nights. It wraps the league from outside: createLeague knows
// nothing of it, and a server without --demo has none of this.
//
//   npm run today
//
// A crew of stand-ins, flagged in every view, has played the last six nights. On
// the first evening one of them has looked at balls 3 and 4, so whoever is new
// sees balls 1 and 2, the order anybody expects. Once a real player has looked,
// the others come in over three or four minutes, one of them down that player's
// chalk. `evening` brings them all at once, and `tomorrow` turns the night. No
// timer runs: what is due by the league's clock happens when somebody next asks
// something, at the time it was due.
import table from '../worker/shots.json' with { type: 'json' }
import { cast, comers, crack, home, look } from '../scripts/cast.ts'
import { version } from '../src/challenge.ts'
import { pictures } from '../src/lock.ts'
import { dice } from '../src/moves.ts'
import { lockOf, measure } from '../src/odds.ts'
import { supply } from '../src/shot.ts'
import { reader } from '../worker/shots.ts'
import { vault } from './league.mjs'

const minute = 60 * 1000
const dayLong = 24 * 60 * minute
const dayName = (n) => new Date(n * dayLong).toISOString().slice(0, 10)
/** A player's night turns at their own midnight, and here that is this computer's. */
const localDay = (time) => {
  const d = new Date(time)
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / dayLong
}
/** An hour of night `n` on this computer's clock. */
const oClock = (n, hour) => {
  const d = new Date(n * dayLong)
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, hour * 60).getTime()
}

/** How many have looked before a real player gets there, night by night, so that
 * player is sometimes the first and sometimes sees the other half. */
const early = [1, 1, 0, 3, 2]
/** When the others come in after that player's look: the first and the last of them. */
const arrivals = [0.5 * minute, 3.6 * minute]
const nights = 10
const lines = new Set(pictures.slice(0, 6).map((p) => String(p.want)))

/** A secret whose first night is an easy one to start on, three in a line and no
 * second house rule, and whose ten nights are ten different pictures on ten different
 * boards. The second night has a second rule, and on that one or the next ball 1 is
 * everybody's own: whoever plays only a few should meet both. */
export function goodSecret(first) {
  const ruled = ({ rules }) => !!rules.own || rules.nudges !== undefined || rules.rail !== undefined
  for (let k = 0; ; k++) {
    const secret = 'demo ' + k
    const list = Array.from({ length: nights }, (_, i) => vault(secret, first + i))
    if (ruled(list[0]) || !ruled(list[1]) || !lines.has(String(list[0].rules.job.want))) continue
    if (!list[1].rules.own && !list[2].rules.own) continue
    if (new Set(list.map((v) => v.seed % 30)).size < nights) continue
    if (new Set(list.map((v) => String(v.rules.job.want))).size < nights) continue
    const [half] = measure(lockOf(list[0].seed, list[0].rules), 'casual', dice(k), 60)
    if (half.open > 0.62) return secret
  }
}

/** What the party server needs: `record` for createLeague, `wrap` for the league it
 * makes, and `ahead`, which is how far the clock has been moved on. `file` is a store
 * of its own, never the real league's. */
export function demo(file, { clock = Date.now, fresh = false } = {}) {
  // Skipping a night deals the next one there and then, so shots are looked up.
  supply(reader(table.shots))
  const kept = file.load()
  // LEAGUE_DATA may name a real league by mistake. Never play over, or empty, one of those.
  if (kept && !kept.demo) throw new Error('That league file is not a demo. Name another in LEAGUE_DATA.')
  // One from another form of the daily is of no more use.
  const saved = fresh || kept?.demo !== 4 ? undefined : kept
  // Nights and hours skipped, the first night, the nights the stand-ins are done
  // with, and when a real player first looked on each.
  const state = {
    demo: 4,
    skipped: 0,
    later: 0,
    first: localDay(clock()),
    over: {},
    came: {},
    ...saved,
  }
  const keep = () => file.save(state)
  let pinned
  const ahead = () => state.skipped * dayLong + state.later
  const now = () => pinned ?? clock() + ahead()
  /** Does something at a time of its own, in whole milliseconds like any other. */
  function at(time, act) {
    pinned = Math.round(time)
    try {
      act()
    } finally {
      pinned = undefined
    }
  }

  function wrap(league) {
    const ask = (op, body) => league({ version, op, ...body })
    const crowd = cast.map((who, seat) => ({ ...who, ...league.standin(who.name), seat }))
    const founder = { token: crowd[0].token }
    const { code } = ask('me', founder).crews[0] ?? ask('crew', { ...founder, name: home })
    for (const { token } of crowd) ask('join', { token, code })
    const standins = new Set(crowd.map((who) => who.token))

    /** Everybody's part in a night, in order: what happens before a real player looks,
     * and what comes after. */
    function parts(n) {
      const here = comers(crowd, n)
      // Somebody is always still to come, or an evening would bring nothing new.
      const many = n < state.first ? 0 : early[(n - state.first) % early.length]
      const there = here.slice(0, Math.min(many, here.length - 1))
      const looks = here.map((who) => () => look(ask, who, dayName(n)))
      // Whoever is hasty has gone in with the look.
      const cracks = here.filter((who) => who.way !== 'Hasty').map((who) => () => crack(ask, who, dayName(n)))
      const before = looks.splice(0, there.length)
      // Three more have looked before anybody else goes in. Then they come as they like.
      const rest = looks.splice(0, 3)
      while (cracks.length || looks.length) rest.push(...cracks.splice(0, 1), ...looks.splice(0, 1))
      return { there, before, rest }
    }
    /** Plays what is left of a night between two times. */
    function finish(n, from, to) {
      const { before, rest } = parts(n)
      const all = [...before, ...rest]
      for (const [i, act] of all.entries()) at(from + ((to - from) * (i + 1)) / (all.length + 1), act)
      state.over[dayName(n)] = true
      keep()
    }
    /** Whatever is due by now. */
    function visit() {
      const time = now()
      const n = localDay(time)
      for (let past = n - 6; past < n; past++)
        if (!state.over[dayName(past)]) finish(past, oClock(past, 9), oClock(past, 22))
      const day = dayName(n)
      if (state.over[day]) return
      const { there, before, rest } = parts(n)
      if (n === state.first) for (const who of there) league.seat(who.id, day, 2)
      const morning = oClock(n, 0)
      for (const [i, act] of before.entries())
        at(morning + ((time - morning) * (i + 1)) / (before.length + 1), act)
      const came = state.came[day]
      if (came === undefined) return
      const [first, last] = arrivals
      for (const [i, act] of rest.entries()) {
        const due = came + first + ((last - first) * i) / (rest.length - 1)
        if (time >= due) at(due, act)
      }
    }
    function evening() {
      const time = now()
      const n = localDay(time)
      // Half past seven, or a while from now if it is that late already. The evening they
      // come in leaves time to play it: late at night the clock stays where it is.
      const last = state.over[dayName(n)] ? oClock(n, 24) - minute : Math.max(time, oClock(n, 22.5))
      const to = Math.min(Math.max(oClock(n, 19.5), time + 90 * minute), last)
      finish(n, time, to)
      state.later += to - time
      keep()
    }
    function tomorrow() {
      const n = localDay(now())
      if (!state.over[dayName(n)]) finish(n, now(), oClock(n, 24) - minute)
      state.later = 0
      do state.skipped++
      while (localDay(now()) <= n)
      keep()
      visit()
    }
    visit()

    return Object.assign((data) => {
      if (data?.op === 'evening' || data?.op === 'tomorrow') {
        // Only a player may turn the clock, so the league looks at the token first.
        league({ version: data.version, op: 'me', token: data.token })
        if (data.op === 'evening') evening()
        else tomorrow()
        return { day: dayName(localDay(now())) }
      }
      visit()
      const answer = league(data)
      if (data.op === 'play' && answer.kind === 'look' && !answer.playing && !standins.has(data.token)) {
        state.came[data.day] ??= now()
        keep()
      }
      const day = dayName(localDay(now()))
      const over = !!state.over[day]
      // Whoever has not come by the end of the evening has the night off.
      if (over && data.op === 'glass' && data.day === day) {
        delete answer.next
        delete answer.odds.friends
      }
      if (data.op !== 'hello') return answer
      return { ...answer, demo: { now: now(), over, crew: { code, name: home } } }
    }, league)
  }
  return {
    record: {
      now,
      load: () => state.league,
      save(league) {
        state.league = league
        keep()
      },
      ...(state.league ? {} : { secret: goodSecret(state.first) }),
    },
    wrap,
    ahead,
  }
}
