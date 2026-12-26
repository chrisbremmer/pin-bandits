// Every screen that shows play chips. All of them are plain HTML strings; the
// bank decides, main.ts acts, and this file only prints what is true.
import * as bank from './bank'
import type { Bank, Receipt, Ware } from './bank'
import { ballIcon } from './balls'
import { chipIcon, crateIcon } from './crate'
import { button, icon } from './panels'
import { longDay, type Save } from './save'
import { outfits, owns } from './wardrobe'
import { chance, half, often } from './games/odds'
import { unlocked, type Game, type Mode } from './rules'
import { site } from './tricks'

const n = (x: number) => x.toLocaleString('en-US')
const coins = (x: number) => `<span class="coins">${chipIcon()}${bank.chips(x)}</span>`
const pays = (m: number) => '×' + (Number.isInteger(m) ? m : m.toFixed(2).replace(/0$/, ''))

/** The strip above the vault before the first ball. */
export function stakeStrip(b: Bank, seed: number) {
  if (!bank.playable(b, seed))
    return `<div class="stake free"><b>Free play</b><small>You know this vault. Play it for points.</small></div>`
  const stake = bank.nextStake(b),
    table = bank.tableFor(stake),
    list = bank.affordable(b),
    at = list.indexOf(stake as never)
  return `<div class="stake">${button('stake:-1', '−', 'round', `aria-label="Lower buy-in" ${at < 1 ? 'disabled' : ''}`)}
   <button type="button" class="ticket" data-cmd="bank" aria-label="Buy-in ${stake} chips. Show payouts"><b>${chipIcon()}${bank.chips(stake)}<span>buy-in</span></b><small><span>Win over ${n(bank.breakEven(table))}</span> <span>×2 at ${n(bank.doubles(table))}</span></small></button>
   ${button('stake:1', '+', 'round', `aria-label="Raise buy-in" ${at >= list.length - 1 ? 'disabled' : ''}`)}</div>`
}

/** One card for somebody who has never played. Everything else is in the guide. */
export function intro(b: Bank) {
  const table = bank.tableFor(bank.nextStake(b) || bank.bust)
  const steps = [
    [icon('Target'), 'Drop', 'Pick a chute and let the ball go. You get four drops.'],
    [
      icon('ArrowLeft') + icon('ArrowRight'),
      'Nudge',
      'When time slows, <span class="touch">tap left or right</span><span class="keyed">press <kbd>←</kbd> or <kbd>→</kbd></span> to knock the ball. It won’t always go your way.',
    ],
    [icon('Moon') + icon('Star') + icon('Zap'), 'Tag', 'Hit symbols to score and open better bonuses.'],
    [icon('Vault'), 'Cash in', 'Finish with a bonus. The ones you unlock beat Getaway.'],
  ]
  return `<h2>Crack the vault</h2>
  <ol class="intro">${steps.map(([art, name, text]) => `<li><i>${art}</i><span><b>${name}</b>${text}</span></li>`).join('')}</ol>
  <p class="target">Score over <b>${n(bank.breakEven(table))}</b> to win chips. Hit <b>${n(bank.doubles(table))}</b> to double your buy-in.</p>
  ${button('close', 'Let’s crack it', 'red')}
  ${button('save', 'Played before? Bring your save back', 'quiet')}
  <p class="aside">Play chips only. The full guide is under ${icon('CircleHelp')}</p>`
}

/** Shown with the doors: what is riding, and the one chance to double it. Doubling
 * changes what a score is worth and never how often it comes, so the words say both. */
export function doubler(b: Bank, g: Game) {
  if (!b.ride) return ''
  const { stake, raised } = b.ride,
    need = bank.winsAt(stake) - g.setup
  const best = Math.max(...unlocked(g.tags).map((door) => chance(door, site(g.seed), g.tags.length, need)))
  const line =
    need > 0
      ? `<b>${n(need)}</b> more point${need > 1 ? 's win' : ' wins'} chips.`
      : 'You are ahead. This heist cannot lose.'
  const odds =
    need > 0
      ? best
        ? ` Your best door wins ${often(best)}, doubled or not.`
        : ' No door won from here in our count.'
      : ''
  return `<div class="bet"><p>${line}</p>${
    raised
      ? `<div class="riding">${chipIcon()} Doubled. ${bank.chips(stake * 2)} riding.</div>`
      : button(
          'raise',
          `<b>Double down</b><small>${bank.canRaise(b) ? `Add ${bank.chips(stake)} chips, double the payout.${odds}` : 'Needs ' + bank.chips(stake) + ' more chips'}</small>`,
          'raise',
          bank.canRaise(b) ? '' : 'disabled',
        )
  }</div>`
}
/** How often a door wins chips or, for a heist that is ahead, doubles the buy-in.
 * With that done, or with no chips on the table, what it pays half of the time. */
