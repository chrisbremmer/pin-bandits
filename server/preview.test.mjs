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

const server = fileURLToPath(new URL('./party.mjs', import.meta.url))
/** The command as somebody types it, with no HOST, and everything it prints. `open` is the
 * address it says to open. */
function command(t, port, env) {
  const child = spawn(process.execPath, ['--import', 'tsx', server, '--preview', '--port', String(port)], {
    env: { ...process.env, HOST: '', ...env },
  })
  t.after(() => child.kill('SIGKILL'))
  const said = { text: '' }
  const ended = new Promise((resolve) => child.on('exit', resolve))
  const open = new Promise((resolve) => {
    for (const pipe of [child.stdout, child.stderr])
      pipe.on('data', (chunk) => {
        const at = /^Open (\S+)\n/m.exec((said.text += chunk))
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
