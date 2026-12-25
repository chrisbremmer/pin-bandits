// The door to the 3.0 prototypes: the card behind #preview, and the ticket that
// one visit leaves on the cabinet. Nobody else sees either, and nothing here
// touches a rule, a chip or a record.
import './preview.css'
import { button, icon } from './panels'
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

export function previewDesk(host: {
  read(key: string): string | null | undefined
  save(key: string, value: string): void
  show(html: string): void
}) {
  /** Has this browser ever been to #preview? */
  const visited = () => !!host.read(store)
  const out = () => host.read(store) === 'out'
  const ticket = () => (out() ? button('preview', '3.0 preview', 'pass') : '')
  function hang(where: 'out' | 'away') {
    host.save(store, where)
    paint()
  }
  function paint() {
    document.querySelector('#vault > .pass')?.remove()
    document.querySelector('#vault')!.insertAdjacentHTML('beforeend', ticket())
  }
  const act = (a: Act, i: number) =>
    button(
      a.cmd,
      `<i>${icon(a.icon)}</i><span><b>${a.name}</b><small>${a.what}</small><em>${a.missing ?? a.watch}</em></span>`,
      'act ' + a.look,
      `data-act="${i}"${a.missing ? ' disabled' : ''}`,
    )
  const card =
    () => `<div class="bill"><header><img src="/lookout.webp" alt=""><small>Coming attractions</small>
    <h2 tabindex="-1">Pin Bandits 3.0</h2></header>
    <p>Four acts, all still in rehearsal. No chips change hands.</p>
    <div class="acts">${acts.map(act).join('')}</div>
    <p class="fine">${
      out()
        ? `The ticket on the cabinet brings you back here. ${button('preview:away', 'Put it away', 'putaway')}`
        : 'The ticket is put away. An address ending in #preview brings it back.'
    }</p></div>`
  /** The league is asked while the card is read. Without one its acts say so and stay shut. */
  async function wire() {
    const why = await shut()
    for (const [i, a] of acts.entries()) {
      const el = document.querySelector<HTMLButtonElement>(`dialog [data-act="${i}"]`)
      if (!el || !a.league || !why) continue
      el.disabled = true
      el.querySelector('em')!.textContent = [a.missing, why].filter(Boolean).join(' ')
    }
  }
  function go(verb = '') {
    if (verb === 'away') hang('away')
    host.show(card())
    // On the heading: a ring round the first of four choices would read as advice.
    document.querySelector<HTMLElement>('dialog h2')!.focus()
    void wire()
  }
  paint()
  return { visited, ticket, go, visit: () => hang('out') }
}
