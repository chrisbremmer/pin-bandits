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
import { cups } from './games/setup'
import { site, venues } from './tricks'
import { sound } from './sound'
import { canRecord, playCard, record, saveClip, shareClip, type Clip } from './clips'
import { party } from './party'
import costumes from './media/outfits.webp'
import { createBandit } from './bandit'
import { burst, celebrate, lights, vaultTransition } from './flair'
import { earnedPanel, equip, loadWardrobe, recordRun, saveable, trailColors, wardrobePanel } from './wardrobe'

const $ = (s: string) => document.querySelector<HTMLElement>(s)!
const app = $('#app')
app.innerHTML = `
 <aside id="left">
   <img class="brand" src="/logo.webp" alt="Pin Bandits">
   <div class="bandit"></div>
   <section class="scorebox plate"><div class="caption">Score</div>
    <output id="score" aria-label="Score"></output><div id="best"></div>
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
function save(k: string, v: string) {
  memory.set(k, v)
  try {
    localStorage.setItem(k, v)
  } catch {
    /* private mode */
  }
}
let reduced = read('pb-motion')
  ? read('pb-motion') === '1'
  : matchMedia('(prefers-reduced-motion:reduce)').matches
const wardrobe = loadWardrobe(read('pb-wardrobe'))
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
  if (!dialog.open) dialog.showModal()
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
  const text = String(n).padStart(4, '0')
  const drums = $('#score').children
  if (drums.length !== text.length) $('#score').innerHTML = '<b></b>'.repeat(text.length)
  for (const [i, x] of [...text].entries()) {
    if (drums[i].textContent !== x) drums[i].textContent = x
  }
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
  $('#best').innerHTML = g.practice
    ? 'Practice mode'
    : party.active
      ? 'Party round'
      : rival
        ? 'Rival <b>' + total(rival) + '</b>'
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
  $('#tracker').innerHTML = `
  <div class="roundname"><div class="caption">${label}</div>${count ? `<div class="balls" aria-label="${count} drops left">${balls}</div>` : ''}</div>
  ${track ? `<button class="meters" data-cmd="keys" aria-label="Bonus keys">${meters(g.tags, g.hits, !setup)}</button>` : ''}
  ${setup ? `<button class="openlist" data-cmd="keys">${icon('LockKeyhole')} ${unlocked(g.tags).length} / 6 unlocked</button>` : ''}
  <p class="goal">${goal}</p>`
  $('#controls').innerHTML = busy
    ? `<div class="wait">${live ? `<div class="nudges">${btn('nudge:-1', icon('ArrowLeft'), '', 'aria-label="Nudge left"')}<span>Nudge</span>${btn('nudge:1', icon('ArrowRight'), '', 'aria-label="Nudge right"')}</div>` : ''}${btn('skip', icon('SkipForward') + ' Skip', 'skip')}</div>`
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
  // A reconnected player can land on the door choice without a last drop.
  if (g.phase === 'doors') {
    showBoard(g)
    HUD(g)
    pop(doors(g), 'doors', false)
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
  game = g
  lane = 2
  rail = 1
  wide = true
  watching = false
  busy = false
  live = false
  digits(total(g))
  ambience(g)
  present(g)
}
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
  fresh(start(rival?.seed ?? randomSeed()))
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
  const prize = earned.length ? earnedPanel(earned) : ''
  pop(
    records(game, r, { party: party.active, clips: canRecord() }) +
      prize +
      (game.practice ? '' : `<p>First ${first} · Best ${top}</p>`),
    'results',
    false,
  )
  const standings = dialog.querySelector<HTMLElement>('#standings')
  if (standings) party.results(standings)
  bandit.show({ phase: 'done', venue: site(game.seed), outfit: wardrobe.outfit })
}
type Show = { slow?: boolean; onFrame?: (canvas: HTMLCanvasElement) => void }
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
          sound.play(fx.kind, { pan: fx.x / 300 - 1 })
          if (fx.kind === 'tag') bandit.react('tag')
          if (fx.kind === 'nudge') bandit.react('nudge')
        },
      },
    )
  }
  if (!physical(before) && before.phase !== 'doors') await reveal($('#room'), before, after, reduced)
  return 0
}
// Thresholds follow one action's real award, never how close it came.
const tier = (n: number) => (n >= 700 ? 3 : n >= 400 ? 2 : n >= 220 ? 1 : 0)
let lastInput = 0
async function act(a: Action) {
  if (busy || watching || party.isOpen() || performance.now() - lastInput < 160) return
  const before = game,
    run = epoch
  let after = advance(before, a)
  busy = true
  live = before.phase === 'setup' && a.type === 'drop'
  close()
  HUD(before)
  bandit.react(physical(before) ? 'watch' : 'aim')
  try {
    const nudge = await animate(before, after)
    // The display previews the unnudged ball. Only the chosen one is scored.
    if (a.type === 'drop' && live && nudge) after = advance(before, { ...a, nudge })
  } finally {
    live = false
    if (run === epoch) busy = false
    lastInput = performance.now()
  }
  if (run !== epoch) return
  game = after
  const added = total(after) - total(before)
  if (after.phase === 'done' && !after.practice) keep(after)
  if (!after.practice) party.publish(after)
  stats(after)
  if (added) gain(added)
  bandit.react(tier(added) > 1 ? 'jackpot' : added >= 100 ? 'cheer' : added ? 'tag' : 'wince')
  if (tier(added)) {
    busy = true
    sound.play(tier(added) > 1 ? 'fanfare' : 'win')
    await celebrate({
      points: added,
      label: after.phase === 'done' ? titles[after.mode!] : (after.events.at(-1)?.label ?? 'Big haul'),
      tier: tier(added) as 1 | 2 | 3,
      reduced,
    })
    if (run !== epoch) return
    busy = false
  } else if (added && physical(before)) burst($('.face'), 0.5, 0.92, 'coins')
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
    points = total(after) - total(before)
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
        const card = playCard({ ...meta, lines })
        const tape = record({ ...meta, canvas: card.canvas, audio })
        try {
          await Promise.all([card.play(() => tape.frame()), animate(before, after)])
          clip = await tape.stop()
        } catch (e) {
          tape.cancel()
          throw e
        }
      }
    } else await animate(before, after, { slow: true })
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
function nudge(direction: -1 | 1) {
  if (!board.nudge(direction)) return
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
      if (game.phase === 'done') result()
      else if (game.phase === 'doors') present(game)
      else close()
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
    case 'places':
      pop(places(site(game.seed), read('pb-venue') ?? '', party.active), 'places')
      break
    case 'venue':
      if (party.active) break
      save('pb-venue', arg)
      suspended = undefined
      rival = undefined
      clearHash()
      fresh(start(randomSeed()))
      toast(venues[site(game.seed)].name)
      break
    case 'wardrobe':
      pop(wardrobePanel(wardrobe), 'wardrobe')
      break
    case 'wear':
    case 'trail': {
      equip(wardrobe, arg)
      save('pb-wardrobe', saveable(wardrobe))
      const at = dialog.scrollTop
      pop(wardrobePanel(wardrobe), 'wardrobe')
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
  <p id="invalid" role="status"></p>${btn('join', 'Start challenge', 'red')}<p>Starts a new heist against your friend.</p><div class="actions">${btn('guide', 'How to play')}${btn('practice', 'Practice')}</div>${btn('leave', game.practice ? 'Exit practice' : 'Exit heist', 'minor')}`,
        'options',
      )
      break
    case 'leave':
      if (game.practice) resumePractice()
      else pop('<h2>Leave heist?</h2><p>This run will end.</p>' + btn('fresh', 'New board', 'red'), 'exit')
      break
    case 'fresh':
      suspended = undefined
      rival = undefined
      clearHash()
      fresh(start(randomSeed()))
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
async function boot() {
  await initPhysics()
  board = await createBoard($('#board'), (n) => {
    if (game && !busy && physical(game) && !side(game)) {
      lane = n
      display(game)
    }
  })
  $('#load').remove()
  app.classList.toggle('still', reduced)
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
    },
    toast,
    reduced: () => reduced,
    venueName: (seed) => venues[site(seed)].name,
  })
  if (invite) party.open(invite)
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
