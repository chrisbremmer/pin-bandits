// The stand-ins: who they are, how well they play and how they keep hours.
// scripts/standins.ts seats them in any league, server/demo.mjs in the demo's.

// How many shots a player can tell apart before dropping, as in scripts/economy.ts.
export const skills = { Newcomer: 1, Regular: 2, Sharp: 4 }
// `inside` is when a stand-in comes back for the inside job: `early` as soon
// as the crew has routes to read, `late` once a real player has been in, so
// that player's drops can be the ones repeated. `off` is days missed in seven:
// a week's take is the best four, so the table should show that gaps are free.
export const cast: {
  name: string
  skill: keyof typeof skills
  inside: 'early' | 'late' | 'never'
  off: number
}[] = [
  { name: 'Mabel', skill: 'Sharp', inside: 'early', off: 1 },
  { name: 'Otis', skill: 'Regular', inside: 'early', off: 2 },
  { name: 'Pearl', skill: 'Newcomer', inside: 'never', off: 0 },
  { name: 'Gus', skill: 'Regular', inside: 'late', off: 3 },
  { name: 'Dot', skill: 'Sharp', inside: 'late', off: 1 },
  { name: 'Lefty', skill: 'Newcomer', inside: 'never', off: 2 },
]
export const home = 'Night Shift'
/** Each takes their own days off, the same ones however often it is asked. */
export const onDuty = (n: number, seat: number) => (n * 3 + seat * 2) % 7 >= cast[seat].off
