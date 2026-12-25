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
  /** The results dialog for the finished heist. Its buttons carry
   * data-cmd="frame:<name>". The cabinet may ask for it more than once. */
  results(g: Game): string
  /** What each of those buttons does, by name. */
  on: Record<string, () => void>
  /** Inputs already made in this heist. The cabinet plays them back first. */
  actions?: Action[]
  /** Told of the heist as each input is made, as a nudge is made and once
   * the input has settled, so a frame can keep a record of its own. */
  moved?(g: Game): void
  /** The plate over the heist, in place of the twist's own. */
  plate?(g: Game): string
  /** A line over the doors, where a staked heist offers to double. */
  door?(g: Game): string
  /** The finished heist fell short of what its frame asked. The cabinet then
   * keeps its last award plain: no win sound, no banner and no cheer. */
  missed?(g: Game): boolean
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
