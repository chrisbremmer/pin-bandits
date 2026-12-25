// The Lab: free heists that try one twist at a time, on a frame of their own.
import './lab.css'
import { button, icon, lines, total, twistPlate } from './panels'
import { titles, type Physics } from './rules'
import { twistById, twists, type Twist } from './games/twist'
import type { Cabinet, Frame } from './frame'

const closed = {
  stake: 'Finish your heist first. Your buy-in is on the table.',
  party: 'Finish the party round first. The table is waiting on you.',
}
/** How a drop handles. `short` fits the switch, `label` the scorebox. */
const feels = {
  today: { short: 'Today’s', name: 'Today’s drop', label: 'Lab heist', hint: '' },
  line: {
    short: 'Aim line',
    name: 'The aim line',
    label: 'Lab · aim line',
    hint: 'Chalk shows each chute’s first bounces.',
  },
  save: {
    short: 'Line + save',
    name: 'The aim line and the save',
    label: 'Lab · the save',
    hint: 'Chalk shows the first bounces. Your nudge waits above the cups.',
  },
}
type Feel = keyof typeof feels
const physics: Partial<Record<Feel, Physics>> = { save: 'save' }
// The switch lasts as long as the page. Nothing about the Lab is kept.
let feel: Feel = 'today'
/** The catalogue, or the reason the Lab is shut just now. */
export function labPanel(why: keyof typeof closed | '') {
  if (why) return `<h2>The Lab</h2><p>${closed[why]}</p>${button('close', 'Back to the heist', 'red')}`
  return `<h2>The Lab</h2><p>One rule bent per heist. No chips in, no chips out, nothing on the record.</p>
  ${button(
    'lab:readable',
    `<span><b>The readable drop</b><small>${feels.save.hint}</small></span>${icon('Play')}`,
    'labfirst red',
  )}
  <div class="feel" role="group" aria-label="How a drop handles in every twist below"><span>Drop feel</span>${(
    Object.keys(feels) as Feel[]
  )
    .map((f) =>
      button('lab:feel-' + f, feels[f].short, f === feel ? 'on' : '', `aria-pressed="${f === feel}"`),
    )
    .join('')}</div>
  <div class="lab">${twists
    .map((t) =>
      button(
        'lab:' + t.id,
        `<span><b>${t.name}</b><small>${t.blurb}</small></span>${icon('Play')}`,
        'labrow',
      ),
    )
    .join('')}</div>`
}
/** What a button of the catalogue starts. Setting the switch starts nothing. */
export function labPick(id: string, cabinet: Cabinet, list: () => void): Frame | undefined {
  const twist = twistById(id)
  if (twist) return labHeist(cabinet, list, { twist, feel })
  if (id === 'readable') return labHeist(cabinet, list, { feel: 'save' })
  const wanted = id.replace(/^feel-/, '')
  if (wanted !== id && Object.hasOwn(feels, wanted)) feel = wanted as Feel
}
/** One free heist on a new board, or on `seed`. `other` is the feel that the
 * same vault is offered in afterwards. `list` opens the catalogue again. */
function labHeist(
  cabinet: Cabinet,
  list: () => void,
  o: { twist?: Twist; feel: Feel; seed?: number; other?: Feel },
): Frame {
  const seed = o.seed ?? cabinet.seed()
  // Anything but today's drop is worth playing against it. Today's is only
  // offered the other way once it has been reached that way.
  const other = o.other ?? (o.feel === 'today' ? undefined : 'today')
  return {
    seed,
    twist: o.twist,
    aim: o.feel !== 'today',
    physics: physics[o.feel],
    hint: feels[o.feel].hint,
    label: feels[o.feel].label,
    results: (g) => `<h2>Lab heist</h2>${twistPlate(g)}<div class="total">${total(g)} <small>PTS</small></div>
 <p>${titles[g.mode!]} · ${g.setup} setup + ${g.bonus} bonus</p>
 <div class="actions">${button('frame:again', icon('RotateCcw') + ' Again', 'red')}</div>
 ${other ? `<div class="actions">${button('frame:other', `<span>Same vault, other feel<small>Played with ${feels[o.feel].name.toLowerCase()}. Next: ${feels[other].name.toLowerCase()}.</small></span>`, 'otherfeel')}</div>` : ''}
 <div class="actions three">${button('frame:pick', o.twist ? 'Another twist' : 'Pick a twist')}${button('frame:back', 'Back to the game')}</div>
 <h3>Score breakdown</h3>${lines(g)}
 <p class="fine">Off the books. No chips moved and no record kept.</p>`,
    on: {
      again: () => cabinet.play(labHeist(cabinet, list, { twist: o.twist, feel: o.feel, other: o.other })),
      other: () =>
        other && cabinet.play(labHeist(cabinet, list, { twist: o.twist, feel: other, seed, other: o.feel })),
      pick: list,
      back: cabinet.home,
    },
  }
}
