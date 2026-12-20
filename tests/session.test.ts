import { afterEach, describe, it, expect, vi } from 'vitest'
import { DeviceFlow } from '../src/main/device'
import { Store } from '../src/main/store'
import { Problem, emptyDraft } from '../src/shared/model'
import { FakeGitHub, harness, storage, me, other, project, system } from './harness'
import { failure } from '../src/main/transport'

const code = { device_code: 'device-private', user_code: 'TEST-CODE', expires_in: 30, interval: 2 }
const granted = { access_token: 'test-only-access', refresh_token: 'test-only-refresh', expires_in: 60 }
afterEach(() => {
  vi.useRealTimers()
})
describe('device sign in', () => {
  it('lets an earlier device verification finish before committing a faster selection', async () => {
    vi.useFakeTimers()
    const flow = new DeviceFlow(async (key) => (key === 'device/code' ? code : granted))
    const h = harness(undefined, undefined, undefined, flow)
    const next = { ...project, id: 1024, full_name: 'fixture/next' }
    let finish!: () => void
    const hold = new Promise<void>((resolve) => {
      finish = resolve
    })
    let delayed = false
    h.fixture.intercept = async (path) => {
      if (path.includes('/repositories?')) return { repositories: [project, next] }
      if (path === '/repos/fixture/next') return next
      if (delayed && path.startsWith('/user/installations?')) {
        await hold
        return { installations: [{ id: 15, permissions: { issues: 'read', pull_requests: 'read' } }] }
      }
    }
    const { attempt } = await h.invoke('device', { clientId: 'fixture' })
    vi.advanceTimersByTime(2500)
    const login = await h.invoke('poll', { attempt })
    const { key } = await h.invoke('select', { session: login!.key, name: project.full_name })
    delayed = true
    const refreshing = h.invoke('verify', { session: key, repo: project.id })
    const selection = h.invoke('select', { session: key, name: next.full_name })
    await vi.advanceTimersByTimeAsync(10)
    finish()
    const [, result] = await Promise.all([refreshing, selection])
    expect(result.selected).toMatchObject({
      id: next.id,
      canIssue: false,
      canReview: false,
      triage: false,
    })
  })
  it.each(['downgraded', 'removed'])(
    'uses latest grants when a project is %s while saving a switch',
    async (change) => {
      vi.useFakeTimers()
      const flow = new DeviceFlow(async (key) => (key === 'device/code' ? code : granted))
      let pause = false
      let entered!: () => void
      const saving = new Promise<void>((resolve) => {
        entered = resolve
      })
      const store = new Store(':memory:', {
        ...storage,
        encrypt: async (value) => {
          if (pause) {
            entered()
            await hold
          }
          return storage.encrypt(value)
        },
      })
      const h = harness(undefined, store, undefined, flow)
      const next = { ...project, id: 1024, full_name: 'fixture/next' }
      const revoked = { ...project, id: 1025, full_name: 'fixture/old' }
      let grants = [project, next, revoked]
      let finish!: () => void
      const hold = new Promise<void>((resolve) => {
        finish = resolve
      })
      h.fixture.intercept = async (path) => {
        if (path.includes('/repositories?')) return { repositories: grants }
        if (path === '/repos/fixture/next') return next
        if (pause && path.startsWith('/user/installations?'))
          return { installations: [{ id: 15, permissions: { issues: 'read', pull_requests: 'read' } }] }
      }
      const { attempt } = await h.invoke('device', { clientId: 'fixture' })
      vi.advanceTimersByTime(2500)
      const login = await h.invoke('poll', { attempt })
      const { key } = await h.invoke('select', { session: login!.key, name: project.full_name })
      pause = true
      const selection = h.invoke('select', { session: key, name: next.full_name })
      await saving
      grants = change === 'removed' ? [project] : [project, next]
      const refreshed = await h.invoke('verify', { session: key, repo: project.id })
      expect(refreshed.selected?.canIssue).toBe(false)
      finish()
      pause = false
      if (change === 'removed') {
        await expect(selection).rejects.toMatchObject({ code: 'denied' })
        expect((await h.invoke('connect', { mode: 'resume' })).selected?.id).toBe(project.id)
        return
      }
      const result = await selection
      expect(result.selected).toMatchObject({
        id: next.id,
        canIssue: false,
        canReview: false,
        triage: false,
      })
      expect(result.projects.map((p) => p.id)).toEqual([next.id, project.id])
    },
  )
  it('drops another private project from the picker when access changes on refresh', async () => {
    vi.useFakeTimers()
    const flow = new DeviceFlow(async (key) => (key === 'device/code' ? code : granted))
    const h = harness(undefined, undefined, undefined, flow)
    const otherProject = { ...project, id: 1024, full_name: 'fixture/revoked' }
    h.fixture.intercept = async (path) =>
      path.includes('/repositories?') ? { repositories: [project, otherProject] } : undefined
    const { attempt } = await h.invoke('device', { clientId: 'fixture' })
    vi.advanceTimersByTime(2500)
    const login = await h.invoke('poll', { attempt })
    expect(login?.projects).toHaveLength(2)
    const session = await h.invoke('select', { session: login!.key, name: project.full_name })
    h.fixture.intercept = undefined
    const next = await h.invoke('verify', { session: session.key, repo: project.id })
    expect(next.projects.map((p) => p.fullName)).toEqual([project.full_name])
    await expect(
      h.invoke('select', { session: next.key, name: otherProject.full_name }),
    ).rejects.toMatchObject({ code: 'denied' })
  })
  it('only exposes the short code and respects pending, slow down, expiration and cancellation', async () => {
    vi.useFakeTimers()
    const post = vi
      .fn()
      .mockResolvedValueOnce(code)
      .mockResolvedValueOnce({ error: 'authorization_pending' })
      .mockResolvedValueOnce({ error: 'slow_down', interval: 8 })
      .mockResolvedValueOnce(granted)
    const flow = new DeviceFlow(post)
    const start = await flow.start('fixture')
    expect(JSON.stringify(start)).not.toContain(code.device_code)
    expect(await flow.poll(start.attempt)).toBeNull()
    expect(post).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(2000)
    expect(await flow.poll(start.attempt)).toBeNull()
    vi.advanceTimersByTime(2000)
    expect(await flow.poll(start.attempt)).toBeNull()
    vi.advanceTimersByTime(7000)
    expect(await flow.poll(start.attempt)).toBeNull()
    expect(post).toHaveBeenCalledTimes(3)
    vi.advanceTimersByTime(1000)
    expect((await flow.poll(start.attempt))?.token).toBe(granted.access_token)
    await expect(flow.poll(start.attempt)).rejects.toMatchObject({ code: 'cancelled' })
  })
  it('ignores a late grant after closing the sign-in flow', async () => {
    vi.useFakeTimers()
    let grant!: (data: unknown) => void
    const flow = new DeviceFlow(async (endpoint) =>
      endpoint === 'device/code'
        ? code
        : new Promise((r) => {
            grant = r
          }),
    )
    const started = await flow.start('fixture')
    vi.advanceTimersByTime(2200)
    const attempt = flow.poll(started.attempt)
    flow.cancel()
    grant(granted)
    await expect(attempt).rejects.toMatchObject({ code: 'cancelled' })
  })
  it.each(['access_denied', 'expired_token', 'device_flow_disabled'])(
    'handles %s without caching a session',
    async (error) => {
      vi.useFakeTimers()
      const flow = new DeviceFlow(async (endpoint) => (endpoint === 'device/code' ? code : { error }))
      const h = harness(undefined, undefined, undefined, flow)
      const { attempt } = await h.invoke('device', { clientId: 'fixture' })
      vi.advanceTimersByTime(2100)
      await expect(h.invoke('poll', { attempt })).rejects.toBeInstanceOf(Problem)
      expect(await h.store.identity()).toBeUndefined()
      const demo = await h.invoke('connect', { mode: 'demo' })
      expect(demo.mode).toBe('demo')
      expect(h.fixture.records).toHaveLength(0)
    },
  )
  it('never sends a token through the renderer and limits access to the installation', async () => {
    vi.useFakeTimers()
    const flow = new DeviceFlow(async (endpoint) => (endpoint === 'device/code' ? code : granted))
    const h = harness(undefined, undefined, undefined, flow)
    h.fixture.intercept = async (path) =>
      path.startsWith('/user/installations?')
        ? { installations: [{ id: 15, permissions: { issues: 'read', pull_requests: 'read' } }] }
        : undefined
    const { attempt } = await h.invoke('device', { clientId: 'fixture' })
    vi.advanceTimersByTime(2200)
    const result = await h.invoke('poll', { attempt })
    expect(JSON.stringify(result)).not.toContain('test-only')
    expect(JSON.stringify(await h.invoke('startup', {}))).not.toContain('test-only')
    expect(result?.projects[0].canIssue).toBe(false)
    expect(result?.projects[0].canReview).toBe(false)
    await expect(
      h.invoke('select', { session: result!.key, name: 'elsewhere/repo' }),
    ).rejects.toMatchObject({ code: 'denied' })
    await h.invoke('leave', { session: result!.key, mode: 'keep' })
    expect(await h.store.identity()).toBeUndefined()
  })
  it('distinguishes a blocked installation from an empty repository list', async () => {
    vi.useFakeTimers()
    const flow = new DeviceFlow(async (endpoint) => (endpoint === 'device/code' ? code : granted))
    const h = harness(undefined, undefined, undefined, flow)
    h.fixture.intercept = async (path) => {
      if (path.includes('/repositories?')) throw failure(403, false)
    }
    const { attempt } = await h.invoke('device', { clientId: 'fixture' })
    vi.advanceTimersByTime(2500)
    const result = await h.invoke('poll', { attempt })
    expect(result?.projects).toHaveLength(0)
    expect(result?.notices.join(' ')).toContain('installation')
  })
})

