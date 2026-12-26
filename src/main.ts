import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/lilita-one/latin-400.css'
import '@fontsource/rye/latin-400.css'
import './style.css'
import { createBoard, type Offer } from './board'
import { initPhysics } from './physics'
import {
  start,
  advance,
  unlocked,
  titles,
  physical,
  volleyLanes,
  type Game,
  type Action,
  type Mode,
} from './rules'
import { decode, encode, replay, version } from './challenge'
import { room, reveal, skipRoom } from './rooms'
import {
  icon,
  button as btn,
  doors,
  meters,
  guide,
  keys,
  news,
  records,
  total,
  places,
  twistPlate,
  ways,
} from './panels'
import { site, venues } from './tricks'
import { sound } from './sound'
import { canRecord, playCard, record, saveClip, shareClip, type Clip } from './clips'
import { party } from './party'
import * as bank from './bank'
import { cheer, tier } from './cheer'
import {
  bankPanel,
  brokePanel,
  comparePanel,
  doorOdds,
  doubler,
  fencePanel,
  headline,
  intro,
  nextHeist,
  oddsPanel,
  outdatedPanel,
  paid,
  savePanel,
  stakeStrip,
  unreadPanel,
  wareArt,
} from './cashier'
import { chipIcon, openScene, payoutShow } from './crate'
import './finishes.css'
import costumes from './media/outfits.webp'
import { createBandit } from './bandit'
import { burst, celebrate, lights, vaultTransition } from './flair'
import { pack, unpack, type Run, type Save } from './save'
import { guard } from './taps'
import {
  earnedPanel,
  equip,
  loadWardrobe,
  recordRun,
  saveable,
  trailColors,
  wardrobeHealth,
  wardrobePanel,
} from './wardrobe'
import { golden } from './moment'
import './twist.css'
import { chuteShut, nudgesLeft, onBoard, scaled, setupDrops } from './games/twist'
import { dropName, marked, unmarked } from './games/kit'
import type { Cabinet, Frame } from './frame'
import { labBack, labPanel, labPick, labTable } from './lab'
import { jobDesk } from './jobdesk'
import { calls, front, previewDesk } from './preview'
import { choice } from './choice'
import { addressed, createToday } from './today'

/** Where the next drop points. A heist that waits keeps it. */
interface Aim {
  lane: number
  rail: number
}
interface Aside extends Aim {
  game: Game
  frame: Frame
  under?: Aside
}
const $ = (s: string) => document.querySelector<HTMLElement>(s)!
const app = $('#app')
app.innerHTML = `
 <aside id="left">
   <img class="brand" src="/logo.webp" alt="Pin Bandits">
   <div class="bandit"></div>
   <section class="scorebox plate"><button type="button" class="purse" data-cmd="bank" aria-label="Open the bank"><span class="caption">Chips</span><output id="chips" aria-label="Chips"></output></button>
    <div class="take">${chipIcon()}<span>Score</span><output id="score" aria-label="Score"></output></div><div id="best"></div>
   </section>
 </aside>
 <section id="vault" aria-label="Vault cabinet">
   <div class="hinge"></div><div class="hinge bottom"></div>
   <div class="frame">${Array.from({ length: 12 }, () => '<i></i>').join('')}
   <div class="face">
    <div id="board" aria-label="Tap one of the five chutes or use keys 1 to 5"></div>
    <div id="room" hidden></div>
    <div id="load">Opening the vault…</div>
   </div></div>
 </section>
 <aside id="right">
   <nav aria-label="Menu">${btn('party', icon('Users') + '<span>Party</span>', 'crew')}${btn('places', icon('MapPin'), 'round', 'aria-label="Choose a location" title="Locations"')}${btn('wardrobe', icon('Shirt'), 'round', 'aria-label="Wardrobe" title="Wardrobe"')}${btn('practice', icon('Target'), 'round', 'aria-label="Practice" title="Practice"')}${btn('guide', icon('CircleHelp'), 'round', 'aria-label="How to play" title="How to play"')}${btn('options', icon('Settings'), 'round', 'aria-label="Settings" title="Settings"')}</nav>
   <section id="panel" class="plate"><div id="tracker"></div><div id="controls"></div></section>
 </aside>
 <button type="button" id="today" data-cmd="today:open" hidden></button>
 <div id="toast" role="status"></div>
 <dialog aria-labelledby="headline"></dialog>`

let board: Awaited<ReturnType<typeof createBoard>>
let game: Game, rival: Game | undefined
// An ordinary heist that waits for practice or for a frame's, and whether a buy-in is on it.
let suspended: ({ game: Game; staked: boolean } & Aim) | undefined
// Set while the heist on the table is played outside the bank.
let frame: Frame | undefined
// A frame's heist that is kept, while practice, the Lab or a party has its table, and
// one that had already made way for that.
let aside: Aside | undefined
// The board of the heist that a refresh came back to, until today's vault has been heard
// from. A run of that waits then.
let arrived: number | undefined
let busy = false,
  watching = false,
  lane = 2,
  // Whether this drop's chute was picked, or only stands where it was left.
  picked = false,
  rail = 1,
  wide = true,
  live = false
// Bumped whenever another run replaces the one on screen. An animation that
// outlives its run must never settle into the next one.
let epoch = 0
const memory = new Map<string, string>()
const localGame =
  location.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
const roomHint: Record<string, string> = {
  reels: 'Wilds spread. Wins tumble. Hold one reel.',
  dynamite: 'Blow the safes, then pick your way in.',
  diamond: 'New gems reset your respins.',
  wheel: 'Every inner ring only adds.',
  chase: 'Read the road. Pick a lane.',
  gild: 'Pick the cup you trust.',
}
function read(k: string) {
  try {
    return memory.get(k) ?? localStorage.getItem(k)
  } catch {
    return memory.get(k)
  }
}
// What a player owns. A page that cannot read it must never write over it.
const belongings = ['pb-bank', 'pb-wardrobe', 'pb-run']
/** A newer version of the game has saved here, so this page keeps its hands off. */
let outdated = false
const health = (k: string, text: string | null) =>
  k === 'pb-bank' ? bank.health(text) : k === 'pb-wardrobe' ? wardrobeHealth(text) : 'ok'
/** Looks at what is stored now, whatever this tab has heard, and says hands off. */
function sealed(k: string) {
  if (outdated || !belongings.includes(k)) return outdated && belongings.includes(k)
  let text: string | null
  try {
    if (belongings.some((x) => health(x, localStorage.getItem(x)) === 'newer')) {
      outdate()
      return true
    }
    text = localStorage.getItem(k)
  } catch {
    return false
  }
  if (health(k, text) !== 'broken') return false
  try {
    setAside(k, text!)
    return false
  } catch {
    return true
  }
}
/** Every unreadable text gets a key of its own. The same text needs only one. */
function setAside(k: string, text: string) {
  let at = k + '-unread'
  for (let i = 2; (localStorage.getItem(at) ?? text) !== text; i++) at = k + '-unread-' + i
  localStorage.setItem(at, text)
}
function unread() {
  try {
    return Object.keys(localStorage)
      .filter((k) => /^pb-(bank|wardrobe)-unread/.test(k))
      .sort()
      .map((k) => localStorage.getItem(k))
      .join('\n')
  } catch {
    return ''
  }
}
function outdate() {
  outdated = true
  // Boot tells it itself. Later on a ball in the air lands first.
  const tell = () => (busy ? setTimeout(tell, 300) : pop(outdatedPanel(), 'outdated'))
  if (game) setTimeout(tell)
}
function save(k: string, v: string) {
  memory.set(k, v)
  if (sealed(k)) return
  try {
    localStorage.setItem(k, v)
  } catch {
    /* private mode */
  }
}
function forget(k: string) {
  memory.delete(k)
  try {
    localStorage.removeItem(k)
  } catch {
    /* private mode */
  }
}
let reduced = read('pb-motion')
  ? read('pb-motion') === '1'
  : matchMedia('(prefers-reduced-motion:reduce)').matches
const found = belongings.map((k) => health(k, read(k) ?? null))
outdated = found.includes('newer')
const wardrobe = loadWardrobe(read('pb-wardrobe'))
let vault = bank.load(read('pb-bank'))
let receipt: bank.Receipt | undefined
// The buy-in this heist was played with. It outlives the settling, also by another tab.
let rode: bank.Ride | null = null
const bankSave = () => save('pb-bank', bank.dump(vault))
const purseChanged = () => (busy || watching ? stats(game) : HUD(game))
// The newest tab wins. Two tabs must not each keep their own balance or their
// own version of the heist on the table.
addEventListener('storage', (e) => {
  if (!e.key?.startsWith('pb-')) return
  if (belongings.includes(e.key)) {
    if (outdated) return
    const state = health(e.key, e.newValue)
    if (state === 'newer') outdate()
    // What is in hand stands. The next save sets a broken text aside.
    if (state === 'newer' || state === 'broken') return
  }
  if (e.newValue === null) memory.delete(e.key)
  else memory.set(e.key, e.newValue)
  if (e.key === 'pb-wardrobe') Object.assign(wardrobe, loadWardrobe(e.newValue))
  if (!['pb-bank', 'pb-run'].includes(e.key)) return
  const mine = !!game && riding() && game.phase !== 'done',
    bet = JSON.stringify(vault.ride)
  if (e.key === 'pb-bank') vault = bank.load(e.newValue)
  if (!game || busy) return
  skin()
  if (mine && !riding()) {
    begin()
    toast('That heist ended in another tab')
    // A save brought back over there sends its heist first and its bank second.
    // Until both are here, the heist on screen must not be refunded.
  } else if (mine && (e.key === 'pb-run' ? lastRun() : bet !== JSON.stringify(vault.ride))) begin()
  else purseChanged()
})
/** The buy-in on the table belongs to the board on screen. */
const riding = () =>
  !!vault.ride && !frame && !game.practice && !party.active && vault.ride.seed === game.seed
