// Coordinates in cabinet pixels. The display scales this immutable 600×720 world.
import { type Branch,type Impact,layout,machine,site,multiplier } from './tricks'
import RAPIER from '@dimforge/rapier2d-compat'

export type Point = { x: number; y: number }
export type Pin = Point & { r: number; id: number }
export type Path = {
  triggers: Impact[]
  branches: Branch[]
  gate: number
  tricks: number
  value: number
  cup: number
  hits: number[]
  frames: Point[]
  contacts: { frame: number; pin: Pin }[]
}
export const lanes = [100, 200, 300, 400, 500]
export const cups = [100, 50, 20, 10, 20, 50, 100]
export const radius = 12
export const fps = 120
export const railY = 410
export const tilt = 0.26
export const railHalf = 78
export const pins: Pin[] = []

for (let row = 0; row < 10; row++) {
  const y = 140 + row * 49
  for (let x = row % 2 ? 52 : 21; x < 600; x += 62) {
    if (x < 30 || x > 570) continue
    const dx = Math.abs(x - 300)
    if (dx < 120 && Math.abs(y - railY) < 40) continue
    if (row === 4 && [114, 300, 486].some((center) => Math.abs(center - x) < 50)) continue
    const isGem = (row === 1 || row === 9) && [114, 300, 486].includes(x)
    pins.push({ x, y, r: isGem ? 20 : 6, id: isGem ? (x - 114) / 62 + (row === 9 ? 2 : 0) : -1 })
  }
}
for (const [i, x] of [114, 300, 486].entries()) pins.push({ x, y: 336, r: 20, id: i * 3 + 1 })

let ready: Promise<void> | undefined
export function initPhysics(): Promise<void> {
  return (ready ??= RAPIER.init())
}

// Each position shifts the five top deflector pins together.
// Columns 0–3 setup, 4–6 precision, 7 chase, 8 gold.
export const schedules = [
  [-16, 7, -11, 6, 10, -10, -18, 3, -16],
  [4, -15, 8, -13, -18, 14, 18, 12, 13],
  [12, -13, 5, -8, 7, -3, 18, -14, 5],
  [-14, 6, -3, 12, -15, 17, 9, 12, 9],
  [-11, 10, -7, 8, 4, -16, 18, -7, 18],
  [5, -4, 14, -16, -3, 11, -16, -4, 16],
]
export function shift(seed: number, step: number): number {
  return schedules[(seed >>> 0) % schedules.length][step]
}
export function deflectors(delta: number): Pin[] {
  return lanes.map((x) => ({ x: x + delta, y: 89, r: 8, id: -1 }))
}


