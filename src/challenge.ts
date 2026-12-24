import { advance, start, type Action, type Game, type Mode } from './rules'

// Each character is a discrete input, never a score or an RNG outcome.
// Keep the version tied to the physics, schedule, tables and action mapping.
export const version = 'pb3'
const alphabet = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ-_~!'
const doors: Mode[] = ['getaway', 'reels', 'dynamite', 'diamond', 'wheel', 'motherlode']
const table: Action[] = []
for (let lane = 0; lane < 5; lane++) for (const rail of [-1, 1]) table.push({ type: 'drop', lane, rail })
for (const mode of doors) table.push({ type: 'choose', mode })
table.push({ type: 'quiet' })
for (let gold = -1; gold < 7; gold++)
  for (const wide of [false, true])
    for (const rail of [-1, 1]) {
      table.push(gold < 0 ? { type: 'volley', wide, rail } : { type: 'volley', wide, rail, gold })
    }
for (let hold = -1; hold < 5; hold++) table.push(hold < 0 ? { type: 'spin' } : { type: 'spin', hold })
for (let index = 0; index < 9; index++) table.push({ type: 'pick', index })
table.push({ type: 'respin' }, { type: 'wheel' })

// Escape the last alphabet character for action variants. Older runs use pb2.
const extra:Action[]=[{type:'wheel'},{type:'chase'}]
for(let lane=0;lane<3;lane++) extra.push({type:'steer',lane})
for(const nudge of [-1,1]) for(let lane=0;lane<5;lane++) for(const rail of [-1,1]) extra.push({type:'drop',lane,rail,nudge})
function code(a: Action): string {
  switch (a.type) {
    case 'chase': return '!1'
    case 'steer': return '!'+alphabet[2+a.lane]
    case 'drop':
      if(a.nudge) return '!'+alphabet[5+Number(a.nudge===1)*10+a.lane*2+Number(a.rail===1)]
      return alphabet[a.lane * 2 + Number(a.rail === 1)]
    case 'choose':
      return alphabet[10 + doors.indexOf(a.mode)]
    case 'quiet':
      return alphabet[16]
    case 'volley':
      return alphabet[17 + 4 * ((a.gold ?? -1) + 1) + 2 * Number(a.wide) + Number(a.rail === 1)]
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

export function encode(g: Game): string {
  if (g.practice || g.phase !== 'done') throw new Error('Finish a regular heist to share')
  // End on a letter so chat clients keep punctuation in the action log.
  return '#' + version + '.' + g.seed.toString(36) + '.' + g.actions.map(code).join('') + 'z'
}

export function decode(hash: string): Game {
  if (hash.length > 40) throw new Error('Challenge too long')
  const parts = /^#pb3\.([0-9a-z]{1,7})\.([0-9a-zA-Z_~!-]{6,24})z$/.exec(hash)
  if (!parts) throw new Error('Unknown challenge format')
  const seed = parseInt(parts[1], 36)
  let g = start(seed)
  for(let i=0;i<parts[2].length;i++){
    const token=parts[2][i]
    const a=token==='!'?extra[alphabet.indexOf(parts[2][++i])]:table[alphabet.indexOf(token)]
    if(!a)throw Error('Invalid input')
    g=advance(g,a)
  }
  if (g.phase !== 'done' || encode(g) !== hash) throw new Error('Incomplete challenge')
  return g
}

export function replay(g: Game): Game[] {
  let frame = start(g.seed, g.practice ? g.mode! : undefined)
  const frames = [frame]
  for (const a of g.actions) {
    frame = advance(frame, a)
    frames.push(frame)
  }
  return frames
}