const staking = (g: Game) => !frame && !g.practice && !party.active && g.phase === 'setup' && g.step === 0
// A heist in progress survives a refresh. Reloading never buys a second try.
function log(seed: number, actions: Action[]) {
  // Another tab may have put a different heist on the table meanwhile.
  if (vault.ride?.seed === seed) save('pb-run', JSON.stringify({ version, seed, actions }))
}
/** The inputs of the heist on the table, if they are stored and still valid. */
function lastRun(): Run | undefined {
  try {
    const run = JSON.parse(read('pb-run') ?? '')
    if (run.version === version && run.seed === vault.ride?.seed && Array.isArray(run.actions)) return run
  } catch {
    /* nothing to resume */
  }
}
function restore(): Game | undefined {
  if (!vault.ride) return
  try {
    const run = lastRun()
    if (!run) throw 0
    return run.actions.reduce(advance, start(run.seed))
  } catch {
    bank.refund(vault)
    bankSave()
  }
}
function skin() {
  app.dataset.finish = vault.finish.replace('finish-', '')
}
const key = (g: Game) => 'pin-' + version + '-' + g.seed
const chance = () => crypto.getRandomValues(new Uint32Array(1))[0]
// A chosen location only fixes the remainder. Everything else stays random.
function randomSeed() {
  const place = read('pb-venue') ?? ''
  if (!/^[0-4]$/.test(place)) return chance()
  return Math.floor(chance() / 8) * 5 + Number(place)
}
const dialog = document.querySelector('dialog')!
const bandit = createBandit($('#left'))
let modal = '',
  to = 0
function pop(html: string, kind: string, closable = true) {
  modal = kind
  dialog.innerHTML = (closable ? btn('close', icon('X'), 'round close', 'aria-label="Close"') : '') + html
  // A card with no way to close it carries the way back to the preview, for whoever has been there.
  if (!closable && !busy) dialog.insertAdjacentHTML('beforeend', preview.ticket())
  const h = dialog.querySelector('h2')
  if (h) h.id = 'headline'
  // A key meant for the last ball must not find a door or Double down in focus.
  const lead = kind === 'doors' ? h : null
  if (lead) {
    lead.tabIndex = -1
    // Nor scroll the card away under itself.
    lead.onkeydown = (e) => {
      if (e.key === ' ') e.preventDefault()
    }
  }
  let first = lead ?? dialog.querySelector<HTMLElement>('[autofocus]')
  if (!dialog.open) {
    // The browser would focus a button by itself and scroll down to it, Safari only once the card
    // is on the screen. It finds none to focus, and the card opens at its top.
    dialog.inert = true
    dialog.showModal()
    dialog.inert = false
    first ??= dialog.querySelector('button:enabled, summary, input, video')
  }
  // A card printed over another one would leave the keyboard nowhere.
  first?.focus({ preventScroll: true })
  dialog.scrollTop = 0
}
function close() {
  dialog.close()
  dialog.replaceChildren()
  modal = ''
}
function toast(text: string) {
  clearTimeout(to)
  $('#toast').textContent = text
  $('#toast').classList.add('up')
  to = window.setTimeout(() => $('#toast').classList.remove('up'), Math.max(1700, 50 * text.length))
}
const side = (g: Game) => ['getaway', 'gold'].includes(g.phase)
const ledger = (g: Game) => read(key(g))?.split('/')
/** What the drums count. A frame may count less than every point. */
const tally = (g: Game) => frame?.points?.(g) ?? total(g)
let shown = 0,
  counter = 0
function digits(n: number) {
  shown = n
  $('#score').textContent = String(n).padStart(4, '0')
}
let purse = -1,
  spinner = 0
function drums(n: number) {
  const text = bank.chips(n),
    host = $('#chips')
  if (host.children.length !== text.length) {
    host.innerHTML = '<b></b>'.repeat(text.length)
    host.style.setProperty('--n', String(Math.max(4, text.length)))
  }
  for (const [i, x] of [...text].entries()) {
    host.children[i].textContent = x
    host.children[i].className = /[0-9]/.test(x) ? '' : 'mark'
  }
}
// The balance is already settled. The drums only catch up with it.
function bankroll(n = vault.chips) {
  if (n === purse) return
  cancelAnimationFrame(spinner)
  const from = purse,
    since = performance.now()
  purse = n
  if (reduced || from < 0) {
    drums(n)
    return
  }
  const step = (now: number) => {
    const t = Math.min(1, (now - since) / 700)
    drums(Math.round(from + (n - from) * (1 - (1 - t) ** 3)))
    if (t < 1) spinner = requestAnimationFrame(step)
  }
  spinner = requestAnimationFrame(step)
}
// The number drums roll up to a score that has already been settled.
function roll(n: number) {
  cancelAnimationFrame(counter)
  if (reduced || n <= shown) {
    digits(n)
    return
  }
  const from = shown,
    since = performance.now()
  const step = (now: number) => {
    const t = Math.min(1, (now - since) / 480)
    digits(Math.round(from + (n - from) * (1 - (1 - t) ** 3)))
    if (t < 1) counter = requestAnimationFrame(step)
  }
  counter = requestAnimationFrame(step)
}
function gain(n: number) {
  $('.scorebox .gain')?.remove()
  const tag = document.createElement('b')
  tag.className = 'gain'
  tag.setAttribute('aria-hidden', 'true')
  tag.textContent = '+' + n
  $('.scorebox').append(tag)
  setTimeout(() => tag.remove(), 1400)
}
function stats(g: Game) {
  const [first, best] = (frame ? undefined : ledger(g)) ?? ['', '—']
  roll(tally(g))
  bankroll()
  const quote = riding() && vault.ride ? bank.quote(vault.ride, total(g)) : undefined
  $('#best').innerHTML = g.practice
    ? 'Practice mode'
    : party.active
      ? 'Party round'
      : rival
        ? 'Rival <b>' + total(rival) + '</b>'
        : quote
          ? 'Pays <b>' + bank.chips(quote.paid) + '</b>'
          : 'Board best <b>' + best + '</b>'
  $('#best').title = first ? 'First score ' + first : ''
  if (frame) $('#best').textContent = frame.label
}
const skipLabel = icon('SkipForward') + ' Skip'
const saveCount = (left: number) => left + (left === 1 ? ' save' : ' saves')
/** The save's two buttons are dark until there is something to save. */
const saveButtons = (left: number) =>
  `<div class="nudges saves">${btn('nudge:-1', icon('ArrowLeft') + '<b></b>', '', 'aria-label="Save left" disabled')}<span>${saveCount(left)}<kbd>← →</kbd></span>${btn('nudge:1', '<b></b>' + icon('ArrowRight'), '', 'aria-label="Save right" disabled')}</div>`
