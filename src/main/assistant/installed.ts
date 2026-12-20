import { execFile } from 'node:child_process'
import { mkdtemp, realpath, rm, stat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import type { Provider } from '../../shared/assistant'
import { Problem } from '../../shared/model'

const runFile = promisify(execFile)
const windows = process.platform === 'win32'
const home = homedir()
const windowsRoot = process.env.SystemRoot || 'C:\\Windows'

export type SignedTool = {
  provider: Provider
  path: string
  version: string
  identity: string
}

// Leave credentials, proxy addresses, debug switches and runtime overrides out.
// The signed tool handles its own login, using its normal platform profile.
export function processEnv(work: string) {
  const env: NodeJS.ProcessEnv = {
    HOME: home,
    TEMP: work,
    TMP: work,
    TMPDIR: work,
    NO_COLOR: '1',
    PATH: windows ? windowsRoot + '\\System32;' + windowsRoot : '/usr/bin:/bin:/usr/sbin:/sbin',
  }
  if (windows) {
    env.SystemRoot = windowsRoot
    env.WINDIR = windowsRoot
    env.USERPROFILE = home
    for (const key of [
      'LOCALAPPDATA',
      'APPDATA',
      'HOMEDRIVE',
      'HOMEPATH',
      'ProgramFiles',
      'ProgramData',
      'USERNAME',
    ])
      if (process.env[key]) env[key] = process.env[key]
  } else {
    env.LANG = 'en_US.UTF-8'
    if (process.env.USER) env.USER = process.env.USER
  }
  return env
}

// PATH supplies candidate filenames only. A located file still has to pass the
// native signature, publisher and version checks before it can ever run a task.
export function candidates(provider: Provider) {
  if (!['win32', 'darwin'].includes(process.platform)) return []
  const name = provider + (windows ? '.exe' : '')
  const installs = path.join(home, '.local', 'share', 'mise', 'installs')
  const locations = new Map<string, string>()
  const key = (s: string) => (windows ? s.toLowerCase() : s)
  function add(dir: string) {
    if (!localFile(dir)) return
    const base = path.resolve(dir)
    if (
      key(base) === key(process.cwd()) ||
      /(?:^|[\\/])(?:node_modules[\\/]\.bin|shims)(?:[\\/]|$)/i.test(base)
    )
      return
    const file = path.join(base, name)
    if (!locations.has(key(file))) locations.set(key(file), file)
    return base
  }
  add(path.join(home, '.local', 'bin'))
  for (const id of provider === 'claude' ? ['claude', 'claude-code'] : ['codex']) {
    for (const release of ['latest', 'global']) {
      const dir = path.join(installs, id, release)
      add(path.join(dir, 'bin'))
      add(dir)
    }
  }
  if (!windows) {
    add('/opt/homebrew/bin')
    add('/usr/local/bin')
    if (provider === 'codex') add('/Applications/Codex.app/Contents/Resources')
  }
  const search: string[] = []
  for (const raw of (process.env.PATH ?? '').split(path.delimiter).slice(0, 128)) {
    const dir = raw.trim().replace(/^"([^"]+)"$/, '$1')
    const base = add(windows ? dir.replaceAll('/', '\\') : dir)
    if (base) search.push(base)
  }
  // An npm launcher is a script. Check its platform package for the signed
  // native binary instead of invoking the script or following its instructions.
  if (provider === 'codex' && (process.arch === 'x64' || process.arch === 'arm64')) {
    const target =
      (process.arch === 'arm64' ? 'aarch64' : 'x86_64') +
      (windows ? '-pc-windows-msvc' : '-apple-darwin')
    const module = 'codex-' + process.platform + '-' + process.arch
    const prefixes = windows
      ? [path.join(home, 'AppData', 'Roaming', 'npm'), ...search]
      : [
          '/opt/homebrew/lib',
          '/usr/local/lib',
          ...search
            .filter((s) => path.basename(s) === 'bin')
            .map((s) => path.join(path.dirname(s), 'lib')),
        ]
    for (const prefix of prefixes) {
      const scope = path.join(prefix, 'node_modules', '@openai')
      for (const pkg of [
        path.join(scope, 'codex'),
        path.join(scope, module),
        path.join(scope, 'codex', 'node_modules', '@openai', module),
      ]) {
        add(path.join(pkg, 'vendor', target, 'bin'))
      }
    }
  }
  return [...locations.values()]
}

export function localFile(file: string) {
  return (
    path.isAbsolute(file) &&
    (!windows || /^[A-Za-z]:\\[^:]*$/.test(file)) &&
    !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(file)
  )
}

export async function inTaskDirectory<T>(operation: (cwd: string) => Promise<T>) {
  const root = await realpath(tmpdir())
  if (!localFile(root)) throw new Error('Expected local temporary storage.')
  const cwd = await mkdtemp(path.join(root, 'forkwing-task-'))
  try {
    return await operation(cwd)
  } finally {
    if (path.dirname(cwd) === root && path.basename(cwd).startsWith('forkwing-task-'))
      await rm(cwd, { recursive: true, force: true, maxRetries: 2 }).catch(() => {})
  }
}

const winPublisher = { codex: 'OpenAI OpCo, LLC', claude: 'Anthropic, PBC' }
const macRequirements = {
  codex:
    'certificate leaf[subject.OU] = "2DC432GLL2" and (identifier "codex" or identifier "com.openai.codex.cli")',
  claude: 'certificate leaf[subject.OU] = "Q6L2SF6YDW" and identifier "com.anthropic.claude-code"',
}

