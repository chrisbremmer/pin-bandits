/** A token bucket per address, so one noisy client cannot starve a room. */
export function meter(burst, perSecond, clock) {
  const buckets = new Map()
  return (key) => {
    const now = clock()
    if (buckets.size > 2000)
      for (const [k, b] of buckets) if (now - b.at > (burst / perSecond) * 1000) buckets.delete(k)
    if (buckets.size > 4000) buckets.clear()
    const b = buckets.get(key) ?? { left: burst, at: now }
    b.left = Math.min(burst, b.left + ((now - b.at) / 1000) * perSecond)
    b.at = now
    buckets.set(key, b)
    if (b.left < 1) return false
    b.left--
    return true
  }
}
