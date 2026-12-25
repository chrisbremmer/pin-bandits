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
  /** Why this build cannot open it. The branch that brings it takes the line out. */
  missing?: string
  /** It is played with the league, so it needs a server that keeps one. */
  league?: boolean
}
const acts: Act[] = [
  {
    cmd: 'today:open',
    name: 'Today’s Vault',
    icon: 'Vault',
    look: 'newsprint',
    what: 'Look round half of it, read what your crew saw, then crack it in one go.',
    watch: 'Watch whether you wait for their chalk.',
    missing: 'Not in this build yet.',
    league: true,
  },
  {
    cmd: 'job',
    name: 'The Job',
    icon: 'Bomb',
    look: 'amber',
    what: 'Five vaults in a row, with targets, marked shots and gadgets. Apprentice is there for people new to the game.',
    watch: 'Watch whether your kit picks your chute.',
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
/** The card's own address. Today's Vault has the other one, and until it is
 * here the card answers for it. */
export const calls = (hash: string) => ['#preview', '#today'].includes(hash)

/** Why nobody can play with the league from this page, in one line. Empty when they can. */
const shut = () =>
  ask('hello', {}).then(
    () => '',
    (e: Fault) =>
      e.code === 'absent'
        ? 'No league is running here: npm run pb3 starts one.'
        : e.code === 'closed'
          ? e.message
          : 'The league did not answer just now.',
  )

export function previewDesk(host: Memory & { show(html: string): void }) {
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
  let why = ''
  const act = (a: Act, i: number) => {
    const no = [a.missing, a.league && why].filter(Boolean).join(' ')
    return button(
      a.cmd,
      `<i>${icon(a.icon)}</i><span><b>${a.name}</b><small>${a.what}</small><em>${no || a.watch}</em></span>`,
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
    <p>Four acts in rehearsal. No chips change hands.</p>
    <div class="acts">${acts.map(act).join('')}</div>
    ${drop()}
    <p class="fine">For the Job and the Lab. Today’s Vault always has today’s drop: its odds are measured on it, and your crew’s chalk shows each shot.</p>
    <p class="fine">${
      out()
        ? `The ticket on the cabinet brings you back here. ${button('preview:away', 'Put it away', 'putaway')}`
        : 'The ticket is put away. An address ending in #preview brings it back.'
    }</p></div>`
  /** The league is asked while the card is read. Without one its acts say so and stay shut. */
  async function wire() {
    const was = why
    why = await shut()
    if (why === was) return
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