// The script is constant. The executable path is data and never PowerShell source.
const verifyWindows = String.raw`$ErrorActionPreference='Stop'
$sig=Microsoft.PowerShell.Security\Get-AuthenticodeSignature -LiteralPath $env:FORKWING_VERIFY_FILE
if ($sig.Status -ne 'Valid' -or !$sig.SignerCertificate) { exit 1 }
$name=$sig.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false)
[Console]::Write($name)`
async function signed(file: string, provider: Provider, cwd: string) {
  const options = {
    encoding: 'utf8' as const,
    cwd,
    env: processEnv(cwd),
    windowsHide: true,
    timeout: 15000,
    maxBuffer: 16384,
  }
  if (windows) {
    if (!localFile(windowsRoot)) return false
    const ps = path.join(windowsRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const { stdout } = await runFile(
      ps,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', verifyWindows],
      { ...options, env: { ...options.env, FORKWING_VERIFY_FILE: file } },
    )
    return stdout.trim() === winPublisher[provider]
  }
  if (process.platform !== 'darwin') return false
  await runFile(
    '/usr/bin/codesign',
    ['--verify', '--strict', '-R=anchor apple generic and ' + macRequirements[provider], file],
    options,
  )
  return true
}

export async function identity(file: string) {
  const attrs = await stat(file, { bigint: true })
  if (!attrs.isFile() || !attrs.size) throw new Error('Expected a local application.')
  return [attrs.dev, attrs.ino, attrs.size, attrs.mtimeNs, attrs.ctimeNs].join('/')
}
export function supported(provider: Provider, text: string) {
  const match =
    provider === 'codex'
      ? /^codex-cli (0\.(\d+)\.\d+)$/.exec(text.trim())
      : /^(2\.(\d+)\.(\d+)) \(Claude Code\)$/.exec(text.trim())
  if (!match) return
  if (
    provider === 'codex'
      ? Number(match[2]) < 179
      : Number(match[2]) < 1 || (match[2] === '1' && Number(match[3]) < 353)
  )
    return
  return match[1]
}

type ProbeFailure = 'missing' | 'invalid' | 'publisher' | 'timeout' | 'unreadable' | 'version'
const reasons: Record<ProbeFailure, string> = {
  missing: windows
    ? 'No native executable was found. Install the official CLI or choose its executable. Restart Forkwing if you recently changed PATH.'
    : 'No native executable was found. Finder may use different search paths from your terminal. Choose the signed native client executable.',
  invalid: 'Choose the native client executable on this computer. Scripts and launchers cannot be used.',
  publisher:
    'A program was found, but its publisher signature could not be verified. Choose the signed client from the official installer.',
  timeout:
    'Checking the installed program took too long. Try again or choose another signed installation.',
  unreadable: 'The client was found but could not be checked. Check permissions and try again.',
  version:
    'The signed client returned an unsupported version. Update it or choose another installation.',
}
async function probe(provider: Provider, candidate: string): Promise<SignedTool | ProbeFailure> {
  const allowed = (file: string) =>
    localFile(file) && (!windows || path.basename(file).toLowerCase() === provider + '.exe')
  if (!allowed(candidate)) return 'invalid'
  let stage: ProbeFailure = 'missing'
  try {
    const file = await realpath(candidate)
    if (!allowed(file)) return 'invalid'
    stage = 'unreadable'
    const marker = await identity(file)
    return await inTaskDirectory<SignedTool | ProbeFailure>(async (cwd) => {
      stage = 'publisher'
      if (!(await signed(file, provider, cwd))) return 'publisher'
      stage = 'unreadable'
      if (marker !== (await identity(file))) return 'unreadable'
      const { stdout } = await runFile(file, ['--version'], {
        cwd,
        env: processEnv(cwd),
        windowsHide: true,
        timeout: 10000,
        maxBuffer: 2048,
        encoding: 'utf8',
      })
      const version = supported(provider, stdout)
      if (!version) return 'version'
      if (marker !== (await identity(file))) return 'unreadable'
      return { provider, path: file, version, identity: marker }
    })
  } catch (error) {
    // Surface only the failed step. Never leak filenames, command lines or stderr.
    const fault = error as NodeJS.ErrnoException & { killed?: boolean }
    if (fault.killed) return 'timeout'
    if (stage === 'missing' && fault.code !== 'ENOENT' && fault.code !== 'ENOTDIR') return 'unreadable'
    return stage
  }
}

export async function inspect(provider: Provider, candidate: string): Promise<SignedTool | undefined> {
  const result = await probe(provider, candidate)
  return typeof result === 'string' ? undefined : result
}

export async function findTool(provider: Provider, specific?: string): Promise<SignedTool> {
  const priority: ProbeFailure[] = [
    'missing',
    'invalid',
    'unreadable',
    'publisher',
    'timeout',
    'version',
  ]
  let reason: ProbeFailure = 'missing'
  for (const file of specific === undefined ? candidates(provider) : [specific]) {
    const result = await probe(provider, file)
    if (typeof result !== 'string') return result
    if (priority.indexOf(result) > priority.indexOf(reason)) reason = result
  }
  throw new Problem(
    reason === 'invalid' ? 'invalid' : reason === 'missing' ? 'missing' : 'failed',
    reasons[reason],
  )
}
