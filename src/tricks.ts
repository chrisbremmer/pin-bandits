// Trigger pins share the same collision body as a regular pin. Locations alter
// the pin lattice itself and the physical response, never the destination cup.
import type {Pin,Point} from './physics'

export type Kind='split'|'blast'|'cannon'|'portal'|'vortex'|'chip'|'nudge'
export type Impact = Point & { frame:number,kind:Kind, points:number, to?: Point }
export type Branch = {start:number,frames:Point[],cup:number,value:number}

export const venues=[
 {ink:'#06444d',dark:'#072638',light:'#00b69e',accent:'#ffbf48'},
 {ink:'#521354',dark:'#1e1547',light:'#fe449e',accent:'#35f9ff'},
 {ink:'#035476',dark:'#032637',light:'#49d1ff',accent:'#ffd95c'},
 {ink:'#0c4c39',dark:'#032735',light:'#91ff64',accent:'#dc74ff'},
 {ink:'#7f2011',dark:'#400d21',light:'#ff6125',accent:'#ffe163'},
]
export const site=(seed:number)=>(seed>>>0)%venues.length
export function machine(pin:Pin, venue:number): Kind|undefined{
 if (pin.id>=0) return
 const {x,y}=pin
 if(y===287){
   if(x===238||x===362)return 'split'
   if(x===52||x===486)return venue===2?'cannon':venue===3?'portal':'blast'
 }
 if (y===483){
   if(x===238||x===362)return venue===3?'portal':venue===2?'vortex':venue===1?'chip':'blast'
   if(x===114||x===486)return venue===2?'cannon':venue===3?'vortex':venue===4?'blast':'split'
 }
 if(y===238 && (x===83||x===455))return venue===4?'blast':venue===1?'chip':undefined
 return
}
export function layout(pins:Pin[],venue:number):Pin[]{
 if(!venue)return pins
 // Keep each bank's tagged posts and machines in register, flex the nickel rows.
 return pins.map(p=>{
  if(p.id>=0||machine(p,venue)||p.y<230||p.y>560)return p
  const sign=p.x<300?1:-1
  if(venue===1)return {...p,y:p.y+(p.x%4===1?8:-5)}
  if(venue===2)return {...p,x:p.x+sign*9}
  if(venue===3)return {...p,x:p.x-sign*8,y:p.y+5}
  return {...p,x:p.x+sign*5,y:p.y-6}
 })
}
// The neon marker sweeps from cup to cup on the same 120Hz clock as the ball.
export const multiplier=(step:number,frame:number)=> (step*2+Math.floor(frame/55))%7
