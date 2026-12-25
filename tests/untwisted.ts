// Heists recorded on the rules as they stood before twists existed. The twist
// tests replay them: with no twist, the same inputs must still give the same
// ledger, the same challenge code and the same legal moves at every step.
//
// node --import tsx tests/untwisted.ts   records tests/untwisted.json again
// (then npm run format). Only do that with a new rules version in
// src/challenge.ts: until then a changed ledger is a broken promise.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { initPhysics, shoot } from '../src/physics'
import { supply } from '../src/shot'
import { advance, atTunnels, start, titles, unlocked, type Action, type Game, type Mode } from '../src/rules'
import { draw } from '../src/games/setup'
import { decode, encode, version } from '../src/challenge'

/** A challenge code, then digests of its checkpoints and of its legal moves. */
export type Run = [code: string, ledger: string, moves: string]
/** Practice has no code, so its inputs are written out. */
export type Practice = [seed: number, mode: Mode, actions: Action[], ledger: string, moves: string]
export interface Recorded {
  version: string
  runs: Run[]
  practice: Practice[]
}

/** Everything a game held before twists, in its own order. Paths are the
 * physics' business and far too heavy to keep. */
export const fields = [
  'seed',
  'practice',
  'phase',
  'mode',
  'setup',
  'bonus',
  'actions',
  'events',
  'step',
  'tags',
  'hits',
  'gold',
  'reels',
  'stages',
  'spins',
  'extra',
  'lamps',
  'safes',
  'chamber',
  'tunnel',
  'picks',
  'tray',
  'offer',
  'chase',
  'rings',
] as const

const sha = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)
const n = (size: number) => Array.from({ length: size }, (_, i) => i)
const modes = Object.keys(titles) as Mode[]

/** Every checkpoint of a run, first to last. */
export function frames(seed: number, practice: Mode | undefined, actions: Action[]): Game[] {
  const list = [start(seed, practice)]
  for (const a of actions) list.push(advance(list.at(-1)!, a))
  return list
}
export const ledger = (list: Game[]) => sha(JSON.stringify(list.map((g) => fields.map((k) => g[k]))))

/** Every input the game knows, whatever the phase. */
const inputs: Action[] = [
  ...n(5).flatMap((lane) =>
    [-1, 1].flatMap((rail) => [0, -1, 1].map((nudge): Action => ({ type: 'drop', lane, rail, nudge }))),
  ),
  ...modes.map((mode): Action => ({ type: 'choose', mode })),
  { type: 'quiet' },
  { type: 'chase' },
  ...n(3).map((lane): Action => ({ type: 'steer', lane })),
  ...[false, true].flatMap((wide) => [-1, 1].map((rail): Action => ({ type: 'volley', wide, rail }))),
  { type: 'spin' },
  ...n(5).map((hold): Action => ({ type: 'spin', hold })),
  ...n(9).map((index): Action => ({ type: 'pick', index })),
  ...n(3).map((room): Action => ({ type: 'tunnel', room })),
  ...n(4).map((tool): Action => ({ type: 'upgrade', tool })),
  { type: 'respin' },
  { type: 'wheel' },
  ...n(7).map((cup): Action => ({ type: 'gild', cup })),
]
/** Which inputs each checkpoint accepts. Legality never depends on where a
 * ball lands, so one dull shot stands in for all of them. */
export function moves(list: Game[]): string {
  supply(() => ({
    cup: 3,
    value: 10,
    tricks: 0,
    hits: [],
    gate: 0,
    triggers: [],
    branches: [],
    frames: [],
    contacts: [],
  }))
  try {
    return sha(
      list
        .map((g) =>
          inputs
            .map((a) => {
              try {
                advance(g, a)
                return 1
              } catch {
                return 0
              }
            })
            .join(''),
        )
        .join('/'),
    )
  } finally {
    supply(shoot)
  }
}