// When the last save went by, taken or not.
let gone = -1e9
/** Light them with what each cup pays, and let Skip say what leaving the ball pays. */
function offer(pays?: Offer) {
  if (!pays) gone = performance.now()
  const sides = [
    [-1, 'left', pays?.[0]],
    [1, 'right', pays?.[2]],
  ] as const
  for (const [way, side, points] of sides) {
    const button = $(`[data-cmd="nudge:${way}"]`) as HTMLButtonElement | null
    if (!button) continue
    button.disabled = typeof points !== 'number'
    if (!pays) continue
    button.querySelector('b')!.textContent = String(points ?? '')
    if (typeof points === 'number') button.setAttribute('aria-label', `Save ${side} for ${points}`)
  }
  const skip = $('.wait .skip')
  if (skip) skip.innerHTML = pays ? `Keep ${pays[1]} <kbd class="keyed">↓</kbd>` : skipLabel
}
function HUD(g: Game) {
  stats(g)
  const setup = g.phase === 'setup',
    q = g.phase === 'quiet',
    moving = physical(g),
    volley = side(g)
  const label = watching
    ? 'Replay'
    : setup
      ? 'Drops left'
      : q
        ? 'Quiet Crack'
        : g.phase === 'gold'
          ? 'Golden multiball'
          : titles[g.mode!] || frame?.headed?.(g) || 'Vault open'
  const count = setup ? setupDrops(g.twist) - g.step : q ? 7 - g.step : 0
  const brief = setup ? (frame?.brief?.(g) ?? '') : ''
  const own = setup ? frame?.panel?.(g, lane, rail) : undefined
  const goal = setup
    ? frame?.hint || 'Tag symbols. Choose your bonus after four drops.'
    : q
      ? `Lock all three of one kind for +${scaled(g.twist, g.mode, 100)}.`
      : volley
        ? `Hit all three symbols for +${scaled(g.twist, g.mode, 100)}.`
        : ''
  const track = setup || q || volley
  const balls = Array.from(
    { length: q ? 3 : setupDrops(g.twist) },
    (_, i) => `<b class="${i < count ? 'full' : ''}"></b>`,
  ).join('')
  // The buy-in is paid as the first ball leaves, so the strip makes way for the meters.
  const buying = staking(g) && !busy
  $('#tracker').innerHTML = buying
    ? stakeStrip(vault, g.seed)
    : `
  <div class="roundname"><div class="caption">${label}</div>${count ? `<div class="balls" aria-label="${count} drops left">${balls}</div>` : ''}</div>
  ${track ? `<button class="meters" data-cmd="keys" aria-label="Bonus keys">${meters(g.tags, g.hits, !setup)}</button>` : ''}
  ${setup ? `<button class="openlist" data-cmd="keys">${ways(g)}</button>` : ''}
  <p class="goal">${goal}</p>${frame?.plate?.(g) ?? twistPlate(g)}`
  $('#vault .riddle')?.remove()
  if (setup) $('#vault').insertAdjacentHTML('beforeend', frame?.riddle?.(g) ?? '')
  $('#controls').innerHTML =
    brief +
    (busy
      ? `<div class="wait">${live ? (g.physics ? saveButtons(nudgesLeft(g)) : `<div class="nudges">${btn('nudge:-1', icon('ArrowLeft'), '', 'aria-label="Nudge left"')}<span>Nudge<kbd>← →</kbd></span>${btn('nudge:1', icon('ArrowRight'), '', 'aria-label="Nudge right"')}</div>`) : ''}${(setup && frame?.wait?.(g)) || ''}${btn('skip', skipLabel, 'skip')}</div>`
      : !moving
        ? `<p class="roommsg">${roomHint[g.phase] ?? ''}</p>${btn('leave', g.practice ? 'Exit practice' : 'Exit heist', 'minor')}`
        : (own ??
          `${g.phase === 'getaway' ? `<div class="variants">${btn('wide', 'Wide', wide ? 'on' : '', `aria-pressed="${wide}"`)}${btn('tight', 'Tight', wide ? '' : 'on', `aria-pressed="${!wide}"`)}${btn('quiet', 'Quiet Crack')}${btn('chase', icon('Car') + ' Pursuit')}</div>` : ''}
  <div class="tilt">${btn('left', icon('ArrowLeft'), rail === -1 ? 'on' : '', `aria-label="Tilt left" aria-pressed="${rail === -1}"`)}
    <span>Rail</span>${btn('right', icon('ArrowRight'), rail === 1 ? 'on' : '', `aria-label="Tilt right" aria-pressed="${rail === 1}"`)}</div>
  ${btn('drop', volley ? 'Launch' : frame || preview.visited() ? `<span>Drop<small>chute ${lane + 1}</small></span>` : 'Drop', 'launch')}
  ${g.practice ? btn('leave', 'Exit practice', 'mini') : ''}`))
  app.dataset.phase = g.phase
  app.dataset.venue = String(site(g.seed))
  if (buying) $('#tracker').insertAdjacentHTML('beforeend', desk.parked())
  const out = $('#controls [data-cmd="leave"]')
  if (out && frame?.park) out.outerHTML = wayOut()
  app.classList.toggle('flight', busy)
  app.classList.toggle('nonboard', !moving)
  app.classList.toggle('practice', g.practice)
  app.classList.toggle('staking', buying)
  app.classList.toggle('twisted', !!g.twist)
  app.classList.toggle('hinted', setup && !!frame?.hint)
  app.classList.toggle('framed', !!frame)
  app.classList.toggle('briefed', !!brief)
  app.classList.toggle('exits', !!frame?.exit)
  const exit = document.querySelector('nav [data-cmd="frame:exit"]')
  if (!frame?.exit) exit?.remove()
  else if (!exit) $('nav').insertAdjacentHTML('afterbegin', btn('frame:exit', frame.exit, 'crew'))
  $('.scorebox').classList.toggle('gift', !!vault.crates || bank.dailyReady(vault))
  app.classList.toggle('volley', g.phase === 'getaway')
  const set = pencilled() || !!document.querySelector('.launch.follow')
  choice(app, !!frame && !volley && !busy && !picked && aiming() && !set)
  bandit.show({ phase: g.phase, venue: site(g.seed), outfit: wardrobe.outfit })
  sound.mood(g.phase, site(g.seed))
}
/** The way out of the heist on the table, in its own words. */
const wayOut = () =>
  frame?.park
    ? btn('frame:exit', frame.park, 'minor')
    : btn('leave', game.practice ? 'Exit practice' : 'Exit heist', 'minor')
let scenery = -1
function ambience(g: Game) {
  if (scenery === site(g.seed)) return
  scenery = site(g.seed)
  lights(app, scenery)
}
function present(g: Game) {
  board.resume()
  // A reconnected player can land on the door choice without a last drop.
  if (g.phase === 'doors') {
    showBoard(g)
    HUD(g)
    const { odds } = frame ?? {},
      ride = riding() ? vault.ride : null
    pop(
      doors(
        g,
        false,
        ride ? doubler(vault, g) : (frame?.doors?.(g) ?? ''),
        odds ? (m) => odds(g, m) : frame ? undefined : (m) => doorOdds(ride, g, m),
        !!odds,
      ),
      'doors',
      false,
    )
  } else if (g.phase === 'done') {
    // A heist that ends on the board shows it as it was left, under the card.
    if (!g.mode) {
      showBoard(g)
      HUD(g)
    }
    result()
  } else display(g)
}
function showBoard(g: Game) {
  $('#board').hidden = false
  $('#room').hidden = true
  // A chute that works once is boarded up after its drop. Aim at the nearest one left.
  const near = (a: number, b: number) => Math.abs(a - lane) - Math.abs(b - lane)
  if (chuteShut(g, lane)) lane = [0, 1, 2, 3, 4].filter((n) => !chuteShut(g, n)).sort(near)[0] ?? lane
  if (g.phase === 'setup') rail = g.twist?.rail ?? rail
  board.show({
    seed: g.seed,
    step: Math.min(g.step, 8),
    lanes: side(g) ? volleyLanes(g.phase, wide) : [lane],
    rail,
    tags: g.tags,
    hits: g.hits,
    gold: g.phase === 'gold' ? g.gold : -1,
    theme: ['doors', 'done'].includes(g.phase) ? 'setup' : g.phase,
    reduced,
    trail: trailColors(wardrobe),
    ball: vault.ball,
    ...frame?.aimed?.(g, { lane, rail }),
    ...onBoard(g),
    ...marked(g),
    aim: !!frame?.aimLine && (g.phase === 'setup' || g.phase === 'quiet'),
    // Whoever has seen the prototypes finds the same thumb here.
    tap: !!frame || preview.visited(),
    physics: g.physics,
    saves: g.physics && g.phase === 'setup' ? nudgesLeft(g) : undefined,
    ...frame?.marks?.(g, lane, rail),
  })
}
function display(g: Game) {
  ambience(g)
  if (physical(g)) showBoard(g)
  else {
    $('#board').hidden = true
    $('#room').hidden = false
    room($('#room'), g, act)
  }
  HUD(g)
}
/** A frame may know where its next drop should go. */
function sight(g: Game) {
  const to = g.phase === 'setup' ? frame?.aim?.(g, lane, rail) : undefined
  if (to) ({ lane, rail } = to)
}
function fresh(g: Game, outside?: Frame, aim?: Aim) {
  epoch++
  // Whatever is in the air belongs to the heist that goes.
  board.skip()
  if (busy) skipRoom($('#room'))
  close()
  board.resume()
  if (!document.hidden) sound.resume()
  game = g
  frame = outside
  today.table(outside)
  labTable(outside, g.actions)
  receipt = undefined
  rode = riding() ? vault.ride : null
  earned = []
  party.screen(g.practice || frame ? -1 : g.seed)
  // A heist of the player's own is no visit. What had made way for one is parked now.
  if (!frame && !g.practice && !party.active) aside = undefined
  // A frame's heist picked up again is aimed the way its last drop was.
  const last = outside && g.phase === 'setup' ? g.actions.at(-1) : undefined
  ;({ lane, rail } = aim ?? (last?.type === 'drop' ? last : { lane: 2, rail: 1 }))
  picked = false
  wide = true
  watching = false
  busy = false
  live = false
  sight(g)
  digits(tally(g))
  ambience(g)
  // The page closed on the last shot. Pay it out as if it had stayed open.
  if (g.phase === 'done' && riding()) keep(g)
  present(g)
}
let waiting = false,
  partyBoard = -1
