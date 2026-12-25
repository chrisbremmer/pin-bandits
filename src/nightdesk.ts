// Tonight's job at the desk: which job is in hand, what is kept of each night, a friend's
// link and the one that goes out. src/night.ts makes the night and reads the links.
// src/jobdesk.ts deals every card, and asks here for what a night prints on it.
import './night.css'
import { button, icon } from './panels'
import { gadget } from './games/kit'
import { isAlias } from './names'
import { another, sent, settled, signature } from './pen'
import { shoot } from './physics'
import { supply, type Shoot } from './shot'
import * as job from './job'
import * as night from './night'
import * as tin from './tin'
import { venues } from './tricks'
import { count, list, low, nth } from './today/day'

/** The parts of the desk that go with one job. */
interface Hand {
  sheet: job.Sheet
  told: boolean
  crew: string[]
  also: string[][]
}
/** What a device keeps of the nights. */
interface Shelf {
  /** Jobs put down half way, by night. The player's own is under `own`. */
  down: Record<string, Hand>
  /** Nights that are over: the one go that counts, as a link, whom the tin paid, and what it held then. */
  gone: Record<string, { link: string; also: string[]; tin?: number }>
  /** What friends have sent, by night. */
  mail: Record<string, string[]>
  /** The last evening whose job was offered at the plain address, or turned down on its card. */
  offered?: string
  /** The books as they stand, while a practice writes in a copy of them. */
  books?: tin.Books
  /** The name drawn before there was one for the whole game. */
  name?: string
}
/** What the nights add to the desk. */
export interface Nights {
  /** The night whose job is in hand, or whose start card is up. None is the player's own. */
  night?: string
  /** The job in hand counts for nothing. */
  practice?: boolean
  nights: Shelf
}
type Desk = Nights & Omit<Hand, 'sheet'> & { sheet?: job.Sheet; books: tin.Books; jobs: number }
/** What the rest of the desk lends this part. */
interface Bench {
  /** The desk as it is on file. */
  desk(): Desk
  save(): void
  /** Takes another job in hand, and reads it back as a saved one is. */
  take(hand: Partial<Desk>): void
  /** Puts up whatever is in hand: its vault, its card, or a start card. */
  resume(): void
  toast(text: string): void
  /** The calendar day here. */
  day(): string
  shots: Shoot
}
const own = 'own'
/** The day after a day. */
const after = (day: string) => new Date((nth(day) + 1) * 86400000).toISOString().slice(0, 10)
const still = () => !!document.querySelector('#app.still')
/** The last of these days that will do, newest first. A go is played through to be looked at, so
 * nobody looks further back than they have to. */
function latest(days: string[], will: (day: string) => boolean, most = 1) {
  const found: string[] = []
  for (const day of days.sort().reverse()) {
    if (found.length === most) break
    if (will(day)) found.push(day)
  }
  return found
}
/** How many nights a score between friends goes back. */
const score = 30
const n = (x: number) => x.toLocaleString('en-US')
const plural = (x: number, word: string) => `${x} ${word}${x === 1 ? '' : 's'}`
const busy = (s?: job.Sheet) => s?.state === 'vault' || s?.state === 'offer'
const over = (s?: job.Sheet) => !!s && !busy(s)
/** The vault a job stands at: the next one, while a gadget is owed. */
const at = (s: job.Sheet) => s.stop + Number(s.state === 'offer')
const stood = ({ sheet, crew }: Pick<Hand, 'sheet' | 'crew'>) =>
  `Vault ${at(sheet) + 1} of ${job.stopsOn(sheet.tier)}, for ${crew[at(sheet)]}`

/** The nights on file, without whatever makes no sense or belongs to another edition. A
 * practice that could not be picked up again leaves the books as they were before it. */
