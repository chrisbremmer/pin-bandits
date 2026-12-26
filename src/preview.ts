// The door to the 3.0 prototypes: the card behind #preview, and the ticket that
// one visit leaves on the cabinet. Nobody else sees either, and nothing here
// touches a rule, a chip or a record.
import './preview.css'
import { button, icon } from './panels'
import { keepFeel, type Memory } from './feel'
import { ask, type Fault } from './league'

/** One thing to try. The card prints it and `cmd` is the command it gives, so
 * another prototype is another line here. */
interface Act {
  cmd: string
  name: string
  icon: Parameters<typeof icon>[0]
  /** Its paper, in preview.css. */
  look: string
  /** What it is, in one short line. */
  what: string
  /** Which job of the desk it is, where there is something of the player's own to say. */
  job?: keyof Jobs
  /** It is played with the league, so it needs a server that keeps one. */
  league?: boolean
}
/** How far somebody has come in tonight's job and in one of their own, or nothing. */
export type Jobs = Record<'tonight' | 'own', string>
const acts: Act[] = [
  {
    cmd: 'job:tonight',
    name: 'Tonight’s job',
    icon: 'Bomb',
    look: 'red',
    what: 'Three vaults, the same for everybody. About five minutes.',
    job: 'tonight',
  },
  {
    cmd: 'job:own',
    name: 'A job of your own',
    icon: 'RotateCcw',
    look: 'amber',
    what: 'Five vaults in a row, as often as you like.',
    job: 'own',
  },
  {
    cmd: 'today:open',
    name: 'Today’s Vault',
    icon: 'Vault',
    look: 'newsprint',
    what: 'One vault a night for your crew, in the fewest balls.',
    league: true,
  },
  {
    cmd: 'lab:readable',
    name: 'Readable drop',
    icon: 'Target',
    look: 'bottle small',
    what: 'Push a ball one cup over.',
  },
  {
    cmd: 'lab',
    name: 'The Lab',
    icon: 'FlaskConical',
    look: 'bottle small',
    what: 'Twelve quick heists, one rule bent in each.',
  },
]
const store = 'pb-preview'
/** The card's own address. Today's Vault has another one. */
export const calls = (hash: string) => hash === '#preview'
/** The friends' copy is nothing but these, so there the card is the front page. */
export const front = import.meta.env?.VITE_FRONT === 'preview'

/** What the card says of the league: why nobody can play with it from this page, or
 * nothing, and whether the crew that waits in it is the demo's. */
interface Word {
  why: string
  played: boolean
}
const heard = (): Promise<Word> =>
  ask('hello', {}).then(
    ({ demo }) => ({ why: '', played: !!demo }),
    (e: Fault) => ({
      why:
        e.code === 'absent'
          ? 'No league is running here: npm run pb3 starts one.'
          : e.code === 'closed'
            ? e.message
            : 'The league did not answer just now.',
      played: false,
    }),
  )

/** What the ticket of Today's Vault says, once a league has hung it on the cabinet. Everybody
 * begins with a look round, so that says nothing yet. */
function tonight() {
  const said = (at: string) => document.querySelector(`#today:not([hidden]) ${at}`)?.textContent ?? ''
  const [next, news] = [said('b'), said('i')]
  return !next || next === 'Look round' ? '' : `${next}${news && ', ' + news}.`
}

export function previewDesk(host: Memory & { show(html: string): void; jobs(): Jobs }) {
  /** Has this browser ever been to #preview? */
  const visited = () => !!host.read(store)
  const out = () => host.read(store) === 'out'
  const ticket = () => (out() ? button('preview', '3.0 preview', 'pass') : '')
  function hang(where: 'out' | 'away') {
    host.save(store, where)
    keepFeel(host)
    paint()
    // The table behind the card goes by whether somebody has been here.
    host.redraw()
  }
  function paint() {
    document.querySelector('#vault > .pass')?.remove()
    document.querySelector('#vault')!.insertAdjacentHTML('beforeend', ticket())
  }
  /** What the league last answered, so a card opened again starts from it. */
  let word: Word = { why: '', played: true }
  /** How far somebody has come in it, once they have begun. */
  const stands = (a: Act) => (a.league ? tonight() : a.job ? host.jobs()[a.job] : '')
  const act = (a: Act, i: number) => {
    const no = a.league ? word.why : ''
    // Nobody should take the names in it for people.
    const what = a.what + (a.league && word.played ? ' The computer plays the crew.' : ''),
      now = no || stands(a)
    return button(
      a.cmd,
      `<i>${icon(a.icon)}</i><span><b>${a.name}</b><small>${what}</small>${now && `<em>${now}</em>`}</span>`,
      'act ' + a.look,
      `data-act="${i}"${no ? ' disabled' : ''}`,
    )
  }
  const card =
    () => `<div class="bill"><header><img src="/lookout.webp" alt=""><small>Coming attractions</small>
    <h2 tabindex="-1">Pin Bandits 3.0</h2></header>
    <p>None of this is for chips.${acts.some(stands) ? '' : ' Start with tonight’s job.'}</p>
    <div class="acts">${acts.map(act).join('')}</div>
    <p class="fine">${
      front
        ? 'Nothing here touches your chips in the live game.'
        : out()
          ? `The 3.0 ticket leads back here. ${button('preview:away', 'Take it down', 'putaway')}`
          : 'The ticket is down. An address ending in #preview brings it back.'
    }</p></div>`
  /** The league is asked while the card is read. Without one its acts say so and stay shut. */
  async function wire() {
    const was = word
    word = await heard()
    if (word.why === was.why && word.played === was.played) return
    // Only its own acts are drawn again, so a keyboard keeps its place on the card.
    for (const [i, a] of acts.entries()) {
      const el = document.querySelector(`.bill [data-act="${i}"]`)
      if (el && a.league) el.outerHTML = act(a, i)
    }
  }
  function go(verb = '') {
    if (verb === 'away') hang('away')
    host.show(card())
    // On the heading: a ring round the first of the choices would read as advice.
    document.querySelector<HTMLElement>('dialog h2')!.focus()
    void wire()
  }
  if (visited()) keepFeel(host)
  paint()
  return { visited, ticket, go, visit: () => hang('out') }
}
