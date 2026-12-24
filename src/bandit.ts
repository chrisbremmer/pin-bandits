import './bandit.css'
import outfits from './media/outfits.webp'

// The raccoon is one flat illustration per pose. A small shader bends that
// drawing like a rubber-hose puppet: the paw on the ledge stays planted while
// the body squashes, the head tips on its neck, the tail trails behind and the
// eyes blink. Springs drive the pose, so every reaction overshoots and settles.
export type Mood = 'idle' | 'aim' | 'watch' | 'tag' | 'wince' | 'cheer' | 'jackpot' | 'nudge'
export interface Look {
  phase: string
  venue?: number
  outfit?: string
}

const W = 768,
  H = 512
// Room around the drawing for hops and stretches, as a share of its size.
const PAD_X = 0.2,
  PAD_Y = 0.26

interface Rig {
  src: string
  cell: [number, number, number, number]
  /** Height of the ledge line, everything below it is nailed down. */
  base: number
  /** The planted paw. */
  hand: number
  neck: [number, number]
  head: [number, number, number, number]
  tail: [number, number, number]
  root: [number, number]
  prop: [number, number, number]
  eyes: [number, number, number][]
  /** Where a speech burst fits without hiding the face. */
  talk: [number, number]
}
const atlas = (src: string, col: number, y: number, rest: Omit<Rig, 'src' | 'cell'>): Rig => ({
  src,
  cell: [col * W, y, W, H],
  ...rest,
})
const crew = (col: number, y: number, rest: Partial<Rig> & Pick<Rig, 'prop' | 'eyes'>) =>
  atlas('/crew.webp', col, y, {
    base: y ? 461 : 450,
    hand: 318,
    neck: [410, 290],
    head: [430, 150, 210, 170],
    tail: [125, 325, 150],
    root: [215, 430],
    talk: [140, 80],
    ...rest,
  })
const costume = (col: number, y: number, rest: Partial<Rig> & Pick<Rig, 'prop' | 'eyes'>) =>
  atlas(outfits, col, y, {
    base: 456,
    hand: 292,
    neck: [420, 300],
    head: [430, 145, 210, 175],
    tail: [100, 315, 145],
    root: [190, 425],
    talk: [118, 74],
    ...rest,
  })
const rigs: Record<string, Rig> = {
  lookout: {
    src: '/lookout.webp',
    cell: [0, 0, 1536, 1024],
    base: 450,
    hand: 336,
    neck: [492, 292],
    head: [545, 175, 225, 165],
    tail: [112, 350, 140],
    root: [215, 430],
    prop: [690, 240, 90],
    eyes: [
      [527, 177, 32],
      [609, 206, 26],
    ],
    talk: [160, 92],
  },
  driver: {
    src: '/driver.webp',
    cell: [0, 0, 1536, 1024],
    base: 500,
    hand: 440,
    neck: [455, 205],
    head: [478, 105, 165, 115],
    tail: [235, 170, 150],
    root: [330, 270],
    prop: [640, 340, 1],
    eyes: [
      [490, 118, 25],
      [551, 133, 20],
    ],
    talk: [120, 70],
  },
  reels: crew(0, 0, {
    prop: [650, 230, 110],
    eyes: [
      [441, 178, 28],
      [518, 207, 23],
    ],
  }),
  dynamite: crew(1, 0, {
    prop: [487, 312, 120],
    eyes: [
      [444, 180, 27],
      [526, 205, 22],
    ],
  }),
  diamond: crew(0, 500, {
    prop: [610, 215, 120],
    eyes: [[441, 190, 29]],
  }),
  wheel: crew(1, 500, {
    head: [425, 130, 215, 200],
    prop: [670, 275, 120],
    eyes: [
      [420, 215, 27],
      [487, 238, 21],
    ],
    talk: [110, 90],
  }),
  showman: costume(0, 0, {
    prop: [645, 230, 100],
    eyes: [
      [478, 166, 26],
      [548, 180, 17],
    ],
  }),
  pirate: costume(1, 0, {
    head: [450, 145, 235, 185],
    prop: [700, 200, 200],
    eyes: [[493, 215, 32]],
    talk: [106, 74],
  }),
  astronaut: costume(0, 512, {
    head: [440, 160, 215, 200],
    neck: [410, 330],
    prop: [645, 270, 120],
    eyes: [
      [487, 173, 29],
      [547, 185, 14],
    ],
    talk: [118, 60],
  }),
  imp: costume(1, 512, {
    prop: [690, 200, 190],
    eyes: [
      [497, 191, 30],
      [551, 200, 15],
    ],
    tail: [120, 270, 170],
    talk: [112, 52],
  }),
}
// The wardrobe reads its portraits from here, so the offline build carries each
// picture only once.
document.documentElement.style.setProperty('--pw-outfits', `url("${outfits}")`)
document.documentElement.style.setProperty('--pw-crew', `url("${rigs.reels.src}")`)
document.documentElement.style.setProperty('--pw-overalls', `url("${rigs.lookout.src}")`)
const costumes = new Set(['showman', 'pirate', 'astronaut', 'imp'])
const crewArt: Record<string, string> = {
  getaway: 'driver',
  gold: 'driver',
  chase: 'driver',
  reels: 'reels',
  dynamite: 'dynamite',
  diamond: 'diamond',
  wheel: 'wheel',
  gild: 'wheel',
}
const choose = ({ phase, outfit }: Look) =>
  outfit && costumes.has(outfit) ? outfit : (crewArt[phase] ?? 'lookout')

