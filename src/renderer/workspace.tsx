import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type FormEvent,
} from 'react'
import {
  Book,
  ChevronsUpDown,
  CircleDot,
  CirclePlay,
  Files,
  GitPullRequest,
  Inbox,
  LayoutDashboard,
  PenLine,
  Plus,
  RefreshCw,
  Search,
  Tag,
  X,
  type LucideIcon,
} from 'lucide-react'
import { useIsFetching, useQueryClient } from '@tanstack/react-query'
import { type Page, type Session, type Preferences, type Row, destination, pages } from '../shared/model'
import { itemURL, type Destination } from '../shared/links'
import { Avatar, Brand, External, IconButton, Modal, SettingsButton, Trouble, Wing, who } from './ui'
import { call } from './api'
import { Picker } from './launch'
import { RepositoryTabs } from './projects'
import { Context, home, toItem, type View, type Desk } from './navigation'
import { flush } from './work'
import { Overview, Listings, Queue, Drafts } from './overview'
import { FilesPage, ChecksPage, ReleasesPage } from './sections'
import { HistoryPage, CommitPage } from './history'
import { ItemPage, NewIssue } from './item'

export type WorkspaceProps = {
  session: Session
  update: (s: Session) => void
  replace: (s: Session, link?: ReturnType<typeof destination>) => void
  initialLink: ReturnType<typeof destination>
  leave: () => void
  connect: () => void
  settings: () => void
  busy: RefObject<boolean>
  layout: Preferences['layout']
}
const icons: Record<Page, LucideIcon> = {
  Overview: LayoutDashboard,
  PRs: GitPullRequest,
  Issues: CircleDot,
  Files,
  Checks: CirclePlay,
  Releases: Tag,
}
type Position = {
  view: View
  focus?: string
  scroll: number
  project?: string
  beforeLink?: TabState
  selection?: [number, number, number]
}
type TabState = { position: Position; search: string; history: Position[] }
function start(parsed: ReturnType<typeof destination>): View {
  if (parsed?.sha) return { page: 'Overview', screen: 'commit', sha: parsed.sha }
  if (parsed?.page) return { page: parsed.page }
  if (!parsed?.number) return home
  return {
    ...toItem({ kind: parsed.kind, number: parsed.number }),
    screen: parsed.diff ? 'diff' : 'item',
    anchor: parsed.anchor,
    reply: parsed.anchor?.startsWith('issuecomment-'),
    resolve: parsed.kind === 'issue',
  }
}
function positionFor(view: View): Position {
  const { resume, anchor, screen } = view
  return {
    view,
    scroll: 0,
    focus: resume
      ? 'resume-' + (typeof resume === 'object' ? resume.thread : resume)
      : anchor && (screen === 'item' || (screen === 'diff' && anchor.startsWith('discussion_r')))
        ? 'comment-' + anchor
        : undefined,
  }
}
function Content({ view }: { view: View }) {
  switch (view.screen) {
    case 'history':
      return <HistoryPage />
    case 'commit':
      return <CommitPage />
    case 'item':
    case 'diff':
      return <ItemPage />
    case 'new':
      return <NewIssue />
    case 'queue':
      return <Queue />
    case 'drafts':
      return <Drafts />
    case 'search':
      return <Listings />
  }
  switch (view.page) {
    case 'Overview':
      return <Overview />
    case 'PRs':
    case 'Issues':
      return <Listings />
    case 'Files':
      return <FilesPage />
    case 'Checks':
      return <ChecksPage />
    case 'Releases':
      return <ReleasesPage />
  }
}
function contentId(v: View) {
  return [v.screen, v.page, v.number, v.kind, v.path, v.readme, v.pageNum, v.sha].join('/')
}
function currentPosition(view: View, main: HTMLElement | null): Position {
  const active = document.activeElement
  return {
    view,
    focus: active?.closest('.repo-tabs')
      ? undefined
      : active?.closest<HTMLElement>('[data-return]')?.dataset.return,
    selection:
      (active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement) &&
      active.selectionStart !== null &&
      active.selectionEnd !== null
        ? [active.selectionStart, active.selectionEnd, active.scrollTop]
        : undefined,
    scroll: main?.scrollTop ?? 0,
  }
}
export function Workspace({
  session,
  update,
  replace,
  initialLink,
  leave,
  connect,
  settings,
  busy,
  layout,
}: WorkspaceProps) {
  const cache = useQueryClient()
  const fetching = useIsFetching({ predicate: (query) => query.queryKey[0] !== 'avatar' })
  const project = session.selected!
  const [view, setView] = useState<View>(() => start(initialLink))
  const [picker, setPicker] = useState(false)
  const [search, setSearch] = useState(initialLink?.number ? '' : view.q || '')
  const [error, setError] = useState<unknown>()
  const [unavailable, setUnavailable] = useState<{ url: string; error: unknown }>()
  const [toast, setToast] = useState('')
  const [switching, showSwitching] = useState(false)
  const changingTab = useRef(false)
  function setSwitching(value: boolean) {
    changingTab.current = value
    showSwitching(value)
  }
  const [verifying, setVerifying] = useState(false)
  const [checkedAt, setCheckedAt] = useState(() => new Date())
  const [stale, setStale] = useState(false)
  const lastCheck = useRef(Date.now())
  const verifyingSession = useRef<string | undefined>(undefined)
  const history = useRef<Position[]>([])
  const states = useRef(new Map<number, TabState>())
  const editing = useRef<Position | undefined>(undefined)
  const pending = useRef<Position | undefined>(initialLink?.anchor ? positionFor(view) : undefined)
  const main = useRef<HTMLElement>(null)
  const finder = useRef<HTMLInputElement>(null)
  const version = useRef(0)
  const activeKey = useRef(session.key)
  const scope = { session: session.key, repo: project.id }
  const index = layout === 'Index'
  const demo = session.mode === 'demo'
  const projectsById = new Map(session.projects.map((p) => [p.id, p]))
  const tabs = session.tabs.flatMap((id) => projectsById.get(id) ?? [])
  useLayoutEffect(() => {
    for (const id of states.current.keys()) if (!session.tabs.includes(id)) states.current.delete(id)
  }, [session.tabs])
  function rememberEditor() {
    const position = currentPosition(view, main.current)
    if (position.selection) editing.current = position
  }
  const openProjects = () => {
    if (!busy.current && !switching) setPicker(true)
  }
  function clearTransient() {
    editing.current = undefined
    setError(undefined)
    setToast('')
  }
  function go(next: View) {
    if (busy.current) return
    history.current.push({ ...currentPosition(view, main.current), project: project.fullName })
    pending.current = positionFor(next)
    setView(next)
    setSearch(next.q ?? '')
    clearTransient()
  }
  function section(page: Page) {
    if (busy.current) return
    history.current = []
    const next = { page }
    pending.current = { view: next, scroll: 0 }
    setView(next)
    setSearch('')
    clearTransient()
  }
  function set(next: Partial<View>) {
    if (next.anchor && next.anchor !== view.anchor) pending.current = positionFor({ ...view, ...next })
    if (next.pageNum !== undefined && next.pageNum !== view.pageNum)
      pending.current = { view, scroll: 0 }
    setView((prev) => ({ ...prev, ...next }))
  }
  function back() {
    if (busy.current) return
    const prev = history.current.pop() ?? { view: home, scroll: 0 }
    if (prev.project && prev.project !== project.fullName) {
      void goToProject(prev.project, undefined, false, prev).catch((e) => {
        history.current.push(prev)
        setError(e)
      })
      return
    }
    pending.current = prev
    setView(prev.view)
    setSearch(prev.view.q ?? '')
    clearTransient()
  }
  function returnToList() {
    while (history.current.length) {
      const { screen, page } = history.current.at(-1)!.view
      if (
        screen ? ['queue', 'search', 'drafts'].includes(screen) : page === 'Overview' || page === 'PRs'
      ) {
        back()
        return
      }
      history.current.pop()
    }
    section('PRs')
  }
  const goToProject = async (
    name: string,
    parsed?: ReturnType<typeof destination>,
    rememberQueue = false,
    returning?: Position,
    closeCurrent = false,
  ) => {
    if (changingTab.current || busy.current) return
    const linked = parsed?.number || parsed?.sha || parsed?.page
    if (name.toLowerCase() === project.fullName.toLowerCase()) {
      setPicker(false)
      if (parsed) {
        const next = start(parsed)
        if (next.resolve && next.number === view.number && view.kind && !view.resolve)
          go({ ...next, ...toItem({ kind: view.kind, number: next.number! }), resolve: false })
        else go(next)
      }
      return
    }
    const now = ++version.current
    const origin: Position = {
      ...currentPosition(view, main.current),
      project: rememberQueue ? undefined : project.fullName,
    }
    const remembered = editing.current?.view === view && !parsed && !returning ? editing.current : origin
    const previous: TabState = {
      position: { ...remembered, scroll: origin.scroll },
      search: parsed ? (view.q ?? '') : search,
      history: [...history.current],
    }
    setSwitching(true)
    try {
      await flush()
      const next = await call('select', { session: session.key, name, closeCurrent })
      if (now !== version.current) return
      // Back from a cross-repository link restores both the source and the
      // destination tab as it was before the temporary visit.
      if (!closeCurrent) states.current.set(project.id, returning?.beforeLink ?? previous)
      const destination = states.current.get(next.selected!.id)
      if (linked && !rememberQueue) origin.beforeLink = destination
      const saved = !returning && !linked ? destination : undefined
      const nextView = returning?.view ?? saved?.position.view ?? start(parsed)
      if (!returning)
        history.current = saved?.history ?? (rememberQueue || linked ? [...history.current, origin] : [])
      pending.current = returning ?? saved?.position ?? positionFor(nextView)
      activeKey.current = next.key
      replace(next, parsed)
      setView(nextView)
      setSearch(saved?.search ?? nextView.q ?? '')
      setPicker(false)
      clearTransient()
      setCheckedAt(new Date())
      lastCheck.current = Date.now()
      setStale(false)
    } finally {
      if (now === version.current) setSwitching(false)
    }
  }
  function selectTab(name: string) {
    void goToProject(name).catch(setError)
  }
  async function closeTab(id: number) {
    if (changingTab.current || busy.current || tabs.length < 2) return
    try {
      if (id === project.id) {
        const index = tabs.findIndex((p) => p.id === id)
        const neighbor = tabs[index + 1] ?? tabs[index - 1]
        if (neighbor) await goToProject(neighbor.fullName, undefined, false, undefined, true)
      } else {
        setSwitching(true)
        try {
          const next = await call('closeTab', { ...scope, id })
          pending.current = { view, scroll: main.current?.scrollTop ?? 0, focus: 'tab-' + project.id }
          update(next)
        } finally {
          setSwitching(false)
        }
      }
    } catch (e) {
      setError(e)
    }
  }
  function showRow(item: Row) {
    if (project.fullName === item.repo) go(toItem(item))
    else
      void goToProject(item.repo, { kind: item.kind, number: item.number, repo: item.repo }, true).catch(
        setError,
      )
  }
  function follow(link: Destination, url: string) {
    void goToProject(link.repo, link).catch((error) => setUnavailable({ url, error }))
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    const q = search.trim()
    if (!q) return
    const parsed = destination(q)
    if (parsed) {
      const url = /^https:/i.test(q)
        ? q
        : parsed.number && q.startsWith(parsed.repo + '#')
          ? itemURL(parsed.repo, parsed.kind, parsed.number)
          : 'https://github.com/' + q
      follow(parsed, url)
    } else if (/^https?:/i.test(q))
      setError(new Error('Paste a GitHub repository, commit, issue, PR or comment URL.'))
    else if (view.screen === 'search') {
      set({ q, pageNum: 1 })
      clearTransient()
    } else go({ screen: 'search', page: view.page, q, state: 'all' })
  }
  const refresh = useCallback(() => {
    if (busy.current || changingTab.current || verifyingSession.current === session.key) return
    const key = session.key
    const navigation = version.current
    verifyingSession.current = key
    lastCheck.current = Date.now()
    setVerifying(true)
    void (async () => {
      try {
        if (session.mode !== 'demo') {
          const next = await call('verify', { session: key, repo: project.id })
          // A pending or failed switch leaves the current project active.
          if (activeKey.current !== key) return
          update(next)
        }
        if (navigation === version.current) setError(undefined)
        setCheckedAt(new Date())
        setStale(false)
        await cache.invalidateQueries({ refetchType: 'active' })
      } catch (e) {
        if (activeKey.current === key) {
          if (navigation === version.current) setError(e)
          setStale(true)
        }
      } finally {
        if (verifyingSession.current === key) {
          verifyingSession.current = undefined
          setVerifying(false)
        }
      }
    })()
  }, [cache, busy, session.key, session.mode, project.id, update])
  useEffect(() => {
    if (session.mode === 'demo') return
    const check = () => {
      if (Date.now() - lastCheck.current > 60_000 && !document.querySelector('dialog[open]')) refresh()
    }
    window.addEventListener('focus', check)
    return () => window.removeEventListener('focus', check)
  }, [refresh, session.mode])
  useLayoutEffect(() => {
    const saved = pending.current
    const panel = main.current
    if (!saved || !panel) return
    const restore = () => {
      const target =
        saved.focus &&
        panel
          .closest('.workspace')
          ?.querySelector<HTMLElement>('[data-return="' + CSS.escape(saved.focus) + '"]')
      if (
        ((saved.focus && !target) ||
          (saved.scroll > 0 && panel.scrollHeight - panel.clientHeight < saved.scroll)) &&
        panel.querySelector('.loading')
      )
        return false
      pending.current = undefined
      panel.scrollTop = saved.scroll
      if (target) {
        target.focus({ preventScroll: true })
        if (
          saved.selection &&
          (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) &&
          target.selectionStart !== null
        ) {
          target.setSelectionRange(saved.selection[0], saved.selection[1])
          target.scrollTop = saved.selection[2]
        }
        const bounds = target.getBoundingClientRect(),
          container = panel.getBoundingClientRect()
        if (saved.focus?.startsWith('comment-') && !saved.scroll)
          target.scrollIntoView({
            block: bounds.height > panel.clientHeight * 0.65 ? 'start' : 'center',
          })
        else if (
          panel.contains(target) &&
          (bounds.top < container.top || bounds.bottom > container.bottom)
        )
          target.scrollIntoView({ block: 'nearest' })
      } else panel.focus({ preventScroll: true })
      return true
    }
    if (restore()) return
    const observer = new MutationObserver(() => {
      if (restore()) observer.disconnect()
    })
    observer.observe(panel, { subtree: true, childList: true })
    return () => observer.disconnect()
  })
  useEffect(() => {
    const handle = (e: KeyboardEvent) => {
      if (
        document.querySelector('dialog[open]') ||
        busy.current ||
        switching ||
        e.defaultPrevented ||
        e.isComposing
      )
        return
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase()
        if (key === 't' && !e.shiftKey) {
          e.preventDefault()
          rememberEditor()
          openProjects()
          return
        }
        if (key === 'w' && !e.shiftKey && tabs.length > 1) {
          e.preventDefault()
          void closeTab(project.id)
          return
        }
        if (key === 'tab' && tabs.length > 1) {
          e.preventDefault()
          rememberEditor()
          const at = tabs.findIndex((p) => p.id === project.id)
          selectTab(tabs[(at + (e.shiftKey ? -1 : 1) + tabs.length) % tabs.length].fullName)
          return
        }
      }
      const input =
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement
      if (e.key === 'Escape') {
        if (
          input &&
          !(e.target instanceof HTMLInputElement && ['checkbox', 'radio'].includes(e.target.type))
        ) {
          if (e.target instanceof HTMLInputElement && e.target.type === 'search' && e.target.value)
            return
          ;(e.target as HTMLElement).blur()
          return
        }
        if (view.screen || view.path || view.readme || history.current.length) {
          e.preventDefault()
          back()
        }
      }
      if (!input && e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        finder.current?.focus()
        finder.current?.select()
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'r') {
        e.preventDefault()
        refresh()
      }
      if (e.key === ' ' && (e.target === main.current || e.target === document.body)) {
        const first = main.current?.querySelector<HTMLButtonElement>('[data-open]')
        if (first) {
          e.preventDefault()
          first.click()
        }
      }
    }
    document.addEventListener('keydown', handle)
    return () => document.removeEventListener('keydown', handle)
  })
  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(''), 4500)
    return () => clearTimeout(timer)
  }, [toast])
  const desk: Desk = {
    session,
    project,
    scope,
    view,
    layout,
    busy,
    go,
    set,
    back,
    returnToList,
    showRow,
    follow,
    refreshing: verifying,
    refresh,
    toast: setToast,
    connect,
    openProjects,
  }
  return (
    <Context.Provider value={desk}>
      <div className={'workspace ' + (index ? 'index' : 'sheet')} inert={switching}>
        <div className="logo">
          <Brand />
        </div>
        <RepositoryTabs projects={tabs} select={selectTab} close={closeTab} remember={rememberEditor} />
        <button
          className="project-switch"
          title="Choose project"
          onPointerDown={rememberEditor}
          onClick={openProjects}
        >
          <span className="sr-only">Choose project</span>
          <Book />
          <span className="grow">
            <small>Repository</small>
            <span className="project-name">{project.fullName}</span>
          </span>
          <ChevronsUpDown />
        </button>
        <nav className="navigation" aria-label="Project sections">
          {pages.map((page) => {
            const Icon = icons[page]
            const selected =
              view.page === page && !['queue', 'drafts', 'new'].includes(view.screen ?? '')
            return (
              <button
                key={page}
                aria-current={selected ? 'page' : undefined}
                onClick={() => section(page)}
              >
                <Icon />
                {page}
                {selected && <Wing />}
              </button>
            )
          })}
        </nav>
        <button
          className="account"
          title="Projects and account"
          onPointerDown={rememberEditor}
          onClick={openProjects}
        >
          <span className="sr-only">Projects and account, @{session.who.login}</span>
          <Avatar person={session.who} />
          {(demo || session.mode === 'public') && (
            <strong className="account-mode">{demo ? 'Demo' : 'Public'}</strong>
          )}
          <span>{demo ? 'Alex · Demo' : who(session.who)}</span>
        </button>
        <div className="tools">
          <form className="find" role="search" onSubmit={submit}>
            <Search />
            <input
              ref={finder}
              data-return="find"
              type="search"
              value={search}
              maxLength={256}
              placeholder="Search issues & PRs"
              aria-label="Search issues and PRs"
              onChange={(e) => setSearch(e.target.value)}
            />
            {search ? (
              <IconButton
                icon={X}
                label="Clear search"
                onClick={() => {
                  setSearch('')
                  finder.current?.focus()
                  if (view.screen === 'search') back()
                }}
              />
            ) : (
              <kbd>/</kbd>
            )}
          </form>
          <div className="tool-actions">
            <IconButton
              icon={RefreshCw}
              label="Refresh"
              disabled={fetching > 0 || switching || verifying}
              onClick={refresh}
            />
            {session.mode !== 'public' && (
              <button
                className="utility"
                data-return="queue"
                aria-pressed={view.screen === 'queue'}
                onClick={() =>
                  view.screen === 'queue' ? back() : go({ page: view.page, screen: 'queue' })
                }
              >
                <Inbox />
                For me
              </button>
            )}
            <button
              className="utility"
              data-return="drafts"
              aria-label="Local drafts"
              aria-pressed={view.screen === 'drafts'}
              onClick={() =>
                view.screen === 'drafts' ? back() : go({ screen: 'drafts', page: view.page })
              }
            >
              <PenLine />
              Drafts
            </button>
            {project.issues && (
              <button
                className="secondary new-issue"
                title="New issue"
                aria-label="New issue"
                data-return="compose"
                onClick={() => view.screen !== 'new' && go({ page: 'Issues', screen: 'new' })}
              >
                <Plus />
                <span>New issue</span>
              </button>
            )}
            <SettingsButton open={settings} />
          </div>
        </div>
        <main className="reader" ref={main} tabIndex={-1} aria-label={project.fullName}>
          <div className={'article' + (view.screen === 'diff' ? ' full' : '')}>
            <Trouble error={error} retry={refresh} />
            {stale && (
              <p className="muted" role="status">
                Refresh failed. Showing saved results. Last access check at {checkedAt.toLocaleString()}.
              </p>
            )}
            {switching && <p role="status">Opening repository…</p>}
            <Content key={session.key + contentId(view)} view={view} />
          </div>
        </main>
        {!!toast && (
          <div role="status" className="toast">
            {toast}
          </div>
        )}
      </div>
      {unavailable && (
        <Modal title="Repository unavailable" close={() => setUnavailable(undefined)}>
          <Trouble error={unavailable.error} />
          <footer>
            <External url={unavailable.url} />
            <button className="primary" onClick={() => setUnavailable(undefined)}>
              Close
            </button>
          </footer>
        </Modal>
      )}
      {picker && (
        <Modal title="Choose a project" close={() => setPicker(false)} locked={switching}>
          <Picker
            session={session}
            update={update}
            select={goToProject}
            leave={() => {
              setPicker(false)
              leave()
            }}
            connect={demo || session.mode === 'public' ? connect : undefined}
          />
        </Modal>
      )}
    </Context.Provider>
  )
}
