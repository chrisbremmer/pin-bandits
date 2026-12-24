import { align, cues, isCue, loop, render, type Cue, type CueName, type Foley } from './media/cues'

// Written this way Vite hashes the files online and embeds them in the portable
// build, while plain Node can still import the module for tests.
const files = {
  heist: new URL('./media/heist.mp3', import.meta.url).href,
  foley: new URL('./media/foley.mp3', import.meta.url).href,
}

// ---------------------------------------------------------------- pure helpers

export function dataBytes(url: string): ArrayBuffer | undefined {
  const cut = url.indexOf(',')
  if (!url.startsWith('data:') || cut < 0) return
  if (!/;base64$/i.test(url.slice(0, cut)))
    return new TextEncoder().encode(decodeURIComponent(url.slice(cut + 1))).buffer
  const text = atob(url.slice(cut + 1)),
    bytes = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i)
  return bytes.buffer
}

export interface Mood {
  low: number // rumble cut, Hz
  high: number // brightness, Hz
  tone: number // centre of the colour band, Hz
  color: number // its gain, dB
  gain: number
  echo: number // tape slap, 0..1
  sway: number // slow swell, 0..1
}
// Each venue plays the same record through a different room.
const rooms: Mood[] = [
  { low: 30, high: 7500, tone: 900, color: 0, gain: 1, echo: 0.04, sway: 0 },
  { low: 40, high: 11000, tone: 2200, color: 3, gain: 0.94, echo: 0.06, sway: 0 },
  { low: 30, high: 4200, tone: 420, color: 2.5, gain: 1.04, echo: 0.1, sway: 0.16 },
  { low: 110, high: 5200, tone: 1300, color: 4.5, gain: 0.98, echo: 0.3, sway: 0.07 },
  { low: 25, high: 2900, tone: 140, color: 3.5, gain: 1.02, echo: 0.12, sway: 0.04 },
]
// And each phase opens or closes the door on it.
const doors: Record<string, readonly [bright: number, gain: number]> = {
  setup: [0.85, 0.9],
  doors: [0.35, 0.72],
  quiet: [0.42, 0.8],
  getaway: [1.25, 1.05],
  chase: [1.35, 1.1],
  reels: [1.05, 0.92],
  gild: [0.8, 0.85],
  dynamite: [0.55, 0.82],
  diamond: [0.7, 0.86],
  wheel: [1.1, 0.95],
  gold: [1.4, 1.1],
  done: [0.5, 0.75],
}
export function moodOf(phase: string, venue: number): Mood {
  const room = rooms[Number.isInteger(venue) && rooms[venue] ? venue : 0]!
  const [bright, gain] = (Object.hasOwn(doors, phase) && doors[phase]) || [0.85, 0.9]
  return { ...room, high: Math.min(14000, room.high * bright), gain: room.gain * gain }
}

// Successive tags climb D minor pentatonic and then dance around the top.
const ladder = [0, 3, 5, 7, 10, 12]
export const climb = (count: number) =>
  2 ** (ladder[count < ladder.length ? count : 3 + ((count * 2) % 3)]! / 12)

// Below 0.8 the last stage is a straight wire; above, it bends towards 0.97.
export function saturate(v: number) {
  const a = Math.abs(v)
  return Math.sign(v) * (a < 0.8 ? a : 0.8 + 0.17 * Math.tanh((a - 0.8) / 0.17))
}

export interface Playing {
  name: string
  rank: number
  at: number
}
// Decide whether a cue may sound now, and which older voice has to make way.
export function admit(
  playing: readonly Playing[],
  name: string,
  cue: Pick<Cue, 'gap' | 'voices' | 'rank'>,
  now: number,
  limit = 16,
): { ok: boolean; steal?: Playing } {
  const same = playing.filter((v) => v.name === name)
  if (same.some((v) => now - v.at < cue.gap)) return { ok: false }
  // Quietest rank first, then the oldest within it.
  const spare = (list: readonly Playing[]) =>
    list.reduce<Playing | undefined>(
      (a, b) => (!a || b.rank < a.rank || (b.rank === a.rank && b.at < a.at) ? b : a),
      undefined,
    )
  if (same.length >= cue.voices) return cue.rank ? { ok: true, steal: spare(same) } : { ok: false }
  if (playing.length < limit) return { ok: true }
  const steal = cue.rank ? spare(playing.filter((v) => v.rank <= cue.rank)) : undefined
  return steal ? { ok: true, steal } : { ok: false }
}