function begin() {
  let error = false
  rival = undefined
  suspended = undefined
  // The job stands in the address in place of a friend's challenge, and keeps it.
  const hash: string = location.hash === '#job' ? (history.state?.challenge ?? '') : location.hash
  // A friend's challenge replaces the board. It cannot replace a live round.
  if (hash && !addressed(hash) && !party.active) {
    try {
      rival = decode(hash)
    } catch {
      error = true
    }
  }
  const saved = restore()
  if (saved && rival && rival.seed !== saved.seed) {
    // The challenge stays in the address bar until this heist is over.
    rival = undefined
    waiting = true
    fresh(saved)
    if (saved.phase === 'done') return
    pop(
      `<h2>Challenge waiting</h2><p>You have ${bank.chips(vault.ride!.stake)} chips on this heist. Finish it and the challenge comes up next.</p>` +
        btn('close', 'Finish this heist', 'red') +
        btn('forfeit:fresh', 'Leave the chips behind', 'minor'),
      'waiting',
    )
    return
  }
  waiting = false
  fresh(saved ?? start(rival?.seed ?? randomSeed()))
  if (bank.broke(vault) && !game.practice) pop(brokePanel(), 'broke', false)
  if (error)
    pop(
      '<h2>Unknown challenge</h2><p>This link is incomplete or uses different rules. Start a new board instead.</p>' +
        btn('fresh', 'New board', 'red'),
      'bad',
      false,
    )
  if (rival && location.hash !== '#job') toast('Rival score • ' + total(rival))
}
/** What frames are handed: a random board, the table and the way back. */
const cabinet: Cabinet = {
  seed: randomSeed,
  play(f, actions = []) {
    const g = actions.reduce(advance, start(f.seed, undefined, f.twist, f.physics))
    if (!stepAside() && f.returns === true) aside = undefined
    // One heist of the Lab takes the place of another.
    else if (f.returns && aside?.frame.returns === f.returns) aside = aside.under
    // Whatever was in progress waits, exactly as it does for practice.
    suspend()
    fresh(g, f)
  },
  home: resumePractice,
}
const desk = jobDesk({
  ...cabinet,
  show: (html) => pop(html, 'job', false),
  // "Not now" leads to a table somebody can play at. The result of a visit that is over is none.
  close() {
    if (frame && game.phase === 'done') return resumePractice()
    go('close')
    // The ticket there may be for another job by now.
    if (staking(game)) HUD(game)
  },
  toast,
  framed: () => frame,
  score: roll,
  // The preview runs on an address of its own, where a regular has no record.
  regular: () => vault.heists >= 20 || preview.visited(),
  day: () => today.day(),
})
const preview = previewDesk({
  read,
  save,
  jobs: () => desk.jobs(),
  show: (html) => pop(html, 'preview'),
  redraw: () => game && !busy && physical(game) && display(game),
})
/** An ordinary heist waits for whatever takes the table. */
function suspend() {
  if (!frame && !game.practice && game.phase !== 'done') suspended = { game, staked: riding(), lane, rail }
}
/** A frame's heist that comes back to its table makes way for another, or for practice. */
function stepAside(practice = false) {
  if (!frame?.returns || game.phase === 'done') return false
  // Its frame stops keeping it once it is settled, and then there is nothing to come back to.
  if (frame.returns === 'practice' ? !practice : !frame.log) return false
  aside = { game, frame, lane, rail, under: frame.returns === 'practice' ? aside : undefined }
  return true
}
/** Why today's vault cannot have the table just now, or nothing. */
const shut = () =>
  party.active || party.waiting
    ? 'Finish the party round first.'
    : busy
      ? 'Let the ball land first.'
      : arrived === game.seed && (frame || riding())
        ? 'This heist has the table.'
        : ''
/** The vault of the day, where a league answers. It has no part in this page otherwise. */
const today = createToday(
  {
    ...cabinet,
    play(f, actions) {
      // The address names whichever of the two is on the table, the job or this.
      desk.address(false)
      cabinet.play(f, actions)
    },
    // Whoever came for the preview has its ticket to go back by.
    welcome: () => preview.visited() || welcome(),
    pop: (html, kind) => pop(html, kind),
    modal: () => (dialog.open ? modal : ''),
    close,
    toast,
    shut,
    point(l, r) {
      lane = l
      rail = r
      if (physical(game)) display(game)
    },
    drop: () => go('drop'),
    redraw() {
      if (!frame || busy) return
      if (modal === 'results') present(game)
      else if (physical(game)) display(game)
    },
    calm: () => (settling = { at: spot, until: performance.now() + 400 }),
    rerun: (path) => animate(game, { ...game, paths: [path] }).then(() => {}),
    freeze: () => board.pause(),
    thaw() {
      board.resume()
      board.skip()
    },
    react: bandit.react,
    reduced: () => reduced,
  },
  $('#today'),
)
function resumePractice() {
  if (aside) {
    const back = aside
    aside = back.under
    // Today's vault may have had the job's address as well as its table.
    if (back.frame.park) desk.address(true)
    return fresh(back.game, back.frame, back)
  }
  const saved = suspended
  suspended = undefined
  if (!saved) return begin()
  // A buy-in goes by what is written down. Another tab may have played it on, or out.
  const word = (g?: Game) => JSON.stringify([g?.seed, g?.actions])
  if (saved.staked && word(restore()) !== word(saved.game)) {
    begin()
    return toast(riding() ? 'That heist went on in another tab' : 'That heist ended in another tab')
  }
  fresh(saved.game, undefined, saved)
}
let earned: ReturnType<typeof recordRun> = []
function result() {
  if (frame) {
    pop(frame.results(game), 'results', false)
    return bandit.show({ phase: 'done', venue: site(game.seed), outfit: wardrobe.outfit })
  }
  const r = game.practice || party.active ? undefined : rival
  const [first, top] = ledger(game) ?? []
  const money = receipt && !game.practice ? paid(vault, receipt) : ''
  const prize = earned.length ? earnedPanel(earned) : ''
  pop(
    records(game, r, {
      party: party.active,
      clips: canRecord(),
      money,
      headline: receipt ? headline(receipt) : '',
      next: nextHeist(vault),
    }) +
      prize +
      (game.practice ? '' : `<p>First ${first} · Best ${top}</p>`),
    'results',
    false,
  )
  const standings = dialog.querySelector<HTMLElement>('#standings')
  if (standings) party.results(standings)
  bandit.show({ phase: 'done', venue: site(game.seed), outfit: wardrobe.outfit })
  if (receipt && !cashed) {
    cashed = true
    const net = dialog.querySelector('.net')
    if (receipt.net > 0 && reduced) sound.play('coin')
    if (net && receipt.net > 0) void payoutShow(net, $('.purse'), receipt.net, { reduced })
  }
}
let cashed = false
type Show = { plain?: boolean; slow?: boolean; onFrame?: (canvas: HTMLCanvasElement) => void }
async function animate(before: Game, after: Game, show: Show = {}): Promise<-1 | 0 | 1> {
  if (after.paths.length) {
    const hits = new Set(before.phase === 'setup' ? before.tags : before.hits)
    return board.play(
      after.paths,
      (id) => {
        if (id < 0 || hits.has(id)) return
        hits.add(id)
        const target = $('.meters')
        if (target) target.innerHTML = meters([...hits], [...hits], before.phase !== 'setup')
        if (before.phase === 'setup') frame?.struck?.([...hits])
      },
      {
        live,
        slow: show.slow,
        onFrame: show.onFrame,
        onNudge: nudged,
        onOffer: offer,
        onFX: (fx) => {
          if (!fx.skipped) sound.play(fx.kind === 'mark' ? 'ring' : fx.kind, { pan: fx.x / 300 - 1 })
          frame?.taken?.(fx.points, fx.kind)
          if (fx.kind === 'tag') bandit.react('tag')
          if (fx.kind === 'nudge') bandit.react('nudge')
        },
      },
    )
  }
  if (!physical(before) && before.phase !== 'doors')
    await reveal($('#room'), before, after, reduced, !!frame?.short?.(before) || show.plain)
  return 0
}
let lastInput = 0,
  dropped = 0,
  pressed = 0,
  spot = { x: 0, y: 0 },
  // A button that has just gone, and until when a press there may have been meant for it.
  settling = { at: spot, until: 0 }
// The ball in the air, where a heist is kept for a refresh. A nudge is written down the moment it lands.
let pending:
  | { book: (actions: Action[]) => void; actions: Action[]; drop: Extract<Action, { type: 'drop' }> }
  | undefined
