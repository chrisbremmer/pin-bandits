// What `npm run dev` hands out, asked over the wire as a phone on the Wi-Fi would.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer, type ViteDevServer } from 'vite'

test('the dev server keeps the league file to itself, and all that Vite would', async (t) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'pb-dev-')))
  let server: ViteDevServer | undefined
  t.after(async () => {
    await server?.close()
    await rm(root, { recursive: true, force: true })
  })
  const put = async (path: string, text: string) => {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), text)
  }
  const kept = [
    'data.nosync/league.json',
    'data.nosync/league.json.draft',
    '.env',
    '.npmrc',
    'a.pem',
    '.git/a',
  ]
  for (const path of kept) await put(path, '{"secret":"hush"}')
  await put('src/open.json', '{"open":"book"}')
  await put('index.html', '<title>Pin Bandits</title>')
  server = await createServer({
    root,
    configFile: fileURLToPath(new URL('../vite.config.ts', import.meta.url)),
    server: { port: 0 },
    logLevel: 'silent',
  })
  await server.listen()
  const { port } = server.httpServer!.address() as AddressInfo
  const get = async (path: string) => {
    const answer = await fetch(`http://localhost:${port}${path}`)
    return { status: answer.status, text: await answer.text() }
  }
  for (const path of kept) {
    assert.equal((await get('/' + path)).status, 403, path)
    // The same file by its other names. A disk here may not care about capitals.
    for (const name of ['/' + path, '/' + path.toUpperCase(), '/@fs' + root + '/' + path, '/src/../' + path])
      for (const ask of ['', '?raw', '?url', '?import', '?import&raw', '?import&inline'])
        assert.ok(!(await get(name + ask)).text.includes('hush'), name + ask)
  }
  assert.match((await get('/src/open.json')).text, /book/, 'everything else is served as before')
  assert.match((await get('/')).text, /Pin Bandits/)
})
