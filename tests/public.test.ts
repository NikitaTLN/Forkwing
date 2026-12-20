import { it, expect } from 'vitest'
import { direct, coalesce } from '../src/main/transport'
import { AccountReader } from '../src/main/github/account'
import { GithubReader } from '../src/main/github/reader'

// Explicitly opt in. Never touches a local account, never sends a write.
it.skipIf(process.env.FORKWING_PUBLIC_TEST !== '1')(
  'reads a public repository and a change anonymously',
  async () => {
    const send = coalesce(direct())
    const account = new AccountReader(send, 'public')
    const project = await account.project('octocat/Hello-World')
    expect(project.fullName).toBe('octocat/Hello-World')
    expect(project.canIssue).toBe(false)
    const reader = new GithubReader(send, project, await account.identify())
    const scope = { repo: project.id, session: 'public' }
    const overview = await reader.overview()
    expect(overview.warnings).toEqual([])
    const commits = await reader.commits({ ...scope, page: 1 })
    expect(commits.items.length).toBeGreaterThan(0)
    const latest = await reader.commit({ ...scope, sha: commits.items[0].sha })
    expect(latest.subject).toBe(commits.items[0].subject)
    expect(latest.files).toBeInstanceOf(Array)
    const files = await reader.contents({ ...scope, readme: false, path: '' })
    expect(files.entries?.length).toBeGreaterThan(0)
    const readme = await reader.contents({ ...scope, readme: true, path: '' })
    expect(readme.text).toBeTruthy()
    const changes = await reader.list({ ...scope, kind: 'pull', state: 'open', page: 1, q: '' })
    const number = changes.items[0]?.number
    expect(number).toBeGreaterThan(0)
    const item = await reader.item({ ...scope, number, kind: 'pull' })
    expect(item.pull?.head).toMatch(/^[a-f0-9]{40,64}$/)
    expect(item.warning).toBeUndefined()
    expect(item.pull?.coverage).toBeUndefined()
    const head = item.pull!.head
    const filesInPr = await reader.diff({ ...scope, number, head })
    expect(filesInPr.total).toBe(item.pull?.changed)
    const checks = await reader.checks({ ...scope, head })
    expect(checks.unavailable).toBeUndefined()
    const results = await reader.list({ ...scope, kind: 'issue', state: 'open', page: 1, q: '' })
    expect(results.items.length).toBeGreaterThan(0)
    const issue = await reader.item({ ...scope, number: results.items[0].number, kind: 'issue' })
    expect(issue.warning).toBeUndefined()
    expect(issue.kind).toBe('issue')
    const releases = await reader.releases({ ...scope, page: 1 })
    expect(Array.isArray(releases.items)).toBe(true)
    expect(Array.isArray((await reader.runs({ ...scope, page: 1 })).items)).toBe(true)
  },
  90000,
)
