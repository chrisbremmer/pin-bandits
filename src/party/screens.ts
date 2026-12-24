// Pure templates. Everything typed by a person passes through `esc`.
import { antes, chips } from '../bank'
import type { Member, View } from './api'
import { icon, medal, reactions, stamp } from './art'
import { friendRows, headline, names, roundRows, table, type Book, type Row } from './standings'

const entities: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}
export const esc = (text: string) => text.replace(/[&<>"']/g, (c) => entities[c])
export const btn = (id: string, html: string, cls = '', attrs = '') =>
  `<button type="button" class="${cls}" data-party="${id}" ${attrs}>${html}</button>`

export interface Context {
  view: View
  venue(index: number): string
  /** This device's invite address for the room. */
  link: string
  local: boolean
  sure: string
}
export const self = (v: View) => v.members.find((m) => m.id === v.id)!
export const isHost = (v: View) => v.host === v.id
export const racers = (v: View) => v.members.filter((m) => !m.viewer && !m.gone)
/** Everyone who will hold a chair when the next match starts, as the server counts. */
const lineup = (v: View) =>
  [...racers(v), ...v.members.filter((m) => m.viewer && m.waiting)].slice(0, v.rounds === 1 ? 2 : 8)
/** What the next match would be worth with the present crew. */
export const pot = (v: View) => v.ante * lineup(v).length
/** Whether walking out now would cost this player their ante. */
export const riding = (v: View) => !!v.purse?.open && self(v).anted && racers(v).some((m) => m.id !== v.id)
export const nextVenue = (c: Context) => (c.view.over ? undefined : c.view.route[c.view.round])
// Mid-sentence: "On to the Underworld".
const next = (c: Context) => c.venue(nextVenue(c)!).replace(/^The /, 'the ')
const matchName = (rounds: number) => (rounds === 1 ? 'Duel' : 'Grand Tour')

const pips = (n: number) =>
  `<span class="pp-pips" aria-hidden="true">${[0, 1, 2, 3].map((i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</span>`

export function progress(m: Member): string {
  if (m.gone) return 'Left the crew'
  if (m.stage === 'setup') return m.drop ? 'Drop ' + (m.drop + 1) + ' of 4' : 'Drop 1 of 4'
  if (m.stage === 'doors') return 'Choosing a bonus'
  if (m.stage === 'bonus') return 'On the bonus'
  return m.stage === 'done' ? 'Finished' : 'Watching'
}

// ---- Before a room ----------------------------------------------------------
export function home(o: {
  name: string
  rounds: number
  invite?: string
  book: Book
  me: string
  sure: string
}) {
  const field = `<label class="pp-field">Your name
    <input data-party="name" maxlength="16" autocomplete="nickname" autocapitalize="words" spellcheck="false" enterkeyhint="done" placeholder="Up to 16 letters" value="${esc(o.name)}"></label>`
  if (o.invite)
    return `<h2 id="party-title">You’re invited</h2>
    ${ticket(o.invite)}
    ${field}
    <div class="pp-stack">${btn('join', icon('Users') + ' Join the crew', 'red')}${btn('spectate', icon('Eye') + ' Just watch')}</div>
    <p class="pp-fine">Everyone cracks the same vault. Best haul wins.</p>
    ${btn('uninvite', 'Not this room', 'pp-link')}`
  const kind = (n: number, title: string, text: string) =>
    btn(
      n === 1 ? 'duel' : 'tour',
      `<b>${title}</b><small>${text}</small>`,
      'pp-kind' + (o.rounds === n ? ' on' : ''),
      `aria-pressed="${o.rounds === n}"`,
    )
  return `<h2 id="party-title">Heist crew</h2>
    ${field}
    <div class="pp-kinds">${kind(1, 'Duel', 'Two bandits, one vault')}${kind(5, 'Grand Tour', 'Up to 8, five venues')}</div>
    <div class="pp-stack">${btn('create', 'Open a private room', 'red')}</div>
    <div class="pp-rule"><span>or join a friend</span></div>
    <label class="pp-field">Invite code
      <input data-party="code" maxlength="200" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" placeholder="ABCDE FGHJK"></label>
    <div class="actions">${btn('join', 'Join')}${btn('spectate', icon('Eye') + ' Watch')}</div>
    ${ledgerOfFriends(o.book, o.me, o.sure)}`
}
export function ledgerOfFriends(book: Book, me: string, sure: string) {
  const rows = friendRows(book)
  if (!rows.length)
    return `<section class="pp-paper pp-friends" data-party="friends"><h3>Friends’ ledger</h3><p>Finish a round together and your scores go in the book. It stays on this device.</p></section>`
  const line = rows
    .map(
      (f) =>
        `<tr><th scope="row">${esc(f.name)}${f.name.toLowerCase() === me.toLowerCase() ? ' <small>you</small>' : ''}</th><td>${f.wins}${f.ties ? `<small> +${f.ties} tied</small>` : ''}</td><td>${f.best}</td><td>${f.rounds}</td></tr>`,
    )
    .join('')
  return `<section class="pp-paper pp-friends" data-party="friends"><h3>Friends’ ledger</h3>
    <table><thead><tr><th scope="col">Name</th><th scope="col">Wins</th><th scope="col">Best</th><th scope="col">Rounds</th></tr></thead><tbody>${line}</tbody></table>
    <p>Kept on this device only.</p>${btn('clear', sure === 'clear' ? 'Tear out every page?' : 'Clear the ledger', 'pp-ink')}</section>`
}
export const spelled = (code: string) => code.slice(0, 5) + ' ' + code.slice(5)
function ticket(code: string) {
  return `<div class="pp-ticket"><small>Private invite</small><b data-party="invite" data-code="${esc(code)}" aria-label="Invite code ${esc([...code].join(' '))}">${esc(spelled(code))}</b></div>`
}
export function absent(down: boolean) {
  const local = location.protocol === 'file:'
  const why = down
    ? 'The party server is not answering. Check your connection. If you are the one running it, start it again:'
    : (local ? 'This is the offline copy of the game.' : 'This page is hosted without a party server.') +
      ' Live rooms need the server that comes with the project. On a computer with Node 24 or later, run:'
  return `<h2 id="party-title">${down ? 'The line is dead' : 'No party line here'}</h2>
    <p>${why}</p>
    <div class="pp-paper pp-command"><code>npm run build</code><code>npm run party -- --port 4174</code></div>
    <p>Then open <b>http://localhost:4174</b>. The README covers inviting phones on your network.</p>
    <p class="pp-good"><b>Challenge links still work.</b> Finish a heist, choose Challenge friends, and send them your score to beat.</p>
    <div class="pp-stack">${btn('close', 'Back to the vault', 'red')}${local ? '' : btn('retry', 'Try again')}</div>`
}

// ---- In a room --------------------------------------------------------------
function person(c: Context, m: Member, detail: string, action = '') {
  const v = c.view
  const tags = [m.id === v.host && 'Host', m.id === v.id && 'You'].filter(Boolean)
  const kick =
    // While a pot is riding, only a racer who has gone quiet can be removed.
    isHost(v) && m.id !== v.id && !m.gone && !(v.purse?.open && m.anted && (m.online || m.stage === 'done'))
      ? btn(
          'remove:' + m.id,
          c.sure === 'remove:' + m.id ? 'Remove?' : icon('X'),
          'pp-kick' + (c.sure === 'remove:' + m.id ? ' sure' : ''),
          `aria-label="Remove ${esc(m.name)}"`,
        )
      : ''
  return `<li class="${m.online ? '' : 'away'}${m.gone ? ' gone' : ''}" data-party="member:${m.id}">
    <i class="pp-lamp" aria-hidden="true"></i>
    <span class="pp-who"><b>${esc(m.name)}</b>${tags.map((t) => `<em>${t}</em>`).join('')}<small>${detail}${m.online || m.gone ? '' : ' · away'}</small></span>${action}${kick}</li>`
}
function invites(c: Context) {
  const { lan } = c.view
  const reach =
    !c.local || !isHost(c.view)
      ? ''
      : lan?.length
        ? `<p class="pp-fine">Phones on your network can open this link.</p>`
        : `<p class="pp-fine">This link only opens on this computer. For phones on your Wi-Fi, restart the server with <code>HOST=0.0.0.0</code>.</p>`
  return `${ticket(c.view.code)}
    <div class="actions">${btn('copy', icon('Copy') + ' Copy link')}${typeof navigator.share === 'function' ? btn('share', icon('Share2') + ' Share') : ''}</div>
    <input class="pp-url" data-party="url" readonly hidden aria-label="Invite link" value="${esc(c.link)}">${reach}`
}
/** What the next match costs. The host chooses, and everyone else can read it. */
function stakes(c: Context) {
  const v = c.view
  const split = v.rounds > 1 && lineup(v).length >= 4
  const text = v.ante
    ? `${split ? 'First takes 70%, second 30%.' : 'Best haul takes the pot.'} Ties split it. Short? The crew covers you.`
    : 'Playing for bragging rights.'
  return `<section class="pp-paper pp-ante" data-party="stakes"><h3>Ante <small data-party="pot">${v.ante ? 'Pot ' + chips(pot(v)) : 'No ante'}</small></h3>
    ${
      isHost(v)
        ? `<div class="pp-antes" role="group" aria-label="Ante for each racer">${antes.map((n) => btn('ante:' + n, n ? chips(n) : 'None', 'pp-ink' + (v.ante === n ? ' on' : ''), `aria-pressed="${v.ante === n}"`)).join('')}</div>`
        : v.ante
          ? `<p><b>${chips(v.ante)} chips each</b></p>`
          : ''
    }<p>${text}</p></section>`
}
/** The pot of the match on screen, and who took it once that is known. */
export function purse(v: View) {
  if (!v.purse) return ''
  const total = `<span data-party="pot">Pot ${chips(v.purse.pot)}</span>`
  if (v.purse.open) return `<p class="pp-pot">${total}<b>On the line</b></p>`
  const me = self(v)
  const winners = v.members.filter((m) => m.payout)
  const mine = me.anted && me.payout
  const even = winners.length > 1 && winners.every((m) => m.payout === mine)
  const line = mine
    ? `You ${even ? 'split it for' : 'won'} ${chips(mine)} chips`
    : winners.map((m) => `${esc(m.name)} won ${chips(m.payout!)}`).join(' · ')
  return `<p class="pp-pot${mine ? ' won' : ''}">${total}<b data-party="winnings">${line}</b></p>`
}
const callOff = (c: Context) =>
  isHost(c.view) && c.view.purse?.open
    ? `<div class="pp-stack">${btn('off', c.sure === 'off' ? 'End the match for everyone?' : 'Call it off and refund all', c.sure === 'off' ? 'sure' : '')}</div>`
    : ''
export function lobby(c: Context) {
  const v = c.view
  const me = self(v)
  const chairs = v.rounds === 1 ? 2 : 8
  const crew = v.members.map((m) =>
    person(
      c,
      m,
      m.waiting ? 'Waiting for a chair' : m.viewer ? 'Watching' : m.ready ? 'Ready' : 'Looking at the ante',
    ),
  )
  const swap = me.viewer
    ? me.waiting
      ? btn('stand', 'Just watch')
      : btn('sit', 'Take a chair')
    : btn('stand', 'Sit out')
  return `<h2 id="party-title">${matchName(v.rounds)}</h2>
    <p class="pp-sub">${v.rounds === 1 ? 'One vault at a surprise venue. Best haul wins.' : 'Five vaults, five venues. Highest total wins.'}</p>
    <div class="pp-cols"><div>${invites(c)}</div>
    <div>${stakes(c)}<section class="pp-paper"><h3>The crew <small>${racers(v).length} of ${chairs} chairs</small></h3><ul class="pp-roster" data-party="roster">${crew.join('')}</ul></section>
    <div class="actions">${isHost(v) ? btn(v.rounds === 1 ? 'mode:5' : 'mode:1', v.rounds === 1 ? 'Make it a Tour' : 'Make it a Duel') : ''}${swap}</div></div></div>`
}
export function racing(c: Context) {
  const v = c.view
  const me = self(v)
  const sealed = !me.viewer && me.stage !== 'done'
  const row = (m: Member) => {
    const score = m.scores[v.round - 1]
    const detail = m.stage === 'setup' || m.stage === 'doors' ? pips(m.drop) + ' ' + progress(m) : progress(m)
    const watch = m.actions && m.id !== me.id && !m.gone
    return person(
      c,
      m,
      typeof score === 'number' ? `Finished · <strong>${score}</strong>` : detail,
      watch
        ? btn(
            'watch:' + m.id,
            icon(m.stage === 'done' ? 'Play' : 'Eye') + (m.stage === 'done' ? ' Replay' : ' Watch'),
            'pp-ink',
          )
        : '',
    )
  }
  const field = v.members.filter((m) => !m.viewer)
  const crowd = v.members.filter((m) => m.viewer)
  const slow = racers(v).some((m) => m.id !== me.id && m.stage !== 'done')
  return `<h2 id="party-title">${c.venue(v.seed)}</h2>
    <p class="pp-sub">${v.rounds === 1 ? 'Duel' : 'Round ' + v.round + ' of 5'} · ${sealed ? 'Same vault for everyone' : me.viewer ? 'You are watching' : 'Your haul <b>' + (me.scores[v.round - 1] ?? 0) + '</b>'}</p>
    ${purse(v)}
    <section class="pp-paper"><h3>On the job</h3><ul class="pp-roster" data-party="roster">${field.map(row).join('')}</ul>${crowd.length ? `<p>Watching: ${esc(names(crowd.map((m) => m.name)))}</p>` : ''}</section>
    ${sealed && slow ? '<p class="pp-fine">Rivals’ shots and bonus stay sealed until you finish. No clock, take your time.</p>' : ''}
    ${isHost(v) && slow ? '<p class="pp-fine">Someone gone quiet? Remove them with × and the round can finish. Rounds they completed stay on the table.' + (v.purse ? ' Their ante stays in the pot.' : '') + '</p>' : ''}
    ${callOff(c)}
    ${v.round > 1 ? standings(c) : ''}`
}

const cell = (n: number | null | undefined) => (typeof n === 'number' ? String(n) : '–')
export function standings(c: Context) {
  const v = c.view
  const rows = table(v)
  const tour = v.rounds > 1
  const body = rows
    .map(
      (r) =>
        `<tr class="${r.member.id === v.id ? 'me' : ''}" data-party="row:${r.member.id}"><td>${r.scores.some((n) => n !== null) ? (r.tied ? '=' : '') + r.place : ''}</td><th scope="row">${esc(r.member.name)}${r.member.gone ? ' <small>left</small>' : ''}${tour ? `<small class="pp-rounds">${r.scores.map(cell).join(' · ')}</small>` : ''}</th>${
          tour
            ? Array.from(
                { length: v.rounds },
                (_, i) => `<td class="pp-round">${i < v.round ? cell(r.scores[i]) : ''}</td>`,
              ).join('')
            : ''
        }<td><b>${r.scores.some((n) => n !== null) ? r.total : '–'}</b></td></tr>`,
    )
    .join('')
  return `<section class="pp-paper pp-table" data-party="standings"><h3>${tour ? 'Tour standings' : 'Final haul'}</h3><table><thead><tr><th scope="col"><span class="pp-sr">Place</span></th><th scope="col">Name</th>${
    tour
      ? Array.from({ length: v.rounds }, (_, i) => `<th scope="col" class="pp-round">R${i + 1}</th>`).join('')
      : ''
  }<th scope="col">${tour ? 'Total' : 'Points'}</th></tr></thead><tbody>${body}</tbody></table></section>`
}
function podium(rows: Row[]) {
  const top = rows.filter((r) => r.place <= 3 && r.scores.some((n) => n !== null))
  // Everyone tied for a step stands on it. A crowd is clearer in the table.
  if (top.length > 4) return ''
  // Best in the middle: second, first, third.
  const order: Row[] = []
  top.forEach((r, i) => (i % 2 ? order.unshift(r) : order.push(r)))
  return `<div class="pp-podium" aria-hidden="true">${order
    .map(
      (r) =>
        `<div class="step p${r.place}">${medal(r.place)}<b>${esc(r.member.name)}</b><span>${r.total}</span></div>`,
    )
    .join('')}</div>`
}
export function finished(c: Context) {
  const v = c.view
  const rows = v.over ? table(v) : roundRows(v, v.round)
  const replays = v.members.filter((m) => m.actions?.length && !m.viewer && m.stage === 'done')
  return `<h2 id="party-title">${esc(headline(rows, v.id, v.over))}</h2>
    <p class="pp-sub">${v.over ? matchName(v.rounds) + ' complete' : 'Round ' + v.round + ' of 5 · ' + c.venue(v.seed)}</p>
    ${purse(v)}
    <div class="pp-cols"><div>${podium(rows)}</div><div>${standings(c)}</div></div>
    ${replays.length ? `<div class="pp-replays">${replays.map((m) => btn('watch:' + m.id, icon('Play') + ' ' + (m.id === v.id ? 'Your' : esc(m.name) + '’s') + ' run')).join('')}</div>` : ''}
    ${v.over ? stakes(c) : ''}
    <details class="pp-manage"><summary>Crew and invite</summary>${invites(c)}<section class="pp-paper"><ul class="pp-roster" data-party="roster">${v.members.map((m) => person(c, m, m.waiting ? 'In for the next match' : m.gone ? 'Left the crew' : m.viewer ? 'Watching' : 'Here')).join('')}</ul></section>
    <div class="actions">${isHost(v) && v.over ? btn('mode:' + v.rounds, 'Back to the lobby') : ''}${self(v).viewer && !self(v).waiting ? btn('sit', 'Play next match') : ''}</div>${callOff(c)}</details>`
}

/** What this member can do next. Shared by the dialog and the receipt. */
export function onward(c: Context, sealed: boolean, entered: boolean): string {
  const v = c.view
  const me = self(v)
  const host = v.members.find((m) => m.id === v.host)
  if (sealed)
    return btn(
      'play',
      entered
        ? 'Back to my heist'
        : icon('Play') + (me.drop || me.actions?.length ? ' Resume' : ' Play') + ' round ' + v.round,
      'red',
    )
  if (v.round && !v.done) {
    const left = racers(v).filter((m) => m.stage !== 'done')
    const others = left.filter((m) => m !== me)
    return `<p class="pp-wait" role="status">${others.length ? 'Waiting for ' + esc(names(others.map((m) => m.name))) : 'Sending in your haul…'}</p>`
  }
  const fresh = !v.round || v.over
  const ready = fresh ? lineup(v).length : racers(v).length
  const price = fresh && v.ante ? ` · ${chips(v.ante)} chips` : ''
  if (isHost(v)) {
    const label = !v.round
      ? v.rounds === 1
        ? 'Start the duel'
        : 'Start the tour'
      : v.over
        ? icon('RotateCcw') + ' Rematch'
        : 'On to ' + next(c)
    const unsure = price ? lineup(v).filter((m) => m !== me && !m.ready) : []
    if (ready >= 2 && unsure.length)
      return `<p class="pp-wait" role="status">Waiting for ${esc(names(unsure.map((m) => m.name)))} to ante</p>`
    if (ready >= 2) return btn('next', label + (lineup(v).includes(me) ? price : ''), 'red')
    return v.round && !v.over
      ? btn('mode:' + v.rounds, 'Back to the lobby', 'red')
      : `<p class="pp-wait" role="status">${v.round ? 'Invite someone for a rematch' : 'Waiting for a rival to join'}</p>`
  }
  if (price && lineup(v).includes(me)) {
    if (!me.ready) return btn('ready', 'Ready' + price, 'red')
    return btn('unready', 'You’re in · tap to back out')
  }
  const what = !v.round ? 'start' : v.over ? 'call a rematch' : 'open ' + next(c)
  return `<p class="pp-wait" role="status">Waiting for ${esc(host?.name ?? 'the host')} to ${what}</p>`
}
export const reactionBar = () =>
  `<div class="pp-reactions" role="group" aria-label="Send a reaction">${reactions.map((r, i) => btn('react:' + i, stamp(i), 'pp-react', `aria-label="${r}" title="${r}"`)).join('')}</div>`