describe('project and account boundaries', () => {
  it('ignores a login cancelled while the credential is being encrypted', async () => {
    let release!: () => void
    const encrypted = new Promise<void>((resolve) => {
      release = resolve
    })
    let ready!: () => void
    const started = new Promise<void>((resolve) => {
      ready = resolve
    })
    const store = new Store(':memory:', {
      ...storage,
      encrypt: async (value) => {
        ready()
        await encrypted
        return Buffer.from(value)
      },
    })
    const h = harness(new FakeGitHub(), store)
    const login = h.invoke('connect', { mode: 'cli' })
    await started
    await h.invoke('cancelConnect', {})
    release()
    await expect(login).rejects.toMatchObject({ code: 'cancelled' })
    expect(await store.identity()).toBeUndefined()
    expect((await h.invoke('startup', {})).remember).toBe(false)
  })
  it('blocks reads while securing the last draft and detaches the revoked project', async () => {
    const h = harness()
    const scope = await h.connect()
    const target = { ...scope, kind: 'issue' as const, number: 1 }
    h.fixture.intercept = async (path) => {
      if (path === '/repos/fixture/lab') throw failure(404, false)
    }
    await expect(h.invoke('verify', scope)).rejects.toMatchObject({ code: 'revoked' })
    await expect(h.invoke('load', target)).rejects.toMatchObject({ code: 'revoked' })
    await h.invoke('save', { ...target, draft: { ...emptyDraft(), body: 'Last change' } })
    const next = await h.invoke('detach', scope)
    expect(next.selected).toBeUndefined()
    expect(next.key).not.toBe(scope.session)
    await expect(h.invoke('overview', scope)).rejects.toMatchObject({ code: 'cancelled' })
    expect((await h.store.work({ mode: 'cli', id: me.id }, target)).draft.body).toBe('Last change')
  })
  it('uses zero network calls for all offline sample flows, including forbidden publication', async () => {
    const h = harness()
    const session = await h.invoke('connect', { mode: 'demo' })
    const scope = { session: session.key, repo: 1 }
    const target = { ...scope, kind: 'pull' as const, number: 482 }
    await h.invoke('overview', scope)
    const item = await h.invoke('item', target)
    await h.invoke('contents', { ...scope, path: '', readme: true })
    await h.invoke('checks', { ...scope, head: item.pull!.head })
    await h.invoke('queue', { session: scope.session })
    await h.invoke('diff', { ...scope, head: item.pull!.head, number: 482 })
    await h.invoke('save', { ...target, draft: { ...emptyDraft(), body: 'Only here' } })
    await expect(
      h.invoke('prepare', {
        ...scope,
        action: { kind: 'reply', number: 482, target: 'pull', body: 'Only here' },
      }),
    ).rejects.toMatchObject({ code: 'denied' })
    await expect(h.invoke('publish', { ...scope, ticket: 'missing' })).rejects.toBeInstanceOf(Problem)
    await expect(
      h.invoke('media', { ...scope, url: 'https://example.com/image.jpg' }),
    ).rejects.toMatchObject({ code: 'denied' })
    expect(h.fixture.records).toHaveLength(0)
  })
  it('uses the same revision in sample change rows, details and checks in both repositories', async () => {
    const h = harness()
    let session = await h.invoke('connect', { mode: 'demo' })
    for (const project of session.projects) {
      session = await h.invoke('select', { session: session.key, name: project.fullName })
      const scope = { session: session.key, repo: project.id }
      const overview = await h.invoke('overview', scope)
      for (const row of overview.pulls) {
        const detail = await h.invoke('item', { ...scope, kind: 'pull', number: row.number })
        expect(row.head).toBe(detail.pull!.head)
        const summary = await h.invoke('checks', { ...scope, head: row.head! })
        expect(summary.results.at(-1)?.status).toBe(
          scope.repo === 1 && row.number === 482 ? 'passed' : 'pending',
        )
      }
    }
  })
  it('uses distinct drafts for accounts, repositories, kinds and the sample', async () => {
    const h = harness()
    const target = { session: 'test', kind: 'issue' as const, repo: 1, number: 482 }
    const first = { id: me.id, mode: 'cli' as const }
    const second = { ...first, id: other.id }
    await h.store.save(first, target, { ...emptyDraft(), body: 'Test draft' })
    for (const [account, where] of [
      [second, target],
      [{ ...first, mode: 'demo' }, target],
      [first, { ...target, repo: 2 }],
      [first, { ...target, kind: 'pull' }],
    ] as const)
      expect((await h.store.work(account, where)).draft.body).toBe('')
    expect((await h.store.work(first, target)).draft.body).toBe('Test draft')
  })
  it('takes the user back to their last accessible project and retains pins', async () => {
    const h = harness()
    const scope = await h.connect()
    await h.invoke('pin', scope)
    const next = harness(h.fixture, h.store)
    const resumed = await next.invoke('connect', { mode: 'resume' })
    expect(resumed.selected?.fullName).toBe(project.full_name)
    expect(resumed.recent).toEqual([project.id])
    expect(resumed.pinned).toEqual([project.id])
    await next.invoke('pin', { session: resumed.key, repo: project.id })
    expect((await h.store.index({ mode: 'cli', id: me.id })).pinned).toEqual([])
  })
  it('blocks stale sessions and returns a chooser if access was revoked', async () => {
    const h = harness()
    const scope = await h.connect()
    h.fixture.intercept = async (path) => (path.startsWith('/user/repos?') ? [] : undefined)
    const next = await h.invoke('connect', { mode: 'resume' })
    expect(next.selected).toBeUndefined()
    expect(next.notices[0]).toContain('no longer available')
    await expect(h.invoke('load', { ...scope, kind: 'issue', number: 1 })).rejects.toMatchObject({
      code: 'cancelled',
    })
    h.fixture.identity = other
    await expect(h.invoke('connect', { mode: 'resume' })).rejects.toMatchObject({ code: 'expired' })
  })
  it('ignores an earlier selection that finishes after a newer one', async () => {
    const h = harness()
    const login = await h.invoke('connect', { mode: 'cli' })
    let release!: (v: unknown) => void
    h.fixture.intercept = async (path) => {
      if (path === '/repos/fixture/slow')
        return new Promise((r) => {
          release = r
        })
    }
    const slow = h.invoke('select', { session: login.key, name: 'fixture/slow' })
    const fast = await h.invoke('select', { session: login.key, name: 'fixture/lab' })
    release({ ...project, id: 33, full_name: 'fixture/slow' })
    await expect(slow).rejects.toMatchObject({ code: 'cancelled' })
    expect(fast.selected?.id).toBe(project.id)
    expect((await h.store.index({ mode: 'cli', id: me.id })).last).toBe(project.id)
  })
  it('retains the account and drafts on cancelled export, then clears both on deletion', async () => {
    const h = harness()
    const scope = await h.connect()
    const target = { ...scope, number: 1, kind: 'issue' as const }
    await h.invoke('save', { ...target, draft: { ...emptyDraft(), body: 'Local only' } })
    await h.invoke('appearance', { theme: 'Dark', layout: 'Index' })
    expect(await h.invoke('leave', { session: scope.session, mode: 'export' })).toBe(false)
    expect((await h.invoke('load', target)).draft.body).toBe('Local only')
    expect((await h.store.identity())?.id).toBe(me.id)
    await h.invoke('leave', { session: scope.session, mode: 'erase' })
    expect(await h.store.identity()).toBeUndefined()
    expect(await h.store.entries({ mode: 'cli', id: me.id })).toEqual([])
    expect(h.store.preferences()).toEqual({ theme: 'Dark', layout: 'Index' })
  })
  it('isolates each broken preference and retains the other one', () => {
    const store = new Store(':memory:', storage)
    store.appearance({ layout: 'Index', theme: 'Light' })
    store.setPreference('theme', 'wat')
    expect(store.preferences()).toEqual({ theme: 'System', layout: 'Index' })
    store.appearance({ layout: 'Index', theme: 'Light' })
    store.setPreference('layout', 'wat')
    expect(store.preferences()).toEqual({ theme: 'Light', layout: 'Sheet' })
    store.close()
  })
  it('refuses arbitrary IPC operations, URLs, traversal paths, and host overrides', async () => {
    const { service, fixture } = harness()
    for (const [key, input] of [
      ['__proto__', {}],
      ['shell', {}],
      ['open', { url: 'file:///tmp' }],
      ['open', { url: 'javascript:alert(1)' }],
      ['open', { url: 'https://a@b.test/' }],
      ['contents', { session: 'x', repo: 1, path: '../file', readme: false }],
      ['connect', { mode: 'cli', hostname: 'other.com' }],
      ['select', { session: 'x', name: 'me/..' }],
      [
        'save',
        {
          session: 'x',
          repo: 3,
          number: 2,
          kind: 'pull',
          draft: { ...emptyDraft(), head: 'arbitrary' },
        },
      ],
    ] as const)
      expect((await service.invoke(key, input)).ok).toBe(false)
    expect(fixture.records).toHaveLength(0)
  })
  it('reports encrypted storage failure without replacing an earlier draft', async () => {
    const cipher = { ...storage }
    const store = new Store(':memory:', cipher)
    const h = harness(new FakeGitHub(), store, system)
    const scope = await h.connect()
    const target = { ...scope, kind: 'issue' as const, number: 1 }
    await h.invoke('save', { ...target, draft: { ...emptyDraft(), body: 'Original' } })
    cipher.encrypt = async () => {
      throw new Error('Locked')
    }
    await expect(
      h.invoke('save', { ...target, draft: { ...emptyDraft(), body: 'Second' } }),
    ).rejects.toMatchObject({ code: 'storage' })
    expect((await h.invoke('load', target)).draft.body).toBe('Original')
  })
})
