// Tonight's job at the desk: which job is in hand, what is kept of each night, a friend's
// link and the one that goes out. src/night.ts makes the night and reads the links.
// src/jobdesk.ts deals every card, and asks here for what a night prints on it.
import './night.css'
import { button, icon } from './panels'
import { gadget } from './games/kit'
import { identity } from './league'
import { alias, isAlias } from './names'
import { shoot } from './physics'
import { supply, type Shoot } from './shot'
import * as job from './job'
import * as night from './night'
import * as tin from './tin'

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
  /** Nights that are over: the one go that counts, as a link, and whom the tin paid. */
  gone: Record<string, { link: string; also: string[] }>
  /** What friends have sent, by night. */
  mail: Record<string, string[]>
  /** The books as they stand, while a practice writes in a copy of them. */
  books?: tin.Books
  /** The name drawn for whoever has not signed one in Today's Vault. */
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
const n = (x: number) => x.toLocaleString('en-US')
const plural = (x: number, word: string) => `${x} ${word}${x === 1 ? '' : 's'}`
const busy = (s?: job.Sheet) => s?.state === 'vault' || s?.state === 'offer'
const over = (s?: job.Sheet) => !!s && !busy(s)
/** The vault a job stands at: the next one, while a gadget is owed. */
const at = (s: job.Sheet) => s.stop + Number(s.state === 'offer')
const stood = ({ sheet, crew }: Pick<Hand, 'sheet' | 'crew'>) =>
  `Vault ${at(sheet) + 1} of ${job.stops}, for ${crew[at(sheet)]}`

/** The nights on file, without whatever makes no sense or belongs to another edition. A
 * practice that could not be picked up again leaves the books as they were before it. */
