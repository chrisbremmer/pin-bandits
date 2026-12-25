// npm run pb3 without its build: the one command that puts the 3.0 prototypes on the table.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { version } from '../src/challenge.ts'
import { leaguePath } from './store.mjs'

const server = fileURLToPath(new URL('./party.mjs', import.meta.url))
/** Where each command says which address to open. A party has no flag, and the server knows none. */
const lines = {
  '--preview': /^Open (\S+)\n/m,
  '--demo': /^Today's Vault: (\S+)\n/m,
  '--party': /^Pin Bandits party at (\S+)\n/m,
}
/** The command as somebody types it, with no HOST, and everything it prints. `open` is the
 * address it says to open. */
function command(t, port, env, flag = '--preview') {
  const child = spawn(process.execPath, ['--import', 'tsx', server, flag, '--port', String(port)], {
    env: { ...process.env, HOST: '', ...env },
  })
  t.after(() => child.kill('SIGKILL'))
  const said = { text: '' }
  const ended = new Promise((resolve) => child.on('exit', resolve))
  const open = new Promise((resolve) => {
    for (const pipe of [child.stdout, child.stderr])
      pipe.on('data', (chunk) => {
        const at = lines[flag].exec((said.text += chunk))
        if (at) resolve(at[1])
      })
    void ended.then(() => resolve(undefined))
  })
  return { said, ended, open, stop: () => (child.kill('SIGINT'), ended) }
}
const hello = async (open) =>
  (
    await fetch(new URL('/api/league', open), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version, op: 'hello' }),
    })
  ).json()

test('it says which address to open, has a crew for one, and starts again where it was stopped', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pb3-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'index.html'), '<title>Pin Bandits</title>')
  const file = join(dir, 'data', 'preview.json'),
    env = { LEAGUE_DATA: file, PARTY_DIST: dir }

  const first = command(t, 0, env)
  const open = await first.open
  // Always this name. Under another one the browser would start with empty pockets.
  assert.match(open ?? first.said.text, /^http:\/\/localhost:\d+\/#preview$/)
  assert.match(await (await fetch(open)).text(), /Pin Bandits/)
  const { day, demo } = await hello(open)
  assert.match(day, /^\d{4}-\d\d-\d\d$/)
  // Somebody alone at one computer needs a crew to look at.
  assert.equal(demo.crew.name, 'Night Shift')
  // Ctrl+C is the ordinary way to stop it: no error, the league saved, the file let go.
  assert.equal(await first.stop(), 0)
  const { secret } = JSON.parse(readFileSync(file, 'utf8')).league
  assert.ok(secret)
  assert.equal(existsSync(file + '.lock'), false)

  const again = command(t, 0, env)
  assert.match((await hello(await again.open)).day, /^\d{4}-\d\d-\d\d$/)
  assert.equal(await again.stop(), 0)
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).league.secret, secret)
})

test('a clock that was moved on is in the page itself, and one that was not leaves the page alone', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pb3-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const page = '<head><title>Pin Bandits</title></head>'
  writeFileSync(join(dir, 'index.html'), page)
  const file = join(dir, 'preview.json'),
    env = { LEAGUE_DATA: file, PARTY_DIST: dir }
  const first = command(t, 0, env)
  const plain = await fetch(await first.open)
  assert.equal(await plain.text(), page)
  await first.stop()

  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), skipped: 2 }))
  const again = command(t, 0, env)
  const open = await again.open
  // A browser that has the page from before asks with its tag, and is not told to keep it.
  const moved = await fetch(open, { headers: { 'If-None-Match': plain.headers.get('etag') } })
  assert.equal(moved.status, 200)
  const ahead = Number(/<meta name="ahead" content="(\d+)"><\/head>/.exec(await moved.text())[1])
  assert.equal(ahead, 2 * 24 * 60 * 60 * 1000)
  const { demo } = await hello(open)
  assert.ok(Math.abs(demo.now - Date.now() - ahead) < 5000)
  const kept = await fetch(open, { headers: { 'If-None-Match': moved.headers.get('etag') } })
  assert.equal(kept.status, 304)
  assert.equal(await again.stop(), 0)
})

test('npm run today still gives the vault alone, by the same name of this computer', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pb3-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'index.html'), '<title>Pin Bandits</title>')
  const one = command(t, 0, { LEAGUE_DATA: join(dir, 'demo.json'), PARTY_DIST: dir }, '--demo')
  const open = await one.open
  assert.match(open ?? one.said.text, /^http:\/\/localhost:\d+\/#today$/)
  // For phones it names this command, not the one for a party.
  assert.match(one.said.text, /HOST=0\.0\.0\.0 npm run today\n/)
  assert.equal((await hello(open)).demo.crew.name, 'Night Shift')
  assert.equal(await one.stop(), 0)
})

test('npm run party names this computer as it always has, so nobody opens it to empty pockets', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pb3-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  writeFileSync(join(dir, 'index.html'), '<title>Pin Bandits</title>')
  const one = command(t, 0, { LEAGUE_DATA: join(dir, 'league.json'), PARTY_DIST: dir }, '--party')
  // Whoever has played at the printed address has their chips there, and nowhere else.
  assert.match((await one.open) ?? one.said.text, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.equal(await one.stop(), 0)
})

test('the prototypes, the demo and a real crew each have a file of their own', () => {
  const files = ['pb3', 'demo', 'league'].map((name) => leaguePath({}, name))
  assert.equal(new Set(files).size, 3)
  // Out of git, and nothing the dev server hands out.
  for (const file of files) assert.match(file, /\/data\.nosync\/\w+\.json$/)
  assert.equal(leaguePath({}), files[2])
  assert.equal(leaguePath({ LEAGUE_DATA: '/elsewhere.json' }, 'pb3'), '/elsewhere.json')
})

test('on a port that is taken it says where the earlier one is and how to ask for another', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'pb3-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const other = createServer()
  await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve))
  t.after(() => other.close())
  const { port } = other.address()
  const late = command(t, port, { LEAGUE_DATA: join(dir, 'preview.json'), PARTY_DIST: dir })
  assert.equal(await late.ended, 1)
  assert.ok(late.said.text.includes(`http://localhost:${port}/#preview`), late.said.text)
  assert.ok(late.said.text.includes(`npm run pb3 -- --port ${port + 1}`), late.said.text)
})
