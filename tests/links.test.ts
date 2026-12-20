import { describe, expect, it } from 'vitest'
import { destination, references, repositoryFile, discussionAnchor, itemURL } from '../src/shared/links'
import { me, harness, comment, review, thread } from './harness'
import type { Discussion } from '../src/shared/model'

const base = 'https://github.com/acme/demo'
describe('GitHub deep links', () => {
  it('only displays an out-of-page result if both the comment ID and its parent match', async () => {
    const h = harness()
    const scope = await h.connect()
    const root = '/repos/fixture/lab'
    const api = 'https://api.github.com' + root
    h.fixture.intercept = async (p) => {
      if (p === root + '/issues/comments/88')
        return { ...comment('Linked', 88), issue_url: api + '/issues/1' }
      if (p === root + '/issues/comments/99')
        return { ...comment('Mismatched ID', 100), issue_url: api + '/issues/1' }
      if (p === root + '/pulls/2/reviews/72') return review('COMMENTED', 'Reviewed', 72)
      if (p === root + '/pulls/comments/123') return { ...thread, pull_request_url: api + '/pulls/2' }
    }
    const pull = { ...scope, kind: 'pull' as const, number: 2 }
    const issue = { ...scope, kind: 'issue' as const, number: 1 }
    expect(await h.invoke('linked', { ...issue, anchor: 'issuecomment-88' })).toMatchObject({
      body: 'Linked',
    })
    expect(await h.invoke('linked', { ...pull, anchor: 'issuecomment-88' })).toBeNull()
    expect(await h.invoke('linked', { ...issue, anchor: 'issuecomment-99' })).toBeNull()
    expect(await h.invoke('linked', { ...pull, anchor: 'pullrequestreview-72' })).toMatchObject({
      event: 'COMMENTED',
    })
    expect(await h.invoke('linked', { ...pull, anchor: 'discussion_r123' })).toMatchObject({
      path: thread.path,
    })
    expect(await h.invoke('linked', { ...pull, number: 3, anchor: 'discussion_r123' })).toBeNull()
    expect(await h.invoke('linked', { ...issue, anchor: 'discussion_r123' })).toBeNull()
    await expect(h.invoke('linked', { ...issue, anchor: '../123' })).rejects.toMatchObject({
      code: 'invalid',
    })
    expect(h.fixture.writes).toEqual([])
  })
  it('distinguishes issue comments, reviews, line comments and original descriptions', () => {
    for (const [suffix, anchor] of [
      ['issues/1#issuecomment-582', 'issuecomment-582'],
      ['pull/1?notification_referrer_id=x#issuecomment-582', 'issuecomment-582'],
      ['pull/1#pullrequestreview-641', 'pullrequestreview-641'],
      ['pull/1#discussion_r42', 'discussion_r42'],
      ['pull/1/files#r42', 'discussion_r42'],
      ['pull/1/changes#discussion_r42', 'discussion_r42'],
      ['pull/1/commits/abc1234#r42', 'discussion_r42'],
    ]) {
      expect(destination(base + '/' + suffix)).toEqual({
        repo: 'acme/demo',
        kind: suffix.startsWith('pull') ? 'pull' : 'issue',
        number: 1,
        anchor,
      })
    }
    expect(destination(base + '/issues/123#issue-2411')).toEqual({
      repo: 'acme/demo',
      number: 123,
      kind: 'issue',
    })
    expect(destination('acme/demo#25')?.number).toBe(25)
    expect(destination(base + '/pull/8/files')?.diff).toBe(true)
    expect(destination(base + '/pulls')?.page).toBe('PRs')
    expect(destination(base + '/commit/' + 'a'.repeat(40))?.sha).toBe('a'.repeat(40))
    expect(itemURL('acme/demo', 'pull', 1, 'issuecomment-7')).toBe(base + '/pull/1#issuecomment-7')
  })
  it('does not silently lose a fragment, spoof origin, accept unbounded IDs or treat arbitrary links as navigation', () => {
    for (const raw of [
      'https://github.com.test.invalid/acme/demo',
      'https://user@github.com/acme/demo',
      'https://github.com:8000/acme/demo',
      'http://github.com/acme/demo',
      '//github.com/acme/demo',
      'github.com/acme/demo',
      'https://github.com/owner/..',
      'https://github.com/settings/profile',
      'https://github.com/marketplace/actions',
      'https://github.com/orgs/open-source',
      'https://github.com/users/dev',
      '../acme/demo',
      'acme/demo/issues/0',
      'acme/demo/issues/4#unknown',
      base + '/pull/1/files#diff-ee11',
      base + '/pull/1#issuecomment-0',
      base + '/pull/1#r9007199254740992',
      base + '/pull/1#issuecomment-5\rfoo',
      base + '/pull/1#issuecomment-5" onclick=',
      base + '/issues?q=foo',
      base + '/pull/1/commits/eabcdef0',
      base + '/tree/main',
      base + '/blob/main/file.txt',
    ])
      expect(destination(raw), raw).toBeUndefined()
  })
  it('uses the comment type as part of its identity even when numeric IDs collide', () => {
    const entry: Discussion = { id: 123, user: me, time: '', body: '' }
    expect(discussionAnchor(entry)).toBe('issuecomment-123')
    expect(discussionAnchor({ ...entry, event: 'APPROVED' })).toBe('pullrequestreview-123')
    expect(discussionAnchor({ ...entry, path: 'a.ts' })).toBe('discussion_r123')
    expect(discussionAnchor({ ...entry, event: 'activity' })).toBeUndefined()
  })
  it('routes file links only for the current project and branch', () => {
    const parse = (path: string) => repositoryFile(new URL(base + path), 'acme/demo', 'release/stable')
    expect(parse('/blob/release%2Fstable/docs/Getting%20started.md')).toBe('docs/Getting started.md')
    expect(parse('/tree/release/stable')).toBe('')
    expect(parse('/tree/release/stable/examples')).toBe('examples')
    expect(parse('/blob/main/file.txt')).toBeUndefined()
    expect(parse('/blob/release/stable/file.txt#L103')).toBeUndefined()
    expect(parse('/blob/release/stable/%2E%2E%2Fprivate')).toBeUndefined()
    expect(parse('/blob/release/stable/%00path')).toBeUndefined()
    expect(parse('/blob/release/stable/%zz')).toBeUndefined()
  })
  it('links plain references and mentions without changing links, code, mail or image labels', () => {
    const paragraph = {
      type: 'paragraph',
      children: [
        {
          type: 'text',
          value: 'See #1 and acme/web#241, @lina. test@host.test ##5 https://other.example/x#6',
        },
      ],
    }
    const existing = ['link', 'image', 'inlineCode', 'code', 'heading', 'linkReference'].map((type) => ({
      type,
      children: [{ type: 'text', value: '#12' }],
    }))
    const snapshot = structuredClone(existing)
    references({ repo: 'acme/demo' })({ type: 'root', children: [paragraph, ...existing] })
    expect(
      paragraph.children.filter((n) => n.type === 'link').map((n) => (n as { url?: string }).url),
    ).toEqual([base + '/issues/1', 'https://github.com/acme/web/issues/241', 'https://github.com/lina'])
    expect(existing).toEqual(snapshot)
  })
})
