import './party.css'
import { chips } from '../bank'
import { advance, start, type Action, type Game } from '../rules'
import { ask, Fault, type View } from './api'
import { icon, reactions, stamp } from './art'
import * as ui from './screens'
import { btn, esc } from './screens'
import { createSession } from './session'
import { createStage, type Stage } from './stage'
import { emptyBook, headline, readBook, roundRows, table, tally, type Book } from './standings'
import { createTill, type Teller } from './till'

/** `ante` is called once when a match with a pot starts, and `collect` once when
 * it is settled: with a share, with a refund, or with 0 for a lost ante. */
interface Host extends Teller {
  /** Opens this board and silently applies the actions already taken. */
  launch(seed: number, actions: Action[]): void
  toast(text: string): void
  reduced(): boolean
  venueName(seed: number): string
  /** The room is over for this player. Put their own game back. */
  home?(): void
}
const codePattern = /(?:^|party\.|[^A-Z0-9])([A-HJ-NP-Z2-9]{5}[ -]?[A-HJ-NP-Z2-9]{5})(?:$|[^A-Z0-9])/i
const readCode = (text: string) => codePattern.exec(text.trim())?.[1].replace(/[ -]/g, '').toUpperCase()

// ---- Small storage that survives a blocked localStorage -----------------------
const memory = new Map<string, string>()
function read(key: string) {
  try {
    return localStorage.getItem(key) ?? memory.get(key)
  } catch {
    return memory.get(key)
  }
}
function write(key: string, value: string) {
  memory.set(key, value)
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private mode */
  }
}

let game: Host | undefined
let dialog: HTMLDialogElement | undefined
let pill: HTMLButtonElement | undefined
let receipt: HTMLElement | undefined
let stage: Stage | undefined
let invite: string | undefined
let notice = ''
let problem = ''
let busy = false
let probing = false
let missing: '' | 'absent' | 'offline' = ''
let rounds = 1
let sure = ''
let sureTimer = 0
/** The seed on the cabinet, as far as the room has been told. */
let board = -1
let watching = 0
let caption = { text: '', points: 0, state: 'play' }

const till = createTill(
  () => game,
  () => sessionStorage,
)
const session = createSession({
  change,
  emote: pop,
  ended(reason) {
    notice = {
      removed: 'The host closed your seat in that room.',
      expired: 'That room closed after sitting quiet for too long.',
      restarted:
        'The party server restarted. Rooms live only in its memory, so that one is gone. Open a new room to carry on.',
      version: 'This page and the party server run different versions. Reload the page to match.',
    }[reason]
    // Only a removed racer has lost their ante. Otherwise the match itself is gone.
    const back = till.close(reason !== 'removed')
    board = -1
    game?.home?.()
    if (back) notice += ` Your ante of ${chips(back)} chips is back in your bank.`
    stopWatching()
    game?.toast('Party room closed')
    paint()
  },
  refused() {
    board = -1
    notice = 'The room could not verify your last move. Resume the round from its last good shot.'
    game?.toast('Resume your round from the party plate')
    paint()
  },
})

const view = () => session.view
const seated = () => {
  const me = session.me()
  return !!view()?.round && !!me && !me.viewer
}
/** Whether our log finishes the heist, even if the server has yet to hear it. */
let judged = { key: '', over: false }
function cracked() {
  const { log } = session
  if (!log?.actions.length) return false
  const key = log.seed + '/' + log.actions.length
  if (judged.key !== key) {
    let over = false
    try {
      over = log.actions.reduce(advance, start(log.seed)).phase === 'done'
    } catch {
      /* the server will say so too */
    }
    judged = { key, over }
  }
  return judged.over
}
const unfinished = () => seated() && !view()!.done && session.me()!.stage !== 'done' && !cracked()
const context = (v: View): ui.Context => {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
  return {
    view: v,
    venue: (n) => esc(game?.venueName(n) ?? 'Next vault'),
    local,
    // An invite naming this computer "localhost" would be useless on a phone.
    link: ((local && v.lan?.[0]) || location.origin) + '/#party.' + v.code,
    sure,
  }
}
const readFriends = (): Book => readBook(read('pb-friends'))

