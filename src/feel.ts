// The drop feel: how a drop handles in the prototypes. One setting, with a switch
// on the preview card and the same one in the Lab. Today's Vault has no part in
// it: that heist is always today's drop, without a line.
import { button } from './panels'

/** `short` fits the switch, `label` the scorebox. */
export const feels = {
  today: { short: 'Today’s', name: 'today’s drop', label: 'Lab heist', hint: '' },
  line: {
    short: 'Aim line',
    name: 'the aim line',
    label: 'Lab · aim line',
    hint: 'The aim line shows each chute’s first bounces.',
  },
  save: {
    short: 'Line + save',
    name: 'the aim line and the save',
    label: 'Lab · the save',
    hint: 'The line shows the first bounces. Two saves move a ball one cup over.',
  },
}
export type Feel = keyof typeof feels
const known = (f?: string | null): f is Feel => !!f && Object.hasOwn(feels, f)

export interface Memory {
  read(key: string): string | null | undefined
  save(key: string, value: string): void
  /** The switch was turned, or somebody came to #preview. The table is drawn again. */
  redraw(): void
}
const store = 'pb-feel'
// Without a visit to the preview the switch is the Lab's alone. It lasts as long
// as the page, and nothing is written down.
let page: Feel = 'today',
  memory: Memory | undefined
export const kept = () => !!memory
export function feel(): Feel {
  const f = memory?.read(store)
  return known(f) ? f : page
}
export function setFeel(f: string) {
  if (!known(f)) return
  page = f
  memory?.save(store, f)
  memory?.redraw()
}
/** Somebody has been to the preview: the switch is kept from now on, and starts on the aim line. */
export function keepFeel(m: Memory) {
  memory = m
  if (!known(m.read(store))) m.save(store, 'line')
}
/** The Job came with its aim line. Only a switch that is kept takes the line away. */
export const lined = () => !memory || feel() !== 'today'

/** The switch. `cmd` is whose buttons these are, and `words` says more on one than its short name. */
export const feelSwitch = (cmd: string, label: string, words: Partial<Record<Feel, string>> = {}) =>
  `<div class="feel" role="group" aria-label="${label}"><span>Drop feel</span>${(Object.keys(feels) as Feel[])
    .map((f) =>
      button(
        `${cmd}:feel-${f}`,
        words[f] ?? feels[f].short,
        f === feel() ? 'on' : '',
        `aria-pressed="${f === feel()}"`,
      ),
    )
    .join('')}</div>`
