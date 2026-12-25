// Today's Vault: one vault a night for a crew. Look round with two free balls,
// read what everybody chalked on the glass, then crack it in one go. This keeps
// what the league last said, decides which page to print, and plays the runs
// through a frame, so no chip, item or record of the ordinary game is ever
// touched. Whatever it shows of other people comes from the league, and only once
// it is this player's to see.
//
// A board can be worked out from its seed, and the seed is in this page's memory.
// Somebody determined can know every shot before the first ball. Nothing here
// stops them: it is a crew game with nothing to win.
import './today.css'
import type { Mood } from '../bandit'
import type { Cabinet, Frame } from '../frame'
import { jobMet } from '../games/twist'
import {
  ask,
  enroll,
  Fault,
  identity,
  mine,
  today as dayOf,
  type Crew,
  type Daily,
  type Demo,
  type From,
  type Glass,
  type Kind,
  type Table,
  type Week,
} from '../league'
import { alias, gang } from '../names'
import { icon } from '../panels'
import { advance, start, type Action, type Game, type Twist } from '../rules'
import { shoot } from '../shot'
import { clock, half, line, look, midnight, news, orders, step, type Seen, type Step } from './day'
import { live, open as mayFollow, pencil, plate, wanted, word, type Plan } from './glass'
import { opened, sound } from './opening'
import * as page from './panels'

/** What the cabinet lends this module besides the table. */
export interface House extends Cabinet {
  /** Explains the ordinary game, once, to somebody who came for this one. */
  welcome(): void
  pop(html: string, kind: string): void
  /** The kind of dialog on screen, or nothing. */
  modal(): string
  close(): void
  toast(text: string): void
  /** Why no heist can start just now, or nothing. */
  shut(): string
  /** Point the next drop. */
  point(lane: number, rail: number): void
  /** Print whatever shows of the heist on the table again. */
  redraw(): void
  /** Stop the ball in the air, and have done with it. */
  freeze(): void
  thaw(): void
  react(mood: Mood): void
  reduced(): boolean
}
/** A run as far as it has got in this browser. */
interface Run {
  day: string
  kind: Kind
  from: From
  /** Begun after its night was over, so it is nobody's but the player's. */
  late?: true
  actions: Action[]
  /** The last ball was still in the air. */
  air?: true
}
/** What this browser remembers of the nights besides who the player is. */
interface Kept {
  crew?: string
  /** A crew's code from a link, until it is used. */
  invite?: string
  /** Reloading never buys a second try at a ball. */
  run?: Run
  /** Lines pencilled in, by name. */
  plan?: { day: string; words: string[] }
  /** What the paper had said when it was last read, and how the lock stood. */
  seen?: Seen & { odds?: number }
}
/** One night as the league last told it. */
interface Night {
  daily: Daily
  glass?: Glass
  table?: Table
}
/** The heist this module has on the table. */
interface Seat {
  run: Run
  frame: Frame
  game?: Game
  /** Looking round needs no asking. A run that counts is begun on purpose. */
  sure: boolean
  /** The ball whose chalk is in view. */
  at: number
  /** The door is opening. */
  opening?: Promise<void>
  state: 'sending' | 'in' | 'failed' | 'other'
}
const store = 'pb-vault'
const link = /^#today(?:\/([A-Za-z2-9]{10}))?$/
/** Whether an address is for this page at all. */
export const addressed = (hash: string) => link.test(hash)
const R = (size: number) => Math.floor(Math.random() * size)
const beat = (ms: number) => new Promise<void>((next) => setTimeout(next, ms))

