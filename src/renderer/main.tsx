import { createRoot } from 'react-dom/client'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { Session, Startup, Preferences } from '../shared/model'
import { destination } from '../shared/model'
import { call } from './api'
import { Appearance } from './appearance'
import { Launch, LaunchFrame, Picker } from './launch'
import { flush, forget } from './work'
import { Loading, Modal, Trouble } from './ui'
import { AvatarSession } from './avatar'
import './base.css'
import './launch.css'
import './workspace.css'

const cache = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 60_000, refetchOnWindowFocus: false } },
})
const Workspace = lazy(async () => ({ default: (await import('./workspace')).Workspace }))
type Link = ReturnType<typeof destination>
function App() {
  const [startup, setStartup] = useState<Startup>()
  const [session, setSession] = useState<Session>()
  const [link, setLink] = useState<Link>()
  const [settings, setSettings] = useState(false)
  const [first, setFirst] = useState<'welcome' | 'access'>('welcome')
  const [error, setError] = useState<unknown>()
  const [notice, setNotice] = useState<unknown>()
  const [summary, setSummary] = useState<{ drafts: number; pending: number }>()
  const [leaving, setLeaving] = useState(false)
  const [locked, setLocked] = useState<'expired' | 'revoked'>()
  const [lockError, setLockError] = useState<unknown>()
  const [dark, setDark] = useState(window.matchMedia('(prefers-color-scheme: dark)').matches)
  const prefs = startup?.prefs
  const busy = useRef(false)
  const update = useCallback((next: Session) => {
    setSession((current) => (current?.key === next.key ? next : current))
  }, [])
  const replace = (next: Session, newLink?: Link) => {
    if (next.key !== session?.key) {
      if (
        session?.selected &&
        next.selected &&
        session.mode === next.mode &&
        session.who.id === next.who.id
      ) {
        const allowed = new Set(next.projects.map((project) => project.id))
        // Preserve only completed images for this account. Never carry item or draft data across tabs.
        cache.removeQueries({
          predicate: (query) => {
            if (query.state.status !== 'success') return true
            const [kind, , , id] = query.queryKey
            if (kind === 'avatar') return !query.state.data
            return kind !== 'logo' || typeof id !== 'number' || !allowed.has(id)
          },
        })
      } else cache.clear()
      forget()
    }
    setError(undefined)
    setSession(next)
    setLink(newLink)
  }
  const load = () => call('startup', {}).then(setStartup).catch(setError)
  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.layout = prefs?.layout || 'Sheet'
    root.dataset.dark = String(prefs?.theme === 'Dark' || (prefs?.theme !== 'Light' && dark))
    root.dataset.platform = startup?.platform
  }, [prefs, dark, startup?.platform])
  useEffect(() => {
    void load()
    const scheme = window.matchMedia('(prefers-color-scheme: dark)')
    const update = () => setDark(scheme.matches)
    scheme.addEventListener('change', update)
    const close = window.forkwing.onClose(async () => {
      if (busy.current) {
        window.forkwing.close(false)
        return
      }
      try {
        await flush()
        window.forkwing.close(true)
      } catch (e) {
        setNotice(e)
        window.forkwing.close(false)
      }
    })
    const showSettings = () => {
      if (!document.querySelector('dialog[open]')) setSettings(true)
    }
    const appearance = window.forkwing.settings(showSettings)
    const shortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key === ',') {
        event.preventDefault()
        showSettings()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => {
      scheme.removeEventListener('change', update)
      close()
      appearance()
      window.removeEventListener('keydown', shortcut)
    }
  }, [])
  useLayoutEffect(() => {
    const expired = (event: Event) => {
      const { detail } = event as CustomEvent<{ session: string; code: 'expired' | 'revoked' }>
      if (detail.session !== session?.key) return
      setSummary(undefined)
      setSettings(false)
      setNotice(undefined)
      setLocked(detail.code)
      cache.clear()
    }
    window.addEventListener('session-expired', expired)
    return () => window.removeEventListener('session-expired', expired)
  }, [session?.key])
  async function secureWork() {
    if (!session || !locked) return
    setLockError(undefined)
    try {
      await flush()
      if (locked === 'revoked' && session.selected && session.mode !== 'public') {
        const next = await call('detach', { session: session.key, repo: session.selected.id })
        replace(next)
      } else {
        await call('leave', { session: session.key, mode: 'keep' })
        forget()
        setSession(undefined)
        setLink(undefined)
        setFirst('access')
        setStartup((s) => s && { ...s, remember: false })
        setNotice(new Error('Access changed or expired. Reconnect to verify your account.'))
      }
      setLocked(undefined)
    } catch (e) {
      setLockError(e)
    }
  }
  useEffect(() => {
    if (locked) void secureWork()
  }, [locked])
  async function finish(mode: 'keep' | 'erase' | 'export', access = false) {
    if (!session) return
    setLeaving(true)
    try {
      await flush()
      if (!(await call('leave', { session: session.key, mode }))) return
      forget()
      cache.clear()
      setSummary(undefined)
      setSession(undefined)
      setLink(undefined)
      setError(undefined)
      setFirst(access ? 'access' : 'welcome')
      setStartup((s) => s && { ...s, remember: false })
    } catch (e) {
      setNotice(e)
    } finally {
      setLeaving(false)
    }
  }
  async function leave() {
    if (!session) return
    if (session.mode === 'demo' || session.mode === 'public') return finish('keep')
    try {
      await flush()
      setSummary(await call('summary', { session: session.key }))
    } catch (e) {
      setNotice(e)
    }
  }
  const appearance = () => setSettings(true)
  const setPrefs = (prefs: Preferences) => setStartup((s) => s && { ...s, prefs })
  if (locked)
    return (
      <div className="boot">
        {lockError ? (
          <Trouble error={lockError} retry={secureWork} />
        ) : (
          <Loading>Securing local drafts…</Loading>
        )}
      </div>
    )
  if (!startup)
    return (
      <div className="boot">
        {error ? <Trouble error={error} retry={load} /> : <Loading>Opening Forkwing…</Loading>}
      </div>
    )
  const picker = session && (
    <Picker
      session={session}
      update={update}
      leave={leave}
      select={async (name, parsed) => {
        await flush()
        replace(await call('select', { session: session.key, name }), parsed)
      }}
    />
  )
  return (
    <AvatarSession.Provider value={session}>
      {!session ? (
        <Launch startup={startup} onLogin={replace} settings={appearance} first={first} error={error} />
      ) : !session.selected ? (
        <LaunchFrame settings={appearance}>
          <h1>Choose a project</h1>
          {picker}
        </LaunchFrame>
      ) : (
        <Suspense
          fallback={
            <div className="boot">
              <Loading>Opening repository…</Loading>
            </div>
          }
        >
          <Workspace
            session={session}
            update={update}
            replace={replace}
            initialLink={link}
            leave={leave}
            connect={() => void finish('keep', true)}
            settings={appearance}
            busy={busy}
            layout={startup.prefs.layout}
          />
        </Suspense>
      )}
      {settings && <Appearance prefs={startup.prefs} set={setPrefs} close={() => setSettings(false)} />}
      {summary && (
        <Modal title="Sign out of Forkwing" locked={leaving} close={() => setSummary(undefined)}>
          <div className="stack">
            <p>
              Disconnect @{session?.who.login} and clear account access on this computer. Appearance
              stays the same. GitHub CLI keeps its own sign-in.
            </p>
            <p>
              Switching accounts keeps your workspace. Signing out also removes repository logos and open
              tabs. Draft exports do not include them.
            </p>
            {!!summary.drafts && (
              <p>
                You have {summary.drafts} saved {summary.drafts === 1 ? 'draft' : 'drafts'}
                {summary.pending ? ' including unconfirmed submissions' : ''}. Keep them encrypted for
                this account, or export a readable copy before removing them.
              </p>
            )}
            <button className="primary" disabled={leaving} onClick={() => finish('keep', true)}>
              {summary.drafts ? 'Keep drafts and switch account' : 'Switch account'}
            </button>
            {!!summary.drafts && (
              <button className="outline" disabled={leaving} onClick={() => finish('export')}>
                Export drafts and remove local data
              </button>
            )}
            <button className="danger" disabled={leaving} onClick={() => finish('erase')}>
              {summary.drafts ? 'Delete local drafts and sign out' : 'Sign out'}
            </button>
          </div>
        </Modal>
      )}
      {!!notice && (
        <Modal title="Forkwing" close={() => setNotice(undefined)}>
          <Trouble error={notice} />
          <footer>
            <button className="primary" onClick={() => setNotice(undefined)}>
              Close
            </button>
          </footer>
        </Modal>
      )}
    </AvatarSession.Provider>
  )
}
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={cache}>
    <App />
  </QueryClientProvider>,
)
