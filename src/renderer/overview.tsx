import { useEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  BookOpen,
  CircleDot,
  GitPullRequest,
  LockKeyhole,
  MessageSquare,
  Tag,
} from 'lucide-react'
import { BranchActivity } from './history'
import { placeKey, type Reason, type Row, type Item, type Kind } from '../shared/model'
import { examples } from '../shared/evidence'
import { ProjectLogo } from './projects'
import { useDesk, useRead, Resource, Pagination } from './navigation'
import { Avatar, Back, Empty, External, Hint, Next, Segment, Time, who, State } from './ui'
import { Evidence, CheckInfo } from './evidence'
import { flush } from './work'
import { useQuery } from '@tanstack/react-query'
import { call } from './api'
import { Readme } from './sections'

export function WorkRow({
  item,
  queue = false,
  position = 0,
}: {
  item: Row & { reasons?: Reason[] }
  queue?: boolean
  position?: number
}) {
  const { session, showRow, layout } = useDesk()
  const requested = item.requested.includes(session.who.login)
  const index = layout === 'Index'
  const pull = item.kind === 'pull'
  const label = item.labels[0]
  return (
    <button
      className={'work-row' + (requested ? ' requested' : '')}
      data-return={item.repo + '#' + item.number}
      data-open
      onClick={() => showRow(item)}
    >
      <span className="row-icon">
        {index ? '#' + item.number : pull ? <GitPullRequest /> : <CircleDot />}
      </span>
      <span className="row-main">
        <span className="row-title">{item.title}</span>
        <span className="row-meta">
          {queue && <span>{item.repo}</span>}
          {!index && <span>#{item.number}</span>}
          {item.draft && <span>Draft change</span>}
          {item.state !== 'open' && <span>{item.state === 'merged' ? 'Merged' : 'Closed'}</span>}
          {requested && !queue ? (
            <>
              <span className="accent">Review requested</span>
              <span className="row-author">
                <Avatar person={item.user} />
                Change by {who(item.user)}
              </span>
            </>
          ) : queue ? (
            <span className="accent">{item.reasons?.join(', ')}</span>
          ) : (
            <>
              <span className="row-author">
                <Avatar person={item.user} />
                {who(item.user)}
              </span>
              <Time value={item.updated} />
            </>
          )}
        </span>
      </span>
      {item.comments > 0 && (
        <span
          className="row-replies"
          title={item.comments === 1 ? '1 comment' : item.comments + ' comments'}
        >
          <MessageSquare />
          {item.comments}
          <span className="sr-only">{item.comments === 1 ? ' comment' : ' comments'}</span>
        </span>
      )}
      {pull ? (
        <RowChecks item={item} position={position} />
      ) : label ? (
        <span className="row-extra">
          {label}
          {item.labels.length > 1 ? ' +' + (item.labels.length - 1) : ''}
        </span>
      ) : null}
      <Next />
    </button>
  )
}
function RowChecks({ item, position }: { item: Row; position: number }) {
  const { project, session } = useDesk()
  const ref = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  const eligible =
    item.repo === project.fullName && item.head && (session.mode !== 'public' || position < 4)
  useEffect(() => {
    if (!eligible || !ref.current) return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      setVisible(true)
      observer.disconnect()
    })
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [eligible])
  return (
    <span className="row-extra" ref={ref}>
      {eligible && item.head ? (
        visible ? (
          <CheckInfo head={item.head} />
        ) : (
          <small>Checking…</small>
        )
      ) : (
        <State value="unknown">Open for checks</State>
      )}
    </span>
  )
}
function Featured({ item }: { item: Item }) {
  const { showRow } = useDesk()
  const visual = !!item.example || examples(item.body).length > 0
  const summary = item.body
    .split(/\n\s*\n/)
    .find((s) => s.trim() && !/^\s*(?:!\[|<|#|[\x60]{3})/.test(s))
    ?.trim()
  return (
    <article className={'featured' + (visual ? ' with-example' : '')}>
      <div className="pitch">
        <div className="by">
          <Avatar person={item.user} />
          Review requested · Change by {who(item.user)}
        </div>
        <h2>{item.title}</h2>
        {summary && (
          <p>
            {summary.slice(0, 240)}
            {summary.length > 240 ? '…' : ''}
          </p>
        )}
        <div className="line">
          <button
            className="primary"
            data-return={item.repo + '#' + item.number}
            data-open
            onClick={() => showRow(item)}
          >
            Review change <ArrowRight />
          </button>
          {item.pull && <CheckInfo head={item.pull.head} />}
        </div>
      </div>
      <Evidence item={item} />
    </article>
  )
}
function Spotlight({ row }: { row: Row }) {
  const { scope, session } = useDesk()
  const detail = useRead('item', { ...scope, number: row.number, kind: 'pull' })
  if (detail.isPending)
    return (
      <div className="featured preparing loading" role="status">
        Opening the review request…
      </div>
    )
  if (!detail.data || !detail.data.requested.includes(session.who.login))
    return <WorkRow item={detail.data ?? row} />
  return <Featured item={detail.data} />
}
function Latest() {
  const { scope, go } = useDesk()
  const query = useRead('latest', scope)
  return (
    <Resource query={query} label="Checking releases…">
      {(release) =>
        release ? (
          <button
            className="link subtle release-link"
            title={'Latest release · ' + release.tag}
            aria-label={'Release ' + release.tag}
            data-return="latest"
            onClick={() => go({ page: 'Releases', anchor: 'release-' + release.id })}
          >
            <Tag />
            <span>{release.tag}</span>
          </button>
        ) : null
      }
    </Resource>
  )
}
function Group({ items, title, kind }: { items: Row[]; title: string; kind: Kind }) {
  const { go } = useDesk()
  const changes = kind === 'pull'
  const page = changes ? 'PRs' : 'Issues'
  return (
    <section className="group">
      <div className="row">
        <h2>{title}</h2>
        <button className="link subtle" data-return={page} onClick={() => go({ page })}>
          View all <ArrowRight />
        </button>
      </div>
      {items.length ? (
        items.slice(0, 4).map((item) => <WorkRow key={item.number} item={item} />)
      ) : (
        <p className="group-quiet">
          {changes ? 'No open PRs' : 'No open issues in the latest activity'}
        </p>
      )}
    </section>
  )
}
export function Overview() {
  const { scope, project, go, session, layout, connect } = useDesk()
  const query = useRead('overview', scope)
  const demo = session.mode === 'demo',
    index = layout === 'Index'
  const name = demo ? (project.id === 1 ? 'Lumen' : 'Lumen Web') : project.fullName.split('/')[1]
  return (
    <>
      <header className="project-heading">
        <ProjectLogo />
        <div className="project-info">
          <div className="owner">
            {project.private && <LockKeyhole aria-label="Private" />}
            {project.fullName.split('/')[0]}
          </div>
          <h1>{name}</h1>
          {!!project.description && <p>{project.description}</p>}
          <div className="description">
            <button
              className="link subtle"
              data-return="readme"
              onClick={() => go({ page: 'Files', readme: true })}
            >
              <BookOpen />
              Readme
            </button>
            <Latest />
            {!demo && <External url={'https://github.com/' + project.fullName}>GitHub</External>}
          </div>
        </div>
        <BranchActivity />
      </header>
      {project.archived && <Hint>This project is archived. You can read its history.</Hint>}
      {session.mode === 'public' && (
        <Hint>
          Read-only public access.{' '}
          <button className="link" onClick={connect}>
            Connect GitHub
          </button>{' '}
          to publish.
        </Hint>
      )}
      <Resource query={query} label="Loading open work…">
        {(data) => {
          const featured = !index
            ? data.pulls.find((p) => p.requested.includes(session.who.login))
            : undefined
          if (!data.pulls.length && !data.issues.length && !data.warnings.length)
            return (
              <section className="quiet-work">
                <span>
                  {project.issues
                    ? 'No open PRs or issues in the latest activity.'
                    : 'No open PRs. Issues are disabled.'}
                </span>
                <button
                  className="link"
                  data-return="all-prs"
                  onClick={() => go({ page: 'PRs', state: 'all' })}
                >
                  All PRs <ArrowRight />
                </button>
                {project.issues && (
                  <button
                    className="link"
                    data-return="all-issues"
                    onClick={() => go({ page: 'Issues', state: 'all' })}
                  >
                    All issues <ArrowRight />
                  </button>
                )}
              </section>
            )
          return (
            <>
              {data.warnings.map((w) => (
                <Hint key={w}>{w}</Hint>
              ))}
              {featured && <Spotlight row={featured} />}
              {(!data.pullsUnavailable || data.pulls.length > 0) &&
                (!featured || data.pulls.length > 1) && (
                  <Group
                    title={featured ? 'Other PRs' : 'Open PRs'}
                    kind="pull"
                    items={data.pulls.filter((p) => p !== featured)}
                  />
                )}
              {project.issues && !data.issuesUnavailable && (
                <Group title="Open issues" kind="issue" items={data.issues} />
              )}
              {!project.issues && <Hint>Issues are disabled for this repository.</Hint>}
            </>
          )
        }}
      </Resource>
      <section className="group overview-readme">
        <h2>Readme</h2>
        <Readme />
      </section>
    </>
  )
}

export function Listings() {
  const { scope, view, set, back, project } = useDesk()
  const search = view.screen === 'search'
  const kind = search ? view.kind : view.page === 'PRs' ? 'pull' : 'issue'
  const state = view.state ?? 'open'
  const [text, setText] = useState(view.q ?? '')
  const query = useRead(
    'list',
    { ...scope, kind, state, page: view.pageNum ?? 1, q: view.q ?? '' },
    kind !== 'issue' || project.issues,
  )
  return (
    <>
      {search && <Back go={back} />}
      <h1>{search ? 'Search results' : view.page}</h1>
      {kind === 'issue' && !project.issues ? (
        <Hint>Issues are disabled for this repository.</Hint>
      ) : (
        <>
          <div className="row filters">
            {search ? (
              <select
                aria-label="Search type"
                value={kind || ''}
                onChange={(e) => set({ pageNum: 1, kind: (e.target.value as Kind) || undefined })}
              >
                <option value="">All work</option>
                <option value="pull">PRs</option>
                <option value="issue">Issues</option>
              </select>
            ) : (
              <form
                className="grow"
                onSubmit={(e) => {
                  e.preventDefault()
                  set({ q: text.trim(), pageNum: 1 })
                }}
              >
                <input
                  type="search"
                  maxLength={256}
                  aria-label={'Find ' + view.page.toLowerCase()}
                  placeholder="Filter by title or #number, then press Enter"
                  value={text}
                  onChange={(e) => {
                    setText(e.target.value)
                    if (!e.target.value) set({ q: '', pageNum: 1 })
                  }}
                />
              </form>
            )}
            <Segment
              label="State"
              values={['open', 'closed', 'all']}
              value={state}
              onChange={(v) => set({ state: v, pageNum: 1 })}
              render={(v) => v[0].toUpperCase() + v.slice(1)}
            />
          </div>
          {!!view.q && <p className="muted">Results for “{view.q}”</p>}
          <Resource query={query}>
            {(data) => (
              <>
                {data.warning && <Hint>{data.warning}</Hint>}
                <div className="listing">
                  {data.items.map((item, position) => (
                    <WorkRow key={item.number} item={item} position={position} />
                  ))}
                  {!data.items.length && (
                    <Empty
                      title={
                        view.q
                          ? 'No matches'
                          : 'No ' +
                            (state === 'all' ? '' : state + ' ') +
                            (kind === 'pull' ? 'PRs' : 'issues')
                      }
                    >
                      {view.q
                        ? 'Try a different title, number or filter.'
                        : 'Select a different filter to see more work.'}
                    </Empty>
                  )}
                </div>
                <Pagination next={data.next} />
              </>
            )}
          </Resource>
        </>
      )}
    </>
  )
}
export function Queue() {
  const { session, view, set, back } = useDesk()
  const query = useRead('queue', { session: session.key })
  const filterRepo = session.projects.find((p) => p.fullName === view.filterRepo)?.fullName
  return (
    <>
      <Back go={back} />
      <h1>For me</h1>
      <p className="lede">
        Open work addressed to @{session.who.login}. This list covers connected repositories, up to 100
        results per reason. It doesn’t mark notifications as read.
      </p>
      <div className="filters line">
        <select
          aria-label="Reason"
          value={view.reason ?? ''}
          onChange={(e) => set({ reason: (e.target.value || undefined) as Reason | undefined })}
        >
          <option value="">All reasons</option>
          <option>Review requested</option>
          <option>Assigned</option>
          <option>Mentioned</option>
        </select>
        <select
          aria-label="Type"
          value={view.kind ?? ''}
          onChange={(e) => set({ kind: (e.target.value || undefined) as Kind | undefined })}
        >
          <option value="">All work</option>
          <option value="pull">PRs</option>
          <option value="issue">Issues</option>
        </select>
        <select
          aria-label="Repository"
          value={filterRepo ?? ''}
          onChange={(e) => set({ filterRepo: e.target.value || undefined })}
        >
          <option value="">All repositories</option>
          {session.projects.map((p) => (
            <option key={p.id}>{p.fullName}</option>
          ))}
        </select>
      </div>
      <Resource query={query}>
        {(data) => {
          const visible = data.items.filter(
            (i) =>
              session.projects.some((project) => project.fullName === i.repo) &&
              (!view.reason || i.reasons.includes(view.reason)) &&
              (!view.kind || view.kind === i.kind) &&
              (!filterRepo || filterRepo === i.repo),
          )
          return (
            <>
              {data.warnings.map((w) => (
                <Hint key={w}>{w}</Hint>
              ))}
              {visible.length ? (
                visible.map((i) => <WorkRow item={i} queue key={i.repo + i.number} />)
              ) : (
                <Empty title="No matching work" />
              )}
            </>
          )
        }}
      </Resource>
    </>
  )
}
export function Drafts() {
  const { scope, back, go, project } = useDesk()
  const query = useQuery({
    queryKey: ['saved', scope],
    queryFn: async () => {
      await flush()
      return call('saved', scope)
    },
    staleTime: 0,
  })
  return (
    <>
      <Back go={back} />
      <h1>Local drafts</h1>
      <p className="lede">Drafts for {project.fullName} saved on this computer.</p>
      <Resource query={query}>
        {(items) =>
          items.length ? (
            items.flatMap((i) =>
              i.places.map((place) => {
                const thread = typeof place === 'object' ? place.thread : undefined
                const needsId =
                  typeof place === 'object' &&
                  (!place.excerpt ||
                    i.places.some(
                      (other) =>
                        typeof other === 'object' &&
                        other.thread !== place.thread &&
                        other.excerpt === place.excerpt,
                    ))
                const id = 'draft-' + i.kind + '-' + i.number + '-' + placeKey(place)
                const label =
                  typeof place === 'object'
                    ? 'Thread reply'
                    : place === 'reply'
                      ? 'Discussion reply'
                      : place === 'triage'
                        ? 'Issue details'
                        : 'Review'
                return (
                  <button
                    className="work-row"
                    key={id}
                    data-return={id}
                    onClick={() =>
                      go(
                        i.kind === 'new'
                          ? { screen: 'new', page: 'Issues', resume: 'new' }
                          : {
                              screen: thread ? 'diff' : 'item',
                              reply: place === 'reply',
                              resume: place,
                              kind: i.kind,
                              number: i.number,
                              page: i.kind === 'issue' ? 'Issues' : 'PRs',
                            },
                      )
                    }
                  >
                    <span className="grow">
                      <b>{i.kind === 'new' ? i.title || 'New issue' : label + ' #' + i.number}</b>
                      <span className="row-meta">
                        <Time value={i.time} />
                        {needsId && <span>GitHub comment {thread}</span>}
                        {typeof place === 'object' && place.excerpt && <span>{place.excerpt}</span>}
                        {i.pendingPlace === placeKey(place) && (
                          <span className="pending">Submission unconfirmed</span>
                        )}
                      </span>
                    </span>
                    <Next />
                  </button>
                )
              }),
            )
          ) : (
            <Empty title="No drafts here">Replies and reviews are saved as you write.</Empty>
          )
        }
      </Resource>
    </>
  )
}