// ---- pose ----------------------------------------------------------------
// Every channel is a damped spring: [rest, stiffness, damping].
const channels = {
  hop: [0, 210, 13],
  slide: [0, 170, 17],
  wide: [1, 260, 12],
  tall: [1, 260, 12],
  sy: [1, 230, 13],
  bend: [0, 150, 10],
  duck: [0, 330, 22],
  rot: [0, 170, 10],
  hx: [0, 190, 12],
  hy: [0, 210, 11],
  tail: [0, 90, 6],
  px: [0, 200, 10],
  py: [0, 200, 10],
  lid: [1, 420, 30],
} as const
type Channel = keyof typeof channels
type Pose = Record<Channel, number>
const names = Object.keys(channels) as Channel[]
const rest = () => Object.fromEntries(names.map((n) => [n, channels[n][0]])) as Pose

/** Timed targets in ms. Values are held until a later beat changes them. */
type Beat = [number, Partial<Pose>]
const settle = rest()
const acts: Record<Exclude<Mood, 'idle'>, { beats: Beat[]; hold?: boolean }> = {
  // Leans in with narrowed eyes, an ear to the steel.
  aim: {
    hold: true,
    beats: [
      [0, { sy: 0.95, bend: -0.2, rot: -0.07, lid: 1 }],
      [110, { sy: 1.02, bend: 0.42, rot: 0.07, hx: 7, hy: 2, tail: 0.1, lid: 1.5, px: 5 }],
    ],
  },
  // Follows the ball, wide-eyed and still.
  watch: {
    hold: true,
    beats: [
      [0, { sy: 0.93, lid: 1.2 }],
      [90, { sy: 1.035, bend: 0.22, rot: -0.04, hx: 3, hy: -4, tail: -0.12, lid: 0.8 }],
    ],
  },
  // A quick perk of the head.
  tag: {
    beats: [
      [0, { sy: 0.92, hy: 6, lid: 1.4 }],
      [60, { sy: 1.08, hy: -12, rot: -0.09, lid: 0.68, tail: -0.22, py: -10 }],
      [230, settle],
    ],
  },
  // Pulls back, squints, then peeks out again.
  wince: {
    beats: [
      [0, { sy: 1.04, bend: 0.12, lid: 0.8 }],
      [80, { sy: 0.89, bend: -0.8, rot: -0.15, hx: -14, hy: 12, lid: 7, tail: 0.26, px: -8, py: 6 }],
      [520, { sy: 0.92, bend: -0.35, rot: -0.09, hx: -5, hy: 7, lid: 1.8 }],
      [860, settle],
    ],
  },
  // Anticipation, one good hop, landing squash.
  cheer: {
    beats: [
      [0, { sy: 0.8, hy: 12, lid: 1.8, tail: 0.24, py: 16 }],
      [
        130,
        { sy: 1.11, hop: -46, tall: 1.03, wide: 0.98, hy: -14, rot: -0.12, lid: 0.72, tail: -0.36, py: -30 },
      ],
      [300, { sy: 0.86, hop: 0, tall: 0.93, wide: 1.06, hy: 8, rot: 0.06, lid: 1, tail: 0.24, py: 8 }],
      [430, { sy: 1.05, tall: 1, wide: 1, rot: 0.1, hy: -4, lid: 3.4, tail: -0.12, py: -8 }],
      [820, settle],
    ],
  },
  // Double take, two hops and a happy sway.
  jackpot: {
    beats: [
      [0, { sy: 0.9, bend: -0.3, lid: 6, hy: 8 }],
      [170, { sy: 1.1, bend: 0.1, lid: 0.55, hy: -10, rot: -0.1, tail: -0.3 }],
      [420, { sy: 0.74, tall: 0.92, wide: 1.07, hy: 16, lid: 2, tail: 0.3, py: 20 }],
      [560, { sy: 1.13, hop: -78, tall: 1.05, wide: 0.96, hy: -18, lid: 0.6, tail: -0.45, py: -40 }],
      [760, { sy: 0.8, hop: 0, tall: 0.9, wide: 1.09, hy: 12, lid: 1, tail: 0.3, py: 14 }],
      [900, { sy: 1.14, hop: -44, tall: 1.05, wide: 0.96, hy: -12, rot: -0.14, tail: -0.35, py: -30 }],
      [1080, { sy: 0.88, hop: 0, tall: 0.95, wide: 1.05, rot: 0.1, lid: 4.5, tail: 0.25, py: 8 }],
      [1280, { sy: 1.03, tall: 1, wide: 1, bend: 0.4, rot: 0.12, tail: -0.2, py: -6 }],
      [1560, { bend: -0.35, rot: -0.12, tail: 0.2 }],
      [1840, settle],
    ],
  },
  // A shoulder into the cabinet.
  nudge: {
    beats: [
      [0, { sy: 0.92, bend: -0.7, rot: -0.1, lid: 3 }],
      [90, { sy: 1.03, bend: 1.3, rot: 0.1, slide: 24, hx: 12, tail: -0.35, lid: 5, px: 14 }],
      [230, { bend: -0.25, slide: -5, lid: 1.2, tail: 0.15 }],
      [380, settle],
    ],
  },
}