// ---- Room events ----------------------------------------------------------------
function change(before: View | undefined) {
  const v = view()
  if (v) {
    const book = readFriends()
    const next = tally(book, v)
    if (next !== book) write('pb-friends', JSON.stringify(next))
    for (const s of till.sight(v)) if (s.refund) game?.toast(`Match called off · ${chips(s.ante)} chips back`)
    const opened = before && v.round > 0 && v.seed !== before.seed
    if (opened) {
      board = -1
      const name = (v.rounds > 1 ? 'Round ' + v.round + ' · ' : 'Duel · ') + (game?.venueName(v.seed) ?? '')
      if (!seated()) game?.toast(name)
      else if (dialog?.open && !watching) enterRound()
      else game?.toast(name + ' is open')
    } else if (before && v.host !== before.host && v.host === v.id) game?.toast('You are the host now')
    // Racers lose sight of the others when a round opens. Watchers move along.
    if (watching && !v.members.some((m) => m.id === watching && m.actions)) stopWatching()
    else if (watching && opened) watch(watching)
    stage?.poke()
  }
  paint()
}
function enterRound() {
  const v = view()
  if (!v || !game || !unfinished()) return
  board = v.seed
  close()
  game.launch(v.seed, session.log?.actions.slice() ?? [])
  game.toast((v.rounds > 1 ? 'Round ' + v.round + ' · ' : 'Duel · ') + game.venueName(v.seed))
  paint()
}

// ---- Reactions --------------------------------------------------------------------
let pops: HTMLElement | undefined
function pop(name: string, emoji: number) {
  if (!reactions[emoji] || document.hidden) return
  if (!pops) {
    pops = document.createElement('div')
    pops.className = 'pp-pops'
    pops.setAttribute('role', 'log')
    pops.setAttribute('aria-label', 'Reactions')
    if ('popover' in pops) pops.popover = 'manual'
    document.body.append(pops)
  }
  // Re-enter the top layer, so a dialog opened since then stays underneath.
  if (pops.popover) {
    if (pops.matches(':popover-open')) pops.hidePopover()
    pops.showPopover()
  }
  const el = document.createElement('div')
  el.className = 'pp-pop' + (game?.reduced() ? ' still' : '')
  el.style.setProperty('--turn', ((emoji * 7 + name.length * 5) % 13) - 6 + 'deg')
  el.innerHTML = stamp(emoji) + `<span><b>${esc(name)}</b> ${reactions[emoji]}!</span>`
  pops.append(el)
  while (pops.childElementCount > 4) pops.firstElementChild!.remove()
  setTimeout(() => {
    el.remove()
    if (pops!.popover && !pops!.childElementCount && pops!.matches(':popover-open')) pops!.hidePopover()
  }, 2600)
}

