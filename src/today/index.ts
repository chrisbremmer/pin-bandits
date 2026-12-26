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
import { halves, jobMet } from '../games/twist'
import {
  ask,
  enroll,
  Fault,
  identity,
  mine,
  today as dayOf,
  type Chalk,
  type Crew,
  type Daily,
  type Demo,
  type From,
  type Glass,
  type Kind,
  type Openings,
  type Result,
  type Table,
  type Week,
} from '../league'
import { dice } from '../moves'
import { alias, gang } from '../names'
import { icon } from '../panels'
import { another, penName, settled } from '../pen'
import type { Path } from '../physics'
import { advance, start, type Action, type Game, type Twist } from '../rules'
import { shoot } from '../shot'
import {
  arrivals,
  bid,
  clock,
  dateline,
  half,
  led,
  line,
  look,
  midnight,
  named,
  newest,
  news,
  nth,
  orders,
  outcome,
  overnight,
  plea,
  shotOf,
  step,
  thanks,
  unfound,
  type Seen,
  type Step,
} from './day'
import {
  aimed,
  blocks,
  ends,
  live,
  open as mayFollow,
  pencil,
  plate,
  pressed,
  spoilt,
  wanted,
  word,
  yours,
  type Aim,
  type Plan,
} from './glass'
import { opened, sound } from './opening'
import * as page from './panels'
import { courier, elsewhere, find, further, hopeless, over, put, without, type Run } from './runs'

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
  /** Let go of the next ball, as the button does. */
  drop(): void
  /** Print whatever shows of the heist on the table again. */
  redraw(): void
  /** Drop and the rail have come up where the button just pressed was. The second half of
   * a double tap on that is not for them. */
  calm(): void
  /** Lets a ball run down the glass again, to be looked at. Nothing is thrown, and the
   * next tap on anything ends it. */
  rerun(path: Path): Promise<void>
  /** Stop the ball in the air, and have done with it. */
  freeze(): void
  thaw(): void
  react(mood: Mood): void
  reduced(): boolean
}
/** What this browser remembers of the nights besides who the player is. */
interface Kept {
  crew?: string
  /** A crew's code from a link, until it is used. */
  invite?: string
  /** Reloading never buys a second try at a ball. */
  runs?: Run[]
  /** Lines pencilled in, by name, and by whom: another league may have the same day. */
  plan?: { who: string; day: string; words: string[] }
  /** What the paper had said when it was last read, and how the lock stood. */
  seen?: Seen
  /** The same of an earlier night, for as long as the league has not said how that one ended. */
  owed?: Seen
}
/** One night as the league last told it. */
interface Night {
  daily: Daily
  glass?: Glass
  openings?: Openings
  table?: Table
  /** The half that the first friend of a new crew would be given. */
  spare?: From
}
/** What this module has on the table: a run, or a glass that is only there to look at. */
interface Seat {
  day: string
  frame: Frame
  run?: Run
  game?: Game
  /** The run is on. Looking round needs no asking. One that counts is begun on purpose. */
  going: boolean
  /** The ball whose chalk is in view. */
  at: number
  /** A shot held up to the light, where nothing is going to be thrown. */
  pick?: string
  /** Whose shots are being looked at there, ball after ball. */
  who?: number
  /** What was lit before the ball that runs again. */
  before?: number[]
  /** The chalk that is on the glass as it was last drawn. */
  drawn?: string
  /** The last ball of the run is in the air in another tab. */
  away?: true
  /** The league has said what glass this run is judged by. */
  settled?: true
  /** The door is opening. */
  opening?: Promise<void>
  /** Where Drop was set by itself for a ball. */
  aim?: Aim & { ball: number }
  /** The player has set it, somewhere else or for a ball without the nudge of that line. */
  hand?: boolean
  /** The ball that the player has pointed, if only at where it stood already. */
  pointed?: number
  /** The chute that Drop stands over. */
  lane?: number
  /** The chalk it goes down as it is set now, whoever set it. */
  on?: Chalk
  /** A ball whose line the player rubbed out in the run, to throw it their own way. */
  own?: number
  /** The next ball of the plan, about to go by itself: in so many milliseconds, since when. */
  beat?: { timer: ReturnType<typeof setTimeout>; ms: number; from: number }
  /** Hold was pressed while a ball fell, so the next one waits for the button. */
  held?: boolean
  /** Where the run stands, as the plate over the board says it. */
  says?(): string
  /** The raccoon, about to look at the ball again. */
  eyes?: ReturnType<typeof setTimeout>
  /** Which buttons were last put under the board. */
  row?: string
  /** The card it ended on, as it was last printed. */
  card?: string
  state: page.End['state']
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
  // The page of a demo that has been moved on says so itself, before anybody has asked the league.
  let ahead = Number(document.querySelector<HTMLMetaElement>('meta[name="ahead"]')?.content) || 0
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
  /** Whose runs these are. Another league may give another player the same number. */
  const key = () => (signed() ? identity()!.token.slice(0, 12) : '')
  let draft = alias(R)
  let crew: Crew | undefined
  /** Every crew they sit in. The page is about one of them at a time. */
  let crews: Crew[] = []
  /** Nights by day, so a card or a run keeps its own when midnight comes. */
  const nights = new Map<string, Night>()
  let week: Week | undefined
  /** A back issue, while one is open. */
  let issue = ''
  const day = () => issue || today()
  let seat: Seat | undefined
  /** A ball that another tab let go of while this page was open. */
  let aloft = ''
  let asked = 0
  let tried = 0
  let down = false
  let problem = ''
  /** Something the paper has to say of itself, and what it has said of it. */
  let notice = ''
  let told = ''
  /** The crew behind an invitation, for somebody who has signed already. */
  let host: Crew | undefined
  /** The player has asked to leave the crew, and the one they have left. */
  let quitting = false
  let quit = ''
  /** News the player has not read, and what this visit to the paper has printed of it. */
  let unread: string[] = []
  let printed: string[] = []
  /** The ball on which the latest chalk hangs, until the glass has shown it. */
  let scoop: number | undefined
  /** The friend that the last of either is about. */
  let visitor = 0
  let about = 0
  /** What came in while the card of a night that is done was open. */
  let just: page.Paper['just']
  let was: Seen['odds']
  /** What became of the last night the player was here for, until a paper has told it. */
  let eve: (page.Eve & { read?: true }) | undefined
  /** The line that was copied last. */
  let copied = ''
  let dated = today()

