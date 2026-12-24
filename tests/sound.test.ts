import test from 'node:test'
import assert from 'node:assert/strict'
import { align, cues, loudness, peak, render, slices, type CueName } from '../src/media/cues'
import { admit, climb, dataBytes, moodOf, saturate, sound } from '../src/sound'

const rate = 24000
const names = Object.keys(cues) as CueName[]
const contract =
  'spin stop win cascade wild fuse boom open lock upgrade expand wheel tick ring drive turbo crash gild pour fanfare click ' +
  'launch peg tag cup split blast cannon portal vortex chip nudge gate'

test('every contract name has a cue', () => {
  for (const name of contract.split(' ')) assert.ok(name in cues, name)
})

test('cues land on their loudness, never clip and finish silent', () => {
  for (const name of names) {
    const x = render(name, rate)
    assert.ok(x.every(Number.isFinite), name)
    assert.ok(peak(x) > 0.05 && peak(x) <= 0.8201, name + ' peak ' + peak(x))
    assert.ok(Math.abs(loudness(x, rate) - cues[name].level) < 0.6, name + ' ' + loudness(x, rate))
    assert.ok(Math.abs(x.at(-1)!) < 1e-3, name + ' tail')
    assert.ok(cues[name].length <= 3, name)
  }
})

test('nothing whistles above 6 kHz', () => {
  // First differences weigh energy by frequency squared, so this bounds the top.
  for (const name of names) {
    const x = render(name, 48000)
    let slope = 0,
      power = 0
    for (let i = 1; i < x.length; i++) {
      slope += (x[i]! - x[i - 1]!) ** 2
      power += x[i]! ** 2
    }
    const centre = (Math.sqrt(slope / power) * 48000) / (2 * Math.PI)
    assert.ok(centre < 3400, name + ' centre ' + centre)
  }
})

test('foley slices stay lined up whatever padding a decoder leaves', () => {
  const reel = (pad: number) => {
    const x = new Float32Array(Math.round((3.2 + pad) * rate))
    for (const [from] of Object.values(slices))
      for (let i = 0; i < rate * 0.05; i++)
        x[Math.round((from + pad + 0.0124) * rate) + i] = 0.3 * Math.sin(i / 3) + (i ? 0 : 0.3)
    return align(x, rate)
  }
  assert.ok(Math.abs(reel(0).shift) < 0.001)
  assert.ok(Math.abs(reel(0.025).shift - 0.025) < 0.001)
  assert.equal(align(new Float32Array(rate), rate).shift, 0)
  const a = render('cup', rate, reel(0)),
    b = render('cup', rate, reel(0.025))
  let worst = 0
  a.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - b[i]!))))
  assert.ok(worst < 0.05, String(worst))
})

test('crowded pins are rationed and big moments always get through', () => {
  const peg = { gap: 0.03, voices: 2, rank: 0 } as const
  const boom = { gap: 0.1, voices: 1, rank: 2 } as const
  const at = (name: string, time: number, rank: number) => ({ name, at: time, rank })
  assert.equal(admit([at('peg', 1, 0)], 'peg', peg, 1.01).ok, false)
  assert.equal(admit([at('peg', 1, 0)], 'peg', peg, 1.05).ok, true)
  assert.equal(admit([at('peg', 1, 0), at('peg', 1.04, 0)], 'peg', peg, 1.2).ok, false)
  const first = at('boom', 1, 2)
  assert.deepEqual(admit([first], 'boom', boom, 2), { ok: true, steal: first })
  const full = Array.from({ length: 16 }, (_, i) => at('tag' + i, i, i === 9 ? 0 : 1))
  assert.equal(admit(full, 'peg', peg, 20).ok, false)
  assert.equal(admit(full, 'boom', boom, 20).steal, full[9])
})

test('tags climb the loop’s scale without leaving it', () => {
  const steps = Array.from({ length: 20 }, (_, i) => Math.round(12 * Math.log2(climb(i))))
  assert.deepEqual(steps.slice(0, 6), [0, 3, 5, 7, 10, 12])
  assert.ok(steps.every((n) => [0, 3, 5, 7, 10, 12].includes(n)))
})

test('moods tolerate unknown phases and venues', () => {
  assert.deepEqual(moodOf('nowhere', 99), moodOf('setup', 0))
  assert.deepEqual(moodOf('toString', NaN), moodOf('setup', 0))
  assert.ok(moodOf('quiet', 0).high < moodOf('chase', 0).high)
  assert.notDeepEqual(moodOf('setup', 3), moodOf('setup', 4))
})

test('the last stage is straight until loud and never reaches full scale', () => {
  assert.equal(saturate(0.5), 0.5)
  assert.equal(saturate(-0.79), -0.79)
  for (const v of [1, 2, 50]) assert.ok(Math.abs(saturate(v)) < 0.971 && Math.abs(saturate(-v)) < 0.971)
})

test('embedded files unpack without fetch', () => {
  const bytes = new Uint8Array(dataBytes('data:audio/mpeg;base64,SUQz/w==')!)
  assert.deepEqual([...bytes], [0x49, 0x44, 0x33, 0xff])
  assert.equal(dataBytes('/assets/heist.mp3'), undefined)
})

test('the mixer is silent and harmless without WebAudio', () => {
  sound.unlock()
  sound.play('boom')
  sound.play('no such cue')
  sound.mood('gold', 2)
  sound.pause()
  sound.resume()
  assert.equal(sound.stream(), undefined)
  assert.equal(sound.music, true)
  sound.setMusic(false)
  sound.setEffects(false)
  assert.deepEqual([sound.music, sound.effects], [false, false])
  sound.setMusic(true)
  sound.setEffects(true)
  assert.deepEqual([sound.music, sound.effects], [true, true])
})