export function nightly(saved: unknown, kept: boolean): Nights & { books?: tin.Books } {
  const { night: day, practice, nights } = Object(saved),
    { down, gone, mail, offered, books, name } = Object(nights),
    on = night.isDay(day),
    trying = on && practice === true && !!books
  const by = <T>(all: unknown, keep: (x: any) => boolean) =>
    Object.fromEntries(
      Object.entries(Object(all)).filter(([to, x]) => (to === own || night.isDay(to)) && keep(x)),
    ) as Record<string, T>
  return {
    ...(on && { night: day }),
    ...(trying && kept && { practice: true }),
    ...(trying && !kept && { books: tin.read(books) }),
    nights: {
      down: by<Hand>(
        down,
        (x) => x?.sheet?.edition === job.edition && busy(x.sheet) && tin.listed(x.crew?.[at(x.sheet)]),
      ),
      gone: by(
        gone,
        (x) =>
          night.ours(x?.link) &&
          Array.isArray(x.also) &&
          x.also.every(tin.listed) &&
          (x.tin === undefined || Number.isInteger(x.tin)),
      ),
      mail: by(mail, (x) => Array.isArray(x) && x.every(night.ours)),
      ...(night.isDay(offered) && { offered }),
      ...(trying && kept && { books: tin.read(books) }),
      ...(isAlias(name) && { name }),
    },
  }
}

/** A letter nobody has opened: what somebody did here stays inside until one's own go is over. */
const envelope =
  '<svg viewBox="0 0 64 46" aria-hidden="true"><path class="sheet" d="M3 5Q32 2 61 4Q63 24 60 43Q31 45 4 42Q1 23 3 5Z"/><path d="M4 6Q18 19 32 27Q47 17 60 5"/><path d="M5 41Q14 31 23 22M59 41Q50 31 41 22"/><circle class="wax" cx="32" cy="26" r="7.5"/><path class="mark" d="M29 26L31.5 28.5L35.5 23.5"/></svg>'

