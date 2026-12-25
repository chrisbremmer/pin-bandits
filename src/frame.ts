// A frame is a heist played outside the bank: no buy-in, no payout, and nothing
// written to the bank, the wardrobe or the board's own ledger. Whoever supplies
// one owns its results screen. The Lab is the first; a daily heist or a job of
// several heists can hand the cabinet a frame in the same way.
import type { Game, Physics } from './rules'
import type { Twist } from './games/twist'

export interface Frame {
  seed: number
  twist?: Twist
  /** Chalk each chute's first bounces on the board. Drawing only. */
  aim?: boolean
  /** Physics for the whole heist. Left out, the printed ones. */
  physics?: Physics
  /** A few words for the scorebox, where a staked heist shows what it pays. */
  label: string
  /** A line for the tracker during setup, in place of the usual goal. */
  hint?: string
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
  /** Put a frame's heist on the table. A heist in progress waits, as it does for practice. */
  play(frame: Frame): void
  /** Back to the ordinary game, where it was left. */
  home(): void
}
