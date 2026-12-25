// The door to the 3.0 prototypes: the card behind #preview, and the ticket that
// one visit leaves on the cabinet. Nobody else sees either, and nothing here
// touches a rule, a chip or a record.
import './preview.css'
import { button, icon } from './panels'
import { feelSwitch, keepFeel, setFeel, type Memory } from './feel'
import { ask, type Fault } from './league'

/** One thing to try. The card prints it and `cmd` is the command it gives, so
 * another prototype is another line here. */
interface Act {
  cmd: string
  name: string
  icon: Parameters<typeof icon>[0]
  /** Its paper, in preview.css. */
  look: string
  what: string
  watch: string
  /** It is played with the league, so it needs a server that keeps one. */
  league?: boolean
}
const acts: Act[] = [
  {
    cmd: 'today:open',
    name: 'Today’s Vault',
    icon: 'Vault',
    look: 'newsprint',
    what: 'One vault a night for a crew. Look round, read the chalk, then crack it in one go.',
    watch: 'Watch whether you wait for more chalk.',
    league: true,
  },
  {
    cmd: 'job',
    name: 'The Job',
    icon: 'Bomb',
    look: 'amber',
    what: 'Five vaults in a row, with targets, marked shots and gadgets. Apprentice is there for people new to the game.',
    watch: 'Watch if gadgets change your aim.',
  },
  {
    cmd: 'lab:readable',
    name: 'The readable drop',
    icon: 'Target',
    look: 'enamel',
    what: 'One vault, two ways: with an aim line and two saves, then as it drops today.',
    watch: 'Watch how often you meant it.',
  },
  {
    cmd: 'lab',
    name: 'The Lab',
    icon: 'FlaskConical',
    look: 'bottle',
    what: 'Twelve heists, each with one rule bent.',
    watch: 'Watch for one you would play twice.',
  },
]
const store = 'pb-preview'
/** The card's own address. Today's Vault has another one. */
export const calls = (hash: string) => hash === '#preview'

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

export function previewDesk(host: Memory & { show(html: string): void; parked(): string }) {
  /** Has this browser ever been to #preview? */
  const visited = () => !!host.read(store)
  const out = () => host.read(store) === 'out'
  const ticket = () => (out() ? button('preview', '3.0 preview', 'pass') : '')
  function hang(where: 'out' | 'away') {
    host.save(store, where)
    keepFeel(host)
    paint()
  }
  function paint() {
    document.querySelector('#vault > .pass')?.remove()
    document.querySelector('#vault')!.insertAdjacentHTML('beforeend', ticket())
  }
  /** What the league last answered, so a card opened again starts from it. */
  let word: Word = { why: '', played: true }
  const act = (a: Act, i: number) => {
    const no = a.league ? word.why : ''
    // Nobody should take the names in it for people.
    const what = a.what + (a.league && word.played ? ' The computer plays the crew.' : '')
    // A job that waits says how far it is, in the words of its ticket on the cabinet.
    const waits = a.cmd === 'job' && /<b>(.+)<\/b><small>(.+)<\/small>/.exec(host.parked())
    return button(
      a.cmd,
      `<i>${icon(a.icon)}</i><span><b>${a.name}</b><small>${what}</small><em>${no || (waits ? `${waits[1]}: ${waits[2]}.` : a.watch)}</em></span>`,
      'act ' + a.look,
      `data-act="${i}"${no ? ' disabled' : ''}`,
    )
  }
  const drop = () =>
    feelSwitch('preview', 'How a drop handles in the Job and in the Lab', {
      today: 'Today’s drop',
      save: '<span>Line + save<small>save: Lab only</small></span>',
    })
  const card =
    () => `<div class="bill"><header><img src="/lookout.webp" alt=""><small>Coming attractions</small>
    <h2 tabindex="-1">Pin Bandits 3.0</h2></header>
    <p>Look round today’s vault. Crack a vault or two in the Job. Then come back and crack today’s.</p>
    <div class="acts">${acts.map(act).join('')}</div>
    ${drop()}
    <p class="fine">For the Job and the Lab. Today’s Vault always has today’s drop: its odds and its chalk go by it.</p>
    <p class="fine">${
      out()
        ? `No chips change hands. The ticket on the cabinet leads back here. ${button('preview:away', 'Put it away', 'putaway')}`
        : 'The ticket is put away. An address ending in #preview brings it back.'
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
    if (verb.startsWith('feel-')) {
      setFeel(verb.slice(5))
      document.querySelector('.bill .feel')!.outerHTML = drop()
      return document.querySelector<HTMLElement>('.bill .feel .on')!.focus()
    }
    if (verb === 'away') hang('away')
    host.show(card())
    // On the heading: a ring round the first of four choices would read as advice.
    document.querySelector<HTMLElement>('dialog h2')!.focus()
    void wire()
  }
  if (visited()) keepFeel(host)
  paint()
  return { visited, ticket, go, visit: () => hang('out') }
}
