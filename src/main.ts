import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/lilita-one/latin-400.css'
import '@fontsource/rye/latin-400.css'
import './style.css'
import { createBoard } from './board'
import { initPhysics } from './physics'
import { start, advance, unlocked, titles, type Game, type Action, type Mode } from './rules'
import { decode, encode, replay, version } from './challenge'
import { room, reveal, skipRoom } from './rooms'
import { icon, button as btn, doors, meters, guide, keys, records, total } from './panels'
import { cups } from './games/setup'

const $ = (s: string) => document.querySelector<HTMLElement>(s)!
const app = $('#app')
app.innerHTML = `
 <aside id="left">
   <img class="brand" src="/logo.webp" alt="Pin Bandits">
   <img class="bandit" src="/lookout.webp" alt=""><span class="bandit special" hidden></span>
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
   <nav>${btn('practice', icon('Target') + ' Practice')}${btn('guide', icon('CircleHelp'), 'round', 'aria-label="How to play"')}${btn('options', icon('Settings'), 'round', 'aria-label="Settings"')}</nav>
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
  gold = 3
const memory = new Map<string, string>()
const localGame =
  location.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
const roomHint = {
  diamond: 'Fill the tray for +100.',
  reels: 'Wilds double the line.',
  dynamite: 'Pick carefully. One tile doubles the haul.',
  wheel: 'Your wheel starts at 100.',
  motherlode: 'A wild center reel, then a golden volley.',
  getaway: '',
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
const key = (g: Game) => 'pin-' + version + '-' + g.seed
const randomSeed = () => crypto.getRandomValues(new Uint32Array(1))[0]
const dialog = document.querySelector('dialog')!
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
const physical = (g: Game) => ['setup', 'quiet', 'gold', 'getaway'].includes(g.phase)
function stats(g: Game) {
  const [first, best] = read(key(g))?.split('/') ?? ['', '—']
  $('#score').innerHTML = String(total(g))
    .padStart(4, '0')
    .split('')
    .map((x) => '<b>' + x + '</b>')
    .join('')
  $('#best').innerHTML = g.practice
    ? 'Practice mode'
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
    ? `<div class="wait">${btn('skip', icon('SkipForward') + ' Skip', 'skip')}</div>`
    : !moving
      ? `<p class="roommsg">${g.mode ? roomHint[g.mode] : ''}</p>${btn('leave', g.practice ? 'Exit practice' : 'Exit heist', 'minor')}`
      : `${volley ? `<div class="variants">${btn('wide', 'Wide', wide ? 'on' : '')}${btn('tight', 'Tight', wide ? '' : 'on')}${g.phase === 'getaway' ? btn('quiet', 'Quiet Crack') : ''}</div>` : ''}
  ${g.phase === 'gold' ? `<label class="gold">Gild <select aria-label="Gild a cup" id="gold">${cups.map((v, i) => `<option value="${i}" ${i === gold ? 'selected' : ''}>Cup ${i + 1} • ${v + 50}</option>`).join('')}</select></label>` : ''}
  <div class="tilt">${btn('left', icon('ArrowLeft'), rail === -1 ? 'on' : '', `aria-label="Tilt left" aria-pressed="${rail === -1}"`)}
    <span>Rail</span>${btn('right', icon('ArrowRight'), rail === 1 ? 'on' : '', `aria-label="Tilt right" aria-pressed="${rail === 1}"`)}</div>
  ${btn('drop', volley ? 'Launch' : 'Drop', 'launch')}
  ${g.practice ? btn('leave', 'Exit practice', 'mini') : ''}`
  app.dataset.phase = g.phase
  app.classList.toggle('flight', busy)
  app.classList.toggle('nonboard', !moving)
  app.classList.toggle('practice', g.practice)
  app.classList.toggle('volley', volley)
  const bandit = $('img.bandit') as HTMLImageElement
  bandit.hidden = !moving
  $('.special').hidden = moving
  const art = volley ? '/driver.webp' : '/lookout.webp'
  if (bandit.getAttribute('src') !== art) bandit.src = art
}
function display(g: Game) {
  const isBoard = physical(g)
  $('#board').hidden = !isBoard
  $('#room').hidden = isBoard
  HUD(g)
  if (isBoard) {
    board.show({
      seed: g.seed,
      step: g.step,
      lanes: side(g) ? (wide ? [0, 2, 4] : [1, 2, 3]) : [lane],
      rail,
      tags: g.tags,
      hits: g.hits,
      gold: g.phase === 'gold' ? gold : -1,
      theme: g.phase,
      reduced,
    })
  } else room($('#room'), g, act)
}
function fresh(g: Game) {
  close()
  game = g
  lane = 2
  rail = 1
  wide = true
  gold = 3
  watching = false
  busy = false
  display(g)
}
function begin() {
  let error = false
  rival = undefined
  suspended = undefined
  if (location.hash) {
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
function result() {
  const r = game.practice ? undefined : rival
  const [first, best] = read(key(game))?.split('/') ?? []
  pop(records(game, r) + (game.practice ? '' : `<p>First ${first} · Best ${best}</p>`), 'results', false)
}
async function animate(before: Game, after: Game) {
  if (after.paths.length) {
    const hits = new Set(before.phase === 'setup' ? before.tags : before.hits)
    await board.play(after.paths, (id) => {
      if (id < 0 || hits.has(id)) return
      hits.add(id)
      const target = $('.meters')
      if (target) target.innerHTML = meters([...hits], [...hits], before.phase !== 'setup')
    })
  } else if (!physical(before) && before.phase !== 'doors')
    await reveal($('#room'), before, after, reduced && !watching)
}
let lastInput = 0
async function act(a: Action) {
  if (busy || watching || performance.now() - lastInput < 160) return
  const before = game,
    after = advance(game, a)
  busy = true
  close()
  HUD(before)
  try {
    await animate(before, after)
  } finally {
    busy = false
    lastInput = performance.now()
  }
  game = after
  if (!physical(after) && after.phase !== 'done' && after.phase !== 'doors') $('#room').innerHTML = ''
  if (after.phase === 'doors') {
    stats(after)
    pop(doors(after), 'doors', false)
  } else if (after.phase === 'done') {
    stats(after)
    if (!after.practice) {
      const old = read(key(after))?.split('/')
      save(key(after), (old?.[0] ?? total(after)) + '/' + Math.max(total(after), Number(old?.[1] ?? 0)))
    }
    result()
  } else {
    display(after)
    const added = total(after) - total(before)
    const news = unlocked(after.tags).filter((m) => !unlocked(before.tags).includes(m))
    if (news.length) toast('Unlocked • ' + news.map((m) => titles[m]).join(' + '))
    else if (added) toast('+' + added + ' points')
    else if (a.type === 'spin') toast('No matching line')
  }
}
async function watch(g: Game, i: number) {
  const frames = replay(g),
    before = frames[i],
    after = frames[i + 1],
    a = g.actions[i]
  close()
  watching = true
  busy = true
  if (a.type === 'drop') lane = a.lane
  if (a.type === 'volley') {
    wide = a.wide
    gold = a.gold ?? 3
  }
  if ('rail' in a) rail = a.rail
  display(before)
  await animate(before, after)
  toast('Replay • +' + (total(after) - total(before)))
  await new Promise((r) => setTimeout(r, 650))
  busy = false
  watching = false
  stats(game)
  result()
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
function go(id: string) {
  if (id === 'skip') {
    board.skip()
    skipRoom()
    return
  }
  if (id === 'resume') {
    close()
    board.resume()
    return
  }
  if (busy) return
  const [cmd, arg, num] = id.split(':')
  switch (cmd) {
    case 'close':
      if (modal === 'share') result()
      else close()
      break
    case 'drop':
      void act(
        side(game)
          ? { type: 'volley', rail, wide, gold: game.phase === 'gold' ? gold : -1 }
          : { type: 'drop', lane, rail },
      )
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
        `<h2>Settings</h2><label for="code">Challenge code</label>
  <input type="text" id="code" placeholder="Paste a code or link" autocomplete="off" maxlength="1024">
  <p id="invalid" role="status"></p>${btn('join', 'Start challenge', 'red')}<p>Starts a new heist against your friend.</p><label><input type="checkbox" id="motion" ${reduced ? 'checked' : ''}> Reduce motion</label><div class="actions">${btn('guide', 'How to play')}${btn('practice', 'Practice')}</div>${btn('leave', game.practice ? 'Exit practice' : 'Exit heist', 'minor')}`,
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
      history.replaceState(null, '', location.href.split('#')[0])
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
  if (el.id === 'gold') {
    gold = Number(el.value)
    display(game)
  }
})
document.addEventListener('keydown', (e) => {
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
  begin()
  window.onhashchange = () => {
    if (!busy) begin()
    else location.reload()
  }
}
boot().catch((e) => {
  console.error(e)
  app.textContent = 'Could not open the vault. Reload to try again.'
})