  // ---- Asking the league ----------------------------------------------------
  let turns = 0
  /** The turn in which the latest that is known of each night was asked for. An answer can
   * take its time, and an old one would take back a look or a run that came after it. */
  const heard = new Map<string, number>()
  function newer(on: string, turn: number) {
    if (turn < (heard.get(on) ?? 0)) return false
    heard.set(on, turn)
    return true
  }
  const invitation = () => kept.invite ?? demo?.crew.code
  const lateOn = (on: string) => (on === today() ? {} : { late: true as const })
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
    const turn = ++turns
    const learn = (night: Night) => (newer(on, turn) || !nights.has(on)) && nights.set(on, night)
    if (!signed()) learn({ daily: await front(on) })
    else {
      if (!crew || kept.invite) {
        ;({ crews } = await mine('me', {}))
        const sits = (code?: string) => crews.find((c) => c.code === code)
        // A friend's line can lead to a crew they have been in all along.
        crew = sits(kept.invite) ?? crew ?? sits(kept.crew) ?? crews[0]
        if (sits(kept.invite)) keep({ crew: kept.invite, invite: undefined })
      }
      const behind = kept.invite ? (await front(on)).crew : undefined
      // They may have joined it meanwhile.
      host = kept.invite ? behind : undefined
      const daily = await mine('daily', { day: on })
      const at = { day: on, ...lateOn(on) }
      // The last night they were here for, if today's paper is the first since.
      const ago = (s?: Seen) => (s && on === today() ? nth(on) - nth(s.day) : 0)
      const last = ago(kept.seen) > 0 ? kept.seen : kept.owed
      const left = ago(last) > 0 && ago(last) < 7 && eve?.day !== last!.day ? last : undefined
      try {
        const [glass, openings, table, w, then] = await Promise.all([
          daily.stage === 'look' ? undefined : mine('glass', at),
          daily.crack?.ball || daily.paid ? mine('openings', { day: on }) : undefined,
          crew ? mine('table', { day: on, crew: crew.code }) : undefined,
          mine('week', { day: today(), ...(crew ? { crew: crew.code } : {}) }),
          // Without it there is still a paper.
          crew && left && mine('table', { day: left.day, crew: crew.code }).catch(() => undefined),
        ])
        // As long as nobody has come, an invitation says which balls it is about.
        const spare =
          crew && !joined(table) && on === today()
            ? (await ask('daily', { day: on, crew: crew.code }).catch(() => undefined))?.from
            : undefined
        learn({ daily, glass, openings, table, spare })
        if (newer('week', turn)) week = w
        // An answer that is lost is asked for again, and what there was to compare it with stays.
        if (left && crew && !then) keep({ owed: left })
        else if (left) {
          if (kept.owed) keep({ owed: undefined })
          const told = overnight(
            left,
            then,
            me(),
            w.back.find((b) => b.day === left.day),
          )
          eve = { day: left.day, ...told }
        }
      } catch (error) {
        if (!crew || !(error instanceof Fault) || error.code !== 'crew') throw error
        // Out of the crew in another tab.
        crew = undefined
        keep({ crew: undefined })
        return load(on)
      }
    }
    down = false
    settle(on)
    if (on === today()) hear()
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
      if (!code) console.error(error)
      // It did answer that a day is over, or has yet to begin.
      down = code !== 'day'
    }
    paint()
  }
  function hear() {
    const n = nights.get(today())!
    unread = news(kept.seen, n, me(), hour)
    scoop = newest(kept.seen, n) ?? scoop
    visitor = arrivals(kept.seen, n).at(-1)?.id ?? 0
  }
  /** The player has read the news up to here, unless nobody is looking at the page. */
  function caught() {
    if (document.hidden) return
    const n = nights.get(today())
    if (n && signed()) keep({ seen: look(n) })
    unread = []
    paint()
  }

  // ---- The runs of this browser -----------------------------------------------
  const own = () => (kept.runs ?? []).filter((r) => r.who === key())
  /** A run of this browser's, if it is on the board that this league has that night. */
  function ours(on: string, kind: Kind) {
    const run = find(own(), { who: key(), day: on, kind })
    const n = nights.get(on)
    return run && (!n || n.daily.seed === run.seed) ? run : undefined
  }
  const post = courier({
    runs: () => (signed() ? own() : []),
    send: ({ day, kind, from, thrown, late, air, actions }) =>
      mine('play', {
        day,
        kind,
        actions,
        ...(thrown && { from }),
        ...(late && { late }),
        ...(air && { air }),
      }),
    done(run, fault) {
      // What the league has of it is only read again in a moment.
      const n = fault ? undefined : known(run.day)
      if (n) nights.set(run.day, n)
      heard.set(run.day, ++turns)
      keep({ runs: without(saved().runs ?? [], run) })
      if (fault && !elsewhere(fault))
        notice = `The league did not take your run of ${dateline(run.day)}. ${fault.message}`
    },
  })
  /** Lets go of what this browser kept of a run that the league has the end of, or
   * that was on another league's board. */
  function settle(on: string) {
    const { daily } = nights.get(on)!
    const stale = (r: Run) =>
      r.who === key() &&
      r.day === on &&
      (r.seed !== daily.seed ||
        (r.kind === 'look' ? daily.stage !== 'look' : daily.stage === 'done' && !r.again) ||
        (!!r.again && !!daily.paid))
    if (kept.runs?.some(stale)) keep({ runs: (saved().runs ?? []).filter((r) => !stale(r)) })
  }
  /** A night with a run filled in that is over here, and that the league has yet to
   * hear the end of. What a player did is done, whether the wire is up or not. */
  function known(on: string): Night | undefined {
    const n = nights.get(on)
    const run = ours(on, 'crack')
    if (!n || run?.ball === undefined) return n
    const result = { ...came(n, run), actions: run.actions }
    if (run.again) return run.ball ? { ...n, daily: { ...n.daily, paid: result } } : n
    return {
      ...n,
      daily: { ...n.daily, stage: 'done', crack: { ...result, ...(run.late && { late: true }) } },
    }
  }
  /** What a run came to, by the chalk it was thrown on. */
  function came(n: Night, run: Run): Result {
    const all = n.glass?.lines ?? []
    return {
      ball: run.ball ?? 0,
      by: run.actions.flatMap((a, ball) =>
        a.type === 'drop'
          ? [all.find((l) => word(l) === word({ ...a, ball, nudge: a.nudge ?? 0 }))?.id ?? null]
          : [],
      ),
      on: { friends: n.glass?.friends ?? 0, mabel: !!n.glass?.mabel },
      ...(n.glass ? { sure: n.glass.odds.sure } : {}),
    }
  }
  /** A run of another night that wants something of the player: a ball, or a name. One that
   * has left the drawer the league would not take. */
  const undone = (on: string) =>
    own().find((r) => r.day !== on && !(over(r) && r.who) && nth(today()) - nth(r.day) < 8)
  /** A run of this night that is under way, here or at the league. */
  function running(on: string): Run | undefined {
    const d = nights.get(on)?.daily
    const here = [ours(on, 'crack'), ours(on, 'look')].find((r) => r && r.ball === undefined)
    if (here && (d?.playing?.kind !== here.kind || d.playing.actions.length <= here.actions.length))
      return here
    return d?.playing && { who: key(), day: on, seed: d.seed, from: d.from, ...d.playing }
  }
  function stepOf(on: string): Step {
    const run = running(on)
    return step({
      stage: known(on)?.daily.stage ?? 'look',
      playing: run?.kind,
      unsigned: !signed() && run?.kind === 'look' && over(run),
    })
  }

  // ---- The run on the table --------------------------------------------------
  /** Hands in, and tells the card on show how that went. */
  async function hand(s: Seat) {
    if (!signed()) return
    const run = s.run!
    s.state = 'sending'
    tried = Date.now()
    let fault: Fault | undefined
    try {
      fault = await post.push(run)
      if (!fault && s.game?.phase === 'done') await refresh(s.day)
      else if (!fault && run.kind === 'crack' && !s.settled) {
        // A friend may have come between the last look at the glass and the first
        // ball. What the league wrote down with that ball is what counts.
        const turn = ++turns
        const glass = await mine('glass', { day: s.day })
        if (newer(s.day, turn)) nights.set(s.day, { ...nights.get(s.day)!, glass })
        s.settled = true
      }
    } catch (error) {
      if (!(error instanceof Fault)) console.error(error)
      fault = error instanceof Fault ? error : new Fault('The league did not answer.', 'offline')
    }
    if (elsewhere(fault)) return moved(s)
    if (fault?.code === 'token')
      notice = 'The league does not know you any more. Look round again, and sign for it.'
    if (fault?.code === 'token' || hopeless(fault)) return dismissed(s)
    s.state = fault ? 'failed' : 'in'
    problem = fault?.message ?? ''
    paint()
    recard(s)
  }
  /** The same run went on in another tab or another browser, and that one stands. */
  async function moved(s: Seat) {
    keep({ runs: without(saved().runs ?? [], s.run!) })
    await refresh(s.day)
    if (s !== seat) return
    const on = running(s.day)
    if (on) {
      sit(on)
      return house.toast('This run went on somewhere else. Here it is.')
    }
    s.state = 'other'
    if (s.game?.phase === 'done' && s.run!.kind === 'crack') return recard(s)
    leave()
    notice = `This ${s.run!.kind === 'look' ? 'look' : 'vault'} was done in another tab or browser.`
    paper()
  }
  /** The league will never take this run. The paper says why. */
  async function dismissed(s: Seat) {
    await refresh(s.day)
    if (s !== seat) return
    leave()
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
  /** Whether one of Mabel's two on each ball works. */
  const works = (on: string) => !!nights.get(on)?.glass?.mabel?.works
  const planOf = (on: string): Plan => {
    const words = kept.plan?.day === on && kept.plan.who === key() ? kept.plan.words : []
    const all = lines(on)
    return [0, 1, 2, 3].map((ball) => all.find((l) => l.ball === ball && words.includes(word(l))))
  }
  const draw = (on: string, plan: Plan) =>
    keep({ plan: { who: key(), day: on, words: plan.filter((l) => !!l).map(word) } })
  /** Everybody whose chalk may hang on this glass, in the order they came. The glass may
   * know of somebody whom the paper has not named yet. */
  const crowd = (on: string) => {
    const glass = lines(on).flatMap((l) => [l, ...(l.also ?? [])].filter((p) => p.id && !p.you))
    return [...new Set([...(nights.get(on)?.daily.looks ?? []), ...glass].map((p) => p.id))]
  }
  const chalked = (all: Chalk[]) => JSON.stringify(all.map((l) => [word(l), l.id, l.also?.length]))
  /** The lines of one ball as the board draws them. */
  const hung = (on: string, seed: number, all: Chalk[], ball: number, bright?: string) =>
    all
      .filter((k) => k.ball === ball)
      .map((k) => ({
        strokes: page.strokes(shoot(seed, k.ball, k.lane, k.rail, k.nudge)),
        color: page.colour(k, crowd(on)),
        bright: word(k) === bright,
      }))
  const chalkedFirst = (all: Chalk[]) => all.some((l) => !l.ball)
  /** What every frame of this page has in common. */
  const bare = (on: string, rules: Twist) => ({
    seed: nights.get(on)!.daily.seed,
    twist: rules,
    exit: icon('Newspaper') + '<span>Paper</span>',
    // A point decides nothing here, so none is counted.
    points: () => 0,
    guide: () => page.guidePanel(on, rules.own),
  })
  /** The plan stops playing itself. */
  function still(s = seat) {
    clearTimeout(s?.beat?.timer)
    if (s) s.beat = undefined
  }
  let settling: ReturnType<typeof setTimeout> | undefined
  /** A button that comes up under a finger is not what that finger went for. It may be the
   * second tap of two, or one for a ball that has landed meanwhile, and Drop would throw a
   * ball that counts. So what is new under the board takes no tap for a moment. */
  function guard(on = true) {
    document.querySelector('#controls')!.classList.toggle('fresh', on)
    clearTimeout(settling)
    if (on) settling = setTimeout(() => guard(false), 600)
  }
  function fresh(s: Seat, row: string) {
    if (s.row === row) return
    s.row = row
    guard()
  }
  // Nor is what a card uncovers as it closes.
  document.querySelector('dialog')!.addEventListener('close', () => seat && guard())
  /** The next ball of the plan goes by itself in a moment, and until then it can be held. */
  function burn(s: Seat, ms: number) {
    still(s)
    s.beat = { timer: setTimeout(() => fall(s), ms), ms, from: performance.now() }
  }
  /** Sets Drop for the ball that is next. Where no chalk helps, the shot is drawn by lot,
   * and is the same one for as long as that ball waits. */
  function aimFor(s: Seat, g = s.game!) {
    const lot = dice(g.seed + 7919 * me() + g.step)
    s.hand = false
    s.pointed = undefined
    return (s.aim = { ...aimed(g, lines(s.day), planOf(s.day), lot, s.own === g.step), ball: g.step })
  }

  const lastBall = (r: Run) => JSON.stringify([r.who, r.day, r.kind, r.actions.length])
  function sit(run: Run) {
    const why = house.shut()
    if (why) return tell(why)
    const { day: on, kind } = run
    // Its last ball is in the air in another tab.
    const away = !!run.air && lastBall(run) === aloft
    const n = nights.get(on)!
    const looking = kind === 'look'
    const rules: Twist = looking ? { ...n.daily.rules, look: run.from } : n.daily.rules
    const want = wanted({ twist: rules })
    const won = (g: Game) => (jobMet(rules.job!, g) ? g.landed.length : 0)
    const book = (actions: Action[], g?: Game) => {
      const { air: _, ...rest } = s.run!
      s.run = {
        ...rest,
        actions,
        ...(!g && { air: true }),
        ...(!looking && g?.phase === 'done' && { ball: won(g) }),
      }
      // Another tab may have carried on while the ball was in the air here.
      const there = find(own(), s.run)
      if (!there || !further(there, s.run)) keep({ runs: put(saved().runs ?? [], s.run) })
    }
    /** The plan as far as it can be followed, and the line for the ball about to go. */
    const plan = (g: Game) => live(g, looking ? [] : planOf(on))
    const next = (g: Game) => plan(g)[g.step]
    /** Whether another ball of the plan comes after the one that is falling, by what anybody
     * can know of that one: the chute it took, and what its chalk lights. */
    function goesOn(g: Game) {
      const a = s.run!.actions[g.step]
      if (a?.type !== 'drop') return false
      const down: Game = {
        ...g,
        step: g.step + 1,
        actions: [...g.actions, a],
        chutes: [...g.chutes, a.lane],
        nudged: g.nudged + (a.nudge ? 1 : 0),
        tags: [...g.tags, ...(s.on?.lit ?? [])],
      }
      return !!next(down) && !spoilt(down, planOf(on)) && !want.every((id) => down.tags.includes(id))
    }
    /** Where the run that counts stands, and what is about to happen by itself. */
    function going(g: Game) {
      const ball = `Ball ${g.step + 1} of 4`
      const goes = ball + '. Your plan plays itself. Hold stops it.'
      if (s.beat) return goes
      if (s.run!.air) return !goesOn(g) ? ball + '.' : s.held ? ball + '. The next one waits for you.' : goes
      const why = spoilt(g, planOf(on))
      if (why) return `${ball} waits: ${why}.`
      // A ball without a line is the player's to throw, and the plan waits for that.
      if (!next(g) && plan(g)[g.step + 1])
        return ball + (needs(g) ? '. Your plan needs this chute.' : '. After it your plan plays itself.')
      const aim = s.on || s.hand ? '' : ' Tap a chute to aim it.'
      return ball + '.' + aim + (g.step ? '' : ' Once it drops, no new chalk comes in.')
    }
    /** The line of the plan that wants the chute Drop stands over, for a ball after this one. */
    const needs = (g: Game) => plan(g).find((l) => l && l.ball > g.step && l.lane === s.lane)
    const frame: Frame = {
      ...bare(on, rules),
      label: looking ? 'Looking round' : 'Today’s Vault',
      // The league hears of a ball as it leaves its chute, or another tab could throw it too.
      log(actions) {
        still(s)
        book(actions)
        if (signed()) void post.push().catch(console.error)
      },
      aim(g) {
        if (s.going) s.at = g.step
        if (looking || !s.going) return
        const now = s.aim?.ball === g.step
        // Asked again as the ball is let go. Where the player has set it, it stays, and there
        // is a nudge to be had. On a line of chalk it goes as that was thrown.
        if (now && s.hand) return
        const { lane, rail, line } = now ? s.aim! : aimFor(s, g)
        return { lane, rail, nudge: line?.nudge }
      },
      pointed: (g) => (s.pointed = g.step),
      marks(g, lane, rail) {
        s.game = g
        // The pins stay as they stood for the ball that ended it.
        if (g.phase === 'done') return { want, step: g.step - 1, lanes: [] }
        if (looking) return { want }
        const aim = s.aim?.ball === g.step ? s.aim : undefined
        // Whoever picks the very chute where a nudged line starts wants a ball of their own there.
        const own = s.pointed === g.step && !!aim?.line?.nudge
        s.hand = !!aim && (own || aim.lane !== lane || aim.rail !== rail)
        s.lane = lane
        // Pointed somewhere else by hand: the line is not being followed any more. Where
        // somebody has thrown just that, it is their chalk again.
        const l = next(g)
        if (s.hand && l) {
          still(s)
          draw(on, pencil(g, planOf(on), l))
        }
        const here = word({ ball: g.step, lane, rail, nudge: 0 })
        s.on = s.hand ? lines(on).find((k) => word(k) === here) : aim?.line
        s.drawn = chalked(lines(on))
        const aiming = s.going && !s.away && s.at === g.step
        const chosen = aiming ? s.on : planOf(on)[s.at]
        return {
          want,
          chalk: hung(on, g.seed, lines(on), s.at, chosen && word(chosen)),
          ...(aiming ? {} : { step: s.at, lanes: [] }),
        }
      },
      plate(g) {
        const done = g.phase === 'done'
        const read = !looking && !done
        // Whoever goes back for a vault may have thrown one of hers since. That one hangs under
        // their name, and what she said was said of all of them.
        const hers = read && works(on) ? lines(on).filter((l) => !l.id) : []
        const brought = nights.get(on)?.glass?.mabel?.lines.reduce((sum, n) => sum + n, 0)
        const all = hers.length === brought && hers.some((l) => l.ball === s.at)
        const say = done
          ? looking
            ? 'You have looked round.'
            : outcome(won(g)) + '.'
          : looking
            ? 'Looking round. Nothing counts.'
            : s.going
              ? going(g)
              : all
                ? page.lookedUp
                : 'Numbers: the balls that have lit it. ?: no chalk yet.'
        const cells = plate(g, read ? lines(on) : [], read ? planOf(on) : [])
        return page.lockPlate(rules, cells, read, say, chalkedFirst(lines(on)))
      },
      brief(g) {
        if (looking) {
          // What nobody has found is worth reading while there is a ball to find it with.
          // Where ball 1 is everybody's own, ball 3 is in both halves.
          const been = n.daily.seen.some((many, i) => many && (rules.own || halves(rules)[i] === run.from))
          const first = g.step === run.from && !been ? ' Nobody has seen them.' : ''
          return (
            page.tabs({ game: g, at: g.step, lit: lit(g), from: run.from }) +
            page.note(`You have ${half(run.from)}.${first || unfound(n.daily, g.tags)}`)
          )
        }
        const glass = { game: g, at: s.at, lines: lines(on), plan: plan(g), crew: crowd(on) }
        const now = s.at === g.step ? s.on : undefined
        queueMicrotask(room)
        const next = s.going ? undefined : nights.get(on)!.glass!.next
        const row = page.chips({ ...glass, on: now, works: works(on), next })
        return page.tabs({ ...glass, lit: lit(g) }) + row
      },
      riddle(g) {
        if (looking || s.going || s.away) return ''
        const mine = plan(g)
        const { sure } = nights.get(on)!.glass!.odds
        return page.riddle({ game: g, lines: lines(on), sure, plan: mine, ends: ends(g, mine) })
      },
      panel(g, lane, rail) {
        fresh(
          s,
          s.away ? 'away' : !s.going ? 'offer' : s.at !== g.step ? 'back' : [g.step, s.beat?.timer].join(),
        )
        if (s.away) return page.away(g.step)
        if (!s.going) {
          const glass = nights.get(on)!.glass!
          const mine = plan(g)
          return page.offer({
            // The league has worked it out for a glass without a plan.
            drop: pressed(g, lines(on), mine, mine.some(Boolean) ? undefined : glass.odds.now),
            plan: mine,
            ends: ends(g, mine),
            then: page.coming(glass, { old: on !== today(), demo }),
          })
        }
        if (s.at !== g.step) return page.back(g.step)
        const later = needs(g)
        const adds = (l: Chalk) => l.lit.some((id) => !g.tags.includes(id))
        // Whoever points a ball by hand hears of it while there is still time to point it elsewhere.
        const shuts = !looking && s.hand && !s.on && blocks(g, lines(on), plan(g), { lane, rail })
        return page.controls({
          game: g,
          rail,
          follow: s.on,
          beat: s.beat && { ms: s.beat.ms, gone: performance.now() - s.beat.from },
          needed: later?.ball ?? (shuts ? 'chalk' : undefined),
          ...(!looking && {
            own: s.hand
              ? 'hand'
              : s.own === g.step
                ? 'off'
                : !g.step && yours(g, lines(on))
                  ? 'yours'
                  : 'lot',
            helps: lines(on).some((l) => l.ball === g.step && mayFollow(g, l) && adds(l)),
          }),
        })
      },
      wait: (g) => (goesOn(g) ? page.hold(s.held, 'skip hold') : ''),
      struck(tags) {
        for (const id of tags)
          document.querySelector(`.lockplate .want[data-id="${id}"]`)?.classList.add('lit', 'now')
        clearTimeout(s.eyes)
        if (looking || !want.every((id) => tags.includes(id))) {
          // Pleased for a moment, and then the raccoon has its eyes on the ball again.
          s.eyes = setTimeout(() => house.react('watch'), 650)
          return
        }
        if (s.opening) return
        house.freeze()
        // Now, and not before. The door that swings next covers the whole page.
        house.react('jackpot')
        s.opening = opened({
          host: document.querySelector<HTMLElement>('.face')!,
          seed: n.daily.seed,
          ball: s.game!.step,
          want,
          reduced: house.reduced(),
        }).finally(house.thaw)
      },
      async landed(g) {
        clearTimeout(s.eyes)
        const { tags } = s.game!
        s.game = g
        book(g.actions, g)
        const handed = hand(s)
        house.react(g.tags.slice(tags.length).some((id) => want.includes(id)) ? 'tag' : 'idle')
        if (g.phase !== 'done') {
          // The end of a line is known, so watching it is all there is to do. Only where the
          // last ball has changed what the plan is good for, the next one waits. And what a ball
          // without chalk has lit is news, so there is time to read it and to press Hold.
          if (next(g) && !s.held && !spoilt(g, planOf(on))) burn(s, s.on ? 900 : 2000)
          s.held = false
          return
        }
        // The card that comes next is printed once, with the league's word on it if that is
        // quick. A shut lock is told quietly, once the ball has come to rest.
        await Promise.all([s.opening ?? beat(700), Promise.race([handed, beat(1500)])])
      },
      results(g) {
        s.game = g
        // What came in on another card is in the table of this one.
        if (!s.card) just = undefined
        const html = looking ? leaving(s) : ended(s)
        s.card = words(html)
        return html
      },
      on: {
        retry() {
          void hand(s)
          recard(s)
        },
        glass: () => void toGlass(on),
        // The run is kept, so closing the paper goes on with it.
        exit: () => void visit(on),
      },
    }
    const s: Seat = {
      day: on,
      frame,
      run,
      going: looking || run.actions.length > 0,
      // The player knows their own lines. It opens on what is new, or on the first line that
      // somebody else threw, and where nobody else has been on the first ball that is dark.
      at:
        scoop ??
        lines(on).find((l) => !l.you)?.ball ??
        Math.max(
          0,
          [0, 1, 2, 3].findIndex(
            (ball) => ball >= halves(rules)[0] && !lines(on).some((l) => l.ball === ball),
          ),
        ),
      says: () => going(s.game!),
      state: 'sending',
      ...(away && { away }),
    }
    still()
    seat = s
    // The page went while a ball was falling.
    const late = run.air && !away
    try {
      const actions = away ? run.actions.slice(0, -1) : run.actions
      const g = actions.reduce(advance, start(n.daily.seed, undefined, rules))
      // It had left the chute, so it counts.
      if (late) book(actions, g)
      house.play(frame, actions)
    } catch {
      // Kept under rules this page no longer has. The night is still there.
      seat = undefined
      keep({ runs: without(saved().runs ?? [], run) })
      return tell('That run could not be picked up. Start it again.')
    }
    address()
    if (late) tell('That ball had already left. It counts as it fell.')
    if (!away && run.actions.length) void hand(s)
  }
  /** The plan plays its next ball, unless somebody has touched anything since. */
  function fall(s: Seat) {
    s.beat = undefined
    if (s !== seat) return
    if (!document.hidden && !house.modal() && !house.shut()) {
      // This one is nobody's stray tap.
      guard(false)
      house.drop()
    }
    // It waits for the button now, and the button should not say otherwise.
    else house.redraw()
  }
  /** What hangs on the glass of a vault that is done with. */
  const thrown = (on: string) => nights.get(on)?.openings?.lines ?? lines(on)
  /** Picks out what the player who is being looked at there threw on the ball in view. */
  function spot(s: Seat) {
    const l = shotOf(thrown(s.day), s.at, s.who ?? 0)
    s.pick = l && word(l)
    s.before = undefined
  }
  /** The glass of a vault that is done with, to look at. Whoever has opened it sees what it
   * was cracked with, and a name on every shot. Whoever has not keeps the chalk. It opens on
   * the friend that the news is about. */
  function gaze(on: string, who = 0) {
    const why = house.shut()
    if (why) return tell(why)
    const { daily } = known(on)!
    // How it was opened comes with the league's next word, and that may be now.
    const shown = () => nights.get(on)!.openings
    const all = () => thrown(on).map((l) => led(l, s.who ?? 0))
    const friend = () => shown()?.runs.find((r) => r.id === s.who && !r.you)
    /** The first of their balls from this one on that went down this player's line. */
    const mine = (from: number) => {
      const r = nights.get(on)!.table?.rows.find((r) => r.id === s.who)
      return r && 'by' in r ? r.by.indexOf(me(), from) : -1
    }
    const want = wanted({ twist: daily.rules })
    const { ball } = daily.paid ?? daily.crack!
    /** What is lit on it: the whole picture, or where a friend's vault held what their four
     * balls lit of it. */
    const lit = () => {
      const f = friend()
      if (!f || f.ball) return shown() ? want : []
      const theirs = [0, 1, 2, 3].flatMap((ball) => shotOf(thrown(on), ball, f.id)?.lit ?? [])
      return want.filter((id) => theirs.includes(id))
    }
    const frame: Frame = {
      ...bare(on, daily.rules),
      label: 'Today’s Vault',
      marks(g) {
        s.game = g
        s.drawn = chalked(thrown(on))
        return {
          want,
          tags: s.before ?? lit(),
          chalk: hung(on, g.seed, all(), s.at, s.pick),
          step: s.at,
          lanes: [],
        }
      },
      plate() {
        const f = friend()
        const how = !f ? 'How it was opened' : f.ball ? `How ${named(f)} opened it` : `What ${named(f)} threw`
        return page.lockPlate(
          daily.rules,
          page.bare(daily.rules, lit()),
          false,
          shown() ? how + ', ball by ball.' + (f && !f.ball ? ' The vault held.' : '') : outcome(ball) + '.',
          chalkedFirst(all()),
        )
      },
      brief(g) {
        queueMicrotask(room)
        const glass = { game: g, at: s.at, lines: all(), crew: crowd(on) }
        return (
          page.tabs({ ...glass, lit: [], back: true }) +
          page.chips({ ...glass, plan: [], works: works(on), back: { pick: s.pick, opened: !!shown() } })
        )
      },
      panel: () =>
        page.lookBack({
          runs: shown()?.runs,
          shot: all().find((l) => l.ball === s.at && word(l) === s.pick),
          yours: mine(s.at) === s.at && !shotOf(thrown(on), s.at, me()),
          opened: !!ball,
          old: on !== today(),
          own: daily.rules.own,
        }),
      results: () => '',
      on: { exit: () => void visit(on) },
    }
    const s: Seat = { day: on, frame, who, going: false, at: 0, state: 'in' }
    // It opens on the last ball that did something, which is the one worth seeing. Where a
    // friend's vault held that is the one that went down this player's line, if there is one.
    const f = friend()
    s.at = Math.max(0, f ? (f.ball ? f.ball - 1 : mine(0)) : ball - 1)
    spot(s)
    still()
    seat = s
    house.play(frame)
    bring()
    address()
    if (f) void rerun(s)
  }
  /** The ball in the news runs down its line once more: the same throw, the same fall, and
   * what it lit is lit by it again. */
  async function rerun(s: Seat) {
    const theirs = (ball: number) => shotOf(thrown(s.day), ball, s.who!)
    const l = theirs(s.at)
    const { pick } = s
    if (!l || house.reduced()) return
    s.before = [0, 1, 2, 3].slice(0, s.at).flatMap((ball) => theirs(ball)?.lit ?? [])
    reprint()
    await beat(700)
    if (s === seat && s.pick === pick && !house.modal() && !house.shut() && !document.hidden)
      await house.rerun(shoot(nights.get(s.day)!.daily.seed, l.ball, l.lane, l.rail, l.nudge))
    s.before = undefined
    if (s === seat && !house.shut()) reprint()
  }
  /** The card after a look: two lines of chalk, and whose they are. */
  function leaving(s: Seat) {
    const g = s.game!
    const run = s.run!
    const { daily } = nights.get(s.day)!
    const code = invitation()
    const thrown = g.actions.flatMap((a, i) => {
      if (a.type !== 'drop') return []
      const { lane, rail, nudge = 0 } = a
      const ball = run.from + i
      const { hits } = shoot(g.seed, ball, lane, rail, nudge)
      return [{ ball, lane, rail, nudge, lit: wanted(g).filter((id) => hits.includes(id)) }]
    })
    // Once the league has the look it says what nobody had found. Before that a
    // friend may have been quicker, so only somebody without a name is told now.
    const missing = signed() ? [] : (daily.job?.missing ?? [])
    const taken = s.state === 'in' || s.state === 'other'
    const tonight = signed() && s.day === today()
    const wants = taken ? chat(s.day, true) : ''
    return page.leavePanel({
      day: s.day,
      daily,
      thrown,
      found: daily.found ?? missing.filter((id) => thrown.some((l) => l.lit.includes(id))),
      name: signed() ? identity()!.name : (penName() ?? draft),
      signed: signed(),
      settled: settled(),
      crew: signed() ? crew : daily.crew,
      house: !!demo && code === demo.crew.code,
      late: run.late && daily.over,
      state: s.state === 'other' ? 'in' : s.state,
      problem,
      line: wants,
      copied: wants === copied,
      invite: tonight && taken && !joined(nights.get(s.day)?.table) ? invite() : '',
      solo: tonight && taken && !crew,
      host,
    })
  }
  /** The card a run ends on. The result is the page's own until the league has it. */
  function ended(s: Seat) {
    const run = s.run!
    // Everybody's result is in the column under it, so none of it is news. Last night was
    // told before the run.
    if (nights.get(s.day)?.daily.crack && s.day === today()) caught()
    // A second go that held is nobody's to keep. This card is all there is of it.
    const again =
      run.again && !run.ball ? { ...came(nights.get(s.day)!, run), actions: run.actions } : undefined
    const p = print(s.day)
    const unsent = p.unsent.filter((day) => day !== s.day)
    return page.clipping({ ...p, news: [], eve: undefined, unsent }, { state: s.state, problem, again })
  }
  function leave() {
    still()
    seat = undefined
    house.home()
    address()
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
    const at = nights.has(on) ? stepOf(on) : 'look'
    const count = unread.length + (eve?.read ? 0 : (eve?.friends ?? 0))
    ticket.innerHTML = `<small>Today’s vault</small><b>${orderOf(on)}</b>${count ? `<i>${count} new</i>` : ''}`
    ticket.classList.toggle('done', at === 'done' && !count)
    ticket.setAttribute('aria-label', `Today’s vault: ${orderOf(on)}${count ? `, ${count} new` : ''}`)
  }
  const base = () => location.href.split('#')[0]
  /** The same to send to somebody. Whatever else came with this player's own link stays here. */
  const home = () => location.origin + location.pathname
  /** The address says which game this is for as long as it is this one, so a refresh
   * comes back to it. A challenge or an invitation that waits there is left alone. */
  function address() {
    const here = !!seat || house.modal() === 'paper'
    if (here === addressed(location.hash) || (here && location.hash)) return
    history.replaceState(null, '', base() + (here ? '#today' : ''))
  }
  /** Whether anybody is in the crew besides the player. */
  const joined = (table?: Table) => !!table?.rows.some((r) => !r.you && !r.gone)
  /** Whether somebody in the crew has their go still to come. */
  const waiting = (table?: Table) =>
    !!table && (table.sealed || table.rows.some((r) => !r.you && !r.gone && r.ball === null && !r.late))
  /** What to ask of the crew after a look tonight, if there is anybody in it to ask. */
  function chat(on: string, fresh = false) {
    const n = known(on)
    if (!signed() || !crew || on !== today() || !joined(n?.table)) return ''
    return plea(n!, { me: identity()!, crew: crew.name, fresh, url: home() + '#today' })
  }
  /** What to send a friend who is to have a seat in the crew. */
  function invite(): string {
    const n = nights.get(today())
    if (!crew || !n) return ''
    return bid(crew.name, n.daily, n.spare) + ' ' + home() + '#today/' + crew.code
  }
  function print(on: string): page.Paper {
    const { daily, glass, openings, table } = known(on)!
    told = notice
    const run = running(on)
    // Which two balls somebody has is settled when they begin. A stranger's league says every
    // time which it would give out now.
    const from = run?.from ?? daily.from
    const old = on !== today()
    const mine = own()
    const left = undone(on)
    const result = daily.paid ?? daily.crack
    const at = stepOf(on)
    const says =
      at === 'glass'
        ? chat(on)
        : line({
            day: on,
            ball: result?.ball ?? 0,
            sure: result?.sure,
            late: !!daily.paid || !!daily.crack?.late,
            // A friend has one line on each ball, so a name is most of the recipe. It waits until
            // nobody in the crew has their go before them.
            thanks: waiting(table) || !result ? '' : thanks(result.by, me(), table?.rows ?? daily.looks),
            crew: crew?.name,
            url: home() + '#today',
          })
    return {
      step: at,
      daily: { ...daily, from },
      glass,
      plan: glass ? ends(start(daily.seed, undefined, daily.rules), planOf(on)) : undefined,
      openings,
      table,
      week,
      crew,
      me: me(),
      news: old ? [] : printed,
      about,
      just: old ? undefined : just,
      eve: old || !eve?.lines.length ? undefined : eve,
      was: old ? undefined : was,
      ball: Math.min(4, (run?.actions.length ?? 0) + 1),
      old,
      left: left && { day: left.day, nameless: over(left) },
      unsent: mine.flatMap((r) => (over(r) && r.who && (r.day !== on || r.kind === 'crack') ? [r.day] : [])),
      over: !!seat && seat.game?.phase !== 'done',
      now: now(),
      midnight: midnight(new Date(now())),
      demo,
      notice: down ? 'The league does not answer. This is the last it told us.' : notice,
      host: old ? undefined : host,
      line: says,
      copied: says === copied,
      invite: invite(),
      alone: !joined(nights.get(today())?.table),
      quitting,
      quit,
    }
  }
  let drawn = ''
  /** What a page says. Every second changes a countdown, and that alone is no reason to print. */
  const words = (html: string) => html.replace(/(<time[^>]*>)[^<]*/g, '$1')
  /** Prints over a page, and `again` without losing the reader's place on it. */
  function swap(print: () => void, again: boolean) {
    const box = document.querySelector('dialog')!
    const held = again ? (document.activeElement as HTMLElement | null)?.dataset.cmd : undefined
    const place = again ? box.scrollTop : 0
    const drawers = () => [...box.querySelectorAll('details')]
    const name = (d: Element) => d.querySelector('summary')?.textContent
    const opened = new Map(again ? drawers().map((d) => [name(d), d.open]) : [])
    // What is printed alike every time. The first of it in view stays where it is, whatever
    // has been put in over it.
    const marks = () =>
      [...box.querySelectorAll('.verdict, caption, .finis b, h3, summary')].map((el) => ({
        text: el.textContent,
        top: el.getBoundingClientRect().top,
      }))
    const mark = place ? marks().find((m) => m.top > box.getBoundingClientRect().top) : undefined
    // A stamp comes down once, chalk is drawn once, and news slides in once.
    const moving = () => [...box.querySelectorAll('.verdict, .slate, .just')]
    const there = again ? moving().map((el) => el.textContent) : []
    print()
    for (const el of moving()) el.classList.toggle('dry', there.includes(el.textContent))
    for (const d of drawers()) d.open = opened.get(name(d)) ?? d.open
    const to = (held && box.querySelector<HTMLElement>(`[data-cmd="${held}"]`)) || box.querySelector('.main')
    ;(to as HTMLElement | null)?.focus({ preventScroll: true })
    box.scrollTop = place
    const same = mark && marks().find((m) => m.text === mark.text)
    if (same) box.scrollTop += same.top - mark.top
  }
  function show(html: string, again: boolean) {
    const text = words(html)
    if (again && drawn === text) return
    drawn = text
    // With a run on the table the space bar drops the ball. It would open the
    // paper again if closing it led back to the button that did.
    if (seat && !again) (document.activeElement as HTMLElement | null)?.blur()
    swap(() => house.pop(html, 'paper'), again)
    address()
  }
  /** The card a run ended on, once there is something else to say on it. */
  function recard(s: Seat) {
    if (s !== seat || house.modal() !== 'results') return
    const { card } = s
    if (words(s.frame.results(s.game!)) !== card) swap(house.redraw, true)
  }
  /** The front page, or the clipping once the night is done. */
  function paper(again = false) {
    const on = day()
    if (!nights.has(on)) {
      const why = 'The league did not answer. Check that its server is running.'
      return show(page.wirePanel(on, why, 'today:front'), again)
    }
    if (on === today()) {
      printed = [...new Set([...printed, ...unread])]
      about = visitor || about
      if (eve && !document.hidden) eve.read = true
      caught()
    }
    const p = print(on)
    show(p.step === 'done' ? page.clipping(p) : page.frontPage(p), again)
    paint()
  }
  /** Opens the paper, with what has happened since it was last read. */
  async function visit(on = today()) {
    issue = on === today() ? '' : on
    copied = ''
    const card = house.modal()
    if (seat?.beat) {
      still()
      house.redraw()
    }
    if (house.modal() !== 'paper') {
      printed = []
      about = 0
      just = undefined
      quitting = false
      quit = ''
      if (eve?.read) eve = undefined
      was = kept.seen?.day === on ? kept.seen.odds : undefined
      if (notice === told) notice = ''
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
    if (['', 'paper', card].includes(house.modal())) paper()
  }
  /** A vault that held can be gone back for once its night is over. */
  function heldOver(on: string) {
    const d = known(on)?.daily
    return on !== today() && d?.crack?.ball === 0 && !d.paid
  }
  /** The glass of a night: before its first ball, or once it is over. `who` is the friend
   * whose run is what somebody wants to see on it. */
  async function toGlass(on: string, who = 0) {
    const had = nights.get(on)
    // A page that has been open since an earlier night knows it only as it was then.
    if (!had?.glass || (who && !had.openings?.runs.some((r) => r.id === who))) await refresh(on)
    const n = known(on)
    if (!n?.glass) return void visit(on)
    if (on === today()) {
      // Mabel rings as the look ends, so her chalk hangs there already. She is heard once.
      if (n.glass.mabel && !(kept.seen?.day === on && kept.seen.mabel)) sound('phone')
      caught()
    } else scoop = undefined
    const { stage, seed, from } = n.daily
    const again = heldOver(on)
    if (stage === 'done' && !again) gaze(on, who)
    else
      sit(
        running(on) ?? {
          who: key(),
          day: on,
          seed,
          kind: 'crack',
          from,
          actions: [],
          ...lateOn(on),
          ...(again && { again }),
        },
      )
    scoop = undefined
  }
  /** Looking round. The league settles which half it is as the look begins. */
  async function begin(on: string) {
    // It may have begun in another tab.
    kept = saved()
    const had = running(on)
    if (had) return sit(had)
    const n = nights.get(on)!
    let { from } = n.daily
    let actions: Action[] = []
    if (signed()) {
      const got = await mine('play', { day: on, kind: 'look', actions: [], ...lateOn(on) })
      from = got.from
      actions = got.playing ?? []
    } else {
      // Nobody signs for two looks at once: the league would hand out the halves of the second
      // one anew. The paper has said that an older one lasts until now.
      keep({ runs: (saved().runs ?? []).filter((r) => r.who) })
    }
    n.daily = { ...n.daily, from }
    // The league does not see a stranger's balls. It has to hear which they were, unless
    // they could only be balls 1 and 2.
    const thrown = !signed() && !!from && { thrown: true as const }
    sit({ who: key(), day: on, seed: n.daily.seed, kind: 'look', from, ...thrown, actions, ...lateOn(on) })
  }

  // ---- Signing on ---------------------------------------------------------------
  function settleIn(at: Crew) {
    crew = at
    crews = [...crews.filter((c) => c.code !== at.code), at]
    keep({ crew: at.code })
  }
  async function join(code: string) {
    settleIn(await mine('join', { code }))
    keep({ invite: undefined })
    host = undefined
  }
  async function sign(how: string) {
    try {
      if (!signed()) {
        const old = identity()
        if (old) localStorage.setItem('pb-league-' + old.id, JSON.stringify(old))
        await enroll(penName() ?? draft)
        stranger = false
        crew = undefined
        // What was thrown without a name is theirs from now on, and only theirs if its night
        // is over.
        const named = (r: Run): Run =>
          r.who ? r : { ...r, who: key(), ...(nights.get(r.day)?.daily.over && { late: true }) }
        keep({ runs: (saved().runs ?? []).map(named) })
        if (seat?.run) seat.run = named(seat.run)
      }
      const code = invitation()
      if (how === 'crew' && code) await join(code)
      sound('chalk')
    } catch (error) {
      return complain(error)
    }
    const s = seat
    if (!s?.run) return
    await hand(s)
    if (s !== seat || s.state !== 'in') return
    // The card has something to send to friends, or a crew to start. Stand-ins read no
    // chat, so with them it is one tap from a name to the glass.
    if (!demo || crew?.code !== demo.crew.code) return
    const { found = [], rules } = nights.get(s.day)!.daily
    await toGlass(s.day)
    if (found.length) house.toast(page.foundIt(found, rules))
  }

  let asking = false
  async function go(id: string) {
    const [cmd, arg = ''] = id.split(/:(.*)/)
    const on = day()
    const s = seat
    const g = s?.game
    // On the glass a tap answers at once.
    switch (cmd) {
      case 'ball':
        if (!s || !g) return
        still()
        s.at = Number(arg)
        spot(s)
        return reprint()
      case 'chalk': {
        if (!s || !g) return
        still()
        if (!s.run) {
          s.pick = s.pick === arg ? undefined : arg
          s.before = undefined
          // The other balls show the same player's shots from now on.
          const l = thrown(s.day).find((l) => word(l) === s.pick)
          if (!l || !shotOf([l], l.ball, s.who ?? 0)) s.who = l?.id
          return reprint()
        }
        const l = lines(s.day).find((l) => word(l) === arg)
        if (!l || !mayFollow(g, l)) return reprint()
        const old = live(g, planOf(s.day))
        const plan = pencil(g, planOf(s.day), l)
        draw(s.day, plan)
        sound('peg')
        const gone = old.filter((k) => k && k.ball !== l.ball && !plan[k.ball])
        if (gone.length) house.toast(page.rubbedOut(l, gone as Chalk[]))
        // In the run, a name that is rubbed out on the ball that is next is one the player
        // will not have. Drop goes where nobody has been.
        if (s.going && l.ball === g.step) {
          s.own = plan[l.ball] ? undefined : l.ball
          s.hand = false
        }
        return reprint()
      }
      case 'hold':
        if (!s) return
        // While a ball falls it is about the next one, and can be taken back.
        if (s.run?.air) {
          s.held = !s.held
          document.querySelector('.wait .hold')?.setAttribute('aria-pressed', String(s.held))
          document.querySelector('.lockplate p > span')!.textContent = s.says!()
          return
        }
        still()
        reprint()
        return house.calm()
      case 'reroll':
        draft = another(R)
        document.querySelector('.signed b')!.textContent = draft
        return
    }
    if (asking) return
    asking = true
    try {
      switch (cmd) {
        case 'open':
          arrive()
          if (!open) await boot(true)
          else if (house.shut()) house.toast(house.shut())
          else await visit()
          break
        case 'front':
          // A back issue with nothing left to throw lets go of the table. Its card would come
          // up again each time the paper is closed.
          if (s && s.day !== today() && (!s.run || g?.phase === 'done')) leave()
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
          const run = cmd === 'finish' ? undone(on) : running(on)
          if (run && s?.day === run.day && s.run?.kind === run.kind) house.close()
          else if (run) {
            if (!nights.has(run.day)) await refresh(run.day)
            if (nights.has(run.day)) sit(run)
          }
          break
        }
        case 'here':
          // The other tab may be long gone. The ball had left, so it counts.
          aloft = ''
          if (s?.run) sit(find(own(), s.run) ?? s.run)
          break
        case 'glass': {
          // The card of a run is about that run's night, whatever the date is by now.
          const on = (house.modal() === 'results' && s?.day) || day()
          // A glass that was only there to look at is not the one to go back for it with, and
          // a friend's run is seen on another one than the player's own.
          const there = !arg && s?.day === on && (s.run ? s.run.kind !== 'look' : !heldOver(on))
          if (!there || g?.phase === 'done') await toGlass(on, Number(arg))
          else {
            house.close()
            if (scoop !== undefined && !s!.going) {
              s!.at = scoop
              reprint()
            }
            scoop = undefined
          }
          break
        }
        case 'eve':
          if (eve) await toGlass(eve.day, eve.who)
          break
        case 'crack': {
          if (!s?.run || s.going) break
          // Whatever another tab has thrown is thrown.
          const { run } = s
          const { day, kind, late } = run
          const got = await mine('play', { day, kind, actions: [], ...(late && { late }) })
          if (s !== seat) break
          if (got.playing?.length) return sit({ ...run, actions: got.playing })
          s.going = true
          s.at = 0
          sound('lock')
          // Long enough to read that it goes by itself, and to stop it.
          if (live(s.game!, planOf(s.day))[0]) burn(s, 2000)
          reprint()
          house.calm()
          // Whatever came in while the chalk was being read is on the glass for ball 1.
          void poll(day)
          break
        }
        case 'later': {
          const on = s?.day
          leave()
          await visit(on)
          break
        }
        case 'home':
          house.close()
          goHome()
          break
        case 'odds':
          if (g) house.pop(page.measuredPanel(s.day, yours(g, lines(s.day))), 'odds')
          break
        case 'sign':
          await sign(arg)
          break
        case 'copy':
          copied = (await copy(cmd, '#line', page.copied)) || copied
          break
        case 'invite':
          await copy(cmd, '#invitation', 'Copied. Send it to a friend.')
          break
        case 'join':
          await join(kept.invite!)
          if (house.modal() !== 'results') await visit()
          else {
            await refresh(on)
            recard(s!)
          }
          break
        case 'found':
          settleIn(await mine('crew', { name: gang(R) }))
          quit = ''
          await refresh(on)
          // The invitation is what somebody starts a crew for. It comes where they are.
          if (house.modal() === 'results') recard(s!)
          else paper(true)
          reveal('.paste:has(#invitation)')
          break
        case 'quit':
          quitting = !arg
          if (arg === 'yes') {
            await mine('leave', { crew: crew!.code })
            quit = crew!.name
            crew = undefined
            keep({ crew: undefined })
            // Nothing of theirs is news from now on.
            printed = []
            just = eve = undefined
            await refresh(on)
          }
          paper(true)
          reveal('.rest :is(.leave, .left)')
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
      const counted = error instanceof Fault && error.code === 'counted'
      if (counted && seat?.run && cmd === 'crack') await moved(seat)
      else if (counted && cmd === 'look') {
        await refresh(on)
        notice = 'This look was done in another tab or browser.'
        paper()
      } else complain(error)
    } finally {
      asking = false
    }
  }
  /** Prints the glass again, with the row of chips where the thumb left it. The chalk or
   * the plan may be another one now, so Drop is set anew unless the player has set it. */
  function reprint() {
    const row = () => document.querySelector('.chips')
    const { scrollLeft: left = 0, scrollTop: top = 0 } = row() ?? {}
    const s = seat
    const ball = s?.at
    if (s?.going && s.run?.kind === 'crack' && !s.hand && s.game?.phase === 'setup') {
      const { lane, rail } = aimFor(s)
      house.point(lane, rail)
    } else house.redraw()
    if (row() && ball === seat?.at) Object.assign(row()!, { scrollLeft: left, scrollTop: top })
    else bring()
  }
  /** There may be more names than there is room for: on a phone the row is longer than the
   * screen, and in a low window there are more rows than fit over the buttons. The name that
   * Drop goes by is in view. */
  function room(resized = false) {
    const row = document.querySelector('.chips')
    if (!row) return
    const { scrollTop } = row
    // The fade takes room itself, so it is off while the names are measured. Nobody sees that.
    row.classList.remove('more')
    row.classList.toggle('more', row.scrollHeight > row.clientHeight + 1)
    row.scrollTop = scrollTop
    // The one long row of a phone stays where the thumb has slid it.
    if (!resized || row.scrollWidth <= row.clientWidth)
      row.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  addEventListener('resize', () => room(true))
  /** The shot that is picked out may hang further along than the screen is wide. */
  function bring() {
    const row = document.querySelector('.chips')
    const chip = row?.querySelector('[aria-pressed="true"]')
    if (chip) row!.scrollLeft += chip.getBoundingClientRect().left - row!.getBoundingClientRect().left - 8
  }
  /** What a tap has just brought up is in view and under the keyboard, and the page moves
   * no further than that. */
  function reveal(what: string) {
    const el = document.querySelector(what)
    el?.querySelector('button')?.focus({ preventScroll: true })
    el?.scrollIntoView({ block: 'nearest' })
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
        return ''
      }
    }
    document.querySelector(`[data-cmd="today:${cmd}"]`)!.textContent = done
    return line.textContent!
  }

  // ---- Coming and going ------------------------------------------------------------
  async function hello() {
    const said = await ask('hello', {})
    demo = said.demo
    ahead = demo ? demo.now - Date.now() : 0
    dated = today()
  }
  /** Takes the crew's code out of a link. The rest of the address stays for as long as
   * the player does. */
  function arrive() {
    const code = link.exec(location.hash)?.[1]
    if (!code) return
    keep({ invite: code.toUpperCase() })
    history.replaceState(null, '', base() + '#today')
  }
  /** Finds out whether there is a league here at all. Without one this module leaves
   * no trace. `linked` is somebody who came for today's vault, and `came` somebody who
   * has never been anywhere else. */
  async function boot(linked: boolean, came = linked) {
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
    // Nobody hands in a run of last week, and the league would not take it.
    const old = (r: Run) => nth(today()) - nth(r.day) > 8
    if (kept.runs?.some(old)) keep({ runs: kept.runs.filter((r) => !old(r)) })
    await refresh()
    // Whatever another night still owes the league goes out now.
    if (post.waiting()) void catchUp()
    // A run waits as it was, and only whoever comes for it finds it on the table. There may be
    // a heist with chips on it there by now, and the next press of Drop is meant for that.
    // One of another night is offered in the paper instead.
    const run = came ? running(today()) : undefined
    if (run && nights.has(run.day) && !house.shut() && !house.modal()) sit(run)
    else if (came && !house.shut() && !house.modal()) await visit()
    clearInterval(ticker)
    ticker = setInterval(tick, 1000)
    return true
  }
  /** Sends what the league has not heard of yet, and reads what came of it. */
  async function catchUp() {
    tried = Date.now()
    const days = [...new Set(own().map((r) => r.day))]
    const fault = await post.push().catch(() => undefined)
    if (fault) return
    for (const on of days) if (nights.has(on)) await refresh(on)
    if (house.modal() === 'paper') paper(true)
  }
  let ticker: ReturnType<typeof setInterval> | undefined
  /** On a glass that can still change, with nothing over it. From its first ball on a
   * run keeps the chalk it was begun with, and nobody is told of any other. */
  const reading = () =>
    seat?.day === today() &&
    seat.run?.kind !== 'look' &&
    !seat.run?.actions.length &&
    seat.game?.phase === 'setup' &&
    !house.modal() &&
    !house.shut()
  /** Today's run is over and the league has it. Friends' results go on its card. */
  const ending = () =>
    seat?.day === today() &&
    seat.run?.kind === 'crack' &&
    ['in', 'other'].includes(seat.state) &&
    house.modal() === 'results'
  /** The ticket is in sight, and there are friends who could be news on it. */
  const hanging = () => signed() && !!crew && !house.modal() && !!ticket.getClientRects().length
  /** `soon` is somebody who has just turned to the page again, and wants to know now. */
  function tick(soon = false) {
    for (const el of document.querySelectorAll<HTMLElement>('time[data-until]'))
      el.textContent = clock(Number(el.dataset.until) - now())
    address()
    // What another tab did while a ball was in the air here.
    follow()
    if (dated !== today()) {
      // Midnight. A run or a card on the table keeps its own night, and the card says what
      // is true of it from now on. The paper turns.
      dated = today()
      unread = []
      scoop = undefined
      // Whatever the paper had printed, or meant to compare with, was about last night's lock.
      printed = []
      about = visitor = 0
      just = was = undefined
      if (house.modal() === 'paper' && !issue) return void visit()
      paint()
      if (seat && !house.modal() && !house.shut()) reprint()
      else if (seat) recard(seat)
      return
    }
    // New chalk is on the glass as soon as it is known, whoever asked for it.
    if (seat?.drawn !== undefined && !house.shut() && seat.game?.phase === 'setup') {
      const n = nights.get(seat.day)
      const all = seat.run ? lines(seat.day) : (n?.openings?.lines ?? n?.glass?.lines ?? [])
      if (seat.drawn !== chalked(all)) reprint()
    }
    // The league is asked for news while somebody is reading: once a minute, or a little
    // faster right before ball 1, which ends it, and in a demo, where a day takes minutes.
    if (document.hidden || asking || post.busy() || house.shut()) return
    if (signed() && post.waiting() && Date.now() - tried > 10000)
      return void (seat?.run && find(own(), seat.run) ? hand(seat) : catchUp())
    const paperOpen = house.modal() === 'paper'
    if (!paperOpen && !reading() && !ending()) {
      // Now and then for the ticket, where nothing else would tell of a friend.
      if (hanging() && now() - asked > (soon ? 5 : demo ? 30 : 300) * 1000) void refresh(today())
      return
    }
    const on = paperOpen ? day() : seat!.day
    const quick = !!demo || (reading() && seat!.going)
    if (now() - asked > (soon ? 5 : quick ? 8 : 60) * 1000) void poll(on)
  }
  async function poll(on: string) {
    const kind = house.modal()
    await refresh(on)
    // A card somebody opened meanwhile is never swept away for news.
    if (asking || house.modal() !== kind) return
    // Once a night is done its card is there to be read, and news must not push it about.
    if ((ending() || (kind === 'paper' && !issue)) && unread.length && nights.get(on)!.daily.crack) {
      just = { lines: [...(just?.lines ?? []), ...unread], who: visitor }
      caught()
      sound('chalk')
    }
    if (ending()) return recard(seat!)
    if (kind === 'paper') return day() === on ? paper(true) : undefined
    if (kind === 'results') return seat && recard(seat)
    if (!reading() || !unread.length) return
    const latest = unread.at(-1)!
    sound('chalk')
    // Its first sentence. The hour that may follow it begins with a digit.
    house.toast(latest.replace(/\. \D.*$/, '.'))
    scoop = undefined
    caught()
    reprint()
  }
  /** The run on this table may have gone on in another tab. This one catches up with it. */
  function follow() {
    const run = seat?.run && find(own(), seat.run)
    if (run && further(run, seat!.run!) && !house.shut()) sit(run)
  }
  /** The tabs have one plan between them. The table points where it says now, or Drop would
   * give a ball of the player's own the nudge of a line from the other tab. */
  function replan() {
    const g = seat?.game
    if (!seat?.run || seat.run.kind === 'look' || g?.phase !== 'setup' || house.shut()) return
    still()
    // A line for this very ball comes before whatever was set here by hand.
    if (live(g, planOf(seat.day))[g.step]) seat.hand = false
    reprint()
  }
  document.addEventListener('visibilitychange', () => {
    if (!open || document.hidden) return
    // What was printed while nobody looked is read now. What is new since is asked for at once.
    // After a night away the paper has to turn first, and nothing is known of the new day yet.
    if (dated === today()) {
      if (house.modal() === 'paper') paper(true)
      else if (ending()) recard(seat!)
    }
    tick(true)
  })
  addEventListener('storage', (e) => {
    if (e.key !== store || refused) return
    const plan = JSON.stringify(kept.plan)
    kept = saved()
    const up = own().find((r) => r.air)
    aloft = up ? lastBall(up) : ''
    const run = seat?.run
    // It is over there, and handed in.
    if (run?.actions.length && !find(own(), run) && !house.shut() && seat!.game?.phase !== 'done')
      return void moved(seat!)
    follow()
    if (JSON.stringify(kept.plan) !== plan) replan()
    paint()
  })
  return {
    boot,
    go: (id: string) => void go(id),
    /** The calendar day here. In a demo it may be days ahead of the device's. */
    day: today,
    /** What the table holds now. An ordinary heist, the Lab or a party may have
     * taken it, and an interrupted run waits for its player as it was. */
    table(frame?: Frame) {
      if (frame === seat?.frame) return
      still()
      seat = undefined
    },
    /** A run is waiting to be picked up, if the league answers. */
    waiting: () => !!kept.runs?.length,
    /** Somebody who has signed on here before. */
    known: () => !!identity(),
  }
}
