// An optional workstation check. This never runs an agent task or a login command.
import { it, expect } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { findTool, inTaskDirectory, identity, processEnv } from '../src/main/assistant/installed'
import { argumentsFor } from '../src/main/assistant/cli'
const selection = process.env.FORKWING_VERIFY_CLIENTS
for (const provider of ['codex', 'claude'] as const) {
  it.runIf(selection === 'both' || selection === provider)(
    'verifies the installed ' + provider + ' publisher, version and supported switches',
    async () => {
      const tool = await findTool(provider)
      if (!tool)
        throw new Error('No supported signed installation of ' + provider + ' in a known location.')
      await inTaskDirectory(async (cwd) => {
        expect((await identity(tool.path)) === tool.identity).toBe(true)
        const args = provider === 'codex' ? ['exec', '--help'] : ['--help']
        const { stdout } = await promisify(execFile)(tool.path, args, {
          cwd,
          env: processEnv(cwd),
          windowsHide: true,
          timeout: 10000,
          encoding: 'utf8',
          maxBuffer: 131072,
        }).catch(() => {
          throw new Error('Could not inspect ' + provider + ' help.')
        })
        const flags = new Set(argumentsFor(provider).filter((a) => a.startsWith('--')))
        const missing = [...flags].filter((flag) => !stdout.includes(flag))
        expect(missing).toEqual([])
        console.info('Verified ' + provider + ' ' + tool.version + ' · ' + flags.size + ' options')
      })
    },
    100000,
  )
}
