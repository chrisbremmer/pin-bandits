// Today's job: one vault a day for a crew, in three steps. This keeps what the
// league last said, decides which page to print, and plays the runs through a
// frame, so no chip, item or record of the ordinary game is ever touched.
// server/league.mjs explains the three steps and what cannot be prevented: the
// day's seed is in this page's memory, so a determined player can work out the
// board before the blind run. It is a crew game with nothing to win.
import './today.css'
import type { Cabinet, Frame } from '../frame'
import { setupDrops, twistById } from '../games/twist'
import {
  ask,
  enroll,
  Fault,
  identity,
  mine,
  remember,
  today as dayOf,
  type Crew,
  type Daily,
  type Demo,
  type Intel,
  type Shot,
  type Table,
  type Week,
} from '../league'
import type { Action, Game, Twist } from '../rules'
import { site, venues } from '../tricks'
import {
  alias,
  block,
  clock,
  cracked,
  gang,
  look,
  midnight,
  news,
  orders,
  step,
  strip as marks,
  type Seen,
} from './day'
import { chart, credits, doors, word, type Door, type Known, type Plan } from './intel'
import * as page from './panels'

/** What the cabinet lends this module besides the table. */
export interface House extends Cabinet {
  pop(html: string, kind: string, closable?: boolean): void
  /** The kind of dialog on screen, or nothing. */
  modal(): string
  close(): void
  toast(text: string): void
  /** Why no heist can start just now, or nothing. */
  shut(): string
  /** Point the next drop. */
  point(lane: number, rail: number): void
  /** Print the results of the finished heist again. */
  redraw(): void
  /** The first steps of the game, for somebody who has never played, or nothing. */
  primer(): string
}
type Kind = 'blind' | 'inside' | 'practice'
/** What this browser remembers of the day besides who the player is. */
interface Kept {
  crew?: string
  /** An interrupted run. Reloading never buys a second try at a drop. */
  run?: { day: string; kind: Kind; actions: Action[] }
  /** How many shots were on the map when it was last opened. */
  read?: { day: string; shots: number }
  seen?: Seen
  /** The league draws a lookout's shot again once a crewmate has shown it, so
   * the first report of the day is the one kept. */
  report?: { day: string; crew: string; shots: Shot[] }
  /** Pinned shots, by name. */
  plan?: { day: string; words: string[] }
}
const store = 'pb-today'
const R = (size: number) => Math.floor(Math.random() * size)

