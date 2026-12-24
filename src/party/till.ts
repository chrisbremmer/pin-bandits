// Remembers which antes this tab has already paid and collected, so the bank
// hears about each match once however often the room is polled or reloaded.
import type { View } from './api'

export interface Teller {
  ante?(match: string, amount: number): void
  collect?(match: string, amount: number): void
}
export interface Settled {
  match: string
  ante: number
  payout: number
  /** The match ended without a result and everybody got their ante back. */
  refund: boolean
}
interface Store {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}
const key = 'pb-party-antes'

export function createTill(teller: () => Teller | undefined, store: () => Store) {
  /** Antes still riding on a match, then matches that are closed for good. */
  let paid: Record<string, number> = {}
  let closed: string[] = []
  try {
    const saved = JSON.parse(store().getItem(key) ?? 'null')
    for (const [match, amount] of Object.entries(saved?.paid ?? {}))
      if (Number.isSafeInteger(amount)) paid[match] = amount as number
    if (Array.isArray(saved?.closed)) closed = saved.closed.filter((m: unknown) => typeof m === 'string')
  } catch {
    /* The bank ignores repeats too. */
  }
  function save() {
    try {
      store().setItem(key, JSON.stringify({ paid, closed }))
    } catch {
      /* private mode */
    }
  }
  function pay(match: string, amount: number) {
    if (match in paid || closed.includes(match)) return
    paid = { ...paid, [match]: amount }
    save()
    teller()?.ante?.(match, amount)
  }
  function collect(match: string, amount: number) {
    if (!(match in paid)) return false
    const { [match]: _, ...rest } = paid
    paid = rest
    closed = [...closed, match].slice(-50)
    save()
    teller()?.collect?.(match, amount)
    return true
  }
  /** Returns the results that were news to this tab. */
  function settle(list: Settled[]) {
    return list.filter((s) => {
      pay(s.match, s.ante)
      return collect(s.match, s.payout)
    })
  }
  return {
    settle,
    /** Brings the bank up to date with the room. */
    sight(v: View) {
      const me = v.members.find((m) => m.id === v.id)
      if (v.purse?.open && me?.anted) pay(v.purse.match, v.purse.ante)
      return settle(v.settled)
    },
    /** The room is gone. Hands back whatever was riding, or gives it up. */
    close(refund: boolean) {
      let back = 0
      for (const [match, amount] of Object.entries(paid))
        if (collect(match, refund ? amount : 0) && refund) back += amount
      return back
    },
  }
}
