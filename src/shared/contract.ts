import { z } from 'zod'
import { repoPattern, avatarPattern } from './model'
import type { TaskContext, TaskPreview } from './assistant'
import type {
  Action,
  CheckSummary,
  Commit,
  CommitDetail,
  Choices,
  Contents,
  Diff,
  Discussion,
  ThreadComment,
  Draft,
  Item,
  PageOf,
  Preferences,
  ProblemCode,
  Project,
  QueueItem,
  Receipt,
  Release,
  Result,
  Row,
  Run,
  SavedWork,
  Session,
  Startup,
  Work,
} from './model'

const number = z.int().positive()
const page = number.max(10000)
const name = z.string().regex(repoPattern)
const key = z.string().min(1).max(64)
const sha = z.string().regex(/^[a-f\d]{40,64}$/i)
const path = z
  .string()
  .max(4096)
  .refine(
    (p) =>
      !p || p.split('/').every((part) => part && part !== '.' && part !== '..' && !/[\\\0]/.test(part)),
  )
const url = z.string().max(4096)
const decision = z.enum(['COMMENT', 'REQUEST_CHANGES', 'APPROVE'])
const text = z.string().max(100_000)
const nonempty = text.refine((t) => !!t.trim(), 'Write something first.')
const people = z.array(z.string().min(1).max(100)).max(100)
const fields = z.strictObject({ labels: people, assignees: people, state: z.enum(['open', 'closed']) })
const line = z.strictObject({
  path,
  side: z.enum(['LEFT', 'RIGHT']),
  line: number,
  start: number.optional(),
  revision: sha,
  base: sha.optional(),
  body: text,
  suggestion: z.boolean(),
})
const lines = z.array(line).max(100)
const kind = z.enum(['issue', 'pull'])
const draft = z.strictObject({
  body: text,
  title: z.string().max(1000),
  decision,
  head: sha.optional(),
  lines,
  labels: people,
  assignees: people,
  viewed: z.array(z.string().max(4200)).max(5000),
  reply: text,
  threadReplies: z.record(z.string().regex(/^\d+$/), text),
  triage: fields.extend({ updated: key }).optional(),
}) satisfies z.ZodType<Draft>
const action = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('new'),
    title: z.string().trim().min(1).max(256),
    body: text,
    labels: people,
    assignees: people,
  }),
  z.strictObject({ kind: z.literal('reply'), number, body: nonempty, target: kind }),
  z.strictObject({ kind: z.literal('thread'), number, body: nonempty, parent: number, head: sha }),
  z.strictObject({ kind: z.literal('review'), number, body: text, head: sha, decision, lines }),
  z.strictObject({ kind: z.literal('triage'), number, before: fields, after: fields, updated: key }),
]) satisfies z.ZodType<Action>
const access = z.strictObject({ session: key })
const project = access.extend({ repo: number })
const item = project.extend({ number, kind })
const task = project.extend({ number, task: z.uuid() })
const work = project.extend({ number: z.int().nonnegative(), kind: z.enum(['issue', 'pull', 'new']) })
export const commands = {
  startup: z.strictObject({}),
  appearance: z.strictObject({
    layout: z.enum(['Sheet', 'Index']),
    theme: z.enum(['System', 'Light', 'Dark']),
  }),
  open: z.strictObject({ url }),
  connect: z.discriminatedUnion('mode', [
    z.strictObject({ mode: z.literal('demo') }),
    z.strictObject({ mode: z.literal('cli') }),
    z.strictObject({ mode: z.literal('resume') }),
    z.strictObject({ mode: z.literal('public'), name }),
  ]),
  cancelConnect: z.strictObject({}),
  device: z.strictObject({
    clientId: z
      .string()
      .trim()
      .regex(/^(?!gh\w_|github_pat_)[\w.-]{5,32}$/i),
  }),
  poll: z.strictObject({ attempt: key }),
  projects: access,
  verify: project,
  detach: project,
  select: access.extend({ name, closeCurrent: z.boolean().optional() }),
  closeTab: project.extend({ id: number }),
  avatar: access.extend({ key: z.string().regex(avatarPattern) }),
  logo: project,
  setLogo: project.extend({
    image: z
      .string()
      .max(100_000)
      .regex(/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+={0,2}$/)
      .nullable(),
  }),
  pin: access.extend({ repo: number }),
  leave: access.extend({ mode: z.enum(['keep', 'erase', 'export']) }),
  summary: access,
  overview: project,
  commits: project.extend({ page }),
  commit: project.extend({ sha }),
  list: project.extend({
    kind: kind.optional(),
    q: z.string().max(256),
    state: z.enum(['open', 'closed', 'all']),
    page,
  }),
  queue: access,
  item,
  linked: item.extend({
    anchor: z.string().regex(/^(?:issuecomment-|pullrequestreview-|discussion_r)[1-9]\d{0,15}$/),
  }),
  checks: project.extend({ head: sha }),
  runs: project.extend({ page }),
  jobs: project.extend({ run: number }),
  releases: project.extend({ page }),
  latest: project,
  contents: project.extend({ path, readme: z.boolean() }),
  choices: project,
  diff: project.extend({ number, head: sha, since: sha.optional() }),
  media: project.extend({ url }),
  load: work,
  save: work.extend({ draft }),
  saved: project,
  prepare: project.extend({ action }),
  publish: project.extend({ ticket: key }),
  reconcile: work,
  clearUncertainty: work.extend({ time: key }),
  agentStart: task.extend({
    provider: z.enum(['claude', 'codex']),
    custom: z.boolean(),
    terms: z.boolean(),
  }),
  agentContext: task.extend({ pick: z.enum(['checkout', 'source', 'remove', 'reset']) }),
  agentPreview: task.extend({
    instructions: z.string().trim().min(1).max(4000),
    description: z.boolean(),
  }),
  agentRun: task.extend({ ticket: z.uuid() }),
  agentStop: task,
}
export type Op = keyof typeof commands
export type Input<K extends Op> = z.infer<(typeof commands)[K]>
export type Scope = Input<'overview'>
export type Target = Input<'load'>
export type Overview = {
  pulls: Row[]
  issues: Row[]
  pullsUnavailable?: boolean
  issuesUnavailable?: boolean
  warnings: string[]
}
export type Outputs = {
  startup: Startup
  appearance: Preferences
  open: boolean
  connect: Session
  cancelConnect: void
  device: { attempt: string; userCode: string; expires: number }
  poll: Session | null
  projects: Session
  verify: Session
  detach: Session
  select: Session
  closeTab: Session
  avatar: string | null
  logo: string | null
  setLogo: void
  pin: Session
  leave: boolean
  summary: { drafts: number; pending: number }
  overview: Overview
  commits: PageOf<Commit>
  commit: CommitDetail
  list: PageOf<Row>
  queue: { items: QueueItem[]; warnings: string[] }
  item: Item
  linked: Discussion | ThreadComment | null
  checks: CheckSummary
  runs: PageOf<Run>
  jobs: PageOf<Result>
  releases: PageOf<Release>
  latest: Release | null
  contents: Contents
  choices: Choices
  diff: Diff
  media: string
  load: Work
  save: void
  saved: SavedWork[]
  prepare: { ticket: string; action: Action; project: Project; login: string }
  publish: Receipt
  reconcile: Receipt
  clearUncertainty: Work
  agentStart: TaskContext
  agentContext: TaskContext
  agentPreview: TaskPreview
  agentRun: string
  agentStop: void
}
export type Response<T> = { ok: true; value: T } | { ok: false; code: ProblemCode; message: string }
export type Api = { [K in Op]: (input: Input<K>) => Promise<Response<Outputs[K]>> }
export type Bridge = Api & {
  onClose: (handler: () => void) => () => void
  close: (ready: boolean) => void
  settings: (handler: () => void) => () => void
}
export type Handlers = { [K in Op]: (input: Input<K>) => Outputs[K] | Promise<Outputs[K]> }
type ReadKey =
  | 'overview'
  | 'commits'
  | 'commit'
  | 'list'
  | 'item'
  | 'linked'
  | 'checks'
  | 'runs'
  | 'jobs'
  | 'releases'
  | 'latest'
  | 'contents'
  | 'choices'
  | 'diff'
  | 'media'
export type Reader = { [K in ReadKey]: (input: Input<K>) => Promise<Outputs[K]> }
