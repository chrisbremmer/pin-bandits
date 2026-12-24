import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { ask, Fault } from '../src/party/api'

test('a reply that stops halfway counts as a lost connection', { timeout: 12000 }, async () => {
  const server = createServer((_, response) => {
    response.writeHead(200, { 'Content-Type': 'application/json' })
    response.write('{"boot":')
  })
  await new Promise<void>((yes) => server.listen(0, '127.0.0.1', yes))
  const real = globalThis.fetch
  const base = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  globalThis.fetch = (path, init) => real(base + path, init)
  Object.assign(globalThis, { location: { protocol: 'http:' } })
  try {
    // Requests queue behind each other, so one that never ends would freeze the room.
    await assert.rejects(ask('hello'), (e) => e instanceof Fault && e.code === 'offline')
  } finally {
    globalThis.fetch = real
    server.closeAllConnections()
    server.close()
  }
})