async function act(a: Action) {
  if (busy || watching || (party.isOpen() && !dialog.open) || performance.now() - lastInput < 160) return
  const before = game,
    run = epoch
  if (staking(before) && bank.playable(vault, before.seed)) {
    if (!bank.buyIn(vault, before.seed)) {
      pop(brokePanel(), 'broke', false)
      return
    }
    bankSave()
    bankroll()
  }
  let after = advance(before, a)
  const staked = riding()
  if (staked) {
    rode = vault.ride
    log(after.seed, after.actions)
  }
  frame?.log?.(after.actions)
  busy = true
  if (after.paths.length) dropped = performance.now()
  // A drop that comes with its nudge settled has none to offer.
  live = before.phase === 'setup' && a.type === 'drop' && a.nudge === undefined && nudgesLeft(before) > 0
  const book = frame ? frame.log : staked ? (actions: Action[]) => log(before.seed, actions) : undefined
  pending = live && book && a.type === 'drop' ? { book, actions: before.actions, drop: a } : undefined
  close()
  HUD(before)
  bandit.react(physical(before) ? 'watch' : 'aim')
  try {
    const nudge = await animate(before, after, { plain: cheer(before, after, rode).plain })
    // The display previews the unnudged ball. Only the chosen one is scored.
    if (a.type === 'drop' && live && nudge) after = advance(before, { ...a, nudge })
  } finally {
    live = false
    pending = undefined
    if (run === epoch) busy = false
    lastInput = performance.now()
  }
  if (run !== epoch) return
  game = after
  picked = false
  sight(after)
  if (staked) log(after.seed, after.actions)
  frame?.log?.(after.actions)
  const added = tally(after) - tally(before)
  if (after.phase === 'done' && !after.practice && !frame) keep(after)
  if (!after.practice && !frame) party.publish(after)
  stats(after)
  if (added) gain(added)
  // A heist still short of what its frame asks has nothing to cheer yet, whatever
  // this input paid. The input that gets it there is the frame's own moment.
  const moment = frame?.moment?.(),
    short = !!frame?.short?.(before),
    // The board has just said that no mark was struck. Whatever else the ball paid, no gold flies over that.
    missed = unmarked(before, after)
  const { show, label, plain, mood } = cheer(before, after, rode)
  // A frame may count something else than points, and the size of a cheer goes by what it counts.
  const size = frame ? tier(added) : show
  // Coins in the air mean chips won.
  const bits = plain ? 'sparks' : 'coins'
  // Picking a room or a tunnel pays nothing by itself, and is no miss.
  const pick = !added && ['choose', 'quiet', 'chase', 'tunnel', 'gild', 'upgrade'].includes(a.type)
  if (moment) bandit.react('jackpot')
  else if (pick) bandit.react('idle')
  else if (short || missed) bandit.react(added && after.phase !== 'done' ? 'tag' : 'wince')
  else if (!frame) bandit.react(mood)
  // Where something else than points counts, the frame has its own word for a ball.
  else if (added || !frame.points)
    bandit.react(size > 1 ? 'jackpot' : added >= 100 ? 'cheer' : added ? 'tag' : 'wince')
  if (moment) {
    busy = true
    await moment
    if (run !== epoch) return
    busy = false
  } else if (size && !short && !missed) {
    busy = true
    sound.play(size > 1 ? 'fanfare' : 'win')
    await celebrate({
      points: added,
      label: after.phase === 'done' ? label : (dropName(before) ?? label),
      tier: size,
      reduced,
    })
    if (run !== epoch) return
    busy = false
    // A ball or a throw that leaves a vault short throws no gold, whatever it paid.
  } else if (added && physical(before) && !missed && golden(short, after.phase)) {
    burst($('.face'), 0.5, 0.92, bits)
    // The results page would cover the last points in the same instant.
    if (plain && after.phase === 'done') {
      busy = true
      await new Promise((r) => setTimeout(r, 900))
      if (run !== epoch) return
      busy = false
    }
  }
  const landed = frame?.landed?.(after)
  if (landed) {
    busy = true
    await landed
    if (run !== epoch) return
    busy = false
    lastInput = performance.now()
  }
  if (after.phase === 'doors' || after.phase === 'done') {
    // Nothing has held the table yet, so the last count is read before a card goes over it.
    if (short && !moment) {
      busy = true
      await new Promise((r) => setTimeout(r, 900))
      if (run !== epoch) return
      busy = false
    }
    present(after)
    return
  }
  if (a.type === 'choose' || (after.phase !== before.phase && !physical(after))) {
    busy = true
    sound.play('open')
    display(after)
    await vaultTransition(
      $('.face'),
      after.mode === 'motherlode' && after.phase === 'reels' ? 'motherlode' : after.phase,
      reduced,
      bits,
    )
    if (run !== epoch) return
    busy = false
    lastInput = performance.now()
  }
  display(after)
  const opened = news(before, after)
  if (opened) {
    toast(opened)
    sound.play('lock')
  } else if (a.type === 'spin') {
    if (!added) toast('No matching line')
  }
}
function keep(g: Game) {
  receipt = party.active ? undefined : bank.settle(vault, g)
  cashed = false
  if (party.active) bank.know(vault, g.seed)
  bankSave()
  const old = ledger(g)
  save(key(g), (old?.[0] ?? total(g)) + '/' + Math.max(total(g), Number(old?.[1] ?? 0)))
  earned = recordRun(wardrobe, g, { rivalScore: party.active || !rival ? undefined : total(rival) })
  save('pb-wardrobe', saveable(wardrobe))
}
let clip: Clip | undefined
// The end card wears whatever the player is wearing.
async function portrait() {
  const image = new Image()
  const cell = ['showman', 'pirate', 'astronaut', 'imp'].indexOf(wardrobe.outfit)
  image.src = cell < 0 ? '/lookout.webp' : costumes
  await image.decode()
  if (cell < 0) return image
  const canvas = document.createElement('canvas')
  canvas.width = image.width / 2
  canvas.height = image.height / 2
  canvas.getContext('2d')!.drawImage(image, (-cell % 2) * canvas.width, -(cell >> 1) * canvas.height)
  return canvas
}
async function watch(g: Game, i: number, film = false) {
  const frames = replay(g),
    before = frames[i],
    after = frames[i + 1],
    a = g.actions[i],
    run = epoch,
    points = total(after) - total(before),
    // One's own heist sounds the way it did when the chips were on it.
    { plain } = cheer(before, after, g === game ? rode : null)
  close()
  watching = true
  busy = true
  clip = undefined
  if (a.type === 'drop') lane = a.lane
  if (a.type === 'volley') wide = a.wide
  if ('rail' in a) rail = a.rail
  display(before)
  digits(total(before))
  let failed = false
  try {
    if (film) {
      const hero = await portrait().catch(() => undefined)
      const meta = {
        bandit: hero,
        reduced,
        title: g.mode ? titles[g.mode] : 'Pin Bandits',
        score: total(g),
        venue: site(g.seed),
      }
      const lines = after.events.slice(before.events.length).map((e) => [e.label, e.points] as const)
      const audio = sound.stream()
      if (after.paths.length) {
        let tape: ReturnType<typeof record> | undefined
        try {
          await animate(before, after, {
            plain,
            slow: true,
            onFrame: (canvas) => {
              tape ??= record({ ...meta, canvas, audio })
              tape.frame()
            },
          })
          clip = await tape?.stop()
        } catch (e) {
          tape?.cancel()
          throw e
        }
      } else {
        const card = playCard({ ...meta, lines, plain })
        const tape = record({ ...meta, canvas: card.canvas, audio })
        try {
          await Promise.all([card.play(() => tape.frame()), animate(before, after, { plain })])
          clip = await tape.stop()
        } catch (e) {
          tape.cancel()
          throw e
        }
      }
    } else await animate(before, after, { plain, slow: true })
  } catch (e) {
    if (!film) throw e
    console.warn('Clip failed', e)
    failed = true
  }
  if (run !== epoch) return
  toast('Replay • +' + points)
  if (!film) await new Promise((r) => setTimeout(r, 650))
  if (run !== epoch) return
  busy = false
  watching = false
  lastInput = performance.now()
  digits(total(game))
  stats(game)
  if (!film) result()
  else if (clip && !failed) filmed()
  else {
    result()
    toast('This browser could not save a video. Share the replay link instead.')
  }
}
let film = ''
function filmed() {
  if (!clip) return
  URL.revokeObjectURL(film)
  film = URL.createObjectURL(clip.blob)
  pop(
    `<h2>Your highlight</h2><video id="film" controls playsinline loop src="${film}" aria-label="Highlight video"></video>
    <div class="actions">${typeof navigator.share === 'function' ? btn('clip-share', icon('Share2') + ' Share', 'red') : ''}${btn('clip-save', icon('Download') + ' Save video')}</div>
    <p>Video too big for the chat? Send the replay link.</p>${btn('share', 'Replay link')}${btn('back', 'Back to results')}`,
    'film',
    false,
  )
}
function share() {
  const url = (localGame ? '' : location.href.split('#')[0]) + encode(game)
  pop(
    `<h2>Challenge friends</h2>${localGame ? '<p>Send this code to a friend with the game. Open Settings → Challenge code to play it.</p>' : ''}<p>I cracked the vault for ${total(game)}. Your move.</p><label><input type="checkbox" id="spoiler"> Include bonus name</label><input readonly id="url" aria-label="Challenge link" value=""><div class="actions">${typeof navigator.share === 'function' ? btn('native', 'Share', 'red') : ''}${btn('copy', localGame ? 'Copy code' : 'Copy link')}</div><p id="copied"></p>${btn('back', 'Back to results')}`,
    'share',
  )
  ;($('#url') as HTMLInputElement).value = url
}
async function send(native: boolean) {
  const field = $('#url') as HTMLInputElement
  const detail = ($('#spoiler') as HTMLInputElement).checked ? ' with ' + titles[game.mode!] : ''
  const text = 'I cracked the vault for ' + total(game) + detail + '. Your move.'
  try {
    if (native)
      await navigator.share(
        localGame
          ? { title: 'Pin Bandits', text: text + ' ' + field.value }
          : { title: 'Pin Bandits', text, url: field.value },
      )
    else {
      await navigator.clipboard.writeText(detail ? text + ' ' + field.value : field.value)
      $('#copied').textContent = 'Copied!'
    }
  } catch {
    field.select()
    $('#copied').textContent = 'Select and copy the text above.'
  }
}
function clearHash(to = location.href.split('#')[0]) {
  try {
    history.replaceState(null, '', to)
  } catch {
    /* local documents may restrict URL updates */
  }
}
const closet = () =>
  wardrobePanel(wardrobe) +
  `<div class="actions">${btn('fence', 'The Fence • balls and cabinets', 'red')}</div>`