export function nightly(saved: unknown, kept: boolean): Nights & { books?: tin.Books } {
  const { night: day, practice, nights } = Object(saved),
    { down, gone, mail, books, name } = Object(nights),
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
      gone: by(gone, (x) => night.ours(x?.link) && Array.isArray(x.also) && x.also.every(tin.listed)),
      mail: by(mail, (x) => Array.isArray(x) && x.every(night.ours)),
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
  /** The go behind a link, played through once. A whole job is some forty balls. A phone would
   * take seconds to work them out, and the table has every one of them. */
  function read(link: string) {
    supply(bench.shots)
    try {
      return night.unpack(link, bench.shots)
    } finally {
      supply(shoot)
    }
  }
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
  /** The name on a link: the one signed in Today's Vault, or one drawn from the same lists and kept. */
  function signed() {
    const name = identity()?.name
    if (isAlias(name)) return name!
    return (desk().nights.name ??= alias((size) => Math.floor(Math.random() * size)))
  }
  /** Writes down the go that counts, the moment it is over. The first one stands, whatever comes after it. */
  function file() {
    const { night: day, practice, sheet, also, nights } = desk()
    hot = !!day && over(sheet)
    if (day && !practice && sheet && over(sheet))
      nights.gone[day] ??= { link: night.pack({ day, name: signed(), sheet }), also: also.flat() }
  }

  // ─────────────── which job is in hand

  /** Takes the job of a night in hand, or the player's own. What was in hand is put down as it stood. */
  function turn(to: string) {
    const d = desk(),
      { sheet, told, crew, also, nights } = d,
      was = d.night ?? own
    if (was === to && !d.practice) return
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
    if (letter) turn(letter.day)
    else if (
      busy(sheet) ? front && (practice || (day !== on && !nights.gone[on])) : front || !sheet || elsewhere
    )
      turn(on)
    bench.resume()
    // Both have been there, so what the letter brought is what they came to see.
    if (letter?.says) document.querySelector('.beside')?.scrollIntoView({ block: 'center' })
    // On a vault there is no card to say it.
    const news = refused || letter?.says
    letter = undefined
    if (news && !document.querySelector('dialog[open]')) {
      bench.toast(news)
      refused = ''
    }
  }
  /** The night's job once more, with a copy of the books. */
  function again() {
    const d = desk(),
      day = d.night,
      go = day && counted(day)
    if (go) {
      const books = (d.practice && d.nights.books) || d.books
      d.nights.books = books
      bench.take({
        night: day,
        practice: true,
        books,
        sheet: job.open(night.seed(day), go.tier),
        crew: night.crew(day),
      })
    }
    bench.resume()
  }
  /** No ball has left yet, so the scale does not stand either. */
  function rescale() {
    const d = desk()
    if (d.night && !d.practice && d.sheet && !d.sheet.inputs.length) {
      d.jobs--
      bench.take({ night: d.night })
    }
    bench.resume()
  }

  // ─────────────── the letters

  /** A friend's link in the address. It is played through before a word of it is believed, kept with
   * its night, and taken out of the address, where the job itself stands from then on. */
  function mail() {
    // Some mail programs spell these two out, and a browser leaves them so.
    const link = location.hash.replace(/%21/g, '!').replace(/%7e/gi, '~')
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
  /** Out it goes: by the phone's own sheet where there is one, and onto the clipboard otherwise. */
  async function send() {
    const { night: day, practice, sheet } = desk()
    if (!day || practice || !sheet || !over(sheet)) return
    const go = { day, name: signed(), sheet },
      text = night.line(go, day === bench.day()),
      url = location.href.split('#')[0] + night.pack(go)
    if (typeof navigator.share === 'function')
      try {
        return await navigator.share({ title: 'Pin Bandits', text, url })
      } catch (e) {
        // Put away again, or up already. Nobody asked for a copy.
        if (['AbortError', 'InvalidStateError'].includes((e as Error).name)) return
      }
    const say = (words: string) => {
      const under = document.querySelector('[data-cmd="job:send"] small')
      if (under) under.textContent = words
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
  /** The night's goes side by side, on its front page. */
  function beside() {
    const { night: day, practice, sheet } = desk(),
      all = day && !practice ? friends(day) : []
    if (!all.length) return ''
    const row = ({ name, sheet: s }: Pick<night.Go, 'name' | 'sheet'>) =>
      `<tbody><tr><th scope="row">${name}</th>${night
        .vaults(s)
        .map(
          ({ took, rang }) =>
            `<td>${took ? n(took) : rang ? 'held' : '–'}${rang ? `<small>${plural(rang, 'alarm')}</small>` : ''}</td>`,
        )
        .join('')}<td><b>${n(job.take(s))}</b></td></tr>
      <tr><td colspan="7">${job.tiers[s.tier].name}. ${s.kit.length ? 'Picked ' + s.kit.map((id) => gadget(id)!.name).join(', ') : 'No gadgets'}.</td></tr></tbody>`
    return `<section class="beside"><h3>The same five vaults</h3><p>${night.sum(sheet!, all)}</p>
    <table><thead><tr><td></td>${night
      .vaults(sheet!)
      .map((_, i) => `<th scope="col" aria-label="Vault ${i + 1}">${i + 1}</th>`)
      .join(
        '',
      )}<th scope="col">Take</th></tr></thead>${[{ name: 'You', sheet: sheet! }, ...all].map(row).join('')}</table></section>`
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
    else if (day && over(sheet)) all.push(way('again', 'Play it again', 'just for practice'))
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
    return `<div class="ways">${all.join('')}</div>`
  }
  /** The big button under a night's front page. The player's own page has another. */
  const next = () =>
    desk().practice
      ? button('job:again', 'Once more', 'red')
      : desk().night
        ? button(
            'job:send',
            `${icon('Share2')}<span>Send it to a friend<small>signed ${signed()}</small></span>`,
            'red sendoff',
          )
        : ''

  // A card of tonight's turns with the day: at midnight, or when a demo is moved on to tomorrow.
  let clock: ReturnType<typeof setInterval> | undefined
  function watch() {
    clearInterval(clock)
    const on = bench.day()
    clock = setInterval(() => {
      const up = !!document.querySelector('dialog[open] .scales')
      if (!up) refused = ''
      if (!up || desk().night !== on) return clearInterval(clock)
      if (bench.day() === on) return
      turn(bench.day())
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
    beside,
    ways,
    next,
    watch,
    fresh: () => {
      const was = hot
      hot = false
      return was
    },
    /** One that was put down half way, for the ordinary table: tonight's, then the player's own, then the last. */
    waiting: () => {
      const { down } = desk().nights,
        to = [bench.day(), own, ...Object.keys(down).sort().reverse()].find((to) => down[to])
      return to
        ? button(
            'job:turn:' + to,
            `<span><b>${title(to === own ? undefined : to)} waits</b><small>${stood(down[to])}</small></span>${icon('Play')}`,
            'parked',
          )
        : ''
    },
    /** A practice that is left is over. */
    rest: () => desk().practice && turn(desk().night!),
    /** What the small line over a card says of the night, or nothing. */
    dated: (more = '') => {
      const { night: day } = desk()
      return (
        day &&
        `${day === bench.day() ? 'Tonight, ' : 'The night of '}${night.date(day)}${more && ' · ' + more}`
      )
    },
    /** Whoever is on a night's sheet that is still being worked. They are seen to already. */
    seen: () => {
      const { night: day, nights } = desk()
      const on = [...Object.keys(nights.down), ...(day ? [day] : [])].filter((to) => to !== own)
      // Five have to be left, however many nights are in the works.
      return on.flatMap(night.crew).slice(0, 25)
    },
    /** The scale stands once the first ball is dropped, and not before. */
    unset: () => {
      const { practice, sheet } = desk()
      return practice || sheet!.inputs.length ? '' : button('job:scale', 'Pick another scale', 'minor')
    },
    go(verb: string, arg: string) {
      if (verb === 'again') return again()
      if (verb === 'scale') return rescale()
      if (verb === 'send') return void send()
      if (arg === own || night.isDay(arg)) turn(arg)
      bench.resume()
    },
  }
}