// ---- Painting ---------------------------------------------------------------------
/** Replaces a region only when it changed, and keeps focus on the same control. */
function set(el: Element, html: string) {
  const slot = el as HTMLElement & { html?: string }
  if (slot.html === html) return
  const focused = el.contains(document.activeElement)
    ? document.activeElement?.getAttribute('data-party')
    : undefined
  const typed = new Map(
    [...el.querySelectorAll<HTMLInputElement>('input[data-party]')].map((i) => [i.dataset.party, i.value]),
  )
  const unfolded = !!el.querySelector('details[open]')
  slot.html = html
  el.innerHTML = html
  for (const input of el.querySelectorAll<HTMLInputElement>('input[data-party]:not([readonly])'))
    if (typed.has(input.dataset.party)) input.value = typed.get(input.dataset.party)!
  if (unfolded) el.querySelector('details')?.setAttribute('open', '')
  if (focused) el.querySelector<HTMLElement>(`[data-party="${focused}"]`)?.focus({ preventScroll: true })
}
function paint() {
  paintPill()
  paintReceipt()
  if (!dialog?.open) return
  const v = view()
  const body = dialog.querySelector('.pp-body')!
  const foot = dialog.querySelector('.pp-foot')!
  const alarm = dialog.querySelector('.pp-notice')!
  const alert =
    problem ||
    (session.offline
      ? 'No answer from the party server. Keep playing: your moves are saved and go out when it is back.'
      : notice)
  set(
    alarm,
    alert ? `<p>${esc(alert)}</p>${/Reload/.test(alert) ? btn('reload', 'Reload', 'pp-ink') : ''}` : '',
  )
  dialog.classList.toggle('watching', !!watching)
  dialog.setAttribute('aria-busy', String(busy))
  const screen = !v ? 'home' : watching ? 'watch' : !v.round ? 'lobby' : v.done ? 'done' : 'race'
  if (dialog.dataset.screen !== screen) {
    dialog.dataset.screen = screen
    dialog.querySelector('.pp-scroll')!.scrollTop = 0
  }
  if (!v) {
    if (session.inside || probing)
      set(
        body,
        `<h2 id="party-title">Heist crew</h2><p class="pp-wait" role="status">Ringing the party line…</p>${session.inside ? btn('leave', sure === 'leave' ? 'Forget this room?' : 'Give up on this room') : ''}`,
      )
    else if (missing) set(body, ui.absent(missing === 'offline'))
    else
      set(
        body,
        ui.home({
          name: read('pb-name') ?? '',
          rounds,
          invite,
          book: readFriends(),
          me: read('pb-name') ?? '',
          sure,
        }),
      )
    set(foot, '')
    return
  }
  const c = context(v)
  if (invite && invite !== v.code) {
    set(
      body,
      `<h2 id="party-title">Another room?</h2><p>You are still in room <b>${ui.spelled(v.code)}</b>. Leave it to answer the invitation to <b>${esc(ui.spelled(invite))}</b>?</p>
      <div class="pp-stack">${btn('switch', 'Leave and answer', 'red')}${btn('uninvite', 'Stay here')}</div>`,
    )
    set(foot, '')
    return
  }
  if (watching) {
    paintWatch(v, body)
    set(
      foot,
      ui.reactionBar() +
        `<div class="pp-main">${unfinished() ? ui.onward(c, true, board === v.seed) : v.done && ui.isHost(v) ? ui.onward(c, false, false) : ''}${btn('unwatch', 'Back to the crew')}</div>`,
    )
    return
  }
  set(body, !v.round ? ui.lobby(c) : v.done ? ui.finished(c) : ui.racing(c))
  set(
    foot,
    ui.reactionBar() +
      `<div class="pp-main">${ui.onward(c, unfinished(), board === v.seed)}${btn('leave', sure === 'leave' ? (ui.riding(v) ? 'Forfeit ' + chips(v.purse!.ante) + '?' : 'Leave for good?') : icon('LogOut') + '<span>Leave</span>', 'pp-leave' + (sure === 'leave' ? ' sure' : ''), 'aria-label="Leave the room"')}</div>`,
  )
}
function paintWatch(v: View, body: Element) {
  const cast = v.members.filter((m) => m.actions && !m.viewer && !m.gone)
  if (!body.querySelector('.pp-watch')) {
    ;(body as HTMLElement & { html?: string }).html = undefined
    body.innerHTML = `<div class="pp-watch"><div class="pp-side"><h2 id="party-title"></h2><div class="pp-tabs" role="group" aria-label="Whose run to watch"></div></div><div class="pp-screen" data-party="stage"></div><div class="pp-caption" data-party="caption"><span role="status"></span><output aria-label="Their score"></output>${btn('hurry', icon('SkipForward'), 'pp-hurry', 'aria-label="Skip ahead"')}</div></div>`
    body.querySelector('.pp-screen')!.append(stage!.el)
  }
  const who = v.members.find((m) => m.id === watching)
  if (!who) return
  body.querySelector('h2')!.textContent = (who.id === v.id ? 'Your' : who.name + '’s') + ' heist'
  set(
    body.querySelector('.pp-tabs')!,
    cast.length < 2
      ? ''
      : cast
          .map((m) =>
            btn(
              'watch:' + m.id,
              esc(m.name),
              m.id === watching ? 'on' : '',
              `aria-pressed="${m.id === watching}"`,
            ),
          )
          .join(''),
  )
  const live = who.stage !== 'done'
  const done = caption.state === 'done'
  body.querySelector('.pp-watch')!.classList.toggle('live', live)
  set(
    body.querySelector('.pp-caption span')!,
    `${live ? '<em>Live</em> ' : ''}${esc(caption.text)}${done ? ' ' + btn('watch:' + who.id, 'Again', 'pp-ink') : ''}`,
  )
  body.querySelector('output')!.textContent = String(caption.points)
  body.querySelector<HTMLButtonElement>('.pp-hurry')!.disabled = caption.state !== 'play'
}

