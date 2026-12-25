// The league in demo mode, so one person on one computer can live in a crew
// and through several days. It wraps the league from outside: createLeague
// knows nothing of it, and a server without --demo has none of this.
//
//   npm run today
//
// A house crew of stand-ins, flagged in every view, has played the last six
// days and some of today. Once a real player has made a blind run, one more
// stand-in goes in, then two come back for their inside jobs, the first of
// them down one of that player's own chutes. `tomorrow` turns the league's
// clock on by a day. Nothing runs on a timer: whatever is due by the league's
// clock happens when somebody next asks something.
import { cast, home, onDuty, skills } from '../scripts/cast.ts'
import { version } from '../src/challenge.ts'
import { twistById } from '../src/games/twist.ts'
import { dice, sensible, shownBy } from '../src/moves.ts'
import { start } from '../src/rules.ts'

const dayLong = 24 * 60 * 60 * 1000
const numberOf = (day) => Date.parse(day + 'T00:00:00Z') / dayLong
const nameOf = (n) => new Date(n * dayLong).toISOString().slice(0, 10)
/** A player's day turns at their own midnight, and here that is this computer's. */
const localDay = (time) => {
  const d = new Date(time)
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / dayLong
}
const word = (step, a) => [step, a.lane, a.rail, a.nudge ?? 0].join('/')
const total = (g) => g.setup + g.bonus

/** When the latecomers turn up after the first real blind run, counted in
 * lookout waits: a blind run, then two inside jobs. */
const arrivals = [0.7, 2, 3.5]

/** What the party server needs: `record` for createLeague, and `wrap` for the
 * league it makes. `file` is a store of its own, never the real league's. */
export function demo(file, { wait = 60 * 1000, clock = Date.now, fresh = false } = {}) {
  const kept = file.load()
  // LEAGUE_DATA may name a real league by mistake. Never play over, or empty, one of those.
  if (kept && !kept.demo) throw new Error('That league file is not a demo. Name another in LEAGUE_DATA.')
  const saved = fresh ? undefined : kept
  // Days skipped, days the stand-ins are done with, and each day's first real blind run.
  const state = { demo: true, skipped: 0, over: {}, came: {}, ...saved, league: saved?.league }
  const keep = () => file.save(state)
  let pinned
  const now = () => pinned ?? clock() + state.skipped * dayLong

  function wrap(league) {
    const ask = (op, body) => league({ version, op, ...body })
    const crowd = cast.map((who, seat) => ({ ...who, ...league.standin(who.name), seat }))
    const founder = { token: crowd[0].token }
    const { code } = ask('me', founder).crews[0] ?? ask('crew', { ...founder, name: home })
    for (const { token } of crowd) ask('join', { token, code })

    const stage = (who, day) => ask('daily', { token: who.token, day }).stage
    const table = (day) => {
      const { seed, twist } = ask('daily', { ...founder, day })
      return { seed, fresh: () => start(seed, undefined, twist ? twistById(twist) : null) }
    }
    const submit = (who, day, run) => ask('submit', { token: who.token, day, actions: run.actions })
    function blind(who, day) {
      if (stage(who, day) !== 'blind') return
      const { seed, fresh } = table(day)
      submit(who, day, sensible(fresh(), skills[who.skill], dice(seed + 7919 * (who.seat + 1))))
    }
    /** `borrow` has them use a real player's drop, if one is new to the crew. */
    function inside(who, day, borrow = false) {
      if (stage(who, day) !== 'intel') return
      const { seed, fresh } = table(day)
      const { routes } = ask('intel', { token: who.token, day, crew: code })
      const run = (shown) => sensible(fresh(), skills[who.skill], dice(seed - 7919 * (who.seat + 1)), shown)
      const all = shownBy(routes)
      const plans = [run(all)]
      if (borrow) {
        const first = new Map()
        for (const r of routes)
          for (const [step, a] of r.actions.entries())
            if (a.type === 'drop' && step < all.length && !first.has(word(step, a)))
              first.set(word(step, a), { step, a, real: !r.standin })
        const borrowed = [...first.values()]
          .filter((f) => f.real)
          .map(({ step, a }) => run(all.map((list, i) => (i === step ? [a] : list))))
          // House rules can close a chute, and then the drop was not borrowed after all.
          .filter((g) => g.actions.some((a, i) => a.type === 'drop' && first.get(word(i, a))?.real))
        if (borrowed.length) plans.splice(0, 1, ...borrowed)
      }
      submit(
        who,
        day,
        plans.reduce((best, g) => (total(g) > total(best) ? g : best)),
      )
    }

    /** A day that is over, played as it would have been: from noon, minutes apart. */
    function past(n) {
      const day = nameOf(n)
      if (state.over[day]) return
      const here = crowd.filter((who) => onDuty(n, who.seat))
      pinned = n * dayLong + dayLong / 2
      try {
        for (const play of [blind, inside])
          for (const who of here) {
            pinned += 7 * 60 * 1000
            if (play === blind || who.inside !== 'never') play(who, day)
          }
      } finally {
        pinned = undefined
      }
      state.over[day] = true
      keep()
    }
    /** Whatever is due by now. The places turn over daily: three go in before
     * anybody is up, and the late ones follow the first real player. */
    function visit() {
      const n = localDay(now())
      const day = nameOf(n)
      const seats = crowd.map((_, i) => crowd[(i + n) % crowd.length])
      for (const who of seats.slice(0, 3)) blind(who, day)
      const came = state.came[day]
      if (came === undefined) return
      const late = [
        () => blind(seats[3], day),
        () => inside(seats[0], day, true),
        () => inside(seats[1], day),
      ]
      for (const [i, act] of late.entries()) if (now() >= came + arrivals[i] * wait) act()
    }
    function tomorrow() {
      const n = localDay(now())
      state.skipped++
      past(n)
      keep()
      visit()
      // Deal the vault after this one while nobody is waiting on it.
      const deal = () => league.warm() && setImmediate(deal)
      setImmediate(deal)
      return { day: nameOf(localDay(now())) }
    }

    const today = localDay(now())
    for (let n = today - 6; n < today; n++) past(n)
    visit()
    const standins = new Set(crowd.map((who) => who.token))

    return Object.assign((data) => {
      if (data?.op === 'tomorrow') {
        // Only a player may turn the clock, so the league looks at the token first.
        const { op, ...rest } = data
        league({ ...rest, op: 'me' })
        return tomorrow()
      }
      const answer = league(data)
      if (answer.kind === 'blind' && !standins.has(data.token)) {
        state.came[data.day] ??= now()
        keep()
      }
      visit()
      if (data.op === 'hello') return { ...answer, demo: { now: now(), crew: { code, name: home } } }
      // Asked again, so the news of whoever just came in is not one visit old.
      return ['table', 'intel', 'week'].includes(data.op) ? league(data) : answer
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
      lookoutWait: wait,
    },
    wrap,
  }
}
