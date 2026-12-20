import { useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, File, FileCode, Folder, Tag } from 'lucide-react'
import type { Contents, Run } from '../shared/model'
import { Back, Empty, External, Hint, Next, State, Time, date, Segment } from './ui'
import { Pagination, Resource, useDesk, useRead } from './navigation'
import { Prose } from './evidence'
import './sections.css'

function FileView({ content, short = false }: { content: Contents; short?: boolean }) {
  const { project, go, session } = useDesk()
  const md = /\.(?:md|mdown|markdown)$/i.test(content.path) || /\/?readme$/i.test(content.path)
  const [mode, choose] = useState<'Read' | 'Source'>(md ? 'Read' : 'Source')
  const [expanded, expand] = useState(!short)
  const text = content.text ?? ''
  const repoURL = 'https://github.com/' + project.fullName
  const base =
    repoURL +
    '/blob/' +
    encodeURIComponent(project.defaultBranch) +
    '/' +
    content.path.split('/').map(encodeURIComponent).join('/')
  if (content.entries) {
    return (
      <section className="file-list">
        {content.note && <Hint>{content.note}</Hint>}
        {!content.entries.length && <Empty title="This folder is empty" />}
        {content.entries.map((entry) => (
          <button
            key={entry.path}
            data-return={entry.path}
            onClick={() => go({ page: 'Files', path: entry.path })}
          >
            {entry.type === 'dir' ? (
              <Folder className="folder" />
            ) : /\.(?:tsx?|jsx?|json|py|rb|css|html|rs)$/.test(entry.name) ? (
              <FileCode />
            ) : (
              <File />
            )}
            <span className="grow">{entry.name}</span>
            {entry.type === 'file' && (
              <small>
                {entry.size < 1024 ? entry.size + ' B' : Math.ceil(entry.size / 1024) + ' KB'}
              </small>
            )}
            {entry.type === 'dir' && <Next />}
          </button>
        ))}
      </section>
    )
  }
  return (
    <section className="file-content">
      {content.note && <Hint>{content.note}</Hint>}
      {!short && (
        <div className="row file-tools">
          {md && content.text !== undefined ? (
            <Segment label="Display file" values={['Read', 'Source']} value={mode} onChange={choose} />
          ) : (
            <span />
          )}
          <External url={content.url} />
        </div>
      )}
      {content.text !== undefined &&
        (text ? (
          mode === 'Read' ? (
            <Prose text={expanded ? text : text.slice(0, 1200)} base={base} />
          ) : (
            <pre className="code-block" tabIndex={0}>
              <code>{text}</code>
            </pre>
          )
        ) : (
          <p>The file is empty.</p>
        ))}
      {!expanded && text.length > 1200 && (
        <button className="link" onClick={() => expand(true)}>
          Read the full README
        </button>
      )}
      {content.note && !content.url && session.mode !== 'demo' && <External url={repoURL} />}
    </section>
  )
}
export function Readme() {
  const { scope } = useDesk()
  const query = useRead('contents', { ...scope, path: '', readme: true })
  return (
    <Resource query={query} label="Loading README…">
      {(content) => <FileView content={content} short />}
    </Resource>
  )
}
export function FilesPage() {
  const { scope, project, view, go, back } = useDesk()
  const { path = '', readme = false } = view
  const query = useRead('contents', { ...scope, path, readme })
  const segments = (readme ? query.data?.path || 'README' : path).split('/').filter(Boolean)
  return (
    <>
      {(!!path || readme) && <Back go={back} />}
      <div className="row">
        <h1>Files</h1>
        <code className="muted">{project.defaultBranch}</code>
      </div>
      <nav aria-label="File path" className="crumbs">
        <button className="link" onClick={() => go({ page: 'Files' })}>
          {project.fullName.split('/')[1]}
        </button>
        {segments.map((s, i) => (
          <span key={i}>
            <ChevronRight />
            {i === segments.length - 1 ? (
              <strong>{s}</strong>
            ) : (
              <button
                className="link"
                onClick={() => go({ page: 'Files', path: segments.slice(0, i + 1).join('/') })}
              >
                {s}
              </button>
            )}
          </span>
        ))}
      </nav>
      <Resource query={query} label="Opening files…">
        {(content) => <FileView content={content} />}
      </Resource>
    </>
  )
}
function Workflow({ run }: { run: Run }) {
  const { view, set, scope } = useDesk()
  const open = view.run === run.id
  const query = useRead('jobs', { ...scope, run: run.id }, open)
  return (
    <section className="workflow">
      <button
        className="work-row"
        aria-expanded={open}
        onClick={() => set({ run: open ? undefined : run.id })}
      >
        <span className="row-main">
          <strong>{run.name}</strong>
          <span className="row-meta">
            <span>{run.branch}</span>
            <code>{run.head.slice(0, 7)}</code>
            <Time value={run.time} />
          </span>
        </span>
        <State value={run.status} />
        {open ? <ChevronDown /> : <ChevronRight />}
      </button>
      {open && (
        <div className="jobs">
          <div className="row">
            <span className="muted">Triggered by {run.event}</span>
            <External url={run.url} />
          </div>
          <Resource query={query} label="Loading jobs…">
            {(data) => (
              <>
                {data.warning && <Hint>{data.warning}</Hint>}
                {!data.items.length && <p>No jobs reported for this run.</p>}
                {data.items.map((j, i) => (
                  <div className="check row" key={i}>
                    <div>
                      {j.url ? <External url={j.url}>{j.name}</External> : j.name}
                      {j.detail && <p>{j.detail}</p>}
                    </div>
                    <State value={j.status} />
                  </div>
                ))}
              </>
            )}
          </Resource>
        </div>
      )}
    </section>
  )
}
export function ChecksPage() {
  const { scope, view, session, project } = useDesk()
  const query = useRead('runs', { ...scope, page: view.pageNum ?? 1 })
  return (
    <>
      <div className="row">
        <h1>Checks</h1>
        {session.mode !== 'demo' && (
          <External url={'https://github.com/' + project.fullName + '/actions'}>GitHub Actions</External>
        )}
      </div>
      <p className="lede">
        Automated checks on recent changes across all branches. Open a run for details.
      </p>
      <Resource query={query}>
        {(data) => (
          <>
            {!data.items.length && <Empty title="No workflow runs" />}
            {data.items.map((run) => (
              <Workflow key={run.id} run={run} />
            ))}
            <Pagination next={data.next} />
          </>
        )}
      </Resource>
    </>
  )
}
export function ReleasesPage() {
  const { scope, view } = useDesk()
  const query = useRead('releases', { ...scope, page: view.pageNum ?? 1 })
  const latest = useRead('latest', scope)
  useEffect(() => {
    if (query.data && view.anchor)
      document.getElementById(view.anchor)?.scrollIntoView({ block: 'nearest' })
  }, [query.data, view.anchor])
  return (
    <>
      <h1>Releases</h1>
      <Resource query={query}>
        {(data) => {
          const list = [...data.items]
          const stable = latest.data
          if (stable && !list.some((r) => r.id === stable.id) && !((view.pageNum ?? 1) > 1))
            list.unshift(stable)
          return (
            <>
              {!list.length && <Empty title="No published releases" />}
              {list.map((r) => (
                <article key={r.id} id={'release-' + r.id} className="release">
                  <div className="row">
                    <span className="line">
                      <Tag />
                      <b>{r.tag}</b>
                      {r.pre ? (
                        <span className="pending">Prerelease</span>
                      ) : r.id === stable?.id ? (
                        <span className="accent">Latest release</span>
                      ) : null}
                    </span>
                    <time dateTime={r.time}>{date(r.time)}</time>
                  </div>
                  {r.name !== r.tag && <h2>{r.name}</h2>}
                  {r.body ? <Prose text={r.body} /> : <p>No release notes provided.</p>}
                  <External url={r.url}>Release and downloads on GitHub</External>
                </article>
              ))}
              <Pagination next={data.next} />
            </>
          )
        }}
      </Resource>
    </>
  )
}
