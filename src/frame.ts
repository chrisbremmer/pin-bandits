// A frame is a heist played outside the bank: no buy-in, no payout, and nothing
// written to the bank, the wardrobe or the board's own ledger. Whoever supplies
// one owns its results screen. The Lab is the first; a daily heist or a job of
// several heists can hand the cabinet a frame in the same way.
import type { Action, Game, Mode, Physics } from './rules'
import type { Twist } from './games/twist'
import type { Asks } from './slips'

export interface Frame {
  seed: number
  twist?: Twist
  /** Show each chute's first bounces on the board. Drawing only. */
  readonly aimLine?: boolean
  /** Physics for the whole heist. Left out, the printed ones. */
  physics?: Physics
  /** A few words for the scorebox, where a staked heist shows what it pays. */
  label: string
  /** A line for the tracker during setup, in place of the usual goal. */
  hint?: string
  /** Told every input as it is made, and a nudge as it lands. Whoever wants the
   * heist to survive a refresh keeps them and hands them to `play` again. */
  log?(actions: Action[]): void
  /** The word on the way out, wherever the cabinet shows one. It runs `on.exit`,
   * and the heist waits as its supplier kept it. */
  exit?: string
  /** A few lines to go with the doors. */
  doors?(g: Game): string
  /** The results dialog for the finished heist. Its buttons carry
   * data-cmd="frame:<name>". The cabinet may ask for it more than once. */
  results(g: Game): string
  /** What each of those buttons does, by name. */
  on: Record<string, () => void>
  /** The plate over the heist, in place of the twist's own. */
  plate?(g: Game): string
  /** A line for an open door, in place of its pitch. */
  odds?(g: Game, door: Mode): string
  /** The heist is still short of what its frame asks. The cabinet then keeps its
   * awards plain: no win sound, no banner and no cheer. A frame that prints a goal
   * has to say this, or a big ball is cheered on the way to a miss. */
  short?(g: Game): boolean
  /** Told where the next ball is aimed, whenever that changes. What a kit pays
   * on such a drop is drawn on the board. */
  aimed?(g: Game, at: { lane: number; rail: number }): { kit?: Asks }
  /** A ball has landed: time to count up what the board could not show. */
  tally?(g: Game): Promise<void> | undefined
  /** Points on the pegboard, told as a ball takes them, and what gave them. */
  taken?(points: number, what: string): void
  /** Asked once an input has settled. The table waits for a moment of the frame's own. */
  moment?(): Promise<void> | undefined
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