function leaving(then: string) {
  const on = bank.chips(vault.ride!.stake * (vault.ride!.raised ? 2 : 1))
  pop(
    `<h2>Leave heist?</h2><p>Your ${on} chips stay in the vault.</p>` +
      btn('close', 'Keep playing', 'red') +
      btn('forfeit:' + then, 'Leave ' + on + ' behind', 'minor'),
    'exit',
  )
}
async function crate() {
  const prize = bank.openCrate(vault)
  if (!prize) return
  // Settled before the lid moves, so closing the page cannot reroll it.
  bankSave()
  const ware = prize.ware,
    run = epoch
  busy = true
  pop('<h2>Loot crate</h2><div id="crate"></div>', 'crate', false)
  try {
    await openScene(
      $('#crate'),
      {
        rarity: prize.rarity,
        title: ware ? ware.name : bank.chips(prize.chips) + ' chips',
        detail: ware ? (ware.kind === 'ball' ? 'New ball' : 'New cabinet finish') : 'Straight into your bank',
        art: ware ? wareArt(ware) : chipIcon(),
      },
      { reduced },
    )
  } finally {
    if (run === epoch) busy = false
  }
  if (run !== epoch || modal !== 'crate') return
  HUD(game)
  dialog.insertAdjacentHTML(
    'beforeend',
    `<div class="actions">${ware ? btn('use:' + ware.id, 'Use it', 'red') : ''}${vault.crates ? btn('crate', `Open another (${vault.crates})`, ware ? '' : 'red') : ''}${btn('close', 'Done')}</div>${btn('odds', 'Crate odds', 'minor')}`,
  )
}
// ---- The save page --------------------------------------------------------------
let from = '',
  offered: Save | undefined
/** The save that was here before the last one was brought back. */
function before(): (Save & { then: string }) | undefined {
  try {
    const old = JSON.parse(read('pb-undo') ?? ''),
      chips = JSON.stringify(old.bank)
    if (bank.health(chips) === 'ok')
      return { ...old, bank: bank.load(chips), wardrobe: loadWardrobe(JSON.stringify(old.wardrobe)) }
  } catch {
    /* nothing to undo */
  }
}
/** Changes with every heist that is bought or finished, and with nothing else. */
const played = (b: bank.Bank) => b.heists + ':' + b.seen.at(-1)
/** The way back, if nothing was played on the save brought back last. Whoever
 * pastes the wrong save first must not lose their own with the second. */
function wayBack() {
  const old = before()
  return old?.then === played(vault) ? old : undefined
}
/** Stores the way back, but only if what comes next fits in this browser too. */
function secure(next: Save) {
  const old = wayBack() ?? { day: bank.today(), bank: vault, wardrobe, run: lastRun() }
  const text = JSON.stringify({ ...old, then: played(next.bank) })
  const room = JSON.stringify([next, vault.antes]).length + 100
  try {
    localStorage.getItem('pb-undo')
  } catch {
    // Blocked storage: this visit lives in memory alone.
    save('pb-undo', text)
    return true
  }
  try {
    localStorage.setItem('pb-undo', text + ' '.repeat(room))
  } catch {
    return false
  }
  save('pb-undo', text)
  return true
}
function savePage(said?: string) {
  if (outdated) {
    pop(outdatedPanel(), 'outdated')
    return
  }
  if (modal !== 'save') from = modal
  offered = undefined
  pop(savePanel({ said, undo: before()?.bank.chips, party: party.active, unread: !!unread() }), 'save')
}
function leaveSave() {
  if (from === 'intro') pop(intro(vault), 'intro')
  else if (from === 'unread') pop(unreadPanel(found[0] === 'broken', found[1] === 'broken'), 'unread')
  else if (from === 'bank' || from === 'options') go(from)
  else {
    modal = ''
    go('close')
  }
}
async function copyOut(text: string) {
  const field = $('#copy') as HTMLTextAreaElement,
    line = $('#copied')
  try {
    await navigator.clipboard.writeText(text)
    field.hidden = true
    line.textContent = 'Copied. Paste it into your notes or a message to yourself.'
  } catch {
    field.value = text
    field.hidden = false
    field.select()
    line.textContent = 'Copy the text above and paste it into your notes or a message to yourself.'
  }
  line.scrollIntoView({ block: 'nearest' })
}
/** Everything a player owns is swapped at once. Antes belong to parties joined
 * from this device, so they stay. */
function replace(next: Save) {
  vault = { ...next.bank, antes: vault.antes }
  Object.assign(wardrobe, next.wardrobe)
  // The heist first: another tab picks it up when it hears of the bank.
  save('pb-run', JSON.stringify(next.run ?? null))
  save('pb-wardrobe', saveable(wardrobe))
  bankSave()
  // A challenge that is over must not come up again.
  if (rival && game.phase === 'done') clearHash()
  // Whoever has a save has met the game.
  if (from === 'intro') save('pb-intro', '1')
  if (from === 'intro' || from === 'unread') from = ''
  suspended = undefined
  skin()
  begin()
  // A heist that was closed on its last shot shows its receipt first.
  if (game.phase === 'done') toast('Your save is back')
  else {
    modal = 'save'
    savePage(`Done. You have ${vault.chips.toLocaleString('en-US')} chips.`)
  }
}
function saving(what?: string) {
  if (what === 'copy') void copyOut(pack({ bank: vault, wardrobe, run: lastRun() }))
  else if (what === 'unread')
    // Antes are listed by the code of the party room, and that is nobody's business.
    void copyOut(unread().replace(/("antes":\{)[^}]*/g, '$1'))
  else if (what === 'read') {
    const got = unpack(($('#paste') as HTMLTextAreaElement).value)
    if (typeof got === 'string') {
      $('#refused').textContent = got
      return
    }
    offered = got
    const old = before()?.bank.chips
    pop(comparePanel(got, { bank: vault, wardrobe }, wayBack() ? { kept: old } : { gone: old }), 'save')
  } else if (what && (party.active || sealed('pb-bank'))) savePage()
  else if (what === 'take' && offered) {
    if (secure(offered)) replace(offered)
    else savePage('This browser has no room left, so nothing was changed.')
  } else if (what === 'undo' && before()) {
    offered = before()
    pop(comparePanel(offered!, { bank: vault, wardrobe }, { undo: true }), 'save')
  } else if (what === 'back' && offered && before()) {
    forget('pb-undo')
    replace(offered)
  } else savePage()
}
/** A nudge is spent, by button, key or a tap on the glass alike. It is written down for all
 * three, so that a refresh never buys a second try. */
