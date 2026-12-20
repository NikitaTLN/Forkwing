import { lstat, open, realpath } from 'node:fs/promises'
import path from 'node:path'
import { Problem, repoPattern } from '../../shared/model'
import { localFile } from './installed'

export const sourceTypes = [
  'ts',
  'tsx',
  'js',
  'jsx',
  'cjs',
  'mjs',
  'md',
  'py',
  'rb',
  'java',
  'kt',
  'rs',
  'go',
  'c',
  'h',
  'cpp',
  'hpp',
  'cs',
  'swift',
  'php',
  'sql',
  'html',
  'vue',
  'svelte',
  'css',
  'scss',
]
export type Checkout = { root: string; project: string }
export type Source = { path: string; text: string }
const reject = () =>
  new Problem(
    'invalid',
    'Select a local Git checkout with a single matching GitHub origin and no included configuration.',
  )
const denied = () =>
  new Problem(
    'denied',
    'Choose a small UTF-8 source file inside this checkout. Links, hidden files, credentials and binary data are excluded.',
  )

function clean(value: string) {
  return (
    localFile(value) &&
    path.normalize(value) === value &&
    !/[\u00ad\u061c\u200b\u200e\u200f\u2060-\u2064\ufeff]/.test(value)
  )
}
async function ordinary(file: string, directory = false) {
  if (!clean(file)) throw reject()
  const info = await lstat(file)
  if (
    info.isSymbolicLink() ||
    (directory ? !info.isDirectory() : !info.isFile() || info.nlink !== 1) ||
    path.relative(file, await realpath(file))
  )
    throw reject()
  return info
}
async function read(file: string, limit: number) {
  const before = await ordinary(file)
  if (before.size > limit) throw reject()
  const handle = await open(file, 'r')
  try {
    const after = await handle.stat()
    if (
      !after.isFile() ||
      after.dev !== before.dev ||
      after.ino !== before.ino ||
      after.nlink !== 1 ||
      after.size > limit
    )
      throw reject()
    const bytes = Buffer.alloc(limit + 1)
    let total = 0
    while (total < bytes.length) {
      const size = (await handle.read(bytes, total, bytes.length - total, total)).bytesRead
      if (!size) break
      total += size
    }
    if (total !== after.size || total > limit) throw reject()
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, total))
    if (/[\0-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(text)) throw reject()
    return text
  } finally {
    await handle.close()
  }
}

// Read literal metadata only. Never invoke Git, expand includes, or run hooks.
export function origin(config: string) {
  let inOrigin = false
  let value: string | undefined
  for (const raw of config.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || /^[#;]/.test(line)) continue
    if (line.endsWith('\\') || /^(?:insteadOf|worktreeConfig)\b/i.test(line)) throw reject()
    if (line.startsWith('[')) {
      if (
        !/^\[[\w-]+(?:\s+"[^"\\]+")?\]\s*(?:[#;].*)?$/.test(line) ||
        /^\[(include|includeIf|url)\b/i.test(line)
      )
        throw reject()
      inOrigin = /^\[remote\s+"origin"\]/i.test(line)
    } else if (inOrigin && /^url\b/i.test(line)) {
      if (value !== undefined) throw reject()
      const found =
        /^url\s*=\s*(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([a-z0-9._/-]+)$/i.exec(
          line,
        )
      if (!found) throw reject()
      value = found[1].replace(/\.git$/i, '')
      if (!repoPattern.test(value)) throw reject()
    }
  }
  return value
}

async function gitFolder(root: string) {
  const marker = path.join(root, '.git')
  if ((await lstat(marker)).isDirectory()) {
    await ordinary(marker, true)
    return marker
  }
  // A linked worktree must point back to this exact checkout.
  const link = /^gitdir: ([^\r\n]+)$/.exec((await read(marker, 4096)).trim())
  if (!link) throw reject()
  const target = path.resolve(root, link[1])
  const dir = path.dirname(target),
    common = path.dirname(dir)
  if (!clean(target) || path.basename(common) !== '.git' || path.basename(dir) !== 'worktrees')
    throw reject()
  await ordinary(target, true)
  const shared = (await read(path.join(target, 'commondir'), 4096)).trim()
  const back = (await read(path.join(target, 'gitdir'), 4096)).trim()
  if (shared !== '../..' || path.relative(marker, path.resolve(target, back))) throw reject()
  return common
}

export async function checkout(root: string, project: string): Promise<Checkout> {
  try {
    await ordinary(root, true)
    const folder = await gitFolder(root)
    const name = origin(await read(path.join(folder, 'config'), 65536))
    if (!name || name.toLowerCase() !== project.toLowerCase()) throw reject()
    return { root, project }
  } catch {
    throw reject()
  }
}

export function checkSecrets(text: string) {
  if (
    /-----BEGIN [^\n-]*PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-(?:ant-|proj-)?)[\w-]{16,}|\bAKIA[A-Z0-9]{16}\b|https?:\/\/[^/\s:]{1,128}:[^/\s]{1,256}@|(?:api[_-]?key|password|access[_-]?token|secret)\s*['"]?\s*[:=]\s*['"][^'"\r\n]{6,1024}['"]|authorization\s*:\s*bearer\s+\S+/i.test(
      text,
    )
  )
    throw new Problem(
      'denied',
      'This selection looks like it contains credentials. Remove them or reduce the context.',
    )
}

export async function source(folder: Checkout, file: string): Promise<Source> {
  try {
    if (!clean(file)) throw denied()
    const name = path.relative(folder.root, file)
    const parts = name.split(path.sep)
    if (
      !name ||
      path.isAbsolute(name) ||
      parts.some(
        (p) =>
          p.startsWith('.') ||
          /^(?:node_modules|credentials?|secrets?|tokens?|passwords?|private[-_]?key|auth|id_rsa)(?:[._-]|$)/i.test(
            p,
          ),
      ) ||
      !sourceTypes.includes(path.extname(file).slice(1).toLowerCase())
    )
      throw denied()
    await checkout(folder.root, folder.project)
    const text = await read(file, 32768)
    if (!text.trim()) throw denied()
    checkSecrets(text)
    return { path: parts.join('/'), text }
  } catch {
    throw denied()
  }
}
