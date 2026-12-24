import { build } from 'esbuild'
await build({
  entryPoints: ['edge/worker.mjs'],
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: 'es2022',
  minify: true,
  charset: 'utf8',
  external: ['cloudflare:workers', 'node:*'],
  legalComments: 'none',
  outfile: 'edge/build/worker.mjs',
})
