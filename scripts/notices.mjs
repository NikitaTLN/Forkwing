import { createRequire } from 'node:module'
import { realpath, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

// Include the licenses for the complete production dependency tree. Resolve
// package directories through this package's own search paths, including pnpm.
async function directory(name, from) {
  const local = createRequire(path.join(from, 'package.json'))
  for (const search of local.resolve.paths(name) ?? []) {
    try {
      return await realpath(path.join(search, name))
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  throw new Error('Production dependency is missing: ' + name)
}
const packageAt = async (root) => JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'))
export async function collectNotices(outdir) {
  const done = new Map()
  async function visit(root) {
    const pkg = await packageAt(root)
    const key = pkg.name + '@' + pkg.version
    if (done.has(key)) return
    const licenseFiles = (await readdir(root))
      .filter((name) => /^(licen[cs]e|copying)(\.|$)/i.test(name))
      .sort()
    if (!licenseFiles.length) throw new Error('No license found for ' + key)
    const licenses = await Promise.all(
      licenseFiles.map((file) => readFile(path.join(root, file), 'utf8')),
    )
    done.set(key, licenses.join('\n').trim().replaceAll('\r\n', '\n'))
    for (const name of Object.keys(pkg.dependencies ?? {})) await visit(await directory(name, root))
  }
  const meta = await packageAt(process.cwd())
  for (const name of Object.keys(meta.dependencies)) await visit(await directory(name, process.cwd()))
  const contents = [...done.keys()].sort().map((key) => key + '\n\n' + done.get(key))
  const banner = 'Third-party notices for ' + meta.productName + ' ' + meta.version + '\n'
  await writeFile(
    path.join(outdir, 'THIRD-PARTY-NOTICES.txt'),
    [banner, ...contents].join('\n\n-----\n\n') + '\n',
  )
}
