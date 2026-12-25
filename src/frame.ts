// A frame is a heist played outside the bank: no buy-in, no payout, and nothing
// written to the bank, the wardrobe or the board's own ledger. Whoever supplies
// one owns its results screen. The Lab is the first; a daily heist or a job of
// several heists can hand the cabinet a frame in the same way.
import type { Action, Game } from './rules'
import type { Twist } from './games/twist'

export interface Frame {
  seed: number
  twist?: Twist
  /** A few words for the scorebox, where a staked heist shows what it pays. */
  label: string
  /** Told every input as it is made, and a nudge as it lands. Whoever wants the
   * heist to survive a refresh keeps them and hands them to `play` again. */
  log?(actions: Action[]): void
  /** Where to point the next setup drop, if the supplier has a view. */
  aim?(g: Game): { lane: number; rail: number } | undefined
  /** A strip over the controls while aiming, redrawn with every aim. */
  brief?(g: Game, lane: number, rail: number): string
  /** The word on a way out in the menu, in the Party button's place. It runs
   * `on.exit`, and the heist waits as its supplier kept it. */
  exit?: string
  /** A few lines to go with the doors. */
  doors?(g: Game): string
  /** The results dialog for the finished heist. Its buttons carry
   * data-cmd="frame:<name>". The cabinet may ask for it more than once. */
  results(g: Game): string
  /** What each of those buttons does, by name. */
  on: Record<string, () => void>
}

/** What the cabinet offers whoever supplies frames. */
export interface Cabinet {
  /** A random board, at the location the player has chosen. */
  seed(): number
  /** Put a frame's heist on the table. A heist in progress waits, as it does for
   * practice. Inputs already made put it back where it was; it throws on any the
   * rules refuse. */
  play(frame: Frame, actions?: Action[]): void
  /** Back to the ordinary game, where it was left. */
  home(): void
}
