import {traffic,drive,districts,laneNames} from '../games/chase'
import {frame,readout,type Mount,type Reveal} from './common'
import './chase.css'

function vehicle(color:string,police=false){
 return `<svg aria-hidden="true" viewBox="0 0 74 100"><rect x="3" y="12" width="68" height="79" rx="14" fill="#060813"/>
 <rect x="9" y="4" width="56" height="91" rx="14" fill="${color}" stroke="#ffcea4" stroke-width="2"/>
 <path d="M15 32Q37 24 59 32L55 44H19ZM18 65H56L60 75H14Z" fill="#061e33" stroke="#ffd499" stroke-width="2"/>
 <path d="M18 9H56M14 16H60M13 84H61" stroke="#fff8c4" stroke-width="3"/>
 <rect x="16" y="49" width="42" height="10" fill="${police?'#219bff':'#872515'}"/>
 <rect x="37" y="49" width="21" height="10" fill="${police?'#ff324b':'#ffbc46'}"/>
 <path d="M16 88H28M46 88H58" stroke="#ff5314" stroke-width="6"/></svg>`
}
export const chase:Mount=(host,g,act)=>{
 const {block,cache,district}=traffic(g.seed,g.route)
 const prev=g.route.at(-1)??1
 frame(host,'pb-pursuit','Police Pursuit',districts[district]+' · Fork '+(g.route.length+1)+'/3 '+(g.turbo?'· Turbo +90':''),`
 <div class="pb-road r${district}" style="--lane:${prev}">
 ${laneNames.map((name,i)=>`<div class="pb-asphalt"><div class="pb-cargo ${i===block?'barrier':i===cache?'loot':'nitro'}">${i===block?'STOP':i===cache?'$':'»'}</div></div>`).join('')}
 <div class="pb-coupe">${vehicle('#dd371e')}</div>
 <div class="pb-patrol">${vehicle('#e8e6db',true)}</div>
 </div>
 <p class="pb-guide">Avoid STOP • Turbo adds 90 on the next clear turn.</p>
 <div class="pb-forks">${laneNames.map((name,lane)=>{
  const outcome=drive(g.seed,g.route,lane,g.turbo)
  return `<button data-lane="${lane}">${name}<b>${outcome.blocked?'Roadblock':'+'+outcome.points+(outcome.turbo?' • Turbo':'')}</b></button>`
 }).join('')}</div>`)
 host.querySelectorAll<HTMLButtonElement>('.pb-forks button').forEach((el,lane)=>el.onclick=()=>act({type:'steer',lane}))
}
export const speed:Reveal=async(host,before,after,wait)=>{
 const lane=after.route.at(-1)!
 const road=host.querySelector<HTMLElement>('.pb-road')!
 const leg=drive(before.seed,before.route,lane,before.turbo)
 road.style.setProperty('--lane',String(lane))
 road.classList.add('pb-rush')
 if(!await wait(540))return
 road.classList.add(leg.blocked?'crunch':'clear')
 readout(host,leg.blocked?'Roadblock · No points':(leg.turbo?'Turbo ready':'Clean escape')+' +'+leg.points)
 await wait(700,true)
}