export function doorOdds(ride: bank.Ride | null, g: Game, door: Mode) {
  const venue = site(g.seed),
    tags = g.tags.length
  const says = (goal: number, does: string, never: string) => {
    const p = chance(door, venue, tags, goal - g.setup)
    return p ? `${does} ${often(p)}` : never
  }
  if (ride && !bank.ahead(ride, g.setup))
    return says(bank.winsAt(ride.stake), 'Wins chips', 'Never won chips from here in our count')
  const twice = ride && bank.doubles(bank.tableFor(ride.stake))
  if (twice && g.setup < twice)
    return says(twice, 'Doubles your buy-in', 'Never doubled a buy-in from here in our count')
  return `Pays ${n(half(door, venue, tags))} or more half of the time`
}

export const headline = (r: Receipt) =>
  r.net < 0
    ? 'The house wins'
    : !r.net
      ? 'Broke even'
      : r.multiplier >= 10
        ? 'Legendary haul!'
        : r.multiplier >= bank.crateMultiplier
          ? 'Huge haul!'
          : r.multiplier >= 2
            ? 'Big haul!'
            : 'Clean getaway'

/** The money half of a receipt. A partial payout is called what it is. */
export function paid(b: Bank, r: Receipt) {
  const word = r.net > 0 ? 'win' : r.net ? 'loss' : 'even'
  const head = r.net > 0 ? '+' + bank.chips(r.net) : r.net ? '−' + bank.chips(-r.net) : 'Even'
  const pips = Array.from(
    { length: bank.heistsPerCrate },
    (_, i) => `<i class="${i < b.meter ? 'on' : ''}"></i>`,
  )
  return `<div class="paid ${word}"><b class="net">${chipIcon()}<span>${head}</span></b>
   <small>${bank.chips(r.risked)} in · ${pays(r.multiplier)}${r.raised ? ' · doubled' : ''} · ${bank.chips(r.paid)} back</small></div>
   ${b.crates ? button('crate', crateIcon() + ` Open crate${b.crates > 1 ? ' (' + b.crates + ')' : ''}`, 'loot') : `<div class="pips" aria-label="${b.meter} of ${bank.heistsPerCrate} heists to the next crate">${pips.join('')}<span>Next crate</span></div>`}`
}
export const nextHeist = (b: Bank) =>
  'Next heist' + (bank.nextStake(b) ? ` · ${bank.chips(bank.nextStake(b))}` : '')

const day = (b: Bank) => {
  const now = bank.rung(b),
    ready = bank.dailyReady(b)
  return `<h3>Daily gift</h3><ol class="week">${bank.ladder
    .map((g, i) => {
      const done = i < now
      const prize = [
        g.units ? `<b>${bank.chips(g.units * bank.unit(b))}</b>` : '',
        g.crate ? crateIcon() : '',
      ].join('')
      return `<li class="${done ? 'done' : i === now ? 'now' : ''}"><small>${i + 1}</small>${prize}</li>`
    })
    .join('')}</ol>
  ${ready ? button('daily', 'Collect today’s gift', 'red') : '<p>Collected. Come back tomorrow, or whenever. Missed days cost nothing.</p>'}`
}

function payouts(b: Bank) {
  const current = bank.tableFor(b.ride?.stake ?? bank.nextStake(b))
  return bank.tables
    .map((t, i) => {
      const above = bank.tables[i + 1]
      return `<details class="rules" ${t === current ? 'open' : ''}><summary><b>${t.name}</b><small>${above ? bank.chips(Math.max(bank.bust, t.from)) + ' to ' + bank.chips(bank.stakes.filter((s) => s < above.from).at(-1)!) : bank.chips(t.from) + ' and up'}</small></summary>${t.pays
        .map(
          ([score, m]) =>
            `<div class="line ${m === 1 ? 'even' : ''}">${n(score)} points<strong>${pays(m)}</strong></div>`,
        )
        .join('')}</details>`
    })
    .join('')
}

