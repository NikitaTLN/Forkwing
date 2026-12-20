import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ArrowRight, LockKeyhole, Pin, RefreshCw } from 'lucide-react'
import { ProjectMark } from './projects'
import { call } from './api'
import { destination, type Session, type Startup } from '../shared/model'
import type { Input, Outputs } from '../shared/contract'
import {
  Artwork,
  Avatar,
  Back,
  External,
  Hint,
  IconButton,
  Loading,
  Next,
  Segment,
  SettingsButton,
  Trouble,
  who,
} from './ui'

type Link = ReturnType<typeof destination>
type Start = 'welcome' | 'access' | 'device' | 'public'
type LaunchProps = {
  startup: Startup
  onLogin: (session: Session, dest?: Link) => void
  settings: () => void
  first: Start
  error?: unknown
}
export function LaunchFrame({
  children,
  settings,
  back,
}: {
  children: ReactNode
  settings: () => void
  back?: () => void
}) {
  return (
    <div className="launch">
      <Artwork />
      <main className="launch-main">
        <div className="launch-controls">
          {back ? <Back go={back} /> : <span />}
          <SettingsButton open={settings} />
        </div>
        <div className="launch-content">{children}</div>
      </main>
    </div>
  )
}
export function Launch({ startup, onLogin, settings, first, error: initialError }: LaunchProps) {
  const [step, setStep] = useState<Start>(first)
  const [error, setError] = useState(initialError)
  const [busy, setBusy] = useState(false)
  const [client, setClient] = useState(startup.clientId ?? '')
  const [method, setMethod] = useState<'GitHub CLI' | 'GitHub App'>(
    startup.cliAvailable && !startup.clientId ? 'GitHub CLI' : 'GitHub App',
  )
  const [code, setCode] = useState<Outputs['device']>()
  const [url, setUrl] = useState('')
  const serial = useRef(0)
  const focus = useRef<HTMLHeadingElement>(null)
  function change(to: Start) {
    serial.current++
    setBusy(false)
    setError(undefined)
    setCode(undefined)
    setStep(to)
    void call('cancelConnect', {})
  }
  async function connect(data: Input<'connect'>, link?: Link) {
    const id = ++serial.current
    setBusy(true)
    setError(undefined)
    try {
      const session = await call('connect', data)
      if (serial.current === id) onLogin(session, link)
    } catch (e) {
      if (serial.current === id) setError(e)
    } finally {
      if (serial.current === id) setBusy(false)
    }
  }
  useEffect(() => {
    if (startup.remember && first === 'welcome' && !initialError) void connect({ mode: 'resume' })
    return () => {
      serial.current++
    }
  }, [])
  useEffect(() => {
    focus.current?.focus({ preventScroll: true })
  }, [step])
  useEffect(() => {
    if (!code) return
    const id = serial.current
    let timer: number
    async function poll() {
      if (!code || id !== serial.current) return
      try {
        const session = await call('poll', { attempt: code.attempt })
        if (id !== serial.current) return
        if (session) onLogin(session)
        else timer = window.setTimeout(poll, 1000)
      } catch (e) {
        if (id === serial.current) {
          setError(e)
          setCode(undefined)
          setStep('access')
        }
      }
    }
    timer = window.setTimeout(poll, 1000)
    return () => clearTimeout(timer)
  }, [code])
  async function authorize(e: FormEvent) {
    e.preventDefault()
    if (method === 'GitHub CLI') return connect({ mode: 'cli' })
    const id = ++serial.current
    setBusy(true)
    setError(undefined)
    try {
      const next = await call('device', { clientId: client.trim() })
      if (id === serial.current) {
        setStep('device')
        setCode(next)
      }
    } catch (cause) {
      if (id === serial.current) setError(cause)
    } finally {
      if (id === serial.current) setBusy(false)
    }
  }
  function browse(e: FormEvent) {
    e.preventDefault()
    const parsed = destination(url)
    if (!parsed)
      return setError(
        new Error('Enter owner/repository or paste a GitHub repository, issue or pull request link.'),
      )
    void connect({ mode: 'public', name: parsed.repo }, parsed)
  }
  const labels = {
    welcome: 'Open a project',
    access: 'Connect GitHub',
    device: 'Finish in your browser',
    public: 'Open a public project',
  }
  return (
    <LaunchFrame
      settings={settings}
      back={step !== 'welcome' ? () => change(step === 'device' ? 'access' : 'welcome') : undefined}
    >
      <h1 tabIndex={-1} ref={focus}>
        {labels[step]}
      </h1>
      {step === 'welcome' && (
        <>
          <p>Follow issues, see what a change does and review it with your team on GitHub.</p>
          {!busy && (
            <div className="launch-buttons">
              <button className="primary" onClick={() => change('access')}>
                Connect GitHub <ArrowRight />
              </button>
              <button className="outline" onClick={() => connect({ mode: 'demo' })}>
                Try a sample project
              </button>
            </div>
          )}
          {!busy && (
            <>
              <small>No account needed for the sample.</small>
              <div className="launch-links">
                <button className="link" onClick={() => change('public')}>
                  Browse a public repository
                </button>
                {startup.remember && (
                  <button className="link" onClick={() => connect({ mode: 'resume' })}>
                    Reconnect
                  </button>
                )}
              </div>
            </>
          )}
        </>
      )}
      {step === 'access' && (
        <>
          <p>
            Read files, issues, PRs, checks and releases. You’ll preview and confirm each post before
            anyone else can see it.
          </p>
          {startup.cliAvailable && (
            <Segment
              label="Connection"
              values={['GitHub CLI', 'GitHub App']}
              value={method}
              onChange={(v) => {
                setMethod(v)
                setError(undefined)
              }}
            />
          )}
          <form onSubmit={authorize}>
            {method === 'GitHub CLI' ? (
              <>
                <p>
                  Continue with the account signed in to GitHub CLI on this computer. Forkwing can access
                  its repositories, including private projects.
                </p>
                <details>
                  <summary>Which account will I use?</summary>
                  <p>
                    Forkwing reads through <code>gh api</code>. You’ll see the account before choosing a
                    project. Each publication asks for permission to use that account’s token once. To
                    switch accounts, run <code>gh auth switch</code> in a terminal and reconnect. If you
                    haven’t signed in, run <code>gh auth login</code>.
                  </p>
                </details>
              </>
            ) : (
              <>
                <p>
                  {startup.clientId
                    ? 'GitHub will ask you to confirm the account and permissions in your browser.'
                    : 'This build needs a GitHub App to connect by browser. You can also read a public project without signing in.'}
                </p>
                <details open={!startup.clientId}>
                  <summary>
                    {startup.clientId ? 'Use your own GitHub App' : 'Set up a GitHub App'}
                  </summary>
                  <label>
                    GitHub App client ID
                    <input
                      type="text"
                      value={client}
                      onChange={(e) => setClient(e.target.value)}
                      onInvalid={(e) => {
                        const details = e.currentTarget.closest('details')
                        if (details) details.open = true
                      }}
                      required
                      minLength={5}
                      maxLength={32}
                      pattern="(?!gh\w_|github_pat_)[\w.\-]{5,32}"
                      title="Enter the public client ID only. Never enter a secret or token."
                      spellCheck={false}
                      autoComplete="off"
                      placeholder="Public client ID"
                    />
                  </label>
                  <p>
                    Use the public client ID from{' '}
                    <External url="https://github.com/settings/apps">your GitHub App settings</External>.
                    Enable device flow and install it on selected repositories. Keep the client secret
                    private.
                  </p>
                  <p>
                    Allow read access to Contents, Issues, Pull requests, Checks, Commit statuses and
                    Actions. Only grant write access to Issues or Pull requests if you plan to publish.
                  </p>
                </details>
                {!startup.cliAvailable && (
                  <small>
                    Already using GitHub CLI? Install it in the default location, sign in and restart
                    Forkwing.
                  </small>
                )}
              </>
            )}
            <div className="launch-buttons">
              <button className="primary" disabled={busy || (method === 'GitHub App' && !client.trim())}>
                {method === 'GitHub CLI' ? 'Use GitHub CLI' : 'Continue to GitHub'}
                <ArrowRight />
              </button>
            </div>
          </form>
          {!busy && (
            <div className="launch-links">
              <button className="link" onClick={() => change('public')}>
                Browse a public repository
              </button>
              <button className="link" onClick={() => connect({ mode: 'demo' })}>
                Try a sample project instead
              </button>
            </div>
          )}
        </>
      )}
      {step === 'device' && code && (
        <>
          <p>Enter this one-time code at GitHub. Confirm the account and permissions in your browser.</p>
          <code className="code">{code.userCode}</code>
          <p>Expires at {new Date(code.expires).toLocaleTimeString()}.</p>
          <div className="launch-buttons">
            <button
              className="primary"
              onClick={() =>
                void call('open', { url: 'https://github.com/login/device' }).catch(setError)
              }
            >
              Open github.com/login/device <ArrowRight />
            </button>
            <button className="outline" onClick={() => change('access')}>
              Cancel
            </button>
          </div>
          <Loading>Waiting for GitHub approval…</Loading>
        </>
      )}
      {step === 'public' && (
        <>
          <p>
            Read a public project on GitHub without signing in. GitHub limits anonymous requests. You can
            connect an account to publish.
          </p>
          <form onSubmit={browse}>
            <label>
              Repository or GitHub link
              <input
                type="text"
                required
                autoFocus
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="owner/repository"
                spellCheck={false}
              />
            </label>
            <div className="launch-buttons">
              <button className="primary" disabled={busy}>
                Open project <ArrowRight />
              </button>
            </div>
          </form>
        </>
      )}
      {busy && (
        <>
          <Loading>Opening your project…</Loading>
          <button className="link" onClick={() => change('welcome')}>
            Cancel
          </button>
        </>
      )}
      <Trouble error={error} />
    </LaunchFrame>
  )
}

