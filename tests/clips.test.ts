import test from 'node:test'
import assert from 'node:assert/strict'
import { canRecord, clipName, formats, names, pickFormat, timing, withDuration } from '../src/clips'

test('phones get H.264 first and every browser gets something it can play', () => {
  assert.match(formats(true)[0]!, /^video\/mp4;codecs=avc1.*mp4a/)
  assert.doesNotMatch(formats(false).join(), /mp4a|opus/)
  const only =
    (...ok: string[]) =>
    (t: string) =>
      ok.some((o) => t.includes(o))
  assert.match(pickFormat(true, only('mp4', 'webm'))!, /mp4/)
  assert.equal(pickFormat(true, only('webm')), 'video/webm;codecs=vp9,opus')
  assert.equal(pickFormat(false, only('vp8')), 'video/webm;codecs=vp8')
  assert.equal(
    pickFormat(true, (t) => t === 'video/webm'),
    'video/webm',
  )
  assert.equal(
    pickFormat(true, () => false),
    undefined,
  )
})

test('files are named for the venue and score', () => {
  assert.equal(clipName(0, 12450, 'video/mp4'), 'pin-bandits-midnight-bank-12450.mp4')
  assert.equal(clipName(2, 80, 'video/webm;codecs=vp9'), 'pin-bandits-pirates-cove-80.webm')
  assert.equal(clipName('../../Odd “Place”', 5.4, 'video/webm'), 'pin-bandits-odd-place-5.webm')
  assert.equal(clipName(42, 1, 'video/mp4'), 'pin-bandits-midnight-bank-1.mp4')
  assert.equal(clipName('???', 1, 'video/mp4'), 'pin-bandits-heist-1.mp4')
  assert.equal(names.length, 5)
})

test('clips stay under twelve seconds', () => {
  assert.ok(timing.body + timing.end < 12000)
})

test('no recording without browser support', () => {
  assert.equal(canRecord(), false)
})

const header = [0x1a, 0x45, 0xdf, 0xa3, 0x83, 0x42, 0x86, 0x80]
const scale = [0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]
const cluster = [0x1f, 0x43, 0xb6, 0x75, 0xff, 1, 2, 3]
const open = [0x18, 0x53, 0x80, 0x67, 0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]
const info = (body: number[]) => [0x15, 0x49, 0xa9, 0x66, 0x80 | body.length, ...body]

test('a streamed WebM gains its length and keeps every other byte', () => {
  const file = Uint8Array.from([...header, ...open, ...info(scale), ...cluster])
  const out = withDuration(file, 7250)
  assert.equal(out.length, file.length + 11)
  const at = header.length + open.length + 5 + scale.length
  assert.deepEqual([...out.subarray(at, at + 3)], [0x44, 0x89, 0x88])
  assert.equal(new DataView(out.buffer).getFloat64(at + 3), 7250)
  assert.equal(out[header.length + open.length + 4], 0x80 | (scale.length + 11))
  assert.deepEqual([...out.subarray(-cluster.length)], cluster)
})

test('an empty length is filled in place, even behind a seek table', () => {
  const seek = [0x11, 0x4d, 0x9b, 0x74, 0x80]
  const blank = [0x44, 0x89, 0x88, 0, 0, 0, 0, 0, 0, 0, 0]
  const file = Uint8Array.from([...header, ...open, ...seek, ...info([...scale, ...blank]), ...cluster])
  const out = withDuration(file, 1234)
  assert.equal(out.length, file.length)
  const at = header.length + open.length + seek.length + 5 + scale.length + 3
  assert.equal(new DataView(out.buffer).getFloat64(at), 1234)
  // Inserting there would break the table, so that file is left alone.
  const bare = Uint8Array.from([...header, ...open, ...seek, ...info(scale), ...cluster])
  assert.equal(withDuration(bare, 1234), bare)
})

test('unfamiliar bytes come back untouched', () => {
  for (const bytes of [[], [0], header, [...header, ...open], [0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]]) {
    const file = Uint8Array.from(bytes)
    assert.equal(withDuration(file, 1000), file)
  }
})