export function createToday(house: House, ticket: HTMLElement) {
  let kept: Kept = {}
  try {
    kept = JSON.parse(localStorage.getItem(store) ?? '{}') ?? {}
  } catch {
    /* Damaged or refused storage starts the day afresh. */
  }
  function keep(change: Partial<Kept>) {
    kept = { ...kept, ...change }
    try {
      localStorage.setItem(store, JSON.stringify(kept))
    } catch {
      /* private mode */
    }
  }

  /** Set once the league has answered. Until then nothing of this is on screen. */
  let open = false
  let demo: Demo | undefined
  let ahead = 0
  const now = () => Date.now() + ahead
  const today = () => dayOf(new Date(now()))
  let crew: Crew | undefined
  let daily: Daily | undefined
  let table: Table | undefined
  let intel: Intel | undefined
  let week: Week | undefined
  let down = false
  let problem = ''
  let draft = alias(R)
  /** What was new when the player came back. It stays up while they look at it. */
  let fresh: string[] = []
  let told = false
  let tab = 0
  let on: Known | undefined
  /** The heist this module has on the table. */
  let playing: { kind: Kind; game?: Game } | undefined
  let current: Frame | undefined
  let result: page.Result | undefined
  let wanted: Kind = 'blind'

  const twist = (): Twist | null => (daily?.twist && twistById(daily.twist)) || null
  const me = () => identity()?.id ?? 0
  const known = () => chart(intel?.routes ?? [], report(), setupDrops(twist()))
  const shots = () => known().flat().length
  /** Something kept, if it was kept about the day on show. */
  const ours = <T extends { day: string }>(x?: T) => (x && x.day === daily?.day ? x : undefined)
  const report = () => (ours(kept.report)?.crew === crew?.code && ours(kept.report)?.shots) || []
  const running = () => ours(kept.run)
  const read = () => ours(kept.read)?.shots ?? -1
  const at = () =>
    step({
      signed: !!identity() && !!crew,
      running: !!running(),
      stage: daily?.stage ?? 'blind',
      read: read() >= 0,
    })
  function plan(): Plan {
    const words = ours(kept.plan)?.words ?? []
    return known().map((list) => list.find((k) => words.includes(word(k))))
  }
  const snapshot = () => ({
    table: table!,
    used: intel ? credits(intel.routes, me()).to.map((t) => t.who.id) : [],
    lookouts: !!intel?.lookouts.ready,
  })
  let found: Door[] = []
  let priced = ''
  /** What was behind the doors, worked out once for each set of routes. */
  function behind() {
    const key = daily!.day + (crew?.code ?? '') + (intel?.routes.length ?? 0)
    if (key !== priced) found = doors(daily!.seed, twist(), intel?.routes ?? [])
    priced = key
    return found
  }

  // ---- Asking the league ----------------------------------------------------
  /** Everything the pages print. It throws only what a player has to act on. */
  async function fetch() {
    if (!identity()) return
    if (!crew) {
      const { crews } = await mine('me', {})
      crew = crews.find((c) => c.code === kept.crew) ?? crews[0]
      if (!crew) return
    }
    const on = { day: today() }
    const seat = { ...on, crew: crew.code }
    const d = await mine('daily', on)
    const [t, w, i] = await Promise.all([
      mine('table', seat),
      mine('week', seat),
      d.stage === 'blind' ? undefined : mine('intel', seat),
    ])
    if (i?.lookouts.ready && !(kept.report?.day === d.day && kept.report.crew === crew.code))
      keep({ report: { day: d.day, crew: crew.code, shots: i.lookouts.shots } })
    ;[daily, table, week, intel] = [d, t, w, i]
    down = false
    // Whatever the last visit printed has been read by now.
    if (told && house.modal() !== 'today') {
      fresh = []
      told = false
    }
    for (const line of news(kept.seen, snapshot())) if (!fresh.includes(line)) fresh.push(line)
    if (kept.seen?.day !== d.day) fresh = []
    paint()
  }
  /** The same, for a page that can live with yesterday's news. */
  async function refresh() {
    try {
      await fetch()
    } catch (error) {
      if (error instanceof Fault && error.code === 'token') forget(error.message)
      else down = true
    }
  }
  /** The league lost this player, as a demo started over does. Sign on again. */
  function forget(why: string) {
    remember()
    crew = daily = table = week = intel = undefined
    kept = {}
    keep({})
    problem = why
    paint()
  }
  /** The player has read the news up to here. */
  function caught() {
    if (table) keep({ seen: look(snapshot()) })
  }

  // ---- Pages ----------------------------------------------------------------
  function paint() {
    ticket.hidden = !open
    const news = fresh.length
    const label = orders[at()]
    ticket.innerHTML = `<small>Today’s job</small><b>${label}</b>${news ? `<i>${news} new</i>` : ''}`
    ticket.classList.toggle('done', at() === 'done' && !news)
    ticket.classList.toggle('hot', !!news)
    ticket.setAttribute('aria-label', `Today’s job: ${label}${news ? `, ${news} new` : ''}`)
  }
  /** Swaps a page's print without losing the reader's place. */
  function show(html: string, kind: string, again = false) {
    const box = document.querySelector('dialog')!
    // Every second changes a countdown, and nobody's typing may be swept away for news.
    const print = html.replace(/(<time[^>]*>)[^<]*/g, '$1')
    if (again && (drawn === print || box.contains(document.querySelector('input:focus')))) return
    const held = again ? (document.activeElement as HTMLElement | null)?.dataset.cmd : undefined
    const place = again ? box.scrollTop : 0
    const opened = again ? [...box.querySelectorAll('details')].map((d) => d.open) : []
    drawn = print
    house.pop(html, kind)
    for (const [i, d] of [...box.querySelectorAll('details')].entries()) d.open = opened[i] ?? d.open
    if (held) box.querySelector<HTMLElement>(`[data-cmd="${held}"]`)?.focus({ preventScroll: true })
    box.scrollTop = place
  }
  let drawn = ''
  function front(again = false) {
    if (!identity() || !crew) {
      return show(
        page.signPanel({
          day: today(),
          name: draft,
          house: demo?.crew,
          problem,
          signed: !!identity(),
        }),
        'today',
        again,
      )
    }
    if (!daily || !table || !week)
      return show(page.wirePanel('The wire is down. Check that the server is still running.'), 'today', again)
    show(
      page.todayPanel({
        at: at(),
        daily,
        twist: twist(),
        table,
        week,
        me: me(),
        news: fresh,
        added: read() < 0 ? 0 : Math.max(0, shots() - read()),
        midnight: midnight(new Date(now())),
        now: now(),
        demo: !!demo,
        down,
      }),
      'today',
      again,
    )
    told = true
    if (!again) caught()
  }
  function evening(again = false) {
    if (!daily || !intel) return front()
    keep({ read: { day: daily.day, shots: shots() } })
    show(
      page.casingPanel({
        day: daily.day,
        seed: daily.seed,
        twist: twist(),
        chart: known(),
        plan: plan(),
        doors: behind(),
        tab,
        on,
        game: playing?.kind === 'blind' ? undefined : playing?.game,
        lookoutsAt: report().length ? 0 : daily.lookoutsAt!,
        now: now(),
        me: me(),
        next: playing?.game?.phase === 'setup' ? 'back' : daily.stage === 'intel' ? 'inside' : 'paper',
      }),
      'casing',
      again,
    )
  }

  // ---- Runs -----------------------------------------------------------------
  function play(kind: Kind, actions: Action[] = []) {
    const d = daily!
    const rules = twist()
    const why = house.shut()
    if (why) return house.toast(why)
    const mine: typeof playing = (playing = { kind })
    result = undefined
    if (kind !== 'practice' && !actions.length) keep({ run: { day: d.day, kind, actions } })
    const label = { blind: 'Blind run', inside: 'Inside job', practice: 'Practice' }[kind]
    const frame: Frame = {
      seed: d.seed,
      ...(rules ? { twist: rules } : {}),
      label,
      exit: 'Paper',
      log(actions) {
        // Practice may be lost to a refresh. A run that counts may not.
        if (kind !== 'practice') keep({ run: { day: d.day, kind, actions } })
      },
      aim(g) {
        mine.game = g
        const k = kind === 'blind' ? undefined : plan()[g.step]
        return k && { lane: k.chute, rail: k.rail }
      },
      brief(g, lane, rail) {
        mine.game = g
        return kind === 'blind' || !intel
          ? ''
          : page.strip({ game: g, known: known()[g.step] ?? [], lane, rail, plan: plan()[g.step], me: me() })
      },
      doors: (g) => (kind === 'blind' || !intel ? '' : page.doorTips(g, behind(), me())),
      results(g) {
        mine.game = g
        if (!result) {
          result = {
            kind,
            game: g,
            daily: d,
            state: kind === 'practice' ? 'counted' : 'sending',
            problem: '',
            from: [],
            to: [],
            block: '',
            midnight: 0,
            now: 0,
          }
          void handIn(result)
        }
        return page.resultPanel({
          ...result,
          now: now(),
          midnight: midnight(new Date(now())),
        })
      },
      on: {
        again: () => play('practice'),
        retry: () => {
          if (result?.state !== 'failed') return
          result.state = 'sending'
          house.redraw()
          void handIn(result)
        },
        paper: () => {
          leave()
          void visit()
        },
        // The run is kept, so the front page offers the way back to it.
        exit: () => {
          leave()
          void visit()
        },
        home: leave,
      },
    }
    current = frame
    try {
      house.play(frame, actions)
    } catch {
      // Kept under rules this page no longer has. The run is still there to take.
      playing = undefined
      keep({ run: undefined })
      house.toast('That run could not be picked up. Start it again.')
    }
  }
  function leave() {
    playing = undefined
    result = undefined
    house.home()
  }
  /** Hands a finished run to the league, once. An answer can be lost on the way
   * back, and a second copy sent late would be spent as the inside job. So the
   * day is asked first, every time, and a run goes in only at its own step. */
  async function handIn(r: page.Result) {
    const { kind, game, daily: d } = r
    const score = game.setup + game.bonus
    try {
      const before = await mine('daily', { day: d.day })
      const due = { blind: 'blind', inside: 'intel', practice: 'done' }[kind]
      if (before.stage === due) {
        const last = { blind: '', inside: 'blind', practice: 'inside' }[kind]
        const send = () => mine('submit', { day: d.day, actions: game.actions })
        // The very run I handed in half a minute ago is taken for the same one
        // sent twice, and not counted. Somebody quick can play that. Ask again
        // until it is late enough to be a run of its own.
        while ((await send()).kind === last) await new Promise((next) => setTimeout(next, 5000))
      } else if (kind !== 'practice' && before[kind] !== score) r.state = 'other'
      if (kind === 'practice') return void refresh()
      if (r.state === 'sending') r.state = 'counted'
      keep({ run: undefined })
      await fetch()
      if (daily?.day === d.day) {
        r.daily = daily
        r.table = table
        Object.assign(r, credits(intel?.routes ?? [], me()))
        r.block = paste()
      }
      fresh = []
      caught()
      paint()
    } catch (error) {
      if (kind === 'practice') return
      // Counted, and only the crew's news is missing. The paper will have it.
      if (r.state === 'counted') down = true
      else {
        r.state = 'failed'
        r.problem = error instanceof Fault ? error.message : 'The league did not answer.'
        if (!(error instanceof Fault)) console.error(error)
      }
    }
    if (result === r) house.redraw()
  }
  /** Yesterday's run, if it was finished and never got through. The league still
   * takes it for a while. One left half played is let go, and costs nothing. */
  async function late(run: NonNullable<Kept['run']>) {
    try {
      const { stage } = await mine('daily', { day: run.day })
      if (stage === { blind: 'blind', inside: 'intel', practice: '' }[run.kind])
        await mine('submit', { day: run.day, actions: run.actions })
    } catch {
      /* unfinished, or too late */
    }
  }
  /** The result block, for whichever runs are in. */
  function paste() {
    const mineRuns = intel?.routes.filter((r) => r.id === me()) ?? []
    const blind = mineRuns.find((r) => r.kind === 'blind')
    if (!daily || !blind) return ''
    const inside = mineRuns.find((r) => r.kind === 'inside')
    const door = blind.actions.find((a) => a.type === 'choose')
    return block({
      day: daily.day,
      place: venues[site(daily.seed)].name,
      strip: marks(daily.seed, twist(), blind.actions),
      door: door?.type === 'choose' ? door.mode : 'getaway',
      blind: blind.score,
      lines: daily.lines,
      ...(inside && table ? { inside: inside.score, crack: table.crack, crew: cracked(table) } : {}),
      url: location.origin + '/#today',
    })
  }
  async function copy(text: string, said: string) {
    try {
      await navigator.clipboard.writeText(text)
      house.toast(said)
    } catch {
      // No clipboard here. Show the text, ready to be copied by hand.
      const box = document.querySelector('#block')
      if (box) getSelection()?.selectAllChildren(box)
      house.toast(box ? 'Copy the text that is now selected.' : text)
    }
  }

  // ---- Signing on -----------------------------------------------------------
  const typed = (id: string) => document.querySelector<HTMLInputElement>(id)?.value.trim() ?? ''
  async function sign(join: () => Promise<Crew>) {
    problem = ''
    try {
      if (!identity()) await enroll((draft = typed('#alias') || draft))
      const old = crew && table?.rows.length === 1 ? crew.code : undefined
      crew = await join()
      // A crew of one was only ever a place to stand.
      if (old && old !== crew.code) await mine('leave', { crew: old })
      keep({ crew: crew.code, seen: undefined, report: undefined })
      fresh = []
      await fetch()
    } catch (error) {
      if (error instanceof Fault && error.code === 'token') return void (forget(error.message), front())
      problem = error instanceof Fault ? error.message : 'Something went wrong. Try again.'
      if (!(error instanceof Fault)) console.error(error)
      if (crew) return house.toast(problem)
    }
    paint()
    front()
  }
  const seat = (code: string) => sign(() => mine('join', { code }))

  /** Opens the front page, with what has happened since. */
  async function visit() {
    if (crew && daily) front()
    await refresh()
    if (!house.modal() || house.modal() === 'today') front(house.modal() === 'today')
    if (house.modal() === 'today') caught()
  }
  let asking = false
  async function go(id: string) {
    const [cmd, arg] = id.split(/:(.*)/)
    if (cmd !== 'open' && cmd !== 'case' && asking) return
    asking = true
    try {
      switch (cmd) {
        case 'open':
          if (house.shut()) return house.toast(house.shut())
          await visit()
          break
        case 'reroll':
          draft = alias(R)
          document.querySelector<HTMLInputElement>('#alias')!.value = draft
          break
        case 'house':
          await seat(demo!.crew.code)
          break
        case 'crew':
          await sign(() => mine('crew', { name: gang(R) }))
          break
        case 'join':
          await seat(typed('#crewcode').toUpperCase().replace(/\s+/g, ''))
          break
        case 'blind':
        case 'inside':
        case 'practice': {
          if (playing) leave()
          wanted = cmd
          const steps = cmd === 'blind' ? house.primer() : ''
          if (steps) show(page.primer(steps), 'today')
          else play(cmd)
          break
        }
        case 'go':
          play(wanted)
          break
        case 'resume': {
          const run = running()
          if (run) play(run.kind, run.actions)
          break
        }
        case 'read':
        case 'case':
          if (playing?.game?.phase === 'done') leave()
          tab = Math.min(playing?.game?.step ?? 0, setupDrops(twist()) - 1)
          on = undefined
          evening()
          if (!playing) {
            await refresh()
            if (house.modal() === 'casing') evening(true)
          }
          break
        case 'tab':
          tab = Number(arg)
          on = undefined
          evening()
          break
        case 'shot':
          on = known()
            .flat()
            .find((k) => word(k) === arg)
          evening(true)
          break
        case 'pin': {
          const k = known()
            .flat()
            .find((k) => word(k) === arg)
          if (!k) break
          const pins = plan()
          const pinned = pins[k.step]
          pins[k.step] = pinned && word(pinned) === arg ? undefined : k
          keep({ plan: { day: daily!.day, words: pins.filter((p) => !!p).map(word) } })
          const g = playing?.game
          if (g?.phase === 'setup' && g.step === k.step) house.point(k.chute, k.rail)
          // On to the next drop still open, which is what planning means.
          else if (pins[k.step] && k.step + 1 < pins.length && !pins[k.step + 1]) tab = k.step + 1
          on = undefined
          evening(tab === k.step)
          break
        }
        case 'copy':
          await copy(paste(), 'Copied. Paste it to your friends.')
          break
        case 'invite':
          await copy(crew!.code, 'Crew code copied')
          break
        case 'tomorrow': {
          await mine('tomorrow', {})
          await hello()
          fresh = []
          await refresh()
          front()
          break
        }
      }
    } catch (error) {
      house.toast(error instanceof Fault ? error.message : 'Something went wrong. Try again.')
      if (!(error instanceof Fault)) console.error(error)
    } finally {
      asking = false
    }
  }

  async function hello() {
    const said = await ask('hello', {})
    demo = said.demo
    ahead = demo ? demo.now - Date.now() : 0
  }
  /** Finds out whether there is a league here at all. Without one this module
   * leaves no trace. `linked` is somebody who came for today's job. */
  async function boot(linked: boolean) {
    try {
      await hello()
      open = true
    } catch {
      if (linked)
        house.pop(
          page.wirePanel(
            'This copy of the game has no league behind it, or it did not answer.',
            'today:retry',
          ),
          'today',
        )
      return false
    }
    document.documentElement.classList.add('has-today')
    await refresh()
    paint()
    const run = kept.run
    if (run && daily && run.day !== daily.day) {
      keep({ run: undefined })
      void late(run)
    }
    if (running() && !house.shut() && !house.modal()) play(running()!.kind, running()!.actions)
    else if (linked && !house.shut()) await visit()
    // Once a second for the countdowns, and the league now and then for news.
    setInterval(() => {
      for (const el of document.querySelectorAll<HTMLElement>('time[data-until]')) {
        const left = Number(el.dataset.until) - now()
        el.textContent = clock(left)
      }
    }, 1000)
    setInterval(() => void poll(), 10 * 1000)
    document.addEventListener('visibilitychange', () => void poll())
    return true
  }
  async function poll() {
    if (document.hidden || playing || asking || !crew) return
    const reading = house.modal()
    await refresh()
    if (playing || asking || house.modal() !== reading) return
    if (reading === 'today') front(true)
    if (reading === 'casing') evening(true)
  }
  return {
    boot,
    go: (id: string) => void (id === 'retry' ? boot(true) : go(id)),
    /** What the table holds now. An ordinary heist, the Lab or a party may have
     * taken it, and an interrupted run waits for its player as it was. */
    table(frame?: Frame) {
      if (frame !== current) playing = undefined
    },
    /** A run is waiting to be picked up, if the league answers. */
    waiting: () => !!kept.run,
  }
}
