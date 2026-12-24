import { version } from '../challenge'
import type { Action, Phase } from '../rules'
import type { Settled } from './till'

export interface Member {
  id: number
  name: string
  viewer: boolean
  /** Asked for a chair and gets one when the next match begins. */
  waiting: boolean
  gone: boolean
  online: boolean
  scores: (number | null)[]
  stage: 'wait' | 'setup' | 'doors' | 'bonus' | 'done'
  drop: number
  /** Agreed to the ante now on the table. Always true without one. */
  ready: boolean
  /** Has an ante in this match's pot. */
  anted: boolean
  /** Their share, once the pot is decided. */
  payout?: number
  // Absent while this member's run is sealed from us.
  phase?: Phase
  points?: number
  actions?: Action[]
}
export interface View {
  boot: string
  id: number
  host: number
  code: string
  match: number
  round: number
  rounds: number
  /** Venues for this match in playing order. */
  route: number[]
  seed: number
  done: boolean
  over: boolean
  /** Chips each racer puts in when the next match starts. */
  ante: number
  /** The pot of the match on screen. It closes when the shares are decided. */
  purse?: { match: string; ante: number; pot: number; open: boolean }
  /** Results of my own antes. */
  settled: Settled[]
  revision: number
  emotes: { seq: number; name: string; emoji: number }[]
  members: Member[]
  /** Addresses phones can open, told only to the computer running the server. */
  lan?: string[]
  token?: string
}
/** `absent` means nothing here speaks the party protocol, `offline` that it did
 * not answer this time. Every other code comes from the server. */
export class Fault extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly boot?: string,
  ) {
    super(message)
  }
}

export async function ask<T = View>(op: string, body: object = {}, abort?: AbortSignal): Promise<T> {
  if (location.protocol === 'file:') throw new Fault('No party server here.', 'absent')
  const control = new AbortController()
  const cancel = () => control.abort()
  const timer = setTimeout(cancel, 8000)
  abort?.addEventListener('abort', cancel, { once: true })
  let response: Response, text: string
  try {
    response = await fetch('/api/party', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version, op, ...body }),
      signal: control.signal,
      cache: 'no-store',
      // A hosted copy keeps its password cookie here.
      credentials: 'same-origin',
    })
    // Still on the clock. A connection can die halfway through an answer.
    text = await response.text()
  } catch {
    if (abort?.aborted) throw new Fault('Replaced by a newer request.', 'aborted')
    throw new Fault('The party server did not answer.', 'offline')
  } finally {
    clearTimeout(timer)
    abort?.removeEventListener('abort', cancel)
  }
  let data
  try {
    data = JSON.parse(text)
  } catch {
    // A static host answers with a page. A tunnel answers 502 while it restarts.
    throw response.status >= 500
      ? new Fault('The party server did not answer.', 'offline')
      : new Fault('No party server here.', 'absent')
  }
  if (typeof data?.boot === 'string' && response.ok) return data as T
  // The password changed or ran out. The page itself now asks for it, and the
  // seat and any invite are still there afterwards.
  if (response.status === 401 && data?.code === 'password') location.reload()
  if (typeof data?.code === 'string' && typeof data.error === 'string')
    throw new Fault(data.error, data.code, data.boot)
  throw new Fault('No party server here.', 'absent')
}
