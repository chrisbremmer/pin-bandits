// The end of a vault, before a card comes over it: how long the table stays in sight, what it
// is headed and whether anything gold flies. The rules alone, to be tried without a page.

/** The phases that a card covers the table in: after the last ball, and after a room. */
export const covered = (phase: string) => phase === 'doors' || phase === 'done'

/** How long the name of whoever has just been paid stands on the table, in milliseconds. Under
 * a card that is about to come, long enough to look from the ball to the sum and to the name. */
export const stands = (phase: string, calm: boolean) =>
  covered(phase) ? (calm ? 1500 : 2500) : calm ? 1000 : 1500

/** Coins fly for a ball that pays. The one that ends its vault short of the sum throws none,
 * whatever it paid, and neither does the throw after it. */
export const golden = (short: boolean, phase: string) => !(short && covered(phase))

/** What stands over a vault at its doors, by what it is short of and how many of the doors can
 * make that. It is called open once its sum is made, and not before. */
export const headed = (short: number, ways: number) =>
  short > 0 ? (['Out of reach', 'One way out'][ways] ?? 'Two ways out') : 'Vault open'
