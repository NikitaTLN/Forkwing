// Launch only a local Node fixture. Do not start a provider or touch a user login.
import { it, expect, vi, beforeEach } from 'vitest'
import { existsSync } from 'node:fs'
import { execute } from '../src/main/assistant/cli'
import { identity, type SignedTool } from '../src/main/assistant/installed'
const fixture = vi.hoisted(() => ({ program: '', started: vi.fn(), closed: vi.fn() }))
vi.mock('node:child_process', async (importOriginal) => {
  const child = await importOriginal<typeof import('node:child_process')>()
  return {
    ...child,
    spawn: (file: string, args: string[], options: import('node:child_process').SpawnOptions) => {
      fixture.started(file, args, options)
      const proc = child.spawn(process.execPath, ['-e', fixture.program], options)
      proc.once('close', fixture.closed)
      return proc
    },
  }
})

let tool: SignedTool
beforeEach(async () => {
  vi.clearAllMocks()
  tool = {
    provider: 'claude',
    path: process.execPath,
    version: 'test',
    identity: await identity(process.execPath),
  }
})
it('delivers user text via stdin with a shell-free fixed command in a disposable empty directory', async () => {
  fixture.program = `
  const fs=require('node:fs')
  if(fs.readdirSync('.').length!==0 || process.env.GITHUB_TOKEN)process.exit(1)
  const value=fs.readFileSync(0,'utf8')
  console.error('internal-only')
  console.log(JSON.stringify({type:'result',subtype:'success',is_error:false,result:value}))
  `
  const privateText = 'A test only\n& | $(example) --flags «Привет»'
  const value = await execute(tool, privateText, new AbortController().signal)
  expect(value).toBe(privateText)
  const [file, args, options] = fixture.started.mock.calls[0]
  expect(file).toBe(tool.path)
  expect(JSON.stringify(args)).not.toContain('example')
  expect(options).toMatchObject({ shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  expect(options.cwd).toMatch(/forkwing-task-/)
  expect(existsSync(options.cwd)).toBe(false)
  expect(fixture.closed).toHaveBeenCalledOnce()
})
it('cancels the process and cleans its working directory', async () => {
  fixture.program = 'setInterval(()=>{},1000)'
  const controller = new AbortController()
  const run = execute(tool, 'Sample', controller.signal)
  await vi.waitFor(() => expect(fixture.started).toHaveBeenCalledOnce())
  controller.abort()
  await expect(run).rejects.toMatchObject({ code: 'cancelled' })
  expect(fixture.closed).toHaveBeenCalledOnce()
  expect(existsSync(fixture.started.mock.calls[0][2].cwd)).toBe(false)
})
it('rejects a swapped file and an already cancelled request before spawning', async () => {
  const controller = new AbortController()
  await expect(
    execute({ ...tool, identity: 'replaced' }, 'Sample', controller.signal),
  ).rejects.toMatchObject({ code: 'changed' })
  controller.abort()
  await expect(execute(tool, 'Sample', controller.signal)).rejects.toMatchObject({ code: 'cancelled' })
  expect(fixture.started).not.toHaveBeenCalled()
})
it.each([
  'process.stdout.write("x".repeat(2200000))',
  'console.error("private detail");process.exit(1)',
])('rejects failed or oversized output without returning diagnostics', async (program) => {
  fixture.program = program
  await expect(execute(tool, 'private detail', new AbortController().signal)).rejects.toMatchObject({
    code: 'failed',
    message: expect.not.stringMatching(/private detail/),
  })
  expect(fixture.closed).toHaveBeenCalledOnce()
  expect(existsSync(fixture.started.mock.calls[0][2].cwd)).toBe(false)
})
