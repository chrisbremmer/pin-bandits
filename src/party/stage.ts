// A second cabinet that acts out somebody else's action log. It runs the same
// rules and draws the same paths, and never touches the player's own game.
import { createBoard } from '../board'
import * as rules from '../rules'
import { advance, start, titles, type Action, type Game } from '../rules'
import { room, reveal, skipRoom } from '../rooms'

export interface Feed {
  seed: number
  actions: Action[]
}
interface Options {
  reduced(): boolean
  /** `points` is the running total on this stage. */
  caption(text: string, points: number, state: 'play' | 'wait' | 'done' | 'lost'): void
}
type Board = Awaited<ReturnType<typeof createBoard>>

// The rules layer owns these once the 2.0 finale lands. Until then, match it.
const extra = rules as unknown as {
  physical?: (g: Game) => boolean
  volleyLanes?: (phase: Game['phase'], wide: boolean) => number[]
}
const physical = (g: Game) =>
  extra.physical?.(g) ?? ['setup', 'doors', 'quiet', 'getaway', 'gold'].includes(g.phase)
const onBoard = (g: Game) => physical(g) || g.phase === 'doors'
const volley = (g: Game) => g.phase === 'getaway' || g.phase === 'gold'

export function describe(before: Game, a: Action, after: Game): string {
  const gained = after.setup + after.bonus - before.setup - before.bonus
  const won = gained ? ' · +' + gained : ''
  switch (a.type) {
    case 'drop': {
      const nudge = a.nudge ? ' · nudged ' + (a.nudge < 0 ? 'left' : 'right') : ''
      return (
        (before.phase === 'quiet' ? 'Quiet shot' : 'Drop ' + (before.step + 1)) +
        ' · chute ' +
        (a.lane + 1) +
        nudge +
        won
      )
    }
    case 'choose':
      return 'Picks ' + titles[a.mode]
    case 'quiet':
      return 'Goes for the Quiet Crack'
    case 'chase':
      return 'Hits the road'
    case 'volley':
      return (before.phase === 'gold' ? 'Golden volley' : a.wide ? 'Wide volley' : 'Tight volley') + won
    default:
      return a.type.charAt(0).toUpperCase() + a.type.slice(1) + won
  }
}

export function createStage({ reduced, caption }: Options) {
  const el = document.createElement('div')
  el.className = 'pp-stage'
  el.innerHTML = '<div class="pp-face"><div class="pp-board"></div><div class="pp-bonus" hidden></div></div>'
  // Watching is hands off. The chutes and bonus buttons belong to the player.
  el.inert = true
  const boardHost = el.querySelector<HTMLElement>('.pp-board')!
  const roomHost = el.querySelector<HTMLElement>('.pp-bonus')!
  let board: Promise<Board> | undefined
  let live: Board | undefined
  let run = 0
  let release: (() => void) | undefined
  let news: (() => void) | undefined

  function pause(ms: number) {
    return new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer)
        release = undefined
        resolve()
      }
      const timer = setTimeout(done, ms)
      release = done
    })
  }
  function skip() {
    release?.()
    live?.skip()
    ;(skipRoom as (host?: HTMLElement) => void)(roomHost)
  }
  function show(g: Game, a?: Action) {
    const flat = onBoard(g) || g.phase === 'done'
    boardHost.hidden = !flat
    roomHost.hidden = flat
    if (!flat) {
      room(roomHost, g, () => {})
      return
    }
    roomHost.replaceChildren()
    const wide = a?.type === 'volley' ? a.wide : true
    live!.show({
      seed: g.seed,
      step: Math.min(g.step, 8),
      lanes: volley(g)
        ? (extra.volleyLanes?.(g.phase, wide) ?? (wide ? [0, 2, 4] : [1, 2, 3]))
        : a?.type === 'drop'
          ? [a.lane]
          : [],
      rail: a && 'rail' in a ? a.rail : 1,
      tags: g.tags,
      hits: g.hits,
      gold: g.phase === 'gold' ? (a?.type === 'volley' ? (a.gold ?? g.gold) : g.gold) : -1,
      theme: g.phase === 'done' || g.phase === 'doors' ? 'setup' : g.phase,
      reduced: reduced(),
    })
  }
  async function act(g: Game, a: Action, fast: boolean, current: () => boolean): Promise<Game> {
    const after = advance(g, a)
    const score = g.setup + g.bonus
    if (after.paths.length) {
      show(g, a)
      caption(describe(g, a, g), score, 'play')
      await pause(fast ? 60 : 480)
      if (!current()) return after
      const play = live!.play as (
        paths: Game['paths'],
        hit: (id: number) => void,
        options?: { onFX?: (fx: { kind: string }) => void },
      ) => Promise<unknown>
      const hurry = fast ? setTimeout(() => live!.skip(), 420) : 0
      await play(after.paths, () => {}, {
        onFX: (fx) => el.dispatchEvent(new CustomEvent('pb-sound', { detail: fx.kind, bubbles: true })),
      })
      clearTimeout(hurry)
    } else if (!onBoard(g) && g.phase !== 'done') {
      caption(describe(g, a, g), score, 'play')
      const hurry = fast ? setTimeout(() => (skipRoom as (host?: HTMLElement) => void)(roomHost), 420) : 0
      await reveal(roomHost, g, after, reduced())
      clearTimeout(hurry)
    }
    if (!current()) return after
    caption(describe(g, a, after), after.setup + after.bonus, 'play')
    await pause(fast ? 80 : after.phase === g.phase ? 520 : 950)
    return after
  }

  return {
    el,
    skip,
    /** New moves may be waiting in the feed. */
    poke() {
      news?.()
    },
    stop() {
      run++
      news?.()
      skip()
    },
    /** Follows a feed until it finishes, disappears or another follow starts.
     * `live` jumps to the latest move first, otherwise it plays from the top. */
    async follow(feed: () => Feed | undefined, live_: boolean) {
      const id = ++run
      news?.()
      skip()
      const current = () => id === run && el.isConnected
      const first = feed()
      if (!first) return
      try {
        live = await (board ??= createBoard(boardHost, () => {}))
        if (!current()) return
        let g = start(first.seed)
        // Already missed: settle all but the latest move without acting it out.
        const missed = live_ ? Math.max(0, first.actions.length - 1) : 0
        for (const a of first.actions.slice(0, missed)) g = advance(g, a)
        show(g)
        while (current()) {
          const now = feed()
          if (!now || now.seed !== first.seed) return
          const next = now.actions[g.actions.length]
          if (next) {
            g = await act(g, next, live_ && now.actions.length - g.actions.length > 2, current)
            if (!current()) return
            show(g)
          } else if (g.phase === 'done') {
            caption('Finished', g.setup + g.bonus, 'done')
            return
          } else {
            caption(
              g.phase === 'setup'
                ? 'Lining up drop ' + (g.step + 1)
                : g.phase === 'doors'
                  ? 'Choosing a bonus'
                  : 'Planning the next move',
              g.setup + g.bonus,
              'wait',
            )
            await new Promise<void>((resolve) => (news = resolve))
            news = undefined
          }
        }
      } catch (e) {
        console.error(e)
        if (id === run) caption('This run cannot be shown here.', 0, 'lost')
      }
    },
  }
}
export type Stage = ReturnType<typeof createStage>
