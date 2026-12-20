import { type ReactNode, useEffect, useState } from 'react'
import { ArrowRight, Check, HardDrive, CircleAlert } from 'lucide-react'
import {
  type Action,
  type Draft,
  type Inline,
  type Item,
  type Project,
  type Receipt,
  type Work,
  decisions,
  destination,
  Problem,
} from '../shared/model'
import { restriction, sameFields } from '../shared/validation'
import { fileKey, lineBody } from '../shared/diff'
import { call } from './api'
import { useDesk, useRead, toItem } from './navigation'
import type { Editor } from './work'
import { Prose } from './evidence'
import { External, Hint, Loading, Modal, Trouble, who } from './ui'

const verbs = {
  reply: 'Publish reply',
  new: 'Create issue',
  thread: 'Publish thread reply',
  triage: 'Update issue',
}
function confirmLabel(action: Action) {
  if (action.kind !== 'review') return verbs[action.kind]
  const phrase =
    action.decision === 'APPROVE'
      ? 'Approve'
      : action.decision === 'REQUEST_CHANGES'
        ? 'Request changes on'
        : 'Comment on'
  return phrase + ' #' + action.number
}
const previews = {
  review: 'Preview review',
  reply: 'Preview reply',
  new: 'Preview issue',
  thread: 'Preview thread reply',
  triage: 'Preview changes',
}
export const lineLabel = (line: Inline) =>
  line.path +
  ' · ' +
  (line.side === 'LEFT' ? 'old ' : 'new ') +
  (line.start && line.start !== line.line ? line.start + '–' : '') +
  line.line
