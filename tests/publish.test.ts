import { describe, it, expect } from 'vitest'
import { emptyDraft, type Action } from '../src/shared/model'
import { targetFor } from '../src/shared/validation'
import {
  FakeGitHub,
  harness,
  me,
  other,
  issue,
  head,
  base,
  comment,
  review,
  line,
  thread,
  system,
} from './harness'
import { failure } from '../src/main/transport'

const reply: Action = { kind: 'reply', number: 1, body: 'Hi', target: 'issue' }
const reviewAction: Action = {
  kind: 'review',
  number: 2,
  body: 'Hi',
  head,
  decision: 'COMMENT',
  lines: [],
}
const create: Action = { kind: 'new', title: 'New report', body: 'Hi', labels: [], assignees: [] }
const triage: Action = {
  kind: 'triage',
  number: 1,
  before: { state: 'open', assignees: [], labels: ['bug'] },
  after: { state: 'closed', assignees: ['tester'], labels: ['resolved'] },
  updated: issue.updated_at,
}
async function ready(action: Action = reply) {
  const h = harness()
  const scope = await h.connect()
  const target = targetFor(scope, action)
  const draft = {
    ...emptyDraft(),
    body: 'body' in action ? action.body : 'Other draft',
    ...(action.kind === 'review' ? { head, decision: action.decision, lines: action.lines } : {}),
    ...(action.kind === 'new'
      ? { title: action.title, labels: action.labels, assignees: action.assignees }
      : {}),
    ...(action.kind === 'triage' ? { triage: { ...action.after, updated: action.updated } } : {}),
    ...(action.kind === 'thread' ? { threadReplies: { [action.parent]: action.body } } : {}),
  }
  await h.invoke('save', { ...target, draft })
  const prepare = async () => h.invoke('prepare', { ...scope, action })
  const { ticket } = await prepare()
  const publish = () => h.invoke('publish', { ...scope, ticket })
  const load = () => h.invoke('load', target)
  return { ...h, scope, target, draft, publish, prepare, load }
}
describe('publication boundary', () => {
  it('uses the account bound to the preview even if a different CLI user becomes active while saving the journal', async () => {
    const active = new FakeGitHub()
    const bound = new FakeGitHub()
    const h = harness(active, undefined, {
      ...system,
      bindCliWrite: async (login) => {
        expect(login).toBe(me.login)
        return bound.send
      },
    })
    const scope = await h.connect()
    const target = targetFor(scope, reply)
    await h.invoke('save', { ...target, draft: { ...emptyDraft(), body: 'Hi' } })
    const { ticket } = await h.invoke('prepare', { ...scope, action: reply })
    const original = h.store.work.bind(h.store)
    h.store.work = async (...args) => {
      const saved = await original(...args)
      if (saved.pending) active.identity = other
      return saved
    }
    bound.write = async () => comment('Hi')
    await expect(h.invoke('publish', { ...scope, ticket })).resolves.toMatchObject({ confirmed: true })
    expect(bound.writes).toHaveLength(1)
    expect(active.writes).toHaveLength(0)
  })
  it('blocks a bound credential that does not match the preview', async () => {
    const active = new FakeGitHub(),
      bound = new FakeGitHub()
    bound.identity = other
    const h = harness(active, undefined, { ...system, bindCliWrite: async () => bound.send })
    const scope = await h.connect()
    const target = targetFor(scope, reply)
    await h.invoke('save', { ...target, draft: { ...emptyDraft(), body: 'Hi' } })
    const { ticket } = await h.invoke('prepare', { ...scope, action: reply })
    await expect(h.invoke('publish', { ...scope, ticket })).rejects.toMatchObject({ code: 'expired' })
    expect([...active.writes, ...bound.writes]).toEqual([])
  })
  it('pins preview visibility even if the repository picker was refreshed', async () => {
    const h = await ready()
    h.fixture.project.private = false
    await h.invoke('projects', { session: h.scope.session })
    await expect(h.publish()).rejects.toMatchObject({ code: 'changed' })
    expect(h.fixture.writes).toEqual([])
    expect((await h.load()).draft.body).toBe('Hi')
  })
  it.each(['before', 'after'])(
    'holds an uncertain reply if the comment list was incomplete %s posting',
    async (when) => {
      const h = await ready()
      let incomplete = when === 'before'
      h.fixture.comments = [comment('Hi', 34)]
      h.fixture.intercept = async (path, method) => {
        if (incomplete && method === 'GET' && path.includes('/issues/1/comments?'))
          throw failure(403, false)
      }
      h.fixture.write = async () => {
        if (when === 'after') h.fixture.comments.push(comment('Hi', 35))
        throw failure(502, true)
      }
      await expect(h.publish()).rejects.toMatchObject({ code: 'uncertain' })
      incomplete = false
      if (when === 'after') {
        const first = h.fixture.comments[1]
        h.fixture.comments = [first, ...Array.from({ length: 99 }, (_, i) => comment('Other', 100 + i))]
        h.fixture.intercept = async (path) =>
          path.includes('/comments?') && !path.endsWith('&page=1')
            ? Array.from({ length: 100 }, (_, i) => comment('Other page', 1000 + i))
            : undefined
      }
      expect((await h.invoke('reconcile', h.target)).confirmed).toBe(false)
      expect((await h.load()).draft.body).toBe('Hi')
      expect(h.fixture.writes).toHaveLength(1)
    },
  )
  it('only publishes on explicit confirmation and a ticket is single use', async () => {
    const h = await ready()
    expect(h.fixture.writes).toHaveLength(0)
    h.fixture.write = async () => comment('Hi')
    const receipt = await h.publish()
    expect(receipt.confirmed).toBe(true)
    expect(h.fixture.writes).toEqual([
      { path: '/repos/fixture/lab/issues/1/comments', method: 'POST', data: { body: 'Hi' } },
    ])
    expect((await h.load()).draft.body).toBe('')
    await expect(h.publish()).rejects.toMatchObject({ code: 'conflict' })
    expect(h.fixture.writes).toHaveLength(1)
  })
  it('prevents a double click during an outstanding submission', async () => {
    const h = await ready()
    h.fixture.write = async () => comment('Hi')
    const result = await Promise.allSettled([h.publish(), h.publish()])
    expect(result.map((r) => r.status)).toEqual(['fulfilled', 'rejected'])
    expect(h.fixture.writes).toHaveLength(1)
  })
  it('rejects new draft text after preview', async () => {
    const h = await ready()
    await h.invoke('save', { ...h.target, draft: { ...h.draft, body: 'Newer' } })
    await expect(h.publish()).rejects.toMatchObject({ code: 'conflict' })
    expect(h.fixture.writes).toHaveLength(0)
    expect((await h.load()).draft.body).toBe('Newer')
  })
  it.each(['account', 'visibility', 'repository', 'lock', 'archived', 'rights'] as const)(
    'checks current %s before writing',
    async (change) => {
      const h = await ready(change === 'rights' ? triage : reply)
      switch (change) {
        case 'account':
          h.fixture.identity = other
          break
        case 'visibility':
          h.fixture.project.private = false
          break
        case 'repository':
          h.fixture.project.id = 99
          break
        case 'lock':
          h.fixture.project.permissions = { push: false, triage: false }
          h.fixture.issue.locked = true
          break
        case 'archived':
          h.fixture.project.archived = true
          break
        case 'rights':
          h.fixture.project.permissions = { push: false, triage: false }
      }
      await expect(h.publish()).rejects.toMatchObject({ code: expect.anything() })
      expect(h.fixture.writes).toHaveLength(0)
      if (change === 'account') {
        await expect(h.load()).rejects.toMatchObject({ code: 'expired' })
        expect((await h.store.work({ mode: 'cli', id: me.id }, h.target)).draft).toEqual(h.draft)
      } else expect((await h.load()).draft).toEqual(h.draft)
    },
  )
  it('preserves local text on a rejected write, retry requires a fresh preview', async () => {
    const h = await ready()
    h.fixture.write = async () => {
      throw failure(403, true)
    }
    await expect(h.publish()).rejects.toMatchObject({ code: 'denied' })
    expect((await h.load()).pending).toBeUndefined()
    expect((await h.load()).draft.body).toBe('Hi')
    await expect(h.prepare()).resolves.toHaveProperty('ticket')
  })
  it('reconciles an accepted timeout without posting a second time', async () => {
    const h = await ready()
    h.fixture.comments = [comment('Hi', 34)]
    h.fixture.write = async () => {
      h.fixture.comments.push(comment('Hi'))
      throw failure(0, true)
    }
    await expect(h.publish()).rejects.toMatchObject({ code: 'uncertain' })
    await expect(h.prepare()).rejects.toMatchObject({ code: 'uncertain' })
    const next = harness(h.fixture, h.store)
    const restored = await next.invoke('connect', { mode: 'resume' })
    const target = { ...h.target, session: restored.key }
    expect((await next.invoke('load', target)).pending).toBeDefined()
    expect((await next.invoke('reconcile', target)).confirmed).toBe(true)
    expect((await next.invoke('load', target)).draft.body).toBe('')
    expect(h.fixture.writes).toHaveLength(1)
  })
  it('never counts a pre-existing identical comment as a new one', async () => {
    const h = await ready()
    h.fixture.comments = [comment('Hi')]
    h.fixture.write = async () => {
      throw failure(502, true)
    }
    await expect(h.publish()).rejects.toMatchObject({ code: 'uncertain' })
    expect((await h.invoke('reconcile', h.target)).confirmed).toBe(false)
    const pending = (await h.load()).pending!
    await h.invoke('clearUncertainty', { ...h.target, time: pending.time })
    expect((await h.load()).draft.body).toBe('Hi')
  })
  it('rejects an approval on the author’s own PR or a draft', async () => {
    for (const delta of [{ user: me }, { draft: true }]) {
      const h = await ready({ ...reviewAction, decision: 'APPROVE', body: '' })
      Object.assign(h.fixture.pull, delta)
      await expect(h.publish()).rejects.toMatchObject({ code: 'denied' })
      expect(h.fixture.writes).toHaveLength(0)
    }
  })
  it('requires an explanation when requesting revisions', async () => {
    const h = await ready({ ...reviewAction, decision: 'REQUEST_CHANGES', body: '   ' })
    await expect(h.publish()).rejects.toMatchObject({ code: 'invalid' })
    expect(h.fixture.writes).toHaveLength(0)
  })
  it('confirms approval without a comment on the reviewed commit', async () => {
    const h = await ready({ ...reviewAction, decision: 'APPROVE', body: '' })
    h.fixture.write = async () => review('APPROVED', '')
    await h.publish()
    expect(h.fixture.writes).toEqual([
      {
        path: '/repos/fixture/lab/pulls/2/reviews',
        method: 'POST',
        data: { commit_id: head, event: 'APPROVE' },
      },
    ])
  })
  it('detects an intervening push after loading the conversation', async () => {
    const h = await ready(reviewAction)
    let count = 0
    h.fixture.intercept = async (path) => {
      if (path.endsWith('/pulls/2') && ++count === 2) h.fixture.pull.head = { sha: base, ref: 'work' }
    }
    await expect(h.publish()).rejects.toMatchObject({ code: 'changed' })
    expect(h.fixture.writes).toHaveLength(0)
    expect((await h.load()).draft.body).toBe('Hi')
  })
  it('refuses a second review when a pending GitHub review exists', async () => {
    const h = await ready(reviewAction)
    h.fixture.reviews = [review('PENDING')]
    await expect(h.publish()).rejects.toMatchObject({ code: 'denied' })
    expect(h.fixture.writes).toHaveLength(0)
  })
  it('sends a suggestion once and verifies the returned review and comments', async () => {
    const h = await ready({ ...reviewAction, lines: [line] })
    h.fixture.write = async () => {
      h.fixture.threads = [thread]
      return review()
    }
    await h.publish()
    expect(h.fixture.writes[0].data).toEqual({
      commit_id: head,
      event: 'COMMENT',
      body: 'Hi',
      comments: [{ path: 'README.md', line: 2, side: 'RIGHT', body: thread.body }],
    })
    expect((await h.load()).draft.lines).toEqual([])
  })
  it('holds a batch when GitHub only confirms a subset of lines', async () => {
    const extra = { ...line, line: 1 }
    const h = await ready({ ...reviewAction, lines: [line, extra] })
    h.fixture.write = async () => {
      h.fixture.reviews = [review()]
      h.fixture.threads = [thread]
      return review()
    }
    await expect(h.publish()).rejects.toMatchObject({ code: 'uncertain' })
    expect((await h.invoke('reconcile', h.target)).confirmed).toBe(false)
    expect((await h.load()).draft.lines).toHaveLength(2)
    h.fixture.threads.push({ ...thread, line: 1, id: 2 })
    expect((await h.invoke('reconcile', h.target)).confirmed).toBe(true)
    expect(h.fixture.writes).toHaveLength(1)
  })
  it('blocks stale anchors and keeps the local lines', async () => {
    const h = await ready({ ...reviewAction, lines: [{ ...line, line: 999 }] })
    await expect(h.publish()).rejects.toMatchObject({ code: 'conflict' })
    expect(h.fixture.writes).toHaveLength(0)
    expect((await h.load()).draft.lines[0].line).toBe(999)
  })
  it('refuses a stale base or an unchanged line on the deletion side', async () => {
    for (const entry of [
      { ...line, base: head, line: 2 },
      { ...line, base, line: 1 },
    ]) {
      const h = await ready({ ...reviewAction, lines: [{ ...entry, side: 'LEFT', suggestion: false }] })
      await expect(h.publish()).rejects.toMatchObject({ code: 'conflict' })
      expect(h.fixture.writes).toHaveLength(0)
      expect((await h.load()).draft.lines).toHaveLength(1)
    }
  })
  it('posts a thread reply separately and preserves the main draft', async () => {
    const h = await ready({ kind: 'thread', parent: thread.id, body: 'A reply', number: 2, head })
    h.fixture.threads = [thread]
    h.fixture.write = async () => ({ ...thread, id: 332, in_reply_to_id: thread.id, body: 'A reply' })
    await h.publish()
    expect(h.fixture.writes[0].path).toBe('/repos/fixture/lab/pulls/2/comments/123/replies')
    expect((await h.load()).draft.body).toBe('A reply')
  })
  it('detects conflicting metadata edits even when timestamps match', async () => {
    const h = await ready(triage)
    h.fixture.issue.labels = [{ name: 'other' }]
    await expect(h.publish()).rejects.toMatchObject({ code: 'conflict' })
    expect(h.fixture.writes).toHaveLength(0)
    expect((await h.load()).draft.triage?.labels).toEqual(['resolved'])
  })
  it('verifies metadata updates without clearing an unsent reply', async () => {
    const h = await ready(triage)
    h.fixture.write = async () => ({
      ...issue,
      state: 'closed',
      assignees: [me],
      labels: [{ name: 'resolved' }],
    })
    await h.publish()
    expect(h.fixture.writes[0]).toMatchObject({ method: 'PATCH', data: triage.after })
    const d = (await h.load()).draft
    expect(d.triage).toBeUndefined()
    expect(d.body).toBe('Other draft')
  })
  it('finds a timed-out issue by author, content and creation time even with 50 older issues', async () => {
    const h = await ready(create)
    const older = Array.from({ length: 50 }, (_, i) => ({
      ...issue,
      number: 100 + i,
      user: me,
      created_at: new Date(Date.now() - 86400000).toISOString(),
    }))
    h.fixture.issues = older
    h.fixture.write = async () => {
      h.fixture.issues = [
        {
          ...issue,
          number: 9,
          created_at: new Date().toISOString(),
          user: me,
          title: create.title,
          body: 'Hi',
          labels: [],
        },
        ...older.slice(0, 49),
      ]
      throw failure(0, true)
    }
    await expect(h.publish()).rejects.toMatchObject({ code: 'uncertain' })
    expect((await h.invoke('reconcile', h.target)).number).toBe(9)
    expect(h.fixture.writes).toHaveLength(1)
    expect((await h.load()).draft.title).toBe('')
  })
})
