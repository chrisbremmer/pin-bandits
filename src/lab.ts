// The Lab: free heists that try one twist at a time, on a frame of their own.
import './lab.css'
import { button, icon, lines, total, twistPlate } from './panels'
import { version } from './challenge'
import { titles, type Action, type Physics } from './rules'
import { twistById, twists, type Twist } from './games/twist'
import { feel, feels, feelSwitch, kept, setFeel, type Feel } from './feel'
import type { Cabinet, Frame } from './frame'

export const closed = {
  stake: 'Finish your heist first. Your buy-in is on the table.',
  party: 'Finish the party round first. The table is waiting on you.',
}
const physics: Partial<Record<Feel, Physics>> = { save: 'save' }
const row = (id: string, name: string, blurb: string, style: string) =>
  button('lab:' + id, `<span><b>${name}</b><small>${blurb}</small></span>${icon('Play')}`, style)
/** The catalogue, or the reason the Lab is shut just now. `door` is for whoever has the
 * front page a tap away: the Job has a door of its own there. */
export function labPanel(why: keyof typeof closed | '', door = false) {
  if (why) return `<h2>The Lab</h2><p>${closed[why]}</p>${button('close', 'Back to the heist', 'red')}`
  return `<h2>The Lab</h2><p>One rule bent per heist. No chips in, no chips out, nothing on the record.</p>
  ${door ? '' : button('job', `<span><b>The Job</b><small>Three vaults a night, the same for everybody, or five of your own.</small></span>${icon('Play')}`, 'jobcard')}
  ${row('readable', 'The readable drop', feels.save.hint, 'labfirst red')}
  ${feelSwitch('lab', `How a drop handles in ${kept() ? 'the Job and in ' : ''}every heist below`)}
  <div class="lab">${row('any', 'Deal me one', 'The house picks one of the twelve below.', 'labplain labany')}${row('plain', 'No twist', 'The house rules as printed.', 'labplain')}${twists
    .map((t) => row(t.id, t.name, t.blurb, 'labrow'))
    .join('')}</div>`
}
let dealt = -1
/** Another twist than the one the house dealt last. */
function any(cabinet: Cabinet) {
  const n = cabinet.seed() % (dealt < 0 ? twists.length : twists.length - 1)
  dealt = dealt >= 0 && n >= dealt ? n + 1 : n
  return twists[dealt].id
}
/** What a button of the catalogue starts. Setting the switch starts nothing. */
export function labPick(pick: string, cabinet: Cabinet, list: () => void): Frame | undefined {
  const id = pick === 'any' ? any(cabinet) : pick
  if (id.startsWith('feel-')) setFeel(id.slice(5))
  // The big button is there to show the save. It moves a switch that lasts as
  // long as the page, or a twist picked afterwards would quietly go back to
  // today's drop, and leaves one that is kept where the player put it.
  const trial = id === 'readable'
  if (trial && !kept()) setFeel('save')
  const twist = twistById(id)
  if (twist || trial || id === 'plain')
    return labHeist(cabinet, list, { twist, trial, feel: trial ? 'save' : feel() })
}
interface Visit {
  twist?: Twist
  trial: boolean
  feel: Feel
  /** What the balls of the other feel made of the same board. */
  before?: { feel: Feel; setup: number }
}
// The heist on the Lab's table is kept by the tab, so that a refresh changes nothing.
// It is in none of the books, and a tab that is closed takes it along.
const store = 'pb-lab'
interface Kept extends Omit<Visit, 'twist'> {
  version: string
  twist?: string
  seed: number
  actions: Action[]
}
function keep(k?: Kept) {
  try {
    if (k) sessionStorage.setItem(store, JSON.stringify(k))
    else sessionStorage.removeItem(store)
  } catch {
    /* private mode */
  }
}
/** What has the table now. Anything but a heist of its own ends a visit to the Lab. */
export function labTable(frame: Frame | undefined, actions: Action[]) {
  if (frame?.returns === 'practice') frame.log?.(actions)
  else keep()
}
/** The way back to the heist that a refresh interrupted, if there was one. */
export function labBack(cabinet: Cabinet, list: () => void) {
  try {
    const k = JSON.parse(sessionStorage.getItem(store) ?? 'null') as Kept | null
    if (k?.version !== version || !Array.isArray(k.actions)) return
    const heist = labHeist(cabinet, list, { ...k, twist: k.twist ? twistById(k.twist) : undefined }, k.seed)
    return () => cabinet.play(heist, k.actions)
  } catch {
    /* private mode */
  }
}
/** One free heist on a new board, or on `seed`. `list` opens the catalogue again. */
function labHeist(cabinet: Cabinet, list: () => void, o: Visit, seed = cabinet.seed()): Frame {
  // A new feel is worth playing against today's drop, and a heist without a
  // twist is worth playing the other way round as well.
  const other = o.before?.feel ?? (o.feel !== 'today' ? 'today' : o.twist ? undefined : 'save')
  const next = () => (o.trial ? 'save' : feel())
  let setup = 0
  return {
    seed,
    twist: o.twist,
    aimLine: o.feel !== 'today',
    physics: physics[o.feel],
    returns: 'practice',
    log: (actions) =>
      keep({ version, twist: o.twist?.id, trial: o.trial, feel: o.feel, before: o.before, seed, actions }),
    hint: feels[o.feel].hint,
    label: feels[o.feel].label,
    results: (g) => {
      setup = g.setup
      return `<h2>Lab heist</h2>${twistPlate(g)}<div class="total">${total(g)} <small>PTS</small></div>
 <p>${titles[g.mode!]} · ${g.setup} setup + ${g.bonus} bonus</p>
 ${
   // A room behind a door pays by its own luck, which says nothing about a drop.
   o.before
     ? `<p class="before">Doors aside, the board paid <b>${g.setup}</b> now and <b>${o.before.setup}</b> with ${feels[o.before.feel].name}.</p>`
     : ''
 }
 <div class="actions">${button('frame:again', icon('RotateCcw') + ` Again${next() === 'today' ? '' : `<small>${feels[next()].short}</small>`}`, 'red')}</div>
 ${other ? `<div class="actions">${button('frame:other', `<span>Same vault, other feel<small>Played with ${feels[o.feel].name}. Next: ${feels[other].name}.</small></span>`, 'otherfeel')}</div>` : ''}
 <div class="actions three">${button('frame:pick', o.twist ? 'Another twist' : 'Pick a twist')}${button('frame:back', 'Back to the game')}</div>
 <h3>Score breakdown</h3>${lines(g)}
 <p class="fine">Off the books. No chips moved and no record kept.</p>`
    },
    on: {
      again: () => cabinet.play(labHeist(cabinet, list, { twist: o.twist, trial: o.trial, feel: next() })),
      other: () =>
        other &&
        cabinet.play(
          labHeist(
            cabinet,
            list,
            { twist: o.twist, trial: o.trial, feel: other, before: { feel: o.feel, setup } },
            seed,
          ),
        ),
      pick: list,
      back: cabinet.home,
    },
  }
}
