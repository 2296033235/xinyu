import { existsSync, readFileSync, writeFileSync, statSync, readdirSync, mkdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import JSZip from 'jszip'
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
if (
  process.platform !== 'win32' ||
  process.arch !== 'x64' ||
  !existsSync('docs/node-LICENSE.txt') ||
  !existsSync('dist/index.html')
)
  throw Error('请在 Windows x64 运行 npm run build 后打包')
const zip = new JSZip(),
  folder = zip.folder('Xinyu')
const add = (path, target = path) => {
  const info = statSync(path)
  if (info.isDirectory()) {
    for (const name of readdirSync(path)) {
      if (
        name === '.local' ||
        name === '.git' ||
        name.endsWith('.secret') ||
        name.endsWith('.sqlite') ||
        name.endsWith('.log')
      )
        throw Error('不应打包私密文件')
      add(join(path, name), join(target, name))
    }
  } else folder.file(target.replaceAll('\\', '/'), readFileSync(path))
}
for (const item of [
  '启动心屿.cmd',
  'README.md',
  'package.json',
  'package-lock.json',
  'index.html',
  'tsconfig.json',
  'vite.config.ts',
  'server',
  'src',
  'tests',
  'docs',
  'scripts',
  'public',
  'dist',
])
  add(item)
add(process.execPath, 'runtime/node.exe')
const prod = JSON.parse(readFileSync('package-lock.json', 'utf8')).packages
for (const [path, meta] of Object.entries(prod)) {
  if (!path || meta.dev || path.includes('/node_modules/') || !existsSync(path)) continue
  if (
    [
      'react',
      'react-dom',
      'three',
      '@mediapipe/tasks-vision',
      'lucide-react',
      'scheduler',
      'csstype',
      '@types/react',
    ].includes(meta.name || path.slice('node_modules/'.length))
  ) {
    for (const f of readdirSync(path))
      if (/^(license|notice)/i.test(f)) add(join(path, f), join('licenses', path.slice(13), f))
    continue
  }
  add(path)
}
mkdirSync('delivery', { recursive: true })
const output = resolve('delivery/Xinyu-Windows-x64.zip')
await pipeline(
  zip.generateNodeStream({
    type: 'nodebuffer',
    streamFiles: true,
    compression: 'DEFLATE',
    compressionOptions: { level: 4 },
  }),
  createWriteStream(output),
)
const hash = createHash('sha256').update(readFileSync(output)).digest('hex')
writeFileSync(output + '.sha256', hash + '  Xinyu-Windows-x64.zip\n')
console.log(output, statSync(output).size, hash)
