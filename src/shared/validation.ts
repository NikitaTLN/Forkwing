import {
  Problem,
  type Action,
  type Draft,
  type Kind,
  type Project,
  type Session,
  type Item,
} from './model'
import type { Scope, Target } from './contract'

export function safeExternal(raw: string) {
  try {
    const url = new URL(raw)
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      !/[\u0000-\u001f\u007f]/.test(raw)
    )
      return url
  } catch {
    /* Invalid links are inert. */
  }
}

export function targetFor(scope: Scope, action: Action): Target {
  const number = action.kind === 'new' ? 0 : action.number
  const kind =
    action.kind === 'new'
      ? 'new'
      : action.kind === 'reply'
        ? action.target
        : action.kind === 'triage'
          ? 'issue'
          : 'pull'
  return { session: scope.session, repo: scope.repo, number, kind }
}
export function normalized(values: string[]) {
  return [...values].sort((a, b) => a.localeCompare(b))
}
export function sameFields(a: { labels: string[]; assignees: string[]; state: string }, b: typeof a) {
  return (
    a.state === b.state &&
    JSON.stringify(normalized(a.assignees)) === JSON.stringify(normalized(b.assignees)) &&
    JSON.stringify(normalized(a.labels)) === JSON.stringify(normalized(b.labels))
  )
}
export function restriction(project: Project, session: Session, kind: Action['kind'], item?: Item) {
  if (session.mode === 'public') return 'Connect GitHub to publish. Public browsing is read-only.'
  if (project.archived) return 'This repository is archived.'
  if (kind === 'triage' && !project.triage) return 'You need triage access to organize this issue.'
  const isPull = kind === 'review' || kind === 'thread' || item?.kind === 'pull'
  if (!isPull && !project.issues) return 'Issues are disabled for this repository.'
  if (isPull ? !project.canReview : !project.canIssue)
    return 'This connection only has read access here.'
  if (item?.locked && !project.triage) return 'This discussion is locked.'
  if (kind === 'review' && item?.pull?.pending)
    return 'Finish your pending review on GitHub before submitting another.'
  if ((kind === 'review' || kind === 'thread') && item?.state !== 'open')
    return 'This change is no longer open.'
}
export function validateAction(action: Action, project: Project, session: Session, item?: Item) {
  const reason = restriction(project, session, action.kind, item)
  if (reason) throw new Problem('denied', reason)
  if (action.kind === 'new') {
    if (!project.triage && (action.labels.length || action.assignees.length))
      throw new Problem('denied', 'Remove the labels and assignees or request triage access.')
    return
  }
  if (
    !item ||
    item.number !== action.number ||
    item.repo.toLowerCase() !== project.fullName.toLowerCase() ||
    item.kind !== targetFor({ session: session.key, repo: project.id }, action).kind
  )
    throw new Problem('changed', 'The destination has changed. Reopen this item.')
  if (action.kind === 'triage') {
    if (item.updated !== action.updated || !sameFields(action.before, item))
      throw new Problem(
        'conflict',
        'Someone edited this issue. Refresh and compare their changes before saving.',
      )
    if (sameFields(action.before, action.after))
      throw new Problem('invalid', 'Choose a different label, assignee or state.')
  }
  if (action.kind === 'review' || action.kind === 'thread') {
    if (!item.pull || item.pull.head !== action.head)
      throw new Problem(
        'changed',
        'New commits arrived. Refresh and review the new revision. Your draft is still here.',
      )
    if (action.kind === 'thread' && !item.pull.threads.some((t) => t.id === action.parent && !t.parent))
      throw new Problem('conflict', 'This thread is no longer available. Open the conversation again.')
    if (action.kind === 'review') {
      if (action.decision !== 'COMMENT' && (item.user.id === session.who.id || item.draft))
        throw new Problem(
          'denied',
          item.draft
            ? 'This is a draft PR. Leave a comment instead.'
            : 'You can only comment on your own change.',
        )
      if (
        action.decision !== 'APPROVE' &&
        !action.body.trim() &&
        (action.decision !== 'COMMENT' || !action.lines.length)
      )
        throw new Problem('invalid', 'Explain your feedback first.')
      if (
        action.lines.some(
          (l) =>
            l.revision !== action.head ||
            !l.body.trim() ||
            (l.suggestion && l.side !== 'RIGHT') ||
            (l.side === 'LEFT' && l.base !== item.pull?.base),
        )
      )
        throw new Problem('conflict', 'Check the text and revision of every line comment.')
    }
  }
}

export function draftMatches(draft: Draft, action: Action) {
  switch (action.kind) {
    case 'new':
      return (
        draft.title.trim() === action.title &&
        draft.body === action.body &&
        sameFields({ ...draft, state: 'open' }, { ...action, state: 'open' })
      )
    case 'review':
      return (
        draft.body === action.body &&
        draft.decision === action.decision &&
        draft.head === action.head &&
        JSON.stringify(draft.lines) === JSON.stringify(action.lines)
      )
    case 'reply':
      return (action.target === 'pull' ? draft.reply : draft.body) === action.body
    case 'thread':
      return draft.threadReplies[action.parent] === action.body
    case 'triage':
      return (
        !!draft.triage &&
        draft.triage.updated === action.updated &&
        sameFields(draft.triage, action.after)
      )
  }
}
export function acknowledged(draft: Draft, action: Action): Draft {
  if (!draftMatches(draft, action)) return draft
  switch (action.kind) {
    case 'new':
      return { ...draft, title: '', body: '', labels: [], assignees: [] }
    case 'review':
      return { ...draft, body: '', decision: 'COMMENT', head: undefined, lines: [] }
    case 'reply':
      return action.target === 'pull' ? { ...draft, reply: '' } : { ...draft, body: '' }
    case 'thread':
      return { ...draft, threadReplies: { ...draft.threadReplies, [action.parent]: '' } }
    case 'triage':
      return { ...draft, triage: undefined }
  }
}
export function workKey(repo: number, kind: Kind | 'new', number: number) {
  if ((kind === 'new') !== (number === 0)) throw new Problem('invalid', 'Open a valid issue or change.')
  return [repo, kind, number].join('/')
}
