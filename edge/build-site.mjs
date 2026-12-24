import { build } from 'vite'
import { mkdirSync, copyFileSync, readFileSync, writeFileSync } from 'node:fs'
await build({ mode: 'showcase', base: '/xinyu/', build: { outDir: 'showcase' } })
mkdirSync('showcase/admin', { recursive: true })
const policy =
  "default-src 'self'; connect-src 'self' blob: https://xinyu-demo.2296033235.workers.dev; img-src 'self' data: blob:; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'"
const html = readFileSync('showcase/index.html', 'utf8').replace(
  '<head>',
  `<head><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="referrer" content="no-referrer"><meta name="robots" content="noindex"><meta property="og:image" content="https://2296033235.github.io/xinyu/project-cover.png">`,
)
writeFileSync('showcase/index.html', html)
writeFileSync('showcase/admin/index.html', html.replace('<title>心屿', '<title>工会工作台 · 心屿'))
writeFileSync('showcase/.nojekyll', '')
if (readFileSync('showcase/index.html', 'utf8').includes('src="/assets/')) throw Error('base path missing')
