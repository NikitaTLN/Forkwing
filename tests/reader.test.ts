import { afterEach, describe, expect, it, vi } from 'vitest'
import { AccountReader } from '../src/main/github/account'
import { GithubReader } from '../src/main/github/reader'
import { loadDiff } from '../src/main/github/diff'
import { allowedMedia, media } from '../src/main/github/media'
import { normalizeProject, project as repository, status } from '../src/main/github/types'
import { bounded, coalesce, direct, failure, type Request } from '../src/main/transport'
import { Problem, destination, statusText } from '../src/shared/model'
import { fileKey, lineBody, parsePatch, validAnchor } from '../src/shared/diff'
import { examples, paired } from '../src/shared/evidence'
import { FakeGitHub, project, issue, file, head, pull, last, me, review, line, harness } from './harness'

const scope = { repo: project.id, session: 'fixture' }
const root = '/repos/' + project.full_name
const reader = (send: Request) => new GithubReader(send, normalizeProject(repository.parse(project)), me)
const row = { ...issue, repository_url: 'https://api.github.com' + root }
const found = (items: unknown[], total = items.length) => ({
  items,
  total_count: total,
  incomplete_results: false,
})
const comparison = { status: 'ahead', behind_by: 0, merge_base_commit: { sha: last }, files: [file] }
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('projects, issue and review readers', () => {
  it('uses the second page of repositories and de-duplicates overlaps', async () => {
    const send = vi.fn(async (path: string) =>
      path.endsWith('page=1')
        ? Array.from({ length: 100 }, (_, i) => ({ ...project, id: i + 1, full_name: 'test/repo-' + i }))
        : [{ ...project, id: 100 }, project],
    )
    const result = await new AccountReader(send, 'cli').list()
    expect(send.mock.calls).toHaveLength(2)
    expect(result.projects).toHaveLength(101)
    expect(result.projects.at(-1)?.fullName).toBe(project.full_name)
  })
  it('limits searches to this project, notes truncation and handles direct ticket numbers', async () => {
    const api = new FakeGitHub()
    api.intercept = async (path) =>
      path.startsWith('/search/issues?')
        ? found(
            [row, { ...row, number: 8, repository_url: 'https://api.github.com/repos/outside/repo' }],
            1500,
          )
        : undefined
    const input = {
      ...scope,
      q: 'string "repo:outside/repo"',
      kind: 'issue' as const,
      page: 2,
      state: 'open' as const,
    }
    const result = await reader(api.send).list(input)
    expect(result.items.map((r) => r.number)).toEqual([1])
    expect(result.next).toBe(true)
    expect(result.warning).toMatch(/incomplete/)
    const params = new URLSearchParams(api.records[0].path.split('?')[1])
    expect(params.get('page')).toEqual('2')
    expect(params.get('q')).toContain('repo:fixture/lab is:issue is:open in:title ')
    expect((await reader(api.send).list({ ...input, q: '#1' })).items[0].title).toBe(issue.title)
    expect((await reader(api.send).list({ ...input, q: '#1', kind: 'pull' })).items).toHaveLength(0)
    expect((await reader(api.send).list({ ...input, q: '#44' })).items).toEqual([])
    expect((await reader(api.send).list({ ...input, q: '#1', state: 'closed' })).items).toEqual([])
    api.issue = { ...issue, state: 'closed', pull_request: { merged_at: '2026-04-04T20:10:00Z' } }
    expect(
      (await reader(api.send).list({ ...input, q: '#1', kind: 'pull', state: 'closed' })).items[0].state,
    ).toBe('merged')
    expect(
      (await reader(api.send).list({ ...input, q: '#1', kind: 'pull', state: 'open' })).items,
    ).toEqual([])
  })
  it('joins overlapping personal reasons once and excludes unconnected projects', async () => {
    const h = harness()
    const { session } = await h.connect()
    h.fixture.intercept = async (path) =>
      path.startsWith('/search/issues?')
        ? found([
            { ...row, pull_request: {} },
            { ...row, repository_url: 'https://api.github.com/repos/test/outside' },
          ])
        : undefined
    const { items } = await h.invoke('queue', { session })
    expect(items).toHaveLength(1)
    expect(items[0].reasons).toEqual(['Review requested', 'Assigned', 'Mentioned'])
    expect(h.fixture.writes).toEqual([])
  })
  it('keeps direct requests first with author, labels and reviewer information', async () => {
    const api = new FakeGitHub()
    api.intercept = async (path) =>
      path.startsWith('/search/issues?')
        ? found([{ ...row, number: 2, pull_request: {}, updated_at: '2025-01-01' }])
        : path.includes('/pulls?')
          ? [{ ...pull, number: 4, requested_reviewers: [] }, pull]
          : undefined
    const overview = await reader(api.send).overview()
    expect(overview.pulls.map((r) => r.number)).toEqual([2, 4])
    expect(overview.pulls[0].requested).toContain(me.login)
  })
  it('only considers submitted reviews from this user for the comparison', async () => {
    const api = new FakeGitHub()
    api.reviews = [
      { ...review(), commit_id: last },
      review('DISMISSED'),
      review('PENDING'),
      { ...review('APPROVED'), user: issue.user },
    ]
    const item = await reader(api.send).item({ ...scope, kind: 'pull', number: 2 })
    expect(item.pull?.lastReview).toBe(last)
    expect(item.pull?.pending).toBe(true)
    api.intercept = async (path) => {
      if (path.includes('/reviews?')) throw failure(403, false)
    }
    const incomplete = await reader(api.send).item({ ...scope, kind: 'pull', number: 2 })
    expect(incomplete.pull?.coverage).toBeTruthy()
    expect(incomplete.pull?.lastReview).toBeUndefined()
  })
  it('retains the timeline when GitHub only returns a subset of optional data', async () => {
    const api = new FakeGitHub()
    api.intercept = async (path) => {
      if (path.includes('/events?'))
        return [{ id: 1, actor: me, event: 'closed', created_at: '2026-03-04' }]
      if (path.includes('/comments?')) throw failure(403, false)
    }
    const item = await reader(api.send).item({ ...scope, kind: 'issue', number: 1 })
    expect(item.conversation[0].body).toMatch(/closed this issue/)
    expect(item.warning).toMatch(/Comments/)
    api.intercept = async (path) => {
      if (path.includes('/comments?')) throw failure(429, false)
    }
    await expect(reader(api.send).item({ ...scope, kind: 'issue', number: 1 })).rejects.toMatchObject({
      code: 'rate',
    })
  })
  it('distinguishes no runs, unavailable permissions, failed workflows and skipped checks', async () => {
    const send: Request = async (path) => {
      if (path.includes('/status?')) throw failure(403, false)
      if (path.includes('/check-runs?'))
        return { check_runs: [{ name: 'Build', status: 'completed', conclusion: 'success' }] }
      if (path.includes('/actions/runs?')) return { total_count: 0, workflow_runs: [] }
      throw new Error('Unknown fixture')
    }
    const checks = await reader(send).checks({ ...scope, head })
    expect(statusText(checks)).toBe('Checks incomplete')
    expect(statusText({ results: [], unavailable: 'Cannot read checks' })).toBe('Checks unavailable')
    expect(statusText({ results: [] })).toBe('No checks reported')
    expect(statusText({ results: [{ name: 'test', status: status('skipped') }] })).toBe(
      'No passing checks',
    )
    expect(statusText({ results: [{ name: 'test', status: status('timed_out') }] })).toBe(
      '1 check failed',
    )
    expect(status('cancelled')).toBe('cancelled')
    expect(status('in_progress')).toBe('pending')
    expect(status('unexpected')).toBe('unknown')
    expect((await reader(send).runs({ ...scope, page: 1 })).items).toEqual([])
  })
  it('loads published notes with explicit prerelease flags and does not expose drafts', async () => {
    const release = {
      id: 77,
      name: null,
      tag_name: 'v3.0',
      body: null,
      draft: false,
      prerelease: true,
      html_url: 'http://outside.test',
    }
    const r = reader(async (path) => {
      if (path.endsWith('/latest')) throw failure(404, false)
      return [release, { ...release, id: 9, draft: true }]
    })
    expect(await r.latest()).toBe(null)
    const page = await r.releases({ ...scope, page: 1 })
    expect(page.items).toHaveLength(1)
    expect(page.items[0]).toMatchObject({ name: 'v3.0', pre: true, url: undefined, body: '' })
  })
  it('distinguishes missing, empty, binary, oversized and submodule entries and encodes a path exactly once', async () => {
    const entry = {
      path: 'a test/name#1?',
      name: 'name#1?',
      type: 'file',
      size: 1,
      encoding: 'base64',
      content: '',
    }
    let output: unknown = entry
    const send = vi.fn(async () => output)
    const read = () => reader(send).contents({ ...scope, path: entry.path, readme: false })
    expect((await read()).text).toBe('')
    expect(send).toHaveBeenCalledWith(root + '/contents/a%20test/name%231%3F')
    output = { ...entry, content: 'AA==' }
    expect((await read()).note).toMatch(/binary/)
    output = { ...entry, size: 1_048_577 }
    expect((await read()).note).toMatch(/1 MB/)
    output = { ...entry, submodule_git_url: 'ssh://example.org' }
    expect((await read()).note).toMatch(/reference/)
    send.mockRejectedValueOnce(failure(404, false))
    expect((await read()).note).toMatch(/missing/)
  })
})

