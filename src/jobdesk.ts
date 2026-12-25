// The Job's desk: its cards, its storage and the frame it hands the cabinet.
// src/job.ts decides everything about a job and src/tin.ts whom it is for.
// This file prints them, writes them down after every input and puts one vault
// at a time on the table. Nothing here stakes, pays or records a chip.
import './job.css'
import { button, icon, rooms, share } from './panels'
import { burst, interval } from './flair'
import { covered, headed, stands } from './moment'
import { shift } from './payroll'
import { venues } from './tricks'
import { gadget, kitPays, markPay, type Gadget, type Thumb } from './games/kit'
import { asks, awake, fights, food, later, lost, woken } from './games/hints'
import { band, chutes, out as never, raised } from './games/band'
import { jobMet, jobProgress, missing, nudgesLeft, openDoors, rate } from './games/twist'
import { advance, start, titles, type Action, type Game } from './rules'
import { shoot } from './shot'
import type { Cabinet, Frame } from './frame'
import { ends, kind, relight, slipButtons, slot, spoken, token, unstick } from './tokens'
import { closed } from './lab'
import { lined } from './feel'
import { count, list, low } from './today/day'
import { chance, getawayHere, half, often, plays } from './games/odds'
import * as job from './job'
import * as tin from './tin'
import * as night from './night'
import { nightDesk, nightly, type Nights } from './nightdesk'
import { reader } from '../worker/shots'
import table from '../worker/shots.json'

/** What the desk needs of the game around it. */
export interface Host extends Cabinet {
  /** Put a card in front of the player. */
  show(html: string): void
  close(): void
  toast(text: string): void
  /** The frame on the table, if there is one. */
  framed(): Frame | undefined
  /** Rolls the score up to this, while a ball or a room is still paying. */
  score(points: number): void
  /** Somebody who has played the ordinary tables for a while. */
  regular(): boolean
  /** The calendar day here, which a demo of Today's Vault may have moved on. */
  day(): string
}
/** The best a scale has been cleared: points taken and alarms heard. */
type Best = { take: number; alarms: number }
interface Desk extends Nights {
  /** The job in hand. */
  sheet?: job.Sheet
  /** What the last heist came to is still in front, and the next vault is not on the table. */
  told: boolean
  /** Whom the job is for, vault by vault. */
  crew: string[]
  /** Whom a full tin paid, heist by heist: one list for every heist in the log. */
  also: string[][]
  /** The seed on the start card. It is kept, so closing the card is no way to another job. */
  draft?: number
  /** Jobs taken on so far. The first is explained, and Dot's lines follow the count. */
  jobs: number
  /** The scale of the last one. */
  tier: number
  books: tin.Books
  /** Jobs cleared on each scale, and the best of each. */
  cleared: number[]
  best: (Best | null)[]
  /** Contracts played so far, by id. */
  met: string[]
}
const store = 'pb-job',
  /** What the table showed before the input now being played out. */
  air = store + '-air'
// Dealing a vault reads 120 shots. The table has all of them worked out.
const cased = reader(table.shots)
const n = (x: number) => x.toLocaleString('en-US')
const plural = (x: number, word: string) => `${x} ${word}${x === 1 ? '' : 's'}`
const place = (venue: number) => venues[venue].name
const full = (name: string) => `${name}, ${tin.worker(name).shop}`
const listed = (all: Gadget[], word: string) =>
  all
    .map((g) => g.name)
    .join(', ')
    .replace(/, (?=[^,]*$)/, ` ${word} `)
const still = () => !!document.querySelector('#app.still')
const chime = (cue: string) => document.dispatchEvent(new CustomEvent('pb-sound', { detail: cue }))

// ─────────────── the story, lightly

/** Dot's wire for a job, in turn. The first one is the story. */
const wires = [
  'Vanderhoard shut the works and kept our wages stop We built his vaults stop Tonight some of us get paid stop',
  'More names stop Same walrus stop',
  'Vanderhoard has hung his portrait in the hall stop It covers the damp stop',
  'He says the books balance stop They lean stop',
  'Wipe your feet stop We laid those floors stop',
  'New sign on the gate says keep out stop We made the sign stop',
  'He is at the opera stop It is a long opera stop',
  'Mabel says the line is clear stop Mabel is never wrong stop',
]
/** Her line for each location, on the sheet of the first job. */
const lines = [
  'You hung that door yourself, the winter Vanderhoard docked the heating.',
  'The casino vault. Vanderhoard billed it twice and paid the shift half.',
  'The cove vault. Six weeks of salt air and not one pay packet.',
  'The Army’s vault. Nobody was to speak of it, so nobody was paid for it.',
  'The deep vault. Dug by lamplight, and the lamps came out of our wages.',
]
const headlines = [
  'Night shift collects its wages',
  'Every name paid, every door open',
  'Night shift calls again',
  'Vault doors opened by those who hung them',
]
/** The front page of a night that ended early, by how many had been paid. */
const bells = [
  'Bells at the Works, nobody paid yet',
  'One paid before the bells',
  'Two paid before the bells',
  'Three paid before the bells',
  'Four paid before the bells',
]
/** Her word on a vault that held, in turn. Two of them are for whoever has a kit. */
const bellLines = [
  'Bells are only bells. Find the ring on the new board first, then pick the chute that gets there.',
  'Knock the ball. A nudge costs nothing, or Vanderhoard would have docked it.',
  'The Getaway is a fifth ball. Three bolts light a second way out.',
  'Let the slips pick two chutes and the marks pick between them.',
  'A gadget awake makes both marks pay more. That is the ball to aim with.',
]
/** The scales in the words of somebody who has not met them. */
const plain = ['First job', 'A proper night’s work', 'If you know the boards']
/** The two marks as they hang on the board: dashes round a symbol, and round a cup. */
const shape = {
  symbol: `<i class="shape" aria-hidden="true">${icon('Star')}</i>`,
  cup: '<i class="shape cup" aria-hidden="true"></i>',
}
/** The Job in five steps. */
const steps = `<ol class="steps"><li><b>Aim.</b> Pick a chute, tilt the rail and drop. The rail is the beam in the middle of the board.</li>
<li><b>Nudge.</b> Time slows once a drop. Knock the ball left or right, or let it ride.</li>
<li><b>Hit the marks.</b> The ringed symbol ${shape.symbol} pays ${markPay.symbol} more, lit or not, and the framed cup ${shape.cup} ${markPay.cup}. Every drop has two of its own.</li>
<li><b>Crack it.</b> Four drops have to make what the name is owed. If they are short, a throw in the Getaway can make the rest, or a safe in Dynamite with three bolts lit. If not, an alarm rings. The third ends the job.</li>
<li><b>Pick a gadget.</b> Every cracked vault adds one to your kit. Do what its card says and it wakes: both marks pay more for that ball, and only a mark pays it out.</li></ol>`