function edited(action: Action | undefined) {
  if (!action) return true
  if (action.kind === 'triage') return !sameFields(action.before, action.after)
  if (action.kind === 'review')
    return !!(action.body || action.lines.length || action.decision !== 'COMMENT')
  if (action.kind === 'new')
    return !!(action.body || action.title || action.labels.length || action.assignees.length)
  return !!action.body
}
export function SaveState({
  editor,
  action,
  readOnly,
  publishing,
  lines,
}: {
  editor: Editor
  action?: Action
  readOnly?: string
  publishing?: boolean
  lines?: boolean
}) {
  const { session } = useDesk()
  const pending = editor.value?.pending
  const saved = edited(action)
  const help = !action
    ? lines && session.mode !== 'demo' && session.mode !== 'public'
      ? 'Included when you publish this review.'
      : 'Saved only on this device.'
    : session.mode === 'demo'
      ? 'Demo only. Nothing goes to GitHub.'
      : readOnly || 'Preview, then confirm publication to GitHub.'
  const state = editor.error
    ? 'Not saved'
    : publishing
      ? 'Waiting for GitHub…'
      : pending
        ? 'Check GitHub before resending.'
        : editor.saving
          ? 'Saving on this device…'
          : saved
            ? 'Saved locally · Not published'
            : undefined
  return (
    <div className="save-state">
      {state && (
        <span className="meta">
          {editor.error || pending ? (
            <CircleAlert />
          ) : editor.saving || publishing ? (
            <HardDrive />
          ) : (
            <Check className="accent" />
          )}
          {state}
        </span>
      )}
      {!pending && !publishing && !editor.error && <small>{help}</small>}
      {editor.error && (
        <Trouble error={editor.error} retry={() => editor.entry.flush().catch(() => {})} />
      )}
    </div>
  )
}
function changes(before: string[], after: string[]) {
  return [before.join(', ') || 'None', '→', after.join(', ') || 'None'].join(' ')
}
function ReviewScope({ item, draft }: { item: Item; draft: Draft }) {
  const { scope } = useDesk()
  const change = item.pull!
  const files = useRead('diff', { ...scope, number: item.number, head: change.head })
  if (files.isPending) return <Loading>Checking file coverage…</Loading>
  if (!files.data) return <Hint>File coverage is unknown. Verify the original before publishing.</Hint>
  const unseen = files.data.files.filter((f) => !draft.viewed.includes(fileKey(f)))
  return (
    <div className="review-scope">
      {unseen.length || files.data.warning ? (
        <details>
          <summary>
            {unseen.length} of {files.data.total} files not marked viewed
            {files.data.warning && ' · Incomplete file details'}
          </summary>
          {files.data.warning && <Hint>{files.data.warning}</Hint>}
          {unseen.map((file) => (
            <code key={file.path}>{file.path}</code>
          ))}
        </details>
      ) : (
        <p>{files.data.total} files reported. No unmarked files in this view.</p>
      )}
    </div>
  )
}
function SubmittedText({ text }: { text: string }) {
  const markup = /<(?:[a-z/!?]|[^\s<>]+>)/i.test(text)
  const visibleSource = text.replace(
    /[\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g,
    (c) => '⟦U+' + c.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase() + '⟧',
  )
  const invisible = text !== visibleSource
  const [source, showSource] = useState(markup || invisible)
  return (
    <>
      {(markup || invisible) && (
        <Hint>
          {invisible
            ? 'Invisible characters are marked with their U+ codes in source view.'
            : 'This text may contain HTML.'}{' '}
          Markdown preview may hide parts of the text. GitHub receives the full source.
        </Hint>
      )}
      <div className="row source-options">
        <button type="button" className="link" onClick={() => showSource(!source)}>
          {source ? 'Show Markdown preview' : invisible ? 'Show annotated source' : 'Show exact source'}
        </button>
      </div>
      {source ? (
        <pre className="source-text" dir="ltr">
          {visibleSource}
        </pre>
      ) : (
        <Prose text={text} external />
      )}
    </>
  )
}
type Preview = { action: Action; ticket?: string; item?: Item; project?: Project; login?: string }
function Summary({ action, draft, item, project: destination, login }: Preview & { draft: Draft }) {
  const { session, project: current } = useDesk()
  const project = destination ?? current
  const audience = project.private
    ? 'People with access to this private repository'
    : 'Anyone on the internet'
  return (
    <div className="summary">
      {session.mode === 'demo' && <Hint>Sample preview. Nothing will be sent to GitHub.</Hint>}
      <dl className="facts">
        <dt>Posting as</dt>
        <dd>
          {login ? '@' + login : who(session.who)}
          {!login && session.who.name && ' · @' + session.who.login}
        </dd>
        <dt>Destination</dt>
        <dd>
          {project.fullName}
          {action.kind === 'new' ? ' · New issue' : ' #' + action.number}
        </dd>
        <dt>{session.mode === 'demo' ? 'Example audience' : 'Visible to'}</dt>
        <dd>{audience}</dd>
        {'head' in action && (
          <>
            <dt>Version</dt>
            <dd>
              <details>
                <summary>
                  Reviewed · <code>{action.head.slice(0, 7)}</code>
                </summary>
                <code>{action.head}</code>
              </details>
            </dd>
          </>
        )}
        {action.kind === 'thread' && (
          <>
            <dt>Thread</dt>
            <dd>Comment #{action.parent}</dd>
          </>
        )}
      </dl>
      {item && <h3>{item.title}</h3>}
      {action.kind === 'new' && (
        <>
          <h3>{action.title}</h3>
          {action.labels.length > 0 && <p>Labels · {action.labels.join(', ')}</p>}
          {action.assignees.length > 0 && <p>Assignees · {action.assignees.join(', ')}</p>}
        </>
      )}
      {action.kind === 'triage' && (
        <dl className="facts">
          <dt>Status</dt>
          <dd>
            {action.before.state} → {action.after.state}
          </dd>
          <dt>Labels</dt>
          <dd>{changes(action.before.labels, action.after.labels)}</dd>
          <dt>Assignees</dt>
          <dd>{changes(action.before.assignees, action.after.assignees)}</dd>
        </dl>
      )}
      {action.kind === 'review' && (
        <>
          <strong>{decisions[action.decision]}</strong>
          <p>
            {action.decision === 'APPROVE'
              ? 'Approval records your decision. It does not merge this change.'
              : action.decision === 'REQUEST_CHANGES'
                ? 'Ask the author to revise this change. This can block merging.'
                : 'A comment leaves the review open.'}
          </p>
          {item?.pull?.pending && <Hint>You have a pending review on GitHub.</Hint>}
        </>
      )}
      {action.kind === 'thread' && (
        <Hint>This reply is sent separately. Your review stays private.</Hint>
      )}
      {'body' in action && !!action.body && (
        <div className="proposed">
          <SubmittedText text={action.body} />
        </div>
      )}
      {action.kind === 'review' && (
        <>
          {action.lines.map((line, i) => (
            <div className="proposed" key={i}>
              <strong>{lineLabel(line)}</strong>
              <SubmittedText text={lineBody(line)} />
            </div>
          ))}
          {item && <ReviewScope item={item} draft={draft} />}
        </>
      )}
    </div>
  )
}
function useConfirmed(editor: Editor) {
  const { refresh, go, set, toast, returnToList, project } = useDesk()
  return (receipt: Receipt, kind: Action['kind']) => {
    editor.entry.replace({ draft: receipt.draft })
    refresh()
    if (kind === 'new') go(toItem({ kind: 'issue', number: receipt.number }))
    if (kind === 'review') returnToList()
    if (kind === 'reply' && receipt.url) {
      const link = destination(receipt.url)
      if (
        link?.repo.toLowerCase() === project.fullName.toLowerCase() &&
        link.number === receipt.number &&
        link.anchor?.startsWith('issuecomment-')
      )
        set({ anchor: link.anchor, earlier: undefined, later: undefined, resume: undefined })
    }
    toast('GitHub confirmed the update to #' + receipt.number + '.')
  }
}
export function Recovery({ editor, item }: { editor: Editor; item?: Item }) {
  const { busy, project } = useDesk()
  const [dialog, open] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<unknown>()
  const pending = editor.value?.pending
  const confirmed = useConfirmed(editor)
  if (!pending) return null
  const target = editor.entry.target
  async function check(dismiss = false) {
    if (!pending || busy.current) return
    busy.current = true
    setLoading(true)
    setError(undefined)
    try {
      await editor.entry.flush()
      if (dismiss)
        editor.entry.replace(await call('clearUncertainty', { ...target, time: pending.time }))
      else {
        const receipt = await call('reconcile', target)
        if (receipt.confirmed) {
          busy.current = false
          confirmed(receipt, pending.action.kind)
        } else setError(new Error(receipt.message))
      }
    } catch (e) {
      setError(e)
    } finally {
      busy.current = false
      setLoading(false)
    }
  }
  return (
    <div className="recovery">
      <h3>Submission unconfirmed</h3>
      <p>
        {confirmLabel(pending.action)} · {new Date(pending.time).toLocaleString()}. Check before trying
        again.
      </p>
      <div className="line">
        <button className="outline" disabled={loading} onClick={() => check()}>
          Check GitHub
        </button>
        <External url={item?.url || 'https://github.com/' + project.fullName + '/issues'} />
        <button className="link" disabled={loading} onClick={() => open(true)}>
          Review unresolved update
        </button>
      </div>
      <Trouble error={error} />
      {loading && (
        <Modal title="Checking publication" locked close={() => {}}>
          <Loading>Verifying the result…</Loading>
        </Modal>
      )}
      {dialog && (
        <Modal title="Check the original first" close={() => open(false)} wide>
          <Summary action={pending.action} item={item} draft={editor.value!.draft} />
          <Hint>
            Only clear the warning after checking GitHub. This keeps your current text and allows a new
            submission, which could create a duplicate.
          </Hint>
          <footer>
            <button className="outline" onClick={() => open(false)}>
              Go back
            </button>
            <button
              className="danger"
              onClick={() => {
                open(false)
                void check(true)
              }}
            >
              I checked, clear warning
            </button>
          </footer>
        </Modal>
      )}
    </div>
  )
}

export function Submit({
  editor,
  action,
  item,
  invalid,
  label,
}: {
  editor: Editor
  action: Action
  item?: Item
  invalid?: string
  label?: string
}) {
  const { scope, project, session, busy, refresh, toast } = useDesk()
  const readOnly = restriction(project, session, action.kind, item)
  const demo = session.mode === 'demo'
  const [opening, setOpening] = useState(false)
  const [preview, setPreview] = useState<Preview>()
  const [publishing, setPublishing] = useState(false)
  const [error, setError] = useState<unknown>()
  const confirmed = useConfirmed(editor)
  const disabled = !!invalid || !!editor.value?.pending || opening
  async function show() {
    if (disabled || opening) return
    toast('')
    setError(undefined)
    setOpening(true)
    try {
      await editor.entry.flush()
      if (demo || readOnly) setPreview({ action, item })
      else {
        const prepared = await call('prepare', { ...scope, action })
        setPreview({ ...prepared, item })
      }
    } catch (e) {
      setError(e)
    } finally {
      setOpening(false)
    }
  }
  async function publish() {
    if (!preview?.ticket || busy.current || demo || readOnly) return
    busy.current = true
    setPublishing(true)
    setError(undefined)
    try {
      const result = await call('publish', { ...scope, ticket: preview.ticket })
      setPreview(undefined)
      busy.current = false
      confirmed(result, preview.action.kind)
    } catch (e) {
      if (e instanceof Problem && e.code === 'uncertain') await editor.entry.load()
      else setError(e)
      setPreview(undefined)
      busy.current = false
      if (e instanceof Problem && ['changed', 'conflict', 'denied'].includes(e.code)) refresh()
    } finally {
      busy.current = false
      setPublishing(false)
    }
  }
  return (
    <div className="submit">
      <div className="row">
        <SaveState editor={editor} action={action} readOnly={readOnly} publishing={publishing} />
        <button type="button" className="primary" disabled={disabled} onClick={show}>
          {label || previews[action.kind]}
          <ArrowRight />
        </button>
      </div>
      {!!invalid && <small>{invalid}</small>}
      <Trouble error={error} />
      {preview && (
        <Modal
          wide
          title={previews[action.kind]}
          close={() => setPreview(undefined)}
          locked={publishing}
        >
          <Summary {...preview} draft={editor.value!.draft} />
          {session.mode === 'cli' && preview.ticket && !readOnly && (
            <Hint>
              Forkwing will ask to use this account’s GitHub CLI token for this submission only. Cancel
              to keep your draft private.
            </Hint>
          )}
          {readOnly && <Hint>{readOnly}</Hint>}
          <footer>
            <button disabled={publishing} className="outline" onClick={() => setPreview(undefined)}>
              Keep editing
            </button>
            {preview.ticket && !readOnly && (
              <button disabled={publishing} className="primary" onClick={publish}>
                {publishing ? 'Verifying and publishing…' : confirmLabel(preview.action)}
              </button>
            )}
          </footer>
        </Modal>
      )}
    </div>
  )
}

export function WorkBoundary({
  editor,
  children,
}: {
  editor: Editor
  children: (draft: Draft, patch: (d: Partial<Draft>) => void, work: Work) => ReactNode
}) {
  useEffect(() => {
    if (editor.value?.pending) document.querySelector('.recovery')?.scrollIntoView({ block: 'nearest' })
  }, [editor.value?.pending?.time])
  if (!editor.value)
    return editor.error ? (
      <Trouble error={editor.error} retry={editor.entry.load} />
    ) : (
      <Loading>Opening local drafts…</Loading>
    )
  return <>{children(editor.value.draft, editor.entry.patch, editor.value)}</>
}
