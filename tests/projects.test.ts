import { describe, it, expect } from 'vitest'
import { harness, me, project } from './harness'
import { emptyDraft, Problem } from '../src/shared/model'
const png =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg=='

describe('repository tabs and device logos', () => {
  it('switches and closes without losing drafts, duplicating tabs or reviving the old session', async () => {
    const h = harness()
    const first = await h.invoke('connect', { mode: 'demo' })
    expect(first.tabs).toEqual([1])
    const work = { session: first.key, repo: 1, kind: 'issue' as const, number: 471 }
    await h.invoke('save', { ...work, draft: { ...emptyDraft(), body: 'For desktop only' } })
    const second = await h.invoke('select', { session: first.key, name: 'lumen/web' })
    expect(second.tabs).toEqual([1, 2])
    await expect(h.invoke('save', { ...work, draft: emptyDraft() })).rejects.toMatchObject({
      code: 'cancelled',
    })
    expect((await h.invoke('load', { ...work, session: second.key, repo: 2 })).draft.body).toBe('')
    const again = await h.invoke('select', { session: second.key, name: 'lumen/desktop' })
    expect(again.tabs).toEqual([1, 2])
    expect((await h.invoke('load', { ...work, session: again.key })).draft.body).toBe('For desktop only')
    await expect(h.invoke('closeTab', { session: again.key, repo: 1, id: 1 })).rejects.toMatchObject({
      code: 'cancelled',
    })
    const closed = await h.invoke('closeTab', { session: again.key, repo: 1, id: 2 })
    expect(closed.tabs).toEqual([1])
    const reopened = await h.invoke('select', { session: closed.key, name: 'lumen/web' })
    const switched = await h.invoke('select', {
      session: reopened.key,
      name: 'lumen/desktop',
      closeCurrent: true,
    })
    expect(switched.tabs).toEqual([1])
    const login = await h.invoke('connect', { mode: 'demo' })
    expect(login.tabs).toEqual([1])
  })
  it('recovers signed-in tabs by ID and drops inaccessible tabs and their logos', async () => {
    const h = harness()
    const extra = { ...project, id: 339, full_name: 'fixture/second' }
    let hasFirst = true
    h.fixture.intercept = async (p) => {
      if (p.startsWith('/user/repos?')) return hasFirst ? [project, extra] : [extra]
      if (p === '/repos/fixture/second') return extra
    }
    const first = await h.connect()
    await h.invoke('setLogo', { ...first, image: png })
    const next = await h.invoke('select', { session: first.session, name: extra.full_name })
    expect(next.tabs).toEqual([project.id, extra.id])
    const resumed = await h.invoke('connect', { mode: 'resume' })
    expect(resumed.tabs).toEqual([project.id, extra.id])
    expect(await h.invoke('logo', { session: resumed.key, repo: first.repo })).toBe(png)
    hasFirst = false
    const refreshed = await h.invoke('projects', { session: resumed.key })
    expect(refreshed.tabs).toEqual([extra.id])
    await expect(h.invoke('logo', { session: resumed.key, repo: first.repo })).rejects.toMatchObject({
      code: 'cancelled',
    })
    expect((await h.invoke('connect', { mode: 'resume' })).tabs).toEqual([extra.id])
  })
  it.each(['replaced', 'made private'])(
    'revalidates unaffiliated CLI tabs and drops a public project when %s',
    async (change) => {
      const h = harness()
      const other = { ...project, id: 342, full_name: 'public/another', private: false }
      let different = false
      h.fixture.intercept = async (path) => {
        if (path === '/repos/' + other.full_name)
          return different
            ? change === 'replaced'
              ? { ...other, id: 343 }
              : { ...other, private: true }
            : other
      }
      const first = await h.connect()
      const open = await h.invoke('select', { session: first.session, name: other.full_name })
      expect(open.tabs).toEqual([project.id, other.id])
      const resumed = await h.invoke('connect', { mode: 'resume' })
      expect(resumed.selected?.id).toBe(other.id)
      expect(resumed.tabs).toEqual(open.tabs)
      const refreshed = await h.invoke('projects', { session: resumed.key })
      expect(refreshed.tabs).toEqual(open.tabs)
      expect(refreshed.selected?.id).toBe(other.id)
      const local = await h.invoke('select', { session: resumed.key, name: project.full_name })
      different = true
      const checked = await h.invoke('projects', { session: local.key })
      expect(checked.tabs).toEqual([project.id])
      expect(checked.projects.map((p) => p.id)).not.toContain(343)
      const next = await h.invoke('connect', { mode: 'resume' })
      expect(next.tabs).toEqual([project.id])
      expect(next.notices.join(' ')).toMatch(/tab/i)
    },
  )
  it.each(['offline', 'failed', 'rate'] as const)(
    'skips temporarily unavailable public tabs on reconnect (%s) and retries on a later launch',
    async (problem) => {
      const h = harness()
      const other = { ...project, id: 342, full_name: 'public/another', private: false }
      let down = false
      h.fixture.intercept = async (path) => {
        if (path === '/repos/' + other.full_name) {
          if (down) throw new Problem(problem, 'Temporarily unavailable')
          return other
        }
      }
      const first = await h.connect()
      const open = await h.invoke('select', { session: first.session, name: other.full_name })
      down = true
      await expect(h.invoke('projects', { session: open.key })).rejects.toMatchObject({ code: problem })
      for (const mode of ['resume', 'cli'] as const) {
        const session = await h.invoke('connect', { mode })
        expect(session.selected).toBeUndefined()
        expect(session.projects.map((p) => p.id)).toEqual([project.id])
        expect(session.tabs).toEqual(open.tabs)
        expect(session.notices.join(' ')).toMatch(/temporarily unavailable/i)
      }
      down = false
      const restored = await h.invoke('connect', { mode: 'resume' })
      expect(restored.selected?.id).toBe(other.id)
      expect(restored.tabs).toEqual(open.tabs)
      const home = await h.invoke('select', { session: restored.key, name: project.full_name })
      down = true
      const refreshed = await h.invoke('projects', { session: home.key })
      expect(refreshed.tabs).toEqual(open.tabs)
      expect(refreshed.projects.map((p) => p.id)).toEqual([project.id])
      expect(refreshed.selected?.id).toBe(project.id)
    },
  )
  it('retries hidden public tabs after switching, closing and refreshing without exposing stale data', async () => {
    const h = harness()
    const primary = { ...project, id: 342, full_name: 'public/another', private: false }
    const next = { ...primary, id: 345, full_name: 'public/second' }
    let down = false
    h.fixture.intercept = async (path) => {
      if (path === '/repos/' + next.full_name) return next
      if (path === '/repos/' + primary.full_name) {
        if (down) throw new Problem('failed', 'Retry later')
        return primary
      }
    }
    const home = await h.connect()
    const other = await h.invoke('select', { session: home.session, name: primary.full_name })
    await h.invoke('setLogo', { session: other.key, repo: primary.id, image: png })
    down = true
    const signedIn = await h.invoke('connect', { mode: 'resume' })
    expect(JSON.stringify(signedIn)).not.toContain(primary.full_name)
    await expect(h.invoke('logo', { session: signedIn.key, repo: primary.id })).rejects.toMatchObject({
      code: 'cancelled',
    })
    const opened = await h.invoke('select', { session: signedIn.key, name: next.full_name })
    down = false
    const recovered = await h.invoke('projects', { session: opened.key })
    expect(recovered.tabs).toEqual([project.id, primary.id, next.id])
    expect(recovered.projects.find((p) => p.id === primary.id)?.fullName).toBe(primary.full_name)
    expect(await h.invoke('logo', { session: opened.key, repo: primary.id })).toBe(png)
    down = true
    const waiting = await h.invoke('projects', { session: opened.key })
    expect(waiting.projects.map((p) => p.id)).not.toContain(primary.id)
    await h.invoke('closeTab', { session: waiting.key, repo: next.id, id: project.id })
    down = false
    const restored = await h.invoke('connect', { mode: 'resume' })
    expect(restored.tabs).toEqual([primary.id, next.id])
    expect(restored.selected?.id).toBe(next.id)
  })
  it('asks for a fresh selection if visibility changes between listing and opening', async () => {
    const h = harness()
    const first = await h.connect()
    h.fixture.intercept = async (path) => {
      if (path === '/repos/' + project.full_name) return { ...project, private: false }
    }
    const restored = await h.invoke('connect', { mode: 'resume' })
    expect(restored.selected).toBeUndefined()
    expect(restored.notices.join(' ')).toMatch(/choose another/i)
    h.fixture.intercept = undefined
    const active = await h.invoke('select', { session: restored.key, name: project.full_name })
    expect(active.selected?.id).toBe(first.repo)
    h.fixture.project.private = false
    const refreshed = await h.invoke('projects', { session: active.key })
    expect(refreshed.selected?.private).toBe(false)
  })
  it('lets the account open when the last selection fails after listing projects', async () => {
    const h = harness()
    await h.connect()
    h.fixture.intercept = async (path) => {
      if (path === '/repos/' + project.full_name) throw new Problem('offline', 'Timeout')
    }
    const restored = await h.invoke('connect', { mode: 'resume' })
    expect(restored.selected).toBeUndefined()
    expect(restored.projects.map((p) => p.id)).toEqual([project.id])
    expect(restored.notices.join(' ')).toMatch(/temporarily unavailable/i)
  })
  it.each(['expired', 'cancelled'] as const)('propagates %s during CLI tab lookup', async (code) => {
    const h = harness()
    const other = { ...project, id: 342, full_name: 'public/another', private: false }
    h.fixture.intercept = async (path) => (path === '/repos/' + other.full_name ? other : undefined)
    const first = await h.connect()
    await h.invoke('select', { session: first.session, name: other.full_name })
    h.fixture.intercept = async (path) => {
      if (path === '/repos/' + other.full_name) throw new Problem(code, 'Stop')
    }
    await expect(h.invoke('connect', { mode: 'resume' })).rejects.toMatchObject({ code })
  })
  it('stores only local PNG thumbnails within a verified project, apart from exported drafts', async () => {
    const h = harness()
    const scope = await h.connect()
    for (const image of [
      'data:image/svg+xml,<svg/>',
      'https://invalid.example/path',
      png + 'a'.repeat(100000),
    ]) {
      await expect(h.invoke('setLogo', { ...scope, image })).rejects.toMatchObject({ code: 'invalid' })
    }
    await expect(
      h.invoke('setLogo', { ...scope, repo: scope.repo + 1, image: png }),
    ).rejects.toMatchObject({ code: 'cancelled' })
    await h.invoke('setLogo', { ...scope, image: png })
    expect(await h.invoke('logo', scope)).toBe(png)
    expect(await h.store.entries({ mode: 'cli', id: me.id })).toEqual([])
    expect(await h.store.logo({ mode: 'cli', id: me.id + 1 }, scope.repo)).toBeNull()
    await h.invoke('setLogo', { ...scope, image: null })
    expect(await h.invoke('logo', scope)).toBeNull()
    await h.invoke('setLogo', { ...scope, image: png })
    await h.invoke('leave', { session: scope.session, mode: 'erase' })
    expect(await h.store.logo({ mode: 'cli', id: me.id }, scope.repo)).toBeNull()
  })
})
