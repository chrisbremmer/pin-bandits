import assert from 'node:assert/strict'
import test from 'node:test'
// The worker is plain JavaScript, so its types are written here.
const { secure } = (await import(String('../worker/door.mjs'))) as {
  secure: (request: Request) => Response | undefined
}

test('plain http moves to https, except on this computer', () => {
  const moved = secure(new Request('http://pin-bandits.example/a.js?b=1'))!
  assert.deepEqual(
    [moved.status, moved.headers.get('location')],
    [301, 'https://pin-bandits.example/a.js?b=1'],
  )
  for (const url of ['https://pin-bandits.example/', 'http://localhost:8788/', 'http://127.0.0.1:8788/'])
    assert.equal(secure(new Request(url)), undefined, url)
})
