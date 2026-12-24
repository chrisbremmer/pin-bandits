import {draw} from './setup'

export const districts = ['Docks', 'Old Town', 'Skyway']
export const laneNames = ['Alley', 'Bridge', 'Tunnel']

// The road forks after each turn. Every driving choice is untimed and replayable.
// Taking the highlighted shortcut banks more now, but costs the next turbo.
export function traffic(seed:number, route:number[]){
 const branch=route.reduce((n,i)=>n*3+i+1,0)
 const block=draw(seed,'barrier',route.length,branch,3)
 const cache=(block+1+draw(seed,'cache',route.length,branch,2))%3
 const district=((route.at(-1)??0)+route.length)%3
 return {block,cache,district}
}
export function drive(seed:number,route:number[],lane:number,turbo:boolean){
 const road=traffic(seed,route)
 const blocked=lane===road.block,shortcut=lane===road.cache
 const points=blocked?0:(shortcut?145:95)+(turbo?90:0)
 return {points,turbo:!blocked&&!shortcut,blocked,shortcut}
}
