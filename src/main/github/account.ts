import { z } from 'zod'
import {
  Problem,
  temporaryFailure,
  repoPattern,
  type Project,
  type QueueItem,
  type Reason,
  type Session,
  type Mode,
} from '../../shared/model'
import { query, type Request } from '../transport'
import { collect, distinct, optional } from './paging'
import { normalizeProject, normalizeRow, parse, person, project, row, type Permissions } from './types'

const installation = z.object({
  id: z.int(),
  permissions: z.object({ issues: z.string().optional(), pull_requests: z.string().optional() }),
  suspended_at: z.string().nullish(),
})
export const publicWho = { id: 0, login: 'Public browsing' }
export class AccountReader {
  private permissions = new Map<number, Permissions>()
  constructor(
    readonly send: Request,
    readonly mode: Mode,
  ) {}
  async identify() {
    return this.mode === 'public' ? publicWho : parse(person, await this.send('/user'))
  }
  async assertSame(session: Session) {
    const who = await this.identify()
    if (who.id !== session.who.id || who.login !== session.who.login)
      throw new Problem('expired', 'Your GitHub account changed. Reconnect before opening this work.')
  }
  async list(tabNames: Record<number, string> = {}, active?: number) {
    const notices: string[] = []
    const projects: Project[] = []
    const deferred: Record<number, string> = {}
    if (this.mode === 'device') {
      const installs = await collect(this.send, '/user/installations', installation, {
        key: 'installations',
      })
      if (!installs.list.length)
        notices.push(
          'No GitHub App installations found. Install the app on selected repositories or request organization approval.',
        )
      if (installs.partial) notices.push('Only the first 1,000 installations were checked.')
      const grants = new Map<number, Permissions>()
      for (const app of installs.list) {
        if (app.suspended_at) {
          notices.push('An installation is suspended. Contact the organization owner.')
          continue
        }
        const found = await optional(
          collect(this.send, '/user/installations/' + app.id + '/repositories', project, {
            key: 'repositories',
            limit: 5000,
          }),
          { list: [], partial: false },
          'GitHub did not grant access to one installation. Check your organization approval.',
          notices,
        )
        for (const p of found.list) {
          grants.set(p.id, app.permissions)
          projects.push(normalizeProject(p, app.permissions))
        }
        if (found.partial) notices.push('Showing up to 5,000 repositories per installation.')
      }
      this.permissions = grants
    } else if (this.mode === 'cli') {
      const found = await collect(this.send, '/user/repos?sort=pushed&direction=desc', project, {
        limit: 5000,
      })
      projects.push(...found.list.map((p) => normalizeProject(p)))
      if (found.partial)
        notices.push(
          'Showing the 5,000 most recently pushed repositories. Paste a repository link to open another.',
        )
      // /user/repos describes affiliation. A CLI user can also open a public
      // project by link. Resolve each missing tab against GitHub and its saved ID.
      const listed = new Set(projects.map((p) => p.id))
      let dropped = false
      let rateLimited = false
      // Validate the active tab first. A transient failure there must leave the
      // session intact, not report a loss of access during a project refresh.
      const saved = Object.entries(tabNames)
      if (active) {
        const first = saved.findIndex(([key]) => Number(key) === active)
        if (first > 0) saved.unshift(...saved.splice(first, 1))
      }
      for (const [key, name] of saved) {
        const id = Number(key)
        if (!Number.isSafeInteger(id) || id < 1 || listed.has(id) || !repoPattern.test(name)) continue
        if (rateLimited) {
          deferred[id] = name
          continue
        }
        try {
          const current = await this.project(name, id)
          if (current.private) dropped = true
          else projects.push(current)
        } catch (error) {
          if (!(error instanceof Problem)) throw error
          if (['missing', 'denied', 'changed'].includes(error.code)) dropped = true
          else if (id !== active && temporaryFailure(error)) {
            deferred[id] = name
            rateLimited = error.code === 'rate'
          } else throw error
        }
      }
      if (Object.keys(deferred).length)
        notices.push('Some public tabs are temporarily unavailable. Refresh projects to try again.')
      if (dropped)
        notices.push('Some open tabs could not be restored. Check repository access or name changes.')
    }
    return { projects: distinct(projects, (p) => p.id), notices, deferred }
  }
  async project(name: string, expected?: number) {
    const data = parse(project, await this.send('/repos/' + name))
    if (
      data.full_name.toLowerCase() !== name.toLowerCase() ||
      (expected !== undefined && data.id !== expected)
    )
      throw new Problem('changed', 'The repository has moved or been replaced. Choose it again.')
    if (this.mode === 'device' && !this.permissions.has(data.id))
      throw new Problem('denied', 'Choose a repository included in your GitHub App installation.')
    if (this.mode === 'public' && data.private)
      throw new Problem('denied', 'Connect GitHub to open a private repository.')
    return normalizeProject(data, this.permissions.get(data.id), this.mode === 'public')
  }

  async queue(session: Session) {
    const warnings: string[] = []
    const entries = new Map<string, QueueItem>()
    const criteria: [Reason, string][] = [
      ['Review requested', 'is:pr review-requested:'],
      ['Assigned', 'assignee:'],
      ['Mentioned', 'mentions:'],
    ]
    const repos = new Set(session.projects.map((p) => p.fullName.toLowerCase()))
    for (const [reason, filter] of criteria) {
      const path = query('/search/issues', { q: 'is:open ' + filter + session.who.login, per_page: 100 })
      const found = await optional(
        this.send(path).then((raw) =>
          parse(
            z.object({ items: z.array(row), incomplete_results: z.boolean(), total_count: z.number() }),
            raw,
          ),
        ),
        null,
        'Could not load ' + reason.toLowerCase() + ' work.',
        warnings,
      )
      if (!found) continue
      if (found.incomplete_results || found.total_count > found.items.length)
        warnings.push(reason + ' results may be incomplete.')
      for (const raw of found.items) {
        const name = raw.repository_url.replace(/^https:\/\/api\.github\.com\/repos\//, '')
        if (!repos.has(name.toLowerCase())) continue
        const id = name.toLowerCase() + '#' + raw.number
        const item: QueueItem = entries.get(id) ?? { ...normalizeRow(raw, name), reasons: [] }
        if (!item.reasons.includes(reason)) item.reasons.push(reason)
        entries.set(id, item)
      }
    }
    return { items: [...entries.values()].sort((a, b) => b.updated.localeCompare(a.updated)), warnings }
  }
}
