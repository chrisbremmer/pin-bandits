// The line on the plate that says in words what the next ball does for the kit: what both
// marks pay when it wakes a gadget, and otherwise why none wakes and what would. It goes with
// the chute that is picked. Like src/games/hints.ts it asks the function the rules pay from, so
// nothing here promises what the ball does not get. One line on the narrowest phone: a plate that
// grew and shrank with every chute would move the board under the thumb.
import { gadget, kitPays, markPay, thumbs, type Gadget, type Heist, type Thumb } from './kit'
import { after, awake, lost } from './hints'
import { allows } from './twist'

const lanes = [0, 1, 2, 3, 4]
const n = (x: number) => x.toLocaleString('en-US')
const total = (paid: number[]) => paid.reduce((sum, more) => sum + more, 0)
const chute = (at: number[]) =>
  'chute ' +
  at
    .map((lane) => lane + 1)
    .join(', ')
    .replace(/, (?=\d$)/, ' or ')
const whole = ['', '', 'both', 'all three', 'all four']

/** Which gadgets of a kit these are. The only one there is has been named already. */
function who(kit: string[], paid: number[], alone = 'it') {
  const up = kit.filter((_, i) => paid[i])
  if (kit.length === 1) return alone
  return up.length === 1
    ? gadget(up[0])!.name
    : up.length === kit.length
      ? whole[up.length]
      : up.length + ' gadgets'
}
/** For a ball that wakes something: what, and what the marks pay for it now. */
export function raised(kit: string[], paid: number[]) {
  const name = who(kit, paid, gadget(kit[0])!.name),
    more = total(paid)
  return `<em>${name[0].toUpperCase() + name.slice(1)} awake</em>: the marks pay ${n(markPay.symbol + more)} and ${n(markPay.cup + more)} now.`
}
/** The open chutes that do the most for a kit without a nudge, as far as they wake the same. */
function best(g: Heist, rail: number) {
  const paid = lanes.map((lane) => (allows(g, lane, 0) ? kitPays(g, { lane, rail, nudge: 0 }) : [])),
    top = Math.max(...paid.map(total)),
    first = paid.findIndex((all) => total(all) === top)
  return { top, paid: paid[first], at: lanes.filter((lane) => paid[lane].join() === paid[first].join()) }
}
/** The chutes a chute gadget has on its card. */
export const chutes = (card: Gadget) => {
  const ball = (lane: number): Thumb => ({ lane, rail: 1, nudge: 0 })
  return card.family === 'chute'
    ? lanes.filter((lane) => lanes.some((from) => card.earns!(ball(lane), [ball(from)], false)))
    : []
}
/** Whether the watchman stands at the one chute a gadget is about. */
const shut = (card: Gadget, g: Heist) => {
  const own = chutes(card)
  return own.length === 1 && own[0] === g.twist?.watch
}
/** Why a gadget sleeps for the rest of a vault. */
export const out = (card: Gadget, g: Heist, name = 'It') =>
  shut(card, g)
    ? `${chute(chutes(card)).replace('c', 'C')} is shut on this deal.`
    : `${name} cannot pay on this vault${g.landed.length ? ' any more' : ''}.`
/** What a gadget is waiting for, where no chute brings it any nearer. */
function waits(card: Gadget, g: Heist) {
  const nudged = thumbs(g).some((d) => d.nudge)
  switch (card.id) {
    case 'floor-plan':
      return 'waits for the last ball. A new chute every time.'
    case 'rubber-mallet':
      return `waits for the last ball. ${nudged ? 'No more nudges now.' : 'Nudge one ball in all.'}`
    case 'metronome':
      return nudged
        ? 'asleep. Nudge the other way from your last nudge.'
        : 'nudge this ball, and the next one the other way.'
    default:
      return `asleep. ${card.text.split(':')[0]}.`
  }
}

/** What the plate says of the ball as it is set, before any nudge. */
export function band(g: Heist, set: Thumb): string {
  const kit = g.twist?.kit ?? [],
    paid = kitPays(g, set)
  if (total(paid)) return raised(kit, paid)
  const up = awake(g),
    one = kit.length === 1 ? gadget(kit[0])! : undefined,
    /** `asleep` with the name of the only gadget before it, or by itself. */
    sleeps = (when: string) => (one ? `<em>${one.name}</em>: asleep${when}` : `<em>Asleep${when}</em>`)
  if (!up.length)
    return one
      ? out(one, g, `<em>${one.name}</em>`) + (shut(one, g) ? ` <em>${one.name}</em> sleeps.` : '')
      : `Nothing in your kit can pay on this vault${g.landed.length ? ' any more' : ''}.`
  // This ball, from another chute or with a nudge, whichever does more.
  const now = best(g, set.rail),
    knocks = [-1, 1].map((nudge) => (allows(g, set.lane, nudge) ? kitPays(g, { ...set, nudge }) : [])),
    [left, right] = knocks.map(total)
  if (now.top && now.top >= Math.max(left, right))
    return `${sleeps(' here')}. ${chute(now.at).replace('c', 'C')} wakes ${who(kit, now.paid)}.`
  if (left || right) {
    const way = left === right ? 'nudge this ball' : `nudge ${left > right ? 'left' : 'right'}`
    return one
      ? `${sleeps('')} until you ${way}.`
      : `${sleeps('')} until you ${way}. That wakes ${who(kit, knocks[Number(right > left)])}.`
  }
  // Not on this ball. The next one goes by where this one is thrown from, but for a gadget
  // that does not mind the chute.
  const here = chute([set.lane]),
    then = best(after(g, set), set.rail),
    any = then.top > 0 && then.at.length === lanes.filter((lane) => allows(g, lane, 0)).length
  if (then.top && !any)
    return `${sleeps(g.landed.length ? ' this time' : ' on ball 1')}. Then ${chute(then.at)} wakes ${who(kit, then.paid)}.`
  const elsewhere =
    !any && lanes.some((lane) => allows(g, lane, 0) && best(after(g, { ...set, lane }), set.rail).top)
  if (elsewhere && one && chutes(one).includes(set.lane))
    return `You are at ${here} already. Throw this one from another first.`
  // One that reads others has nothing to say for itself.
  const speaks = (all: Gadget[]) => all.find((card) => card.earns) ?? all[0],
    gone = speaks(lost(g, set))
  if (gone) return `<em>${gone.name}</em> is lost if this one goes down ${here}.`
  if (elsewhere)
    return `After ${here} nothing wakes ${one ? `<em>${one.name}</em>` : 'your kit'}. Throw from another.`
  const next = speaks(any ? up.filter((card) => then.paid[kit.indexOf(card.id)]) : up)
  return `<em>${next.name}</em>: ${waits(next, g)}`
}
