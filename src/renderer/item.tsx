import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowRight, CodeXml, GitPullRequest, MessageCircle, Settings2 } from 'lucide-react'
import {
  decisions,
  Problem,
  type DraftPlace,
  type Work,
  type Draft,
  type Item,
  type IssueFields,
  type Decision,
} from '../shared/model'
import { sameFields } from '../shared/validation'
import { examples } from '../shared/evidence'
import { useDesk, useRead, Resource, hideCached, toItem } from './navigation'
import { useWork, type Editor } from './work'
import { Avatar, Back, External, Hint, Time, Segment, Trouble, who, Loading } from './ui'
import { itemURL } from '../shared/links'
import { lineBody } from '../shared/diff'
import { Evidence, Prose, CheckInfo } from './evidence'
import { Recovery, Submit, WorkBoundary, lineLabel } from './publication'
import { CodeReview } from './review'
import { AgentButton } from './assistant'
import { Conversation } from './discussion'
import './item.css'

function OptionList({
  title,
  options,
  values,
  change,
}: {
  title: string
  options: string[]
  values: string[]
  change: (values: string[]) => void
}) {
  const [query, filter] = useState('')
  const visible = [...new Set([...values, ...options])].filter((v) =>
    v.toLowerCase().includes(query.toLowerCase()),
  )
  return (
    <details className="option-list">
      <summary>
        <b>{title}</b>
        <span>{values.length ? values.join(', ') : 'None'}</span>
      </summary>
      {options.length > 10 && (
        <input
          type="search"
          aria-label={'Search ' + title}
          value={query}
          onChange={(e) => filter(e.target.value)}
          placeholder="Filter options"
        />
      )}
      <div>
        {visible.map((s) => (
          <label key={s}>
            <input
              type="checkbox"
              checked={values.includes(s)}
              onChange={(e) => change(e.target.checked ? [...values, s] : values.filter((v) => v !== s))}
            />
            {s}
          </label>
        ))}
        {!visible.length && <small>No matching options</small>}
      </div>
    </details>
  )
}
function Organize({
  data,
  patch,
}: {
  data: Pick<Draft, 'assignees' | 'labels'>
  patch: (d: Partial<Pick<Draft, 'labels' | 'assignees'>>) => void
}) {
  const { scope } = useDesk()
  const query = useRead('choices', scope)
  return (
    <Resource query={query}>
      {(choices) => (
        <div className="metadata-fields">
          {choices.warning && <Hint>{choices.warning}</Hint>}
          <OptionList
            title="Labels"
            options={choices.labels}
            values={data.labels}
            change={(labels) => patch({ labels })}
          />
          <OptionList
            title="Assignees"
            options={choices.assignees}
            values={data.assignees}
            change={(assignees) => patch({ assignees })}
          />
        </div>
      )}
    </Resource>
  )
}
function Metadata({ item, editor }: { item: Item; editor: Editor }) {
  const { project } = useDesk()
  const stored = editor.value?.draft.triage
  const [show, setShow] = useState(!!stored)
  const before: IssueFields = {
    labels: item.labels,
    assignees: item.assignees,
    state: item.state === 'closed' ? 'closed' : 'open',
  }
  const data = stored ?? { ...before, updated: item.updated }
  const patch = (update: Partial<typeof data>) => editor.entry.patch({ triage: { ...data, ...update } })
  const dirty = !sameFields(before, data)
  const conflict = !!stored && stored.updated !== item.updated
  const canEdit = project.triage && !project.archived
  return (
    <section className="issue-settings">
      <div className="row">
        <dl className="facts">
          <dt>Labels</dt>
          <dd>{item.labels.join(', ') || 'None'}</dd>
          <dt>Assigned to</dt>
          <dd>{item.assignees.map((u) => '@' + u).join(', ') || 'Nobody'}</dd>
        </dl>
        {canEdit && (
          <button
            className="outline"
            data-return="resume-triage"
            aria-expanded={show}
            onClick={() => setShow(!show)}
          >
            <Settings2 />
            Organize
          </button>
        )}
      </div>
      {!canEdit && (
        <small>
          Editing labels, assignees and state requires triage access to an active repository.
        </small>
      )}
      {show && canEdit && (
        <div className="stack">
          <Organize data={data} patch={patch} />
          <div className="line">
            <strong>Issue state</strong>
            <Segment
              label="Issue state"
              values={['open', 'closed']}
              value={data.state}
              onChange={(state) => patch({ state })}
              render={(v) => (v === 'open' ? 'Open' : 'Closed')}
            />
          </div>
          {conflict && (
            <div className="recovery">
              <p>This issue changed. Compare the current details above with your edits.</p>
              <button className="outline" onClick={() => patch({ updated: item.updated })}>
                Use my edits on this version
              </button>
            </div>
          )}
          {stored && (
            <button className="link" onClick={() => editor.entry.patch({ triage: undefined })}>
              Reset proposed changes
            </button>
          )}
          <Submit
            editor={editor}
            item={item}
            action={{
              kind: 'triage',
              number: item.number,
              before,
              after: { state: data.state, labels: data.labels, assignees: data.assignees },
              updated: data.updated,
            }}
            invalid={
              conflict
                ? 'Resolve the newer version first.'
                : dirty
                  ? undefined
                  : 'Choose what to change.'
            }
          />
        </div>
      )}
    </section>
  )
}