// ---- puppet shader -------------------------------------------------------
const vertex = `#version 300 es
in vec2 a; out vec2 p; uniform vec4 view;
void main(){ gl_Position=vec4(a*2.-1.,0.,1.); p=view.xy+vec2(a.x,1.-a.y)*view.zw; }`
// Works backwards from each screen pixel to the drawing, undoing one bend at a
// time from the outside in.
const fragment = `#version 300 es
precision highp float;
in vec2 p; out vec4 color;
uniform sampler2D art; uniform float base, hand;
uniform vec4 head; uniform vec2 neck, root; uniform vec3 tail, prop; uniform vec3 eyes[2];
uniform vec4 whole; uniform vec4 body; uniform vec4 nod; uniform vec3 follow; uniform vec4 glow;
vec2 turn(vec2 q, vec2 c, float a){ float s=sin(a), k=cos(a); q-=c; return c+vec2(k*q.x+s*q.y,k*q.y-s*q.x); }
float near(vec2 q, vec2 c, vec2 r, float a, float b){ return 1.-smoothstep(a,b,length((q-c)/r)); }
void main(){
  vec2 q=p; vec2 floorAt=vec2(384.,490.);
  q=(q-floorAt-whole.xy)/whole.zw+floorAt;
  if(q.y<base){
    float h=base-q.y;
    float up=smoothstep(0.,70.,h);
    q.y=base-h/body.x-body.z;
    h=base-q.y;
    q.x=hand+(q.x-hand)*mix(1.,body.w,up);
    q.x-=body.y*62.*pow(h/400.,1.7);
    float w=near(q,head.xy,head.zw,.55,1.35);
    vec2 r=q; r-=nod.yz*w; r=turn(r,neck,nod.x*w); q=r;
    w=near(q,tail.xy,vec2(tail.z),.45,1.15);
    q=turn(q,root,follow.x*w);
    w=near(q,prop.xy,vec2(prop.z),.3,1.1);
    q-=follow.yz*w;
    for(int i=0;i<2;i++){
      vec3 e=eyes[i]; if(e.z<1.) continue;
      vec2 d=q-e.xy; w=near(q,e.xy,vec2(e.z)*vec2(1.5,1.35),.62,1.);
      if(nod.w>1.) d.y=mix(d.y,clamp(d.y*nod.w,-e.z*1.06,e.z*1.06),w);
      else d*=mix(1.,nod.w,w);
      q=e.xy+d;
    }
  }
  vec2 uv=q/vec2(768.,512.);
  if(uv.x<.001||uv.y<.001||uv.x>.999||uv.y>.999) discard;
  // Fixed gradients: the bends would otherwise pick blurry mips at the seams.
  color=textureGrad(art,uv,dFdx(p)*.62/vec2(768.,512.),dFdy(p)*.62/vec2(768.,512.));
  // Venue light catches the edges that already carry a printed rim.
  float lum=dot(color.rgb,vec3(.3,.5,.2));
  color.rgb+=glow.rgb*glow.a*lum*color.a*(.35+.65*smoothstep(150.,700.,q.x));
  color.rgb=min(color.rgb,vec3(color.a));
  color*=smoothstep(-150.,-90.,p.x)*(1.-smoothstep(858.,918.,p.x));
}`
const uniforms = [
  'view',
  'base',
  'hand',
  'head',
  'neck',
  'root',
  'tail',
  'prop',
  'eyes',
  'whole',
  'body',
  'nod',
  'follow',
  'glow',
] as const