export function jobDesk(host: Host) {
  let desk: Desk | undefined
  let current: Frame | undefined
  /** The scale picked on the start card. */
  let chosen: number | undefined
  /** A job on file that could not be picked up again. */
  let shelved = false
  const nights = nightDesk({
    desk: () => (desk ??= load()),
    save,
    take,
    resume,
    toast: host.toast,
    day: host.day,
    shots: cased,
  })

  // ─────────────── what is written down

  /** What this page last read or wrote. Anything else on file is another tab's. */
  let raw: string | null = null
  function filed() {
    try {
      return localStorage.getItem(store)
    } catch {
      return raw
    }
  }
  function load(): Desk {
    raw = filed()
    let saved: Partial<Desk> = {}
    try {
      saved = Object(JSON.parse(raw ?? '{}'))
    } catch {
      /* not a desk: start with a clean one */
    }
    const whole = (x: unknown) => (Number.isInteger(x) && (x as number) > 0 ? (x as number) : 0)
    const sheet = job.restore(saved.sheet, cased)
    const known = (all: unknown, length: number) =>
      Array.isArray(all) && all.length === length && all.every(tin.listed)
    // The names belong to the job. One without the other is no use to anybody.
    const kept =
      sheet &&
      known(saved.crew, job.stopsOn(sheet.tier)) &&
      Array.isArray(saved.also) &&
      saved.also.length === sheet.log.length &&
      saved.also.every((some) => known(some, some?.length))
    shelved = !!saved.sheet && !kept
    return {
      sheet: kept ? sheet : undefined,
      told: !!saved.told,
      crew: kept ? saved.crew! : [],
      also: kept ? saved.also! : [],
      draft: whole(saved.draft) || undefined,
      jobs: whole(saved.jobs),
      tier: Math.min(whole(saved.tier), job.tiers.length - 1),
      books: tin.read(saved.books),
      cleared: job.scales.map((_, i) => whole(saved.cleared?.[i])),
      best: job.scales.map((_, i) => {
        const best = saved.best?.[i]
        return best ? { take: whole(best.take), alarms: whole(best.alarms) } : null
      }),
      met: job.contracts.filter((id) => Array.isArray(saved.met) && saved.met.includes(id)),
      ...nightly(saved, !!kept),
    }
  }
  function save() {
    raw = JSON.stringify(desk)
    try {
      // What is on file already is not written again: it would wake the other tabs for nothing.
      if (raw !== localStorage.getItem(store)) localStorage.setItem(store, raw)
    } catch {
      /* private mode: the job lasts as long as the page */
    }
  }
  /** Notes what was on the table as an input is made, and takes the note back once
   * its points have been shown. Kept beside the desk, so it wakes no other tab. */
  function inAir(points?: number) {
    try {
      const before = localStorage.getItem(air)
      if (points === undefined) localStorage.removeItem(air)
      else localStorage.setItem(air, String(points))
      return before
    } catch {
      return null
    }
  }
  /** Another tab has written since this page last looked. */
  const stale = () => filed() !== raw
  const mine = () => !!current && host.framed() === current
  /** The job went on in another tab while its table here was put aside. */
  let behind = false
  /** The card of the desk's that was last put up. It is gone as soon as another takes its place. */
  let up: Element | null = null
  /** A settled vault is nothing to come back to, whatever is still drawn on the board. */
  const leave = () => delete current?.log
  /** Another job is taken in hand: a night's, or the player's own. It is read back as a saved one is. */
  function take(hand: Partial<Desk>) {
    Object.assign(desk!, { sheet: undefined, told: false, crew: [], also: [] }, hand)
    leave()
    inAir()
    save()
    const lost = shelved
    desk = load()
    // Said until the page is left, whichever card is up.
    shelved ||= lost
    if (mine()) host.home()
  }
  /** What another tab wrote is the job. Whatever of it is on this screen has to
   * be put right before it can be played on, or it would undo what they did there. */
  function sync() {
    const front = mine() || !!up?.isConnected
    desk = load()
    behind = !front
    if (!front) return
    leave()
    resume()
    host.toast('The job went on in another tab')
  }
  addEventListener('storage', (e) => {
    if (e.key === store && desk && stale()) sync()
  })
  /** The address names the job while it is in front, so a refresh comes back to
   * it. A friend's challenge that stood there is kept and put back afterwards. */
  function address(on: boolean) {
    const there = location.hash === '#job',
      kept: string = history.state?.challenge ?? ''
    try {
      const path = location.pathname + location.search
      // Today's vault may stand there too. That finds its own way back.
      const challenge = location.hash.startsWith('#pb') ? location.hash : ''
      if (on && !there) history.replaceState({ challenge }, '', path + '#job')
      if (!on && there) history.replaceState(null, '', path + kept)
    } catch {
      /* local documents may restrict URL updates */
    }
  }
  /** Where the job stands now. A vault just closed pays whom it can. */
  function settle(after: job.Sheet) {
    const d = desk!,
      before = d.sheet!
    d.sheet = after
    // A night's names have their turn from the first ball on. An own job's have had it since it was taken on.
    if (!before.inputs.length) d.books = tin.sign(d.books, d.crew)
    if (after.log.length > before.log.length) {
      const e = after.log.at(-1)!
      const paid = job.cracked(e)
        ? // Another job's tin may have paid them since, and this is a turn of its own then.
          tin.pay(tin.sign(d.books, [d.crew[e.stop]]), d.crew, d.crew[e.stop], e.score - e.target)
        : { books: d.books, also: [] }
      d.books = paid.books
      d.also.push(paid.also)
      d.told = true
      nights.file()
      if (after.state === 'done' && !d.practice) {
        const best = d.best[after.tier],
          take = job.take(after)
        d.cleared[after.tier]++
        d.best[after.tier] = {
          take: Math.max(take, best?.take ?? 0),
          alarms: Math.min(after.alarms, best?.alarms ?? job.alarms),
        }
      }
    }
    save()
  }

  // ─────────────── the line a vault climbs to

  /** The bar over the vault: whose wages they are, how much of them the table has
   * shown for certain, and how much of what is certain the rules already know. And of
   * how many vaults it is one. */
  const line = { target: 0, name: '', shown: 0, settled: 0, setup: 0, held: false, of: 0, phase: 'setup' }
  /** When the target fell in front of the player. 0 while it stands. */
  let fell = 0
  /** The stamp is up, and nothing has waited for it yet. */
  let fresh = false
  /** When the table last changed under the player's thumb. */
  let turned = 0
  /** Where the score ends up once this input has settled. */
  let scored = 0
  /** What the plate on the board is read out as, now that its bar has moved. */
  let label = () => ''
  const down = () => line.shown >= line.target
  /** What the bar says. A narrow one leaves out what stands in <i>, and the narrowest <em> too.
   * Over a vault that held it says who still waits, and no longer how much was there. */
  const words = () =>
    line.held
      ? `Still owed to <em>${line.name}</em>`
      : down()
        ? `<i>${line.name} is paid · </i>${n(line.shown - line.target)} for the tin`
        : `${n(line.shown)} of ${n(line.target)} <i>owed to </i><em>${line.name}</em>`
  const width = () => (line.held ? 0 : Math.min(100, (100 * line.shown) / line.target)) + '%'
  const climb = () =>
    `<span class="climb${down() ? ' over' : ''}"><u style="width:${width()}"></u><strong>${words()}</strong></span>`
  /** The same for somebody who cannot see it, with what the kit has to say in between. */
  const spelled = (stop: number, kit = '') =>
    `Vault ${stop + 1} of ${line.of}. ${words().replace(/<.*?>/g, '')}. ${kit}Open the job sheet`
  /** Puts what is known now on every bar in sight. */
  function redraw() {
    for (const bar of document.querySelectorAll<HTMLElement>('.climb')) {
      bar.classList.toggle('over', down())
      bar.querySelector('u')!.style.width = width()
      bar.querySelector('strong')!.innerHTML = words()
    }
    document.querySelector('.jobplate')?.setAttribute('aria-label', label())
  }
  /** The bar goes where the points on the table go, and never past what the rules settled. */
  function climbTo(points: number) {
    const to = Math.min(line.settled, Math.max(line.shown, points)),
      stood = !down()
    if (to === line.shown) return
    line.shown = to
    redraw()
    // The score comes along, or the stamp is up while it still stands short of the target.
    host.score(Math.min(to, scored))
    if (stood && down()) fall()
  }
  /** The vault held. One soft knock says so, and from here on nothing in sight or
   * read aloud says how much it was short of: the next board has nothing to do with it. */
  function stand(stop: number) {
    line.held = true
    redraw()
    document.querySelector('.jobplate')?.setAttribute('aria-label', spelled(stop))
    chime('stop')
  }
  /** The moment of a vault. Its target has just fallen, for certain and in front
   * of the player, so it is said there and then. Nothing here waits for a tap. */
  function fall() {
    fell = performance.now()
    fresh = true
    const cabinet = document.querySelector<HTMLElement>('#vault')!,
      mark = document.createElement('div'),
      last = !!document.querySelector('.jobplate.last')
    mark.className = 'fallen'
    mark.setAttribute('role', 'status')
    mark.innerHTML = last
      ? `<b>Everyone paid</b><small>${line.name} was the last</small>`
      : `<b>Vault cracked</b><small>${line.name} is paid</small>`
    cabinet.append(mark)
    // With a card on its way it stays up until that comes, for as long as its vault has the table.
    const stays = covered(line.phase)
    mark.classList.toggle('stays', stays)
    const lift = () => (stays && mine() ? setTimeout(lift, 1000) : mark.remove())
    setTimeout(lift, stands('setup', still()))
    chime('fanfare')
    burst(cabinet, 0.5, 0.24, 'coins', { count: 30, power: 1.2 })
    // It is what the whole job was for, whichever ball or room it falls in.
    if (last) for (const x of [0.1, 0.9]) burst(cabinet, x, 0.3, 'tickets', { count: 24, power: 1.4 })
  }
  /** The table is left in sight, with the stamp on it, before a card comes. A tap or a key goes on
   * at once, but for the second half of a double tap on Skip, which was meant for the ball. */
  async function look(ms: number) {
    const deaf = Math.min(ms, 350)
    await new Promise((done) => setTimeout(done, deaf))
    await interval(ms - deaf, true).over
    document.querySelector('.fallen')?.remove()
  }
  // Every room keeps its running bonus in .pb-tally. The bar follows it, so it
  // says no more than the room has shown.
  const room = document.querySelector<HTMLElement>('#room')!
  new MutationObserver(() => {
    const count = room.querySelector('.pb-tally')
    if (count && mine()) climbTo(line.setup + Number(count.textContent))
  }).observe(room, { subtree: true, childList: true, characterData: true })

  // ─────────────── the vault on the table

  function frame(): Frame {
    const d = desk!,
      sheet = d.sheet!,
      v = job.vault(sheet, cased),
      g = job.heist(sheet, cased),
      sure = job.sure(g)
    // The alarms as they stood when this heist was dealt: a last ball still in
    // the air must not ring the next one before it lands.
    const rung = sheet.alarms
    const tip = d.jobs === 1 && !v.stop && !sheet.attempt ? job.tip(v) : undefined
    Object.assign(line, {
      target: v.target,
      name: d.crew[v.stop],
      shown: sure,
      settled: sure,
      setup: g.setup,
      held: false,
      of: job.stopsOn(sheet.tier),
      phase: g.phase,
    })
    fell = 0
    fresh = false
    scored = g.setup + g.bonus
    let phase = g.phase
    if (v.contract && !d.met.includes(v.contract.id)) d.met.push(v.contract.id)
    const need = (g: Game) => v.target - job.sure(g)
    /** How often a door pays this much. The Getaway is asked on this very board, where 0 is
     * never. The count of the other rooms ends at one play in a hundred. */
    let asked: Game | undefined, there: ReturnType<typeof getawayHere>
    const here = (g: Game) => (asked === g ? there : (there = getawayHere((asked = g), cased)))
    const likely = (g: Game, m: NonNullable<Game['mode']>, points: number) =>
      m === 'getaway' ? here(g).chance(points) : Math.max(chance(m, v.venue, g.twist, points), 0.005)
    /** The doors that can pay what is missing. One that never does on this board is no way out. */
    const out = (g: Game) => openDoors(g).filter((m) => likely(g, m, need(g)))
    /** What the tin still takes once this vault has paid into it, and whom it pays then. */
    const tinAfter = (g: Game) => {
      const { crew, books } = desk!,
        after = tin.pay(books, crew, crew[v.stop], -need(g)).books
      return { left: tin.full - after.tin, name: tin.next(after, 1, crew)[0] }
    }
    /** The drop as it is set, and with its nudge once that has landed. */
    let set: Thumb = { lane: 2, rail: 1, nudge: 0 }
    /** How a ball was waiting when it came up, and whether a thumb has set it since. The chute
     * of the last ball stays picked, and by that nobody has chosen to break a plan. */
    let found = '',
      touched = false
    let over = false,
      /** The last input was made on the pegs, and not in a room. */
      thrown = false
    return (current = {
      seed: v.seed,
      twist: v.twist,
      get aimLine() {
        return lined()
      },
      label: d.practice ? 'For practice' : 'Target ' + n(v.target),
      park: d.practice ? 'Stop practising' : 'Park the job',
      returns: true,
      log(actions) {
        // The last input closes its vault as it is made, and is told once more when it has landed.
        if (over) return
        const s = desk!.sheet
        // What is told has to follow from what is written down: one input more, or
        // the last one over again with its nudge. Anything else is another tab's vault.
        const follows =
          s?.state === 'vault' &&
          job.vault(s, cased).seed === v.seed &&
          [0, 1].includes(actions.length - s.actions.length) &&
          s.actions.every(
            (a, i) => i === actions.length - 1 || JSON.stringify(a) === JSON.stringify(actions[i]),
          )
        if (stale() || !follows) return queueMicrotask(sync)
        if (actions.length > s.actions.length) {
          fresh = false
          inAir(line.shown)
        }
        const g = actions.reduce(advance, start(v.seed, undefined, v.twist))
        const last = actions.at(-1)
        // A nudge may have woken a gadget. That is told, and never whether the ball will strike.
        if (last?.type === 'drop' && last.nudge) {
          const paid = woken(g),
            line = document.querySelector('.jobplate .wakes')
          relight(paid)
          if (line)
            line.innerHTML = paid.some(Boolean) ? raised(v.twist.kit!, paid) : 'This ball wakes nothing.'
        }
        over = g.phase === 'done'
        thrown = last?.type === 'drop' || last?.type === 'volley'
        line.phase = g.phase
        line.settled = job.sure(g)
        line.setup = g.setup
        scored = g.setup + g.bonus
        settle(job.settle(s, g, cased))
      },
      aimed(g, at) {
        const ball = g.landed.length + ' ',
          now = ball + at.lane + at.rail
        if (!found.startsWith(ball)) [found, touched] = [now, false]
        else if (now !== found) touched = true
        set = { ...at, nudge: 0 }
        return { kit: asks(g, at) }
      },
      taken(points, what) {
        if (what === 'gate') unstick()
        climbTo(line.shown + points)
      },
      moment() {
        inAir()
        // A room just chosen has not been seen yet. Its own count says what it opens with.
        if (desk!.sheet!.actions.at(-1)?.type !== 'choose') climbTo(line.settled)
        if (!fresh) return
        const { phase } = line,
          time = stands(phase, still()),
          left = Math.max(0, fell + time - performance.now())
        if (!covered(phase)) return new Promise((done) => setTimeout(done, left))
        // A room has counted its sum up and held it. The stamp may have been up since the last ball
        // was in the air, though, and what that made is looked at once it is at rest.
        if (thrown) document.querySelector('.fallen')?.classList.add('low')
        return look(thrown ? time : left)
      },
      short: (g) => need(g) > 0,
      headed: (g) => headed(need(g), out(g).length),
      results() {
        if (!down()) stand(v.stop)
        queueMicrotask(ready)
        return card()
      },
      on: { exit: () => go('home') },
      plate(g) {
        // Back from under the Lab or Today's Vault, it catches up before its next ball.
        if (behind) queueMicrotask(sync)
        if (g.phase !== phase) turned = performance.now()
        phase = g.phase
        return plate(v, g, rung, set, touched, tip)
      },
      guide: () => guide(v),
      doors(g) {
        const to = need(g),
          ways = out(g),
          best = Math.max(0, ...ways.map((m) => likely(g, m, to))),
          // Nobody has to play a room that will not do.
          off = (cls: string) =>
            button(
              'job:quit',
              `Call this vault off<small>Alarm ${rung + 1} of ${job.alarms}. ${rung + 1 === job.alarms ? 'It ends the job.' : 'The vault is dealt again.'}</small>`,
              cls,
            )
        queueMicrotask(() => {
          const dialog = document.querySelector('dialog')!
          if (to > 0 && ways.length < openDoors(g).length)
            dialog.querySelector('h2')!.textContent = headed(to, ways.length)
          if (to > 0 && best && best < 0.15)
            dialog.querySelector('.doorlist')!.insertAdjacentHTML('afterend', off('ring'))
          dialog.insertAdjacentHTML('beforeend', button('job:sheet', 'Job sheet', 'minor'))
          ready()
        })
        const bonus = () => {
          const { left, name } = tinAfter(g),
            over = -need(g)
          // The tin is a new word on the first vault, and so is whoever it pays. The plate goes on
          // counting from what the balls have put in, so that is named beside what is still missing.
          return v.stop
            ? `<b>Paid already.</b> The room is extra, and all of it goes in the tin. ${over ? `With the ${n(over)} from your balls in it, ` : ''}${n(left)} more fills it, and that pays ${name}.`
            : `<b>Paid already.</b> The room is extra, and what is over goes in the tin. A full tin pays one more name: ${n(left)} more, and that is ${name}.`
        }
        return `<div class="jobdoor">${climb()}<p>${
          to > 0
            ? `<b>${n(to)} to go.</b> ${!best ? 'The Getaway never pays that much here.' : best < 0.15 ? (ways.length > 1 ? 'Both are long shots.' : 'It is a long shot.') : ways.length > 1 ? 'A throw can make it, or a safe you pick.' : ways[0] === 'getaway' ? 'A throw can make it.' : 'A safe you pick can make it.'}`
            : bonus()
        }</p>${to > 0 ? (best ? '' : off('red')) : button('job:go', 'Take it and go', 'red')}<p class="fine">These odds come from ${n(plays)} plays of each room, picked blind, and from every way through this Getaway.</p></div>`
      },
      odds(g, door) {
        const to = need(g),
          ways = openDoors(g),
          reach = (points: number, m = door) => likely(g, m, points),
          evenly = door === 'getaway' ? here(g).half : half(door, v.venue, g.twist),
          even = `${n(evenly)} or more: half of the time`
        // Doors that would all do are told apart by what else they bring in.
        const alike = ways.every((m) => reach(to, m) > 0.95)
        const how = (p: number) => (p ? often(p) : 'never on this board')
        if (to > 0) return `${n(to)} or more: ${how(reach(to))}${alike ? `<br>${even}` : ''}`
        // With the target down the tin is what is left to play for, once a room can fill it.
        const { left } = tinAfter(g)
        return ways.some((m) => reach(left, m) >= 0.1)
          ? `${n(left)} or more fills the tin: ${how(reach(left))}`
          : even
      },
    })
  }
  function enter() {
    desk!.told = behind = false
    leave()
    const f = frame()
    save()
    address(true)
    host.play(f, desk!.sheet!.actions)
    hold(document.querySelector('#controls'))
  }
  /** The vault of the job is on the table, mid-heist, behind a card. */
  const open = () => mine() && !!current!.log && current!.seed === job.vault(desk!.sheet!, cased).seed

  /** The contract as it stands: its rule, how far along it is, and nothing about a nudge already spent. */
  function terms(v: job.Vault, g: Game) {
    const c = v.contract!
    if (c.job && jobMet(c.job, g)) return `Done, for ${c.job.pay}.`
    if (c.nudges !== undefined && !nudgesLeft(g)) return 'Your nudge is spent.'
    if (!c.job) return job.rule(v)
    const { have, need } = jobProgress(c.job, g)
    return `${job.rule(v)} ${have} of ${need}.`
  }
  /** A first job is taught on the plate, a line a ball: the controls and the marks over its
   * first vault. From the second one on the kit has a line of its own there. */
  function lesson(v: job.Vault, g: Game, tip?: ReturnType<typeof job.tip>) {
    if (desk!.jobs > 1 || g.phase !== 'setup' || v.stop) return ''
    const says = [
      tip &&
        `tap chute ${tip.lane + 1}, ${tip.rail < 0 ? 'tilt the rail left' : 'leave the rail right'}, press Drop. That pays ${tip.points}.`,
      'when time slows, tap an arrow and the ball is nudged that way.',
      `two marks pay extra, the ringed symbol ${markPay.symbol} and the framed cup ${markPay.cup}.`,
      missing(g)
        ? 'if this one falls short, you have one throw in the Getaway.'
        : 'that is made. What a ball or a room pays now is extra.',
    ][g.step]
    return says ? `<em>Dot</em>: ${says}` : ''
  }
  /** The brass plate over a job vault: which stop, what counts here, the kit and
   * the line to reach. Tapping it opens the job sheet. */
  function plate(
    v: job.Vault,
    g: Game,
    rung: number,
    set: Thumb,
    touched: boolean,
    tip?: ReturnType<typeof job.tip>,
  ) {
    const last = v.stop === line.of - 1,
      setup = ['setup', 'doors'].includes(g.phase)
    // The kit pays on the drops alone. In a room there is nothing for it to say.
    const kit = g.phase === 'setup' ? (v.twist.kit ?? []) : [],
      paid = kitPays(g, set),
      up = awake(g),
      gone = touched ? lost(g, set) : [],
      told = asks(g, set)
    const pays = rate(v.twist, g.mode)
    const rule = !setup
      ? pays === 100
        ? ''
        : `<em>${titles[g.mode!]}</em> pays ${share(pays)} tonight.${g.phase === 'getaway' ? ' Wide or Tight throws three balls at once, Quiet Crack one by one, and Pursuit is a car chase.' : ''}`
      : v.contract
        ? `<em>${v.contract.name}</em>. ${terms(v, g)}`
        : lesson(v, g, tip) ||
          (kit.length ? '' : `Two marks: ringed symbol +${markPay.symbol}, framed cup +${markPay.cup}.`)
    // What this ball does for the kit, before it is let go, and why if that is nothing.
    const wakes = kit.length ? band(g, set) : '',
      heard =
        (up.length ? spoken(kit, paid, up, gone) : '') +
        (paid.some(Boolean) ? '' : wakes.replace(/<.*?>/g, '') + ' ')
    label = () => spelled(v.stop, heard)
    queueMicrotask(() => {
      fit()
      if (kit.length) slipButtons(told)
    })
    return `<button type="button" class="twist jobplate${last ? ' last' : ''}" data-cmd="job:sheet" aria-label="${label()}">
    <b>${last ? 'The last vault' : `Vault ${v.stop + 1} of ${line.of}`}${gone.length ? ends : ''}</b>${kit.length ? slot(kit, paid, up, gone) : ''}<i>Alarms ${rung} / ${job.alarms}</i>${rule ? `<span>${rule}</span>` : ''}${wakes ? `<span class="wakes">${wakes}</span>` : ''}
    ${climb()}</button>${down() && !['doors', 'done'].includes(g.phase) ? button('job:go', 'Take it and go', 'takeit') : ''}`
  }
  /** The cabinet makes the plate exactly the room it takes, whatever is printed
   * on it. Measured twice: a taller plate can leave a narrower cabinet, and
   * that can wrap a line more. */
  function fit() {
    const plate = document.querySelector<HTMLElement>('.jobplate'),
      app = document.querySelector<HTMLElement>('#app')!
    for (let i = 0; plate && i < 2; i++) app.style.setProperty('--jobplate', plate.offsetHeight - 3 + 'px')
  }
  addEventListener('resize', fit)

  // ─────────────── cards

  /** A telegram says stop for a full stop. Here it is one, with the word small behind it. */
  const strip = (html: string, cls = '') =>
    `<p class="strip ${cls}">${html.replace(/ stop\b/g, '<i> stop</i>')}</p>`
  const stamp = (cls: string, name: string, note: string) =>
    `<span class="stamp ${cls}"><b>${name}</b><small>${note}</small></span>`
  const out = (cls = 'minor') =>
    button('job:home', desk!.practice ? 'Stop practising' : mine() ? 'Park the job' : 'Not now', cls)
  /** The job and the names on the start card: the night's, the same for everybody, or the player's own. */
  const dealt = () => (desk!.night ? night.seed(desk!.night) : desk!.draft!)
  const five = () => (desk!.night ? night.crew(desk!.night) : tin.next(desk!.books, job.stops, nights.seen()))
  /** Whether these are all on the next sheet of one's own. */
  const heads = (names: string[]) => {
    const next = tin.next(desk!.books, job.stops, nights.seen())
    return names.every((name) => next.includes(name))
  }
  const inTin = (rule = '') => `The tin holds ${n(desk!.books.tin)} of ${n(tin.full)}${rule}.`

  /** What the ? says while a vault of the job is on the table. */
  const guide = (v: job.Vault) => {
    const about = (name: string, says: string) => `<p class="venue-line"><b>${name}</b> ${says}</p>`,
      half = rate(v.twist, 'getaway')
    return `<h2>How to play</h2>${steps}
    <h3>On this board</h3>${about(place(v.venue), venues[v.venue].blurb)}
    ${v.contract ? about(v.contract.name, job.rule(v)) : ''}
    ${about('The pins', 'The bar of pins under the chutes moves after every drop. Dotted rings show where it goes next.')}
    <h3>What opens which door</h3><p>Short after four drops, only the Getaway and Dynamite can make the rest. The machines open once what is owed is made, and all they pay is extra.${half === 100 ? '' : ` The Getaway pays ${share(half)} tonight, and its prices here are the ones you get.`}</p>${rooms(half)}
    <h3>The night</h3>${about('The watchman', 'He shuts one chute from the second vault on. An alarm moves him to another.')}
    ${about('Contracts', line.of > 3 ? 'The third and the fifth vault each have a rule of their own.' : 'The last vault has a rule of its own.')}
    ${about('The tin', `What you take over a target goes in. ${n(tin.full)} fills it, and a full tin pays one more name.`)}
    ${about('The job sheet', 'Tap the brass plate over the board. It has every target, every rule and your kit.')}
    <p>Keys: 1–5 aim, ← → tilt and nudge, Space drops. No chips, no clock.</p>`
  }

  /** The one card before the first ball: the wire, those it is for and the
   * scale. Every figure on it is the job that the red button starts. */
  function startCard() {
    const d = desk!,
      tier = chosen!,
      first = !d.jobs,
      plan = job.tour(dealt(), tier)
    /** Somebody who has had a week's wages already, and is back for the next. */
    const again = (name: string) => !!d.books.paid[name] && !tin.owed(d.books, name)
    return `${nights.since()}${nights.letters()}<div class="paper wire"><header><h2>The Job</h2><small>${nights.dated() || 'Halftone City Telegraph · night letter'}</small></header>
    ${shelved ? '<p class="shelved">The job you had in hand could not be picked up again. The tin, the names and your stamps are all here.</p>' : ''}
    ${first || !d.night ? strip(`${wires[d.jobs % wires.length]}<br>Dot at the night desk`, 'dot') : strip(nights.special())}
    <ol class="owed">${five()
      .map(
        (name, i) =>
          `<li><span><b>${name}</b>, ${tin.worker(name).shop}</span><em>is ${tin.owed(d.books, name) ? 'still ' : ''}owed ${again(name) ? 'another ' : ''}${n(plan[i].target)}</em></li>`,
      )
      .join(
        '',
      )}</ol>${five().some(again) ? '<p class="weeks">Everybody is owed for many weeks. Whoever has been paid is owed the next one.</p>' : ''}${wall()}</div>
    ${
      first
        ? `<div class="howto"><p>${count(plan.length)} vaults, four balls each. Score what a name is owed and that vault is cracked. Two marks on the board pay extra: a ringed symbol ${shape.symbol} and a framed cup ${shape.cup}. Every cracked vault adds a gadget: do what it says and both marks pay more for that ball. Fall short and an alarm rings. The third ends the job.</p></div>`
        : `<details class="howto"><summary>How it works</summary>${steps}</details>`
    }
    <div class="scales" role="group" aria-label="How hard"${job.tiers[tier] ? '' : ' hidden'}>${job.tiers
      .map((t, i) =>
        button(
          'job:tier:' + i,
          `${i && d.cleared[i - 1] && !d.cleared[i] ? '<em>Next for you</em>' : ''}<b>${plain[i]}</b><small>${t.name}</small>${d.best[i] ? `<small class="best">Best ${n(d.best[i]!.take)}, ${plural(d.best[i]!.alarms, 'alarm')}</small>` : ''}`,
          'scale' + (i === tier ? ' on' : ''),
          `aria-pressed="${i === tier}"`,
        ),
      )
      .join('')}</div>
    ${nights.begin(button('job:start', d.night ? nights.title(d.night) : 'To work', 'red'))}
    <p class="fine">No chips, no clock. ${d.night ? 'Once begun, it' : 'It'} waits as long as you like.</p>${nights.ways()}${out()}`
  }
  /** The whole shift, with a mark against everybody who has their wages. */
  function wall() {
    const { paid } = desk!.books,
      done = shift.filter((w) => paid[w.name]).length
    return done
      ? `<details class="wall"><summary>Paid so far: ${done} of ${shift.length}</summary><ul>${shift
          .map(({ name }) =>
            paid[name]
              ? `<li class="done">${name} <small>paid${paid[name] > 1 ? ` ×${paid[name]}` : ''}</small></li>`
              : `<li>${name}</li>`,
          )
          .join('')}</ul></details>`
      : ''
  }
  /** Dot's tip reads thirty shots. One a frame while the wire is read, so the first vault opens at once. */
  function warm(seed: number) {
    const all = [0, -1, 1].flatMap((nudge) =>
      [0, 1, 2, 3, 4].flatMap((lane) => [-1, 1].map((rail) => [lane, rail, nudge])),
    )
    const step = () => {
      const [lane, rail, nudge] = all.pop() ?? []
      if (lane === undefined || !document.querySelector('dialog .scales')) return
      shoot(seed, 0, lane, rail, nudge)
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }

  /** The kit on the job sheet, card by card. One that is asleep on this vault says so, and
   * so does one that needs a ball before it. */
  const kitList = (kit: string[], g: Game) => {
    const up = awake(g),
      wait = later(g)
    return kit
      .map((id) => gadget(id)!)
      .map(
        (card) =>
          `<p class="tool">${token(card, up.includes(card) ? '' : 'asleep')}<span><b>${card.name}</b>. ${card.text}${reads(card, kit)}${up.includes(card) ? (wait.includes(card) ? ' <em>From ball 2 on.</em>' : '') : ` <em>${never(card, g)}</em>`}</span></p>`,
      )
      .join('')
  }
  /** What a gadget that reads others has to read in this kit. */
  const reads = (card: Gadget, kit: string[]) => {
    const all = food(card, kit)
    return all.length ? ` <em>Works with your ${listed(all, 'and')}.</em>` : ''
  }
  /** What a card on offer cannot do, for this kit and at the next vault: on its first deal, and
   * on those after an alarm wherever the watchman goes to a chute of its own. */
  const clashes = (card: Gadget, s: job.Sheet) => {
    const foes = fights(card, s.kit),
      v = job.vault(job.pick(s, card.id), cased),
      own = chutes(card)
    const barred = rounds(s, s.stop + 1, 0).flatMap((lane, i) =>
      own.includes(lane) ? [`chute ${lane + 1} is shut on the ${['first', 'second', 'third'][i]} deal`] : [],
    )
    return (
      (foes.length ? ` <em>No vault pays both this and your ${listed(foes, 'or')}.</em>` : '') +
      (barred.length ? ` <em>${barred.join(', ').replace('c', 'C')}.</em>` : '') +
      (barred.length || awake(start(v.seed, undefined, v.twist)).includes(card)
        ? ''
        : ' <em>It sleeps at the next vault.</em>')
    )
  }
  const ledger = (e: job.Entry) =>
    `<details><summary>Score breakdown</summary>${e.lines.map(([label, points]) => `<div class="line">${label}<strong>+${n(points)}</strong></div>`).join('')}<p>${inTin()}</p></details>`

  /** A cracked vault: the wire from whoever it paid, the figures, and the
   * gadget that opens the next one. Nothing else stands between two vaults. */
  function wageCard() {
    const d = desk!,
      s = d.sheet!,
      e = s.log.at(-1)!,
      plan = job.tour(s.seed, s.tier),
      next = plan[e.stop + 1],
      who = tin.worker(d.crew[e.stop]),
      also = d.also.at(-1)!,
      over = e.score - e.target
    const fresh = next.contract && !d.met.includes(next.contract.id)
    return `<div class="paper wire wages"><header><h2>Paid in full</h2><small>Vault ${e.stop + 1} of ${plan.length} · ${place(plan[e.stop].venue)}</small></header>
    ${strip(`<b>${full(who.name)}.</b> ${who.says}`)}
    <p class="figures"><b>${n(e.score)}</b> taken, ${n(e.target)} owed. ${over ? `${n(over)} went in the tin.` : 'Exactly what was owed.'}${also.length ? ` That filled it, and it paid <b>${list(also)}</b> too.` : e.stop ? '' : ' ' + inTin(', and a full one pays one more name')}</p></div>
    <p class="ahead">${e.stop + 2 === plan.length ? 'The last vault' : 'Next'}: <b>${d.crew[e.stop + 1]}</b> is owed ${d.books.paid[d.crew[e.stop + 1]] ? 'another ' : ''}<b>${n(next.target)}</b> at ${place(next.venue)}. ${shuts(s, e.stop + 1, 0)}${next.contract ? `<span class="${fresh ? 'new' : ''}">${fresh ? 'New contract' : 'Contract'}: <em>${next.contract.name}</em>. ${job.rule(next)}</span>` : ''}</p>
    <h3>Pick a gadget</h3>
    <div class="gadgets">${job
      .offer(s)
      .map((id) => gadget(id)!)
      .map((g) =>
        button(
          'job:take:' + g.id,
          `${token(g)}<b>${g.name}</b><small>${kind(g)}</small><span>${g.text}${reads(g, s.kit)}${clashes(g, s)}</span>`,
          'gadget',
        ),
      )
      .join('')}</div>
    ${
      s.kit.length
        ? `<p class="fine inkit">In your kit: ${s.kit
            .map((id) => gadget(id)!)
            .map((g) => `<span>${token(g)}${g.name}</span>`)
            .join(' ')}</p>`
        : '<p class="fine">It stays in your kit. What it adds to the marks is paid only when a ball strikes one.</p>'
    }<div class="foot">${out()}${ledger(e)}</div>`
  }

  /** The chutes the watchman shuts, one for each deal there can still be of a vault: this one, and
   * one more for every alarm that would not end the job. The first vault has nobody at the door. */
  const rounds = (s: job.Sheet, stop = s.stop, attempt = s.attempt) =>
    Array.from(
      { length: job.alarms - s.alarms },
      (_, i) => job.watched(s.seed, stop, attempt + i) ?? [],
    ).flat()
  /** Which chute of a vault he shuts, and which ones after an alarm. That is settled before the first ball. */
  const shuts = (s: job.Sheet, stop = s.stop, attempt = s.attempt) => {
    const [now, ...then] = rounds(s, stop, attempt).map((lane) => `<b>chute&nbsp;${lane + 1}</b>`)
    return now
      ? `The watchman ${attempt ? 'has moved, and shuts' : 'shuts'} ${now}${then.length ? `, after ${attempt ? 'another' : 'an'} alarm ${then.join(', then ')}` : ''}.`
      : ''
  }
  const lamps = (rung: number) =>
    `<span class="lamps" aria-hidden="true">${Array.from({ length: job.alarms }, (_, i) => `<i class="${i < rung ? 'on' : ''}"></i>`).join('')}</span>`
  /** A vault that held: the alarm that rang, who still waits, and two ways from here,
   * the way out as easy to find as the way on. How much it was short is not on it. */
  function alarmCard() {
    const d = desk!,
      s = d.sheet!,
      e = s.log.at(-1)!
    return `<div class="alarm">${lamps(s.alarms)}<h2>Alarm ${s.alarms} of ${job.alarms}</h2></div>
    <p class="where">Vault ${e.stop + 1} of ${job.stopsOn(s.tier)} · ${place(job.tour(s.seed, s.tier)[e.stop].venue)}</p>
    <p class="debt">Still owed: ${full(d.crew[e.stop])}.</p>
    <p class="note">“${bellLines[(d.jobs + s.alarms) % (s.kit.length ? 5 : 3)]}” <i>Dot</i></p>
    <p>${s.alarms === job.alarms - 1 ? 'One more alarm ends the job.' : `Alarm ${job.alarms} ends the job.`} The vault is dealt again: a new board, the same target, the same kit.</p>
    ${s.stop ? `<p>${shuts(s)}</p>` : ''}
    <div class="actions">${button('job:next', 'Deal it again', 'red')}${out('')}</div>
    <p class="fine">A parked job waits as long as you like.</p>`
  }

  function sheetCard() {
    const d = desk!,
      s = d.sheet!,
      plan = job.tour(s.seed, s.tier),
      which = s.stop === plan.length - 1 ? 'the last vault' : 'vault ' + (s.stop + 1)
    const rows = plan.map((to, i) => {
      const done = s.log.find((e) => e.stop === i && job.cracked(e)),
        rang = s.log.filter((e) => e.stop === i && !job.cracked(e)).length,
        now = i === s.stop,
        guard = now && s.state === 'vault' ? shuts(s) : ''
      return `<li class="${done ? 'done' : now ? 'now' : ''}"><b>${i + 1}</b><span>${d.crew[i]}</span><em>${n(to.target)}</em><strong>${done ? n(done.score) : now ? '☞' : ''}</strong><small>${place(to.venue)}${rang ? ` · <u>${plural(rang, 'alarm')}</u>` : ''}${to.contract && !done ? ` · <i>${to.contract.name}</i>. ${job.rule(to)}` : ''}${guard && (to.contract ? ' ' : ' · ') + guard}</small></li>`
    })
    const g = job.heist(s, cased),
      lost = s.actions.length > 0 && job.sure(g) < plan[s.stop].target,
      third = s.alarms + 1 === job.alarms
    return `<div class="paper docket"><header><small>${nights.dated() || 'Pin Vault Works · night shift'}</small><h2>Job sheet</h2><small>${job.scales[s.tier].name}</small></header>
    ${d.jobs === 1 ? `<p class="note">“${lines[plan[s.stop].venue]}” <i>Dot</i></p>` : ''}
    <ol class="stops"><li class="head"><b></b><span>For</span><em>Owed</em><strong>Taken</strong></li>${rows.join('')}</ol>
    <p class="bells" aria-label="${s.alarms} of ${job.alarms} alarms">Alarms ${lamps(s.alarms)} ${s.alarms} of ${job.alarms}. The third ends the job.</p>
    ${kitList(s.kit, g) || '<p class="none">No gadgets yet. Each cracked vault adds one.</p>'}
    ${lined() ? '<p class="none">The slip under a chute shows the symbols its line lights and, behind a ring, how much more both marks pay from there.</p>' : ''}
    <p class="sum">${inTin()} A full one pays one more name.</p></div>
    ${button('job:next', 'Back to ' + which, 'red', 'data-cancel')}${out()}
    ${
      lost
        ? `<details class="quit"><summary>Call ${which} off</summary><p>It rings alarm ${s.alarms + 1} of ${job.alarms}, as falling short would. ${third ? 'That is the third, and it ends the job.' : 'The vault is dealt again at once.'}</p>${button('job:quit', 'Call it off')}</details>`
        : ''
    }
    ${d.night ? '' : `<details class="quit"><summary>Give up this job</summary><p>It cannot be picked up again. A new job is free.</p>${button('job:new', 'Give it up')}</details>`}${nights.ways()}`
  }

  /** What the paper says over a night: one of its headlines in turn, or how far it got before the bells. */
  const headline = (s: job.Sheet, turn: number) =>
    s.state === 'done' ? headlines[(turn - 1) % headlines.length] : bells[s.log.filter(job.cracked).length]
  /** The front page a job ends on, cleared or not, and the ways on from it. A night has a page of its own. */
  const endCard = () => {
    const { night: day, sheet } = desk!
    return `${day ? nights.page(headline(sheet!, night.nth(day))) : paperCard()}
    <div class="actions">${nights.next() || button('job:new', 'New job', 'red')}${button('job:home', 'Main game')}</div>${nights.ways()}`
  }
  /** That of a job of one's own. Every figure on it is from the job's own record. */
  function paperCard() {
    const d = desk!,
      s = d.sheet!,
      plan = job.tour(s.seed, s.tier),
      wins = s.log.filter(job.cracked),
      won = s.state === 'done',
      take = job.take(s)
    const paid = d.crew.slice(0, wins.length),
      owed = d.crew.slice(wins.length),
      also = d.also.flat(),
      best = d.best[s.tier]
    let sum = 0
    const rows = wins.map((e) => {
      sum += e.score
      const rang = s.log.filter((m) => m.stop === e.stop && !job.cracked(m)).length
      return `<li data-sum="${sum}"><span>${place(plan[e.stop].venue)}${rang ? ` <small>after ${plural(rang, 'alarm')}</small>` : ''}</span><em>${n(e.target)}</em><strong>${n(e.score)}</strong></li>`
    })
    const missed = s.log.at(-1)!
    if (!won)
      rows.push(
        `<li class="held"><span>${place(plan[missed.stop].venue)}</span><em>${n(missed.target)}</em><strong>Held</strong></li>`,
      )
    const teller = tin.worker(won ? paid.at(-1)! : (paid.at(-1) ?? owed[0]))
    const deck = won
      ? `${full(teller.name)}, has been told. ${teller.says} Mr. Vanderhoard could not be reached.`
      : 'The third bell sent the night shift home at a walk. Mr. Vanderhoard, a walrus, is said to have slept through it.'
    const wire = `<b>${won ? `All ${low(plan.length)} paid` : wins.length ? `${wins.length} of ${plan.length} paid` : 'Nobody paid yet'}${paid.length ? ' stop' : ''}</b> ${paid.join(', ')}${owed.length ? ` stop <b>Still owed</b> ${owed.join(', ')}${heads(owed) ? ' stop They head the next sheet' : ''}` : ''}${also.length > 3 ? ` stop <b>From the tin</b> ${also.length} more` : also.length ? ` stop <b>From the tin</b> ${also.join(', ')}` : ''} stop Dot`
    const record =
      best && won && take === best.take && d.cleared[s.tier] > 1
        ? ' The best yet on this scale.'
        : best && !(won && take === best.take)
          ? ` Best on this scale: ${n(best.take)}.`
          : won
            ? ' Your first on this scale, so that is the take to beat.'
            : ''
    const most = (of: (e: job.Entry) => number) =>
        wins.length ? wins.reduce((a, b) => (of(b) > of(a) ? b : a)) : undefined,
      top = most((e) => e.score),
      close = most((e) => e.target - e.score)
    // It is drawn as the count starts, so that nothing is read out before it.
    const counting = won && !still()
    return `<div class="paper press${won ? '' : ' early'}${counting ? ' counting' : ''}"><header><b>The Evening Racket</b><small><span>Halftone City</span><span>No. ${d.jobs}</span><span>Two cents</span></small></header>
    <h2>${headline(
      s,
      d.cleared.reduce((a, b) => a + b, 0),
    )}</h2>
    <div class="lede"><figure><img src="/lookout.webp" alt=""><figcaption>Somebody, listening at a door.</figcaption></figure>
    <p class="deck">${deck}</p></div>
    ${strip(wire, 'last')}
    <div class="swag"><p><small>The take</small><b data-take="${sum}">${n(counting ? 0 : sum)}</b><small class="due">${n(wins.reduce((all, e) => all + e.target, 0))} of it was owed</small></p>${won ? stamp('s' + s.tier, job.scales[s.tier].stamp, job.scales[s.tier].name) : stamp('early', 'Carried over', plural(owed.length, 'name') + ' still owed')}</div>
    <ol class="haul"><li class="head"><span>Vault</span><em>Owed</em><strong>Taken</strong></li>${rows.join('')}</ol>
    <p class="facts">Alarms: ${s.alarms} of ${job.alarms}.${top ? ` Best vault: ${n(top.score)} at ${place(plan[top.stop].venue)}.` : ''}${close ? ` Closest: ${n(close.score - close.target)} over at ${place(plan[close.stop].venue)}.` : ''}${record}${s.kit.length ? ` Carried: ${s.kit.map((id) => gadget(id)!.name).join(', ')}.` : ''} ${inTin()}</p></div>`
  }
  /** Where the middle of an element falls on its host, from 0 to 1 each way. */
  function spot(el: Element, host: Element): [number, number] {
    const a = el.getBoundingClientRect(),
      b = host.getBoundingClientRect()
    return [(a.left + a.width / 2 - b.left) / b.width, (a.top + a.height / 2 - b.top) / b.height]
  }
  /** Counts the take of a cleared job up, one vault at a time. A tap, or reduced motion, shows it whole. */
  function tally(page: HTMLElement) {
    const take = page.querySelector<HTMLElement>('[data-take]')!,
      rows = [...page.querySelectorAll<HTMLElement>('.haul li[data-sum]')]
    let timer = 0
    const done = () => {
      page.removeEventListener('pointerdown', done)
      clearTimeout(timer)
      page.classList.remove('counting')
      rows.forEach((row) => row.classList.add('in'))
      take.textContent = n(Number(take.dataset.take))
      // The stamp lands last, and on a short screen it may land out of sight.
      const seal = [...page.querySelectorAll('.stamp')].at(-1)!
      seal.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      chime('fanfare')
      burst(page, ...spot(seal, page), 'tickets', { count: 28, power: 1.4 })
    }
    const next = (i: number) => {
      // The page may have been turned while it was still counting.
      if (!page.isConnected) return
      if (!rows[i]) return done()
      rows[i].classList.add('in')
      take.textContent = n(Number(rows[i].dataset.sum))
      chime('cup')
      timer = window.setTimeout(next, 520, i + 1)
    }
    timer = window.setTimeout(next, 500, 0)
    page.addEventListener('pointerdown', done)
  }

  /** The card for wherever the job stands. */
  function card() {
    const s = desk!.sheet
    if (!s) return nights.note() + startCard()
    if (s.state === 'offer') return nights.note() + wageCard()
    if (s.state !== 'vault') return nights.note() + endCard()
    return nights.note() + (desk!.told && s.attempt ? alarmCard() : sheetCard())
  }
  /** What has just come up cannot be pressed by the second half of a double tap. */
  function hold(el: HTMLElement | null, then?: () => void) {
    if (!el) return
    el.inert = true
    setTimeout(() => {
      el.inert = false
      if (el.isConnected) then?.()
    }, 400)
  }
  /** A card is up. The keyboard starts on its one next step, or on its heading
   * where there is a choice to make: a ring round the first gadget or the first
   * door would read as advice. */
  function ready() {
    const dialog = document.querySelector('dialog')!
    up = dialog.firstElementChild
    const choice = dialog.querySelector('.gadgets, .doorlist, .sendoff'),
      first = dialog.querySelector<HTMLElement>(choice ? 'h2' : '.red')
    if (choice) first!.tabIndex = -1
    for (const el of dialog.children)
      hold(el as HTMLElement, () => el.contains(first) && first!.focus({ preventScroll: true }))
    const page = dialog.querySelector<HTMLElement>('.press.counting')
    if (page && !still()) tally(page)
    nights.watch()
  }
  function show(html = card()) {
    address(true)
    host.show(html)
    ready()
  }
  /** The card a new job starts from, with a seed of its own from the moment it is shown. */
  function begin() {
    const d = desk!
    // A night's has one scale for everybody. One's own opens on the one last picked.
    if (d.night) chosen = job.tonight
    else if (!job.tiers[chosen!]) chosen = Math.max(d.tier, d.cleared[0] || host.regular() ? 1 : 0)
    if (!d.draft) {
      // Never 0, so that a missing draft and a real one cannot be mistaken.
      d.draft = 1 + (crypto.getRandomValues(new Uint32Array(1))[0] % 0xffffffff)
      save()
    }
    show()
    if (!d.jobs) warm(job.vault(job.open(dealt(), chosen!), cased).seed)
  }
  /** Back to the vault, or to the card, exactly as it was left. */
  function resume() {
    const s = desk!.sheet,
      before = inAir()
    if (!s) begin()
    else if (s.state === 'vault' && !(desk!.told && s.attempt)) {
      enter()
      // Closed or parked with a ball in the air: what it paid is said, not slipped in.
      const paid = line.shown - Number(before)
      if (before && s.actions.at(-1)?.type === 'drop')
        host.toast(`Your last ball paid ${paid > 0 ? n(paid) : 'nothing'}`)
    } else show()
  }

  /** The job that waits, for the ordinary table and the Settings: one tap from being played on. */
  function parked() {
    desk ??= load()
    const s = desk.sheet
    if (mine()) return ''
    if (!s || desk.practice || ['done', 'off'].includes(s.state)) return nights.waiting()
    const at = s.stop + (s.state === 'offer' ? 1 : 0)
    return button(
      'job:resume',
      `<span><b>${nights.title(desk.night)} waits</b><small>Vault ${at + 1} of ${job.stopsOn(s.tier)}, for ${desk.crew[at]}</small></span>${icon('Play')}`,
      'parked',
    )
  }

  /** One command from a button, the Lab or the address bar. `why` is set
   * while chips are on the table or a party round is running. */
  function go(verb = '', arg = '', why: keyof typeof closed | '' = '') {
    const old = !!desk && stale()
    if (!desk || old) desk = load()
    if (why)
      return host.show(`<h2>The Job</h2><p>${closed[why]}</p>${button('close', 'Back to the heist', 'red')}`)
    // A card drawn before another tab moved the job on has no say in it any more.
    if (old && !['', 'resume', 'home', 'tonight', 'own'].includes(verb)) {
      leave()
      host.toast('The job went on in another tab')
      return resume()
    }
    const d = desk,
      s = d.sheet
    switch (verb) {
      case 'tier': {
        if (s || d.night || !job.tiers[Number(arg)]) return resume()
        chosen = Number(arg)
        const dialog = document.querySelector('dialog')!,
          at = dialog.scrollTop
        host.show(nights.note() + startCard())
        up = dialog.firstElementChild
        dialog.querySelector<HTMLElement>('.scale.on')?.focus({ preventScroll: true })
        dialog.scrollTop = at
        return
      }
      case 'start': {
        if (s || !d.draft || chosen === undefined) return resume()
        d.crew = five()
        if (!d.night) d.books = tin.sign(d.books, d.crew)
        d.also = []
        d.sheet = job.open(dealt(), chosen)
        // The next start card opens on the scale last picked there. Nobody picks a night's.
        if (!d.night) d.tier = chosen
        if (!d.night) d.draft = undefined
        chosen = undefined
        d.jobs++
        return enter()
      }
      case 'next':
        if (s?.state !== 'vault') return resume()
        // The heist is already on the table behind this card: step back to it.
        return open() ? host.close() : enter()
      case 'take':
        if (s?.state !== 'offer' || !job.offer(s).includes(arg)) return resume()
        d.sheet = job.pick(s, arg)
        return enter()
      case 'go':
      case 'quit': {
        if (s?.state !== 'vault' || !s.actions.length) return resume()
        // A room picked with a double tap brings this button up under the second half of it.
        if (performance.now() - turned < 500) return
        // Which of the two it can be is up to the target, never to an old button.
        const fallen = job.sure(job.heist(s, cased)) >= job.vault(s, cased).target
        if (fallen !== (verb === 'go')) return resume()
        settle(fallen ? job.go(s, cased) : job.quit(s, cased))
        if (!fallen) chime('stop')
        leave()
        if (d.sheet!.state !== 'vault') return show()
        enter()
        const [at] = rounds(d.sheet!)
        return host.toast(
          `Alarm ${d.sheet!.alarms} of ${job.alarms} · Dealt again${at === undefined ? '' : `. The watchman has moved, and shuts chute ${at + 1}`}`,
        )
      }
      case 'sheet':
        return s?.state === 'vault' ? show(nights.note() + sheetCard()) : resume()
      case 'new':
        // A night is played once. Whatever asks for another job there wants one of their own.
        if (d.night) return nights.go('turn', 'own')
        d.sheet = undefined
        leave()
        save()
        // A vault of the job just dropped leaves the table with it.
        if (mine()) host.home()
        return begin()
      case 'home':
        nights.rest()
        address(false)
        return mine() ? host.home() : host.close()
      // The two doors of the front page, whatever is in hand.
      case 'tonight':
        return nights.go('turn', host.day())
      case 'own':
        return nights.go('turn', 'own')
      case 'turn':
      case 'again':
      case 'send':
      case 'reroll':
        return nights.go(verb, arg)
      default:
        return nights.door(!verb)
    }
  }
  /** Takes a friend's link out of the address, before anything else reads it. */
  function mail() {
    if (!desk || stale()) desk = load()
    nights.mail()
  }
  /** What stands before everything else at the plain address, or nothing. */
  function back() {
    desk ??= load()
    return nights.back()
  }
  /** Tonight's start card, for whoever comes back there for the next night. */
  function meet() {
    desk ??= load()
    nights.meet()
  }
  /** How far tonight's job and one of the player's own have come, for the front page. */
  function jobs() {
    desk ??= load()
    return nights.stands()
  }
  return { go, parked, address, mail, back, meet, jobs }
}
