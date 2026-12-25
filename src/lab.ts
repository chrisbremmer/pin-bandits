// The Lab: free heists that try one twist at a time, on a frame of their own.
import './lab.css'
import { button, icon, lines, total, twistPlate } from './panels'
import { titles } from './rules'
import { twists, type Twist } from './games/twist'
import type { Cabinet, Frame } from './frame'

export const closed = {
  stake: 'Finish your heist first. Your buy-in is on the table.',
  party: 'Finish the party round first. The table is waiting on you.',
}
/** The catalogue, or the reason the Lab is shut just now. */
export function labPanel(why: keyof typeof closed | '') {
  if (why) return `<h2>The Lab</h2><p>${closed[why]}</p>${button('close', 'Back to the heist', 'red')}`
  return `<h2>The Lab</h2><p>One rule bent per heist. No chips in, no chips out, nothing on the record.</p>
  ${button('job', `<span><b>The Job</b><small>Five vaults in a row, marks to aim at and a kit that grows.</small></span>${icon('Play')}`, 'jobcard')}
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
/** One free heist under a twist, on a new board. `list` opens the catalogue again. */
export function labHeist(twist: Twist, cabinet: Cabinet, list: () => void): Frame {
  return {
    seed: cabinet.seed(),
    twist,
    label: 'Lab heist',
    results: (g) => `<h2>Lab heist</h2>${twistPlate(g)}<div class="total">${total(g)} <small>PTS</small></div>
 <p>${titles[g.mode!]} · ${g.setup} setup + ${g.bonus} bonus</p>
 <div class="actions">${button('frame:again', icon('RotateCcw') + ' Again', 'red')}</div>
 <div class="actions three">${button('frame:pick', 'Another twist')}${button('frame:back', 'Back to the game')}</div>
 <h3>Score breakdown</h3>${lines(g)}
 <p class="fine">Off the books. No chips moved and no record kept.</p>`,
    on: {
      again: () => cabinet.play(labHeist(twist, cabinet, list)),
      pick: list,
      back: cabinet.home,
    },
  }
}
