// The connection to one room: polling, a queue of moves that survives losing
// the network, and recovery after a refresh. Knows nothing about the page.
import type { Action, Game } from '../rules'
import { ask, Fault, type Member, type View } from './api'
import type { Settled } from './till'

interface Seat {
  code: string
  token: string
  boot: string
}
interface Log {
  seed: number
  round: number
  actions: Action[]
}
interface Events {
  /** A new picture of the room arrived, or the connection changed. */
  change(before: View | undefined): void
  emote(name: string, emoji: number): void
  ended(reason: 'removed' | 'restarted' | 'expired' | 'version'): void
  /** The server refused a move, and the run went back to its last good one. */
  refused(): void
}
const store = 'pb-party'

const canonical = (a: Action) =>
  JSON.stringify(
    Object.entries(a)
      .filter(([, v]) => v !== undefined)
      .sort(([x], [y]) => (x < y ? -1 : 1)),
  )
/** Whether `next` continues `known` without rewriting it. */
export const extendsLog = (known: Action[], next: Action[]) =>
  known.length <= next.length && known.every((a, i) => canonical(a) === canonical(next[i]))

export function createSession(events: Events) {
  let seat: Seat | undefined
  let view: View | undefined
  let log: Log | undefined
  let offline = false
  let failures = 0
  let heard = 0
  let timer = 0
  let polling: AbortController | undefined
  let line: Promise<unknown> = Promise.resolve()

  function save() {
    try {
      if (seat) sessionStorage.setItem(store, JSON.stringify({ seat, log }))
      else sessionStorage.removeItem(store)
    } catch {
      /* A blocked store only costs recovery after a refresh. */
    }
  }
  const me = (): Member | undefined => view?.members.find((m) => m.id === view!.id)
  const mine = () => {
    const member = me()
    return view?.round && member && !member.viewer ? member : undefined
  }
  const unsent = () => {
    const member = mine()
    if (!view || !member || !log || log.seed !== view.seed) return
    return log.actions.length > (member.actions?.length ?? 0) ? log : undefined
  }

  function accept(next: View) {
    if (!seat || next.code !== seat.code) return
    offline = false
    failures = 0
    if (view && next.revision < view.revision) return
    const before = view
    view = next
    seat.boot = next.boot
    const member = mine()
    if (!member) log = undefined
    else {
      const known = member.actions ?? []
      if (log?.seed !== next.seed || log.round !== next.round || !extendsLog(known, log.actions))
        log = { seed: next.seed, round: next.round, actions: known }
    }
    save()
    const spoken = next.emotes.filter((e) => e.seq > heard)
    heard = Math.max(heard, ...next.emotes.map((e) => e.seq))
    // Do not replay old reactions to someone who just arrived.
    if (before) for (const e of spoken) events.emote(e.name, e.emoji)
    events.change(before)
  }

  function drop() {
    clearTimeout(timer)
    polling?.abort()
    seat = view = log = undefined
    offline = false
    failures = heard = 0
    save()
  }
  /** Returns true when the fault ended the session. */
  function settle(e: unknown): boolean {
    if (!(e instanceof Fault) || !seat) return false
    if (e.code === 'removed' || e.code === 'expired' || e.code === 'version') {
      const restarted = e.code === 'expired' && !!e.boot && e.boot !== seat.boot
      drop()
      events.ended(restarted ? 'restarted' : (e.code as 'removed' | 'expired' | 'version'))
      return true
    }
    if (e.code === 'offline' || e.code === 'absent' || e.code === 'busy' || e.code === 'server') {
      failures++
      const news = !offline
      offline = e.code !== 'busy'
      if (news && offline) events.change(view)
    }
    return false
  }

  function pace() {
    if (failures) return Math.min(10000, 1000 * 1.6 ** failures)
    if (document.hidden) return 15000
    if (!view?.round) return 1200
    return me()?.stage === 'done' || me()?.viewer ? 900 : 1500
  }
  function schedule(delay = pace()) {
    clearTimeout(timer)
    if (seat) timer = window.setTimeout(() => void sync(), delay)
  }
  // Requests go one at a time, so answers can never arrive out of order.
  function queue<T>(work: () => Promise<T>): Promise<T> {
    const turn = line.then(work, work)
    line = turn.catch(() => {})
    return turn
  }

  let waiting: Promise<void> | undefined
  function sync(): Promise<void> {
    clearTimeout(timer)
    return (waiting ??= queue(async () => {
      waiting = undefined
      if (!seat) return
      const { code, token } = seat
      const moves = unsent()
      polling = new AbortController()
      try {
        accept(
          moves
            ? await ask('play', { code, token, ...moves }, polling.signal)
            : await ask('state', { code, token }, polling.signal),
        )
      } catch (e) {
        if (settle(e)) return
        if (!(e instanceof Fault)) console.error(e)
        const code = e instanceof Fault ? e.code : ''
        if (moves && log === moves && ['illegal', 'diverged', 'stale'].includes(code)) {
          log = { ...moves, actions: mine()?.actions ?? [] }
          save()
          if (code !== 'stale') events.refused()
        }
      } finally {
        polling = undefined
      }
      // Moves made while that request was in flight go straight out.
      schedule(unsent() && !failures ? 0 : undefined)
    }))
  }

  async function enter(op: 'create' | 'join', body: object) {
    const next = await queue(() => ask(op, body))
    drop()
    seat = { code: next.code, token: next.token!, boot: next.boot }
    accept(next)
    schedule()
    return next
  }
  function command(op: string, body: object = {}) {
    polling?.abort()
    return queue(async () => {
      if (!seat) throw new Fault('You are not in a room.', 'removed')
      const { code, token } = seat
      try {
        accept(await ask(op, { code, token, ...body }))
      } catch (e) {
        settle(e)
        throw e
      } finally {
        schedule()
      }
    })
  }
  /** Resolves to whatever our antes came to, as far as the server could say. */
  async function leave(): Promise<Settled[]> {
    if (!seat) return []
    const { code, token } = seat
    polling?.abort()
    drop()
    // Leaving always works here. The server is told if it can be reached.
    const last = await ask<{ settled?: Settled[] }>('leave', { code, token }).catch(() => undefined)
    return last?.settled ?? []
  }

  const wake = () => {
    if (!seat) return
    if (document.hidden) return schedule()
    failures = 0
    void sync()
  }
  document.addEventListener('visibilitychange', wake)
  window.addEventListener('online', wake)
  window.addEventListener('pageshow', (e) => e.persisted && wake())

  return {
    get view() {
      return view
    },
    get inside() {
      return !!seat
    },
    get offline() {
      return offline
    },
    get log() {
      return log
    },
    get unsent() {
      return !!unsent()
    },
    me,
    enter,
    command,
    leave,
    sync,
    /** Picks up a seat left by an earlier load of this tab. */
    async restore() {
      try {
        const saved = JSON.parse(sessionStorage.getItem(store) ?? 'null')
        if (typeof saved?.seat?.code !== 'string' || typeof saved.seat.token !== 'string') return false
        seat = saved.seat
        log = Array.isArray(saved.log?.actions) ? saved.log : undefined
      } catch {
        return false
      }
      await sync()
      return !!seat
    },
    /** Takes a settled game. Returns whether it belongs to the current round. */
    publish(game: Game): boolean {
      if (!view || !log || !mine() || game.practice || game.seed !== log.seed) return false
      if (!extendsLog(log.actions, game.actions)) return false
      if (game.actions.length > log.actions.length) {
        log = { ...log, actions: game.actions.slice() }
        save()
        void sync()
      }
      return true
    },
  }
}
export type Session = ReturnType<typeof createSession>