export const layouts=Array.from({length:5},(_,venue)=>layout(pins,venue))
export function simulate(delta:number,lane:number,rail:number,seed=0,step=0,nudge=0,spawn?:Point & {vx:number,at:number}):Path{
  const venue=site(seed)
  const powered=step<4&&!spawn
  const neon=venue===1&&step<4
  const offset=spawn?.at??0

  const world = new RAPIER.World({ x: 0, y: [2200,2200,1940,1380,2470][venue] })
  world.timestep = 1 / fps
  world.lengthUnit = 32
  const queue = new RAPIER.EventQueue(true)
  try {
    const map = new Map<number, Pin>()
    function anchor(desc: RAPIER.ColliderDesc, pin?: Pin) {
      const obj = world.createCollider(desc.setRestitution(0.51).setFriction(0.09))
      if (pin) map.set(obj.handle, pin)
    }
    const C = RAPIER.ColliderDesc
    for (const p of [...deflectors(delta), ...layouts[venue]]) anchor(C.ball(p.r).setTranslation(p.x, p.y), p)
    for (const x of [-8, 608]) anchor(C.cuboid(8, 360).setTranslation(x, 360))
    for (let i = 1; i < 7; i++) anchor(C.capsule(32, 4).setTranslation((i * 600) / 7, 667))
    anchor(
      C.capsule(railHalf, 7)
        .setTranslation(300, railY)
        .setRotation(rail * tilt - Math.PI / 2),
    )
    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic().setTranslation(spawn?.x??lanes[lane],spawn?.y??46).setLinvel(spawn?.vx??0,spawn?120:80).setCcdEnabled(true),
    )
    const ball = world.createCollider(
      C.ball(radius)
        .setFriction(0.09)
        .setRestitution(0.51)
        .setActiveEvents(RAPIER.ActiveEvents.COLLISION_EVENTS),
      body,
    )
    const hits = new Set<number>()
    const frames: Point[] = [body.translation()]
    const contacts: Path['contacts'] = []

    const triggers:Impact[]=[], branches:Branch[]=[]
    const spent=new Set<Pin>()
    let gate=0,split=false
    for (let frame = 1; frame <= fps * 12; frame++) {
      world.step(queue)
      const pt = body.translation()
      frames.push(pt)
      if(powered && !gate && pt.y>=298){
        gate=frame
        if(nudge){
          const velocity=body.linvel()
          body.setLinvel({x:nudge*370+velocity.x*.35,y:Math.max(40,velocity.y*.62)},true)
          triggers.push({...pt,kind:'nudge',frame,points:0,to:{x:pt.x+nudge*72,y:pt.y}})
        }
      }
      // Break perfect symmetry on a balanced peg using a visible, deterministic
      // cabinet shake. This only runs after 3/4 second in the same spot.
      if(frame>90 && frame%30===0 && [30,60,90].every(i=>Math.abs(pt.x-frames[frame-i].x)+Math.abs(pt.y-frames[frame-i].y)<6)){
        body.setLinvel({x:pt.x>300?-173:173,y:98},true)
      }
      const triggered:Pin[]=[]
      queue.drainCollisionEvents((a, b, start) => {
        if (!start) return
        const pin = map.get(a === ball.handle ? b : a)
        if (!pin) return
        if (pin.id >= 0) hits.add(pin.id)
        contacts.push({ frame, pin })
        if(powered&&machine(pin,venue)&&!spent.has(pin))triggered.push(pin)
      })

      for(const pin of triggered){
        if(spent.has(pin))continue
        const kind=machine(pin,venue)!
        const direction=pin.x<300?1:-1
        const event: Impact={frame,kind,x:pin.x,y:pin.y,points:0}
        spent.add(pin)
        if(kind==='split'){
          if(split)continue
          split=true
          for(const vx of [-285,285]){
            const child=simulate(delta,lane,rail,seed,step,0,{...pt,vx,at:frame})
            branches.push({start:frame,frames:child.frames,cup:child.cup,value:child.value})
            contacts.push(...child.contacts.map(c=>({...c,frame:frame+c.frame})))
          }
        }else if(kind==='portal'){
          const destination={x:600-pin.x,y:pin.y+27}
          event.to=destination
          body.setTranslation(destination,true)
          body.setLinvel({x:-direction*120,y:180},true)
          event.points=25
        }else if(kind==='vortex'){
          body.setLinvel({x:direction*365,y:-262},true)
          event.points=25
        }else if(kind==='blast'||kind==='cannon'){
          body.setLinvel({x:direction*(kind==='cannon'?500:328),y:kind==='cannon'?-330:-178},true)
          event.points=10
          // Break three nearby nickel pegs in a travelling chain reaction.
          const nearby=layouts[venue].filter(q=>q.id<0&&!machine(q,venue)&&!spent.has(q))
          const dist=(q:Pin)=>(q.x-pin.x)**2+(q.y-pin.y)**2
          nearby.sort((a,b)=>dist(a)-dist(b))
          for (const [i,q] of nearby.slice(0,3).entries()){
            spent.add(q)
            triggers.push({frame:frame+5*(i+1),kind:'chip',points:10,x:q.x,y:q.y})
            const h=[...map].find(([,value])=>value===q)?.[0]
            if(h!==undefined)world.removeCollider(world.getCollider(h),true)
          }
        }else if(kind==='chip'){event.points=35}
        triggers.push(event)
      }
      if (pt.y >= 658){
        const cup=Math.floor((pt.x * 7)/600)
        const value=cups[cup]*(neon&&multiplier(step,frame+offset)===cup?2:1)
        const tricks=value-cups[cup]+triggers.reduce((n,e)=>n+e.points,0)+branches.reduce((n,b)=>n+b.value,0)
        contacts.sort((a,b)=>a.frame-b.frame)
        return {cup,hits:[...new Set(contacts.filter(c=>c.pin.id>=0).map(c=>c.pin.id))],frames,contacts,triggers,branches,tricks,gate,value}
      }
    }
    throw Error('Unresolved drop ' + [delta, lane, rail].join('/'))
  } finally {
    queue.free()
    world.free()
  }
}

// The same physical shot recurs across different boards and rematches.
// No rendering data, tags or timing can change a collider.
const paths = new Map<string, Path>()
export function shoot(seed: number, step: number, lane: number, rail: number,nudge=0): Path {
  if (
    ![-1,0,1].includes(nudge) || (step>=4&&nudge!==0) ||
    !Number.isInteger(step) ||
    step < 0 ||
    step > 8 ||
    !Number.isInteger(lane) ||
    lane < 0 ||
    lane > 4 ||
    Math.abs(rail) !== 1
  )
    throw RangeError('Invalid shot')
  const delta = shift(seed, step)
  const key = [site(seed),step,delta, lane, rail,nudge].join('/')
  let path = paths.get(key)
  if (!path) {
    path = simulate(delta, lane, rail,seed,step,nudge)
    paths.set(key, path)
  }
  return path
}
