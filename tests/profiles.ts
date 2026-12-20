import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

// Keep restart tests isolated while cleaning even the fixture's temporary app bundle.
export default async function profiles() {
  const base = await realpath(tmpdir())
  const root = await mkdtemp(path.join(base, 'forkwing-suite-'))
  process.env.FORKWING_TEST_ROOT = root
  return async () => {
    const target = await realpath(root)
    if (
      target !== root ||
      path.dirname(target) !== base ||
      !/^forkwing-suite-[A-Za-z0-9]{6}$/.test(path.basename(target))
    )
      throw new Error('Unexpected temporary profile directory.')
    await rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 })
  }
}
