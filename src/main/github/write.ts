import { z } from 'zod'
import type {
  Action,
  Item,
  Uncertain,
  Session,
  IssueFields,
  Inline,
  Discussion,
  ThreadComment,
} from '../../shared/model'
import { Problem } from '../../shared/model'
import { lineBody, validAnchor } from '../../shared/diff'
import { sameFields, validateAction, targetFor } from '../../shared/validation'
import { query, type Payload, type Request } from '../transport'
import { parse, review, comment, issue, normalizeRow, thread, pull } from './types'
import { GithubReader } from './reader'

export type Confirmation = { number: number; url?: string }
function fields(data: IssueFields) {
  return { labels: data.labels, assignees: data.assignees, state: data.state }
}
function linePayload(line: Inline) {
  return {
    path: line.path,
    side: line.side,
    line: line.line,
    body: lineBody(line),
    ...(line.start && line.start !== line.line ? { start_line: line.start, start_side: line.side } : {}),
  }
}
const events = { COMMENT: 'COMMENTED', REQUEST_CHANGES: 'CHANGES_REQUESTED', APPROVE: 'APPROVED' }
function same(a: string, b: string) {
  return a.replace(/\r\n/g, '\n').trim() === b.replace(/\r\n/g, '\n').trim()
}
function matchesComments(lines: Inline[], received: ThreadComment[]) {
  // Match each requested line exactly once. Partial responses keep the batch recoverable.
  const remaining = [...received]
  for (const entry of lines) {
    const index = remaining.findIndex(
      (r) =>
        r.path === entry.path &&
        r.line === entry.line &&
        r.side === entry.side &&
        (r.start ?? r.line) === (entry.start ?? entry.line) &&
        same(lineBody(entry), r.body),
    )
    if (index < 0) return false
    remaining.splice(index, 1)
  }
  return !remaining.length
}
const uncertain = () =>
  new Problem(
    'uncertain',
    'GitHub may have received this update. Check the original before sending again.',
  )
export class Publisher {
  private reader: GithubReader
  private root: string
  constructor(
    private send: Request,
    private session: Session,
  ) {
    const project = session.selected
    if (!project || session.mode === 'demo' || session.mode === 'public')
      throw new Problem('denied', 'Connect a repository before publishing.')
    this.reader = new GithubReader(send, project, session.who)
    this.root = this.reader.root
  }
  private async item(action: Exclude<Action, { kind: 'new' }>) {
    const target = targetFor({ repo: this.reader.repo.id, session: this.session.key }, action)
    return this.reader.item({ ...target, kind: target.kind === 'issue' ? 'issue' : 'pull' })
  }
  async preflight(action: Action): Promise<Uncertain> {
    const item = action.kind === 'new' ? undefined : await this.item(action)
    validateAction(action, this.reader.repo, this.session, item)
    if (action.kind === 'review') {
      if (item?.pull?.coverage)
        throw new Problem(
          'conflict',
          'Check pending reviews and line discussions on GitHub before submitting.',
        )
      if (action.lines.length) {
        const { files, total } = await this.reader.diff({
          repo: this.reader.repo.id,
          session: this.session.key,
          number: action.number,
          head: action.head,
        })
        if (
          files.length !== total ||
          files.length >= 3000 ||
          new Set(files.map((f) => f.path)).size !== files.length ||
          action.lines.some((l) => !validAnchor(files, l))
        )
          throw new Problem(
            'conflict',
            'A line is missing from this revision. Reattach or remove its comment.',
          )
      }
    }
    const time = new Date().toISOString()
    const seen =
      action.kind === 'new'
        ? await this.recentIssues(time).then((list) => list.map((i) => i.number))
        : action.kind === 'review'
          ? item?.pull?.reviews.map((r) => r.id)
          : action.kind === 'thread'
            ? item?.pull?.threads.map((t) => t.id)
            : item?.conversation.filter((c) => !c.event).map((c) => c.id)
    const complete =
      action.kind === 'new'
        ? (seen?.length ?? 50) < 50
        : action.kind === 'reply'
          ? !item?.incompleteComments
          : !item?.pull?.coverage
    return { action, time, seen, complete }
  }
  private async recentIssues(time: string) {
    // GitHub filters by last update. A recently edited older issue can still
    // appear, so trim the creation-ordered page to the same matching window.
    const start = Date.parse(time) - 60_000
    return parse(
      z.array(issue),
      await this.send(
        query(this.root + '/issues', {
          state: 'all',
          creator: this.session.who.login,
          since: new Date(start - 1000).toISOString().replace(/\.\d+Z$/, 'Z'),
          sort: 'created',
          direction: 'desc',
          per_page: 50,
        }),
      ),
    ).filter((issue) => Date.parse(issue.created_at) >= start)
  }
  async checkRevision(action: Action) {
    if (action.kind === 'review' || action.kind === 'thread') {
      const current = parse(pull, await this.send(this.root + '/pulls/' + action.number))
      if (
        current.head.sha !== action.head ||
        current.state !== 'open' ||
        (action.kind === 'review' &&
          ((current.draft && action.decision !== 'COMMENT') ||
            action.lines.some((l) => l.side === 'LEFT' && l.base !== current.base.sha)))
      )
        throw new Problem('changed', 'The revision or pull request changed. Refresh first.')
    } else if (action.kind === 'triage') {
      const current = parse(issue, await this.send(this.root + '/issues/' + action.number))
      if (
        current.updated_at !== action.updated ||
        !sameFields(action.before, normalizeRow(current, this.reader.repo.fullName))
      )
        throw new Problem('conflict', 'This issue changed. Refresh and check your edits.')
    }
  }