describe('revision and coverage checks', () => {
  it('uses a verified ancestor and rechecks the head after a comparison', async () => {
    const api = new FakeGitHub()
    api.intercept = async (path) => (path.includes('/compare/') ? comparison : undefined)
    const diff = await loadDiff(api.send, root, 2, head, last)
    expect(diff.since).toBe(last)
    expect(diff.files[0].partial).toBe(false)
    expect(api.records.filter((r) => r.path.endsWith('/pulls/2'))).toHaveLength(2)
    api.intercept = async (path) => {
      if (path.includes('/compare/')) {
        api.pull.head = { sha: last, ref: 'pushed' }
        return comparison
      }
    }
    await expect(loadDiff(api.send, root, 2, head, last)).rejects.toMatchObject({ code: 'changed' })
  })
  it.each(['diverged', 'cap', 'missing', 'partial', 'duplicate', 'wrong base'])(
    'falls back to the full change for %s history',
    async (kind) => {
      const api = new FakeGitHub()
      api.intercept = async (path) => {
        if (!path.includes('/compare/')) return
        if (kind === 'missing') throw failure(404, false)
        if (kind === 'diverged') return { ...comparison, status: 'diverged', behind_by: 2 }
        if (kind === 'wrong base') return { ...comparison, merge_base_commit: { sha: head } }
        const files =
          kind === 'cap'
            ? Array.from({ length: 300 }, (_, i) => ({ ...file, filename: String(i) }))
            : kind === 'duplicate'
              ? [file, file]
              : [{ ...file, patch: undefined }]
        return { ...comparison, files }
      }
      const result = await loadDiff(api.send, root, 2, head, last)
      expect(result.since).toBeUndefined()
      expect(result.fallback).toMatch(/all files/)
      expect(result.files).toHaveLength(1)
    },
  )
  it('discloses missing patches and file coverage, and rechecks the full diff base', async () => {
    const api = new FakeGitHub()
    api.pull.changed_files = 8
    api.files = [{ ...file, patch: undefined }]
    const partial = await loadDiff(api.send, root, 2, head)
    expect(partial.warning).toMatch(/1 of 8/)
    expect(partial.files[0].partial).toBe(true)
    api.intercept = async (path) => {
      if (path.includes('/files?')) api.pull.base = { ref: 'main', sha: last }
    }
    await expect(loadDiff(api.send, root, 2, head)).rejects.toMatchObject({ code: 'changed' })
  })
  it('pages a large pull request and explicitly flags the 3,000-file ceiling', async () => {
    const api = new FakeGitHub()
    api.pull.changed_files = 3000
    api.intercept = async (path) => {
      if (path.includes('/files?'))
        return Array.from({ length: 100 }, (_, i) => ({ ...file, filename: path + '-' + i }))
    }
    const result = await loadDiff(api.send, root, 2, head)
    expect(result.files).toHaveLength(3000)
    expect(result.warning).toContain('incomplete')
  })
  it('keeps line ranges within their hunk and handles a missing newline', async () => {
    const patch =
      '@@ -1,2 +1,2 @@\n Title\n-first\n+second\n\\ No newline at end of file\n@@ -9 +9 @@\n-End\n+New'
    const changed = { ...file, path: file.filename, patch, partial: false }
    expect(parsePatch(patch).at(-1)?.next).toBe(9)
    expect(validAnchor([changed], { ...line, start: 1 })).toBe(true)
    expect(validAnchor([changed], { ...line, line: 9, start: 2 })).toBe(false)
    expect(validAnchor([changed], { ...line, start: 10 })).toBe(false)
    expect(validAnchor([{ ...changed, partial: true }], line)).toBe(false)
    expect(fileKey(changed)).not.toBe(fileKey({ ...changed, sha: last }))
    expect(lineBody({ ...line, body: '```\ncode' })).toBe('````suggestion\n```\ncode\n````')
  })
})

