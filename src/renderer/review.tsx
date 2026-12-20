import { Fragment, useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { Check, ChevronLeft, ChevronRight, FileCode, MessageSquarePlus, Plus } from 'lucide-react'
import type { Anchor, ChangedFile, Inline, Item, Side, ThreadComment, Diff } from '../shared/model'
import { fileKey, parsePatch, validAnchor } from '../shared/diff'
import { type Editor } from './work'
import { Resource, useDesk, useRead } from './navigation'
import { Empty, External, Hint, IconButton, Modal, Segment, who } from './ui'
import { CheckInfo } from './evidence'
import { Thread } from './discussion'
import { lineLabel, SaveState } from './publication'
import './review.css'

type ReviewProps = { item: Item; editor: Editor }
function Notes({
  editor,
  item,
  active,
  attach,
  stop,
}: { active?: number; attach: (n: number) => void; stop: () => void } & ReviewProps) {
  const { lines } = editor.value!.draft
  const [remove, ask] = useState<number>()
  const { toast } = useDesk()
  function copy(i: number) {
    const area = document.querySelector<HTMLTextAreaElement>('[data-line-note="' + i + '"]')
    if (!area) return
    area.select()
    // A copy gesture should never expose clipboard read access to repository content.
    const ok = document.execCommand('copy')
    toast(ok ? 'Comment copied.' : 'Text selected. Use Copy to keep it.')
  }
  const patch = (n: number, update: Partial<Inline>) =>
    editor.entry.patch({ lines: lines.map((l, i) => (i === n ? { ...l, ...update } : l)) })
  if (!lines.length) return null
  return (
    <section className="notes">
      <div className="row">
        <h3>Draft line comments</h3>
        <SaveState editor={editor} lines />
      </div>
      {lines.map((line, i) => (
        <div className="line-note stack tight" key={i}>
          <div className="row">
            <b>{lineLabel(line)}</b>
            <div className="actions">
              <button className="link" disabled={!line.body} onClick={() => copy(i)}>
                Copy text
              </button>
              <button className="link" onClick={() => (active === i ? stop() : attach(i))}>
                {active === i ? 'Cancel reattach' : 'Reattach'}
              </button>
              <button className="link danger" onClick={() => ask(i)}>
                Discard
              </button>
            </div>
          </div>
          {(line.revision !== item.pull?.head ||
            (line.side === 'LEFT' && line.base !== item.pull?.base)) && (
            <Hint>
              This comment belongs to an older revision. Reattach it or keep the text separately.
            </Hint>
          )}
          <div className="line">
            {line.line > 1 && (
              <label>
                Start line{' '}
                <input
                  type="number"
                  aria-label="Start line"
                  min={1}
                  max={line.line}
                  value={line.start ?? line.line}
                  onChange={(e) =>
                    patch(i, { start: Math.min(line.line, Math.max(1, e.target.valueAsNumber || 1)) })
                  }
                />
              </label>
            )}
            {line.side === 'RIGHT' && (
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={line.suggestion}
                  onChange={(e) => patch(i, { suggestion: e.target.checked })}
                />
                Suggest replacement code
              </label>
            )}
          </div>
          <textarea
            data-line-note={i}
            data-return={'line-note-' + i}
            rows={3}
            maxLength={65536}
            className={line.suggestion ? 'suggestion' : ''}
            aria-label={'Line comment ' + (i + 1)}
            placeholder={line.suggestion ? 'Replacement lines' : 'Leave a comment on this line'}
            value={line.body}
            onChange={(e) => patch(i, { body: e.target.value })}
          />
        </div>
      ))}
      {remove !== undefined && (
        <Modal title="Discard this line comment?" close={() => ask(undefined)}>
          <p>{lineLabel(lines[remove])}</p>
          <footer>
            <button className="outline" onClick={() => ask(undefined)}>
              Keep editing
            </button>
            <button
              className="danger"
              onClick={() => {
                editor.entry.patch({ lines: lines.filter((_, n) => n !== remove) })
                ask(undefined)
                stop()
              }}
            >
              Discard comment
            </button>
          </footer>
        </Modal>
      )}
    </section>
  )
}

function Patch({
  file,
  item,
  editor,
  add,
  all,
  comparison,
}: {
  file: ChangedFile
  add: (a: Anchor) => void
  all: ChangedFile[]
  comparison: boolean
} & ReviewProps) {
  const diff = useMemo(() => parsePatch(file.patch ?? ''), [file.patch])
  const [limit, more] = useState(350)
  const { lines } = editor.value!.draft
  const threads = item.pull!.threads.filter((t) => t.path === file.path && !t.parent)
  const block = file.partial || !all.some((f) => f.path === file.path && !f.partial)
  const visible = diff.slice(0, limit)
  const position = (t: ThreadComment) =>
    !t.line || !t.side || (comparison && t.side === 'LEFT')
      ? -1
      : visible.findIndex((l) => (t.side === 'LEFT' ? l.old : l.next) === t.line)
  const discussions = new Map<number, ThreadComment[]>()
  for (const thread of threads) {
    const row = position(thread)
    discussions.set(row, [...(discussions.get(row) ?? []), thread])
  }
  const threadViews = (row: number) =>
    discussions.get(row)?.map((t) => <Thread key={t.id} thread={t} item={item} editor={editor} />)
  const [roving, setRoving] = useState('')
  const initial = visible.find((row) => !!row.next || (!!row.old && !comparison))
  const stop = roving || (initial?.next ? 'RIGHT' + initial.next : 'LEFT' + initial?.old)
  function navigate(e: KeyboardEvent<HTMLDivElement>) {
    if (
      !(e.target instanceof HTMLButtonElement) ||
      !e.target.classList.contains('ln') ||
      !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)
    )
      return
    const buttons = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>('button.ln:enabled'))
    const i = buttons.indexOf(e.target)
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1)
    e.preventDefault()
    buttons[next]?.focus()
  }
  function cell(side: Side, n?: number, context = false) {
    if (!n) return <span className="ln" />
    if (side === 'LEFT' && (comparison || context))
      return (
        <span
          className="ln"
          title={
            context ? 'Use the new line number for context' : 'Open All files to comment on old lines'
          }
        >
          {n}
        </span>
      )
    const marked = lines.some(
      (l) => l.path === file.path && l.side === side && l.line === n && l.revision === item.pull?.head,
    )
    const thread = threads.some((t) => t.line === n && t.side === side)
    const label = 'Comment on ' + (side === 'LEFT' ? 'old' : 'new') + ' line ' + n
    const location = { path: file.path, side, line: n }
    return (
      <button
        className={'ln' + (marked || thread ? ' marked' : '')}
        aria-label={label}
        title={label}
        disabled={block}
        tabIndex={stop === side + n ? 0 : -1}
        onFocus={() => setRoving(side + n)}
        onClick={() => add(location)}
      >
        {marked || thread ? <MessageSquarePlus /> : <Plus />}
        {n}
      </button>
    )
  }
  return (
    <>
      {file.partial && (
        <Hint>
          GitHub did not provide a complete text patch. This file may be binary, renamed or too large.{' '}
          <External url={item.url} />
        </Hint>
      )}
      {!!diff.length && (
        <div
          className="patch"
          tabIndex={0}
          role="region"
          aria-label={'Unified diff for ' + file.path}
          onKeyDown={navigate}
        >
          {visible.map((l, i) => (
            <Fragment key={i}>
              <div className={'patch-line ' + l.type}>
                {cell('LEFT', l.old, l.type === 'same')}
                {cell('RIGHT', l.next)}
                <code>{l.text}</code>
              </div>
              {threadViews(i)}
            </Fragment>
          ))}
        </div>
      )}
      {diff.length > limit && (
        <button className="link" onClick={() => more(limit + 350)}>
          Show more lines · {diff.length - limit} remaining
        </button>
      )}
      {threadViews(-1)}
    </>
  )
}