  private destination(action: Action): [string, 'POST' | 'PATCH', Payload] {
    const root = this.root
    switch (action.kind) {
      case 'new':
        return [
          root + '/issues',
          'POST',
          {
            title: action.title,
            body: action.body,
            ...(action.labels.length ? { labels: action.labels } : {}),
            ...(action.assignees.length ? { assignees: action.assignees } : {}),
          },
        ]
      case 'reply':
        return [root + '/issues/' + action.number + '/comments', 'POST', { body: action.body }]
      case 'thread':
        return [
          root + '/pulls/' + action.number + '/comments/' + action.parent + '/replies',
          'POST',
          { body: action.body },
        ]
      case 'review':
        return [
          root + '/pulls/' + action.number + '/reviews',
          'POST',
          {
            event: action.decision,
            commit_id: action.head,
            ...(action.body.trim() ? { body: action.body } : {}),
            ...(action.lines.length ? { comments: action.lines.map(linePayload) } : {}),
          },
        ]
      case 'triage': {
        const before = fields(action.before),
          after = fields(action.after)
        return [
          root + '/issues/' + action.number,
          'PATCH',
          Object.fromEntries(
            Object.entries(after).filter(
              ([k, v]) => JSON.stringify(before[k as keyof IssueFields]) !== JSON.stringify(v),
            ),
          ),
        ]
      }
    }
  }
  async execute(action: Action): Promise<Confirmation> {
    const output = await this.send(...this.destination(action))
    const me = this.session.who.id
    try {
      if (action.kind === 'new' || action.kind === 'triage') {
        const raw = parse(issue, output),
          row = normalizeRow(raw, this.reader.repo.fullName)
        if (
          row.kind !== 'issue' ||
          (action.kind === 'new'
            ? !(
                row.user.id === me &&
                same(raw.body, action.body) &&
                raw.title === action.title &&
                sameFields(row, { ...action, state: 'open' })
              )
            : !(row.number === action.number && sameFields(row, action.after)))
        )
          throw uncertain()
        return { number: row.number, url: row.url }
      }
      if (action.kind === 'review') {
        const received = parse(review, output)
        if (
          received.user.id !== me ||
          received.state !== events[action.decision] ||
          received.commit_id !== action.head ||
          !same(received.body, action.body)
        )
          throw uncertain()
        if (action.lines.length) {
          const item = await this.item(action)
          if (
            item.pull!.coverage ||
            !matchesComments(
              action.lines,
              item.pull!.threads.filter((t) => t.review === received.id && t.user.id === me),
            )
          )
            throw uncertain()
        }
        return { number: action.number, url: received.html_url }
      }
      const result = action.kind === 'reply' ? parse(comment, output) : parse(thread, output)
      if (
        result.user.id !== me ||
        !same(result.body, action.body) ||
        (action.kind === 'thread' &&
          (!('in_reply_to_id' in result) || result.in_reply_to_id !== action.parent))
      )
        throw uncertain()
      return { number: action.number, url: result.html_url }
    } catch {
      throw uncertain()
    }
  }
  async reconcile(pending: Uncertain): Promise<Confirmation | undefined> {
    const { action, time, seen = [] } = pending
    if (action.kind !== 'triage' && !pending.complete) return
    const me = this.session.who.id
    const fresh = (at: string) => Date.parse(at) >= Date.parse(time) - 60_000
    if (action.kind === 'new') {
      const recent = await this.recentIssues(time)
      if (recent.length >= 50) return
      const found = recent.filter(
        (i) =>
          !i.pull_request &&
          i.user.id === me &&
          !seen.includes(i.number) &&
          fresh(i.created_at) &&
          i.title === action.title &&
          same(i.body, action.body) &&
          sameFields(normalizeRow(i, this.reader.repo.fullName), { ...action, state: 'open' }),
      )
      if (found.length === 1) return { number: found[0].number, url: found[0].html_url }
      return
    }
    const item: Item = await this.item(action)
    if (action.kind === 'triage')
      return sameFields(item, action.after) ? { number: item.number, url: item.url } : undefined
    if (action.kind === 'reply' ? item.incompleteComments : item.pull?.coverage) return
    const mine = (entry: Discussion) =>
      entry.user.id === me &&
      !seen.includes(entry.id) &&
      fresh(entry.time) &&
      same(entry.body, action.body)
    const found =
      action.kind === 'review'
        ? item.pull!.reviews.filter(
            (r) =>
              mine(r) &&
              r.revision === action.head &&
              r.event === events[action.decision] &&
              matchesComments(
                action.lines,
                item.pull!.threads.filter((t) => t.review === r.id && t.user.id === me),
              ),
          )
        : action.kind === 'thread'
          ? item.pull!.threads.filter((t) => mine(t) && t.parent === action.parent)
          : item.conversation.filter((c) => mine(c) && !c.event)
    if (found.length === 1) return { number: item.number, url: found[0].url }
  }
}
