// npm run doors             how often each room pays what a heist still needs
// npm run doors -- --write  replace src/games/odds.json with what was counted
//
// The doors and the guide print these odds, so they are counted and never felt.
import { writeFileSync } from 'node:fs'
import { initPhysics } from '../src/physics'
import { titles, type Mode } from '../src/rules'
import { venues } from '../src/tricks'
import { levels, place, plays } from '../src/games/odds'
import { dice, heists, nudged, paying, ready, room } from './blind'
await initPhysics()

const R = dice(20261225)
const rooms: Record<string, number[]> = {}
for (const venue of venues.keys()) {
  const all = heists(venue)
  for (const mode of Object.keys(titles) as Mode[])
    for (let tags = 0; tags < 10; tags++) {
      const key = place(mode, venue, tags),
        from = ready(all, mode, tags)
      // At some locations no four drops miss every symbol.
      if (rooms[key] || !from.length) continue
      const pays = Array.from({ length: plays }, () => room(mode, from, R)).sort((a, b) => b - a)
      rooms[key] = levels.map((level) => pays[Math.ceil(level * plays) - 1])
    }
}

const table = { plays, rooms, spin: paying(), nudge: nudged() }
if (process.argv.includes('--write')) {
  writeFileSync('src/games/odds.json', JSON.stringify(table) + '\n')
  console.log('src/games/odds.json rewritten. Run npx prettier --write on it.\n')
}
const need = [200, 400, 600, 800, 1000, 1200]
console.log(`${plays} plays a room. How often each pays at least this much, in percent:\n`)
console.log(`| Room, location, tags | ${need.join(' | ')} | Half pay |`)
console.log('|---|' + '---:|'.repeat(need.length + 1))
for (const [key, pays] of Object.entries(rooms)) {
  const share = (n: number) => +(100 * (levels[pays.findIndex((paid) => paid >= n)] ?? 0)).toFixed(1)
  console.log(`| ${key} | ${need.map(share).join(' | ')} | ${pays[levels.indexOf(0.5)]} |`)
}
const { cup, points } = table.nudge
console.log(`\nA spin with nothing held pays ${(100 * table.spin).toFixed(1)}% of the time.`)
console.log('Nudges that end in a cup further that way, the other way, in the same cup:')
for (const [i, { name }] of venues.entries()) console.log(`${name}: ${cup[i].join(', ')}.`)
console.log(`Points up, down, same: ${points.join(', ')}.`)
