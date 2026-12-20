import { build as bundle } from 'esbuild'
import { build } from 'vite'
import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import { collectNotices } from './notices.mjs'

const clientId = process.env.FORKWING_CLIENT_ID?.trim() || ''
if (clientId && !/^(?!gh\w_|github_pat_)[\w.-]{5,32}$/i.test(clientId))
  throw new Error('Supply only a public GitHub App client ID. Never bundle a token or secret.')

const outdir = path.resolve('dist')
await mkdir(outdir, { recursive: true })
const common = {
  bundle: true,
  format: 'cjs',
  external: ['electron'],
  logLevel: 'info',
  legalComments: 'eof',
}
await Promise.all([
  bundle({
    ...common,
    entryPoints: ['src/main/index.ts'],
    platform: 'node',
    target: 'node24',
    outfile: 'dist/main.cjs',
    define: { __FORKWING_CLIENT_ID__: JSON.stringify(clientId) },
  }),
  bundle({
    ...common,
    entryPoints: ['src/preload.ts'],
    platform: 'browser',
    target: 'chrome140',
    outfile: 'dist/preload.cjs',
  }),
  build({
    root: 'src/renderer',
    base: './',
    build: {
      outDir: path.join(outdir, 'ui'),
      target: 'chrome140',
      emptyOutDir: true,
      rolldownOptions: {
        onwarn(warning, log) {
          if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes('use client')) return
          log(warning)
        },
      },
    },
    esbuild: { jsx: 'automatic' },
  }),
  copyFile('assets/icon.png', 'dist/icon.png'),
  collectNotices(outdir),
])
