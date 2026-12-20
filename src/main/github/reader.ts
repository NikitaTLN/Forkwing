import { z } from 'zod'
import {
  Problem,
  type Project,
  type Person,
  type Row,
  type Item,
  type CheckSummary,
  type Contents,
} from '../../shared/model'
import type { Reader, Input } from '../../shared/contract'
import { query, type Request } from '../transport'
import { collect, distinct, optional } from './paging'
import {
  parse,
  row,
  normalizeRow,
  issue,
  pull,
  comment,
  event,
  activity,
  thread,
  threadComment,
  review,
  discussion,
  file,
  release,
  person,
  run,
  job,
  check,
  checkResult,
  commitStatus,
  status,
} from './types'
import { loadDiff } from './diff'
import { getCommit, listCommits } from './commits'
import { media } from './media'

const searchSchema = z.object({
  items: z.array(row),
  incomplete_results: z.boolean(),
  total_count: z.number(),
})
const perPage = 30
export class GithubReader implements Reader {
  readonly root: string
  constructor(
    readonly send: Request,
    readonly repo: Project,
    readonly who: Person,
  ) {
    this.root = '/repos/' + repo.fullName
  }

  async overview() {
    const warnings: string[] = []
    const name = this.repo.fullName
    const pulls = optional<Row[] | null>(
      this.send(this.root + '/pulls?state=open&per_page=15').then((raw) =>
        parse(z.array(row), raw).map((item) => normalizeRow(item, name, true)),
      ),
      null,
      'Open PRs could not be loaded.',
      warnings,
    )
    const issues = this.repo.issues
      ? optional<Row[] | null>(
          this.send(this.root + '/issues?state=open&per_page=50').then((raw) =>
            parse(z.array(row), raw)
              .filter((item) => !item.pull_request)
              .map((item) => normalizeRow(item, name)),
          ),
          null,
          'Issues could not be loaded.',
          warnings,
        )
      : []
    const requested = this.who.id
      ? optional(
          this.send(
            query('/search/issues', {
              q: 'repo:' + name + ' is:pr is:open review-requested:' + this.who.login,
              per_page: 5,
            }),
          ).then((raw) =>
            parse(searchSchema, raw).items.map((item) => ({
              ...normalizeRow(item, name, true),
              requested: [this.who.login],
            })),
          ),
          [],
          'Direct review requests could not be checked.',
          warnings,
        )
      : []
    const [prs, tickets, priorities] = await Promise.all([pulls, issues, requested])
    const list = distinct([...(prs ?? []), ...priorities], (r) => r.number).sort(
      (a, b) =>
        Number(b.requested.includes(this.who.login)) - Number(a.requested.includes(this.who.login)) ||
        b.updated.localeCompare(a.updated),
    )
    return {
      pulls: list,
      issues: tickets ?? [],
      pullsUnavailable: prs === null,
      issuesUnavailable: tickets === null,
      warnings,
    }
  }