// ----------------------------------------------------------------- preferences

const memory = new Map<string, string>()
function load(key: string) {
  let text = memory.get(key)
  try {
    text ??= localStorage.getItem(key) ?? undefined
  } catch {
    // Private windows and some file:// pages refuse storage.
  }
  return text !== 'off'
}
function save(key: string, on: boolean) {
  memory.set(key, on ? 'on' : 'off')
  try {
    localStorage.setItem(key, on ? 'on' : 'off')
  } catch {
    // The choice still holds for this visit.
  }
}

// ----------------------------------------------------------------------- mixer

interface Voice extends Playing {
  source: AudioBufferSourceNode
  gain: GainNode
}
type Rig = ReturnType<typeof wire>

export const levels = { music: 0.33, effects: 1 }

// Exported so an OfflineAudioContext can measure exactly what players hear.
export function wire(ctx: BaseAudioContext) {
  const gain = (value: number, to?: AudioNode | AudioParam) => {
    const node = ctx.createGain()
    node.gain.value = value
    if (to) node.connect(to as AudioNode)
    return node
  }
  const out = ctx.createWaveShaper()
  out.curve = Float32Array.from({ length: 4097 }, (_, i) => saturate((i / 2048 - 1) * 2))
  out.connect(ctx.destination)
  // The shaper's curve spans -2..2, so nothing real ever reaches its ends.
  const trim = gain(0.5, out)
  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -9
  limiter.knee.value = 6
  limiter.ratio.value = 12
  limiter.attack.value = 0.003
  limiter.release.value = 0.16
  // Browsers add make-up gain of (1 / gain at full scale)^0.6, which measures as
  // 3.75 dB for these settings. Take it back out.
  const makeup = gain(10 ** (-3.75 / 20), trim)
  limiter.connect(makeup)
  // A limiter fed pure silence goes to sleep and swallows the next click as it
  // wakes. A -100 dB offset keeps it listening.
  const awake = ctx.createConstantSource()
  awake.offset.value = 1e-5
  awake.connect(limiter)
  awake.start()
  const effects = gain(levels.effects, limiter)
  const music = gain(0, limiter) // toggle and fades
  const duck = gain(1, music)
  const level = gain(1, duck)
  const color = ctx.createBiquadFilter()
  color.type = 'peaking'
  color.Q.value = 0.8
  color.connect(level)
  const high = ctx.createBiquadFilter()
  high.type = 'lowpass'
  high.Q.value = 0.5
  high.connect(color)
  const low = ctx.createBiquadFilter()
  low.type = 'highpass'
  low.Q.value = 0.5
  low.connect(high)
  // A dotted-eighth slap at the loop's own 120 bpm.
  const slap = ctx.createDelay(1)
  slap.delayTime.value = 0.375
  const damp = ctx.createBiquadFilter()
  damp.type = 'bandpass'
  damp.frequency.value = 900
  damp.Q.value = 0.5
  const echo = gain(0, slap)
  const again = gain(0.35, slap)
  color.connect(echo)
  slap.connect(damp)
  damp.connect(level)
  damp.connect(again)
  const swell = ctx.createOscillator()
  swell.frequency.value = 0.125
  const sway = gain(0, level.gain)
  swell.connect(sway)
  swell.start()
  return { effects, music, duck, level, color, high, low, echo, sway, out }
}

export function applyMood(rig: Rig, mood: Mood, now: number, ease = 0.6) {
  const set = (param: AudioParam, value: number) =>
    ease ? param.setTargetAtTime(value, now, ease) : param.setValueAtTime(value, now)
  set(rig.low.frequency, mood.low)
  set(rig.high.frequency, mood.high)
  set(rig.color.frequency, mood.tone)
  set(rig.color.gain, mood.color)
  set(rig.level.gain, mood.gain)
  set(rig.echo.gain, mood.echo)
  set(rig.sway.gain, mood.sway)
}

class Sound {
  #ctx: AudioContext | undefined
  #rig: Rig | undefined
  #music = load('pb-music')
  #effects = load('pb-effects')
  #paused = false
  #born = 0
  #mood = moodOf('setup', 0)
  #foley: Foley | undefined
  #cache = new Map<CueName, AudioBuffer>()
  #voices = new Set<Voice>()
  #last = new Map<string, number>()
  #tags = 0
  #duck = { depth: 1, until: 0 }
  #record: Promise<AudioBuffer | undefined> | undefined
  #player: { source: AudioBufferSourceNode; gain: GainNode } | undefined
  #tap: MediaStreamAudioDestinationNode | undefined
  #warming = false