interface Stage {
  canvas: HTMLCanvasElement
  put(id: string, art: HTMLCanvasElement): void
  has(id: string): boolean
  draw(id: string, pose: Pose, glow: number[]): void
}
function glStage(onLost: () => void): Stage | undefined {
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, powerPreference: 'low-power' })
  if (!gl) return
  const program = gl.createProgram()!
  for (const [type, text] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, text)
    gl.compileShader(s)
    gl.attachShader(program, s)
  }
  gl.bindAttribLocation(program, 0, 'a')
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return
  gl.useProgram(program)
  const at = Object.fromEntries(uniforms.map((n) => [n, gl.getUniformLocation(program, n)])) as Record<
    (typeof uniforms)[number],
    WebGLUniformLocation
  >
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
  gl.uniform4f(at.view, -PAD_X * W, -PAD_Y * H, W * (1 + 2 * PAD_X), H * (1 + 2 * PAD_Y))
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  const textures = new Map<string, WebGLTexture>()
  canvas.addEventListener('webglcontextlost', onLost, { once: true })
  return {
    canvas,
    has: (id) => textures.has(id),
    put(id, art) {
      const t = gl.createTexture()!
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, art)
      gl.generateMipmap(gl.TEXTURE_2D)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
      textures.set(id, t)
    },
    draw(id, o, glow) {
      const r = rigs[id]
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.bindTexture(gl.TEXTURE_2D, textures.get(id)!)
      gl.uniform1f(at.base, r.base)
      gl.uniform1f(at.hand, r.hand)
      gl.uniform4fv(at.head, r.head)
      gl.uniform2fv(at.neck, r.neck)
      gl.uniform2fv(at.root, r.root)
      gl.uniform3fv(at.tail, r.tail)
      gl.uniform3fv(at.prop, r.prop)
      gl.uniform3fv(at.eyes, [...r.eyes[0], ...(r.eyes[1] ?? [0, 0, 0])])
      gl.uniform4f(at.whole, o.slide, o.hop, o.wide, o.tall)
      gl.uniform4f(at.body, Math.max(0.5, o.sy), o.bend, Math.max(0, o.duck), Math.sqrt(Math.max(0.5, o.sy)))
      gl.uniform4f(at.nod, o.rot, o.hx, o.hy, Math.max(0.5, o.lid))
      gl.uniform3f(at.follow, o.tail, o.px, o.py)
      gl.uniform4fv(at.glow, glow)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    },
  }
}
/** Without WebGL the same springs move the whole drawing with a transform. */
function plainStage(): Stage {
  const canvas = document.createElement('canvas')
  const arts = new Map<string, HTMLCanvasElement>()
  let drawn = ''
  canvas.style.transformOrigin = `50% ${((PAD_Y + 0.9) / (1 + 2 * PAD_Y)) * 100}%`
  return {
    canvas,
    has: (id) => arts.has(id),
    put: (id, art) => void arts.set(id, art),
    draw(id, o) {
      const key = id + canvas.width
      if (key !== drawn) {
        const c = canvas.getContext('2d')!,
          w = canvas.width / (1 + 2 * PAD_X),
          h = canvas.height / (1 + 2 * PAD_Y)
        c.clearRect(0, 0, canvas.width, canvas.height)
        c.imageSmoothingQuality = 'high'
        c.drawImage(arts.get(id)!, w * PAD_X, h * PAD_Y, w, h)
        drawn = key
      }
      const y = ((o.hop + o.duck * 0.2) / H / (1 + 2 * PAD_Y)) * 100
      canvas.style.transform = `translate(${(o.slide / W) * 70}%,${y}%) skewX(${-(o.bend * 7 + o.rot * 14)}deg) scale(${o.wide / Math.sqrt(Math.max(0.5, o.sy))},${o.tall * o.sy})`
    },
  }
}

