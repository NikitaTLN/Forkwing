import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Link2, MessageSquareQuote } from 'lucide-react'
import { temporaryFailure, type Discussion, type ThreadComment, type Item } from '../shared/model'
import { discussionAnchor, itemURL } from '../shared/links'
import { Prose } from './evidence'
import { useDesk, useRead } from './navigation'
import { Submit } from './publication'
import { Avatar, External, Hint, IconButton, Loading, Time, who } from './ui'
import type { Editor } from './work'
import './discussion.css'

type ReviewProps = { item: Item; editor: Editor }
const labels: Record<string, string> = {
  APPROVED: 'approved',
  COMMENTED: 'reviewed',
  CHANGES_REQUESTED: 'requested changes',
  DISMISSED: 'review dismissed',
  PENDING: 'pending review',
}

// Only a user click can produce a plain-text copy. No permission to read the clipboard.
function copyLink(value: string) {
  let copied = false
  const onCopy = (e: ClipboardEvent) => {
    if (!e.clipboardData) return
    e.preventDefault()
    e.clipboardData.setData('text/plain', value)
    copied = true
  }
  document.addEventListener('copy', onCopy)
  try {
    return document.execCommand('copy') && copied
  } catch {
    return false
  } finally {
    document.removeEventListener('copy', onCopy)
  }
}

const Message = memo(function Message({
  item,
  comment,
  quote,
}: {
  item: Item
  comment: Discussion | ThreadComment
  quote?: (s: string) => void
}) {
  const { session, view, toast, go } = useDesk()
  const ref = useRef<HTMLDivElement>(null)
  const anchor = discussionAnchor(comment)
  const linked = !!anchor && view.anchor === anchor
  const url = anchor ? itemURL(item.repo, item.kind, item.number, anchor) : undefined
  const name = who(comment.user)
  const event = comment.event
  const isActivity = event === 'activity'
  const sample = session.mode === 'demo'
  const stamp = comment.time && <Time value={comment.time} />
  const jump = () =>
    go({
      ...view,
      screen: 'item',
      anchor,
      file: undefined,
      since: undefined,
      resume: undefined,
      earlier: undefined,
      later: undefined,
    })
  function cite() {
    const selection = window.getSelection()
    const body = ref.current?.querySelector('.prose')
    const selected =
      selection && body?.contains(selection.anchorNode) && body.contains(selection.focusNode)
        ? selection.toString().trim()
        : ''
    quote?.(selected || comment.body)
  }
  return (
    <article
      id={anchor}
      tabIndex={anchor ? -1 : undefined}
      data-return={anchor ? 'comment-' + anchor : undefined}
      className={'message' + (linked ? ' linked' : '') + (isActivity ? ' activity' : '')}
      ref={ref}
      aria-label={name + (isActivity ? ' activity' : ' comment')}
    >
      <Avatar person={comment.user} />
      <div className="grow">
        <div className="message-meta">
          <strong>{name}</strong>
          {linked && (
            <button
              className="link message-context"
              title={item.title}
              onClick={() => {
                const heading = document.querySelector<HTMLElement>('.item-heading h1')
                if (heading) {
                  heading.tabIndex = -1
                  heading.focus({ preventScroll: true })
                  heading.scrollIntoView({ block: 'start' })
                }
              }}
            >
              {item.pull ? 'PR' : 'Issue'} #{item.number}
            </button>
          )}
          {isActivity ? (
            <span>{comment.body}</span>
          ) : (
            event && (
              <span className="review-state" data-state={event}>
                {Object.hasOwn(labels, event) ? labels[event] : 'reviewed'}
              </span>
            )
          )}
          {stamp && url ? (
            <a
              className="link subtle message-time"
              href={url}
              onClick={(e) => {
                e.preventDefault()
                jump()
              }}
              title="Show this comment in Forkwing"
            >
              {stamp}
            </a>
          ) : (
            stamp
          )}
          {comment.revision &&
            (!sample && /^[a-f0-9]{40,64}$/i.test(comment.revision) ? (
              <button
                className="link subtle revision"
                title={comment.revision}
                data-return={'version-' + anchor}
                onClick={() => go({ page: view.page, screen: 'commit', sha: comment.revision })}
              >
                Version {comment.revision.slice(0, 7)}
              </button>
            ) : (
              <small title={comment.revision}>Version {comment.revision.slice(0, 7)}</small>
            ))}
          {!isActivity && (
            <span className="message-actions">
              {quote && !!comment.body && (
                <IconButton icon={MessageSquareQuote} label={'Quote reply to ' + name} onClick={cite} />
              )}
              {url && !sample && (
                <>
                  <IconButton
                    icon={Link2}
                    label={'Copy link to comment by ' + name}
                    onClick={() =>
                      toast(copyLink(url) ? 'Comment link copied.' : 'Copy the link from the timestamp.')
                    }
                  />
                  <External url={url} className="message-source">
                    <span className="sr-only">Open {name}’s comment on GitHub</span>
                  </External>
                </>
              )}
            </span>
          )}
        </div>
        {!isActivity && !!comment.body && <Prose text={comment.body} />}
      </div>
    </article>
  )
})

