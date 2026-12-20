import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { Problem } from '../shared/model'

const api = 'https://api.github.com'
const version = '2026-03-10'
const headers = {
  'User-Agent': 'Forkwing-Desktop',
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': version,
}
const maxBytes = 12 * 1024 * 1024
export type Method = 'GET' | 'POST' | 'PATCH'
export type Payload = Record<string, unknown>
export type Request = (path: string, method?: Method, data?: Payload) => Promise<unknown>
export function query(path: string, params: Record<string, string | number>) {
  const values = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))
  return path + (path.includes('?') ? '&' : '?') + values
}
export function failure(
  status: number,
  write: boolean,
  rate?: string | null,
  reset?: string | null,
): Problem {
  if (status === 401)
    return new Problem('expired', 'Your GitHub session expired. Reconnect to continue.')
  if (status === 429 || rate === '0') {
    const time = Number(reset) * 1000
    const retry =
      Number.isFinite(time) && time > Date.now()
        ? 'Try again after ' + new Date(time).toLocaleTimeString() + '.'
        : 'Wait before refreshing.'
    return new Problem('rate', 'GitHub’s request limit was reached. ' + retry)
  }
  if (status === 403 || status === 451)
    return new Problem(
      'denied',
      'GitHub denied this request. Check repository permissions and organization approval.',
    )
  if (status === 404 || status === 410)
    return new Problem('missing', 'GitHub could not find this item or you no longer have access.')
  if (status === 409)
    return new Problem('conflict', 'The repository changed or is empty. Refresh and check the branch.')
  if (status === 422 || status === 400)
    return new Problem(
      'invalid',
      'GitHub could not accept this request. Check the fields, line positions and permissions.',
    )
  if (write)
    return new Problem('uncertain', 'GitHub did not confirm the result. Check before sending again.')
  if (!status) return new Problem('offline', 'Could not reach GitHub. Check your connection and retry.')
  return new Problem('failed', 'GitHub could not complete the request. Try refreshing later.')
}

function endpoint(path: string) {
  if (
    !/^\/(?:user(?:[/?]|$)|repos\/|search\/issues\?)/.test(path) ||
    /[\\\r\n#]/.test(path) ||
    new URL(path, api).origin !== api
  )
    throw new Problem('invalid', 'Invalid GitHub destination.')
  return api + path
}
export async function bounded(response: Response, limit: number) {
  if (Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel()
    throw new Problem('failed', 'The response is too large to open safely. View it on GitHub.')
  }
  const reader = response.body?.getReader()
  if (!reader) throw new Problem('failed', 'The response was empty.')
  let length = 0
  const parts: Uint8Array[] = []
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > limit) {
      await reader.cancel()
      throw new Problem('failed', 'The response is too large to open safely. View it on GitHub.')
    }
    parts.push(value)
  }
  return Buffer.concat(parts)
}

export function direct(token?: string, expires?: number): Request {
  return async (path, method = 'GET', data) => {
    const dest = endpoint(path)
    const write = method !== 'GET'
    if (!token && write) throw new Problem('denied', 'Public browsing is read-only.')
    if (expires && Date.now() >= expires) throw failure(401, false)
    try {
      const response = await fetch(dest, {
        method,
        headers: {
          ...headers,
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(data ? { 'Content-Type': 'application/json' } : {}),
        },
        redirect: 'error',
        signal: AbortSignal.timeout(25000),
        body: data ? JSON.stringify(data) : undefined,
      })
      if (!response.ok) {
        await response.body?.cancel().catch(() => {})
        throw failure(
          response.status,
          write,
          response.headers.get('x-ratelimit-remaining'),
          response.headers.get('x-ratelimit-reset'),
        )
      }
      return JSON.parse((await bounded(response, maxBytes)).toString('utf8')) as unknown
    } catch (error) {
      if (error instanceof Problem && (!write || error.code !== 'failed')) throw error
      throw failure(0, write)
    }
  }
}