describe('links, attachments and network limits', () => {
  it('uses explicit evidence and preserves unlabeled or ambiguous material', () => {
    const pair =
      '### Before\n\n![A](https://img.test/one)\n### After\n<img src="https://img.test/two" alt="B">'
    expect(paired(examples(pair))).toBe(true)
    expect(paired(examples(pair.replace('![A]', '![After]')))).toBe(false)
    expect(paired(examples(pair.replace('img.test/two', 'img.test/one')))).toBe(false)
    expect(examples('```md\n' + pair + '\n```')).toHaveLength(0)
    expect(examples('![Before](file:///note)')).toHaveLength(0)
    expect(paired(examples('![View A](https://a.org/a)\n![View B](https://a.org/b)'))).toBe(false)
    expect(examples('A nonvisual fix')).toHaveLength(0)
    expect(destination('https://github.com/owner/repo/pull/42?x=3')).toEqual({
      repo: 'owner/repo',
      kind: 'pull',
      number: 42,
    })
    expect(destination('https://example.org/owner/repo')).toBeUndefined()
  })
  it('forbids alternate origins, methods and untrusted image redirects', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(
      new Response(null, {
        status: 302,
        headers: { location: 'https://unrelated.example/image.png' },
      }),
    )
    vi.stubGlobal('fetch', fetcher)
    for (const url of [
      'http://raw.githubusercontent.com/x',
      'https://github.com/some/page',
      'https://github.com@outside.example/',
      'https://camo.githubusercontent.com.fake.org/image',
    ]) {
      expect(allowedMedia(url)).toBeUndefined()
      await expect(media(url)).rejects.toBeInstanceOf(Problem)
    }
    await expect(direct()('/repos/test/x', 'POST', { a: 'hi' })).rejects.toMatchObject({
      code: 'denied',
    })
    await expect(direct()('//outside.example/user')).rejects.toMatchObject({ code: 'invalid' })
    expect(fetcher).not.toHaveBeenCalled()
    await expect(media('https://github.com/user-attachments/assets/abcd-9876')).rejects.toMatchObject({
      code: 'denied',
    })
    expect(fetcher).toHaveBeenCalledOnce()
  })
  it('never sends authorization with media and rejects HTML or an overlarge stream', async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://private-user-images.githubusercontent.com/image' },
        }),
      )
      .mockResolvedValueOnce(new Response('image', { headers: { 'content-type': 'image/png' } }))
      .mockResolvedValueOnce(new Response('<script/>', { headers: { 'content-type': 'text/html' } }))
    vi.stubGlobal('fetch', fetcher)
    const url = 'https://github.com/user-attachments/assets/abcd-34'
    expect(await media(url)).toMatch(/^data:image\/png;base64,/)
    await expect(media(url)).rejects.toMatchObject({ code: 'denied' })
    for (const [_, options] of fetcher.mock.calls)
      expect(new Headers(options.headers).has('Authorization')).toBe(false)
    await expect(bounded(new Response('abcdef'), 2)).rejects.toMatchObject({ code: 'failed' })
    await expect(
      bounded(new Response(null, { headers: { 'content-length': '10' } }), 2),
    ).rejects.toMatchObject({ code: 'failed' })
  })
  it('shares reads while outstanding and never combines writes or retries a failed POST', async () => {
    const send = vi.fn(async () => ({}))
    const api = coalesce(send)
    await Promise.all([api('/same'), api('/same')])
    await Promise.all([api('/same', 'POST'), api('/same', 'POST')])
    expect(send).toHaveBeenCalledTimes(3)
    const fetcher = vi.fn().mockResolvedValueOnce(new Response('invalid json', { status: 201 }))
    vi.stubGlobal('fetch', fetcher)
    await expect(direct('fixture-only')('/repos/test/x/issues', 'POST', {})).rejects.toMatchObject({
      code: 'uncertain',
    })
    expect(fetcher).toHaveBeenCalledOnce()
  })
})