export function nightDesk(bench: Bench) {
  const desk = () => bench.desk()
  /** The night of a letter that has just come, and what it says of its sender. */
  let letter: { day: string; says: string } | undefined
  /** Why a link was refused. The next card says so, and a start card for as long as it is up. */
  let refused = ''
  /** The front page of a night has just come off the press. It is counted up once. */
  let hot = false

  // ─────────────── goes, one's own and friends'

  const known = new Map<string, night.Go | undefined>()
  /** Whatever plays a go through. A whole job is some forty balls. A phone would take seconds
   * to work them out, and the table has every one of them. */
  function tabled<T>(work: (shots: Shoot) => T) {
    supply(bench.shots)
    try {
      return work(bench.shots)
    } finally {
      supply(shoot)
    }
  }
  /** The go behind a link, played through once. */
  const read = (link: string) => tabled((shots) => night.unpack(link, shots))
  /** The same for a link that was good when it was filed. */
  function open(link: string) {
    if (!known.has(link))
      try {
        known.set(link, read(link))
      } catch {
        known.set(link, undefined)
      }
    return known.get(link)
  }
  const friends = (day: string) => (desk().nights.mail[day] ?? []).flatMap((link) => open(link) ?? [])
  /** The one go of a night that counts, once it is over. */
  const counted = (day: string) => {
    const gone = desk().nights.gone[day]
    return gone && open(gone.link)?.sheet
  }
  /** The name on a link. Everything a player signs has the same one. */
  const signed = () => signature(desk().nights.name)
  /** Writes down the go that counts, the moment it is over. The first one stands, whatever comes after it. */
  function file() {
    const { night: day, practice, sheet, also, nights, books } = desk()
    hot = !!day && over(sheet)
    if (day && !practice && sheet && over(sheet))
      nights.gone[day] ??= {
        link: night.pack({ day, name: signed(), sheet }),
        also: also.flat(),
        tin: books.tin,
      }
  }

  // ─────────────── which job is in hand

  /** Takes the job of a night in hand, or the player's own. What was in hand is put down as it stood. */
  function turn(to: string) {
    const d = desk(),
      { sheet, told, crew, also, nights } = d,
      was = d.night ?? own
    if (was === to && !d.practice) return
    // Whoever goes from tonight's start card to another job has had their say about it.
    if (was === bench.day() && !sheet) nights.offered = was
    // A practice is nobody's, and what it did to the books goes with it.
    if (d.practice) d.books = nights.books ?? d.books
    else if (sheet && busy(sheet)) nights.down[was] = { sheet, told, crew, also }
    delete nights.books
    const go = to === own ? undefined : counted(to),
      hand: Partial<Hand> | undefined = go
        ? {
            sheet: go,
            told: true,
            crew: night.crew(to),
            also: go.log.map((_, i) => (i ? [] : nights.gone[to].also)),
          }
        : nights.down[to]
    delete nights.down[to]
    bench.take({ night: to === own ? undefined : to, practice: undefined, ...hand })
  }
  /** The way in. The front door is tonight's. A refresh comes back to whatever was in hand. */
  function door(front: boolean) {
    const { night: day, practice, sheet, nights } = desk(),
      on = bench.day(),
      elsewhere = !!day && day !== on
    // A start card with a friend's letter on it is something to come back to, whatever night it is.
    const reading = !sheet && !!day && friends(day).length > 0
    if (letter) turn(letter.day)
    else if (
      busy(sheet)
        ? front && (practice || (day !== on && !nights.gone[on]))
        : front || (sheet ? elsewhere : !reading)
    )
      turn(on)
    bench.resume()
    // Both have been there, so what the letter brought is what they came to see. Where it is in
    // view already, the page stays at its top.
    if (letter?.says) document.querySelector('.reply')?.scrollIntoView({ block: 'nearest' })
    // On a vault there is no card to say it.
    const news = refused || letter?.says
    letter = undefined
    if (news && !document.querySelector('dialog[open]')) {
      bench.toast(news)
      refused = ''
    }
  }
  /** Tonight's is there and not begun, for whoever has ever been to a night. Nobody else hears of it. */
  function due() {
    const { night: day, sheet, nights } = desk(),
      { down, gone, mail, offered } = nights,
      on = bench.day(),
      been = day ?? offered ?? [down, gone, mail].flatMap((all) => Object.keys(all)).find((to) => to !== own)
    return !!been && !gone[on] && !down[on] && !(day === on && sheet)
  }
  /** Tonight's start card has been up. From here on it waits on its ticket. */
  function offer() {
    desk().nights.offered = bench.day()
    bench.save()
  }
  /** The vault a practice starts at. */
  let from = 0
  /** The night's job once more, with a copy of the books: from its first vault, or from a later one
   * just as it was dealt in the go that counts, with the kit there was by then. */
  function again(stop = from) {
    const d = desk(),
      day = d.night,
      go = day && counted(day)
    if (go) {
      const books = (d.practice && d.nights.books) || d.books
      d.nights.books = books
      from = stop
      let at = 0
      for (let k = 0; k < stop; at++) if (go.inputs[at].type === 'gadget') k++
      const sheet = tabled((shots) => job.replay(go.seed, go.tier, go.inputs.slice(0, at), shots))
      bench.take({
        night: day,
        practice: true,
        books,
        sheet,
        crew: night.crew(day),
        also: sheet.log.map(() => []),
      })
    }
    bench.resume()
  }

  // ─────────────── the letters

  /** A friend's link in the address. It is played through before a word of it is believed, kept with
   * its night, and taken out of the address, where the job itself stands from then on. */
  function mail() {
    const link = location.hash
    if (!night.sent(link)) return
    refused = ''
    try {
      history.replaceState({ challenge: '' }, '', location.pathname + location.search + '#job')
    } catch {
      /* local documents may restrict URL updates */
    }
    try {
      const { day, sheet, ...from } = read(link),
        { nights } = desk(),
        mine = counted(day)
      letter = { day, says: '' }
      // One's own, come back from a chat, is no news.
      if (mine && night.same(mine, sheet)) return
      letter.says = night.heard({ sheet, ...from })
      // The same go under another name is the same friend, who has signed since.
      const others = (nights.mail[day] ?? []).filter((old) => !night.same(open(old)?.sheet ?? sheet, sheet))
      nights.mail[day] = [...others, link]
      bench.save()
    } catch (e) {
      letter = undefined
      refused = (e as Error).message
      turn(bench.day())
    }
  }
  /** A line has gone out, so the name under it is theirs from now on. */
  function gone() {
    sent()
    document.querySelector('[data-cmd="job:reroll"]')?.remove()
  }
  /** Out it goes: by the phone's own sheet where there is one, and onto the clipboard otherwise. */
  async function send() {
    const { night: day, practice, sheet } = desk()
    if (!day || practice || !sheet || !over(sheet)) return
    const go = { day, name: signed(), sheet },
      text = tabled((shots) => night.line(go, day === bench.day(), shots)),
      url = location.href.split('#')[0] + night.pack(go)
    if (typeof navigator.share === 'function')
      try {
        await navigator.share({ title: 'Pin Bandits', text, url })
        return gone()
      } catch (e) {
        // Put away again, or up already. Nobody asked for a copy.
        if (['AbortError', 'InvalidStateError'].includes((e as Error).name)) return
      }
    const say = (words: string) => {
      const under = document.querySelector('[data-cmd="job:send"] small')
      if (under) under.textContent = words
      gone()
    }
    try {
      await navigator.clipboard.writeText(text + ' ' + url)
      say('copied. Paste it in the chat')
    } catch {
      // Browsers hide the clipboard on plain http. The line is put where a finger can reach it.
      document.querySelector('.chatline')?.remove()
      const line = document.createElement('p')
      line.className = 'chatline'
      line.textContent = text + ' ' + url
      document.querySelector('dialog .press')?.after(line)
      getSelection()?.selectAllChildren(line)
      if (document.execCommand('copy')) {
        line.remove()
        return say('copied. Paste it in the chat')
      }
      say('copy the line that is selected')
      line.scrollIntoView({ block: 'center' })
    }
  }

  // ─────────────── what a night prints on the desk's cards

  const title = (day?: string) =>
    !day ? 'Your job' : day === bench.day() ? 'Tonight’s job' : 'The job of ' + night.date(day)
  /** Over any card: why a link was refused, and that a practice is one. */
  function note() {
    const why = refused
    if (desk().sheet) refused = ''
    return `${why && `<p class="refused" role="status">${why}</p>`}${desk().practice ? '<p class="practice">Just for practice. Nothing on this card is kept.</p>' : ''}`
  }
  /** What friends have sent for the night on the start card. How it was done stays sealed. */
  function letters() {
    const { night: day } = desk(),
      all = day ? friends(day) : []
    return all.length
      ? `<div class="letter">${envelope}<div>${all
          .map((go) => `<p>${night.heard(go).replace(go.name, `<b>${go.name}</b>`)}</p>`)
          .join('')}<small>How it was done stays sealed until your own go is over.</small></div></div>`
      : ''
  }
  /** How somebody stands with a friend, by their names on the links, over the nights both have
   * finished: up to the one on the card, so that an old page goes on saying how it stood then. */
  function stand(name: string, till: string) {
    const { gone, mail } = desk().nights,
      theirs: Record<string, job.Sheet> = {},
      own: Record<string, job.Sheet> = {}
    const both = latest(
      Object.keys(gone),
      (to) => {
        const go = to <= till && mail[to] && friends(to).findLast((go) => go.name === name),
          mine = go && counted(to)
        if (mine) [own[to], theirs[to]] = [mine, go.sheet]
        return !!mine
      },
      score,
    )
    if (!both.length) return ''
    const at = tabled((shots) => night.standing(own, theirs, shots)),
      level = at.nights - at.mine - at.theirs
    return `${both.length === score ? 'The last ' + low(score) : count(at.nights)} night${at.nights === 1 ? '' : 's'}: you ${at.mine}, ${name} ${at.theirs}${level ? `, level ${level}` : ''}.`
  }
  /** Everybody who has done this night's job, the best go first. */
  const order = (sheet: job.Sheet, all: Pick<night.Go, 'name' | 'sheet'>[]) =>
    tabled((shots) =>
      night.ranked([{ name: 'You', sheet, me: true }, ...all.map((go) => ({ ...go, me: false }))], shots),
    )
  const versus = (sheet: job.Sheet, friend: night.Go) =>
    tabled((shots) => night.between(sheet, friend, shots))

  /** The letters of a night whose go is over, open. With one friend it is a sentence on the two of
   * them, and with more a line for each in the order of how they went. */
  function reply(opening: boolean) {
    const { night: day, practice, sheet } = desk(),
      all = day && !practice ? friends(day) : []
    if (!all.length) return ''
    const goes = order(sheet!, all),
      // Your own line is always among them, with the place it has.
      short = goes
        .map((go, i) => ({ ...go, i }))
        .filter(({ me }, i) => me || i < (goes.findIndex((g) => g.me) < 5 ? 5 : 4))
    const says =
      all.length === 1
        ? `<b>${all[0].name}</b><p>${versus(sheet!, all[0])}</p><small>${stand(all[0].name, day!)}</small>`
        : `<table><thead><tr><td></td><th scope="col">Vaults</th><th scope="col">Alarms</th><th scope="col">Balls</th></tr></thead><tbody>${short
            .map(
              ({ name, sheet: s, me, i }) =>
                `<tr${me ? ' class="me"' : ''}><th scope="row"><i>${i + 1}</i> ${name}</th><td>${night.paid(s)}</td><td>${s.alarms}</td><td>${n(tabled((shots) => night.aimed(s, shots)))}</td></tr>`,
            )
            .join('')}</tbody></table>`
    // The envelope lies over the letter until its seal is broken. What it says is there all along.
    const cover = `<div class="cover" aria-hidden="true"><i class="flap"></i><b>${all.length === 1 ? all[0].name : low(all.length) + ' letters'}</b><i class="wax"></i></div>`
    return `<section class="reply${opening ? ' opening' : ''}">${says}${opening ? cover : ''}</section>`
  }
  /** The night's goes side by side, vault by vault. */
  function beside() {
    const { night: day, practice, sheet } = desk(),
      all = day && !practice ? friends(day) : []
    if (!all.length) return ''
    // Balls count on the vaults they cracked, so a go without one has no such figure.
    const balls = (s: job.Sheet) => {
      const made = tabled((shots) => night.aimed(s, shots))
      return made ? `${n(made)} with the balls. ` : ''
    }
    const row = ({ name, sheet: s }: Pick<night.Go, 'name' | 'sheet'>) =>
      `<tbody><tr><th scope="row">${name}</th>${night
        .vaults(s)
        .map(
          ({ took, rang }) =>
            `<td>${took ? n(took) : rang ? 'shut' : '–'}${rang ? `<small>${plural(rang, 'alarm')}</small>` : ''}</td>`,
        )
        .join('')}</tr>
      <tr><td colspan="${job.stopsOn(s.tier) + 1}">${balls(s)}${s.kit.length ? 'Picked ' + s.kit.map((id) => gadget(id)!.name).join(', ') : 'No gadgets'}.</td></tr></tbody>`
    return `<div class="beside"><table><caption>Vaults count first, then fewer alarms, then the points made with the balls.</caption><thead><tr><td></td>${night
      .vaults(sheet!)
      .map((_, i) => `<th scope="col">Vault ${i + 1}</th>`)
      .join('')}</tr></thead>${order(sheet!, all).map(row).join('')}</table>${
      all.length > 1
        ? all.map((go) => `<p><b>${go.name}.</b> ${versus(sheet!, go)} ${stand(go.name, day!)}</p>`).join('')
        : ''
    }</div>`
  }
  /** What there is to come back for: tonight's while that is still to be done, and then tomorrow's. */
  function morrow() {
    const { night: day, nights } = desk(),
      on = bench.day(),
      tonight = day !== on && !nights.gone[on]
    return `<p class="morrow"><b>${tonight ? 'Tonight' : 'Tomorrow'}.</b> ${night.special(tonight ? on : after(on))}</p>`
  }
  /** Over the next night's card: how the last one went between friends. A night nobody else has
   * done is nothing to compare, and one that was missed is not mentioned. */
  function since() {
    const { night: day, nights } = desk()
    const [last] = day ? latest(Object.keys(nights.gone), (to) => to < day && friends(to).length > 0) : []
    const mine = last && counted(last)
    if (!mine) return ''
    const all = friends(last),
      when = after(last) === bench.day() ? 'Last night' : night.date(last),
      goes = order(mine, all),
      [top, ...others] = goes.slice(0, 3).map(({ name, me }) => (me ? 'you' : name)),
      place = goes.findIndex((go) => go.me) + 1
    return all.length === 1
      ? `<div class="since"><b>${when}, you and ${all[0].name}</b><p>${versus(mine, all[0])}</p><small>${stand(all[0].name, last)}</small></div>`
      : `<div class="since"><b>${when}</b><p>${top === 'you' ? 'You' : top} did best, then ${list(others)}.${place > 3 ? ` You came ${place}th of ${goes.length}.` : ''}</p></div>`
  }
  /** Dot's word under a night the bells ended, by how many had been paid. */
  const kettle = [
    'Nobody laughs at this desk. That first door can be learned.',
    'One wage more than Vanderhoard paid all winter. That second door can be learned.',
    'Two of them eat well tonight. That last door can be learned.',
  ]
  /** The front page a night ends on: its three names, what friends did with the same three, and what
   * comes next. The rest is behind one tap. */
  function page(headline: string) {
    const { night: day, practice, sheet, also } = desk(),
      s = sheet!,
      plan = job.tour(s.seed, s.tier),
      won = s.state === 'done',
      just = hot,
      counting = won && just && !still(),
      opening = (just || !!letter?.says) && !still(),
      held = night.stuck(s),
      story = won && tabled((shots) => night.story(s, shots)),
      // A practice pays nobody. What its copy of the tin did is not said.
      extra = practice ? [] : also.flat(),
      left = practice ? undefined : desk().nights.gone[day!]?.tin
    hot = false
    let sum = 0
    const rows = night.crew(day!).map((name, i) => {
      const e = s.log.find((e) => e.stop === i && job.cracked(e)),
        short = held.filter(({ stop }) => stop === i).map((at) => n(at.short))
      if (e) sum += e.score
      const how = e
        ? `${n(e.score)} taken, ${n(e.target)} owed${short.length ? `, after ${plural(short.length, 'alarm')}` : ''}`
        : `${n(plan[i].target)} owed. ${short.length ? `Short by ${list(short)}` : 'Nobody got there'}`
      return `<li${e ? ` data-sum="${sum}"` : ' class="held"'}><span><b>${name}</b><small>${venues[plan[i].venue].name}: ${how}.</small></span><em class="stamp ${e ? 's3' : 'early'}">${practice ? (e ? 'Cracked' : 'Shut') : e ? 'Paid' : 'Still owed'}</em></li>`
    })
    return `<div class="paper press nightly${won ? '' : ' early'}${counting ? ' counting' : ''}"><header><b>The Evening Racket</b><small><span>Halftone City</span><span>${night.date(day!)}</span><span>Late edition</span></small></header>
    <h2>${headline}</h2>
    <div class="lede"><figure><img src="/lookout.webp" alt=""></figure><p class="deck">${won ? `All ${low(plan.length)} paid${story ? ': ' + story : ''}.` : `“${kettle[night.paid(s)]}” <i>Dot</i>`}</p></div>
    <ol class="haul names">${rows.join('')}</ol>
    ${extra.length ? `<p class="also">The tin was full, and paid ${list(extra)} as well.</p>` : ''}${reply(opening)}${practice ? '' : morrow()}
    <details class="rest"><summary>The whole night</summary>${beside()}<p class="facts"><b data-take="${sum}">${n(counting ? 0 : sum)}</b> taken. Alarms: ${s.alarms} of ${job.alarms}.${s.kit.length ? ` Carried: ${s.kit.map((id) => gadget(id)!.name).join(', ')}.` : ''}${left === undefined ? '' : ` The tin holds ${n(left)} of ${n(tin.full)}.`}</p></details></div>`
  }
  /** Every other way on: tonight's, the player's own, and whatever night was put down half way. */
  function ways() {
    const { night: day, practice, sheet, nights } = desk(),
      { down, gone } = nights,
      on = bench.day(),
      here = day ?? own
    const way = (cmd: string, name: string, says = '') =>
      button('job:' + cmd, `<b>${name}</b>${says && `<small>${says}</small>`}`, 'way')
    const all: string[] = []
    if (practice) all.push(way('turn:' + here, 'Back to the front page', 'the go that counts'))
    else if (day && over(sheet)) {
      const { stop, state } = sheet!
      if (state === 'off' && stop)
        all.push(
          way(
            'again:' + stop,
            stop === job.stopsOn(sheet!.tier) - 1 ? 'Practise the last vault' : `Practise vault ${stop + 1}`,
            'as it was dealt to you',
          ),
        )
      all.push(way('again:0', 'Play it again', 'just for practice'))
    }
    if (here !== on)
      all.push(
        way(
          'turn:' + on,
          'Tonight’s job',
          down[on] ? stood(down[on]) : gone[on] ? 'done. Its front page' : 'the same for everybody',
        ),
      )
    if (here !== own)
      all.push(
        down[own]
          ? way('turn:' + own, 'Your own job waits', stood(down[own]))
          : way('turn:' + own, 'A job of your own', 'as often as you like'),
      )
    for (const other of Object.keys(down).sort().reverse())
      if (![own, on, here].includes(other)) all.push(way('turn:' + other, title(other), stood(down[other])))
    return `<div class="ways">${all.join('')}</div>${busy(sheet) ? '' : past()}`
  }
  /** The last few nights that are done, or that a friend has written about. Nothing here is missed:
   * a night without either is not in the row. */
  function past() {
    const { night: day, nights } = desk(),
      { down, gone, mail } = nights
    const days = latest(
      [...new Set([...Object.keys(gone), ...Object.keys(mail)])],
      (to) => ![day, bench.day()].includes(to) && !down[to] && (!!gone[to] || friends(to).length > 0),
      4,
    )
    return days.length
      ? `<div class="past" role="group" aria-label="Other nights">${days
          .map((to) =>
            button(
              'job:turn:' + to,
              `<b>${night.date(to)}</b><small>${gone[to] ? 'done' : 'a letter'}</small>`,
            ),
          )
          .join('')}</div>`
      : ''
  }
  /** The name under a line that goes out. Until the first one has, it is new to its owner as well. */
  const under = () => (settled() ? 'signed ' : 'you are ') + signed()
  /** The big button under a night's front page. The player's own page has another. */
  const next = () =>
    desk().practice
      ? button('job:again', 'Once more', 'red')
      : desk().night
        ? button(
            'job:send',
            `${icon('Share2')}<span>Send it to a friend<small>${under()}</small></span>`,
            'red sendoff',
          ) + (settled() ? '' : button('job:reroll', icon('Shuffle'), 'reroll', 'aria-label="Another name"'))
        : ''

  // A start card of tonight's turns with the day: at midnight, or when a demo is moved on to tomorrow.
  // One with a friend's letter on it stays, and only says that its night is no longer tonight. So does
  // a front page, whose last line is about the next night.
  let clock: ReturnType<typeof setInterval> | undefined
  function watch() {
    clearInterval(clock)
    const on = bench.day()
    clock = setInterval(() => {
      const start = !!document.querySelector('dialog[open] .scales'),
        up = start || !!document.querySelector('dialog[open] .nightly')
      if (!up) refused = ''
      if (!up || (start && desk().night !== on)) return clearInterval(clock)
      if (bench.day() === on) return
      if (start && !friends(on).length) turn(bench.day())
      bench.resume()
    }, 1000)
  }

  return {
    mail,
    door,
    file,
    title,
    note,
    letters,
    since,
    /** What the night on the start card has that others have not. */
    special: () => {
      const day = desk().night!
      return `<b>${day === bench.day() ? 'Tonight' : night.date(day)}</b> ${night.special(day)}`
    },
    page,
    ways,
    next,
    watch,
    /** The ticket on the ordinary table: tonight's job, not begun or put down half way, then the
     * player's own, then the last. */
    waiting: () => {
      const { down, gone } = desk().nights,
        on = bench.day(),
        ticket = (cmd: string, name: string, says: string, look = '') =>
          button(
            'job:' + cmd,
            `<span><b>${name}</b><small>${says}</small></span>${icon('Play')}`,
            'parked' + look,
          )
      if (due())
        return ticket('tonight', title(on), `${count(job.stopsOn(job.tonight))} vaults<i>, not begun</i>`)
      const to = [on, own, ...Object.keys(down).sort().reverse()].find((to) => down[to])
      if (to) return ticket('turn:' + to, title(to === own ? undefined : to) + ' waits', stood(down[to]))
      return gone[on] ? ticket('tonight', title(on), 'Done<i>. Its front page</i>', ' done') : ''
    },
    /** Whoever comes to the plain address and has been to a night before is met by tonight's, once an evening. */
    meet() {
      if (!due() || desk().nights.offered === bench.day()) return
      turn(bench.day())
      offer()
      bench.resume()
    },
    /** The card for whoever comes back by the plain address to a night put down half way, tonight's or the
     * last one. An older one waits on its ticket: nobody has to say no to it on every visit. */
    back: () => {
      const { night: day, practice, sheet, crew, nights } = desk(),
        { [own]: _, ...down } = nights.down
      if (day && !practice && sheet && busy(sheet)) down[day] = { sheet, crew, told: false, also: [] }
      const on = bench.day(),
        to = [on, ...Object.keys(down).sort().reverse()].find((to) => down[to] && nth(on) - nth(to) < 2)
      return to
        ? `<div class="paper wire"><header><h2>${title(to)} waits</h2></header><p class="figures">${stood(down[to])}. It is just as you left it.</p></div>${button('job:turn:' + to, 'Go on with it', 'red')}${due() ? `<div class="actions">${button('job:tonight', title(on))}${button('close', 'Main game')}</div>` : button('close', 'Main game', 'minor')}`
        : ''
    },
    /** How far tonight's job and one's own have come, in a few words, or nothing. */
    stands: () => {
      const { night: day, practice, sheet, nights } = desk()
      const far = (to: string) => {
        const hand = (day ?? own) === to && !practice && busy(sheet) ? sheet : nights.down[to]?.sheet
        return hand
          ? `It waits at vault ${at(hand) + 1} of ${job.stopsOn(hand.tier)}.`
          : nights.gone[to]
            ? 'Done. Read its front page.'
            : ''
      }
      return { tonight: far(bench.day()), own: far(own) }
    },
    /** A practice that is left is over, and tonight's start card has been turned down. */
    rest() {
      const { night: day, practice, sheet } = desk()
      if (practice) turn(day!)
      else if (day === bench.day() && !sheet) offer()
    },
    /** What the small line over a card says of the night, or nothing. */
    dated: () => {
      const { night: day } = desk()
      return day && `${day === bench.day() ? 'Tonight, ' : 'The night of '}${night.date(day)}`
    },
    /** The button a job starts with. Over a night's stands what there is to know before its first ball. */
    begin: (start: string) => {
      const { night: day } = desk()
      return day
        ? `<div class="begin"><p class="once">The same job for everybody ${day === bench.day() ? 'tonight' : 'that night'}. <b>One go counts.</b></p>${start}</div>`
        : start
    },
    /** Whoever is on a night's sheet that is still being worked. They are seen to already. */
    seen: () => {
      const { night: day, nights } = desk()
      const on = [...Object.keys(nights.down), ...(day ? [day] : [])].filter((to) => to !== own)
      // Five have to be left, however many nights are in the works.
      return on.flatMap(night.crew).slice(0, 25)
    },
    go(verb: string, arg: string) {
      if (verb === 'again') return again(arg ? Number(arg) : undefined)
      if (verb === 'send') return void send()
      if (verb === 'reroll') {
        another()
        document.querySelector('.sendoff small')!.textContent = under()
        return
      }
      if (arg === own || night.isDay(arg)) turn(arg)
      bench.resume()
    },
  }
}