export function bankPanel(b: Bank) {
  return `<h2>The bank</h2><div class="total balance">${coins(b.chips)}</div>
  <p>Buy in, crack the vault, get paid by your score. Payouts rise smoothly between the points below.</p>
  ${b.crates ? button('crate', crateIcon() + ` Open crate${b.crates > 1 ? ' (' + b.crates + ')' : ''}`, 'loot') : ''}
  ${day(b)}
  <h3>Payouts</h3>${payouts(b)}
  <div class="actions">${button('fence', 'The Fence', '')}${button('odds', 'Crate odds', '')}</div>
  <h3>Your record</h3><div class="line">Heists<strong>${n(b.heists)}</strong></div><div class="line">Finished ahead<strong>${n(b.won)}</strong></div>
  <div class="line">Best payout<strong>${pays(b.best)}</strong></div><div class="line">Biggest win<strong>${bank.chips(b.biggest)}</strong></div>
  <div class="line">Highest balance<strong>${bank.chips(b.peak)}</strong></div>
  <h3>Your save</h3><p>All of this lives only in this browser. Keep a copy in case it gets lost.</p>${button('save', 'Your save')}
  <p class="fine">Play chips only. They cannot be bought, sold or cashed out.</p>`
}

const rarities = Object.keys(bank.odds) as bank.Rarity[]
export function oddsPanel(b: Bank) {
  const purse = (r: bank.Rarity) => bank.chips(bank.purse[r] * bank.unit(b))
  return `<h2>Crate odds</h2><p>Every crate holds one prize, decided the moment you open it. Nothing raises or lowers these odds.</p>
  ${rarities.map((r) => `<div class="line"><i class="gem ${r}"></i>${r[0].toUpperCase() + r.slice(1)}<strong>${bank.odds[r]}%</strong></div>`).join('')}
  <p>A common crate holds each common piece you do not own 1 time in 16, and else ${purse('common')} chips. A rarer one always holds a piece you do not own, each as likely.</p>
  <p>Own them all and it holds chips instead: ${rarities.map((r) => `${purse(r)} ${r}`).join(', ')}.</p>
  <p>You get one crate every ${bank.heistsPerCrate} heists, one for any payout of ${pays(bank.crateMultiplier)} or better, and two a week from daily gifts. Crates are never for sale.</p>
  <div class="actions">${button('bank', 'Back to the bank')}</div>`
}

export const wareArt = (w: Ware) =>
  w.kind === 'ball'
    ? ballIcon(w.id)
    : `<span class="finish-swatch" data-finish="${w.id.replace('finish-', '')}"></span>`

export function fencePanel(b: Bank) {
  const tile = (w: Ware) => {
    const owned = b.owned.includes(w.id),
      on = b[w.kind] === w.id,
      can = owned || b.chips >= w.price
    const foot = on ? 'In use' : owned ? 'Use' : coins(w.price)
    return `<button type="button" class="ware ${w.rarity}${on ? ' on' : ''}" data-cmd="${owned ? 'use:' : 'buy:'}${w.id}" ${owned ? `aria-pressed="${on}"` : ''} ${can ? '' : 'disabled'}>${wareArt(w)}<strong>${w.name}</strong><small>${foot}</small></button>`
  }
  const rack = (kind: Ware['kind']) =>
    `<div class="rack">${bank.wares
      .filter((w) => w.kind === kind)
      .map(tile)
      .join('')}</div>`
  return `<h2>The Fence</h2><div class="total balance">${coins(b.chips)}</div><p>Fixed prices, no questions. Looks only, so nothing here changes a score.</p>
  <h3>Balls</h3>${rack('ball')}<h3>Cabinets</h3>${rack('finish')}<div class="actions">${button('wardrobe', 'Wardrobe')}${button('bank', 'The bank')}</div>`
}

/** Copying a save, bringing one back, and the one step back after that. */
export function savePanel(on: { said?: string; undo?: number; party: boolean; unread: boolean }) {
  return `<h2>Your save</h2>${on.said ? `<p class="said" role="status">${on.said}</p>` : ''}
  <p>Your chips and looks live only in this browser. Safari on an iPhone clears them after about a week without a visit. A copy holds what you have today and brings it back, also on another phone. Make a new one now and then.</p>
  ${button('save:copy', 'Copy my save', 'red')}
  <textarea readonly hidden id="copy" rows="4" aria-label="Your save as text"></textarea><p id="copied" role="status"></p>
  ${on.undo === undefined || on.party ? '' : `<h3>Changed your mind?</h3>${button('save:undo', `Undo: back to ${n(on.undo)} chips from before`)}`}
  <h3>Bring a save back</h3>
  ${
    on.party
      ? '<p>Finish your party round first. Then you can bring a save back.</p>'
      : `<textarea id="paste" rows="3" placeholder="Paste your save here" aria-label="Paste your save here" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea>
  <p id="refused" role="status"></p>${button('save:read', 'Check this save')}<p>You see what is in it first. Nothing changes yet.</p>`
  }
  ${on.unread ? `<h3>The save nobody could read</h3><p>It is still kept here as it was. Copy it if you want somebody to look at it.</p>${button('save:unread', 'Copy that text')}` : ''}`
}

