import { describe, expect, it } from 'vitest'
import { harness, me, project, head, file, now } from './harness'
import { activity } from '../src/shared/activity'
import { failure } from '../src/main/transport'

const raw = {
  sha: head,
  author: me,
  commit: {
    message: 'Track the changes\n\nReview #2',
    committer: { date: now },
    author: { name: 'Contributor', email: 'omitted@example.test' },
  },
}
describe('branch activity', () => {
  it('uses the verified repository and escaped default branch, omitting raw commit metadata', async () => {
    const h = harness()
    h.fixture.project.default_branch = 'release/1&next=other'
    const scope = await h.connect()
    const endpoint =
      '/repos/' + project.full_name + '/commits?sha=release%2F1%26next%3Dother&page=1&per_page=60'
    h.fixture.intercept = async (p) => (p === endpoint ? [raw, { ...raw, author: null }] : undefined)
    const response = await h.invoke('commits', { ...scope, page: 1 })
    expect(response.items[0]).toEqual({ sha: head, subject: 'Track the changes', author: me, time: now })
    expect(response.items[1].author).toEqual({ id: 0, login: 'Contributor' })
    expect(JSON.stringify(response)).not.toContain('omitted@')
    expect(h.fixture.writes).toEqual([])
  })
  it('accepts a pinned SHA only and makes partial patches explicit', async () => {
    const h = harness(),
      scope = await h.connect()
    const endpoint = '/repos/' + project.full_name + '/commits/' + head
    h.fixture.intercept = async (p) =>
      p === endpoint
        ? { ...raw, files: [{ ...file, patch: undefined }], stats: { additions: 50, deletions: 3 } }
        : undefined
    const detail = await h.invoke('commit', { ...scope, sha: head })
    expect(detail.truncated).toBe(true)
    expect(detail.files[0].partial).toBe(true)
    expect(detail.body).toBe('Review #2')
    await expect(h.invoke('commit', { ...scope, sha: '../../user' })).rejects.toMatchObject({
      code: 'invalid',
    })
    h.fixture.intercept = async (p) => (p === endpoint ? { ...raw, sha: 'd'.repeat(40) } : undefined)
    await expect(h.invoke('commit', { ...scope, sha: head })).rejects.toMatchObject({ code: 'changed' })
  })
  it('shows a conflict as unavailable instead of inventing an empty history', async () => {
    const h = harness(),
      scope = await h.connect()
    h.fixture.intercept = async (p) => {
      if (p.includes('/commits?')) throw failure(409, false)
    }
    const response = await h.invoke('commits', { ...scope, page: 1 })
    expect(response.warning).toContain('empty')
    expect(response.items).toEqual([])
  })
  it('buckets exactly four local weeks across daylight saving and ignores invalid and future dates', () => {
    const anchor = new Date(2026, 3, 7, 9)
    const entries = [-28, -27, -3, -1, 0, 0, 1, NaN].map((offset) => ({
      sha: head,
      author: me,
      subject: 'Activity',
      time: Number.isNaN(offset) ? '' : new Date(2026, 3, 7 + offset, 22).toISOString(),
    }))
    const result = activity(entries, anchor)
    expect(result.days).toHaveLength(28)
    expect(result.days[0].count).toBe(1)
    expect(result.total).toBe(5)
    expect(result.peak).toBe(2)
    expect(result.days[27].count).toBe(2)
  })
})