  get music() {
    return this.#music
  }
  get effects() {
    return this.#effects
  }

  /** Call from any tap or key press. Safe to call every time. */
  unlock() {
    this.#paused = false
    if (this.#ctx) return this.#kick()
    const Context =
      globalThis.AudioContext ??
      (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Context) return
    try {
      const ctx = new Context({ latencyHint: 'interactive' })
      this.#rig = wire(ctx)
      applyMood(this.#rig, this.#mood, 0, 0)
      this.#ctx = ctx
      this.#born = performance.now()
      // iOS only opens the speaker once a source has started inside the gesture.
      const blip = ctx.createBufferSource()
      blip.buffer = ctx.createBuffer(1, 1, ctx.sampleRate)
      blip.connect(ctx.destination)
      blip.start()
    } catch {
      this.#ctx = this.#rig = undefined
      return
    }
    this.#kick()
    // A phone call or a headset change can stop the clock. The next touch restarts it.
    for (const type of ['pointerup', 'touchend', 'keydown'])
      globalThis.addEventListener?.(type, () => this.#kick(), { capture: true, passive: true })
    void this.#fetch(files.foley).then((reel) => {
      if (reel) {
        this.#foley = align(reel.getChannelData(0), reel.sampleRate)
        this.#cache.clear()
      }
      this.#warm()
    })
    this.#start()
  }

  play(name: string, options: { gain?: number; rate?: number; pan?: number } = {}) {
    const ctx = this.#ctx,
      rig = this.#rig
    if (!ctx || !rig || !this.#effects || this.#paused || !isCue(name)) return
    // While the speaker is still opening the first sounds may queue, never a backlog.
    if (ctx.state !== 'running' && performance.now() - this.#born > 600) return
    const now = ctx.currentTime,
      cue: Cue = cues[name]
    const since = now - (this.#last.get(name) ?? -1e3)
    if (since < cue.gap) return
    const { ok, steal } = admit([...this.#voices], name, cue, now)
    if (!ok) return
    if (steal) this.#release(steal as Voice, now)
    this.#last.set(name, now)
    if (name === 'launch') this.#tags = 0
    let rate = options.rate ?? 1 + (Math.random() * 2 - 1) * (cue.wobble ?? 0)
    if (name === 'tag' && options.rate === undefined) {
      if (since > 4) this.#tags = 0
      rate = climb(this.#tags++)
    }
    rate = Math.min(4, Math.max(0.25, Number.isFinite(rate) ? rate : 1))
    // Pins crowd together during a volley, so each extra one is softer.
    let crowd = 0
    for (const v of this.#voices) if (v.rank === 0) crowd++
    const soften = cue.rank ? 1 : 1 / (1 + 0.3 * crowd)
    const source = ctx.createBufferSource(),
      gain = ctx.createGain()
    source.buffer = this.#buffer(name)
    source.playbackRate.value = rate
    gain.gain.value = Math.min(1.5, Math.max(0, options.gain ?? 1)) * soften
    source.connect(gain)
    const pan = Math.min(1, Math.max(-1, options.pan ?? 0))
    if (pan && ctx.createStereoPanner) {
      const node = ctx.createStereoPanner()
      node.pan.value = pan * 0.7
      gain.connect(node).connect(rig.effects)
    } else gain.connect(rig.effects)
    const voice: Voice = { name, rank: cue.rank, at: now, source, gain }
    this.#voices.add(voice)
    source.onended = () => {
      this.#voices.delete(voice)
      gain.disconnect()
    }
    source.start(now)
    if (cue.duck) this.#dip(cue.duck[0], cue.duck[1], now)
  }

  setMusic(on: boolean) {
    save('pb-music', (this.#music = on))
    if (on) this.#start()
    else this.#stop()
  }
  setEffects(on: boolean) {
    save('pb-effects', (this.#effects = on))
    if (on) this.#warm()
    else for (const v of [...this.#voices]) this.#release(v, this.#ctx!.currentTime)
  }

  mood(phase: string, venue: number) {
    this.#mood = moodOf(phase, venue)
    if (this.#rig) applyMood(this.#rig, this.#mood, this.#ctx!.currentTime)
  }

  pause() {
    this.#paused = true
    void this.#ctx?.suspend().catch(() => {})
  }
  resume() {
    this.#paused = false
    this.#kick()
  }

  /**
   * The finished mix, for clip recording. Undefined until unlocked and while
   * the clock is stopped, when there would be nothing to record.
   */
  stream(): MediaStream | undefined {
    if (this.#ctx?.state !== 'running' || !this.#ctx.createMediaStreamDestination) return
    if (!this.#tap) {
      this.#tap = this.#ctx.createMediaStreamDestination()
      this.#rig!.out.connect(this.#tap)
    }
    return this.#tap.stream
  }

  #kick() {
    if (!this.#paused && this.#ctx && this.#ctx.state !== 'running') void this.#ctx.resume().catch(() => {})
  }
  async #fetch(url: string) {
    try {
      // file:// pages may not fetch, so embedded audio is unpacked by hand.
      const bytes = dataBytes(url) ?? (await (await fetch(url)).arrayBuffer())
      return await this.#ctx!.decodeAudioData(bytes)
    } catch {
      return undefined
    }
  }
  #buffer(name: CueName) {
    let buffer = this.#cache.get(name)
    if (!buffer) {
      const ctx = this.#ctx!
      // Nothing in the set lives above 6 kHz, so half rate halves the painting.
      const rate = ctx.sampleRate / Math.max(1, Math.round(ctx.sampleRate / 24000))
      const data = render(name, rate, this.#foley)
      buffer = ctx.createBuffer(1, data.length, rate)
      buffer.copyToChannel(data as Float32Array<ArrayBuffer>, 0)
      this.#cache.set(name, buffer)
    }
    return buffer
  }
  // Paint the rest of the set one at a time between frames.
  #warm() {
    if (this.#warming || !this.#ctx || !this.#effects) return
    this.#warming = true
    const queue = (Object.keys(cues) as CueName[]).values()
    const next = () => {
      const { value, done } = queue.next()
      if (done || !this.#effects) return void (this.#warming = false)
      if (!this.#cache.has(value)) this.#buffer(value)
      later()
    }
    const later = () =>
      'requestIdleCallback' in globalThis ? requestIdleCallback(next, { timeout: 500 }) : setTimeout(next, 60)
    later()
  }
  #release(voice: Voice, now: number) {
    this.#voices.delete(voice)
    voice.gain.gain.setTargetAtTime(0, now, 0.012)
    voice.source.stop(now + 0.07)
  }
  #dip(depth: number, hold: number, now: number) {
    const held = this.#duck.until > now
    this.#duck = {
      depth: held ? Math.min(depth, this.#duck.depth) : depth,
      until: Math.max(held ? this.#duck.until : 0, now + hold),
    }
    const { gain } = this.#rig!.duck
    gain.cancelScheduledValues(now)
    gain.setTargetAtTime(this.#duck.depth, now, 0.03)
    gain.setTargetAtTime(1, this.#duck.until, 0.35)
  }
  #start() {
    const ctx = this.#ctx,
      rig = this.#rig
    if (!ctx || !rig || !this.#music || this.#player) return
    this.#record ??= this.#fetch(files.heist)
    void this.#record.then((buffer) => {
      if (!buffer) return void (this.#record = undefined)
      if (!this.#music || this.#player) return
      const source = ctx.createBufferSource(),
        gain = ctx.createGain(),
        now = ctx.currentTime
      source.buffer = buffer
      source.loop = true
      source.loopStart = loop.start
      source.loopEnd = loop.start + loop.length
      source.connect(gain).connect(rig.low)
      gain.gain.setValueAtTime(0, now)
      gain.gain.linearRampToValueAtTime(1, now + 0.8)
      rig.music.gain.setValueAtTime(levels.music, now)
      // The bar line sits 0.2 s in, after the borrowed tail.
      source.start(now, 0.19)
      this.#player = { source, gain }
    })
  }
  #stop() {
    if (!this.#player || !this.#ctx) return
    const { source, gain } = this.#player,
      now = this.#ctx.currentTime
    this.#player = undefined
    gain.gain.cancelScheduledValues(now)
    gain.gain.setTargetAtTime(0, now, 0.08)
    source.stop(now + 0.6)
    source.onended = () => gain.disconnect()
  }
}

export const sound = new Sound()
