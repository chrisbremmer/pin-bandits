// The league's one file. It is written whole to a neighbour and then renamed
// over the old one, so a crash leaves the league as it was or as it is now and
// never half of each. One process owns the file at a time: two servers, or a
// server and the stand-ins script, would each write over what the other saved.
import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Where the league is kept unless LEAGUE_DATA says otherwise. Only whoever
 * starts the server chooses: no request can name or move the file. A demo has
 * another `name`, so that it is never the file of a real crew. */
export const leaguePath = (env = process.env, name = 'league') =>
  env.LEAGUE_DATA || fileURLToPath(new URL(`../data.nosync/${name}.json`, import.meta.url))

/** LEAGUE_MABEL_MINUTES in milliseconds: how long after a player's look Mabel
 * rings. Unset leaves the league's own three hours, and 0 means at once. */
export function mabelWait(env = process.env) {
  const text = env.LEAGUE_MABEL_MINUTES
  if (text === undefined || text === '') return undefined
  const minutes = Number(text)
  if (!Number.isFinite(minutes) || minutes < 0 || minutes > 7 * 24 * 60)
    throw new Error('LEAGUE_MABEL_MINUTES is a number of minutes, for example 180. Use 0 for no wait.')
  // The league keeps its times in whole milliseconds and takes no others back.
  return Math.round(minutes * 60 * 1000)
}

/** Another process has this league open. Its message says which. */
export class Taken extends Error {}

const files = new Set()
// Ctrl+C on a server that calls process.exit, and every ordinary exit, still
// write what was waiting and give the file up.
process.on('exit', () => {
  for (const file of files)
    try {
      file.close()
    } catch (error) {
      console.error('The league was not saved:', error.message)
    }
})
function alive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return error.code === 'EPERM'
  }
}

/** `load` and `save` for createLeague, on one file. Saving waits `delay`
 * milliseconds and then writes the latest state once, however many changes
 * arrived in between. A save that fails is tried again every `retry`
 * milliseconds until it is through. `check` gives back a record it takes and
 * throws on any other JSON. Call `close` to write at once and let go of the file. */
export function fileStore(path, { delay = 250, retry = 5000, check = (state) => state } = {}) {
  const lock = path + '.lock'
  // The folder is not in git, so make it when the league first needs it.
  mkdirSync(dirname(path), { recursive: true })
  try {
    writeFileSync(lock, String(process.pid), { flag: 'wx' })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    const pid = Number(readFileSync(lock, 'utf8'))
    const ours = [...files].some((file) => file.path === path)
    // A crashed server leaves its lock behind. Take over from a process that is
    // gone. After a power cut its number may belong to something else by now,
    // which nothing here can tell apart, so the message says what to delete.
    if (ours || (pid !== process.pid && Number.isInteger(pid) && pid > 0 && alive(pid)))
      throw new Taken(
        `The league in ${path} is open in another server (process ${pid}). Stop that one first, or set LEAGUE_DATA to another file. If no server is running, delete ${lock}.`,
      )
    writeFileSync(lock, String(process.pid))
  }
  let waiting
  let timer
  let failing = false
  function write() {
    try {
      file.flush()
      if (failing) console.error('The league is saved again.')
      failing = false
    } catch (error) {
      // A full disk must not take the party down with it. The next change may
      // be tomorrow's, and a run that was told it counts cannot wait for that.
      if (!failing) console.error('The league was not saved:', error.message + '. Trying again until it is.')
      failing = true
      timer = setTimeout(write, retry)
    }
  }
  const file = {
    path,
    load() {
      let text
      try {
        text = readFileSync(path, 'utf8')
      } catch (error) {
        if (error.code === 'ENOENT') return undefined
        throw error
      }
      try {
        return check(JSON.parse(text))
      } catch {
        // Never start an empty league over a file that may be mended by hand.
        throw new Error(`The league file ${path} cannot be read. Move it aside to start a new league.`)
      }
    },
    save(state) {
      waiting = state
      timer ??= setTimeout(write, delay)
    },
    flush() {
      clearTimeout(timer)
      timer = undefined
      if (waiting === undefined) return
      const draft = path + '.draft'
      // It holds the secret behind every vault, so only its owner may read it.
      const fd = openSync(draft, 'w', 0o600)
      try {
        writeFileSync(fd, JSON.stringify(waiting))
        fsyncSync(fd)
      } finally {
        closeSync(fd)
      }
      renameSync(draft, path)
      waiting = undefined
    },
    close() {
      if (!files.delete(file)) return
      try {
        file.flush()
      } finally {
        rmSync(lock, { force: true })
      }
    },
  }
  files.add(file)
  return file
}
