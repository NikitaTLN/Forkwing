import { spawn } from 'node:child_process'
import type { Provider } from '../../shared/assistant'
import { Problem } from '../../shared/model'
import { processEnv, identity, inTaskDirectory, type SignedTool } from './installed'

const outputLimit = 2_000_000
const maxDuration = 5 * 60_000
const maxText = 65000

export function argumentsFor(provider: Provider) {
  if (provider === 'claude')
    return [
      '--print',
      '--safe-mode',
      '--restricted',
      '--strict-mcp-config',
      '--no-chrome',
      '--disable-slash-commands',
      '--tools',
      '',
      '--permission-mode',
      'dontAsk',
      '--permission-prompts',
      'none',
      '--no-session-persistence',
      '--output-format',
      'json',
    ]
  const disabled = [
    'hooks',
    'plugins',
    'apps',
    'shell_tool',
    'shell_snapshot',
    'computer_use',
    'browser_use',
    'browser_use_external',
    'image_generation',
    'view_image',
    'memories',
    'skill_mcp_dependency_install',
    'multi_agent',
    'multi_agent_v2',
    'code_mode',
    'code_mode_host',
    'unified_exec',
    'remote_plugin',
    'external_agent_memory_import',
  ]
  return [
    'exec',
    '--ephemeral',
    '--ignore-user-config',
    '--no-subagents',
    '--sandbox',
    'read-only',
    '--skip-git-repo-check',
    ...disabled.flatMap((key) => ['--disable', key]),
    '-c',
    'skills.bundled.enabled=false',
    '-c',
    'web_search="disabled"',
    '-c',
    'project_doc_max_bytes=0',
    '-c',
    'approval_policy="never"',
    '--color',
    'never',
    '--json',
    '-',
  ]
}

function failure() {
  return new Problem(
    'failed',
    'The local client could not complete this task. Check its version and sign-in outside Forkwing, then try again.',
  )
}
function cancelled() {
  return new Problem(
    'cancelled',
    'Stopped. A request already delivered to the provider may still count toward usage.',
  )
}
export function readResult(provider: Provider, output: string) {
  let text: unknown
  let complete = false
  try {
    if (provider === 'claude') {
      const data = JSON.parse(output)
      complete = data?.type === 'result' && data.subtype === 'success' && data.is_error === false
      text = data?.result
    } else {
      for (const line of output.split(/\r?\n/)) {
        if (!line.trim()) continue
        if (complete) throw failure()
        const event = JSON.parse(line)
        if (event?.type === 'turn.failed' || event?.type === 'error') throw failure()
        if (event?.type === 'item.completed' && event.item?.type === 'agent_message')
          text = event.item.text
        if (event?.type === 'turn.completed') complete = true
      }
    }
  } catch {
    throw failure()
  }
  if (!complete || typeof text !== 'string' || !text.trim()) throw failure()
  if (text.length > maxText)
    throw new Problem('failed', 'The answer was too long. Ask a narrower question.')
  // Only return the final answer. Never forward diagnostics, internal events or command output.
  return text
}

function launch(tool: SignedTool, input: string, cwd: string, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(cancelled())
    const child = spawn(tool.path, argumentsFor(tool.provider), {
      cwd,
      env: processEnv(cwd),
      windowsHide: true,
      shell: false,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    let bytes = 0
    const chunks: Buffer[] = []
    let reason: Problem | undefined
    const stop = (error: Problem) => {
      reason ??= error
      child.kill('SIGKILL')
    }
    const timer = setTimeout(
      () => stop(new Problem('failed', 'The task exceeded five minutes and was stopped.')),
      maxDuration,
    )
    const abort = () => stop(cancelled())
    signal.addEventListener('abort', abort, { once: true })
    child.stdout.on('data', (data: Buffer) => {
      bytes += data.length
      if (bytes > outputLimit) stop(failure())
      else chunks.push(data)
    })
    child.stdin.on('error', () => stop(failure()))
    child.stdout.on('error', () => stop(failure()))
    child.on('error', () => {
      reason ??= failure()
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      if (code !== 0 || reason || signal.aborted)
        return reject(reason ?? (signal.aborted ? cancelled() : failure()))
      try {
        resolve(readResult(tool.provider, Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        reject(error)
      }
    })
    child.stdin.end(input, 'utf8')
  })
}

export async function execute(tool: SignedTool, input: string, signal: AbortSignal) {
  if (signal.aborted) throw cancelled()
  try {
    return await inTaskDirectory(async (cwd) => {
      if ((await identity(tool.path)) !== tool.identity)
        throw new Problem('changed', 'The client changed. Select it again.')
      return launch(tool, input, cwd, signal)
    })
  } catch (error) {
    if (error instanceof Problem) throw error
    throw failure()
  }
}
