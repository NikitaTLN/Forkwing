export type Mode = 'demo' | 'cli' | 'device' | 'public'
export type Page = 'Overview' | 'PRs' | 'Issues' | 'Files' | 'Checks' | 'Releases'
export const pages: Page[] = ['Overview', 'PRs', 'Issues', 'Files', 'Checks', 'Releases']
export type Preferences = { layout: 'Sheet' | 'Index'; theme: 'System' | 'Light' | 'Dark' }
export const defaults: Preferences = { layout: 'Sheet', theme: 'System' }
export const avatarPattern = /^(?:u|in)\/[1-9]\d{0,14}$/
export type Person = { id: number; login: string; name?: string; avatar?: string }
export type Project = {
  id: number
  fullName: string
  description: string
  defaultBranch: string
  private: boolean
  archived: boolean
  issues: boolean
  triage: boolean
  canIssue: boolean
  canReview: boolean
  updated: string
}
export type Session = {
  key: string
  mode: Mode
  who: Person
  projects: Project[]
  selected?: Project
  // Ordered IDs include temporarily unreachable public tabs. Only verified projects supply visible rows.
  tabs: number[]
  pinned: number[]
  recent: number[]
  notices: string[]
}
export type Startup = {
  prefs: Preferences
  cliAvailable: boolean
  clientId?: string
  savedLogin?: string
  remember: boolean
  platform: string
}
export type Kind = 'issue' | 'pull'
export type Decision = 'COMMENT' | 'REQUEST_CHANGES' | 'APPROVE'
export const decisions: Record<Decision, string> = {
  COMMENT: 'Comment',
  REQUEST_CHANGES: 'Request changes',
  APPROVE: 'Approve',
}
export type Status = 'pending' | 'passed' | 'failed' | 'cancelled' | 'skipped' | 'unknown' | 'neutral'
export type Result = { name: string; status: Status; url?: string; detail?: string }
export type CheckSummary = { results: Result[]; unavailable?: string; partial?: boolean }
export type Run = Result & { id: number; head: string; branch: string; time: string; event: string }
export type Release = {
  id: number
  name: string
  tag: string
  body: string
  time: string
  url?: string
  pre: boolean
}
export type Row = {
  head?: string
  number: number
  kind: Kind
  title: string
  user: Person
  updated: string
  state: 'open' | 'closed' | 'merged'
  labels: string[]
  assignees: string[]
  requested: string[]
  draft: boolean
  comments: number
  repo: string
  url?: string
}
export type Reason = 'Review requested' | 'Assigned' | 'Mentioned'
export type QueueItem = Row & { reasons: Reason[] }
export type PageOf<T> = { items: T[]; next: boolean; warning?: string }
export type Discussion = {
  id: number
  user: Person
  body: string
  time: string
  url?: string
  event?: string
  revision?: string
}
export type Side = 'LEFT' | 'RIGHT'
export type Anchor = { path: string; side: Side; line: number; start?: number }
export type ThreadComment = Discussion &
  Partial<Anchor> & { path: string; parent?: number; review?: number }
export type Change = {
  head: string
  base: string
  from: string
  into: string
  changed: number
  additions: number
  deletions: number
  pending: boolean
  lastReview?: string
  reviews: Discussion[]
  threads: ThreadComment[]
  coverage?: string
}
export type Item = Row & {
  body: string
  created: string
  conversation: Discussion[]
  incompleteComments?: boolean
  locked: boolean
  pull?: Change
  warning?: string
  example?: 'tabs' | 'keyboard'
}
export type ChangedFile = {
  path: string
  from?: string
  sha: string
  status: string
  patch?: string
  additions: number
  deletions: number
  partial: boolean
}
export type Commit = {
  sha: string
  subject: string
  author: Person
  time: string
}
export type CommitDetail = Commit & {
  body: string
  files: ChangedFile[]
  additions?: number
  deletions?: number
  truncated: boolean
}
export type Diff = {
  files: ChangedFile[]
  total: number
  head: string
  since?: string
  warning?: string
  fallback?: string
}
export type FileEntry = {
  name: string
  path: string
  type: 'dir' | 'file' | 'symlink' | 'submodule'
  size: number
}
export type Contents = {
  path: string
  entries?: FileEntry[]
  text?: string
  note?: string
  url?: string
}
export type Choices = { labels: string[]; assignees: string[]; warning?: string }
export type IssueFields = { labels: string[]; assignees: string[]; state: 'open' | 'closed' }
export type Inline = Anchor & { revision: string; base?: string; body: string; suggestion: boolean }
export type Draft = {
  body: string
  title: string
  decision: Decision
  head?: string
  lines: Inline[]
  labels: string[]
  assignees: string[]
  viewed: string[]
  reply: string
  threadReplies: Record<string, string>
  triage?: IssueFields & { updated: string }
}
export const emptyDraft = (): Draft => ({
  body: '',
  title: '',
  reply: '',
  decision: 'COMMENT',
  lines: [],
  labels: [],
  assignees: [],
  viewed: [],
  threadReplies: {},
})
export function hasText(d: Draft) {
  return !!(
    d.title ||
    d.body ||
    d.reply ||
    d.decision !== 'COMMENT' ||
    d.lines.length ||
    d.labels.length ||
    d.assignees.length ||
    d.triage ||
    Object.values(d.threadReplies).some(Boolean)
  )
}
export type Action =
  | { kind: 'new'; title: string; body: string; labels: string[]; assignees: string[] }
  | { kind: 'reply'; number: number; body: string; target: Kind }
  | { kind: 'thread'; number: number; body: string; parent: number; head: string }
  | { kind: 'review'; number: number; body: string; head: string; decision: Decision; lines: Inline[] }
  | { kind: 'triage'; number: number; before: IssueFields; after: IssueFields; updated: string }
