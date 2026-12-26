import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/lilita-one/latin-400.css'
import '@fontsource/rye/latin-400.css'
import './style.css'
import { createBoard } from './board'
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
import { icon, button as btn, doors, meters, guide, keys, records, total, places } from './panels'
import { site, venues } from './tricks'
import { sound } from './sound'
import { canRecord, playCard, record, saveClip, shareClip, type Clip } from './clips'
import { party } from './party'
import * as bank from './bank'
import { cheer } from './cheer'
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
 <div id="toast" role="status"></div>
 <dialog aria-labelledby="headline"></dialog>`

let board: Awaited<ReturnType<typeof createBoard>>
let game: Game, rival: Game | undefined, suspended: Game | undefined
let busy = false,
  watching = false,
  lane = 2,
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
const riding = () => !!vault.ride && !game.practice && !party.active && vault.ride.seed === game.seed
const staking = (g: Game) => !g.practice && !party.active && g.phase === 'setup' && g.step === 0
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
  const h = dialog.querySelector('h2')
  if (h) h.id = 'headline'
  // A key meant for the last ball must not find a door or Double down in focus.
  const lead = kind === 'doors' ? h : null
  if (lead) {
    lead.tabIndex = -1
    lead.autofocus = true
    // Nor scroll the card away under itself.
    lead.onkeydown = (e) => {
      if (e.key === ' ') e.preventDefault()
    }
  }
  if (!dialog.open) dialog.showModal()
  lead?.focus({ preventScroll: true })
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
  to = window.setTimeout(() => $('#toast').classList.remove('up'), 1700)
}
const side = (g: Game) => ['getaway', 'gold'].includes(g.phase)
const ledger = (g: Game) => read(key(g))?.split('/')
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
  const [first, best] = ledger(g) ?? ['', '—']
  roll(total(g))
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
          : titles[g.mode!] || 'Vault open'
  const count = setup ? 4 - g.step : q ? 7 - g.step : 0
  const goal = setup
    ? 'Tag symbols. Choose your bonus after four drops.'
    : q
      ? 'Lock all three of one kind for +100.'
      : volley
        ? 'Hit all three symbols for +100.'
        : ''
  const track = setup || q || volley
  const balls = Array.from(
    { length: q ? 3 : 4 },
    (_, i) => `<b class="${i < count ? 'full' : ''}"></b>`,
  ).join('')
  // The buy-in is paid as the first ball leaves, so the strip makes way for the meters.
  const buying = staking(g) && !busy
  $('#tracker').innerHTML = buying
    ? stakeStrip(vault, g.seed)
    : `
  <div class="roundname"><div class="caption">${label}</div>${count ? `<div class="balls" aria-label="${count} drops left">${balls}</div>` : ''}</div>
  ${track ? `<button class="meters" data-cmd="keys" aria-label="Bonus keys">${meters(g.tags, g.hits, !setup)}</button>` : ''}
  ${setup ? `<button class="openlist" data-cmd="keys">${icon('LockKeyhole')} ${unlocked(g.tags).length} / 6 unlocked</button>` : ''}
  <p class="goal">${goal}</p>`
  $('#controls').innerHTML = busy
    ? `<div class="wait">${live ? `<div class="nudges">${btn('nudge:-1', icon('ArrowLeft'), '', 'aria-label="Nudge left"')}<span>Nudge<kbd>← →</kbd></span>${btn('nudge:1', icon('ArrowRight'), '', 'aria-label="Nudge right"')}</div>` : ''}${btn('skip', icon('SkipForward') + ' Skip', 'skip')}</div>`
    : !moving
      ? `<p class="roommsg">${roomHint[g.phase] ?? ''}</p>${btn('leave', g.practice ? 'Exit practice' : 'Exit heist', 'minor')}`
      : `${g.phase === 'getaway' ? `<div class="variants">${btn('wide', 'Wide', wide ? 'on' : '', `aria-pressed="${wide}"`)}${btn('tight', 'Tight', wide ? '' : 'on', `aria-pressed="${!wide}"`)}${btn('quiet', 'Quiet Crack')}${btn('chase', icon('Car') + ' Pursuit')}</div>` : ''}
  <div class="tilt">${btn('left', icon('ArrowLeft'), rail === -1 ? 'on' : '', `aria-label="Tilt left" aria-pressed="${rail === -1}"`)}
    <span>Rail</span>${btn('right', icon('ArrowRight'), rail === 1 ? 'on' : '', `aria-label="Tilt right" aria-pressed="${rail === 1}"`)}</div>
  ${btn('drop', volley ? 'Launch' : 'Drop', 'launch')}
  ${g.practice ? btn('leave', 'Exit practice', 'mini') : ''}`
  app.dataset.phase = g.phase
  app.dataset.venue = String(site(g.seed))
  app.classList.toggle('flight', busy)
  app.classList.toggle('nonboard', !moving)
  app.classList.toggle('practice', g.practice)
  app.classList.toggle('staking', buying)
  $('.scorebox').classList.toggle('gift', !!vault.crates || bank.dailyReady(vault))
  app.classList.toggle('volley', g.phase === 'getaway')
  bandit.show({ phase: g.phase, venue: site(g.seed), outfit: wardrobe.outfit })
  sound.mood(g.phase, site(g.seed))
}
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
    const ride = riding() ? vault.ride : null
    pop(
      doors(g, false, ride ? doubler(vault, g) : '', (door) => doorOdds(ride, g, door)),
      'doors',
      false,
    )
  } else if (g.phase === 'done') result()
  else display(g)
}
function showBoard(g: Game) {
  $('#board').hidden = false
  $('#room').hidden = true
  board.show({
    seed: g.seed,
    step: Math.min(g.step, 8),
    lanes: side(g) ? volleyLanes(g.phase, wide) : [lane],
    rail,
    tags: g.tags,
    hits: g.hits,
    gold: g.phase === 'gold' ? g.gold : -1,
    theme: g.phase === 'doors' ? 'setup' : g.phase,
    reduced,
    trail: trailColors(wardrobe),
    ball: vault.ball,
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
function fresh(g: Game) {
  epoch++
  if (busy) {
    board.skip()
    skipRoom($('#room'))
  }
  close()
  board.resume()
  if (!document.hidden) sound.resume()
  game = g
  receipt = undefined
  rode = riding() ? vault.ride : null
  earned = []
  party.screen(g.practice ? -1 : g.seed)
  lane = 2
  rail = 1
  wide = true
  watching = false
  busy = false
  live = false
  digits(total(g))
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
  // A friend's challenge replaces the board. It cannot replace a live round.
  if (location.hash && !party.active) {
    try {
      rival = decode(location.hash)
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
  if (rival) toast('Rival score • ' + total(rival))
}
function resumePractice() {
  const saved = suspended
  suspended = undefined
  if (saved) fresh(saved)
  else begin()
}
let earned: ReturnType<typeof recordRun> = []
function result() {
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
      },
      {
        live,
        slow: show.slow,
        onFrame: show.onFrame,
        onFX: (fx) => {
          if (!fx.skipped) sound.play(fx.kind, { pan: fx.x / 300 - 1 })
          if (fx.kind === 'tag') bandit.react('tag')
          if (fx.kind === 'nudge') bandit.react('nudge')
        },
      },
    )
  }
  if (!physical(before) && before.phase !== 'doors')
    await reveal($('#room'), before, after, reduced, show.plain)
  return 0
}
let lastInput = 0
// The staked ball in the air. A nudge is written down the moment it lands.
let pending: { seed: number; actions: Action[]; drop: Extract<Action, { type: 'drop' }> } | undefined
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
  busy = true
  live = before.phase === 'setup' && a.type === 'drop'
  pending =
    live && staked && a.type === 'drop' ? { seed: before.seed, actions: before.actions, drop: a } : undefined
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
  if (staked) log(after.seed, after.actions)
  const added = total(after) - total(before)
  if (after.phase === 'done' && !after.practice) keep(after)
  if (!after.practice) party.publish(after)
  stats(after)
  if (added) gain(added)
  const { show, label, plain, mood } = cheer(before, after, rode)
  // Coins in the air mean chips won.
  const bits = plain ? 'sparks' : 'coins'
  bandit.react(mood)
  if (show) {
    busy = true
    sound.play(show > 1 ? 'fanfare' : 'win')
    await celebrate({ points: added, label, tier: show, reduced })
    if (run !== epoch) return
    busy = false
  } else if (added && physical(before)) {
    burst($('.face'), 0.5, 0.92, bits)
    // The results page would cover the last points in the same instant.
    if (plain && after.phase === 'done') {
      busy = true
      await new Promise((r) => setTimeout(r, 900))
      if (run !== epoch) return
      busy = false
    }
  }
  if (after.phase === 'doors' || after.phase === 'done') {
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
  const news = unlocked(after.tags).filter((m) => !unlocked(before.tags).includes(m))
  if (news.length) {
    toast('Unlocked • ' + news.map((m) => titles[m]).join(' + '))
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
function clearHash() {
  try {
    history.replaceState(null, '', location.href.split('#')[0])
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
  offer: Save | undefined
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
  offer = undefined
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
    offer = got
    const old = before()?.bank.chips
    pop(comparePanel(got, { bank: vault, wardrobe }, wayBack() ? { kept: old } : { gone: old }), 'save')
  } else if (what && (party.active || sealed('pb-bank'))) savePage()
  else if (what === 'take' && offer) {
    if (secure(offer)) replace(offer)
    else savePage('This browser has no room left, so nothing was changed.')
  } else if (what === 'undo' && before()) {
    offer = before()
    pop(comparePanel(offer!, { bank: vault, wardrobe }, { undo: true }), 'save')
  } else if (what === 'back' && offer && before()) {
    forget('pb-undo')
    replace(offer)
  } else savePage()
}
/** Written down for all three ways to nudge, so that a refresh never buys a second try. */
function nudged(direction: -1 | 1) {
  if (pending) log(pending.seed, [...pending.actions, { ...pending.drop, nudge: direction }])
}
function nudge(direction: -1 | 1) {
  if (!board.nudge(direction)) return
  $(`[data-cmd="nudge:${direction}"]`)?.classList.add('hit')
  app.classList.add('nudged')
  navigator.vibrate?.(18)
  setTimeout(() => app.classList.remove('nudged'), 260)
}
function go(id: string) {
  if (id === 'skip') {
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
    if (live) nudge(id.endsWith('-1') ? -1 : 1)
    return
  }
  if (busy) return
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
      else close()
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
    case 'drop':
      void act(side(game) ? { type: 'volley', rail, wide } : { type: 'drop', lane, rail })
      break
    case 'wide':
    case 'tight':
      wide = cmd === 'wide'
      display(game)
      break
    case 'left':
    case 'right':
      rail = cmd === 'left' ? -1 : 1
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
      pop(places(site(game.seed), read('pb-venue') ?? '', party.active), 'places')
      break
    case 'venue':
      if (party.active) break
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
      if (!game.practice && game.phase !== 'done') suspended = game
      fresh(start(randomSeed(), arg as Mode))
      break
    case 'guide':
      pop(guide(), 'guide')
      break
    case 'keys':
      pop(keys(game), 'keys')
      break
    case 'join': {
      const field = $('#code') as HTMLInputElement
      const hash = field.value.match(/#pb[0-9]+[.][a-z0-9]+[.][a-zA-Z0-9!_~-]+z/)?.[0]
      if (vault.ride) {
        $('#invalid').textContent = 'Finish your heist first. Your buy-in is on the table.'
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
  <p id="invalid" role="status"></p>${btn('join', 'Start challenge', 'red')}<p>Starts a new heist against your friend.</p><div class="actions">${btn('guide', 'How to play')}${btn('practice', 'Practice')}</div><div class="actions">${btn('save', 'Your save')}${btn('leave', game.practice ? 'Exit practice' : 'Exit heist', 'minor')}</div>`,
        'options',
      )
      break
    case 'leave':
      if (game.practice) resumePractice()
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
  if (el && game) go(el.dataset.cmd!)
})
// Nudges answer on press. The matching click arrives after the one nudge is spent.
app.addEventListener('pointerdown', (e) => {
  const el = (e.target as Element).closest<HTMLElement>('[data-cmd^="nudge:"]')
  if (el) go(el.dataset.cmd!)
})
document.addEventListener('pb-sound', (e) => sound.play((e as CustomEvent<string>).detail))
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => sound.unlock(), { capture: true })
dialog.oncancel = (e) => {
  e.preventDefault()
  if (dialog.querySelector('.close')) go('close')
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
document.addEventListener('keydown', (e) => {
  if (party.isOpen()) return
  if (live && !dialog.open && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    e.preventDefault()
    if (!e.repeat) nudge(e.key === 'ArrowLeft' ? -1 : 1)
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
  if (/^[1-5]$/.test(e.key) && !side(game)) {
    lane = Number(e.key) - 1
    display(game)
  }
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    go(e.key === 'ArrowLeft' ? 'left' : 'right')
  }
  if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) {
    e.preventDefault()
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
/** An invite that waits for the introduction or a word about the save. */
let invited = ''
async function boot() {
  await initPhysics()
  board = await createBoard(
    $('#board'),
    (n) => {
      if (game && !busy && physical(game) && !side(game)) {
        lane = n
        display(game)
      }
    },
    nudged,
  )
  $('#load').remove()
  app.classList.toggle('still', reduced)
  skin()
  const invite = party.takeInvite()
  begin()
  party.init({
    launch(seed, actions) {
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
      if (game.practice) {
        if (suspended?.seed === old) suspended = undefined
        return
      }
      if (game.seed !== old) return
      rival = undefined
      begin()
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
  // Somebody new sees the game explained once, even on the way to a friend's room.
  const met = read('pb-intro') || vault.heists || vault.ride
  const lost = ['pb-bank', 'pb-wardrobe'].filter((_, i) => found[i] === 'broken')
  if (outdated || lost.length) {
    invited = invite ?? ''
    // Saving sets the unreadable text aside, so it is told only once.
    if (lost.includes('pb-bank')) bankSave()
    if (lost.includes('pb-wardrobe')) save('pb-wardrobe', saveable(wardrobe))
    pop(
      outdated ? outdatedPanel() : unreadPanel(found[0] === 'broken', found[1] === 'broken'),
      outdated ? 'outdated' : 'unread',
    )
  } else if (!met && !dialog.open && !party.active) {
    invited = invite ?? ''
    pop(intro(vault), 'intro')
  } else if (invite) party.open(invite)
  window.onhashchange = () => {
    const code = party.takeInvite()
    if (code) party.open(code)
    else if (location.hash && !party.active) begin()
  }
}
boot().catch((e) => {
  console.error(e)
  app.textContent = 'Could not open the vault. Reload to try again.'
})