function Reply({ editor, item }: { editor: Editor; item: Item }) {
  const draft = editor.value!.draft
  const pull = !!item.pull
  const text = pull ? draft.reply : draft.body
  return (
    <div className="editor stack">
      <div className="row">
        <label htmlFor="reply-body">Reply to the discussion</label>
        <AgentButton item={item} editor={editor} />
      </div>
      <textarea
        id="reply-body"
        data-return="resume-reply"
        rows={4}
        maxLength={65536}
        placeholder="Write a reply in Markdown"
        value={text}
        onChange={(e) => editor.entry.patch(pull ? { reply: e.target.value } : { body: e.target.value })}
      />
      <Submit
        editor={editor}
        item={item}
        action={{ kind: 'reply', target: item.kind, number: item.number, body: text }}
        invalid={text.trim() ? undefined : 'Write a reply to preview it.'}
      />
    </div>
  )
}
function noExample(item: Item) {
  return !item.example && !examples(item.body).length
}
function Review({ item, editor }: { item: Item; editor: Editor }) {
  const { session, view, set, go } = useDesk()
  const change = item.pull!
  const { draft } = editor.value!
  const area = useRef<HTMLTextAreaElement>(null)
  const stale = !!draft.head && draft.head !== change.head
  const mine = session.who.id === item.user.id
  const canDecide = !mine && !item.draft
  const invalid = stale
    ? 'Review the new version first.'
    : !canDecide && draft.decision !== 'COMMENT'
      ? 'Choose Comment to submit feedback.'
      : draft.lines.some(
            (l) =>
              l.revision !== change.head ||
              (l.side === 'LEFT' && l.base !== change.base) ||
              !l.body.trim(),
          )
        ? 'Resolve unfinished or outdated line comments in View code.'
        : draft.decision === 'REQUEST_CHANGES' && !draft.body.trim()
          ? 'Explain what needs to change.'
          : draft.decision === 'COMMENT' && !draft.body.trim() && !draft.lines.length
            ? 'Write a comment or choose a decision.'
            : undefined
  const patch = (changeSet: Partial<Draft>) =>
    editor.entry.patch({ head: draft.head ?? change.head, ...changeSet })
  function ask() {
    if (!draft.body) patch({ body: 'Could you show an example so I can check the result?' })
    area.current?.focus()
  }
  return (
    <section className="respond">
      <div className="row respond-title">
        <h2>Respond</h2>
        <div className="response-mode" role="group" aria-label="Response type">
          <button
            type="button"
            title="Reply without reviewing"
            aria-label="Reply without reviewing"
            aria-pressed={!!view.reply}
            onClick={() => set({ reply: true })}
          >
            <MessageCircle />
            Reply
          </button>
          <button
            type="button"
            title="Leave a review"
            aria-label="Leave a review"
            aria-pressed={!view.reply}
            onClick={() => set({ reply: false })}
          >
            <GitPullRequest />
            Review
          </button>
        </div>
      </div>
      {view.reply ? (
        <Reply item={item} editor={editor} />
      ) : (
        <div className="editor stack">
          <div className="row decision-row">
            <Segment
              label="Review decision"
              values={Object.keys(decisions) as Decision[]}
              value={draft.decision}
              onChange={(decision) => patch({ decision })}
              disabled={(v) => !canDecide && v !== 'COMMENT'}
              render={(v) => decisions[v]}
            />
            {noExample(item) && (
              <button className="link" onClick={ask}>
                Ask for an example
              </button>
            )}
          </div>
          {!canDecide && (
            <small>
              {mine
                ? 'You can comment on your own change.'
                : 'Only comments are available on draft pull requests.'}
            </small>
          )}
          {stale && (
            <div className="recovery">
              <p>
                Your review started on {draft.head!.slice(0, 7)}. The latest version is{' '}
                {change.head.slice(0, 7)}. Check it before continuing.
              </p>
              <button
                className="outline"
                onClick={() => patch({ head: change.head, decision: 'COMMENT' })}
              >
                Keep text and review the new version
              </button>
            </div>
          )}
          {!!draft.lines.length && (
            <div className="draft-lines">
              <button className="link" onClick={() => go({ ...view, screen: 'diff' })}>
                Review {draft.lines.length} line {draft.lines.length === 1 ? 'comment' : 'comments'}
              </button>
              {draft.lines.map((l, i) => (
                <small key={i}>{lineLabel(l)}</small>
              ))}
            </div>
          )}
          <textarea
            ref={area}
            data-return="resume-review"
            aria-label="Review comment"
            rows={4}
            maxLength={65536}
            placeholder={
              draft.decision === 'APPROVE'
                ? 'Optional note for the author'
                : draft.decision === 'REQUEST_CHANGES'
                  ? 'Describe what needs to change'
                  : 'Ask a question or leave feedback in Markdown'
            }
            value={draft.body}
            onChange={(e) => patch({ body: e.target.value })}
          />
          <Submit
            editor={editor}
            item={item}
            invalid={invalid}
            action={{
              kind: 'review',
              number: item.number,
              head: change.head,
              lines: draft.lines,
              body: draft.body,
              decision: draft.decision,
            }}
          />
        </div>
      )}
    </section>
  )
}
function ChangeDetail({ item, editor }: { item: Item; editor: Editor }) {
  const { view, go, session } = useDesk()
  const change = item.pull!
  const requested = item.requested.includes(session.who.login)
  return (
    <>
      <div className="line item-meta">
        <Avatar person={item.user} />
        <strong>{who(item.user)}</strong>
        <span>opened this change</span>
        <Time value={item.created} />
        {requested && <span className="accent">Review requested</span>}
      </div>
      <div className={'change-evidence' + (noExample(item) ? ' plain' : '')}>
        <div className="explanation">
          {item.body ? <Prose text={item.body} /> : <p>The author hasn’t added a description.</p>}
          {noExample(item) && (
            <p className="muted">No image example was supplied. You can ask for one in your review.</p>
          )}
        </div>
        <Evidence item={item} />
      </div>
      <div className="revision-row">
        <CheckInfo head={change.head} details />
        <button className="outline" data-return="code" onClick={() => go({ ...view, screen: 'diff' })}>
          <CodeXml />
          View code <span>{change.changed}</span>
        </button>
      </div>
      {change.coverage && <Hint>{change.coverage}</Hint>}
      {change.pending && (
        <Hint>You have a pending review on GitHub. It is separate from this local draft.</Hint>
      )}
      {!!change.threads.length && (
        <button
          className="link thread-link"
          data-return="threads"
          onClick={() => go({ ...view, screen: 'diff', file: change.threads[0].path })}
        >
          <MessageCircle />
          Line discussions · {change.threads.length}
          <ArrowRight />
        </button>
      )}
      <Conversation item={item} editor={editor} />
      <Review item={item} editor={editor} />
    </>
  )
}
function LocalDraft({ work, place }: { work: Work; place: DraftPlace }) {
  const { view, project } = useDesk()
  const { draft, pending } = work
  const type = typeof place === 'object' ? place.thread : place
  const text = (label: string, value: string) => (
    <label className="stack tight">
      {label}
      <textarea readOnly value={value} rows={Math.min(16, Math.max(3, value.split('\n').length + 2))} />
    </label>
  )
  return (
    <article className="item stack">
      <h1 data-return={'resume-' + type} tabIndex={-1}>
        Local draft · {project.fullName} #{view.number}
      </h1>
      <p>
        You can copy this draft. Retry the GitHub request to verify the destination before editing or
        publishing.
      </p>
      {pending && (
        <Hint>
          There is an unconfirmed submission for this item. Check GitHub before sending it again.
        </Hint>
      )}
      {place === 'reply' &&
        text('Local discussion reply', view.kind === 'pull' ? draft.reply : draft.body)}
      {typeof place === 'object' &&
        text('Local reply to comment #' + type, draft.threadReplies[type] ?? '')}
      {place === 'review' && (
        <>
          <strong>{decisions[draft.decision]}</strong>
          {draft.head && <code>{draft.head}</code>}
          {text('Local review', draft.body)}
          {draft.lines.map((line, i) => (
            <div key={i}>{text(lineLabel(line), lineBody(line))}</div>
          ))}
        </>
      )}
      {place === 'triage' &&
        draft.triage &&
        text(
          'Local issue changes',
          [
            'State · ' + draft.triage.state,
            'Labels · ' + (draft.triage.labels.join(', ') || 'None'),
            'Assignees · ' + (draft.triage.assignees.join(', ') || 'None'),
          ].join('\n'),
        )}
    </article>
  )
}
// GitHub uses one number space for issues and PRs. Resolve a shorthand or
// /issues/N link before opening an editor so it can never bind to the wrong draft.
function ResolveReference() {
  const { view, scope, set, back, project, session } = useDesk()
  const query = useRead('list', { ...scope, page: 1, q: '#' + view.number, state: 'all' })
  const entry = !hideCached(query.error) && query.data?.items.find((i) => i.number === view.number)
  useLayoutEffect(() => {
    if (entry) set({ ...toItem(entry), resolve: false })
  }, [entry, set])
  return (
    <>
      <Back go={back} />
      <Resource query={query} label="Finding the discussion…">
        {() =>
          entry ? (
            <Loading>Opening discussion…</Loading>
          ) : (
            <Hint>This discussion is unavailable in {project.fullName} on this account.</Hint>
          )
        }
      </Resource>
      {!entry && !query.isPending && session.mode !== 'demo' && (
        <External url={itemURL(project.fullName, 'issue', view.number!, view.anchor)} />
      )}
    </>
  )
}
export function ItemPage() {
  const { view } = useDesk()
  return view.resolve ? <ResolveReference /> : <ResolvedDiscussion />
}
function ResolvedDiscussion() {
  const { view, scope, back } = useDesk()
  const target = { ...scope, kind: view.kind!, number: view.number! }
  const detail = useRead('item', target)
  const editor = useWork(target)
  const code = view.screen === 'diff'
  const local = view.resume
  if (
    local &&
    detail.isError &&
    (!detail.data || hideCached(detail.error)) &&
    !(detail.error instanceof Problem && ['expired', 'revoked', 'cancelled'].includes(detail.error.code))
  )
    return (
      <>
        <Back go={back} label="Back to drafts" />
        <Trouble error={detail.error} retry={detail.refetch} />
        <WorkBoundary editor={editor}>
          {(_draft, _patch, work) => <LocalDraft work={work} place={local} />}
        </WorkBoundary>
      </>
    )
  return (
    <>
      <Back
        go={back}
        label={code ? (typeof view.resume === 'object' ? 'Back to drafts' : 'Back to change') : 'Back'}
      />
      <Resource query={detail} label="Opening discussion…">
        {(item) => (
          <WorkBoundary editor={editor}>
            {() => (
              <article className="item">
                <header className="item-heading">
                  <div className="row">
                    <span>
                      {item.kind === 'pull' ? 'Pull request' : 'Issue'} #{item.number} ·{' '}
                      {item.draft ? 'Draft' : item.state}
                    </span>
                    <External url={item.url} />
                  </div>
                  <h1>{item.title}</h1>
                </header>
                <Recovery editor={editor} item={item} />
                {code && item.pull ? (
                  <CodeReview item={item} editor={editor} />
                ) : item.pull ? (
                  <ChangeDetail item={item} editor={editor} />
                ) : (
                  <>
                    <div className="line item-meta">
                      <Avatar person={item.user} />
                      <strong>{who(item.user)}</strong> opened this issue <Time value={item.created} />
                    </div>
                    {item.body ? <Prose text={item.body} /> : <p>No description provided.</p>}
                    <Metadata item={item} editor={editor} />
                    <Conversation item={item} editor={editor} />
                    <Reply editor={editor} item={item} />
                  </>
                )}
              </article>
            )}
          </WorkBoundary>
        )}
      </Resource>
    </>
  )
}

