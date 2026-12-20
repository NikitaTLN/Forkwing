import { useState } from 'react'
import { ArrowRight, GitBranch, GitCommitHorizontal, History } from 'lucide-react'
import { activity } from '../shared/activity'
import type { Commit, ChangedFile } from '../shared/model'
import { parsePatch } from '../shared/diff'
import { useDesk, useRead, Pagination, Resource, hideCached } from './navigation'
import { Avatar, Back, Time, date, Empty, Hint, External, Next, who } from './ui'
import { Prose } from './evidence'
import './history.css'

function Activity({ commits, next }: { commits: Commit[]; next: boolean }) {
  const { days, total, peak } = activity(commits)
  const limited = next && total === commits.length
  if (!total) return null
  return (
    <>
      <span className="activity-plot" aria-hidden="true">
        {days.map(({ date: day, count }) => (
          <span
            key={day.getTime()}
            title={date(day.toISOString()) + ' · ' + count + (count === 1 ? ' commit' : ' commits')}
          >
            <span
              className={count ? 'active' : ''}
              style={{ height: count ? Math.round(20 + (80 * count) / peak) + '%' : '3px' }}
            />
          </span>
        ))}
      </span>
      <span className="activity-summary">
        {limited ? 'Latest ' + total + ' commits shown' : total + (total === 1 ? ' commit' : ' commits')}{' '}
        · Last 4 weeks
      </span>
    </>
  )
}

export function BranchActivity() {
  const { scope, project, go } = useDesk()
  const query = useRead('commits', { ...scope, page: 1 })
  const result = hideCached(query.error) ? undefined : query.data
  const latest = result?.items[0]
  return (
    <button
      className="branch-activity"
      data-return="branch-history"
      onClick={() => go({ page: 'Overview', screen: 'history' })}
    >
      <span className="sr-only">Commit history on </span>
      <span className="branch-label">
        <GitBranch />
        <b>{project.defaultBranch}</b>
        {latest?.time && <Time value={latest.time} />}
        <ArrowRight />
      </span>
      {latest ? (
        <>
          <span className="latest-subject" title={latest.subject}>
            {latest.subject}
          </span>
          <Activity commits={result!.items} next={result!.next} />
        </>
      ) : (
        <span className="muted">
          {query.isPending
            ? 'Checking history…'
            : query.isError || result?.warning
              ? 'View history'
              : 'No commits yet'}
        </span>
      )}
    </button>
  )
}

export function HistoryPage() {
  const { scope, project, view, go, back, session } = useDesk()
  const query = useRead('commits', { ...scope, page: view.pageNum ?? 1 })
  return (
    <>
      <Back go={back} />
      <div className="row history-title">
        <h1>Commit history</h1>
        <span className="branch-label">
          <GitBranch />
          {project.defaultBranch}
        </span>
      </div>
      <Resource query={query} label="Loading commits…">
        {(data) => (
          <>
            {data.warning && <Hint>{data.warning}</Hint>}
            {data.items.length === 0 ? (
              <Empty title="No commits on this page" />
            ) : (
              <section className="history-list" aria-label="Commits">
                {data.items.map((row) => (
                  <button
                    key={row.sha}
                    data-open
                    data-return={'commit-' + row.sha}
                    onClick={() =>
                      go({ page: view.page, screen: 'commit', sha: row.sha, fromHistory: true })
                    }
                  >
                    <Avatar person={row.author} />
                    <span className="grow">
                      <span className="row-title">{row.subject}</span>
                      <span className="row-meta">
                        <span>{who(row.author)}</span>
                        {row.time && <Time value={row.time} />}
                      </span>
                    </span>
                    <code>{row.sha.slice(0, 7)}</code>
                    <Next />
                  </button>
                ))}
              </section>
            )}
            <Pagination next={data.next} />
          </>
        )}
      </Resource>
      {session.mode !== 'demo' && (
        <External
          url={
            'https://github.com/' +
            project.fullName +
            '/commits/' +
            encodeURIComponent(project.defaultBranch)
          }
        >
          Branch on GitHub
        </External>
      )}
    </>
  )
}

function Patch({ file, initial }: { file: ChangedFile; initial: boolean }) {
  const [open, expand] = useState(initial)
  const [limit, extend] = useState(300)
  const lines = open && file.patch ? parsePatch(file.patch) : []
  return (
    <details className="commit-file" open={open} onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>
        <span>
          {file.from && file.from + ' → '}
          {file.path}
        </span>
        <span className="commit-totals">
          <span>+{file.additions}</span>
          <span>−{file.deletions}</span>
        </span>
      </summary>
      {open && (
        <>
          {file.partial && (
            <Hint>
              {file.patch
                ? 'GitHub returned a partial patch.'
                : 'No text patch is available for this file.'}
            </Hint>
          )}
          {lines.length > 0 && (
            <pre tabIndex={0} className="commit-patch" aria-label={'Patch for ' + file.path}>
              {lines.slice(0, limit).map((l, i) => (
                <span key={i} className={l.type}>
                  <span aria-hidden="true">{l.old ?? ''}</span>
                  <span aria-hidden="true">{l.next ?? ''}</span>
                  <code>
                    {l.text}
                    {'\n'}
                  </code>
                </span>
              ))}
            </pre>
          )}
          {lines.length > limit && (
            <button className="outline" onClick={() => extend(limit + 300)}>
              Show more lines
            </button>
          )}
        </>
      )}
    </details>
  )
}
export function CommitPage() {
  const { scope, project, view, session, back, go } = useDesk()
  const sha = view.sha!
  const query = useRead('commit', { ...scope, sha })
  return (
    <>
      <Back go={back} />
      <Resource query={query} label="Reading commit…">
        {(row) => (
          <section className="commit-detail">
            <div className="row">
              <span className="branch-label">
                <GitCommitHorizontal />
                <code title={row.sha}>{row.sha.slice(0, 12)}</code>
              </span>
              <button
                className="link"
                data-return="history"
                onClick={() => go({ page: 'Overview', screen: 'history' })}
              >
                <History />
                Default branch history
              </button>
            </div>
            {!view.fromHistory && (
              <Hint>
                Opened from a link. This commit may come from a fork or a different branch. Its presence
                on the default branch has not been verified.
              </Hint>
            )}
            <h1>{row.subject}</h1>
            <div className="by">
              <Avatar person={row.author} />
              {who(row.author)} {row.time && <Time value={row.time} />}
            </div>
            {row.body && <Prose text={row.body} />}
            <div className="row commit-stats">
              <h2>
                {row.files.length} {row.files.length === 1 ? 'file' : 'files'}{' '}
                {row.truncated ? 'shown' : 'changed'}
              </h2>
              {row.additions !== undefined && (
                <span className="commit-totals">
                  <span>+{row.additions}</span>
                  <span>−{row.deletions}</span>
                </span>
              )}
            </div>
            {row.truncated && (
              <Hint>The file list may be incomplete. Check the original commit on GitHub.</Hint>
            )}
            {row.files.map((file, i) => (
              <Patch key={file.path} file={file} initial={i === 0} />
            ))}
            {session.mode !== 'demo' && (
              <External url={'https://github.com/' + project.fullName + '/commit/' + row.sha}>
                Commit on GitHub
              </External>
            )}
          </section>
        )}
      </Resource>
    </>
  )
}