function nudged(direction: -1 | 1, glass: boolean) {
  if (pending) pending.book([...pending.actions, { ...pending.drop, nudge: direction }])
  $(`[data-cmd="nudge:${direction}"]`)?.classList.add('hit')
  const count = $('.saves span')
  if (count) count.firstChild!.textContent = saveCount(nudgesLeft(game) - 1)
  // The chip table has never jolted under a tap on its glass.
  if (glass && !frame) return
  app.classList.add('nudged')
  navigator.vibrate?.(18)
  setTimeout(() => app.classList.remove('nudged'), 260)
}
/** Aiming is for whoever has a Drop button in front of them. */
const aiming = () => !!document.querySelector('[data-cmd="drop"]')
/** Whether a plan for balls still to come is pencilled in. Nothing points anywhere else then. */
const pencilled = () => !!document.querySelector('.tabs .pencil')
function go(id: string) {
  if (id === 'skip') {
    // While a save is on offer this button says what the ball will get if it is left.
    if (board.keep()) return
    board.skip()
    skipRoom($('#room'))
    return
  }
  if (id === 'resume') {
    close()
    board.resume()
    sound.resume()
    return
  }
  if (id.startsWith('nudge:')) {
    if (live) board.nudge(id.endsWith('-1') ? -1 : 1)
    return
  }
  // A plan that plays itself can be held while a ball falls.
  if (busy && id !== 'today:hold') return
  // A ball that only runs again to be looked at keeps nobody waiting.
  if (!busy) board?.skip()
  // A press that came just too late for a save was not meant for the rail of the next drop.
  if ((id === 'left' || id === 'right') && performance.now() - gone < 700) return
  if (id !== 'drop') sound.play('click')
  const [cmd, arg, num] = id.split(':')
  switch (cmd) {
    case 'close':
      if (modal === 'save') {
        leaveSave()
        break
      }
      if (modal === 'intro') save('pb-intro', '1')
      if (game.phase === 'done') result()
      else if (game.phase === 'doors') present(game)
      else {
        // Whoever came for today's vault or a night's job has never seen the game that is under it.
        const came = ['paper', 'wire', 'waits', 'job'].includes(modal) && !frame && !preview.visited()
        close()
        if (came) welcome()
      }
      if (invited) party.open(invited)
      invited = ''
      break
    case 'save':
      saving(arg)
      break
    case 'reload':
      // The invite left the address at boot, and the newer page needs it.
      if (invited) history.replaceState(null, '', '#party.' + invited)
      location.reload()
      break
    case 'drop': {
      // The space bar does what the button does, so it needs one on the table, and not one
      // that came up this very moment.
      if (!aiming() || $('#controls').classList.contains('fresh')) break
      // What falls is what this table shows. A line pencilled in in another tab is not on it.
      const to = game.phase === 'setup' ? frame?.aim?.(game, lane, rail) : undefined,
        nudge = to?.lane === lane && to.rail === rail ? to.nudge : undefined
      void act(
        side(game)
          ? { type: 'volley', rail, wide }
          : { type: 'drop', lane, rail, ...(nudge === undefined ? {} : { nudge }) },
      )
      break
    }
    case 'wide':
    case 'tight':
      wide = cmd === 'wide'
      display(game)
      break
    case 'left':
    case 'right':
      rail = cmd === 'left' ? -1 : 1
      frame?.pointed?.(game)
      display(game)
      break
    case 'quiet':
      void act({ type: 'quiet' })
      break
    case 'chase':
      void act({ type: 'chase' })
      break
    case 'party':
      party.open()
      break
    case 'bank':
      pop(bankPanel(vault), 'bank')
      break
    case 'odds':
      pop(oddsPanel(vault), 'odds')
      break
    case 'fence':
      pop(fencePanel(vault), 'fence')
      break
    case 'stake':
      if (!staking(game)) break
      bank.step(vault, arg === '1' ? 1 : -1)
      bankSave()
      HUD(game)
      break
    case 'raise':
      if (!riding() || game.phase !== 'doors' || !bank.raise(vault)) break
      bankSave()
      sound.play('coin')
      HUD(game)
      present(game)
      break
    case 'daily': {
      const gift = bank.claimDaily(vault)
      if (!gift) break
      bankSave()
      sound.play('win')
      HUD(game)
      pop(bankPanel(vault), 'bank')
      toast(
        [gift.chips ? '+' + bank.chips(gift.chips) + ' chips' : '', gift.crate ? 'A crate' : '']
          .filter(Boolean)
          .join(' and '),
      )
      break
    }
    case 'topup':
      bank.topUp(vault)
      bankSave()
      sound.play('coin')
      close()
      HUD(game)
      break
    case 'crate':
      void crate()
      break
    case 'buy':
    case 'use': {
      if (!(cmd === 'buy' ? bank.buy(vault, arg) : bank.use(vault, arg))) break
      bankSave()
      sound.play(cmd === 'buy' ? 'win' : 'lock')
      skin()
      HUD(game)
      if (physical(game)) showBoard(game)
      const at = dialog.scrollTop
      pop(fencePanel(vault), 'fence')
      dialog.scrollTop = at
      break
    }
    case 'forfeit':
      bank.abandon(vault)
      bankSave()
      go(id.slice(8))
      break
    case 'places':
      pop(
        frame?.park
          ? places(
              site(game.seed),
              '',
              true,
              `This heist picks its own location. ${frame.park} to choose yours.`,
            )
          : places(site(game.seed), read('pb-venue') ?? '', party.active),
        'places',
      )
      break
    case 'venue':
      if (party.active || frame?.park) break
      if (vault.ride) {
        leaving(id)
        break
      }
      save('pb-venue', arg)
      suspended = undefined
      rival = undefined
      clearHash()
      fresh(start(randomSeed()))
      toast(venues[site(game.seed)].name)
      break
    case 'wardrobe':
      pop(closet(), 'wardrobe')
      break
    case 'wear':
    case 'trail': {
      equip(wardrobe, arg)
      save('pb-wardrobe', saveable(wardrobe))
      const at = dialog.scrollTop
      pop(closet(), 'wardrobe')
      dialog.scrollTop = at
      bandit.show({ phase: game.phase, venue: site(game.seed), outfit: wardrobe.outfit })
      bandit.react('cheer')
      if (physical(game)) showBoard(game)
      break
    }
    case 'clip':
      void watch(arg === 'you' ? game : rival!, Number(num), true)
      break
    case 'clip-save':
      if (clip) saveClip(clip)
      break
    case 'clip-share':
      if (clip)
        void shareClip(clip, 'I cracked the vault for ' + total(game) + '. Your move.').catch(() =>
          toast('Save the video, then send it from your photos.'),
        )
      break
    case 'choose':
      void act({ type: 'choose', mode: arg as Mode })
      break
    case 'practice':
      pop(doors(game, true), 'practice', game.phase !== 'done')
      if (game.phase === 'done') dialog.insertAdjacentHTML('beforeend', btn('back', 'Back to results'))
      break
    case 'try':
      stepAside(true)
      suspend()
      fresh(start(randomSeed(), arg as Mode))
      break
    case 'guide':
      pop(frame?.guide?.() ?? guide(!!preview.ticket()), 'guide')
      break
    case 'keys':
      pop(keys(game), 'keys')
      break
    case 'join': {
      const field = $('#code') as HTMLInputElement
      const hash = field.value.match(/#pb[0-9]+[.][a-z0-9]+[.][a-zA-Z0-9!_~-]+z/)?.[0]
      if (vault.ride || frame?.park) {
        $('#invalid').textContent = vault.ride
          ? 'Finish your heist first. Your buy-in is on the table.'
          : frame!.park + ' first.'
        break
      }
      try {
        if (!hash) throw Error()
        rival = decode(hash)
        suspended = undefined
        fresh(start(rival.seed))
        try {
          history.replaceState(null, '', hash)
        } catch {
          /* local documents may restrict URL updates */
        }
        toast('Rival score • ' + total(rival))
      } catch {
        $('#invalid').textContent = 'Invalid or outdated code. Copy the complete code and try again.'
      }
      break
    }
    case 'options':
      pop(
        `<h2>Settings</h2><div class="switches"><label><input type="checkbox" id="music" ${sound.music ? 'checked' : ''}> Music</label><label><input type="checkbox" id="effects" ${sound.effects ? 'checked' : ''}> Sound effects</label><label><input type="checkbox" id="motion" ${reduced ? 'checked' : ''}> Reduce motion</label></div><label for="code">Challenge code</label>
  <input type="text" id="code" placeholder="Paste a code or link" autocomplete="off" maxlength="1024">
  <p id="invalid" role="status"></p>${btn('join', 'Start challenge', 'red')}<p>Starts a new heist against your friend.</p><div class="actions">${btn('guide', 'How to play')}${btn('practice', 'Practice')}</div>${desk.parked()}<div class="actions">${btn('save', 'Your save')}${wayOut()}</div><div class="actions">${btn('lab', icon('FlaskConical') + ' Lab')}</div>`,
        'options',
      )
      break
    case 'lab': {
      // A buy-in on the table or a party round comes first.
      const shut = vault.ride ? 'stake' : party.active || party.waiting ? 'party' : ''
      const heist = shut || !arg ? undefined : labPick(arg, cabinet, () => go('lab'))
      if (heist) cabinet.play(heist)
      else pop(labPanel(shut, !!preview.ticket()), 'lab')
      // The list was drawn over the button that asked for it. Keep a keyboard in it.
      if (!heist) dialog.querySelector<HTMLElement>(arg?.startsWith('feel-') ? '.feel .on' : '.red')?.focus()
      break
    }
    case 'frame':
      if (frame && Object.hasOwn(frame.on, arg)) frame.on[arg]()
      break
    case 'job':
      // Like the Lab, the Job waits for a buy-in on the table or a party round.
      desk.go(arg, num, frame ? '' : vault.ride ? 'stake' : party.active ? 'party' : '')
      break
    case 'preview':
      preview.go(arg)
      break
    case 'today':
      if (arg === 'open') {
        come()
        arrived = undefined
        // Its door on the front page is under the paper it opens.
        if (modal === 'preview') close()
        if (shut()) toast(shut())
      }
      today.go(id.slice(6))
      break
    case 'leave':
      if (frame?.on.exit) frame.on.exit()
      else if (game.practice || frame) resumePractice()
      else if (riding() && game.phase !== 'done') leaving('fresh')
      else pop('<h2>Leave heist?</h2><p>This run will end.</p>' + btn('fresh', 'New board', 'red'), 'exit')
      break
    case 'fresh':
      suspended = undefined
      if (!waiting) clearHash()
      begin()
      break
    case 'done':
      if (game.practice) resumePractice()
      else
        pop(
          '<h2>Vault closed</h2><p>Heist score • ' +
            total(game) +
            '</p>' +
            btn('fresh', 'New board', 'red') +
            btn('back', 'View results'),
          'done',
          false,
        )
      break
    case 'rematch':
      fresh(start(game.seed, game.practice ? game.mode! : undefined))
      break
    case 'watch':
      void watch(arg === 'you' ? game : rival!, Number(num))
      break
    case 'share':
      share()
      break
    case 'copy':
    case 'native':
      void send(cmd === 'native')
      break
    case 'back':
      result()
      break
  }
}
guard()
app.addEventListener('click', (e) => {
  const el = (e.target as Element).closest<HTMLElement>('[data-cmd]')
  if (!el || !game) return
  // The space bar is for the ball. It would press the menu again if closing a card led
  // back to the button that a finger opened it with.
  if (frame && e.detail) el.blur()
  // Skip comes up under the thumb that pressed Drop. The second half of a double tap is
  // not a skip, and where one nudge has to last the heist it would cost that one.
  if (frame && el.dataset.cmd === 'skip' && e.detail && performance.now() - dropped < 400) return
  // Drop and the rail come back under a finger that was only hurrying the kit's count along.
  if (frame && e.detail && pressed <= lastInput && el.matches('.launch, .tilt *')) return
  // And where Crack it now or Hold was. A double tap keeps to its spot.
  const off = Math.hypot(e.clientX - settling.at.x, e.clientY - settling.at.y)
  if (e.detail && performance.now() < settling.until && off < 24) return
  go(el.dataset.cmd!)
})
// Nudges answer on press. The matching click arrives after the one nudge is spent.
app.addEventListener('pointerdown', (e) => {
  const el = (e.target as Element).closest<HTMLElement>('[data-cmd^="nudge:"]')
  if (el) go(el.dataset.cmd!)
})
document.addEventListener('pb-sound', (e) => sound.play((e as CustomEvent<string>).detail))
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => sound.unlock(), { capture: true })
addEventListener(
  'pointerdown',
  ({ clientX: x, clientY: y }) => {
    pressed = performance.now()
    spot = { x, y }
  },
  { capture: true },
)
dialog.oncancel = (e) => {
  e.preventDefault()
  const out = dialog.querySelector<HTMLElement>('.close, [data-cancel]')
  if (out) go(out.dataset.cmd!)
}
app.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement
  if (el.id === 'motion') {
    reduced = el.checked
    save('pb-motion', reduced ? '1' : '0')
    app.classList.toggle('still', reduced)
    if (physical(game)) display(game)
  }
  if (el.id === 'music') sound.setMusic(el.checked)
  if (el.id === 'effects') sound.setEffects(el.checked)
})
// Whoever walks the buttons with Tab presses them with Space. For everybody else Space
// is Drop, also when a click or a closed card has left the focus on a button.
let walking = false
/** Nobody else needs a ring round what has the focus. Safari would draw one after a tap as well. */
function walk(on: boolean) {
  walking = on
  document.documentElement.classList.toggle('walking', on)
}
addEventListener('pointerdown', () => walk(false), true)
// Before the party, which keeps its keys to itself.
addEventListener('keydown', (e) => e.key === 'Tab' && walk(true), true)
document.addEventListener('keydown', (e) => {
  if (party.isOpen()) return
  if (live && !dialog.open && ['ArrowLeft', 'ArrowDown', 'ArrowRight'].includes(e.key)) {
    if (e.key === 'ArrowDown' && !game.physics) return
    e.preventDefault()
    if (e.repeat) return
    if (e.key === 'ArrowDown') board.keep()
    else board.nudge(e.key === 'ArrowLeft' ? -1 : 1)
    return
  }
  if (e.key === 'Escape' && !dialog.open && !busy && game) {
    e.preventDefault()
    go('options')
    return
  }
  if (e.repeat && ['Enter', ' '].includes(e.key)) {
    e.preventDefault()
    return
  }
  if (
    !game ||
    dialog.open ||
    busy ||
    !physical(game) ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey ||
    e.target instanceof HTMLSelectElement
  )
    return
  if (/^[1-5]$/.test(e.key) && aiming() && !side(game) && !chuteShut(game, Number(e.key) - 1)) {
    lane = Number(e.key) - 1
    picked = true
    frame?.pointed?.(game)
    display(game)
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    if (aiming()) go(e.key === 'ArrowLeft' ? 'left' : 'right')
  }
  if (e.key === ' ' && !(walking && e.target instanceof HTMLButtonElement)) {
    e.preventDefault()
    if (e.target instanceof HTMLButtonElement) e.target.blur()
    go('drop')
  }
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) sound.pause()
  else if (modal !== 'pause') sound.resume()
  if (document.hidden && game && physical(game) && busy && !dialog.open) {
    board.pause()
    pop('<h2>Paused</h2>' + btn('resume', 'Resume', 'red'), 'pause', false)
  }
})
/** Somebody came for the preview. Its ticket hangs on the cabinet from now on. */
function enter() {
  preview.visit()
  go('preview')
}
/** Somebody came for today's vault, and from now on its ticket hangs there as well. */
const come = () => read('pb-vault') ?? save('pb-vault', '{}')
/** Nobody else is told of it, and no league is asked. */
const been = () => preview.visited() || today.known() || read('pb-vault') != null
const met = () => read('pb-intro') || vault.heists || vault.ride
function welcome() {
  if (!met() && !frame && !dialog.open && !party.active) pop(intro(vault), 'intro')
}
/** An invite that waits for the introduction or a word about the save. */
let invited = ''
async function boot() {
  await initPhysics()
  board = await createBoard($('#board'), (n, glass) => {
    // A tap on the glass is a loose way to point, and never rubs out a pencilled line.
    if (glass && pencilled()) return
    if (game && !busy && physical(game) && !side(game)) {
      lane = n
      picked = true
      frame?.pointed?.(game)
      display(game)
    }
  })
  $('#load').remove()
  app.classList.toggle('still', reduced)
  skin()
  const invite = party.takeInvite()
  desk.mail()
  // This address is a door and not a place, so it is gone before the first board reads it.
  const called =
    calls(location.hash) || (front && !location.hash && !invite && !today.waiting() && !desk.back())
  if (called) clearHash()
  // Read before another table is laid, which would end the visit. An address goes first,
  // and so does a heist with chips on it.
  const visit = labBack(cabinet, () => go('lab'))
  begin()
  if (!location.hash && !riding() && game.phase !== 'done') visit?.()
  if (called) enter()
  if (location.hash === '#job') go('job:resume')
  // A night's job put down half way is what somebody at the plain address has come back for,
  // and tonight's is for whoever has done one before.
  else if (!location.hash && !invite && !frame && !dialog.open && !vault.ride && !today.waiting()) {
    const left = desk.back()
    if (left) pop(left, 'waits', false)
    else desk.meet()
  }
  party.init({
    launch(seed, actions) {
      stepAside()
      suspended = undefined
      rival = undefined
      earned = []
      let g = start(seed)
      for (const a of actions) g = advance(g, a)
      fresh(g)
      partyBoard = seed
      bank.know(vault, seed)
      bankSave()
    },
    home() {
      const old = partyBoard
      partyBoard = -1
      // A frame's heist hides the round just as practice does.
      if (game.practice || frame) {
        if (suspended?.game.seed === old) suspended = undefined
        return
      }
      if (game.seed !== old) return
      rival = undefined
      // `suspended` is empty here, so this is a new board unless a kept heist waits.
      resumePractice()
    },
    ante(match, amount) {
      const paid = bank.ante(vault, match, amount)
      if (!paid) return
      bankSave()
      sound.play('coin')
      purseChanged()
    },
    collect(match, amount) {
      const known = typeof vault.antes[match] === 'number'
      const got = bank.collect(vault, match, amount)
      if (!known) return
      bankSave()
      if (got) sound.play('coin')
      purseChanged()
    },
    toast,
    reduced: () => reduced,
    venueName: (seed) => venues[site(seed)].name,
  })
  // Somebody new sees the game explained once, even on the way to a friend's
  // room. Today's vault explains itself, to those who came for it.
  const linked = addressed(location.hash)
  if (linked) come()
  const lost = ['pb-bank', 'pb-wardrobe'].filter((_, i) => found[i] === 'broken')
  // Whoever has only ever been here for today's vault is not met by another game.
  const came = linked || (!frame && !dialog.open && !met() && today.known())
  if (outdated || lost.length) {
    // A word about the save comes before everything else.
    invited = invite ?? ''
    // Saving sets the unreadable text aside, so it is told only once.
    if (lost.includes('pb-bank')) bankSave()
    if (lost.includes('pb-wardrobe')) save('pb-wardrobe', saveable(wardrobe))
    pop(
      outdated ? outdatedPanel() : unreadPanel(found[0] === 'broken', found[1] === 'broken'),
      outdated ? 'outdated' : 'unread',
    )
    if (been()) void today.boot(false)
  } else if (came || today.waiting()) {
    arrived = !linked && (frame || riding()) ? game.seed : undefined
    void today.boot(linked, came).then((there) => {
      arrived = undefined
      if (!there && !linked) welcome()
    })
    if (invite) party.open(invite)
  } else {
    if (!met() && !frame && !dialog.open && !party.active) {
      invited = invite ?? ''
      welcome()
    } else if (invite) party.open(invite)
    if (been()) void today.boot(false)
  }
  window.onhashchange = (e) => {
    if (addressed(location.hash)) {
      go('today:open')
      // The job keeps its address until today's vault has its table.
      if (e.oldURL.endsWith('#job')) clearHash(e.oldURL)
      return
    }
    const code = party.takeInvite()
    desk.mail()
    if (code) party.open(code)
    else if (calls(location.hash)) {
      // A job or a friend's challenge that stood in the address stays there.
      clearHash(e.oldURL)
      enter()
      void today.boot(false)
    } else if (location.hash === '#job') go('job:resume')
    else if (location.hash && !party.active) begin()
  }
}
boot().catch((e) => {
  console.error(e)
  app.textContent = 'Could not open the vault. Reload to try again.'
})
