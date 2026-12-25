// Static files from the production build, with caching and byte ranges.
import { createReadStream } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, sep } from 'node:path'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'

const squeeze = promisify(gzip)
const types = {
  '.js': 'text/javascript; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
}
const packed = ['.js', '.css', '.html', '.txt', '.svg', '.json']

/** One satisfiable range, `null` for the whole file, or false for a 416. */
export function range(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  if (!match || (!match[1] && !match[2])) return null
  let from = Number(match[1]),
    to = match[2] ? Number(match[2]) : size - 1
  if (!match[1]) {
    from = Math.max(0, size - Number(match[2]))
    to = size - 1
  }
  if (from >= size || from > to) return false
  return { start: from, end: Math.min(to, size - 1) }
}

/** `ahead` is how far the clock of a demo has been moved on. The page is told in its head, so
 * that its first card is of the right day. Nobody else's page has a word of it. */
export function site(root, ahead = () => 0) {
  const base = join(root, sep)
  const zipped = new Map()
  async function smaller(file, tag) {
    let entry = zipped.get(file)
    if (entry?.tag !== tag) {
      entry = { tag, body: readFile(file).then((raw) => squeeze(raw)) }
      zipped.set(file, entry)
    }
    return entry.body
  }
  return async function serve(req, res) {
    const plain = (status, text, extra) => {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...extra })
      res.end(req.method === 'HEAD' ? undefined : text)
    }
    if (!['GET', 'HEAD'].includes(req.method)) return plain(405, 'Method not allowed', { Allow: 'GET, HEAD' })
    let path = req.url.split('?')[0]
    if (path === '/') path = '/index.html'
    const file = join(base, path)
    const safe = /^(\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*)+$/.test(path) && !path.includes('..')
    const details = safe && file.startsWith(base) ? await stat(file).catch(() => null) : null
    if (!details?.isFile()) {
      return path === '/index.html'
        ? plain(503, 'The game has not been built yet. Run npm run build, then start the party server again.')
        : plain(404, 'File not found')
    }
    const ext = extname(file)
    const { size } = details
    const moved = ext === '.html' ? ahead() : 0
    const tag = `W/"${size.toString(36)}-${Math.trunc(details.mtimeMs).toString(36)}${moved ? '-' + moved : ''}"`
    res.setHeader('Content-Type', types[ext] ?? 'application/octet-stream')
    // Vite puts a content hash in every name under /assets.
    res.setHeader(
      'Cache-Control',
      path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    )
    res.setHeader('ETag', tag)
    if (req.headers['if-none-match'] === tag) {
      res.writeHead(304)
      return res.end()
    }
    if (moved) {
      const told = `<meta name="ahead" content="${moved}"></head>`
      const page = Buffer.from((await readFile(file, 'utf8')).replace('</head>', told))
      res.writeHead(200, { 'Content-Length': page.length })
      return res.end(req.method === 'HEAD' ? undefined : page)
    }
    if (packed.includes(ext)) {
      res.setHeader('Vary', 'Accept-Encoding')
      if (size > 1024 && /\bgzip\b/.test(req.headers['accept-encoding'] ?? '')) {
        const body = await smaller(file, tag)
        res.writeHead(200, { 'Content-Encoding': 'gzip', 'Content-Length': body.length })
        return res.end(req.method === 'HEAD' ? undefined : body)
      }
    } else res.setHeader('Accept-Ranges', 'bytes')
    const part = packed.includes(ext) ? null : range(req.headers.range, size)
    if (part === false) return plain(416, 'Range not available', { 'Content-Range': 'bytes */' + size })
    res.writeHead(part ? 206 : 200, {
      'Content-Length': part ? part.end - part.start + 1 : size,
      ...(part ? { 'Content-Range': `bytes ${part.start}-${part.end}/${size}` } : {}),
    })
    if (req.method === 'HEAD' || !size) return res.end()
    createReadStream(file, part ?? undefined)
      .on('error', () => res.destroy())
      .pipe(res)
  }
}
