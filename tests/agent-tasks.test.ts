import { afterEach, describe, expect, it, vi } from 'vitest'
import { randomUUID } from 'node:crypto'
import { mkdtemp, mkdir, writeFile, rm, realpath } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { type Provider } from '../src/shared/assistant'
import type { Clients } from '../src/main/assistant/tasks'
import { emptyDraft, Problem } from '../src/shared/model'
import { FakeGitHub, harness, me, other, project, system } from './harness'

const signed = (provider: Provider) => ({
  provider,
  path: 'verified-local-client',
  version: provider === 'codex' ? '0.179.0' : '2.1.353',
  identity: 'test-file',
})
function setup() {
  const fixture = new FakeGitHub()
  Object.assign(fixture.issue, { id: 640, repository_url: 'https://api.github.com/repos/fixture/lab' })
  const clients: Clients = {
    find: vi.fn(async (provider: Provider) => signed(provider)),
    verify: vi.fn(async (provider: Provider) => signed(provider)),
    choose: vi.fn(async () => undefined),
    approve: vi.fn(async () => true),
    execute: vi.fn(async () => 'Read-only result.'),
  }
  return { ...harness(fixture, undefined, { ...system, clients }), clients }
}
async function ready(provider: Provider = 'codex') {
  const h = setup()
  const scope = await h.connect()
  const target = { ...scope, task: randomUUID(), number: 1 }
  const start = { ...target, provider, custom: false, terms: provider === 'claude' }
  await h.invoke('agentStart', start)
  const preview = () =>
    h.invoke('agentPreview', { ...target, instructions: 'List next steps.', description: true })
  const run = (ticket: string) => h.invoke('agentRun', { ...target, ticket })
  return { ...h, scope, target, start, preview, run }
}
afterEach(() => vi.useRealTimers())
describe('on-demand issue tasks', () => {
  it('refuses demos, extra IPC fields and Claude without eligibility confirmation before any executable lookup', async () => {
    const h = setup()
    const { key, projects } = await h.invoke('connect', { mode: 'demo' })
    const demo = await h.invoke('select', { session: key, name: projects[0].fullName })
    const data = {
      task: randomUUID(),
      number: 1,
      provider: 'claude' as const,
      custom: false,
      terms: false,
    }
    await expect(
      h.invoke('agentStart', { ...data, terms: true, session: demo.key, repo: demo.selected!.id }),
    ).rejects.toMatchObject({ code: 'denied' })
    const scope = await h.connect()
    await expect(h.invoke('agentStart', { ...scope, ...data })).rejects.toMatchObject({ code: 'denied' })
    expect(
      await h.service.invoke('agentStart', {
        ...scope,
        ...data,
        terms: true,
        path: '/bin/sh',
        args: [],
      }),
    ).toMatchObject({ ok: false, code: 'invalid' })
    expect(h.clients.find).not.toHaveBeenCalled()
  })
  it.each(['codex', 'claude'] as const)(
    'sends only the exact preview through %s once and never submits to GitHub',
    async (provider) => {
      const h = await ready(provider)
      const issue = { ...h.scope, kind: 'issue' as const, number: 1 }
      await h.invoke('save', { ...issue, draft: { ...emptyDraft(), body: 'Private draft' } })
      const preview = await h.invoke('agentPreview', {
        ...h.target,
        instructions: 'Write a reply.',
        description: false,
      })
      expect(preview).toMatchObject({
        provider,
        private: true,
        project: project.full_name,
        description: false,
      })
      expect(preview.prompt).toContain('Example issue')
      expect(JSON.stringify(preview)).not.toMatch(
        /Private draft|Description\.|verified-local-client|test-file|tester/,
      )
      expect(h.clients.execute).not.toHaveBeenCalled()
      await expect(h.run(preview.ticket)).resolves.toBe('Read-only result.')
      expect(h.clients.approve).toHaveBeenCalledWith(preview)
      expect(h.clients.execute).toHaveBeenCalledWith(
        signed(provider),
        preview.prompt,
        expect.any(AbortSignal),
      )
      await expect(h.run(preview.ticket)).rejects.toMatchObject({ code: 'conflict' })
      expect(h.clients.execute).toHaveBeenCalledOnce()
      expect(h.fixture.writes).toEqual([])
      expect((await h.invoke('load', issue)).draft.body).toBe('Private draft')
    },
  )
  it.each(['account', 'repository', 'visibility', 'issue', 'replacement', 'denied', 'expired'] as const)(
    'stops when %s changes after preview',
    async (what) => {
      const h = await ready()
      const { ticket } = await h.preview()
      if (what === 'account') h.fixture.identity = other
      if (what === 'repository') h.fixture.project.id++
      if (what === 'visibility') h.fixture.project.private = false
      if (what === 'issue') h.fixture.issue.body = 'Edited after preview'
      if (what === 'replacement')
        vi.mocked(h.clients.verify).mockResolvedValue({ ...signed('codex'), identity: 'new-binary' })
      if (what === 'denied') vi.mocked(h.clients.approve).mockResolvedValue(false)
      if (what === 'expired') {
        vi.useFakeTimers()
        vi.advanceTimersByTime(310000)
      }
      await expect(h.run(ticket)).rejects.toThrow()
      expect(h.clients.execute).not.toHaveBeenCalled()
      expect(h.fixture.writes).toEqual([])
    },
  )
  it('rejects a PR, a mismatched issue or an unverified tool', async () => {
    const h = await ready()
    h.fixture.issue.pull_request = {}
    await expect(h.preview()).rejects.toMatchObject({ code: 'changed' })
    await expect(
      h.invoke('agentContext', { ...h.target, number: 9, pick: 'checkout' }),
    ).rejects.toMatchObject({ code: 'cancelled' })
    expect(h.clients.choose).not.toHaveBeenCalled()
    vi.mocked(h.clients.find).mockResolvedValue(undefined)
    await expect(h.invoke('agentStart', h.start)).rejects.toMatchObject({ code: 'missing' })
    expect(h.clients.execute).not.toHaveBeenCalled()
  })
  it('takes a single selected file and rejects changes before launch', async () => {
    const h = await ready()
    const parent = await realpath(tmpdir())
    const root = await mkdtemp(path.join(parent, 'forkwing-source-'))
    try {
      const meta = path.join(root, '.git')
      await mkdir(meta)
      const file = path.join(root, 'example.ts')
      await writeFile(
        path.join(meta, 'config'),
        '[remote "origin"]\n url = git@github.com:' + project.full_name + '.git\n',
      )
      await writeFile(file, 'const sample=true')
      vi.mocked(h.clients.choose).mockResolvedValueOnce(root).mockResolvedValueOnce(file)
      await h.invoke('agentContext', { ...h.target, pick: 'checkout' })
      const choice = await h.invoke('agentContext', { ...h.target, pick: 'source' })
      expect(choice.file).toBe('example.ts')
      const preview = await h.preview()
      expect(preview.prompt).toContain('const sample=true')
      expect(preview.prompt).not.toContain(root)
      await writeFile(file, 'const sample=false')
      await expect(h.run(preview.ticket)).rejects.toMatchObject({ code: 'changed' })
      expect(h.clients.execute).not.toHaveBeenCalled()
      expect((await h.preview()).prompt).toContain('const sample=false')
      await h.invoke('agentContext', { ...h.target, pick: 'remove' })
      expect((await h.preview()).prompt).not.toContain('example.ts')
    } finally {
      if (path.dirname(root) === parent && path.basename(root).startsWith('forkwing-source-'))
        await rm(root, { recursive: true, force: true })
    }
  })
  it('drops even a successful answer when GitHub changed accounts while the client was running', async () => {
    const h = await ready()
    const { ticket } = await h.preview()
    vi.mocked(h.clients.execute).mockImplementation(async () => {
      h.fixture.identity = other
      return 'Belongs to the original account'
    })
    await expect(h.run(ticket)).rejects.toMatchObject({ code: 'expired' })
    expect(h.fixture.writes).toEqual([])
  })
  it.each(['deleted', 'transferred', 'replaced'] as const)(
    'discards the answer if the issue was %s during execution',
    async (event) => {
      const h = await ready()
      const { ticket } = await h.preview()
      vi.mocked(h.clients.execute).mockImplementation(async () => {
        if (event === 'deleted')
          h.fixture.intercept = async (path) => {
            if (path.endsWith('/issues/1')) throw new Problem('missing', 'Issue missing')
          }
        if (event === 'transferred')
          h.fixture.issue.repository_url = 'https://api.github.com/repos/fixture/other'
        if (event === 'replaced') h.fixture.issue.id = 641
        return 'No longer accessible'
      })
      await expect(h.run(ticket)).rejects.toThrow(/answer was discarded/)
      expect(h.clients.execute).toHaveBeenCalledOnce()
    },
  )
  it('explains a completed request if the final access check cannot reach GitHub', async () => {
    const h = await ready()
    const { ticket } = await h.preview()
    vi.mocked(h.clients.execute).mockImplementation(async () => {
      h.fixture.intercept = async () => {
        throw new Problem('offline', 'Unavailable')
      }
      return 'Done'
    })
    await expect(h.run(ticket)).rejects.toThrow(/client finished.*another charge/)
    expect(h.clients.execute).toHaveBeenCalledOnce()
  })
  it('ignores a late access error from a stopped task but enforces one from its replacement', async () => {
    const h = await ready()
    const { ticket } = await h.preview()
    let rejectOld!: (error: Problem) => void
    h.fixture.intercept = async (path) => {
      if (path.endsWith('/issues/1'))
        return new Promise<never>((_, reject) => {
          rejectOld = reject
        })
    }
    const run = h.run(ticket)
    await vi.waitFor(() => expect(rejectOld).toBeDefined())
    await h.invoke('agentStop', h.target)
    await h.invoke('agentStart', h.start)
    h.fixture.intercept = undefined
    rejectOld(new Problem('expired', 'Previous request'))
    await expect(run).rejects.toMatchObject({ code: 'cancelled' })
    const next = await h.preview()
    h.fixture.identity = other
    await expect(h.run(next.ticket)).rejects.toMatchObject({ code: 'expired' })
    await expect(h.invoke('verify', h.scope)).rejects.toMatchObject({ code: 'expired' })
    expect(h.clients.execute).not.toHaveBeenCalled()
  })
  it('drops a preview when the native confirmation outlives the session', async () => {
    const h = await ready()
    const { ticket } = await h.preview()
    vi.mocked(h.clients.approve).mockImplementation(async () => {
      await h.invoke('leave', { session: h.scope.session, mode: 'keep' })
      return true
    })
    await expect(h.run(ticket)).rejects.toMatchObject({ code: 'cancelled' })
    expect(h.clients.execute).not.toHaveBeenCalled()
  })
  it.each(['stop', 'switch', 'sign out', 'shutdown', 'revoked'])(
    'interrupts active work on %s and drops a late answer',
    async (event) => {
      const h = await ready()
      let started!: (signal: AbortSignal) => void
      const signal = new Promise<AbortSignal>((resolve) => {
        started = resolve
      })
      let finish!: () => void
      vi.mocked(h.clients.execute).mockImplementation(async (_client, _input, signal) => {
        started(signal)
        await new Promise<void>((resolve) => {
          finish = resolve
        })
        return 'late'
      })
      const { ticket } = await h.preview()
      const running = h.run(ticket)
      const session = h.scope.session
      const abort = await signal
      await expect(h.preview()).rejects.toMatchObject({ code: 'conflict' })
      await h.invoke('agentStop', { ...h.target, task: randomUUID() })
      expect(abort.aborted).toBe(false)
      if (event === 'stop') await h.invoke('agentStop', h.target)
      if (event === 'switch') await h.invoke('select', { session, name: project.full_name })
      if (event === 'sign out') await h.invoke('leave', { session, mode: 'keep' })
      if (event === 'shutdown') h.service.stopTasks()
      if (event === 'revoked') {
        h.fixture.identity = { ...me, id: me.id + 1 }
        await expect(h.invoke('verify', h.scope)).rejects.toMatchObject({ code: 'expired' })
      }
      expect(abort.aborted).toBe(true)
      finish()
      await expect(running).rejects.toMatchObject({ code: 'cancelled' })
    },
  )
})