export function createToday(house: House, ticket: HTMLElement) {
  let kept: Kept = {}
  let refused = false
  function saved(): Kept {
    if (refused) return kept
    try {
      const x = JSON.parse(localStorage.getItem(store) ?? '{}')
      return x && typeof x === 'object' ? x : {}
    } catch {
      return kept
    }
  }
  kept = saved()
  function keep(change: Partial<Kept>) {
    // Another tab may have written since. Only what changed goes in.
    kept = { ...saved(), ...change }
    try {
      localStorage.setItem(store, JSON.stringify(kept))
    } catch {
      refused = true
    }
  }

  /** Set once the league has answered. Until then nothing of this is on screen. */
  let open = false
  let demo: Demo | undefined
  let ahead = 0
  const now = () => Date.now() + ahead
  const today = () => dayOf(new Date(now()))
  const hour = (at: number) =>
    new Date(at)
      .toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
      .toLowerCase()
      .replace(/\s/, '\u00a0')

  /** The league turned this browser's key down. The key stays where it is: it
   * may be the league that is wrong, and nobody could ever get it back. */
  let stranger = false
  const signed = () => !stranger && !!identity()
  const me = () => (signed() ? identity()!.id : 0)
  let draft = alias(R)
  let crew: Crew | undefined
  /** Nights by day, so a card or a run keeps its own when midnight comes. */
  const nights = new Map<string, Night>()
  let week: Week | undefined
  /** A back issue, while one is open. */
  let issue = ''
  const day = () => issue || today()
  let seat: Seat | undefined
  let asked = 0
  let down = false
  let problem = ''
  /** Something the paper has to say of itself, once. */
  let notice = ''
  /** The crew behind an invitation, for somebody who has signed already. */
  let host: Crew | undefined
  /** News the player has not read, and what this visit to the paper has printed of it. */
  let unread: string[] = []
  let printed: string[] = []
  let was: number | undefined
  let copied = false
  let dated = today()

  // ---- Asking the league ----------------------------------------------------
  const invitation = () => kept.invite ?? demo?.crew.code
  /** The paper as a stranger reads it, with the crew behind an invitation on it.
   * The invitation can be old or mistyped, and the paper is for everybody. */
  async function front(on: string): Promise<Daily> {
    const code = invitation()
    try {
      return await ask('daily', { day: on, ...(code ? { crew: code } : {}) })
    } catch (error) {
      if (!kept.invite || !(error instanceof Fault) || error.code !== 'crew') throw error
      keep({ invite: undefined })
      notice = 'No crew has that invitation any more.'
      return front(on)
    }
  }
  /** Everything the pages print of one night. */
  async function load(on: string): Promise<void> {
    asked = now()
    if (!signed()) nights.set(on, { daily: await front(on) })
    else {
      if (!crew) {
        const { crews } = await mine('me', {})
        crew = crews.find((c) => c.code === kept.crew) ?? crews[0]
      }
      if (kept.invite && kept.invite === crew?.code) keep({ invite: undefined })
      const asks = kept.invite ? (await front(on)).crew : undefined
      host = kept.invite ? asks : undefined
      const seated = crew ? { crew: crew.code } : {}
      const daily = await mine('daily', { day: on })
      const [glass, table, w] = await Promise.all([
        daily.stage === 'look' ? undefined : mine('glass', { day: on }),
        crew ? mine('table', { day: on, crew: crew.code }) : undefined,
        mine('week', { day: today(), ...seated }),
      ])
      nights.set(on, { daily, glass, table })
      week = w
    }
    down = false
    if (on === today()) hear(nights.get(on)!)
  }
  /** The same, for a page that can live with the last it heard. */
  async function refresh(on = day()): Promise<void> {
    try {
      await load(on)
    } catch (error) {
      const code = error instanceof Fault ? error.code : ''
      if (code === 'token' && !stranger) {
        stranger = true
        crew = undefined
        nights.clear()
        return refresh(on)
      }
      if (code === 'crew' && crew) {
        // Out of the crew in another tab.
        crew = undefined
        keep({ crew: undefined })
        return refresh(on)
      }
      if (!code) console.error(error)
      down = true
    }
    paint()
  }
  /** Mabel's hour can be told without asking. */
  const rang = (n?: Night) => !!n?.glass && !n.glass.mabel.rung && now() >= n.glass.mabel.at
  const hear = (n: Night) => (unread = news(kept.seen, { ...n, rung: rang(n) }, me(), hour))
  /** The player has read the news up to here. */
  function caught(n = nights.get(today())) {
    if (n && signed()) keep({ seen: { ...look({ ...n, rung: rang(n) }), odds: n.glass?.odds.now } })
    unread = []
  }

  // ---- The run on the table --------------------------------------------------
  /** A run of this night that is under way, here or at the league. */
  function running(on: string): Run | undefined {
    if (kept.run?.day === on) return kept.run
    const d = nights.get(on)?.daily
    return (
      d?.playing && {
        day: on,
        from: d.from,
        ...d.playing,
        ...(on === today() ? {} : { late: true as const }),
      }
    )
  }
  const stepOf = (on: string): Step => {
    const { daily } = nights.get(on) ?? {}
    const run = running(on)
    return step({
      stage: daily?.stage ?? 'look',
      playing: run?.kind,
      unsigned: !signed() && run?.kind === 'look' && run.actions.length > 1,
      settled: daily?.crack?.take !== undefined,
    })
  }
  let sent = ''
  let pushing: Promise<void> | undefined
  /** Hands in the run as far as its balls have landed, one request at a time. The
   * league keeps it from its first ball, so another tab or another browser
   * cannot start it over. It throws what the league says against it. */
  const push = () => (pushing ??= deliver().finally(() => (pushing = undefined)))
  async function deliver(): Promise<void> {
    for (;;) {
      const run = kept.run
      if (!run || !signed()) return
      const actions = run.air ? run.actions.slice(0, -1) : run.actions
      const text = JSON.stringify([run.day, run.kind, actions])
      if (text === sent || !actions.length) return
      const { day, kind, late } = run
      const got = await mine('play', { day, kind, actions, ...(late ? { late } : {}) })
      sent = text
      // It is over, and the league has all of it. Only now may this copy go.
      if (!got.playing && !kept.run?.air && kept.run?.actions.length === actions.length)
        keep({ run: undefined })
    }
  }
  /** Hands in, and tells the card on show how that went. */
  async function hand(s: Seat) {
    s.state = 'sending'
    try {
      await push()
      if (s.game?.phase !== 'done') return
      await load(s.run.day)
      s.state = 'in'
    } catch (error) {
      const code = error instanceof Fault ? error.code : ''
      if (code === 'diverged' || code === 'counted') return elsewhere(s)
      if (!code) console.error(error)
      s.state = 'failed'
      problem = error instanceof Fault ? error.message : 'The league did not answer.'
      // A ball is thrown whether the wire is up or not. It is sent when it is.
      if (s === seat && s.game?.phase !== 'done')
        setTimeout(() => s === seat && s.state === 'failed' && void hand(s), 5000)
    }
    paint()
    if (s === seat && s.game?.phase === 'done') house.redraw()
  }
  /** The same run went on in another tab or another browser, and that one stands. */
  async function elsewhere(s: Seat) {
    sent = ''
    keep({ run: undefined })
    await refresh(s.run.day)
    if (s !== seat) return
    const on = running(s.run.day)
    if (on) {
      sit(on)
      return house.toast('This run went on somewhere else. Here it is.')
    }
    s.state = 'other'
    if (s.game?.phase === 'done') return house.redraw()
    leave()
    printed = ['This vault was done in another tab or browser.']
    paper()
  }
  /** What each ball so far lit for the first time. */
  function lit(g: Game) {
    let h = start(g.seed, undefined, g.twist)
    const out: number[][] = []
    for (const a of g.actions) {
      if (h.phase !== 'setup') break
      const next = advance(h, a)
      out[h.step] = next.tags.slice(h.tags.length)
      h = next
    }
    return out
  }
  const lines = (on: string) => nights.get(on)?.glass?.lines ?? []
  const planOf = (on: string): Plan => {
    const words = kept.plan?.day === on ? kept.plan.words : []
    const all = lines(on)
    return [0, 1, 2, 3].map((ball) => all.find((l) => l.ball === ball && words.includes(word(l))))
  }
  const draw = (on: string, plan: Plan) =>
    keep({ plan: { day: on, words: plan.filter((l) => !!l).map(word) } })
  /** Everybody whose chalk may hang on this glass, in the order they came. */
  const crowd = (on: string) => nights.get(on)?.daily.looks.map((l) => l.id) ?? []

  function sit(run: Run, sure = run.kind === 'look' || run.actions.length > 0) {
    const why = house.shut()
    if (why) return tell(why)
    const { day: on, kind } = run
    const n = nights.get(on)!
    const looking = kind === 'look'
    const rules: Twist = looking ? { ...n.daily.rules, look: run.from } : n.daily.rules
    const want = wanted({ twist: rules })
    const book = (actions: Action[], air: boolean) => {
      s.run = { day: on, kind, from: run.from, actions, ...(run.late && { late: true }), ...(air && { air }) }
      keep({ run: s.run })
    }
    /** The plan for the ball about to go, while it can still be followed. */
    const next = (g: Game) => live(g, planOf(on))[g.step]
    const frame: Frame = {
      seed: n.daily.seed,
      twist: rules,
      label: looking ? 'Looking round' : 'Today’s Vault',
      exit: icon('Newspaper') + '<span>Paper</span>',
      // A point decides nothing here. What the room pays is the take.
      points: (g) => g.bonus,
      log: (actions) => book(actions, true),
      aim(g) {
        s.at = g.step
        const l = looking ? undefined : next(g)
        return l && { lane: l.lane, rail: l.rail, nudge: l.nudge }
      },
      marks(g, lane, rail) {
        s.game = g
        // The room behind the lock is an ordinary one.
        if (g.mode) return {}
        if (looking || g.phase !== 'setup') return { want }
        // Pointed somewhere else by hand: the line is not being followed any more.
        const l = next(g)
        if (l && s.at === g.step && (l.lane !== lane || l.rail !== rail)) draw(on, pencil(g, planOf(on), l))
        const chosen = planOf(on)[s.at]
        const others = crowd(on)
        return {
          want,
          chalk: lines(on)
            .filter((k) => k.ball === s.at)
            .map((k) => ({
              strokes: page.strokes(shoot(g.seed, k.ball, k.lane, k.rail, k.nudge)),
              color: page.colour(k, others),
              bright: k === chosen,
            })),
          ...(s.at === g.step ? {} : { step: s.at, lanes: [] }),
        }
      },
      plate(g) {
        if (g.mode) return page.wonPlate(jobMet(rules.job!, g) ? g.landed.length : 0)
        const cells = plate(g, looking ? [] : lines(on), looking ? [] : planOf(on))
        const say = looking
          ? 'Looking round. Nothing counts.'
          : s.sure
            ? `Ball ${Math.min(4, g.step + 1)} of 4.${g.step ? '' : ' The fewer it takes, the better.'}`
            : 'Numbers: the balls that have lit it. ?: nobody yet.'
        return page.lockPlate(rules, cells, !looking, say)
      },
      brief(g) {
        if (looking) {
          const first = n.daily.seen[run.from / 2] ? '' : ' Nobody has seen them.'
          return (
            page.tabs({ game: g, at: g.step, lit: lit(g), from: run.from }) +
            page.note(`You have ${half(run.from)}.${first}`)
          )
        }
        const glass = { game: g, at: s.at, lines: lines(on), plan: live(g, planOf(on)), crew: crowd(on) }
        return page.tabs({ ...glass, lit: lit(g) }) + page.chips(glass)
      },
      panel(g, _, rail) {
        if (!s.sure) return page.offer(nights.get(on)!.glass!)
        if (s.at !== g.step) return page.back(g.step)
        const seen = !looking && lines(on).some((l) => l.ball === g.step)
        return page.controls({ rules, rail, follow: looking ? undefined : next(g), seen })
      },
      struck(tags) {
        for (const id of tags)
          document.querySelector(`.lockplate .want[data-id="${id}"]`)?.classList.add('lit', 'now')
        if (looking || s.opening || !want.every((id) => tags.includes(id))) return
        house.freeze()
        s.opening = opened({
          host: document.querySelector<HTMLElement>('.face')!,
          seed: n.daily.seed,
          ball: s.game!.step,
          want,
          reduced: house.reduced(),
          swing: () => house.react('jackpot'),
        }).finally(house.thaw)
      },
      async landed(g) {
        const before = s.game?.tags.length ?? 0
        const found = g.tags.slice(before).some((id) => want.includes(id))
        s.game = g
        book(g.actions, false)
        const handed = hand(s)
        if (!g.mode) house.react(found ? 'tag' : 'idle')
        if (s.opening && !g.mode) return s.opening
        // The card that comes next is printed once, with the league's word on it if that is quick.
        if (g.phase === 'done') return void (await Promise.race([handed, beat(1500)]))
        // A shut lock is told quietly, once the ball has come to rest.
        if (g.phase === 'doors') await beat(700)
      },
      doors: (g) =>
        jobMet(rules.job!, g) ? page.openedPanel(on, g.landed.length, rules) : page.heldPanel(on),
      results(g) {
        s.game = g
        return looking ? leaving(s) : ended(s)
      },
      on: {
        retry: () => void hand(s).then(house.redraw),
        glass: () => void toGlass(on),
        home: goHome,
        // The run is kept, so closing the paper goes on with it.
        exit: () => void visit(on),
      },
    }
    const s: Seat = { run, frame, sure, at: 0, state: 'sending' }
    seat = s
    try {
      house.play(frame, run.actions)
    } catch {
      // Kept under rules this page no longer has. The night is still there.
      seat = undefined
      keep({ run: undefined })
      return tell('That run could not be picked up. Start it again.')
    }
    if (run.air) {
      // The page went while a ball was falling. It had left the chute, so it counts.
      book(run.actions, false)
      tell('That ball had already left. It counts as it fell.')
    }
    if (run.actions.length) void hand(s)
  }
  /** The card after a look: two lines of chalk, and whose they are. */
  function leaving(s: Seat) {
    const g = s.game!
    const { daily } = nights.get(s.run.day)!
    const found = lit(g)
    const code = invitation()
    return page.leavePanel({
      day: s.run.day,
      daily,
      thrown: g.actions.flatMap((a, i) =>
        a.type === 'drop'
          ? [
              {
                ball: s.run.from + i,
                lane: a.lane,
                rail: a.rail,
                nudge: a.nudge ?? 0,
                lit: found[s.run.from + i].filter((id) => wanted(g).includes(id)),
              },
            ]
          : [],
      ),
      name: signed() ? identity()!.name : draft,
      signed: signed(),
      crew: signed() ? crew : daily.crew,
      house: !!demo && code === demo.crew.code,
      state: s.state === 'other' ? 'in' : s.state,
      problem,
    })
  }
  /** The card a run ends on. The result is the page's own until the league has it. */
  function ended(s: Seat) {
    const g = s.game!
    const on = s.run.day
    const n = nights.get(on)!
    const p = { ...print(on), news: [] }
    // Everybody's result is in the column under it, so none of it is news.
    if (n.daily.crack && on === today()) caught(n)
    if (!n.daily.crack) {
      const shots = g.actions.slice(0, g.landed.length)
      const all = lines(on)
      p.daily = {
        ...n.daily,
        stage: 'done',
        crack: {
          ball: jobMet(n.daily.rules.job!, g) ? g.landed.length : 0,
          take: g.bonus,
          by: shots.map((a, ball) =>
            a.type === 'drop'
              ? (all.find((l) => word(l) === word({ ...a, ball, nudge: a.nudge ?? 0 }))?.id ?? null)
              : null,
          ),
          on: { friends: n.glass?.friends ?? 0, mabel: !!n.glass?.mabel.rung },
          actions: g.actions,
          ...(s.run.late && { late: true }),
        },
      }
    }
    return page.clipping(p, { state: s.state, problem })
  }
  function leave() {
    seat = undefined
    house.home()
  }
  /** Out to the ordinary game, which somebody who came by a link has never seen. */
  function goHome() {
    leave()
    house.welcome()
  }

  // ---- The paper --------------------------------------------------------------
  const orderOf = (on: string) => orders[nights.has(on) ? stepOf(on) : 'look']
  function paint() {
    ticket.hidden = !open
    const on = today()
    const n = nights.get(on)
    const at = n ? stepOf(on) : 'look'
    const count = unread.length || Number(rang(n))
    ticket.innerHTML = `<small>Today’s vault</small><b>${orderOf(on)}</b>${count ? `<i>${count} new</i>` : ''}`
    ticket.classList.toggle('done', at === 'done' && !count)
    ticket.setAttribute('aria-label', `Today’s vault: ${orderOf(on)}${count ? `, ${count} new` : ''}`)
  }
  const base = () => location.href.split('#')[0]
  function print(on: string): page.Paper {
    const n = nights.get(on)!
    const run = running(on)
    const old = on !== today()
    return {
      step: stepOf(on),
      daily: n.daily,
      glass: n.glass,
      table: n.table,
      week,
      crew,
      me: me(),
      news: old ? [] : printed,
      was: old ? undefined : was,
      ball: Math.min(4, (run?.actions.length ?? 0) + 1),
      old,
      left: kept.run && kept.run.day !== on ? kept.run.day : undefined,
      over: !!seat && seat.game?.phase !== 'done',
      now: now(),
      midnight: midnight(new Date(now())),
      demo: !!demo,
      notice: down ? 'The wire is down. This is the last we heard.' : notice,
      host: old ? undefined : host,
      line: line({ day: on, ball: n.daily.crack?.ball ?? 0, crew: crew?.name, url: base() + '#today' }),
      copied,
      invite: crew ? base() + '#today/' + crew.code : '',
    }
  }
  let drawn = ''
  /** Swaps a page's print without losing the reader's place. */
  function show(html: string, again: boolean) {
    const box = document.querySelector('dialog')!
    // Every second changes a countdown, and that alone is no reason to print.
    const text = html.replace(/(<time[^>]*>)[^<]*/g, '$1')
    if (again && drawn === text) return
    const held = again ? (document.activeElement as HTMLElement | null)?.dataset.cmd : undefined
    const place = again ? box.scrollTop : 0
    const opened = again ? [...box.querySelectorAll('details')].map((d) => d.open) : []
    drawn = text
    // With a run on the table the space bar drops the ball. It would open the
    // paper again if closing it led back to the button that did.
    if (seat && !again) (document.activeElement as HTMLElement | null)?.blur()
    house.pop(html, 'paper')
    for (const [i, d] of [...box.querySelectorAll('details')].entries()) d.open = opened[i] ?? d.open
    const to = (held && box.querySelector<HTMLElement>(`[data-cmd="${held}"]`)) || box.querySelector('.main')
    ;(to as HTMLElement | null)?.focus({ preventScroll: true })
    box.scrollTop = place
  }
  /** The front page, or the clipping once the night is done. */
  function paper(again = false) {
    const on = day()
    const n = nights.get(on)
    if (!n) {
      const why = 'The league did not answer. Check that its server is running.'
      return show(page.wirePanel(on, why, 'today:front'), again)
    }
    if (on === today()) {
      printed = [...new Set([...printed, ...unread])]
      caught(n)
    }
    const p = print(on)
    show(p.step === 'done' || p.step === 'room' ? page.clipping(p) : page.frontPage(p), again)
    paint()
  }
  /** Opens the paper, with what has happened since it was last read. */
  async function visit(on = today()) {
    issue = on === today() ? '' : on
    copied = false
    if (house.modal() !== 'paper') {
      printed = []
      was = kept.seen?.day === on ? kept.seen.odds : undefined
    }
    // What is known is printed at once, and its button works at once. What is new
    // goes in when it comes, unless the paper has been closed by then.
    if (nights.has(on)) {
      paper()
      void refresh(on).then(() => house.modal() === 'paper' && day() === on && paper(true))
      return
    }
    await refresh(on)
    // Whatever was opened meanwhile is what the player wants to read.
    if (!house.modal() || house.modal() === 'paper') paper()
  }
  /** The glass of a night, before its first ball. */
  async function toGlass(on: string) {
    const n = nights.get(on)
    if (!n?.glass) await refresh(on)
    const d = nights.get(on)
    if (!d?.glass || d.daily.stage !== 'glass') return void visit(on)
    if (on === today()) caught(d)
    sit(running(on) ?? { day: on, kind: 'crack', from: d.daily.from, actions: [], ...lateOn(on) })
  }
  const lateOn = (on: string) => (on === today() ? {} : { late: true as const })
  /** Looking round. The league settles which half it is as the look begins. */
  async function begin(on: string) {
    const n = nights.get(on)!
    let from: From = 0
    if (signed()) {
      const got = await mine('play', { day: on, kind: 'look', actions: [], ...lateOn(on) })
      from = got.from
      if (got.playing?.length)
        return sit({ day: on, kind: 'look', from, actions: got.playing, ...lateOn(on) })
    }
    n.daily = { ...n.daily, from }
    sit({ day: on, kind: 'look', from, actions: [], ...lateOn(on) })
  }

  // ---- Signing on ---------------------------------------------------------------
  async function join(code: string) {
    crew = await mine('join', { code })
    keep({ crew: crew.code, invite: undefined })
    host = undefined
  }
  async function sign(how: string) {
    try {
      if (!signed()) {
        const old = identity()
        if (old) localStorage.setItem('pb-league-' + old.id, JSON.stringify(old))
        await enroll(draft)
        stranger = false
        crew = undefined
      }
      const code = invitation()
      if (how === 'crew' && code) await join(code)
      sound('chalk')
    } catch (error) {
      return complain(error)
    }
    if (seat) await hand(seat)
    // One tap from a name to the glass: there is nothing else to decide here.
    if (seat?.state === 'in') await toGlass(seat.run.day)
  }

  let asking = false
  async function go(id: string) {
    const [cmd, arg = ''] = id.split(/:(.*)/)
    const on = day()
    const g = seat?.game
    // On the glass a tap answers at once.
    switch (cmd) {
      case 'ball':
        if (!seat || !g) return
        seat.at = Number(arg)
        return house.redraw()
      case 'chalk': {
        const l = seat && lines(seat.run.day).find((l) => word(l) === arg)
        if (!seat || !g || !l || !mayFollow(g, l)) return
        const plan = pencil(g, planOf(seat.run.day), l)
        draw(seat.run.day, plan)
        sound('peg')
        return plan[l.ball] && l.ball === g.step ? house.point(l.lane, l.rail) : house.redraw()
      }
      case 'reroll':
        draft = alias(R)
        document.querySelector('.signed b')!.textContent = draft
        return
    }
    if (asking) return
    asking = true
    try {
      switch (cmd) {
        case 'open':
          arrive()
          notice = ''
          if (!open) await boot(true)
          else if (house.shut()) house.toast(house.shut())
          else await visit()
          break
        case 'front':
          await visit()
          break
        case 'issue':
          await visit(arg)
          break
        case 'look':
          await begin(on)
          break
        case 'finish':
        case 'resume': {
          // Another night's run may still wait in this browser.
          const run = cmd === 'finish' ? kept.run : running(on)
          if (run && seat?.run.day === run.day) house.close()
          else if (run) {
            if (!nights.has(run.day)) await refresh(run.day)
            sit(run)
          }
          break
        }
        case 'glass':
          if (seat?.run.day === on && seat.run.kind === 'crack') house.close()
          else await toGlass(on)
          break
        case 'crack': {
          if (!seat) break
          // Whatever another tab has thrown is thrown.
          const { day, kind } = seat.run
          const got = await mine('play', { day, kind, actions: [], ...lateOn(day) })
          if (got.playing?.length) return sit({ ...seat.run, actions: got.playing })
          seat.sure = true
          seat.at = 0
          sound('lock')
          house.redraw()
          break
        }
        case 'later': {
          const on = seat?.run.day
          leave()
          await visit(on)
          break
        }
        case 'home':
          goHome()
          break
        case 'odds':
          house.pop(page.measuredPanel(seat?.run.day ?? on), 'odds')
          break
        case 'sign':
          await sign(arg)
          break
        case 'copy':
          copied = await copy(cmd, '#line', page.copied)
          break
        case 'invite':
          await copy(cmd, '#invitation', 'Copied. Send it to a friend.')
          break
        case 'join':
          await join(kept.invite!)
          await visit()
          break
        case 'found':
          crew = await mine('crew', { name: gang(R) })
          keep({ crew: crew.code })
          await visit()
          break
        case 'quit':
          await mine('leave', { crew: crew!.code })
          crew = undefined
          keep({ crew: undefined })
          await visit()
          break
        case 'evening':
        case 'tomorrow':
          await mine(cmd, {})
          await hello()
          if (seat) leave()
          await visit()
          break
      }
    } catch (error) {
      // The glass on the table is out of date: this one was done in another tab.
      if (cmd === 'crack' && seat && error instanceof Fault && error.code === 'counted') await elsewhere(seat)
      else complain(error)
    } finally {
      asking = false
    }
  }
  function complain(error: unknown) {
    if (!(error instanceof Fault)) console.error(error)
    tell(error instanceof Fault ? error.message : 'Something went wrong. Try again.')
  }
  /** Says something where the player is looking: on the card, or over the board. */
  function tell(text: string) {
    const box = document.querySelector('dialog[open]')
    if (!box) return house.toast(text)
    box.querySelector('.problem')?.remove()
    const p = document.createElement('p')
    p.className = 'problem'
    p.setAttribute('role', 'status')
    p.textContent = text
    const main = box.querySelector('.main')
    if (main) main.after(p)
    else box.append(p)
  }
  /** Copies a line off the card, and says so on the button itself: a toast would
   * be under the card. */
  async function copy(cmd: string, from: string, done: string) {
    const line = document.querySelector(from)!
    try {
      await navigator.clipboard.writeText(line.textContent!)
    } catch {
      // Browsers hide the clipboard on plain http, which is how a LAN party runs.
      getSelection()?.selectAllChildren(line)
      if (!document.execCommand('copy')) {
        tell('Copy the line that is selected now.')
        return false
      }
    }
    document.querySelector(`[data-cmd="today:${cmd}"]`)!.textContent = done
    return true
  }

  // ---- Coming and going ------------------------------------------------------------
  async function hello() {
    const said = await ask('hello', {})
    demo = said.demo
    ahead = demo ? demo.now - Date.now() : 0
    dated = today()
  }
  /** A link has done its work once it is read. Left in the address, a refresh
   * would open the paper again. */
  function arrive() {
    const code = link.exec(location.hash)?.[1]
    if (code) keep({ invite: code.toUpperCase() })
    if (addressed(location.hash)) history.replaceState(null, '', base())
  }
  /** Finds out whether there is a league here at all. Without one this module
   * leaves no trace. `linked` is somebody who came for today's vault. */
  async function boot(linked: boolean) {
    arrive()
    try {
      await hello()
    } catch {
      if (linked)
        house.pop(
          page.wirePanel(today(), 'This copy of the game has no league behind it, or it did not answer.', ''),
          'wire',
        )
      return false
    }
    open = true
    document.documentElement.classList.add('has-today')
    await refresh()
    const run = kept.run
    if (run && !nights.has(run.day)) await refresh(run.day)
    paint()
    // A run waits as it was. One of another night is offered in the paper instead.
    // So is a look that only wants a name, unless they were in the middle of it.
    const there = linked || run?.air || (run && stepOf(run.day) !== 'sign')
    const mine = there && run?.day === today() ? run : undefined
    if (mine && nights.has(mine.day) && !house.shut() && !house.modal()) sit(mine)
    else if (linked && !house.shut()) await visit()
    clearInterval(ticker)
    ticker = setInterval(tick, 1000)
    return true
  }
  let ticker: ReturnType<typeof setInterval> | undefined
  /** On the glass, before a ball is in the air, with nothing over it. */
  const reading = () =>
    seat?.run.kind === 'crack' && seat.game?.phase === 'setup' && !house.modal() && !house.shut()
  function tick() {
    for (const el of document.querySelectorAll<HTMLElement>('time[data-until]'))
      el.textContent = clock(Number(el.dataset.until) - now())
    if (dated !== today()) {
      // Midnight. A run or a card on the table keeps its own night. The paper turns.
      dated = today()
      unread = []
      if (house.modal() === 'paper' && !issue && !seat) void visit()
      else paint()
      return
    }
    // The league is asked for news while somebody is reading, and never otherwise:
    // once a minute, or a little faster in a demo, where a day takes minutes.
    if (document.hidden || asking || pushing) return
    if (rang(nights.get(today()))) paint()
    if (house.modal() !== 'paper' && !reading()) return
    const on = seat ? seat.run.day : day()
    const late = rang(nights.get(on)) && asked < nights.get(on)!.glass!.mabel.at
    if (now() - asked > (demo ? 8 : 60) * 1000 || late) void poll(on)
  }
  async function poll(on: string) {
    const kind = house.modal()
    await refresh(on)
    // A card somebody opened meanwhile is never swept away for news.
    if (asking || house.modal() !== kind) return
    if (kind === 'paper') return paper(true)
    if (!reading()) return
    const latest = unread
    if (!latest.length) return
    sound(latest.some((x) => x.startsWith('Mabel')) ? 'phone' : 'chalk')
    house.toast(latest.at(-1)!)
    caught()
    house.redraw()
  }
  addEventListener('storage', (e) => {
    if (e.key !== store || refused) return
    const before = seat?.run
    kept = saved()
    // The same run, further on in another tab. This one catches up with it.
    const run = kept.run
    if (!before || !run || run.day !== before.day || run.kind !== before.kind || run.air) return
    if (JSON.stringify(run.actions) !== JSON.stringify(before.actions) && !house.shut()) sit(run)
  })
  return {
    boot,
    go: (id: string) => void go(id),
    /** What the table holds now. An ordinary heist, the Lab or a party may have
     * taken it, and an interrupted run waits for its player as it was. */
    table(frame?: Frame) {
      if (frame !== seat?.frame) seat = undefined
    },
    /** A run is waiting to be picked up, if the league answers. */
    waiting: () => !!kept.run,
  }
}
