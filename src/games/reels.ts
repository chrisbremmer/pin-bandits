import { draw } from './setup'

const strip = 'MSBMBSMWSB'

export function payline(row: string[]) {
  const symbol = row.find((s) => s !== 'W') ?? 'W'
  const miss = row.findIndex((s) => s !== 'W' && s !== symbol)
  const length = miss < 0 ? 5 : miss
  const base = [0, 0, 0, 60, 100, 160][length]
  const points = base * (row.slice(0, length).includes('W') ? 2 : 1)
  return { length, points }
}

export function spin(seed: number, stage: string, turn: number, previous: string[][], hold = -1) {
  const stops = Array.from({ length: 5 }, (_, i) => draw(seed, stage, turn, i, strip.length))
  const reels = [0, 1, 2].map((row) =>
    stops.map((stop, col) => {
      if (col === 2 && stage === 'motherlode') return 'W'
      if (col === hold) return previous[row][col]
      return strip[(stop + row) % strip.length]
    }),
  )
  const awards = reels.map(payline)
  return { reels, lines: awards.map((line) => line.points), five: awards.some((line) => line.length === 5) }
}

export type Cascade={grid:string[][], lines:number[], expanded:number}

// Each cleared symbol leaves a hole. Keep surviving symbols in their relative
// order and fill from above using coordinates independent of the render clock.
export function tumble(seed:number,stage:string,turn:number,initial:string[][]){
 let grid=initial.map(row=>[...row])
 const rounds:Cascade[]=[]
 for(let level=0;level<3;level++){
   const expanded=level===0&&stage==='reels' ? grid[1].findIndex((s,c)=>s==='W'&&grid.some(row=>row[c]!=='W')) : -1
   if(expanded>=0) for(const row of grid)row[expanded]='W'
   const wins=grid.map(payline)
   rounds.push({grid,lines:wins.map(w=>w.points),expanded})
   if(!wins.some(w=>w.points)||stage!=='reels'||level===2)break
   const next=grid.map(row=>[...row])
   for(let c=0;c<5;c++){
     const kept=grid.flatMap((row,r)=>wins[r].points&&wins[r].length>c?[]:[row[c]])
     const missing=3-kept.length
     for(let r=0;r<3;r++)next[r][c]=r<missing?strip[draw(seed,'gravity'+level,turn,c*3+r,strip.length)]:kept[r-missing]
   }
   grid=next
 }
 return rounds
}