function DiffFiles({ data, all, item, editor }: ReviewProps & { data: Diff; all: Diff }) {
  const { view, set, back, go } = useDesk()
  const [attaching, attach] = useState<number>()
  const [message, setMessage] = useState('')
  const filter = view.fileFilter ?? ''
  const { lines, viewed, head } = editor.value!.draft
  const { files } = data
  const resume = typeof view.resume === 'object' ? view.resume.thread : undefined
  const thread = resume ? item.pull!.threads.find((t) => t.id === resume && !t.parent) : undefined
  const path = view.file ?? thread?.path
  const active = Math.max(
    0,
    files.findIndex((f) => f.path === path),
  )
  const file = files[active]
  const viewedSet = useMemo(() => new Set(viewed), [viewed])
  const seen = file && viewedSet.has(fileKey(file))
  const selected = useMemo(
    () => files.filter((f) => f.path.toLowerCase().includes(filter.toLowerCase())),
    [files, filter],
  )
  const [count, display] = useState(100)
  const visible = Math.max(count, selected.indexOf(file) + 1)
  const revision = item.pull!.head
  function move(i: number) {
    set({ file: files[i].path })
    setMessage('')
  }
  function add(location: Anchor) {
    if (data.since && location.side === 'LEFT') {
      setMessage('Open All files to review the old side of this change.')
      return
    }
    if (!validAnchor(all.files, location)) {
      setMessage('This line is outside the current pull request. Choose a line in All files.')
      return
    }
    const next = [...lines]
    const n = attaching ?? next.length
    if (n >= 100) {
      setMessage('A review can include up to 100 local comments.')
      return
    }
    const original = next[n]
    if (original?.suggestion && location.side === 'LEFT') {
      setMessage('Reattach a suggestion to a new line.')
      return
    }
    next[n] = {
      ...location,
      revision,
      base: item.pull!.base,
      body: original?.body ?? '',
      suggestion: original?.suggestion ?? false,
    }
    editor.entry.patch({ lines: next, head: head ?? revision })
    attach(undefined)
    setMessage('')
    requestAnimationFrame(() =>
      document.querySelector<HTMLTextAreaElement>('[data-line-note="' + n + '"]')?.focus(),
    )
  }
  useEffect(() => {
    if (attaching === undefined) return
    document.querySelector('.diff-layout')?.scrollIntoView({ block: 'start' })
  }, [attaching])
  const detached = lines.filter(
    (l) =>
      l.revision !== revision ||
      (l.side === 'LEFT' && l.base !== item.pull?.base) ||
      !validAnchor(all.files, l),
  )
  const hiddenThreads = item.pull!.threads.filter(
    (t) => !t.parent && !files.some((f) => f.path === t.path),
  )
  return (
    <>
      {data.fallback && <Hint>{data.fallback}</Hint>}
      {data.since && (
        <p className="muted">
          Compare with your last review. Open All files to comment on the original lines.
        </p>
      )}
      {data.warning && (
        <Hint>
          {data.warning} <External url={item.url} />
        </Hint>
      )}
      <div className="row diff-summary">
        <span>
          {data.total} {data.total === 1 ? 'file' : 'files'} ·{' '}
          {files.filter((f) => viewedSet.has(fileKey(f))).length} marked viewed
        </span>
        <code>
          {(data.since || item.pull!.base).slice(0, 7)} → {data.head.slice(0, 7)}
        </code>
      </div>
      {attaching !== undefined && (
        <Hint>
          Select the new line number for this comment.{' '}
          <button className="link" onClick={() => attach(undefined)}>
            Cancel
          </button>
        </Hint>
      )}
      {message && <Hint>{message}</Hint>}
      {file ? (
        <div className="diff-layout">
          <aside className="changed-files" aria-label="Changed files">
            <input
              type="search"
              value={filter}
              data-return="changed-files-filter"
              onChange={(e) => {
                set({ fileFilter: e.target.value })
                display(100)
              }}
              aria-label="Filter changed files"
              placeholder="Find a file"
            />
            {!selected.length && <p>No matching files.</p>}
            {selected.slice(0, visible).map((f) => (
              <button
                key={f.path}
                aria-current={f.path === file.path ? 'true' : undefined}
                onClick={() => {
                  set({ file: f.path })
                  setMessage('')
                }}
              >
                {viewedSet.has(fileKey(f)) ? <Check aria-label="Viewed" /> : <FileCode />}
                <span>{f.path}</span>
              </button>
            ))}
            {selected.length > visible && (
              <button className="link" onClick={() => display(visible + 100)}>
                Show more files · {selected.length - visible} remaining
              </button>
            )}
          </aside>
          <section className="file-patch">
            <div className="row patch-title">
              <strong>{file.path}</strong>
              <div className="actions">
                <IconButton
                  icon={ChevronLeft}
                  label="Previous file"
                  disabled={active === 0}
                  onClick={() => move(active - 1)}
                />
                <IconButton
                  icon={ChevronRight}
                  label="Next file"
                  disabled={active === files.length - 1}
                  onClick={() => move(active + 1)}
                />
              </div>
            </div>
            {file.from && <p>Renamed from {file.from}</p>}
            <div className="row patch-info">
              <div className="meta">
                <span>{file.status}</span>
                <span className="passed">+{file.additions}</span>
                <span className="failed">−{file.deletions}</span>
              </div>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={seen}
                  disabled={!file.sha}
                  onChange={() =>
                    editor.entry.patch({
                      viewed: seen
                        ? viewed.filter((k) => k !== fileKey(file))
                        : [...viewed, fileKey(file)],
                    })
                  }
                />
                Viewed
              </label>
            </div>
            <Patch
              file={file}
              key={file.path + data.head + (data.since || '')}
              editor={editor}
              item={item}
              all={all.files}
              add={add}
              comparison={!!data.since}
            />
          </section>
        </div>
      ) : (
        <Empty title="No files in this comparison" />
      )}
      {!!hiddenThreads.length && (
        <details
          className="outside"
          open={hiddenThreads.some((t) => t.id === resume || t.path === view.file) || undefined}
        >
          <summary>Other line discussions ({hiddenThreads.length})</summary>
          {hiddenThreads.map((t) => (
            <Thread key={t.id} thread={t} item={item} editor={editor} />
          ))}
        </details>
      )}
      {!!detached.length && (
        <Hint>{detached.length} line comments need a new location. Text is still saved here.</Hint>
      )}
      <Notes
        editor={editor}
        item={item}
        active={attaching}
        attach={attach}
        stop={() => attach(undefined)}
      />
      <div className="row review-back">
        <button
          className="primary"
          onClick={
            resume ? () => go({ page: 'PRs', screen: 'item', kind: 'pull', number: item.number }) : back
          }
        >
          Return to review
        </button>
        <small>Line comments are included when you submit the review.</small>
      </div>
    </>
  )
}