/** Every legal input at this checkpoint of the printed game. */
export function options(g: Game): Action[] {
  const rails = [-1, 1]
  switch (g.phase) {
    case 'setup':
      return n(5).flatMap((lane) =>
        rails.flatMap((rail) => [-1, 0, 1].map((nudge): Action => ({ type: 'drop', lane, rail, nudge }))),
      )
    case 'quiet':
      return n(5).flatMap((lane) => rails.map((rail): Action => ({ type: 'drop', lane, rail })))
    case 'doors':
      return unlocked(g.tags).map((mode) => ({ type: 'choose', mode }))
    case 'getaway':
    case 'gold': {
      const volleys = [false, true].flatMap((wide) =>
        rails.map((rail): Action => ({ type: 'volley', wide, rail })),
      )
      return g.phase === 'gold' ? volleys : [...volleys, { type: 'quiet' }, { type: 'chase' }]
    }
    case 'chase':
      return n(3).map((lane) => ({ type: 'steer', lane }))
    case 'reels':
      return g.spins && g.mode === 'reels'
        ? [{ type: 'spin' }, ...n(5).map((hold): Action => ({ type: 'spin', hold }))]
        : [{ type: 'spin' }]
    case 'dynamite':
      if (atTunnels(g)) return n(3).map((room) => ({ type: 'tunnel', room }))
      return (g.tunnel < 0 ? g.safes : g.chamber).flatMap((v, index) => (v ? [] : [{ type: 'pick', index }]))
    case 'diamond':
      return g.offer.length ? g.offer.map((tool) => ({ type: 'upgrade', tool })) : [{ type: 'respin' }]
    case 'wheel':
      return [{ type: 'wheel' }]
    case 'gild':
      return n(7).map((cup) => ({ type: 'gild', cup }))
    case 'done':
      return []
  }
}

type Policy = 'casual' | 'sharp' | 'tagger'
const rank: Mode[] = ['motherlode', 'reels', 'diamond', 'dynamite', 'wheel', 'getaway']
const played = new Map<string, number>()
const count = (key: string) => played.set(key, (played.get(key) ?? 0) + 1)

/** Casual takes any legal input. Sharp looks one step ahead for points and
 * doors. The tagger hunts symbols, then walks through whichever door has been
 * used least, so every room is in the record. */
function play(seed: number, practice: Mode | undefined, policy: Policy, run: number): Game {
  let g = start(seed, practice)
  const top = (list: Action[], worth: (after: Game) => number) =>
    list.map((a) => [worth(advance(g, a)), a] as const).reduce((a, b) => (b[0] > a[0] ? b : a))[1]
  for (let turn = 0; g.phase !== 'done'; turn++) {
    assert.ok(turn < 48)
    const legal = options(g)
    let a = legal[draw(seed, policy + '-walk', turn, run, legal.length)]
    if (policy !== 'casual' && g.phase === 'setup')
      a = top(legal, (h) =>
        policy === 'sharp'
          ? h.setup + 25 * h.tags.length + 20 * unlocked(h.tags).length
          : h.tags.length * 1000 + h.setup,
      )
    else if (policy === 'sharp' && g.phase === 'doors')
      a = { type: 'choose', mode: rank.find((m) => unlocked(g.tags).includes(m))! }
    else if (policy === 'tagger' && g.phase === 'doors')
      a = legal.reduce((x, y) => ((played.get(name(y)) ?? 0) < (played.get(name(x)) ?? 0) ? y : x))
    else if (policy === 'tagger' && g.phase === 'getaway' && !g.actions.some((x) => x.type === 'quiet'))
      a = { type: (played.get('quiet') ?? 0) <= (played.get('chase') ?? 0) ? 'quiet' : 'chase' }
    else if (policy === 'sharp' && g.phase !== 'getaway') a = top(legal, (h) => h.bonus)
    count(name(a))
    count(a.type)
    g = advance(g, a)
  }
  return g
}
const name = (a: Action) => Object.values(a).join('/')

async function record() {
  await initPhysics()
  const runs: Run[] = []
  const practice: Practice[] = []
  const policies: Policy[] = ['casual', 'sharp', 'tagger']
  for (let board = 0; board < 30; board++)
    for (const [i, policy] of policies.entries()) {
      // The board fixes the physics. The rest of the seed turns the rooms.
      const seed = board + 30 * (1009 + 7919 * (board * 3 + i))
      const code = encode(play(seed, undefined, policy, i))
      // The code spells each input one way, so the record is taken from it.
      const list = frames(seed, undefined, decode(code).actions)
      runs.push([code, ledger(list), moves(list)])
    }
  for (const [i, mode] of modes.entries())
    for (const k of [0, 1]) {
      const seed = 1000003 * (i + 1) + 7 * k
      const g = play(seed, mode, k ? 'sharp' : 'casual', k)
      const list = frames(seed, mode, g.actions)
      practice.push([seed, mode, g.actions, ledger(list), moves(list)])
    }
  for (const mode of modes) assert.ok(played.get('choose/' + mode)! >= 3, mode + ' is in the record')
  for (const type of inputs.map((a) => a.type)) assert.ok(played.get(type), type + ' is in the record')
  const text = JSON.stringify({ version, runs, practice } satisfies Recorded)
  writeFileSync(new URL('./untwisted.json', import.meta.url), text + '\n')
  console.log(runs.length + ' heists and ' + practice.length + ' practice runs recorded')
  console.log([...played].filter(([k]) => !k.includes('/') || k.startsWith('choose')).join('  '))
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await record()
