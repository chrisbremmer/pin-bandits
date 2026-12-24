import test from 'node:test'
import assert from 'node:assert/strict'
import {drive,traffic} from '../src/games/chase'
import {decode,encode} from '../src/challenge'
import {advance} from '../src/rules'
import {initPhysics} from '../src/physics'

test('three distinct, replayable chase branches with turbo and roadblocks', async()=>{
 await initPhysics()
 let g=decode('#pb3.0.2363akz')
 const seed=g.seed
 const {replay}=await import('../src/challenge')
 g=advance(replay(g).at(-2)!,{type:'chase'})
 assert.throws(()=>advance(g,{type:'steer',lane:3}))
 for(const turn of [0,1,2]){
   const {block,cache}=traffic(seed,g.route)
   assert.equal(drive(seed,g.route,block,true).points,0)
   const lane=turn===0?3-block-cache:cache
   g=advance(g,{type:'steer',lane})
 }
 assert.equal(g.bonus,95+235+145)
 assert.equal(g.phase,'done')
 assert.deepEqual(decode(encode(g)).events,g.events)
})
test('nudges stay in the action log',async()=>{
 await initPhysics()
 for(const d of ['!5','!f']){
   const url='#pb3.0.'+d+'363akz'
   assert.equal(encode(decode(url)),url)
 }
})