export function CodeReview({ item, editor }: ReviewProps) {
  const change = item.pull!
  const { view, set, scope } = useDesk()
  const hasPrevious = !!change.lastReview && change.lastReview !== change.head
  const since = hasPrevious && view.since === change.lastReview ? change.lastReview : undefined
  const input = { ...scope, number: item.number, head: change.head }
  const all = useRead('diff', input)
  const comparison = useRead('diff', { ...input, since }, !!since)
  const query = since ? comparison : all
  const resume = typeof view.resume === 'object' ? view.resume.thread : undefined
  const replies = editor.value!.draft.threadReplies
  return (
    <>
      {resume &&
        Object.hasOwn(replies, resume) &&
        ((query.isError && !query.data) ||
          !change.threads.some((t) => t.id === resume && !t.parent)) && (
          <section className="editor stack">
            <Hint>
              This discussion is no longer available here. Your draft is still private. Copy the text or
              edit it below.
            </Hint>
            <textarea
              data-return={'resume-' + resume}
              aria-label="Saved thread reply"
              rows={4}
              maxLength={65536}
              value={replies[resume]}
              onChange={(e) =>
                editor.entry.patch({ threadReplies: { ...replies, [resume]: e.target.value } })
              }
            />
            <SaveState editor={editor} />
          </section>
        )}
      <div className="code-heading">
        <p>
          {who(item.user)} · {change.from} → {change.into}
        </p>
        <p className="muted">
          Reviewers · {item.requested.map((r) => '@' + r).join(', ') || 'None requested'} ·{' '}
          {change.head.slice(0, 7)}
        </p>
        <CheckInfo head={change.head} details />
        {change.pending && (
          <Hint>You have a pending review on GitHub. Finish it there before submitting another.</Hint>
        )}
        {hasPrevious ? (
          <Segment
            label="Review range"
            values={['All files', 'Since last review']}
            value={since && !comparison.data?.fallback ? 'Since last review' : 'All files'}
            onChange={(v) =>
              set({ file: undefined, since: v === 'Since last review' ? change.lastReview : undefined })
            }
          />
        ) : (
          <span className="muted">
            {change.lastReview
              ? 'Already reviewed this revision. Showing all files.'
              : 'All files · No earlier submitted review found.'}
          </span>
        )}
      </div>
      <Resource query={query} label="Loading changed files…">
        {(data) => (
          <Resource query={all}>
            {(full) => <DiffFiles item={item} editor={editor} data={data} all={full} />}
          </Resource>
        )}
      </Resource>
    </>
  )
}