export function NewIssue() {
  const { scope, project, back } = useDesk()
  const editor = useWork({ ...scope, kind: 'new', number: 0 })
  return (
    <>
      <Back go={back} />
      <h1>New issue</h1>
      <p className="lede">Report a problem in {project.fullName}.</p>
      <WorkBoundary editor={editor}>
        {(draft, patch) => (
          <div className="issue-form stack">
            <Recovery editor={editor} />
            <label>
              Title
              <input
                type="text"
                data-return="resume-new"
                maxLength={256}
                placeholder="What went wrong?"
                value={draft.title}
                onChange={(e) => patch({ title: e.target.value })}
              />
            </label>
            <label>
              Description
              <textarea
                rows={8}
                data-return="new-description"
                maxLength={65536}
                value={draft.body}
                placeholder="What happened, what you expected and how to reproduce it. Markdown is supported."
                onChange={(e) => patch({ body: e.target.value })}
              />
            </label>
            {project.triage ? (
              <Organize data={draft} patch={patch} />
            ) : (
              <small>Labels and assignees require triage access.</small>
            )}
            <Submit
              editor={editor}
              action={{
                kind: 'new',
                title: draft.title.trim(),
                body: draft.body,
                labels: draft.labels,
                assignees: draft.assignees,
              }}
              invalid={!draft.title.trim() ? 'Add a title to preview the issue.' : undefined}
            />
          </div>
        )}
      </WorkBoundary>
    </>
  )
}