type PickerProps = {
  session: Session
  update: (s: Session) => void
  select: (name: string, link?: Link) => Promise<void>
  leave: () => void
  connect?: () => void
}
export function Picker({ session, update, select, leave, connect }: PickerProps) {
  const [search, setSearch] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const demo = session.mode === 'demo'
  async function run(task: () => Promise<void>) {
    if (busy) return
    setError(undefined)
    setBusy(true)
    try {
      await task()
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  const parsed = destination(search)
  const { pinned, recent } = session
  const rank = (id: number) =>
    pinned.includes(id) ? -1 : recent.includes(id) ? recent.indexOf(id) : 100
  const visible = session.projects
    .filter((p) => p.fullName.toLowerCase().includes((parsed?.repo ?? search.trim()).toLowerCase()))
    .sort((a, b) => rank(a.id) - rank(b.id) || b.updated.localeCompare(a.updated))
  const [limit, setLimit] = useState(40)
  return (
    <>
      <div className="profile">
        <Avatar person={session.who} />
        <span className="grow">
          {who(session.who)}
          {demo ? ' · Demo' : session.mode === 'public' ? '' : ' · @' + session.who.login}
        </span>
        {!demo && session.mode !== 'public' && (
          <IconButton
            icon={RefreshCw}
            label="Refresh projects"
            disabled={busy}
            onClick={() => run(async () => update(await call('projects', { session: session.key })))}
          />
        )}
      </div>
      {session.notices.map((n, i) => (
        <Hint key={i}>{n}</Hint>
      ))}
      <form
        className="picker-search"
        onSubmit={(e) => {
          e.preventDefault()
          const name = parsed?.repo ?? visible[0]?.fullName
          if (name) void run(() => select(name, parsed))
        }}
      >
        <input
          type="search"
          aria-label="Find a repository"
          placeholder="Find a repository or paste a GitHub link"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setLimit(40)
          }}
        />
      </form>
      <Trouble error={error} />
      {busy && <Loading>Checking access…</Loading>}
      <div className="project-list">
        {visible.slice(0, limit).map((p) => (
          <div key={p.id} className="item">
            <button
              disabled={busy}
              onClick={() =>
                run(() =>
                  select(
                    p.fullName,
                    parsed?.repo.toLowerCase() === p.fullName.toLowerCase() ? parsed : undefined,
                  ),
                )
              }
            >
              <ProjectMark session={session} project={p} />
              <span className="grow">
                {p.fullName}
                <small>
                  {recent.includes(p.id) ? 'Recent · ' : ''}
                  {p.description || p.defaultBranch}
                </small>
              </span>
              {p.private && <LockKeyhole aria-label="Private" />}
              <Next />
            </button>
            {session.mode !== 'public' && (
              <IconButton
                icon={Pin}
                label={(pinned.includes(p.id) ? 'Unpin ' : 'Pin ') + p.fullName}
                aria-pressed={pinned.includes(p.id)}
                disabled={busy}
                onClick={() =>
                  run(async () => update(await call('pin', { session: session.key, repo: p.id })))
                }
              />
            )}
          </div>
        ))}
        {visible.length > limit && (
          <button className="link" onClick={() => setLimit((n) => n + 40)}>
            Show more repositories
          </button>
        )}
        {!visible.length &&
          (parsed && !demo ? (
            <button
              className="link"
              disabled={busy}
              onClick={() => run(() => select(parsed.repo, parsed))}
            >
              Open {parsed.repo} <ArrowRight />
            </button>
          ) : (
            <p>
              {search
                ? 'No matching repositories.'
                : 'No accessible repositories. Check your installation or try a different account.'}
            </p>
          ))}
      </div>
      <div className="row">
        {connect && (
          <button className="link" disabled={busy} onClick={connect}>
            Connect GitHub
          </button>
        )}
        <button className="link subtle" disabled={busy} onClick={leave}>
          {demo
            ? 'Exit demo'
            : session.mode === 'public'
              ? 'Close project'
              : 'Switch account or sign out'}
        </button>
      </div>
    </>
  )
}
