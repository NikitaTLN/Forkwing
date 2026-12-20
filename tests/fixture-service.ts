// Bundled only by connected.spec.ts in a separate directory. Never linked by the app.
import { app } from 'electron'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Clients } from '../src/main/assistant/tasks'
import { Problem } from '../src/shared/model'
import { Service as ProductionService, type Platform } from '../src/main/service'
import type { Store } from '../src/main/store'
import { DeviceFlow } from '../src/main/device'
import { failure } from '../src/main/transport'
import { FakeGitHub, me, issue, now, comment, review, project, head, file } from './harness'

const fixture = new FakeGitHub()
Object.assign(fixture.issue, { id: 640, repository_url: 'https://api.github.com/repos/fixture/lab' })
const agent = {
  starts: 0,
  runs: 0,
  approved: true,
  hold: false,
  aborted: 0,
  prompt: '',
  confirmations: 0,
}
const clients: Clients = {
  async find(provider) {
    agent.starts++
    return {
      provider,
      version: provider === 'codex' ? '0.179.0' : '2.1.353',
      path: 'test-only',
      identity: 'test',
    }
  },
  async verify(provider, file) {
    return {
      provider,
      version: provider === 'codex' ? '0.179.0' : '2.1.353',
      path: file,
      identity: 'test',
    }
  },
  async choose(root) {
    if (root) return path.join(root, 'layout.ts')
    const checkout = path.join(app.getPath('userData'), 'lab')
    await mkdir(path.join(checkout, '.git'), { recursive: true })
    await writeFile(
      path.join(checkout, '.git', 'config'),
      '[remote "origin"]\n  url = https://github.com/fixture/lab.git\n',
    )
    await writeFile(path.join(checkout, 'layout.ts'), 'export const margin = 20')
    return checkout
  },
  async approve() {
    agent.confirmations++
    return agent.approved
  },
  async execute(_tool, prompt, signal) {
    agent.runs++
    agent.prompt = prompt
    if (agent.hold)
      await new Promise<void>((_, reject) => {
        const onAbort = () => {
          agent.aborted++
          reject(new Problem('cancelled', 'Test cancelled'))
        }
        if (signal.aborted) onAbort()
        else signal.addEventListener('abort', onAbort, { once: true })
      })
    return 'Can you share the window width and zoom level?\n\n<script>throw "unsafe"</script>\n![Image](https://example.org/no-fetch)'
  },
}
const root = '/repos/' + project.full_name
const fixtureText =
  '![Untrusted](https://example.org/never-fetch.png)\n\n<script>throw "unsafe"</script>\n\n[bad](javascript:alert(1))'