export function findCli() {
  const files =
    process.platform === 'win32'
      ? [join(process.env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI', 'gh.exe')]
      : ['/opt/homebrew/bin/gh', '/usr/local/bin/gh', '/usr/bin/gh']
  return files.find((file) => existsSync(file))
}

// Do not inherit auth, proxy, debug or Git overrides from the parent.
function cliEnvironment() {
  const env: NodeJS.ProcessEnv = {
    GH_PROMPT_DISABLED: '1',
    GH_NO_UPDATE_NOTIFIER: '1',
    GH_PAGER: 'cat',
    NO_COLOR: '1',
  }
  for (const key of [
    'HOME',
    'USERPROFILE',
    'SystemRoot',
    'LOCALAPPDATA',
    'APPDATA',
    'HOMEDRIVE',
    'HOMEPATH',
    'TMPDIR',
    'TEMP',
    'TMP',
    'XDG_CONFIG_HOME',
  ])
    if (process.env[key]) env[key] = process.env[key]
  return env
}

// gh api follows the active CLI account, which may change between calls.
export function cliRequest(executable: string): Request {
  return async (path, method = 'GET', data) => {
    endpoint(path)
    if (method !== 'GET' || data) throw new Problem('denied', 'Browsing access cannot send changes.')
    const args = [
      'api',
      '--hostname',
      'github.com',
      '--include',
      '--method',
      'GET',
      '-H',
      'Accept: ' + headers.Accept,
      '-H',
      'X-GitHub-Api-Version: ' + version,
      path,
    ]
    return new Promise<unknown>((resolve, reject) => {
      const child = execFile(
        executable,
        args,
        {
          env: cliEnvironment(),
          windowsHide: true,
          timeout: 30000,
          maxBuffer: maxBytes,
          encoding: 'utf8',
        },
        (error, stdout, stderr) => {
          const status = Number(/^HTTP\/\S+ (\d+)/.exec(stdout)?.[1] ?? 0)
          if (error || status < 200 || status > 299) {
            if (!status && /auth login|not logged in/i.test(stderr)) return reject(failure(401, false))
            return reject(
              failure(
                status,
                false,
                /^x-ratelimit-remaining:\s*0\s*$/im.test(stdout) ? '0' : undefined,
                /^x-ratelimit-reset:\s*(\d+)/im.exec(stdout)?.[1],
              ),
            )
          }
          try {
            const boundary = /\r?\n\r?\n/.exec(stdout)
            if (!boundary) throw new Error()
            resolve(JSON.parse(stdout.slice(boundary.index + boundary[0].length)))
          } catch {
            reject(failure(0, false))
          }
        },
      )
      child.stdin?.on('error', () => {})
      child.stdin?.end()
    })
  }
}

// Only after the native, per-submission consent prompt. Never expose the credential
// to the renderer or store. The caller verifies /user on this same transport.
export async function cliPublication(
  executable: string,
  login: string,
  consent: () => Promise<boolean>,
): Promise<Request> {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/.test(login))
    throw new Problem('invalid', 'Select a GitHub account first.')
  if (!(await consent()))
    throw new Problem('cancelled', 'Publication canceled. Your draft is still saved.')
  return new Promise((resolve, reject) => {
    const child = execFile(
      executable,
      ['auth', 'token', '--hostname', 'github.com', '--user', login],
      // Allow extra time for gh to rotate expiring credentials before giving up.
      { env: cliEnvironment(), windowsHide: true, timeout: 180000, maxBuffer: 16384, encoding: 'utf8' },
      (error, output) => {
        const value = output.trim()
        if (error || !value || /\s/.test(value))
          return reject(
            new Problem(
              'denied',
              'GitHub CLI could not authorize this account. Check your CLI sign-in or use a GitHub App.',
            ),
          )
        resolve(direct(value))
      },
    )
    child.stdin?.on('error', () => {})
    child.stdin?.end()
  })
}

// Only simultaneous reads are shared. Each signed-in account has a separate instance.
export function coalesce(send: Request): Request {
  const inflight = new Map<string, Promise<unknown>>()
  return (path, method = 'GET', data) => {
    if (method !== 'GET') return send(path, method, data)
    const existing = inflight.get(path)
    if (existing) return existing
    const result = send(path).finally(() => inflight.delete(path))
    inflight.set(path, result)
    return result
  }
}
