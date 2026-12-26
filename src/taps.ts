// The page changes under the thumb. The second half of a double tap must not press
// whatever has come up where the first half landed.

/** How long a control that came up under the finger takes no press, in ms. */
export const settle = 300
/** How far the second half of a double tap may stray, in px. No smaller than this, a
 * control within reach always lies under one of the points below. */
export const reach = 40
/** How far it strays when the finger means to stay where it was. */
const still = 15
export const points = [0, -reach, reach].flatMap((y) => [0, -reach, reach].map((x) => [x, y] as const))

/** The page is redrawn all the time, so a control is known by its name as well. */
export type Control = { node: unknown; name: string }
type Seen = Control | undefined
export const same = (a: Seen, b: Seen) => !!a && !!b && (a.node === b.node || a.name === b.name)
/** Pressing one thing again is always meant. Anything else has to have been there a while. */
export const early = (now: number, since: number, hit: Seen, last: Seen) =>
  !!hit && !same(hit, last) && now - since < settle

/** One press, and what has come up around it since. */
export class Press {
  private seen: { what: Seen; since: number }[]
  constructor(
    readonly x: number,
    readonly y: number,
    /** The latest tap here. A tap that is ignored moves this, and nothing else. */
    public at: number,
    readonly hit: Seen,
    around: Seen[],
  ) {
    this.seen = around.map((what) => ({ what, since: -Infinity }))
  }
  look(now: number, around: Seen[]) {
    this.seen = around.map((what, i) => {
      const old = this.seen[i]
      return { what, since: same(what, old.what) || (!what && !old.what) ? old.since : now }
    })
  }
  far(x: number, y: number) {
    return Math.max(Math.abs(x - this.x), Math.abs(y - this.y))
  }
  /** Whether a tap is the second half of a double tap, on something that was not there for the first. */
  stray(x: number, y: number, now: number, hit: Seen) {
    if (this.far(x, y) > reach) return false
    const since = this.seen.filter((s) => same(s.what, hit)).map((s) => s.since)
    // Where the pressed button left a gap, the browser hands the tap to a neighbour.
    if (this.far(x, y) < still) since.push(this.seen[0].since)
    return early(now, Math.max(-Infinity, ...since), hit, this.hit)
  }
}

function control(at: Element | null, kinds: string): Seen {
  const node = at?.closest<HTMLElement>(kinds)
  if (!node) return
  // A crew room asks "Leave for good?" on the button that said Leave.
  const name = node.dataset.cmd ?? [node.dataset.party, node.id, node.ariaLabel, node.textContent].join('|')
  return { node, name }
}
// The glass takes a nudge, so it counts as one big button.
const touched = (at: Element | null) => control(at, 'button,a,input,select,label,summary,#board')

/** Stands in front of every other handler on the page. */
export function guard() {
  let press: Press | undefined,
    frame = 0,
    stray = false,
    down = { at: 0, hit: undefined as Seen }
  const around = (x: number, y: number) =>
    points.map(([dx, dy]) => touched(document.elementFromPoint(x + dx, y + dy)))
  const look = () => press?.look(performance.now(), around(press.x, press.y))
  // Looking costs a little, so it stops once a second tap would be a new one.
  const watch = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      look()
      if (press && performance.now() - press.at < settle) watch()
    })
  }
  const swallow = (e: Event) => {
    e.stopPropagation()
    if (e.type !== 'pointerdown') e.preventDefault()
  }
  addEventListener(
    'pointerdown',
    (e) => {
      const { clientX: x, clientY: y, timeStamp: now } = e,
        hit = touched(e.target as Element)
      // A slow phone can deliver both taps before it draws anything in between.
      if (press && now - press.at < settle) look()
      const early = !!press?.stray(x, y, now, hit)
      if (e.isPrimary) {
        stray = early
        down = { at: now, hit }
      }
      if (early) {
        press!.at = now
        swallow(e)
      } else if (hit || !press || now - press.at >= settle || press.far(x, y) > reach)
        // A tap that slips onto nothing leaves the press before it standing.
        press = new Press(x, y, now, hit, around(x, y))
      watch()
    },
    true,
  )
  addEventListener(
    'click',
    (e) => {
      // Keys and scripts click without a finger.
      if (!e.detail) return
      // The finger may have come down on something else: the ball lands while it rests on
      // Skip, or the browser looks for a button near a tap that hit none.
      const hit = touched(e.target as Element)
      if (!same(hit, down.hit)) {
        look()
        stray ||= !!press?.stray(e.clientX, e.clientY, down.at, hit)
      }
      // The page answers the click, not the press, and a finger may rest in between.
      if (press) press.at = e.timeStamp
      watch()
      if (stray) swallow(e)
      stray = false
    },
    true,
  )

  // Most buttons change the page at once. On a slow phone the next frame is a while off,
  // and the wait should not grow by that.
  addEventListener('click', (e) => {
    if (e.detail) look()
  })

  // Keys press whatever has the focus. Where the page put it there, the same wait holds.
  // A key and then a finger on the same spot are two presses, not a double one.
  let last = { what: undefined as Seen, at: -Infinity },
    placed = -Infinity,
    own = false,
    ignored = false
  addEventListener('focusin', () => (placed = own ? -Infinity : performance.now()), true)
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, () => (own = false), true)
  addEventListener('pointerdown', () => (own = true), true)
  addEventListener(
    'keydown',
    (e) => {
      own = e.key === 'Tab'
      if (e.repeat || ![' ', 'Enter'].includes(e.key)) return
      const button = control(e.target as Element, 'button,a,summary')
      // With nothing in focus the space bar drops, and what was pressed last may have uncovered that.
      const what = button ?? (document.querySelector('dialog[open]') ? undefined : { node: 0, name: 'drop' })
      ignored = early(e.timeStamp, button ? placed : last.at, what, last.what)
      if (ignored) swallow(e)
      else last = { what, at: e.timeStamp }
    },
    true,
  )
  addEventListener(
    'keyup',
    (e) => {
      own = false
      if (![' ', 'Enter'].includes(e.key)) return
      // The space bar presses a button on its way up.
      if (ignored) swallow(e)
      else last.at = e.timeStamp
      ignored = false
    },
    true,
  )
}
