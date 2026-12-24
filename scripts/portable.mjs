// Optional self-contained desktop build for playing without a local server.
import { build } from 'vite'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
const bundle = await build({
  base: './',
  build: {
    write: false,
    cssCodeSplit: false,
    assetsInlineLimit: Infinity,
    rolldownOptions: { output: { codeSplitting: false } },
  },
})
const chunks = bundle.output.filter((o) => o.type === 'chunk')
if (chunks.length !== 1) throw Error('Expected one app chunk')
const images = {}
for (const file of ['logo', 'lookout', 'city', 'driver', 'crew']) {
  images['/' + file + '.webp'] =
    'data:image/webp;base64,' + (await readFile('public/' + file + '.webp')).toString('base64')
}
const css = bundle.output.find((o) => o.fileName.endsWith('.css')).source
const js = chunks[0].code.replaceAll('</script', '<\\/script')
let html = (await readFile('index.html', 'utf8'))
  .replace('</head>', () => '<style>' + css + '</style></head>')
  .replace(
    '<script type="module" src="/src/main.ts"></script>',
    () => '<script type="module">' + js + '</script>',
  )
for (const [src, data] of Object.entries(images))
  html = html.replaceAll('..' + src, () => data).replaceAll(src, () => data)
const notices = await readFile('public/notices.txt', 'utf8')
html = html.replace(
  '</body>',
  () =>
    '<script type="text/plain" id="third-party-notices">' +
    notices.replaceAll('</script', '<\\/script') +
    '</script></body>',
)
await mkdir('portable', { recursive: true })
const { version } = JSON.parse(await readFile('package.json', 'utf8'))
const file = 'portable/Pin Bandits ' + version + '.html'
await writeFile(file, html)
console.log(file, (html.length / 1e6).toFixed(1) + ' MB')
