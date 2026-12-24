import test from 'node:test'
import assert from 'node:assert/strict'
import {tumble} from '../src/games/reels'
import {start,advance} from '../src/rules'
test('center wild expands, paying cells tumble, held state stays immutable',()=>{
 const input=['MSMBS','MWMBS','BSBBM'].map(row=>[...row])
 const result=tumble(32,'reels',0,input)
 assert.equal(result[0].expanded,1)
 assert.deepEqual(result[0].lines,[120,120,200])
 assert.ok(result.length>1&&result.length<=3)
 assert.equal(input[0][1],'S')
 assert.deepEqual(result,tumble(32,'reels',0,input))
 assert.equal(tumble(32,'wheel',0,input).length,1)
 for(let i=0;i<100;i++){
   const g=advance(start(i,'reels'),{type:'spin'})
   assert.equal(g.bonus,g.stages.flatMap(s=>s.lines).reduce((a,b)=>a+b,0))
 }
})