function plate(v: View): [string, string, boolean] {
  const purse = v.purse?.open ? 'Pot ' + chips(v.purse.pot) : ''
  const lap = v.rounds > 1 ? 'Round ' + v.round + '/5' : 'Duel'
  const round = purse ? (v.rounds > 1 ? 'R' + v.round + ' · ' : '') + purse : lap
  if (session.offline) return [v.round ? round : 'Party', 'Reconnecting…', false]
  if (!v.round)
    return [
      v.ante ? 'Pot ' + chips(ui.pot(v)) : 'Party room',
      ui.racers(v).length + (ui.racers(v).length === 1 ? ' bandit in' : ' bandits in'),
      false,
    ]
  if (v.done) return [round, v.over ? 'Final scores' : 'Round over', false]
  if (unfinished() && board !== v.seed)
    return [round, session.log?.actions.length ? 'Resume' : 'Play now', true]
  const rivals = ui.racers(v).filter((m) => m.id !== v.id)
  if (rivals.length === 1 && seated()) {
    return [purse || 'vs ' + rivals[0].name, ui.progress(rivals[0]), false]
  }
  const ready = ui.racers(v).filter((m) => m.stage === 'done').length
  return [round, ready + ' of ' + ui.racers(v).length + ' done', false]
}
function paintPill() {
  const v = view()
  const show = !!game && (!!v || !!notice || session.inside)
  document.documentElement.classList.toggle('party-on', show)
  if (!show) {
    pill?.remove()
    pill = undefined
    return
  }
  if (!pill) {
    pill = document.createElement('button')
    pill.type = 'button'
    pill.className = 'pp-pill'
    pill.dataset.party = 'pill'
    pill.onclick = () => {
      if (pill!.classList.contains('hot')) enterRound()
      else void party.open()
    }
    document.body.append(pill)
  }
  const [top, line, hot] = v ? plate(v) : ['Party', session.inside ? 'Connecting…' : 'Room closed', false]
  pill.classList.toggle('hot', hot)
  pill.classList.toggle('lost', session.offline || !v)
  pill.setAttribute('aria-label', top + ', ' + line + (hot ? '' : '. Open the party room'))
  set(pill, `<small>${esc(top)}</small><b>${esc(line)}</b>`)
}
function paintReceipt() {
  if (!receipt) return
  const v = view()
  if (!receipt.isConnected) return void (receipt = undefined)
  const old = receiptSeed
  if (!v || !v.round || !seated()) return set(receipt, '')
  const c = context(v)
  const moved = v.seed !== old
  const rows = v.over ? table(v) : roundRows(v, v.round)
  set(
    receipt,
    `<section class="pp-receipt" data-party="receipt">
      <h3>${moved ? (v.rounds > 1 ? 'Round ' + v.round + ' is open' : 'New duel') + ' · ' + c.venue(v.seed) : v.done ? (v.over ? '' : 'Round ' + v.round + ': ') + esc(headline(rows, v.id, v.over)) : (v.rounds > 1 ? 'Round ' + v.round + ' of 5' : 'Duel') + ' · ' + c.venue(v.seed)}</h3>
      ${moved ? '' : ui.purse(v)}
      ${v.round > 1 || !moved ? ui.standings(c) : ''}
      <div class="pp-main">${ui.onward(c, unfinished(), false)}</div>
      ${ui.reactionBar()}
      ${btn('room', icon('Users') + (v.done ? ' Replays and crew' : ' Watch the others'), 'pp-room')}</section>`,
  )
}
let receiptSeed = -1