const images = new Map<string, Promise<HTMLImageElement>>()
function picture(src: string) {
  let p = images.get(src)
  if (!p) {
    p = (async () => {
      const i = new Image()
      i.decoding = 'async'
      i.src = src
      await i.decode()
      return i
    })()
    p.catch(() => images.delete(src))
    images.set(src, p)
  }
  return p
}

// ---- accents -------------------------------------------------------------
const ink = '#120a10'
const words = {
  cheer: ['Swell!', 'Nifty!', 'Hot dog!', 'Easy!', 'Jeepers!'],
  jackpot: ['Holy moly!', 'We’re rich!', 'Jackpot!'],
  wince: ['Rats!', 'Yikes!'],
}
const spikes = (rx: number, ry: number, n: number) =>
  Array.from({ length: n * 2 }, (_, i) => {
    const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2,
      k = i % 2 ? 0.8 : 1 + 0.09 * Math.sin(i * 2.7)
    return (i ? 'L' : 'M') + (Math.cos(a) * rx * k).toFixed(1) + ' ' + (Math.sin(a) * ry * k).toFixed(1)
  }).join('') + 'Z'
const star = (r: number) =>
  `M0 ${-r}Q${r * 0.13} ${-r * 0.13} ${r} 0Q${r * 0.13} ${r * 0.13} 0 ${r}Q${-r * 0.13} ${r * 0.13} ${-r} 0Q${-r * 0.13} ${-r * 0.13} 0 ${-r}Z`