export function Thread({ thread, item, editor }: { thread: ThreadComment } & ReviewProps) {
  const change = item.pull!
  const { threadReplies } = editor.value!.draft
  const body = threadReplies[thread.id] || ''
  const { resume } = useDesk().view
  const [reply, open] = useState(!!body || (typeof resume === 'object' && resume.thread === thread.id))
  return (
    <div className="thread">
      <strong>
        {thread.path} · {thread.line ? 'Line ' + thread.line : 'Outdated line'}
      </strong>
      <Message item={item} comment={thread} />
      {change.threads
        .filter((t) => t.parent === thread.id)
        .map((t) => (
          <Message item={item} key={t.id} comment={t} />
        ))}
      <button className="link" aria-expanded={reply} onClick={() => open(!reply)}>
        {reply ? 'Hide reply' : 'Reply to thread'}
      </button>
      {reply && (
        <div className="stack">
          <textarea
            rows={3}
            value={body}
            aria-label="Thread reply"
            data-return={'resume-' + thread.id}
            maxLength={65536}
            onChange={(e) =>
              editor.entry.patch({ threadReplies: { ...threadReplies, [thread.id]: e.target.value } })
            }
          />
          <Submit
            editor={editor}
            item={item}
            action={{ kind: 'thread', parent: thread.id, number: item.number, head: change.head, body }}
            invalid={
              !body.trim() ? 'Write a reply. This will publish separately from the review.' : undefined
            }
          />
        </div>
      )}
    </div>
  )
}

function isLineComment(comment: Discussion): comment is ThreadComment {
  return 'path' in comment
}

// Keep one mounted article as the target moves between a page and an exact lookup.
function LinkedComment({
  item,
  anchor,
  listed,
  quote,
}: {
  item: Item
  anchor: string
  listed?: Discussion
  quote: (s: string) => void
}) {
  const { scope, session, refreshing } = useDesk()
  const sample = session.mode === 'demo'
  const query = useRead(
    'linked',
    { ...scope, kind: item.kind, number: item.number, anchor },
    !sample && !refreshing && !listed,
  )
  // A cached exact lookup can predate the page we just displayed. Wait for a fresh result.
  const waiting = !sample && (refreshing || query.isPending || query.isFetching)
  const temporary = !listed && temporaryFailure(query.error)
  // Never restore a copy after the endpoint confirms deletion or loss of access.
  const [previous, remember] = useState<Discussion | ThreadComment | null>(null)
  const match = listed ?? (waiting || temporary ? previous : query.error ? null : (query.data ?? null))
  useEffect(() => remember(match), [match])
  if (!match && waiting) return <Loading>Finding the linked comment…</Loading>
  if (match)
    return (
      <>
        {isLineComment(match) && (
          <strong>
            {match.path}
            {match.line ? ' · Line ' + match.line : ''}
          </strong>
        )}
        <Message item={item} comment={match} quote={isLineComment(match) ? undefined : quote} />
        {temporary && <Hint>Showing the last copy of this comment. Refresh to try again.</Hint>}
        {!listed && !temporary && !waiting && (
          <p className="muted">This comment falls outside the loaded discussion.</p>
        )}
      </>
    )
  return (
    <div className="link-missing" tabIndex={-1} data-return={'comment-' + anchor}>
      <Hint>
        {temporary
          ? 'GitHub could not load this comment. Refresh to try again.'
          : 'Could not find this comment in the discussion. It may have been deleted or require different access.'}
      </Hint>
      {!sample && (
        <External url={itemURL(item.repo, item.kind, item.number, anchor)}>
          Check the exact link on GitHub
        </External>
      )}
    </div>
  )
}