export type Receipt = { number: number; url?: string; draft: Draft; confirmed: boolean; message: string }
export type Uncertain = {
  action: Action
  time: string
  seen?: number[]
  complete?: boolean
  resultId?: number
}
export type Work = { draft: Draft; pending?: Uncertain }
export type DraftPlace = 'new' | 'review' | 'reply' | 'triage' | { thread: number; excerpt?: string }
export function placeKey(place: DraftPlace) {
  return typeof place === 'object' ? 'thread-' + place.thread : place
}
export function actionPlace(action: Action): DraftPlace {
  return action.kind === 'thread' ? { thread: action.parent } : action.kind
}
export function draftPlaces(kind: Kind | 'new', work: Work): DraftPlace[] {
  const d = work.draft
  if (kind === 'new') return ['new']
  const places: DraftPlace[] = []
  if (kind === 'pull') {
    if (d.body || d.lines.length || d.decision !== 'COMMENT') places.push('review')
    if (d.reply) places.push('reply')
    for (const [id, text] of Object.entries(d.threadReplies)) {
      if (text) places.push({ thread: Number(id), excerpt: text.trim().slice(0, 64) })
    }
  } else {
    if (d.body) places.push('reply')
    if (d.triage) places.push('triage')
  }
  if (work.pending) {
    const pending = actionPlace(work.pending.action)
    if (!places.some((place) => placeKey(place) === placeKey(pending))) places.push(pending)
  }
  return places
}
export type SavedWork = {
  places: DraftPlace[]
  number: number
  kind: Kind | 'new'
  pendingPlace?: string
  time: string
  title: string
}
export type ProblemCode =
  | 'denied'
  | 'missing'
  | 'expired'
  | 'revoked'
  | 'offline'
  | 'rate'
  | 'conflict'
  | 'invalid'
  | 'storage'
  | 'uncertain'
  | 'cancelled'
  | 'changed'
  | 'failed'
export class Problem extends Error {
  constructor(
    public code: ProblemCode,
    message: string,
  ) {
    super(message)
  }
}
export function temporaryFailure(error: unknown) {
  return error instanceof Problem && ['offline', 'failed', 'rate'].includes(error.code)
}
export function messageOf(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Please try again.'
}
export { destination, repoPattern, type Destination } from './links'
export function statusText(checks: CheckSummary) {
  const { results } = checks
  const n = (status: Status) => results.filter((r) => r.status === status).length
  const word = (count: number) => (count === 1 ? 'check' : 'checks')
  if (n('failed')) return `${n('failed')} ${word(n('failed'))} failed`
  if (n('pending')) return 'Checks running'
  if (n('cancelled')) return 'Checks canceled'
  if (checks.unavailable && !results.length) return 'Checks unavailable'
  if (checks.unavailable || checks.partial || n('unknown')) return 'Checks incomplete'
  if (!results.length) return 'No checks reported'
  if (!n('passed')) return 'No passing checks'
  return (
    `${n('passed')} ${word(n('passed'))} passed` +
    (n('passed') < results.length ? ' · Others skipped or neutral' : '')
  )
}
