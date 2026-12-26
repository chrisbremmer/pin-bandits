import { advance, start, type Action, type Game, type Mode } from './rules'

// Each character is a discrete input, never a score or an RNG outcome.
// Keep the version tied to the physics, schedule, tables and action mapping.
export const version = 'pb3'
export const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_~!'
const doors: Mode[] = ['getaway', 'reels', 'dynamite', 'diamond', 'wheel', 'motherlode']
export const table: Action[] = []
for (let lane = 0; lane < 5; lane++) for (const rail of [-1, 1]) table.push({ type: 'drop', lane, rail })
for (const mode of doors) table.push({ type: 'choose', mode })
table.push({ type: 'quiet' })
for (const wide of [false, true]) for (const rail of [-1, 1]) table.push({ type: 'volley', wide, rail })
// These 28 slots held volleys that named their own gilded cup. The pour is a
// separate input now, so they stay empty and decode as invalid.
table.length = 49
for (let hold = -1; hold < 5; hold++) table.push(hold < 0 ? { type: 'spin' } : { type: 'spin', hold })
for (let index = 0; index < 9; index++) table.push({ type: 'pick', index })
table.push({ type: 'respin' }, { type: 'wheel' })

// The last alphabet character escapes to a second table for 2.0 inputs.
// Append only. Reordering either table breaks every shared code.
export const extra: Action[] = [{ type: 'wheel' }, { type: 'chase' }]
for (let lane = 0; lane < 3; lane++) extra.push({ type: 'steer', lane })
for (const nudge of [-1, 1])
  for (let lane = 0; lane < 5; lane++)
    for (const rail of [-1, 1]) extra.push({ type: 'drop', lane, rail, nudge })
for (let room = 0; room < 3; room++) extra.push({ type: 'tunnel', room })
for (let tool = 0; tool < 4; tool++) extra.push({ type: 'upgrade', tool })
for (let cup = 0; cup < 7; cup++) extra.push({ type: 'gild', cup })
export function code(a: Action): string {
  switch (a.type) {
    case 'chase':
      return '!1'
    case 'steer':
      return '!' + alphabet[2 + a.lane]
    case 'tunnel':
      return '!' + alphabet[25 + a.room]
    case 'upgrade':
      return '!' + alphabet[28 + a.tool]
    case 'gild':
      return '!' + alphabet[32 + a.cup]
    case 'drop':
      if (a.nudge) return '!' + alphabet[5 + Number(a.nudge === 1) * 10 + a.lane * 2 + Number(a.rail === 1)]
      return alphabet[a.lane * 2 + Number(a.rail === 1)]
    case 'choose':
      return alphabet[10 + doors.indexOf(a.mode)]
    case 'quiet':
      return alphabet[16]
    case 'volley':
      return alphabet[17 + 2 * Number(a.wide) + Number(a.rail === 1)]
    case 'spin':
      return alphabet[50 + (a.hold ?? -1)]
    case 'pick':
      return alphabet[55 + a.index]
    case 'respin':
      return alphabet[64]
    case 'wheel':
      return '!0'
  }
}

/** A run's inputs as text, and back. */
export const spell = (actions: Action[]) => actions.map(code).join('')
export function unspell(log: string): Action[] {
  const actions: Action[] = []
  for (let i = 0; i < log.length; i++) {
    const a = log[i] === '!' ? extra[alphabet.indexOf(log[++i])] : table[alphabet.indexOf(log[i])]
    if (!a) throw new Error('Invalid input')
    actions.push(a)
  }
  return actions
}

export function encode(g: Game): string {
  // A code names a board and its inputs. It has no room for house rules.
  if (g.twist) throw new Error('A heist with a twist has no challenge code')
  // Nor for physics. Whoever opens a code plays the printed board.
  if (g.physics) throw new Error('A heist on other physics has no challenge code')
  if (g.practice || g.phase !== 'done') throw new Error('Finish a regular heist to share')
  // End on a letter so chat clients keep punctuation in the action log.
  return '#' + version + '.' + g.seed.toString(36) + '.' + spell(g.actions) + 'z'
}

export const maxHash = 64
export function decode(hash: string): Game {
  if (hash.length > maxHash) throw new Error('Challenge too long')
  const old = /^#pb([0-9]+)\./.exec(hash)
  if (old && 'pb' + old[1] !== version) {
    throw new Error(
      Number(old[1]) < 3
        ? 'This challenge was made with an older version of the game'
        : 'Update the game to play this challenge',
    )
  }
  const parts = /^#pb3\.([0-9a-z]{1,7})\.([0-9a-zA-Z_~!-]{6,40})z$/.exec(hash)
  if (!parts) throw new Error('Unknown challenge format')
  let g = start(parseInt(parts[1], 36))
  for (const a of unspell(parts[2])) g = advance(g, a)
  // Re-encoding rejects non-canonical spellings of the same run.
  if (g.phase !== 'done' || encode(g) !== hash) throw new Error('Incomplete challenge')
  return g
}

export function replay(g: Game): Game[] {
  let frame = start(g.seed, g.practice ? g.mode! : undefined, g.twist, g.physics)
  const frames = [frame]
  for (const a of g.actions) {
    frame = advance(frame, a)
    frames.push(frame)
  }
  return frames
}