export function Conversation({ item, editor }: ReviewProps) {
  const { view, set, go, toast } = useDesk()
  const anchor = view.anchor
  const entries = useMemo(
    () =>
      [...item.conversation, ...(item.pull?.reviews ?? [])].sort((a, b) => a.time.localeCompare(b.time)),
    [item],
  )
  const index = anchor ? entries.findIndex((c) => discussionAnchor(c) === anchor) : -1
  const selected = anchor && item.pull?.threads.find((t) => discussionAnchor(t) === anchor)
  const parent =
    selected && (selected.parent ? item.pull?.threads.find((t) => t.id === selected.parent) : selected)
  const pivot = index === -1 ? entries.length - 30 : Math.min(entries.length - 30, index - 10)
  const start = Math.max(0, pivot)
  const first = Math.max(0, start - (view.earlier ?? 0))
  const last = Math.min(entries.length, start + 30 + (view.later ?? 0))
  const visible: (Discussion | undefined)[] = entries.slice(first, last)
  if (anchor && index === -1 && !selected) visible.unshift(undefined)
  function quote(text: string) {
    const { draft } = editor.value!
    const current = item.pull ? draft.reply : draft.body
    const next =
      (current ? current + '\n\n' : '') +
      text
        .trim()
        .split('\n')
        .map((s) => '> ' + s)
        .join('\n') +
      '\n\n'
    if (next.length > 65536) {
      toast('Select a shorter passage to quote. Your draft is unchanged.')
      return
    }
    editor.entry.patch(item.pull ? { reply: next } : { body: next })
    if (item.pull) set({ reply: true })
    requestAnimationFrame(() => {
      const body = document.querySelector<HTMLTextAreaElement>('#reply-body')
      if (!body) return
      body.focus({ preventScroll: true })
      body.setSelectionRange(next.length, next.length)
      body.scrollTop = body.scrollHeight
      body.scrollIntoView({ block: 'center' })
    })
  }
  return (
    <section className="conversation">
      <h2>Discussion</h2>
      {item.warning && <Hint>{item.warning}</Hint>}
      {selected && (
        <div className="linked-thread">
          <div className="row">
            <h3>Linked discussion</h3>
            <button
              className="link"
              data-return="linked-file"
              onClick={() => go({ ...view, screen: 'diff', file: selected.path })}
            >
              View file <ArrowRight />
            </button>
          </div>
          {parent ? (
            <Thread thread={parent} item={item} editor={editor} />
          ) : (
            <Message item={item} comment={selected} />
          )}
        </div>
      )}
      {first > 0 && (
        <button
          className="link more-activity"
          onClick={() => set({ earlier: (view.earlier ?? 0) + 30 })}
        >
          Show earlier activity · {first} more
        </button>
      )}
      <div className="discussion-list">
        {visible.map((c) => {
          if (anchor && (!c || discussionAnchor(c) === anchor))
            return <LinkedComment key={anchor} item={item} anchor={anchor} listed={c} quote={quote} />
          return (
            c && (
              <Message item={item} comment={c} quote={quote} key={[c.id, c.event, c.time].join('/')} />
            )
          )
        })}
      </div>
      {last < entries.length && (
        <button className="link more-activity" onClick={() => set({ later: (view.later ?? 0) + 30 })}>
          Show later activity · {entries.length - last} more
        </button>
      )}
      {!entries.length && !item.warning && !anchor && <p>No comments yet.</p>}
    </section>
  )
}
