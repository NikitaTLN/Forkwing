import { Store, type Cipher } from '../src/main/store'
import { Service, type Platform } from '../src/main/service'
import { DeviceFlow } from '../src/main/device'
import { type Method, type Payload, type Request } from '../src/main/transport'
import { type Input, type Op, type Outputs } from '../src/shared/contract'
import { Problem } from '../src/shared/model'
import { lineBody } from '../src/shared/diff'

export const head = 'a'.repeat(40)
export const last = 'b'.repeat(40)
export const base = 'c'.repeat(40)
export const me = { login: 'tester', id: 111, name: 'Test Reviewer' }
export const other = { login: 'owner', id: 112, name: 'Project Owner' }
export const project = {
  full_name: 'fixture/lab',
  id: 1411,
  description: 'Test repository',
  default_branch: 'main',
  private: true,
  archived: false,
  has_issues: true,
  permissions: { triage: true, push: true },
}
export const now = '2026-04-04T15:00:00Z'
export const issue = {
  number: 1,
  title: 'Example issue',
  user: other,
  state: 'open',
  labels: [{ name: 'bug' }],
  assignees: [],
  comments: 0,
  body: 'Description.',
  locked: false,
  created_at: now,
  updated_at: now,
  html_url: 'https://github.com/fixture/lab/issues/1',
}
export const pull = {
  ...issue,
  title: 'Example pull request',
  number: 2,
  head: { sha: head, ref: 'work' },
  base: { sha: base, ref: 'main' },
  additions: 1,
  deletions: 1,
  changed_files: 1,
  requested_reviewers: [me],
  draft: false,
  html_url: 'https://github.com/fixture/lab/pull/2',
}
export const file = {
  filename: 'README.md',
  sha: head,
  patch: '@@ -1,2 +1,2 @@\n Title\n-first\n+second',
  status: 'modified',
  additions: 1,
  deletions: 1,
}
export const line = {
  path: file.filename,
  side: 'RIGHT' as const,
  line: 2,
  revision: head,
  body: 'Third version',
  suggestion: true,
}
export const comment = (body: string, id = 897) => ({
  id,
  user: me,
  body,
  created_at: new Date().toISOString(),
})
export const review = (state = 'COMMENTED', body = 'Hi', id = 456) => ({
  ...comment(body, id),
  state,
  commit_id: head,
  submitted_at: new Date().toISOString(),
})
export const thread = {
  ...comment(lineBody(line), 123),
  path: file.filename,
  line: 2,
  side: 'RIGHT',
  commit_id: head,
  pull_request_review_id: 456,
}
export const storage: Cipher = {
  encrypt: async (value) => Buffer.from(value),
  decrypt: async (data) => data.toString(),
}
export const system: Platform = { cli: 'mock', open: async () => false, exportDrafts: async () => false }

export class FakeGitHub {
  records: { path: string; method: Method; data?: Payload }[] = []
  identity = { ...me }
  project = { ...project }
  issue: Record<string, unknown> = { ...issue }
  pull: Record<string, unknown> = { ...pull }
  comments: unknown[] = []
  threads: unknown[] = []
  reviews: unknown[] = []
  issues: unknown[] = []
  files: unknown[] = [file]
  intercept?: (path: string, method: Method, data?: Payload) => Promise<unknown>
  write: (path: string, method: Method, data?: Payload) => Promise<unknown> = async () => {
    throw new Error('Unexpected write')
  }
  get writes() {
    return this.records.filter((r) => r.method !== 'GET')
  }
  send: Request = async (path, method = 'GET', data) => {
    this.records.push({ path, method, data })
    const override = await this.intercept?.(path, method, data)
    if (override !== undefined) return override
    if (method !== 'GET') return this.write(path, method, data)
    const endpoint = path.split('?')[0]
    if (endpoint === '/user') return this.identity
    if (endpoint === '/user/repos') return [this.project]
    if (endpoint === '/user/installations')
      return { installations: [{ id: 15, permissions: { issues: 'write', pull_requests: 'write' } }] }
    if (endpoint === '/user/installations/15/repositories') return { repositories: [this.project] }
    if (endpoint === '/repos/fixture/lab') return this.project
    if (endpoint === '/repos/fixture/lab/issues/1') return this.issue
    if (endpoint === '/repos/fixture/lab/issues') return this.issues
    if (endpoint === '/repos/fixture/lab/pulls/2') return this.pull
    if (endpoint.endsWith('/pulls/2/files')) return this.files
    if (endpoint.endsWith('/pulls/2/comments')) return this.threads
    if (endpoint.endsWith('/pulls/2/reviews')) return this.reviews
    if (endpoint.endsWith('/events')) return []
    if (endpoint.endsWith('/comments')) return this.comments
    throw new Problem('missing', 'Unavailable fixture ' + path)
  }
}
export function harness(
  fixture = new FakeGitHub(),
  store = new Store(':memory:', storage),
  os = system,
  flow = new DeviceFlow(),
) {
  const service = new Service(
    store,
    { bindCliWrite: async () => fixture.send, ...os },
    flow,
    () => fixture.send,
  )
  const invoke = async <K extends Op>(key: K, input: Input<K>): Promise<Outputs[K]> => {
    const r = await service.invoke(key, input)
    if (!r.ok) throw new Problem(r.code, r.message)
    return r.value as Outputs[K]
  }
  async function connect() {
    const auth = await invoke('connect', { mode: 'cli' })
    const selected = await invoke('select', { session: auth.key, name: project.full_name })
    return { session: selected.key, repo: project.id }
  }
  return { service, store, fixture, invoke, connect }
}
