// The runs this browser holds until the league has all of them. A ball is thrown
// whether the wire is up or not, and no run that has a name on it is ever given up
// for another one.
import { Fault, type From, type Kind, type Taken } from '../league'
import type { Action } from '../rules'

/** A run as far as it has got here. */
export interface Run {
  /** Whose it is: the start of their key, or nothing before they have signed. */
  who: string
  day: string
  /** Its board. Another league has another one for the same day. */
  seed: number
  kind: Kind
  from: From
  /** Thrown before its player had a name, so the league has to be told which half it was. */
  thrown?: true
  /** Begun after its night was over, so it is nobody's but the player's. */
  late?: true
  /** It goes back for a vault that held. */
  again?: true
  actions: Action[]
  /** The last ball has left its chute and has not landed. */
  air?: true
  /** It is over: the ball that opened the lock, or 0. */
  ball?: number
}
/** One player has one run of each kind a night. */
export type Name = Pick<Run, 'who' | 'day' | 'kind'>

const same = (a: Name, b: Name) => a.who === b.who && a.day === b.day && a.kind === b.kind
export const find = (runs: Run[], name: Name) => runs.find((r) => same(r, name))
export const without = (runs: Run[], name: Name) => runs.filter((r) => !same(r, name))
export const put = (runs: Run[], run: Run) => [...without(runs, run), run]
/** Nothing of it is left to throw. */
export const over = (run: Run) =>
  run.kind === 'look' ? run.actions.length > 1 && !run.air : run.ball !== undefined
/** This one has got further than that one, in another tab. A go at a vault that held
 * may be followed by a fresh one, so it leads nobody once it is over. */
export const further = (run: Run, than: Run) => {
  const far = (r: Run) => 2 * r.actions.length - Number(!!r.air)
  return far(run) > far(than) && !(run.again && over(run))
}

/** What the league has another way. That one stands. */
const known = ['counted', 'diverged']
/** What it will never take, however often it is asked. */
const refused = [...known, 'day', 'illegal', 'sealed', 'invalid']
export const elsewhere = (fault?: Fault) => !!fault && known.includes(fault.code)
export const hopeless = (fault?: Fault) => !!fault && refused.includes(fault.code)

/** Hands runs in, one request at a time, each as far as it has got. */
export function courier(o: {
  /** Whatever may be handed in, as it stands now. */
  runs(): Run[]
  send(run: Run): Promise<Pick<Taken, 'playing'>>
  /** The league has all of this one, or will never take it. */
  done(run: Run, fault?: Fault): void
}) {
  const heard = new Map<string, string>()
  const name = (r: Name) => [r.who, r.day, r.kind].join('/')
  const text = (r: Run) => JSON.stringify([r.actions, !!r.air])
  const due = (r: Run) => r.actions.length > 0 && heard.get(name(r)) !== text(r)

  async function deliver() {
    const faults = new Map<string, Fault>()
    for (;;) {
      const run = o.runs().find((r) => due(r) && !faults.has(name(r)))
      if (!run) return { faults }
      try {
        const { playing } = await o.send(run)
        if (playing && playing.length > run.actions.length)
          throw new Fault('That run has moved on. Pick it up where it was.', 'diverged')
        heard.set(name(run), text(run))
        const now = find(o.runs(), run)
        if (playing || !now || !over(now) || due(now)) continue
        heard.delete(name(run))
        o.done(now)
      } catch (error) {
        if (!(error instanceof Fault)) throw error
        // Nobody there. Nobody would take the next one either.
        if (!hopeless(error)) return { faults, wire: error }
        faults.set(name(run), error)
        heard.delete(name(run))
        o.done(run, error)
      }
    }
  }
  let going: ReturnType<typeof deliver> | undefined
  const waits = (of: Name) => o.runs().some((r) => same(r, of) && due(r))
  return {
    /** Hands in all there is, and answers with what stood in the way of this one. */
    async push(of?: Name): Promise<Fault | undefined> {
      for (;;) {
        const { faults, wire } = await (going ??= deliver().finally(() => (going = undefined)))
        if (!of) return wire
        const fault = faults.get(name(of)) ?? (waits(of) ? wire : undefined)
        // A ball may have landed while the last answer was on its way.
        if (fault || !waits(of)) return fault
      }
    },
    busy: () => !!going,
    /** Something here has not been heard yet. */
    waiting: () => o.runs().some(due),
  }
}