  commits({ page }: Input<'commits'>) {
    return listCommits(this.send, this.root, this.repo.defaultBranch, page)
  }
  commit({ sha }: Input<'commit'>) {
    return getCommit(this.send, this.root, sha)
  }
  async list({ kind, state, page, q }: Input<'list'>) {
    const text = q.trim()
    const direct = /^#?([1-9]\d{0,8})$/.exec(text)
    if (direct) {
      try {
        const item = normalizeRow(
          parse(row, await this.send(this.root + '/issues/' + direct[1])),
          this.repo.fullName,
        )
        const matches =
          state === 'all' || (state === 'open' ? item.state === 'open' : item.state !== 'open')
        return { items: matches && (!kind || kind === item.kind) ? [item] : [], next: false }
      } catch (error) {
        if (error instanceof Problem && error.code === 'missing') return { items: [], next: false }
        throw error
      }
    }
    if (!text && kind === 'pull') {
      const data = parse(
        z.array(row),
        await this.send(
          query(this.root + '/pulls', { state, page, per_page: perPage, sort: 'updated' }),
        ),
      )
      return {
        items: data.map((p) => normalizeRow(p, this.repo.fullName, true)),
        next: data.length === perPage,
      }
    }
    const terms = [
      'repo:' + this.repo.fullName,
      kind === 'issue' ? 'is:issue' : kind === 'pull' ? 'is:pr' : '',
      state === 'all' ? '' : 'is:' + state,
    ]
    if (text) terms.push('in:title "' + text.replace(/["\\\r\n]/g, ' ') + '"')
    const result = parse(
      searchSchema,
      await this.send(
        query('/search/issues', {
          q: terms.filter(Boolean).join(' '),
          sort: 'updated',
          per_page: perPage,
          page,
        }),
      ),
    )
    const items = result.items.filter(
      (r) => r.repository_url.toLowerCase() === 'https://api.github.com' + this.root.toLowerCase(),
    )
    return {
      items: items.map((r) => normalizeRow(r, this.repo.fullName)),
      next: page * perPage < Math.min(990, result.total_count),
      warning:
        result.incomplete_results || result.total_count > 990
          ? 'Search may be incomplete. Narrow the title or filter to see more.'
          : undefined,
    }
  }

  async item({ number, kind }: Input<'item'>): Promise<Item> {
    const ticket = this.root + '/issues/' + number
    const pr = this.root + '/pulls/' + number
    const change = kind === 'pull' ? parse(pull, await this.send(pr)) : undefined
    const data = change ?? parse(issue, await this.send(ticket))
    const normalized = normalizeRow(data, this.repo.fullName, kind === 'pull')
    if (normalized.kind !== kind || normalized.number !== number)
      throw new Problem('changed', 'Open this item from its original GitHub link.')
    const warnings: string[] = []
    const load = <T>(path: string, schema: z.ZodType<T>, label: string) =>
      optional(
        collect(this.send, path, schema),
        { list: [], partial: true },
        label + ' could not be loaded.',
        warnings,
      )
    const [messages, events, reviews, lines] = await Promise.all([
      load(ticket + '/comments', comment, 'Comments'),
      kind === 'issue' ? load(ticket + '/events', event, 'Activity') : null,
      kind === 'pull' ? load(pr + '/reviews', review, 'Reviews') : null,
      kind === 'pull' ? load(pr + '/comments', thread, 'Line discussions') : null,
    ])
    if (messages.partial || events?.partial) warnings.push('Some conversation history may be missing.')
    const conversation = [...messages.list.map(discussion), ...(events?.list.flatMap(activity) ?? [])]
    const item: Item = {
      ...normalized,
      body: data.body,
      created: data.created_at,
      locked: !!data.locked,
      incompleteComments: messages.partial,
      conversation: conversation.sort((a, b) => a.time.localeCompare(b.time)),
      warning: warnings.join(' ') || undefined,
    }
    if (change && reviews && lines) {
      const data = change
      const mine = reviews.list.filter((r) => r.user.id === this.who.id)
      const last = mine
        .filter(
          (r) =>
            ['APPROVED', 'CHANGES_REQUESTED', 'COMMENTED'].includes(r.state) &&
            r.commit_id &&
            r.submitted_at,
        )
        .sort((a, b) => b.submitted_at.localeCompare(a.submitted_at))[0]
      item.pull = {
        head: data.head.sha,
        base: data.base.sha,
        from: data.head.label || data.head.ref,
        into: data.base.label || data.base.ref,
        changed: data.changed_files,
        additions: data.additions,
        deletions: data.deletions,
        pending: mine.some((r) => r.state === 'PENDING'),
        lastReview: reviews.partial ? undefined : last?.commit_id,
        reviews: reviews.list.map(discussion),
        threads: lines.list.map(threadComment),
        coverage:
          reviews.partial || lines.partial
            ? 'Some reviews or line discussions could not be verified. Check the original on GitHub.'
            : undefined,
      }
    }
    return item
  }
  // Direct comment endpoints are repository-wide. Check the owning issue/PR
  // before showing a result that fell outside the paged conversation.
  async linked({ number, kind, anchor }: Input<'linked'>) {
    const id = Number(anchor.match(/\d+$/)?.[0])
    if (!id || !Number.isSafeInteger(id)) return null
    const owner = (path: string) =>
      ('https://api.github.com' + this.root + '/' + path + '/' + number).toLowerCase()
    if (anchor.startsWith('issuecomment-')) {
      const entry = parse(
        comment.extend({ issue_url: z.string() }),
        await this.send(this.root + '/issues/comments/' + id),
      )
      return entry.id === id && entry.issue_url.toLowerCase() === owner('issues')
        ? discussion(entry)
        : null
    }
    if (kind !== 'pull') return null
    if (anchor.startsWith('pullrequestreview-')) {
      const entry = parse(review, await this.send(this.root + '/pulls/' + number + '/reviews/' + id))
      return entry.id === id ? discussion(entry) : null
    }
    const entry = parse(
      thread.extend({ pull_request_url: z.string() }),
      await this.send(this.root + '/pulls/comments/' + id),
    )
    return entry.id === id && entry.pull_request_url.toLowerCase() === owner('pulls')
      ? threadComment(entry)
      : null
  }
  async checks({ head }: Input<'checks'>): Promise<CheckSummary> {
    const warnings: string[] = []
    const base = this.root + '/commits/' + head
    const [checks, statuses] = await Promise.all([
      optional(
        collect(this.send, base + '/check-runs', check, { key: 'check_runs', limit: 300 }),
        { list: [], partial: true },
        'Check runs unavailable.',
        warnings,
      ),
      optional(
        collect(this.send, base + '/status', commitStatus, { key: 'statuses', limit: 300 }),
        { list: [], partial: true },
        'Commit statuses unavailable.',
        warnings,
      ),
    ])
    return {
      results: [
        ...checks.list.map(checkResult),
        ...statuses.list.map((s) => ({
          name: s.context,
          status: status(s.state),
          url: s.target_url,
          detail: s.description,
        })),
      ],
      unavailable: warnings.join(' ') || undefined,
      partial: checks.partial || statuses.partial,
    }
  }
  async runs({ page }: Input<'runs'>) {
    const data = parse(
      z.object({ workflow_runs: z.array(run), total_count: z.number() }),
      await this.send(query(this.root + '/actions/runs', { page, per_page: perPage })),
    )
    return {
      items: data.workflow_runs.map((r) => ({
        ...checkResult(r),
        name: r.name || r.display_title || 'Workflow',
        id: r.id,
        head: r.head_sha,
        branch: r.head_branch,
        time: r.created_at,
        event: r.event,
      })),
      next: page * perPage < data.total_count,
    }
  }
  async jobs({ run: id }: Input<'jobs'>) {
    const jobs = await collect(this.send, this.root + '/actions/runs/' + id + '/jobs', job, {
      key: 'jobs',
    })
    return {
      items: jobs.list.map(checkResult),
      next: false,
      warning: jobs.partial ? 'Some jobs may be missing.' : undefined,
    }
  }
  async releases({ page }: Input<'releases'>) {
    const data = parse(
      z.array(release),
      await this.send(query(this.root + '/releases', { page, per_page: perPage })),
    )
    return { items: data.filter((r) => !r.draft), next: data.length === perPage }
  }
  async latest() {
    try {
      return parse(release, await this.send(this.root + '/releases/latest'))
    } catch (error) {
      if (error instanceof Problem && error.code === 'missing') return null
      throw error
    }
  }
  async contents({ path, readme }: Input<'contents'>): Promise<Contents> {
    const tail = path ? '/' + path.split('/').map(encodeURIComponent).join('/') : ''
    let raw: unknown
    try {
      raw = await this.send(this.root + (readme ? '/readme' : '/contents' + tail))
    } catch (error) {
      if (error instanceof Problem && error.code === 'missing')
        return {
          path,
          note: readme
            ? 'No README found.'
            : path
              ? 'This file is missing or inaccessible.'
              : 'The default branch is empty or inaccessible.',
        }
      throw error
    }
    if (Array.isArray(raw)) {
      const entries = parse(z.array(file), raw).map((f) => ({
        name: f.name,
        path: f.path,
        size: f.size,
        type: f.submodule_git_url ? ('submodule' as const) : f.type,
      }))
      entries.sort(
        (a, b) => Number(b.type === 'dir') - Number(a.type === 'dir') || a.name.localeCompare(b.name),
      )
      return {
        path,
        entries,
        note:
          entries.length >= 1000 ? 'GitHub may have omitted entries beyond the first 1,000.' : undefined,
      }
    }
    const found = parse(file, raw)
    const entry = { path: found.path, url: found.html_url }
    if (found.type !== 'file' || found.submodule_git_url)
      return { ...entry, note: 'Open this reference on GitHub.' }
    if (found.size > 1024 * 1024 || found.encoding !== 'base64')
      return { ...entry, note: 'Files over 1 MB or without a text preview can be viewed on GitHub.' }
    try {
      const bytes = Buffer.from(found.content, 'base64')
      if (bytes.includes(0)) throw new Error()
      return { ...entry, text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
    } catch {
      return { ...entry, note: 'This binary file or text encoding cannot be previewed.' }
    }
  }
  async choices() {
    const warnings: string[] = []
    const [labels, assignees] = await Promise.all([
      optional(
        collect(this.send, this.root + '/labels', z.object({ name: z.string() })),
        { list: [], partial: true },
        'Labels unavailable.',
        warnings,
      ),
      optional(
        collect(this.send, this.root + '/assignees', person),
        { list: [], partial: true },
        'Assignees unavailable.',
        warnings,
      ),
    ])
    return {
      labels: labels.list.map((l) => l.name),
      assignees: assignees.list.map((a) => a.login),
      warning:
        warnings.join(' ') ||
        (labels.partial || assignees.partial ? 'Some options may be missing.' : undefined),
    }
  }
  diff({ number, head, since }: Input<'diff'>) {
    return loadDiff(this.send, this.root, number, head, since)
  }
  media({ url }: Input<'media'>) {
    return media(url)
  }
}
