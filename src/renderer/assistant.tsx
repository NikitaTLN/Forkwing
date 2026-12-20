import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, FileText, FolderOpen, ShieldCheck, SquareTerminal } from 'lucide-react'
import type { Item } from '../shared/model'
import type { Input } from '../shared/contract'
import { providerNames, type Provider, type TaskContext, type TaskPreview } from '../shared/assistant'
import { useDesk } from './navigation'
import { call } from './api'
import { Modal, Segment, Trouble, Loading, External } from './ui'
import type { Editor } from './work'
import './assistant.css'

type Props = { item: Item; editor: Editor }
export function AgentButton({ item, editor }: Props) {
  const { session } = useDesk()
  const [open, setOpen] = useState(false)
  if (session.mode === 'demo' || item.kind !== 'issue') return null
  return (
    <>
      <button className="link" onClick={() => setOpen(true)}>
        <SquareTerminal />
        Ask a local agent
      </button>
      {open && <TaskDialog editor={editor} item={item} close={() => setOpen(false)} />}
    </>
  )
}
type Action = 'verify' | 'choose' | 'preview' | 'run'
function TaskDialog({ item, editor, close }: Props & { close: () => void }) {
  const { project, scope, toast } = useDesk()
  const [target] = useState(() => ({ ...scope, task: crypto.randomUUID(), number: item.number }))
  const [provider, setProvider] = useState<Provider>('codex')
  const [terms, setTerms] = useState(false)
  const [selected, select] = useState<TaskContext>()
  const [instructions, edit] = useState('')
  const [description, include] = useState(false)
  const [preview, setPreview] = useState<TaskPreview>()
  const [answer, setAnswer] = useState<string>()
  const [error, setError] = useState<unknown>()
  const [action, working] = useState<Action>()
  const [stopping, stop] = useState(false)
  const operation = useRef(0)
  const panel = useRef<HTMLDivElement>(null)
  const name = providerNames[provider]
  const claude = provider === 'claude'
  const running = action === 'run'
  const phase = running ? 'running' : answer ? 'answer' : preview ? 'review' : selected ? 'ask' : 'start'
  const title = running
    ? 'Local task'
    : answer
      ? 'Answer from ' + name
      : preview
        ? 'Review what you’ll send'
        : 'Ask a local agent'
  useEffect(
    () => () => {
      void call('agentStop', target).catch(() => {})
    },
    [target],
  )
  useLayoutEffect(() => {
    const dialog = panel.current?.closest('dialog')
    if (!dialog) return
    dialog.scrollTop = 0
    dialog
      .querySelector<HTMLElement>('[data-first], [role="radio"][aria-checked="true"]')
      ?.focus({ preventScroll: true })
  }, [phase])
  useLayoutEffect(() => {
    if (!error) return
    const alert = panel.current?.querySelector<HTMLElement>('[role="alert"]')
    if (alert) {
      alert.tabIndex = -1
      alert.focus()
      alert.scrollIntoView({ block: 'nearest' })
    }
  }, [error])
  async function perform(kind: Action, fn: (id: number) => Promise<void>) {
    if (action) return
    const id = ++operation.current
    setError(undefined)
    working(kind)
    try {
      await fn(id)
    } catch (e) {
      if (id !== operation.current) return
      if (kind === 'run') setPreview(undefined)
      setError(e)
    } finally {
      if (id === operation.current) working(undefined)
    }
  }
  function verify(custom: boolean) {
    void perform('verify', async () =>
      select(await call('agentStart', { ...target, provider, custom, terms })),
    )
  }
  function choose(pick: Input<'agentContext'>['pick']) {
    void perform('choose', async () => select(await call('agentContext', { ...target, pick })))
  }
  function prepare() {
    void perform('preview', async () =>
      setPreview(await call('agentPreview', { ...target, instructions, description })),
    )
  }
  function run() {
    if (!preview) return
    const ticket = preview.ticket
    void perform('run', async (id) => {
      const reply = await call('agentRun', { ...target, ticket })
      if (id === operation.current) setAnswer(reply)
    })
  }
  async function cancel() {
    operation.current++
    stop(true)
    try {
      await call('agentStop', target)
      setError(new Error('Stopped. Your provider may count a request it already received.'))
    } catch {
      setError(
        new Error('Could not confirm cancellation. Check the client before starting another task.'),
      )
    } finally {
      clearClient()
      stop(false)
      working(undefined)
    }
  }
  function reset() {
    void call('agentStop', target).catch(() => {})
    setError(undefined)
    clearClient()
  }
  function clearClient() {
    select(undefined)
    setPreview(undefined)
    setAnswer(undefined)
    include(false)
    setTerms(false)
  }
  const body = editor.value?.draft.body ?? ''
  const combined = (body ? body + '\n\n' : '') + (answer ?? '')
  const blocked = editor.value?.pending
    ? 'Check the unconfirmed submission before changing your draft.'
    : combined.length > 65536
      ? 'This answer would exceed the reply limit. Select and copy the parts you want.'
      : undefined
  function append() {
    if (!answer || blocked || action) return
    editor.entry.patch({ body: combined })
    close()
    toast('Added to your reply. Nothing was published.')
    requestAnimationFrame(() => {
      const box = document.querySelector<HTMLTextAreaElement>('#reply-body')
      box?.focus()
      box?.setSelectionRange(combined.length, combined.length)
    })
  }
  return (
    <Modal title={title} wide close={close} locked={running}>
      <div className="task-panel stack" ref={panel}>
        <div className="task-destination">
          <p className="muted">
            {project.fullName} #{item.number} · {project.private ? 'Private' : 'Public'}
          </p>
          <h3>{preview?.title ?? item.title}</h3>
        </div>
        {running ? (
          <>
            <Loading>{stopping ? 'Stopping…' : 'Waiting for ' + name + '…'}</Loading>
            <p>
              Keep this computer awake. A task stops after five minutes. Stopping cannot recall a request
              the provider has received.
            </p>
            <button data-first disabled={stopping} className="outline" onClick={cancel}>
              Stop task
            </button>
          </>
        ) : answer ? (
          <>
            <pre data-first role="region" aria-label="Agent answer" tabIndex={0} className="task-answer">
              {answer}
            </pre>
            <p>
              Check this answer before using it. Adding it to a local draft keeps your existing text.
              You can edit and preview the reply before sharing it.
            </p>
            {blocked && <p className="muted">{blocked}</p>}
          </>
        ) : preview ? (
          <>
            <p>
              Forkwing will pass the following text to{' '}
              <strong>
                {name} {preview.version}
              </strong>
              . The client uses its own sign-in and may add provider or organization instructions.
            </p>
            <pre
              data-first
              role="region"
              tabIndex={0}
              aria-label="Exact task text"
              dir="ltr"
              className="task-prompt source-text"
            >
              {preview.prompt}
            </pre>
            <p className="small">
              Only send content you have permission to share with your provider. This may count toward
              your plan or incur charges.
            </p>
          </>
        ) : selected ? (
          <>
            <div className="row">
              <span className="line">
                <ShieldCheck className="accent" />
                <strong>
                  {name} {selected.version}
                </strong>
              </span>
              <button disabled={!!action} className="link" onClick={reset}>
                Change client
              </button>
            </div>
            <label className="stack tight">
              What do you want to ask?
              <textarea
                data-first
                rows={3}
                maxLength={4000}
                disabled={!!action}
                value={instructions}
                onChange={(e) => edit(e.target.value)}
                placeholder="For example, what steps would reproduce this issue?"
              />
            </label>
            <div className="stack tight task-context">
              <strong>Context</strong>
              <p>
                Includes the repository name, issue number and title. Your draft and discussion stay
                here.
              </p>
              {item.body && (
                <label className="task-check">
                  <input
                    type="checkbox"
                    checked={description}
                    disabled={!!action}
                    onChange={(e) => include(e.target.checked)}
                  />
                  Include the issue description
                </label>
              )}
              {!selected.checkout ? (
                <button className="link" disabled={!!action} onClick={() => choose('checkout')}>
                  <FolderOpen />
                  Choose a checkout to attach one file
                </button>
              ) : (
                <>
                  <div className="row">
                    <span className="line">
                      <FolderOpen />
                      {selected.checkout}
                    </span>
                    <button className="link" disabled={!!action} onClick={() => choose('reset')}>
                      Remove checkout
                    </button>
                  </div>
                  {selected.file ? (
                    <div className="row">
                      <span className="line">
                        <FileText />
                        {selected.file}
                      </span>
                      <button className="link" disabled={!!action} onClick={() => choose('remove')}>
                        Remove file
                      </button>
                    </div>
                  ) : (
                    <button className="link" disabled={!!action} onClick={() => choose('source')}>
                      Choose one source file · up to 32 KB
                    </button>
                  )}
                </>
              )}
            </div>
            <p className="muted">
              The client runs in a temporary folder. Forkwing gives it only the text you preview. It
              cannot publish a reply through Forkwing.
            </p>
          </>
        ) : (
          <>
            <div className="row">
              <strong>Installed client</strong>
              <Segment
                label="Installed client"
                values={['codex', 'claude'] as const}
                value={provider}
                disabled={() => !!action}
                onChange={(v) => {
                  setProvider(v)
                  setTerms(false)
                  setError(undefined)
                }}
                render={(v) => providerNames[v]}
              />
            </div>
            <p>
              Check the official {name} CLI on this computer. Forkwing looks in common installation
              folders and on PATH, then verifies the publisher and version. This check sends no prompt.
            </p>
            <p className="small">
              Use {name} {claude ? '2.1.353 or newer 2.x' : '0.179.0 or newer 0.x'}. Sign in outside
              Forkwing with <code>{claude ? 'claude auth login' : 'codex login'}</code>.{' '}
              <External
                url={
                  claude
                    ? 'https://code.claude.com/docs/en/setup'
                    : 'https://developers.openai.com/codex/cli/'
                }
              >
                Installation guide
              </External>
            </p>
            {claude && (
              <div className="stack tight">
                <External url="https://code.claude.com/docs/en/legal-and-compliance">
                  Anthropic’s conditions for using Claude Code in products
                </External>
                <label className="task-check">
                  <input
                    type="checkbox"
                    disabled={!!action}
                    checked={terms}
                    onChange={(e) => setTerms(e.target.checked)}
                  />
                  My use is covered by Anthropic’s Commercial Terms or an agreement with Anthropic.
                </label>
              </div>
            )}
          </>
        )}
        {action && !running && (
          <Loading>
            {action === 'verify'
              ? 'Looking for a signed client and checking its version…'
              : action === 'choose'
                ? 'Checking the selection…'
                : 'Checking the current issue…'}
          </Loading>
        )}
        <Trouble error={error} />
      </div>
      {!running && (
        <footer>
          {answer ? (
            <>
              <button className="outline" onClick={close}>
                Close answer
              </button>
              <button className="primary" disabled={!!blocked} onClick={append}>
                Append to local draft
              </button>
            </>
          ) : preview ? (
            <>
              <button className="outline" onClick={() => setPreview(undefined)}>
                Edit task
              </button>
              <button className="primary" onClick={run}>
                Send to {name}
                <ArrowRight />
              </button>
            </>
          ) : selected ? (
            <>
              <button className="outline" onClick={close}>
                Cancel
              </button>
              <button className="primary" disabled={!!action || !instructions.trim()} onClick={prepare}>
                Preview task
                <ArrowRight />
              </button>
            </>
          ) : (
            <>
              <button
                className="link"
                disabled={!!action || (claude && !terms)}
                onClick={() => verify(true)}
              >
                Choose executable…
              </button>
              <button
                className="primary"
                disabled={!!action || (claude && !terms)}
                onClick={() => verify(false)}
              >
                Check {name}
                <ArrowRight />
              </button>
            </>
          )}
        </footer>
      )}
    </Modal>
  )
}
