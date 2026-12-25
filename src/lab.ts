// The Lab: free heists that try one twist at a time, on a frame of their own.
import './lab.css'
import { button, icon, lines, total, twistPlate } from './panels'
import { titles, type Physics } from './rules'
import { twistById, twists, type Twist } from './games/twist'
import type { Cabinet, Frame } from './frame'

export const closed = {
  stake: 'Finish your heist first. Your buy-in is on the table.',
  party: 'Finish the party round first. The table is waiting on you.',
}
/** How a drop handles. `short` fits the switch, `label` the scorebox. */
const feels = {
  today: { short: 'Today’s', name: 'today’s drop', label: 'Lab heist', hint: '' },
  line: {
    short: 'Aim line',
    name: 'the aim line',
    label: 'Lab · aim line',
    hint: 'Chalk shows each chute’s first bounces.',
  },
  save: {
    short: 'Line + save',
    name: 'the aim line and the save',
    label: 'Lab · the save',
    hint: 'Chalk shows the first bounces. Two saves move a ball one cup over.',
  },
}
type Feel = keyof typeof feels
const physics: Partial<Record<Feel, Physics>> = { save: 'save' }
// The switch lasts as long as the page, and says how every heist started from
// the Lab or its results plays. Nothing about the Lab is kept.
let feel: Feel = 'today'
const row = (id: string, name: string, blurb: string, style: string) =>
  button('lab:' + id, `<span><b>${name}</b><small>${blurb}</small></span>${icon('Play')}`, style)
/** The catalogue, or the reason the Lab is shut just now. */
export function labPanel(why: keyof typeof closed | '') {
  if (why) return `<h2>The Lab</h2><p>${closed[why]}</p>${button('close', 'Back to the heist', 'red')}`
  return `<h2>The Lab</h2><p>One rule bent per heist. No chips in, no chips out, nothing on the record.</p>
  ${button('job', `<span><b>The Job</b><small>Five vaults in a row, marks to aim at and a kit that grows.</small></span>${icon('Play')}`, 'jobcard')}
  ${row('readable', 'The readable drop', feels.save.hint, 'labfirst red')}
  <div class="feel" role="group" aria-label="How a drop handles in every heist below"><span>Drop feel</span>${(
    Object.keys(feels) as Feel[]
  )
    .map((f) =>
      button('lab:feel-' + f, feels[f].short, f === feel ? 'on' : '', `aria-pressed="${f === feel}"`),
    )
    .join('')}</div>
  <div class="lab">${row('plain', 'No twist', 'The house rules as printed.', 'labplain')}${twists
    .map((t) => row(t.id, t.name, t.blurb, 'labrow'))
    .join('')}</div>`
}
/** What a button of the catalogue starts. Setting the switch starts nothing. */
export function labPick(id: string, cabinet: Cabinet, list: () => void): Frame | undefined {
  // The big button moves the switch too, or a twist picked afterwards would
  // quietly go back to today's drop.
  const wanted = id === 'readable' ? 'save' : id.replace(/^feel-/, '')
  if (wanted !== id && Object.hasOwn(feels, wanted)) feel = wanted as Feel
  const twist = twistById(id)
  if (twist || id === 'plain' || id === 'readable') return labHeist(cabinet, list, { twist, feel })
}
/** One free heist on a new board, or on `seed`. `before` is what the same vault
 * paid with the other feel. `list` opens the catalogue again. */
function labHeist(
  cabinet: Cabinet,
  list: () => void,
  o: { twist?: Twist; feel: Feel; seed?: number; before?: { feel: Feel; score: number } },
): Frame {
  const seed = o.seed ?? cabinet.seed()
  // A new feel is worth playing against today's drop, and a heist without a
  // twist is worth playing the other way round as well.
  const other = o.before?.feel ?? (o.feel !== 'today' ? 'today' : o.twist ? undefined : 'save')
  let score = 0
  return {
    seed,
    twist: o.twist,
    aim: o.feel !== 'today',
    physics: physics[o.feel],
    hint: feels[o.feel].hint,
    label: feels[o.feel].label,
    results: (g) => {
      score = total(g)
      return `<h2>Lab heist</h2>${twistPlate(g)}<div class="total">${score} <small>PTS</small></div>
 <p>${titles[g.mode!]} · ${g.setup} setup + ${g.bonus} bonus</p>
 ${o.before ? `<p class="before">The same vault paid <b>${o.before.score}</b> with ${feels[o.before.feel].name}.</p>` : ''}
 <div class="actions">${button('frame:again', icon('RotateCcw') + ` Again${feel === 'today' ? '' : `<small>${feels[feel].short}</small>`}`, 'red')}</div>
 ${other ? `<div class="actions">${button('frame:other', `<span>Same vault, other feel<small>Played with ${feels[o.feel].name}. Next: ${feels[other].name}.</small></span>`, 'otherfeel')}</div>` : ''}
 <div class="actions three">${button('frame:pick', o.twist ? 'Another twist' : 'Pick a twist')}${button('frame:back', 'Back to the game')}</div>
 <h3>Score breakdown</h3>${lines(g)}
 <p class="fine">Off the books. No chips moved and no record kept.</p>`
    },
    on: {
      again: () => cabinet.play(labHeist(cabinet, list, { twist: o.twist, feel })),
      other: () =>
        other &&
        cabinet.play(
          labHeist(cabinet, list, { twist: o.twist, feel: other, seed, before: { feel: o.feel, score } }),
        ),
      pick: list,
      back: cabinet.home,
    },
  }
}
