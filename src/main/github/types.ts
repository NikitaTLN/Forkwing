import { z } from 'zod'
import {
  Problem,
  repoPattern,
  type Person,
  type Project,
  type Row,
  type Discussion,
  type Status,
  type ChangedFile,
  type Release,
  type Result,
} from '../../shared/model'
import { parsePatch } from '../../shared/diff'
import { safeExternal } from '../../shared/validation'
import { avatarKey } from './avatar'

const int = z.int().nonnegative()
const optionalText = z
  .string()
  .nullish()
  .transform((s) => s ?? '')
const user = z.object({
  id: int,
  login: z.string().min(1),
  name: optionalText,
  avatar_url: optionalText,
})
export const person = user.transform((u): Person => ({
  id: u.id,
  login: u.login,
  name: u.name || undefined,
  avatar: avatarKey(u.avatar_url),
}))
export const author = person.nullish().transform((p) => p ?? { id: 0, login: 'deleted user' })
export const link = optionalText.transform((s) => safeExternal(s)?.href)
export const project = z.object({
  id: int,
  full_name: z.string().regex(repoPattern),
  description: optionalText,
  default_branch: z.string(),
  private: z.boolean(),
  archived: z.boolean(),
  has_issues: z.boolean(),
  updated_at: optionalText,
  permissions: z.record(z.string(), z.boolean()).optional(),
})
export type Permissions = { issues?: string; pull_requests?: string }
export function normalizeProject(
  p: z.infer<typeof project>,
  permissions?: Permissions,
  guest = false,
): Project {
  const perms = p.permissions
  const canIssue = !guest && (!permissions || permissions.issues === 'write')
  return {
    id: p.id,
    fullName: p.full_name,
    description: p.description,
    defaultBranch: p.default_branch,
    private: p.private,
    archived: p.archived,
    issues: p.has_issues,
    triage: canIssue && !!(perms?.admin || perms?.push || perms?.maintain || perms?.triage),
    canIssue,
    canReview: !guest && (!permissions || permissions.pull_requests === 'write'),
    updated: p.updated_at,
  }
}
export const row = z.object({
  head: z.object({ sha: z.string() }).nullish(),
  number: int,
  title: z.string(),
  user: author,
  updated_at: z.string(),
  state: z.enum(['open', 'closed']),
  labels: z.array(z.union([z.string(), z.object({ name: z.string() })])).nullish(),
  assignees: z.array(person).nullish(),
  requested_reviewers: z.array(person).nullish(),
  draft: z.boolean().nullish(),
  comments: int.optional(),
  html_url: link,
  pull_request: z.object({ merged_at: optionalText }).optional(),
  merged: z.boolean().optional(),
  merged_at: optionalText,
  repository_url: optionalText,
})
export function normalizeRow(data: z.infer<typeof row>, repo: string, pull = false): Row {
  return {
    number: data.number,
    head: data.head?.sha,
    title: data.title,
    user: data.user,
    updated: data.updated_at,
    kind: data.pull_request || pull ? 'pull' : 'issue',
    state: data.merged || data.merged_at || data.pull_request?.merged_at ? 'merged' : data.state,
    repo,
    labels: data.labels?.map((l) => (typeof l === 'string' ? l : l.name)) ?? [],
    assignees: data.assignees?.map((u) => u.login) ?? [],
    requested: data.requested_reviewers?.map((u) => u.login) ?? [],
    draft: !!data.draft,
    comments: data.comments ?? 0,
    url: data.html_url,
  }
}
const ref = z.object({ label: optionalText, ref: z.string(), sha: z.string() })
export const issue = row.extend({
  body: optionalText,
  created_at: z.string(),
  locked: z.boolean().optional(),
})
export const pull = issue.extend({
  head: ref,
  base: ref,
  changed_files: int,
  additions: int,
  deletions: int,
})
export const comment = z.object({
  id: int,
  user: author,
  body: optionalText,
  html_url: link,
  created_at: optionalText,
})
export const thread = comment.extend({
  path: z.string(),
  line: int.nullish(),
  start_line: int.nullish(),
  side: z.enum(['LEFT', 'RIGHT']).nullish(),
  commit_id: optionalText,
  in_reply_to_id: int.optional(),
  pull_request_review_id: int.nullish(),
})
export const review = z.object({
  id: int,
  user: author,
  body: optionalText,
  html_url: link,
  submitted_at: optionalText,
  commit_id: optionalText,
  state: z.string(),
})
export function discussion(c: z.infer<typeof comment> | z.infer<typeof review>): Discussion {
  const base = { id: c.id, user: c.user, body: c.body, url: c.html_url }
  return 'state' in c
    ? { ...base, time: c.submitted_at, event: c.state, revision: c.commit_id }
    : { ...base, time: c.created_at }
}
export function threadComment(t: z.infer<typeof thread>) {
  return {
    ...discussion(t),
    path: t.path,
    line: t.line ?? undefined,
    start: t.start_line ?? undefined,
    side: t.side ?? undefined,
    parent: t.in_reply_to_id,
    revision: t.commit_id,
    review: t.pull_request_review_id ?? undefined,
  }
}
export const event = z.object({
  id: int,
  actor: author,
  event: z.string(),
  created_at: optionalText,
  label: z.object({ name: z.string() }).nullish(),
  assignee: person.nullish(),
  rename: z.object({ to: z.string() }).nullish(),
})
export function activity(e: z.infer<typeof event>): Discussion[] {
  const actions: Record<string, string> = {
    assigned: 'assigned',
    unassigned: 'unassigned',
    labeled: 'added the label',
    unlabeled: 'removed the label',
    closed: 'closed this issue',
    reopened: 'reopened this issue',
    locked: 'locked the discussion',
    unlocked: 'unlocked the discussion',
    renamed: 'renamed this issue to',
  }
  if (!Object.hasOwn(actions, e.event)) return []
  return [
    {
      id: e.id,
      user: e.actor,
      time: e.created_at,
      event: 'activity',
      body: [actions[e.event], e.label?.name || e.assignee?.login || e.rename?.to]
        .filter(Boolean)
        .join(' '),
    },
  ]
}
export const changed = z
  .object({
    filename: z.string(),
    previous_filename: z.string().optional(),
    sha: optionalText,
    status: z.string(),
    patch: z.string().optional(),
    additions: int,
    deletions: int,
  })
  .transform((file): ChangedFile => {
    const lines = file.patch ? parsePatch(file.patch) : []
    const partial =
      !file.patch ||
      lines.filter((l) => l.type === 'add').length !== file.additions ||
      lines.filter((l) => l.type === 'remove').length !== file.deletions
    return {
      path: file.filename,
      from: file.previous_filename,
      sha: file.sha,
      status: file.status,
      patch: file.patch,
      additions: file.additions,
      deletions: file.deletions,
      partial,
    }
  })
