// npm run standins                        six stand-ins play today's vault as a crew
// npm run standins -- --days 7            and the six days before it
// npm run standins -- --day 2026-12-24    that day, or the days ending on it
// npm run standins -- --crew ABCDEFGHJK   seat them in a crew that exists
// npm run standins -- --remove            take every stand-in off the record
//
// Stand-ins exist so one person on one computer can see a living crew. They
// are flagged on the record and in every view. They use the front door like
// anyone else: the league replays their inputs and keeps their runs in the
// file the party server uses, so stop that server first. Run it again after
// your own blind run and the latecomers play their inside jobs with your
// drops in hand, which is how you earn scout marks.
import { version } from '../src/challenge'
import { cast, home, onDuty, skills } from './cast'
import type { Calls, Counted, Identity } from '../src/league'
import { dice, sensible, shownBy } from '../src/moves'
import { initPhysics } from '../src/physics'
import { start, type Game } from '../src/rules'

// The server is plain JavaScript, so its types are written here.
type League = {
  <K extends keyof Calls>(data: { version: string; op: K } & Calls[K][0]): Calls[K][1]
  standin(name: string): Identity
  dismiss(): number
}
const { checkRecord, createLeague, openDays } = (await import(String('../server/league.mjs'))) as {
  checkRecord: (record: unknown) => unknown
  createLeague: (options: {
    now: () => number
    load: () => unknown
    save: (state: unknown) => void
  }) => League
  openDays: (now?: number) => string[]
}
const { fileStore, leaguePath } = (await import(String('../server/store.mjs'))) as {
  fileStore: (
    path: string,
    options: { check: (record: unknown) => unknown },
  ) => { load(): unknown; save(state: unknown): void; close(): void }
  leaguePath: () => string
}

const dayLong = 24 * 60 * 60 * 1000
const two = (n: number) => String(n).padStart(2, '0')
const numberOf = (day: string) => Date.parse(day + 'T00:00:00Z') / dayLong
const nameOf = (n: number) => new Date(n * dayLong).toISOString().slice(0, 10)
function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

const args = process.argv.slice(2)
const known = ['--day', '--days', '--crew', '--remove']
const value = (flag: string) => (args.includes(flag) ? (args[args.indexOf(flag) + 1] ?? '') : undefined)
if (args.some((a, i) => !known.includes(a) && !['--day', '--days', '--crew'].includes(args[i - 1])))
  fail('Use --day YYYY-MM-DD, --days N, --crew CODE or --remove. See the top of scripts/standins.ts.')
// A player's vault changes at their own midnight, so today is this computer's date.
const now = new Date()
const last = value('--day') ?? now.getFullYear() + '-' + two(now.getMonth() + 1) + '-' + two(now.getDate())
const count = Number(value('--days') ?? 1)
// The 30th of February can be parsed, and the 1st of a thirteenth month cannot.
if (!/^\d{4}-\d{2}-\d{2}$/.test(last) || !(numberOf(last) >= 0) || nameOf(numberOf(last)) !== last)
  fail('Write the day as YYYY-MM-DD.')
// The league keeps the last 35 days that were played, so a longer stretch would lose its own beginning.
if (!Number.isInteger(count) || count < 1 || count > 28) fail('Use --days with a number from 1 to 28.')
const live = openDays()
if (last > live[live.length - 1]) fail('That day has not begun anywhere yet.')

await initPhysics()
let file, record: unknown
try {
  file = fileStore(leaguePath(), { check: checkRecord })
  record = file.load()
} catch (error) {
  // A server has the league open, or the file cannot be read. Both say so in a sentence.
  fail((error as Error).message)
}
let clock = Date.now()
const league = createLeague({ now: () => clock, load: () => record, save: file.save })
const ask = <K extends keyof Calls>(op: K, body: Calls[K][0]) => league({ version, op, ...body })

function play() {
  if (args.includes('--remove')) return console.log(league.dismiss() + ' stand-ins taken off the record.')
  const crowd = cast.map((who, seat) => ({ ...who, ...league.standin(who.name), seat }))
  const code =
    value('--crew') ??
    ask('me', { token: crowd[0].token }).crews[0]?.code ??
    ask('crew', { token: crowd[0].token, name: home }).code
  const crew = crowd.map(({ token }) => ask('join', { token, code }))[0]
  console.log(`Crew ${crew.name}, code ${crew.code}. Join it in the game to sit at their table.`)

  const held = new Set<string>()
  for (let n = numberOf(last) - count + 1; n <= numberOf(last); n++) {
    const day = nameOf(n)
    const open = live.includes(day)
    // A day that is over is played as it would have been: from noon, a few minutes apart.
    clock = open ? Date.now() : n * dayLong + dayLong / 2
    const at = { day, crew: code }
    const here = crowd.filter((who) => onDuty(n, who.seat))
    const vault = ask('daily', { token: crowd[0].token, day })
    const fresh = () => start(vault.seed, undefined, vault.rules)
    const stage = (who: Identity) => ask('daily', { token: who.token, day }).stage
    const submit = (who: Identity, kind: Counted, run: Game) => {
      ask('submit', { token: who.token, day, kind, actions: run.actions })
      if (!open) clock += 7 * 60 * 1000
    }

    for (const who of here)
      if (stage(who) === 'blind')
        submit(who, 'blind', sensible(fresh(), skills[who.skill], dice(vault.seed + 7919 * (who.seat + 1))))
    for (const who of here) {
      if (who.inside === 'never' || stage(who) !== 'intel') continue
      const real = ask('table', { token: who.token, ...at }).rows.some(
        (row) => !row.standin && typeof row.blind === 'number',
      )
      // Nobody real can still play a day that is over, so there is nothing to wait for.
      if (who.inside === 'late' && open && !real) {
        held.add(who.name)
        continue
      }
      const { routes } = ask('intel', { token: who.token, ...at })
      const R = dice(vault.seed - 7919 * (who.seat + 1))
      submit(who, 'inside', sensible(fresh(), skills[who.skill], R, shownBy(routes)))
    }

    const table = ask('table', { token: here[0].token, ...at })
    console.log(`\n${day}  ${vault.rules?.name ?? 'No twist'}  par ${table.par}` + (open ? '' : '  (over)'))
    for (const row of table.rows) {
      const who = crowd.find((p) => p.id === row.id)
      const score = (label: string, n: number | boolean | null) =>
        typeof n === 'number' ? `${label} ${String(n).padStart(5)}` : ' '.repeat(label.length + 6)
      const notes = [
        row.scout ? 'scout ' + row.scout : '',
        who && !here.includes(who) ? 'day off' : '',
        who && held.has(who.name) && row.blind !== null && row.inside === null ? 'waiting for you' : '',
      ]
      console.log(
        [
          '',
          row.name.padEnd(16),
          (who?.skill ?? 'Player').padEnd(8),
          score('blind', row.blind),
          score('inside', row.inside),
          notes.filter(Boolean).join(', '),
        ]
          .join('  ')
          .trimEnd(),
      )
    }
  }
  if (held.size)
    console.log(
      `\n${[...held].join(' and ')} will play the inside job once a real player has made a blind run. ` +
        'Play yours, stop the server and run this again.',
    )
}
try {
  play()
} catch (error) {
  // The league words its own refusals for a player. Anything else is a bug worth its stack.
  if (!(error instanceof Error) || !('code' in error)) throw error
  fail(error.message)
} finally {
  file.close()
}
