/** How many chips fly for a payout: a few for small change, a stream for a
 * fortune, and never more than were won. */
export const pile = (chips: number) =>
  chips >= 1 ? Math.min(24, Math.floor(chips), Math.max(3, Math.round(5 * Math.log10(chips) - 5))) : 0

export interface Hop {
  x: number
  y: number
  at: number
}
/** A tossed chip: straight across, up and over. Eased so it leaves the hand
 * slowly and drops into the plate at speed. */
export function arc(dx: number, dy: number, lift: number, steps = 10): Hop[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const at = i / steps,
      t = at ** 1.35
    return { at, x: dx * t, y: dy * t - lift * 4 * t * (1 - t) }
  })
}
/** Launch delays that always fit the same window, however many chips there are. */
export const stagger = (count: number, window: number) =>
  Array.from({ length: count }, (_, i) => (count > 1 ? (i / (count - 1)) * window : 0))
