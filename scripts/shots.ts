// npm run shots   rebuild worker/shots.json from the physics
import { writeFileSync } from 'node:fs'
import { version } from '../src/challenge'
import { initPhysics, shoot } from '../src/physics'
import { boards, pack, place } from '../worker/shots'
await initPhysics()
const shots: string[] = []
for (let seed = 0; seed < boards; seed++)
  for (let step = 0; step < 9; step++)
    for (const nudge of step < 4 ? [0, 1, -1] : [0])
      for (let lane = 0; lane < 5; lane++)
        for (const rail of [-1, 1])
          shots[place(seed, step, lane, rail, nudge)] = pack(shoot(seed, step, lane, rail, nudge))
writeFileSync('worker/shots.json', JSON.stringify({ version, shots: shots.join(' ') }) + '\n')
console.log(shots.length + ' shots')