type Holding = Pick<Save, 'bank' | 'wardrobe'>
const count = (x: number, what: string) => `${n(x)} ${what}${x === 1 ? '' : 's'}`
const riding = (b: Bank) => (b.ride ? b.ride.stake * (b.ride.raised ? 2 : 1) : 0)
const looks = ({ bank: b, wardrobe: w }: Holding) => [
  b.owned.length,
  outfits.filter((o) => owns(w, o.id)).length,
]
function holds(it: Holding, crates: boolean) {
  const b = it.bank,
    [wares, suits] = looks(it)
  return [
    count(b.chips, 'chip'),
    ...(b.ride ? [n(riding(b)) + ' more on a heist'] : []),
    count(wares, 'look'),
    count(suits, 'outfit'),
    ...(crates ? [count(b.crates, 'crate')] : []),
    count(b.heists, 'heist'),
  ]
}
/** What would replace what. Nothing has changed yet. `way.undo` is the step back
 * itself, `way.kept` and `way.gone` are the chips an earlier way back leads to. */
export function comparePanel(
  save: Save,
  here: Holding,
  way: { undo?: boolean; kept?: number; gone?: number } = {},
) {
  const more = save.bank.chips + riding(save.bank) - here.bank.chips - riding(here.bank)
  const crates = save.bank.crates + here.bank.crates > 0
  // The red button never leads to less.
  const poorer = more < 0 || looks(save).some((x, i) => x < looks(here)[i])
  const card = (name: string, lines: string[]) =>
    `<div><b>${name}</b> ${lines.map((x) => `<span>${x}</span>`).join(', ')}</div>`
  const back = way.undo
    ? 'It drops the save you brought back and anything played since. You cannot take that back.'
    : way.kept !== undefined
      ? `It takes the place of everything here. You can still go back to the ${n(way.kept)} chips from before.`
      : `It takes the place of everything here. You can undo that once${way.gone === undefined ? '' : `, but no longer go back to the ${n(way.gone)} chips from before`}.`
  return `<h2>${way.undo ? 'Go back to this?' : 'Bring this back?'}</h2><div class="versus">${card(way.undo ? 'Before' : 'This save', [...holds(save, crates), 'from ' + longDay(save.day)])}${card('Here now', holds(here, crates))}</div>
  <p>${more ? `${way.undo ? 'That is' : 'This save has'} <b>${n(Math.abs(more))} ${more < 0 ? 'fewer' : 'more'}</b> chips than you have here.` : 'Both have the same number of chips.'} ${back}</p>
  <div class="actions">${button(way.undo ? 'save:back' : 'save:take', way.undo ? 'Go back' : 'Bring it back', poorer ? '' : 'red')}${button('save', 'Keep what is here', poorer ? 'red' : '')}</div>`
}

/** Told once, when a stored save turns out to be damaged. */
export const unreadPanel = (chips: boolean, looks: boolean) =>
  `<h2>Save not readable</h2><p>${chips ? `The chips${looks ? ' and outfits' : ''} saved in this browser could not be read, so you start again with ${n(bank.start)} chips.` : 'The outfits saved in this browser could not be read, so the wardrobe starts again. Your chips are fine.'}</p>
  <p>The old save is kept as it was, and nothing writes over it. If you ever copied your save, you can bring it back.</p>
  <div class="actions">${button('save', 'Bring a save back', 'red')}${button('close', 'Play on')}</div>`

/** A newer page has saved here. This one must not write any more. */
export const outdatedPanel = () =>
  `<h2>Time to reload</h2><p>Your save is from a newer version of the game than this page. Reload to get it. Your chips are safe.</p>
  <p>You can play on here, but nothing you win or lose on this page is kept.</p>
  <div class="actions">${button('reload', 'Reload', 'red')}${button('close', 'Play on')}</div>`

export const brokePanel = () =>
  `<h2>Cleaned out</h2><p>Happens to the best crews. The house stakes you <b>${bank.chips(bank.rescue)}</b> chips, free, as often as you need it.</p>${button('topup', chipIcon() + ' Take ' + bank.chips(bank.rescue), 'red')}`