// ---- Dialog -----------------------------------------------------------------------
function build() {
  if (dialog) return dialog
  dialog = document.createElement('dialog')
  dialog.id = 'party'
  dialog.setAttribute('aria-labelledby', 'party-title')
  // Open on the dialog itself, not with a ring around its close button.
  dialog.autofocus = true
  dialog.tabIndex = -1
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault()
    if (watching) (stopWatching(), paint())
    else close()
  })
  dialog.addEventListener('click', press)
  dialog.addEventListener('keydown', (e) => {
    // The cabinet listens on the document for aiming keys.
    e.stopPropagation()
    const field = (e.target as HTMLElement).dataset.party
    if (e.key === 'Enter' && (field === 'code' || field === 'name')) {
      e.preventDefault()
      if (field === 'code' || invite) void go('join')
      else (e.target as HTMLElement).blur()
    }
  })
  return dialog
}
function close() {
  if (!dialog?.open) return
  stopWatching()
  dialog.close()
  // Leave nothing behind for page-wide selectors or screen readers.
  dialog.replaceChildren()
  delete dialog.dataset.screen
  dialog.remove()
  problem = ''
  sure = ''
  if (!session.inside) notice = ''
  paintPill()
}
function stopWatching() {
  if (!watching) return
  watching = 0
  stage?.stop()
  stage?.el.remove()
  const body = dialog?.querySelector<HTMLElement & { html?: string }>('.pp-body')
  if (body) {
    body.html = undefined
    body.replaceChildren()
  }
}
function watch(id: number) {
  const member = view()?.members.find((m) => m.id === id)
  if (!member?.actions) return
  watching = id
  caption = { text: 'Setting the board', points: 0, state: 'wait' }
  stage ??= createStage({
    reduced: () => game?.reduced() ?? false,
    caption(text, points, state) {
      caption = { text, points, state }
      if (watching) paint()
    },
  })
  paint()
  void stage.follow(() => {
    const v = view()
    const actions = v?.members.find((m) => m.id === id)?.actions
    return v && actions ? { seed: v.seed, actions } : undefined
  }, member.stage !== 'done')
  dialog?.querySelector<HTMLElement>('.pp-hurry')?.focus({ preventScroll: true })
}
function confirm(id: string) {
  if (sure === id) {
    sure = ''
    return true
  }
  clearTimeout(sureTimer)
  sure = id
  sureTimer = window.setTimeout(() => {
    sure = ''
    paint()
  }, 3500)
  paint()
  return false
}
async function copy() {
  const field = dialog!.querySelector<HTMLInputElement>('[data-party=url]')!
  try {
    await navigator.clipboard.writeText(field.value)
  } catch {
    // Browsers hide the clipboard on plain http, which is how a LAN party runs.
    field.hidden = false
    field.select()
    if (!document.execCommand('copy')) {
      problem = 'Copy the link shown above and send it to a friend.'
      return paint()
    }
    field.hidden = true
  }
  const button = dialog!.querySelector('[data-party=copy]')
  if (button) {
    button.textContent = 'Copied!'
    setTimeout(() => {
      if (button.isConnected) button.innerHTML = icon('Copy') + ' Copy link'
    }, 1600)
  }
}
async function enter(op: 'create' | 'join', viewer = false) {
  const value = (id: string) =>
    dialog!.querySelector<HTMLInputElement>(`[data-party=${id}]`)?.value.trim() ?? ''
  const name = value('name')
  if (!name) {
    problem = 'Enter a name first, so the others know who is robbing them.'
    paint()
    dialog!.querySelector<HTMLElement>('[data-party=name]')?.focus()
    return
  }
  write('pb-name', name)
  const code = invite ?? readCode(value('code'))
  if (op === 'join' && !code) {
    problem = 'An invite code has ten letters and digits, like ABCDE FGHJK.'
    paint()
    dialog!.querySelector<HTMLElement>('[data-party=code]')?.focus()
    return
  }
  await session.enter(op, op === 'create' ? { name, rounds } : { name, code, ...(viewer ? { viewer } : {}) })
  invite = undefined
  notice = ''
}
async function go(id: string) {
  const [command, arg] = id.split(':')
  if (!['remove', 'leave', 'clear', 'off'].includes(command)) sure = ''
  switch (command) {
    case 'close':
      return close()
    case 'reload':
      return location.reload()
    case 'duel':
    case 'tour':
      rounds = command === 'duel' ? 1 : 5
      return paint()
    case 'uninvite':
      invite = undefined
      return paint()
    case 'copy':
      return copy()
    case 'share':
      return navigator
        .share({ title: 'Pin Bandits', text: 'Crack a vault with me.', url: context(view()!).link })
        .catch((e) => (e?.name === 'AbortError' ? undefined : copy()))
    case 'play':
      return enterRound()
    case 'room':
      return void party.open()
    case 'watch':
      return watch(Number(arg))
    case 'hurry':
      return stage?.skip()
    case 'unwatch':
      stopWatching()
      return paint()
    case 'clear':
      if (confirm('clear')) write('pb-friends', JSON.stringify(emptyBook()))
      return paint()
    case 'react':
      // Popping the stamp is the answer, so stay quiet about a lost one.
      return session.command('react', { emoji: Number(arg) }).catch(() => {})
  }
  if (command === 'leave' || command === 'remove' || command === 'off') if (!confirm(id)) return
  if (busy) return
  busy = true
  problem = ''
  paint()
  try {
    if (command === 'retry') await probe()
    if (command === 'create') await enter('create')
    if (command === 'join' || command === 'spectate') await enter('join', command === 'spectate')
    if (command === 'next') await session.command('next', { round: view()!.round, ante: view()!.ante })
    if (command === 'ante') await session.command('ante', { ante: Number(arg) })
    if (command === 'ready' || command === 'unready')
      await session.command('ready', { ante: view()!.ante, ready: command === 'ready' })
    if (command === 'off') await session.command('lobby', { rounds: view()!.rounds })
    if (command === 'mode') await session.command('lobby', { rounds: Number(arg) })
    if (command === 'sit' || command === 'stand')
      await session.command('seat', { viewer: command === 'stand' })
    if (command === 'remove') await session.command('remove', { id: Number(arg) })
    if (command === 'leave' || command === 'switch') {
      stopWatching()
      till.settle(await session.leave())
      till.close(false)
      board = -1
      game?.home?.()
    }
  } catch (e) {
    const fault = e instanceof Fault ? e : undefined
    if (fault?.code === 'absent' && !session.inside) missing = 'absent'
    else if (fault && !['aborted', 'stale', 'removed', 'expired'].includes(fault.code))
      problem = fault.message
    else if (!fault) {
      console.error(e)
      problem = 'Something went wrong. Try again.'
    }
  } finally {
    busy = false
    // Starting a round from the receipt goes straight in, like the dialog does.
    if (command === 'next' && !problem && unfinished() && board !== view()?.seed) enterRound()
    else paint()
  }
}
function press(e: Event) {
  const el = (e.target as Element).closest<HTMLElement>('button[data-party]')
  if (el) {
    e.stopPropagation()
    void go(el.dataset.party!)
  }
}
async function probe() {
  probing = true
  paint()
  try {
    await ask('hello')
    missing = ''
  } catch (e) {
    const code = e instanceof Fault ? e.code : ''
    missing = code === 'absent' || code === 'offline' ? code : ''
    if (!missing && e instanceof Fault) problem = e.message
  } finally {
    probing = false
  }
}