export function createBandit(host: HTMLElement) {
  // Take over the old portrait pair wherever the caller keeps it.
  const old = host.matches('.bandit') ? host : host.querySelector<HTMLElement>('.bandit:not(.special)')
  host.querySelectorAll('.bandit.special').forEach((x) => x.remove())
  const root = old && !(old instanceof HTMLImageElement) ? old : document.createElement('div')
  root.className = 'bandit'
  root.setAttribute('aria-hidden', 'true')
  if (old && old !== root) old.replaceWith(root)
  else if (!old) host.append(root)
  root.innerHTML = `<div class="bandit-stage"><svg class="bandit-ink" viewBox="0 0 ${W} ${H}"></svg></div>`
  const box = root.firstElementChild as HTMLElement
  const marks = box.firstElementChild as unknown as SVGSVGElement

  let stage: Stage
  let now = '',
    want = 'lookout',
    mood: Mood = 'idle',
    glow = [1, 0.8, 0.45, 0]
  let beats: Beat[] = [],
    began = 0,
    ends = 0,
    last = 0,
    frame = 0,
    timer = 0,
    seen = true,
    scale = 0.4,
    said = 0,
    blink = 2.4,
    flick = 4
  const pose = rest(),
    speed = Object.fromEntries(names.map((n) => [n, 0])) as Pose,
    goal = rest()

  const still = () => {
    const app = root.closest('#app')
    return app ? app.classList.contains('still') : matchMedia('(prefers-reduced-motion:reduce)').matches
  }
  function mount(next: Stage) {
    stage?.canvas.remove()
    stage = next
    box.prepend(stage.canvas)
  }
  mount(
    glStage(() => {
      // A phone may reclaim the context; carry on with the simple puppet.
      mount(plainStage())
      now = ''
      measure()
      void swap()
    }) ?? plainStage(),
  )

  function measure() {
    const w = box.clientWidth
    if (!w) return
    scale = w / W
    const d = Math.min(2.5, devicePixelRatio || 1)
    const cw = Math.round(w * (1 + 2 * PAD_X) * d),
      ch = Math.round(((w * H) / W) * (1 + 2 * PAD_Y) * d)
    if (stage.canvas.width !== cw || stage.canvas.height !== ch) {
      stage.canvas.width = cw
      stage.canvas.height = ch
      paint()
    }
  }
  function paint() {
    if (now && stage.has(now)) stage.draw(now, pose, glow)
  }
  async function load(id: string) {
    const r = rigs[id]
    const i = await picture(r.src)
    if (stage.has(id)) return
    const c = document.createElement('canvas')
    const k = r.cell[2] > W ? 1.5 : 1
    c.width = W * k
    c.height = H * k
    const x = c.getContext('2d')!
    x.imageSmoothingQuality = 'high'
    x.drawImage(i, ...r.cell, 0, 0, c.width, c.height)
    stage.put(id, c)
  }
  async function swap() {
    const id = want
    if (id === now) return
    try {
      await load(id)
    } catch {
      return // Keep the drawing we have.
    }
    if (id !== want || id === now) return
    if (!now || still()) {
      now = id
      calm()
      paint()
      wake()
      return
    }
    // Duck behind the ledge and pop back up in the new clothes.
    const away = now === 'driver' ? { slide: 900 } : { duck: 470 }
    Object.assign(goal, away)
    began = performance.now()
    beats = []
    ends = 0
    wake()
    setTimeout(
      () => {
        if (want !== id) {
          Object.assign(goal, settle)
          void swap()
          return
        }
        now = id
        calm()
        if (id === 'driver') {
          pose.slide = -760
          speed.slide = 1500
          pose.bend = -0.8
        } else {
          pose.duck = 380
          pose.sy = 0.9
        }
        Object.assign(goal, settle)
        if (mood !== 'idle') play(mood)
        wake()
      },
      now === 'driver' ? 260 : 170,
    )
  }
  function calm() {
    Object.assign(pose, settle)
    Object.assign(goal, settle)
    for (const n of names) speed[n] = 0
  }

  // Drawn "on twos" at rest, every frame while acting.
  function wake() {
    if (frame || document.hidden || !seen) return
    clearTimeout(timer)
    timer = 0
    frame = requestAnimationFrame(tick)
  }
  function tick(t: number) {
    frame = 0
    if (still()) {
      calm()
      paint()
      return
    }
    const dt = Math.min(0.05, last ? (t - last) / 1000 : 0.016)
    last = t
    while (beats.length && t - began >= beats[0][0]) Object.assign(goal, beats.shift()![1])
    if (ends && t > ends) {
      ends = 0
      mood = 'idle'
    }
    // Breath, blinks and a tail flick keep the resting pose alive.
    const s = t / 1000,
      quiet = !beats.length && !ends
    const breath = Math.sin(s * 2.1),
      sway = Math.sin(s * 0.9)
    blink -= dt
    flick -= dt
    let lid = goal.lid
    if (quiet && blink < 0) {
      lid = 9
      if (blink < -0.11) blink = 2.2 + Math.random() * 3.4
    }
    if (quiet && flick < 0) {
      speed.tail += (Math.random() < 0.5 ? -1 : 1) * 2.6
      flick = 4 + Math.random() * 5
    }
    let energy = 0
    for (let left = dt; left > 0; left -= 1 / 120) {
      const h = Math.min(left, 1 / 120)
      for (const n of names) {
        const [, k, c] = channels[n]
        const aim =
          n === 'lid'
            ? lid
            : n === 'sy'
              ? goal.sy + breath * 0.012
              : n === 'hy'
                ? goal.hy - breath * 1.6
                : n === 'tail'
                  ? goal.tail + sway * 0.045 + pose.bend * -0.08
                  : n === 'rot'
                    ? goal.rot + sway * 0.012
                    : goal[n]
        speed[n] += ((aim - pose[n]) * k - speed[n] * c) * h
        pose[n] += speed[n] * h
      }
    }
    for (const n of names)
      energy +=
        Math.abs(speed[n]) *
        (channels[n][0] === 1 || n === 'rot' ? 60 : n === 'tail' || n === 'bend' ? 30 : 1)
    if (now === 'driver') pose.tall += Math.sin(s * 31) * 0.0035
    paint()
    if (beats.length || energy > 14 || lid !== goal.lid) frame = requestAnimationFrame(tick)
    else {
      timer = window.setTimeout(wake, now === 'driver' ? 40 : 66)
    }
  }

  function play(next: Exclude<Mood, 'idle'>, side = 1) {
    const act = acts[next]
    began = performance.now()
    beats = act.beats.map(([at, o]) => [
      at,
      side < 0
        ? {
            ...o,
            bend: -(o.bend ?? 0),
            slide: -(o.slide ?? 0),
            rot: -(o.rot ?? 0),
            hx: -(o.hx ?? 0),
            px: -(o.px ?? 0),
          }
        : { ...o },
    ])
    ends = act.hold ? 0 : began + act.beats.at(-1)![0] + 420
  }

  // ---- inked accents
  function mark(html: string, x: number, y: number, frames: Keyframe[], ms: number, delay = 0, cls = '') {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g')
    g.setAttribute('transform', `translate(${x} ${y})`)
    if (cls) g.setAttribute('class', cls)
    g.innerHTML = '<g>' + html + '</g>'
    marks.append(g)
    const inner = g.firstElementChild as SVGGElement
    const done = () => g.remove()
    if (still() || !inner.animate) {
      if (delay) return done()
      setTimeout(done, 1000)
      return
    }
    const a = inner.animate(frames, { duration: ms, delay, fill: 'both', easing: 'linear' })
    a.onfinish = done
    a.oncancel = done
  }
  const spring = (turn = 0): Keyframe[] => [
    {
      transform: `scale(0) rotate(${turn - 14}deg)`,
      opacity: 1,
      offset: 0,
      easing: 'cubic-bezier(.2,.9,.3,1)',
    },
    { transform: `scale(1.16) rotate(${turn + 4}deg)`, offset: 0.12, easing: 'ease-in-out' },
    { transform: `scale(.95) rotate(${turn - 1}deg)`, offset: 0.2, easing: 'ease-in-out' },
    { transform: `scale(1) rotate(${turn}deg)`, offset: 0.27 },
    { transform: `scale(1) rotate(${turn}deg)`, opacity: 1, offset: 0.86, easing: 'ease-in' },
    { transform: `scale(.7) rotate(${turn + 6}deg)`, opacity: 0, offset: 1 },
  ]
  function say(kind: keyof typeof words) {
    marks.querySelector('.bandit-say')?.remove()
    const text = words[kind][said++ % words[kind].length]
    const r = rigs[want]
    // Lettering keeps a readable size when the portrait is thumb-sized.
    const size = Math.max(58, Math.min(100, 14.5 / scale)),
      rx = Math.max(118, text.length * size * 0.27 + size * 0.7),
      ry = size * 1.12
    const x = Math.min(r.talk[0], r.head[0] - r.head[2] * 0.72 - rx * 0.86),
      y = Math.max(ry * 0.72, r.talk[1])
    const shape = spikes(rx, ry, 11)
    const fill = kind === 'wince' ? '#d9ecec' : kind === 'jackpot' ? '#ffd45f' : '#fff0c4'
    mark(
      `<path d="M${rx * 0.3} ${ry * 0.45}L${rx * 0.98} ${ry * 1.18}L${rx * 0.68} ${ry * 0.2}Z" fill="${fill}" stroke="${ink}" stroke-width="13" stroke-linejoin="round"/>
       <path d="${shape}" transform="translate(7 9)" fill="${ink}"/>
       <path d="${shape}" fill="${fill}" stroke="${ink}" stroke-width="10" stroke-linejoin="round"/>
       <path d="M${rx * 0.36} ${ry * 0.42}L${rx * 0.86} ${ry * 1.02}L${rx * 0.62} ${ry * 0.24}Z" fill="${fill}"/>
       <text text-anchor="middle" y="${size * 0.33}" font-size="${size}" fill="#c12a14">${text}</text>`,
      x,
      y,
      spring(-7),
      kind === 'jackpot' ? 1700 : 1250,
      still() ? 0 : kind === 'jackpot' ? 420 : 150,
      'bandit-say',
    )
  }
  function ticks() {
    const r = rigs[want],
      x = r.head[0] + 40,
      y = r.head[1] - r.head[3] * 0.72
    ;[-34, 0, 34].forEach((a, i) => {
      const line = `<g transform="rotate(${a})"><path d="M0 0L-9 -52Q0 -64 9 -52Z" transform="translate(0 -26)" fill="#fff0c4" stroke="${ink}" stroke-width="9" stroke-linejoin="round" paint-order="stroke"/></g>`
      mark(
        line,
        x,
        y,
        [
          { transform: 'scale(.2)', opacity: 1, easing: 'cubic-bezier(.1,.9,.3,1)' },
          { transform: 'scale(1.1)', opacity: 1, offset: 0.4 },
          { transform: 'scale(1.25)', opacity: 0 },
        ],
        380,
        i * 22 * Number(!still()),
      )
    })
  }
  function sweat() {
    const r = rigs[want]
    const drop = `<path d="M0 -36C8 -14 22 -2 22 14A22 22 0 0 1 -22 14C-22 -2 -8 -14 0 -36Z" fill="#8fe3f2" stroke="${ink}" stroke-width="8"/><path d="M-9 12Q-9 22 1 25" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/>`
    mark(
      drop,
      r.head[0] - r.head[2] * 0.92,
      r.head[1] - 20,
      [
        { transform: 'translateY(-26px) scale(.3)', opacity: 1, easing: 'cubic-bezier(.2,.9,.3,1)' },
        { transform: 'translateY(0) scale(1.1)', opacity: 1, offset: 0.25 },
        { transform: 'translateY(8px) scale(1)', opacity: 1, offset: 0.55, easing: 'ease-in' },
        { transform: 'translateY(90px) scale(.9,1.15)', opacity: 0 },
      ],
      900,
      80 * Number(!still()),
    )
  }
  function sparkles(n: number) {
    const r = rigs[want]
    const spots = [
      [r.head[0] + 175, r.head[1] - 95, 46],
      [r.prop[0] + 30, r.prop[1] - 70, 34],
      [r.head[0] - 215, r.head[1] + 70, 30],
      [r.head[0] + 235, r.head[1] + 40, 26],
      [r.tail[0] - 40, r.tail[1] - 130, 34],
    ].slice(0, n)
    spots.forEach(([x, y, s], i) =>
      mark(
        `<path d="${star(s)}" fill="#fff3bd" stroke="${ink}" stroke-width="8" stroke-linejoin="round" paint-order="stroke"/><circle r="${s * 0.16}" fill="#fff"/>`,
        x,
        y,
        [
          { transform: 'scale(0) rotate(-40deg)', opacity: 1, easing: 'cubic-bezier(.2,.9,.3,1)' },
          { transform: 'scale(1.15) rotate(8deg)', opacity: 1, offset: 0.35 },
          { transform: 'scale(.95) rotate(14deg)', opacity: 1, offset: 0.65, easing: 'ease-in' },
          { transform: 'scale(0) rotate(50deg)', opacity: 1 },
        ],
        720,
        still() ? 0 : 160 + i * 130,
      ),
    )
  }
  function shove(side: number) {
    const r = rigs[want]
    const x = side > 0 ? 40 : 730
    mark(
      [0, 1, 2]
        .map(
          (i) =>
            `<path d="M0 ${i * 54}H${-side * (70 + (i % 2) * 44)}" stroke="${ink}" stroke-width="19" stroke-linecap="round"/><path d="M0 ${i * 54}H${-side * (70 + (i % 2) * 44)}" stroke="#ffe0a0" stroke-width="9" stroke-linecap="round"/>`,
        )
        .join(''),
      x,
      r.head[1] + 40,
      [
        {
          transform: `translateX(${-side * 30}px) scaleX(.3)`,
          opacity: 1,
          easing: 'cubic-bezier(.1,.9,.3,1)',
        },
        { transform: 'translateX(0) scaleX(1)', opacity: 1, offset: 0.5 },
        { transform: `translateX(${side * 24}px) scaleX(.5)`, opacity: 0 },
      ],
      360,
    )
  }

  new ResizeObserver(measure).observe(box)
  new IntersectionObserver((e) => {
    seen = e.at(-1)!.isIntersecting
    if (seen) {
      last = 0
      wake()
    }
  }).observe(box)
  document.addEventListener('visibilitychange', () => {
    last = 0
    if (!document.hidden) wake()
  })
  measure()
  // Have the common poses ready before their phase arrives.
  const idle = window.requestIdleCallback ?? ((f: () => void) => setTimeout(f, 400))
  picture(rigs.lookout.src).catch(() => {})
  setTimeout(
    () =>
      idle(() => {
        for (const id of ['driver', 'reels', 'dynamite', 'diamond', 'wheel'])
          idle(() => {
            load(id).catch(() => {})
          })
      }),
    1500,
  )

  return {
    el: root,
    show(look: Look & { tint?: string }) {
      want = choose(look)
      root.dataset.pose = want
      const hex = look.tint ?? ['#ffc774', '#ff4fc0', '#4fd8e8', '#9dff57', '#ff6a24'][look.venue ?? 0]
      const n = parseInt((hex ?? '#ffc774').slice(1), 16)
      glow = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, look.venue ? 0.18 : 0.08]
      if (want !== now) void swap()
      else paint()
    },
    /** `side` is only read by nudge: -1 left, 1 right. */
    react(next: Mood, side = 1) {
      // Rapid tags must not restart a bigger moment.
      if (next === 'tag' && (mood === 'cheer' || mood === 'jackpot')) return
      const repeat = next === mood && next !== 'idle' && ends && performance.now() - began < 130
      if (repeat) return
      mood = next
      if (next === 'idle') {
        beats = []
        ends = 0
        Object.assign(goal, settle)
      } else {
        play(next, next === 'nudge' && side < 0 ? -1 : 1)
        if (next === 'tag') ticks()
        if (next === 'nudge') shove(side < 0 ? -1 : 1)
        if (next === 'wince') {
          sweat()
          if (Math.random() < 0.5) say('wince')
        }
        if (next === 'cheer') {
          say('cheer')
          sparkles(2)
        }
        if (next === 'jackpot') {
          say('jackpot')
          sparkles(5)
        }
      }
      if (!still()) wake()
    },
  }
}
export type Bandit = ReturnType<typeof createBandit>