const environment = {
  agent,
  opened: [] as string[],
  denied: false,
  offline: false,
  commentFailure: 0,
  failOverview: false,
  holdLogo: false,
  releaseLogo: undefined as (() => void) | undefined,
  pagedComment: '',
  limited: false,
  extra: false,
  hold: false,
  resume: undefined as (() => void) | undefined,
  large: false,
  repo: fixture,
}
Object.assign(globalThis, { forkwingTest: environment })
let commentReads = 0
fixture.issues = [issue]
fixture.pull.body = fixtureText
fixture.intercept = async (path, method) => {
  if (environment.offline) throw failure(0, method !== 'GET')
  if (path === root && environment.denied) throw failure(404, false)
  if (method !== 'GET') return
  const endpoint = path.split('?')[0]
  if (environment.failOverview) {
    if (endpoint === root + '/issues' || endpoint === root + '/pulls') throw failure(503, false)
    if (endpoint === '/search/issues') return { items: [], total_count: 0, incomplete_results: false }
  }
  if (environment.pagedComment && endpoint === root + '/issues/1/comments') {
    if (environment.pagedComment === 'unavailable') throw failure(503, false)
    return [comment('Visible on page', 88)]
  }
  if (endpoint === root + '/issues/comments/88' && environment.commentFailure)
    throw failure(environment.commentFailure, false)
  if (endpoint === root + '/issues/comments/88')
    return {
      ...comment('Earlier feedback ' + ++commentReads, 88),
      issue_url: 'https://api.github.com' + root + '/issues/1',
    }
  if (endpoint === root + '/commits')
    return [
      {
        sha: head,
        author: me,
        commit: { message: 'Retain the selected project after reopening', committer: { date: now } },
      },
    ]
  if (endpoint === root + '/commits/' + head)
    return {
      sha: head,
      author: me,
      commit: { message: 'Retain the selected project after reopening', committer: { date: now } },
      files: [file],
    }
  if (environment.hold && endpoint.endsWith('/repositories'))
    await new Promise<void>((resolve) => {
      environment.resume = resolve
    })
  if (endpoint === '/repos/fixture/other') {
    environment.resume?.()
    throw failure(404, false)
  }
  if (environment.limited && endpoint === root + '/issues/1') throw failure(429, false)
  if (environment.extra && endpoint.endsWith('/repositories'))
    return { repositories: [project, { ...project, id: 322, full_name: 'fixture/other' }] }
  if (environment.large && endpoint === root + '/pulls/2') return { ...fixture.pull, changed_files: 520 }
  if (environment.large && endpoint === root + '/pulls/2/files') {
    const page = Number(new URL('https://api.github.com' + path).searchParams.get('page'))
    return Array.from({ length: page === 6 ? 20 : 100 }, (_, i) => {
      const n = (page - 1) * 100 + i
      return {
        ...file,
        filename: 'project/files/update-' + n + '.ts',
        ...(n
          ? {}
          : {
              patch:
                '@@ -0,0 +1,1800 @@\n' +
                Array.from({ length: 1800 }, (_, line) => '+const item' + line + ' = ' + line).join(
                  '\n',
                ),
              additions: 1800,
              deletions: 0,
            }),
      }
    })
  }
  if (environment.large && endpoint.endsWith('/issues/2/comments')) {
    const page = Number(new URL('https://api.github.com' + path).searchParams.get('page'))
    return Array.from({ length: page === 3 ? 5 : 100 }, (_, i) =>
      comment('Example feedback ' + ((page - 1) * 100 + i), page * 1000 + i),
    )
  }
  if (endpoint === root + '/pulls') {
    if (path.includes('state=all'))
      return [
        { ...fixture.pull, requested_reviewers: [], draft: true },
        {
          ...fixture.pull,
          requested_reviewers: [],
          state: 'closed',
          number: 3,
          title: 'Retired change',
        },
        {
          ...fixture.pull,
          requested_reviewers: [],
          state: 'closed',
          merged: true,
          number: 4,
          title: 'Released change',
        },
      ]
    return [fixture.pull]
  }
  if (endpoint === root + '/releases/latest')
    return {
      id: 57,
      name: 'Fixture',
      tag_name: 'v2',
      draft: false,
      prerelease: false,
      published_at: now,
    }
  if (endpoint === root + '/readme')
    return {
      path: 'README.md',
      name: 'README.md',
      size: 10,
      type: 'file',
      content: Buffer.from('## Sample').toString('base64'),
      encoding: 'base64',
    }
  if (endpoint === root + '/issues/8') return fixture.issues[0]
  if (endpoint === root + '/issues/2') return { ...fixture.pull, pull_request: {} }
  if (endpoint === root + '/labels') return [{ name: 'bug' }, { name: 'help wanted' }]
  if (endpoint === root + '/assignees') return [me]
  if (endpoint === '/search/issues') {
    const row = path.includes('review-requested') ? { ...fixture.pull, pull_request: {} } : fixture.issue
    return {
      items: [{ ...row, repository_url: 'https://api.github.com' + root }],
      total_count: 1,
      incomplete_results: false,
    }
  }
  if (endpoint.endsWith('/check-runs'))
    return { check_runs: [{ name: 'Build', status: 'completed', conclusion: 'success' }] }
  if (endpoint.endsWith('/status')) return { statuses: [] }
}
fixture.write = async (path, method, payload) => {
  const body = String(payload?.body || '')
  if (path.endsWith('/issues/1/comments') || path.endsWith('/issues/2/comments')) {
    const id = fixture.comments.length + 100
    const next = {
      ...comment(body, id),
      html_url:
        'https://github.com/' +
        project.full_name +
        (path.endsWith('/issues/2/comments') ? '/pull/2' : '/issues/1') +
        '#issuecomment-' +
        id,
    }
    fixture.comments.push(next)
    if (body === 'Lost response') throw failure(0, true)
    return next
  }
  if (path.endsWith('/pulls/2/reviews')) {
    const event =
      payload?.event === 'APPROVE'
        ? 'APPROVED'
        : payload?.event === 'REQUEST_CHANGES'
          ? 'CHANGES_REQUESTED'
          : 'COMMENTED'
    const next = { ...review(event, body, fixture.reviews.length + 300), commit_id: payload?.commit_id }
    const comments = (payload?.comments ?? []) as Record<string, unknown>[]
    for (const entry of comments) {
      fixture.threads.push({
        ...entry,
        ...comment(String(entry.body), fixture.threads.length + 500),
        commit_id: head,
        pull_request_review_id: next.id,
      })
    }
    fixture.reviews.push(next)
    if (body === 'Unconfirmed review') throw failure(0, true)
    return next
  }
  if (method === 'PATCH' && path.endsWith('/issues/1')) {
    const labels =
      (payload?.labels as string[] | undefined)?.map((name) => ({ name })) ?? fixture.issue.labels
    const assignees =
      (payload?.assignees as string[] | undefined)?.map(() => me) ?? fixture.issue.assignees
    fixture.issue = {
      ...fixture.issue,
      ...payload,
      labels,
      assignees,
      updated_at: new Date().toISOString(),
    }
    fixture.issues = [fixture.issue]
    return fixture.issue
  }
  if (path.endsWith('/issues')) {
    const created = {
      ...issue,
      title: String(payload?.title),
      body,
      user: me,
      number: 8,
      labels: [],
      html_url: 'https://github.com/fixture/lab/issues/8',
    }
    fixture.issues.unshift(created)
    return created
  }
  throw failure(422, true)
}

export class Service extends ProductionService {
  constructor(store: Store, platform: Platform) {
    const logo = store.logo.bind(store)
    store.logo = async (...args) => {
      if (environment.holdLogo)
        await new Promise<void>((resolve) => {
          environment.releaseLogo = resolve
        })
      return logo(...args)
    }
    super(
      store,
      {
        ...platform,
        clients,
        cli: 'fixture',
        bindCliWrite: async () => fixture.send,
        clientId: '',
        open: async (target) => {
          environment.opened.push(target.href)
          return false
        },
        exportDrafts: async () => false,
      },
      new DeviceFlow(async (path) =>
        path === 'device/code'
          ? { device_code: 'test-only', user_code: 'TEST-CODE', expires_in: 30, interval: 1 }
          : { access_token: 'fixture-only', expires_in: 60 },
      ),
      () => fixture.send,
    )
  }
}