export const release = z
  .object({
    id: int,
    name: optionalText,
    tag_name: z.string(),
    body: optionalText,
    html_url: link,
    prerelease: z.boolean(),
    published_at: optionalText,
    draft: z.boolean(),
  })
  .transform((r): Release & { draft: boolean } => ({
    id: r.id,
    name: r.name || r.tag_name,
    tag: r.tag_name,
    body: r.body,
    url: r.html_url,
    pre: r.prerelease,
    time: r.published_at,
    draft: r.draft,
  }))
export const file = z.object({
  path: z.string(),
  name: z.string(),
  size: int,
  type: z.enum(['file', 'dir', 'symlink', 'submodule']),
  html_url: link,
  encoding: optionalText,
  content: optionalText,
  submodule_git_url: optionalText,
})
export const check = z.object({
  name: z.string().nullish(),
  status: optionalText,
  conclusion: optionalText,
  html_url: link,
})
export const job = check.extend({ id: int, started_at: optionalText })
export const run = check.extend({
  id: int,
  head_sha: z.string(),
  head_branch: optionalText,
  event: z.string(),
  created_at: z.string(),
  display_title: optionalText,
})
export const commitStatus = z.object({
  context: z.string(),
  state: z.string(),
  description: optionalText,
  target_url: link,
})
export function status(text: string): Status {
  switch (text) {
    case 'success':
      return 'passed'
    case 'queued':
    case 'pending':
    case 'requested':
    case 'waiting':
    case 'in_progress':
      return 'pending'
    case 'failure':
    case 'failed':
    case 'error':
    case 'action_required':
    case 'timed_out':
    case 'startup_failure':
      return 'failed'
    case 'cancelled':
      return 'cancelled'
    case 'neutral':
      return 'neutral'
    case 'skipped':
      return 'skipped'
    default:
      return 'unknown'
  }
}
export function checkResult(c: z.infer<typeof check>): Result {
  return { name: c.name || 'Workflow', status: status(c.conclusion || c.status), url: c.html_url }
}
export function parse<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw)
  if (!result.success)
    throw new Problem(
      'failed',
      'GitHub returned an unexpected response. Open the original or try again.',
    )
  return result.data
}
