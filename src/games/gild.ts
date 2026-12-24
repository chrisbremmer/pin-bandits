/** Extra points for every golden ball that lands in the gilded cup. Cups that
 * catch fewer balls hold more gold. */
export const gildPay = [120, 200, 200, 300, 200, 200, 120]
export const goldenBalls = 5
export const goldPaid = (cups: number[], gold: number) =>
  cups.filter((cup) => cup === gold).length * (gildPay[gold] ?? 0)