export const party = {
  /** Call before reading the hash as a challenge. Strips `#party.CODE` from the
   * address bar, so an invite never ends up in an ordinary shared link. */
  takeInvite(): string | undefined {
    const code = /^#party\.([A-Za-z0-9]{10})$/.exec(location.hash)?.[1].toUpperCase()
    if (!code) return
    invite = code
    try {
      history.replaceState(null, '', location.pathname + location.search)
    } catch {
      location.hash = ''
    }
    return code
  },
  /** Call once the first board is up. Resumes the room this tab was in. */
  async init(host: Host) {
    game = host
    if (!(await session.restore())) return paint()
    const v = view()
    if (v && unfinished()) enterRound()
    else if (v && !invite) await party.open()
    paint()
  },
  async open(code?: string) {
    if (code) invite = readCode(code) ?? invite
    const el = build()
    if (!el.open) {
      el.innerHTML = `<div class="pp-scroll">${btn('close', icon('X'), 'round close', 'aria-label="Close the party room"')}<div class="pp-notice" data-party="notice" role="alert"></div><div class="pp-body"></div></div><div class="pp-foot"></div>`
      document.body.append(el)
      el.showModal()
    }
    if (invite && invite === view()?.code) invite = undefined
    paint()
    if (!session.inside) {
      await probe()
      paint()
      const name = el.querySelector<HTMLInputElement>('[data-party=name]')
      // Raising a phone keyboard over the choices would hide them.
      if (name && !name.value && matchMedia('(hover: hover)').matches) name.focus()
    } else void session.sync()
  },
  close,
  isOpen: () => !!dialog?.open,
  /** Reports every settled action, including the last. Solo runs are ignored. */
  publish(g: Game) {
    const was = board
    board = session.publish(g) ? g.seed : -1
    if (board !== was) paint()
  },
  /** The cabinet reports every board it opens, or -1 for practice. */
  screen(seed: number) {
    const was = board
    board = seated() && view()!.seed === seed ? seed : -1
    if (game && board !== was) paint()
  },
  /** Fills a slot in the receipt and keeps it current while it is on screen. */
  results(host: HTMLElement) {
    receipt = undefined
    const v = view()
    if (!v || !seated() || board !== v.seed) return
    receipt = document.createElement('div')
    receipt.addEventListener('click', press)
    receiptSeed = v.seed
    host.append(receipt)
    paint()
  },
  /** The table is still waiting for this member's run, whatever the cabinet is showing. */
  get waiting() {
    return unfinished()
  },
  /** The cabinet is showing this member's run in the current round. */
  get active() {
    return seated() && board === view()!.seed
  },
}
// An invite pasted into a tab that already runs the game only changes the hash.
// This listener is registered before the cabinet's own.
window.addEventListener('hashchange', (e) => {
  if (!game || !party.takeInvite()) return
  e.stopImmediatePropagation()
  void party.open()
})
