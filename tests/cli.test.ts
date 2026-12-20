import { beforeEach, afterEach, it, expect, vi } from 'vitest'
import { cliRequest, cliPublication } from '../src/main/transport'

const spy = vi.hoisted(() => ({ run: vi.fn(), input: vi.fn(), output: '', stderr: '', exit: false }))
vi.mock('node:child_process', () => ({
  execFile: (
    exe: string,
    args: string[],
    options: unknown,
    done: (error: Error | null, output: string, stderr: string) => void,
  ) => {
    spy.run(exe, args, options)
    return {
      stdin: {
        on: () => {},
        end: (body: string) => {
          spy.input(body)
          done(spy.exit ? new Error('CLI error') : null, spy.output, spy.stderr)
        },
      },
    }
  },
}))
const send = cliRequest('local-gh')
beforeEach(() => {
  vi.clearAllMocks()
  spy.output = 'HTTP/2.0 200 OK\r\nContent-Type: application/json\r\n\r\n{"id":99}'
  spy.exit = false
  spy.stderr = ''
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

it('reads from the fixed host without exporting tokens or inheriting auth overrides', async () => {
  for (const name of [
    'GH_TOKEN',
    'GITHUB_TOKEN',
    'GH_HOST',
    'GH_DEBUG',
    'GH_CONFIG_DIR',
    'HTTPS_PROXY',
    'NODE_OPTIONS',
    'GIT_ASKPASS',
    'ELECTRON_RUN_AS_NODE',
  ])
    vi.stubEnv(name, 'fixture-override')
  expect(await send('/repos/example/test/issues/1/comments')).toEqual({ id: 99 })
  const [exe, args, options] = spy.run.mock.calls[0]
  expect(exe).toBe('local-gh')
  expect(args).toEqual([
    'api',
    '--hostname',
    'github.com',
    '--include',
    '--method',
    'GET',
    '-H',
    'Accept: application/vnd.github+json',
    '-H',
    expect.stringMatching(/^X-GitHub-Api-Version:/),
    '/repos/example/test/issues/1/comments',
  ])
  expect(options.shell).toBeFalsy()
  expect(options.env.GH_PROMPT_DISABLED).toBe('1')
  expect(JSON.stringify(options.env)).not.toContain('fixture-override')
  expect(spy.input).toHaveBeenCalledWith(undefined)
})
it('reads LF and CRLF headers and stops before launching an unexpected destination', async () => {
  spy.output = spy.output.replaceAll('\r\n', '\n')
  expect(await send('/user')).toEqual({ id: 99 })
  expect(spy.input).toHaveBeenCalledWith(undefined)
  await expect(send('https://outside.test/user')).rejects.toMatchObject({ code: 'invalid' })
  expect(spy.run).toHaveBeenCalledOnce()
})
it('discards CLI errors that include private details, and surfaces rate reset times', async () => {
  spy.output =
    'HTTP/2.0 403 Forbidden\nX-Ratelimit-Remaining: 0\nX-Ratelimit-Reset: ' +
    (Math.floor(Date.now() / 1000) + 3600) +
    '\n\nsensitive'
  spy.exit = true
  spy.stderr = 'private information'
  await expect(send('/user')).rejects.toMatchObject({
    code: 'rate',
    message: expect.stringMatching(/Try again after/),
  })
  spy.output = ''
  spy.stderr = 'Run gh auth login to continue'
  await expect(send('/user')).rejects.toMatchObject({ code: 'expired' })
})
it('blocks all writes on the active CLI account and requires per-action permission', async () => {
  for (const method of ['POST', 'PATCH'] as const)
    await expect(send('/repos/example/test/issues', method, {})).rejects.toMatchObject({
      code: 'denied',
    })
  await expect(cliPublication('local-gh', 'example', async () => false)).rejects.toMatchObject({
    code: 'cancelled',
  })
  await expect(cliPublication('local-gh', '--wrong', async () => true)).rejects.toMatchObject({
    code: 'invalid',
  })
  expect(spy.run).not.toHaveBeenCalled()
})

it('binds preflight and write to one login, discards unreadable responses and never forwards process errors', async () => {
  const http = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ id: 10 }))
    .mockResolvedValueOnce(new Response('partial', { status: 201 }))
  vi.stubGlobal('fetch', http)
  vi.stubEnv('GITHUB_TOKEN', 'fixture-override')
  spy.output = 'test-only-credential\r\n'
  const publish = await cliPublication('local-gh', 'example', async () => true)
  expect(spy.run).toHaveBeenCalledWith(
    'local-gh',
    ['auth', 'token', '--hostname', 'github.com', '--user', 'example'],
    expect.objectContaining({ windowsHide: true }),
  )
  const options = spy.run.mock.calls[0][2]
  expect(options.shell).toBeFalsy()
  expect(options.timeout).toBeGreaterThan(0)
  expect(options.timeout).toBeLessThanOrEqual(180000)
  expect(JSON.stringify(options.env)).not.toContain('fixture-override')
  expect(await publish('/user')).toEqual({ id: 10 })
  await expect(publish('/repos/example/test/issues', 'POST', { body: 'sample' })).rejects.toMatchObject({
    code: 'uncertain',
  })
  expect(spy.run).toHaveBeenCalledOnce()
  for (const [url, init] of http.mock.calls) {
    expect(new URL(url).origin).toBe('https://api.github.com')
    expect(init.redirect).toBe('error')
    expect(init.headers.Authorization).toBe('Bearer test-only-credential')
  }
  expect(http.mock.calls[1][1].body).toBe(JSON.stringify({ body: 'sample' }))
  spy.exit = true
  spy.stderr = 'private information'
  await expect(cliPublication('local-gh', 'example', async () => true)).rejects.toMatchObject({
    code: 'denied',
    message: expect.not.stringMatching(/private|test-only/),
  })
})
