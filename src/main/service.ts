import { randomUUID } from 'node:crypto'
import {
  commands,
  type Handlers,
  type Input,
  type Op,
  type Reader,
  type Response,
  type Scope,
  type Target,
} from '../shared/contract'
import {
  Problem,
  temporaryFailure,
  type Action,
  type Project,
  type Receipt,
  type Session,
  type Work,
} from '../shared/model'
import { acknowledged, draftMatches, safeExternal, targetFor } from '../shared/validation'
import { Store, type Account, type Identity } from './store'
import { demoProjects, demoWho, sample, sampleQueue } from './samples'
import { cliRequest, coalesce, direct, type Request } from './transport'
import { DeviceFlow } from './device'
import { AccountReader } from './github/account'
import { GithubReader } from './github/reader'
import { fetchAvatar } from './github/avatar'
import { Publisher, type Confirmation } from './github/write'
import { Tasks, type Clients } from './assistant/tasks'

export type Platform = {
  clients?: Clients
  cli?: string
  bindCliWrite?: (login: string, project: Project, action: Action) => Promise<Request>
  clientId?: string
  open: (url: URL) => Promise<boolean>
  exportDrafts: (contents: string) => Promise<boolean>
}
type Context = {
  session: Session
  api?: AccountReader
  account: Account
  deferred?: Record<number, string>
  blocked?: 'expired' | 'revoked'
}
const stale = () => new Problem('cancelled', 'This view has been replaced. Reopen the project.')
const busy = () => new Problem('conflict', 'Wait for the current submission to finish.')
const changed = () => new Problem('conflict', 'The draft changed. Preview it again before sending.')
const resultUnknown = () =>
  new Problem('uncertain', 'This update may already be on GitHub. Check before sending again.')

// Use saved names only for a fresh CLI lookup. Only GitHub's verified projects supply tab labels.
function tabNames(ctx: Context, tabs = ctx.session.tabs, selected?: Project) {
  if (ctx.session.mode !== 'cli') return
  const known = new Map(ctx.session.projects.map((p) => [p.id, p]))
  if (selected) known.set(selected.id, selected)
  const names: Record<number, string> = {}
  for (const id of tabs) {
    const p = known.get(id)
    if (p && !p.private) names[id] = p.fullName
    else if (!p && ctx.deferred?.[id]) names[id] = ctx.deferred[id]
  }
  return names
}

function availableTabs(
  projects: Project[],
  tabs: number[] = [],
  active?: number,
  deferred?: Record<number, string>,
) {
  const allowed = new Set(projects.map((p) => p.id))
  const open = tabs.filter((id) => allowed.has(id) || deferred?.[id])
  if (active && !open.includes(active)) open.push(active)
  return open
}

export class Service {
  private readonly tasks: Tasks
  private current?: Context
  private generation = 0
  private writing = false
  private readonly checkingGrants = new WeakMap<Context, Promise<Session>>()
  private ticket?: {
    id: string
    action: Action
    session: string
    repo: number
    expires: number
    project: Project
    login: string
  }
  private handlers: Handlers
  constructor(
    private store: Store,
    private system: Platform,
    private device = new DeviceFlow(),
    private transport?: (identity: Identity | undefined) => Request,
  ) {
    this.tasks = new Tasks(
      system.clients,
      (i) => {
        this.idle()
        return this.context(i)
      },
      (i) => this.verify(i),
    )
    this.handlers = {
      agentStart: (i) => this.tasks.start(i),
      agentContext: (i) => this.tasks.choose(i),
      agentPreview: (i) => this.tasks.prepare(i),
      agentRun: (i) => this.tasks.run(i),
      agentStop: (i) => this.tasks.stop(i),
      startup: () => ({
        prefs: store.preferences(),
        cliAvailable: !!system.cli,
        clientId: system.clientId || store.preference('clientId'),
        remember: store.preference('resume') === 'yes',
        platform: process.platform,
      }),
      appearance: (p) => store.appearance(p),
      open: ({ url }) => {
        const target = safeExternal(url)
        if (!target) throw new Problem('denied', 'Only secure web links can be opened.')
        return this.system.open(target)
      },
      connect: (i) => this.connect(i),
      cancelConnect: () => {
        this.idle()
        this.generation++
        this.device.cancel()
      },
      device: ({ clientId }) => {
        this.begin()
        return this.device.start(clientId)
      },
      poll: async ({ attempt }) => {
        const version = this.generation
        const data = await this.device.poll(attempt)
        if (!data) return null
        this.check(version)
        const session = await this.login(
          { mode: 'device', id: 0, login: '', token: data.token, expires: data.expires },
          version,
        )
        this.store.setPreference('clientId', data.clientId)
        return session
      },
      projects: (i) => this.projects(i),
      verify: (i) => this.verify(i),
      detach: (i) => this.detach(i),
      select: (i) => this.select(i),
      closeTab: (i) => this.closeTab(i),
      avatar: async (i) => {
        const ctx = this.context(i)
        if (ctx.session.mode === 'demo') return null
        const image = await fetchAvatar(i.key)
        this.live(ctx)
        return image
      },
      logo: async (i) => {
        const ctx = this.context(i, false)
        const allowed = () => ctx.session.projects.some((p) => p.id === i.repo)
        if (!allowed()) throw stale()
        const value = await store.logo(ctx.account, i.repo)
        this.live(ctx)
        if (!allowed()) throw stale()
        return value
      },
      setLogo: (i) => {
        this.idle()
        const ctx = this.context(i)
        return store.setLogo(ctx.account, i.repo, i.image, () => this.live(ctx))
      },
      pin: (i) => this.pin(i),
      leave: (i) => this.leave(i),
      summary: async (i) => {
        const ctx = this.context(i)
        const data = await this.store.entries(ctx.account)
        this.live(ctx)
        return {
          drafts: data.reduce((n, d) => n + d.places.length, 0),
          pending: data.filter((d) => d.pendingPlace).length,
        }
      },
      queue: async (i) => {
        const ctx = this.context(i)
        if (ctx.session.mode === 'public')
          return { items: [], warnings: ['Connect GitHub to see work addressed to you.'] }
        if (!ctx.api) return sampleQueue()
        const queue = await ctx.api.queue(ctx.session)
        await ctx.api.assertSame(ctx.session)
        this.live(ctx)
        return queue
      },
      overview: (i) => this.read(i, (r) => r.overview(i)),
      commits: (i) => this.read(i, (r) => r.commits(i)),
      commit: (i) => this.read(i, (r) => r.commit(i)),
      list: (i) => this.read(i, (r) => r.list(i)),
      item: (i) => this.read(i, (r) => r.item(i)),
      linked: (i) => this.read(i, (r) => r.linked(i)),
      checks: (i) => this.read(i, (r) => r.checks(i)),
      runs: (i) => this.read(i, (r) => r.runs(i)),
      jobs: (i) => this.read(i, (r) => r.jobs(i)),
      releases: (i) => this.read(i, (r) => r.releases(i)),
      latest: (i) => this.read(i, (r) => r.latest(i)),
      contents: (i) => this.read(i, (r) => r.contents(i)),
      choices: (i) => this.read(i, (r) => r.choices(i)),
      diff: (i) => this.read(i, (r) => r.diff(i)),
      media: (i) => this.read(i, (r) => r.media(i)),
      load: async (i) => {
        const ctx = this.context(i)
        const work = await store.work(ctx.account, i)
        this.live(ctx)
        return work
      },
      save: (i) => {
        this.idle()
        return store.save(this.context(i, true, true).account, i, i.draft)
      },
      saved: async (i) => {
        const ctx = this.context(i)
        const entries = await store.entries(ctx.account, i.repo)
        this.live(ctx)
        return entries.map(({ number, kind, time, title, pendingPlace, places }) => ({
          places,
          number,
          kind,
          time,
          title,
          pendingPlace,
        }))
      },
      prepare: (i) => this.prepare(i),
      publish: (i) => this.exclusive(() => this.publish(i)),
      reconcile: (i) => this.exclusive(() => this.reconcile(i)),
      clearUncertainty: (i) =>
        this.exclusive(async () => {
          const ctx = this.context(i)
          return store.work(ctx.account, i, (w) => {
            if (w.pending?.time !== i.time) throw changed()
            return { draft: w.draft }
          })
        }),
    }
  }
  async invoke(op: string, input: unknown): Promise<Response<unknown>> {
    if (!Object.hasOwn(commands, op))
      return { ok: false, code: 'invalid', message: 'Unknown operation.' }
    const key = op as Op
    try {
      const parsed = commands[key].safeParse(input)
      if (!parsed.success)
        throw new Problem('invalid', 'Check the destination, length and required fields.')
      const handler = this.handlers[key] as (value: unknown) => unknown
      return { ok: true, value: await handler(parsed.data) }
    } catch (error) {
      if (
        error instanceof Problem &&
        (error.code === 'expired' || error.code === 'revoked') &&
        this.current &&
        typeof input === 'object' &&
        input &&
        'session' in input &&
        input.session === this.current.session.key
      ) {
        this.current.blocked = error.code
        this.tasks.stop()
        this.ticket = undefined
      }
      if (error instanceof Problem) return { ok: false, code: error.code, message: error.message }
      return { ok: false, code: 'failed', message: 'Could not finish this action. Try again.' }
    }
  }
  stopTasks() {
    this.tasks.stop()
  }
  get publishing() {
    return this.writing
  }
  private idle() {
    if (this.writing) throw busy()
  }
  private async exclusive<T>(fn: () => Promise<T>) {
    this.idle()
    this.tasks.stop()
    this.generation++
    this.writing = true
    try {
      return await fn()
    } finally {
      this.writing = false
    }
  }
  private context(
    input: { session: string; repo?: number },
    requireSelection = true,
    allowBlocked = false,
  ) {
    const current = this.current
    if (
      !current ||
      current.session.key !== input.session ||
      (requireSelection && input.repo !== undefined && current.session.selected?.id !== input.repo)
    )
      throw stale()
    if (current.blocked && !allowBlocked)
      throw new Problem(current.blocked, 'Reconnect to verify your access.')
    return current
  }
  private live(ctx: Context) {
    if (this.current !== ctx || ctx.blocked) throw stale()
  }
  private begin() {
    this.idle()
    this.tasks.stop()
    this.device.cancel()
    this.ticket = undefined
    this.current = undefined
    return ++this.generation
  }
  private check(n: number) {
    if (n !== this.generation) throw stale()
  }
  private async connect(input: Input<'connect'>) {
    const version = this.begin()
    if (input.mode === 'demo') {
      const account: Account = { mode: 'demo', id: demoWho.id }
      const { recent, pinned, last, tabs } = await this.store.index(account)
      const selected = demoProjects.find((p) => p.id === last) ?? demoProjects[0]
      this.check(version)
      const session: Session = {
        key: randomUUID(),
        mode: 'demo',
        who: demoWho,
        projects: demoProjects,
        selected,
        tabs: availableTabs(demoProjects, tabs, selected.id),
        recent,
        pinned,
        notices: [],
      }
      this.current = { session, account }
      return session
    }
    if (input.mode === 'public') {
      const api = new AccountReader(this.transport?.(undefined) ?? coalesce(direct()), 'public')
      const who = await api.identify()
      const project = await api.project(input.name)
      this.check(version)
      const session: Session = {
        key: randomUUID(),
        mode: 'public',
        who,
        projects: [project],
        selected: project,
        tabs: [project.id],
        pinned: [],
        recent: [],
        notices: [],
      }
      this.current = { session, api, account: { mode: 'public', id: who.id } }
      return session
    }
    const identity: Identity | undefined =
      input.mode === 'resume' ? await this.store.identity() : { mode: 'cli', id: 0, login: '' }
    if (!identity) throw new Problem('expired', 'Sign in to GitHub again.')
    return this.login(identity, version, input.mode === 'resume')
  }
  private async login(identity: Identity, version: number, resume = false) {
    this.check(version)
    if (identity.mode === 'cli' && !this.system.cli)
      throw new Problem('missing', 'Install GitHub CLI and sign in first, or use a GitHub App.')
    if (identity.mode === 'device' && !identity.token)
      throw new Problem('expired', 'Connect your GitHub App again.')
    const send =
      this.transport?.(identity) ??
      (identity.mode === 'cli' ? cliRequest(this.system.cli!) : direct(identity.token, identity.expires))
    const api = new AccountReader(coalesce(send), identity.mode)
    const who = await api.identify()
    if (identity.id && who.id !== identity.id)
      throw new Problem('expired', 'GitHub is using a different account. Confirm the new connection.')
    this.check(version)
    const account = { mode: identity.mode, id: who.id }
    const { last, pinned, recent, tabs, tabNames: savedNames } = await this.store.index(account)
    const { projects, notices, deferred } = await api.list(savedNames)
    const session: Session = {
      mode: identity.mode,
      who,
      projects,
      notices,
      tabs: availableTabs(projects, tabs, undefined, deferred),
      key: randomUUID(),
      pinned,
      recent,
    }
    if (resume && last) {
      const p = projects.find((r) => r.id === last)
      let temporary = false
      if (p) {
        try {
          const selected = await api.project(p.fullName, last)
          if (selected.private !== p.private)
            throw new Problem('changed', 'Repository visibility changed.')
          session.selected = selected
          session.tabs = availableTabs(projects, tabs, last, deferred)
        } catch (error) {
          if (temporaryFailure(error)) temporary = true
          else if (!(error instanceof Problem) || !['missing', 'denied', 'changed'].includes(error.code))
            throw error
        }
      }
      if (temporary) notices.push('Your last project is temporarily unavailable. Try opening it again.')
      else if (!session.selected && (p || !savedNames?.[last]))
        notices.push('Your last project is no longer available. Choose another repository.')
    }
    await api.assertSame(session)
    this.check(version)
    await this.store.remember({ ...identity, id: who.id, login: who.login }, () => this.check(version))
    this.check(version)
    this.store.setPreference('resume', 'yes')
    this.current = { session, api, account, deferred }
    return session
  }
  private async projects(input: Input<'projects'>) {
    this.idle()
    const ctx = this.context(input)
    if (!ctx.api || ctx.session.mode === 'public') return ctx.session
    const { deferred, ...list } = await ctx.api.list(tabNames(ctx), ctx.session.selected?.id)
    await ctx.api.assertSame(ctx.session)
    this.live(ctx)
    this.idle()
    const selected = list.projects.find((p) => p.id === ctx.session.selected?.id)
    if (ctx.session.selected && !selected)
      throw new Problem('revoked', 'This repository is no longer available to this connection.')
    const session = {
      ...ctx.session,
      ...list,
      selected,
      tabs: availableTabs(list.projects, ctx.session.tabs, undefined, deferred),
    }
    this.current = { ...ctx, session, deferred }
    return session
  }
  private verify(input: Scope) {
    this.idle()
    const ctx = this.context(input)
    if (ctx.session.mode !== 'device') return this.refreshAccess(ctx)
    const active = this.checkingGrants.get(ctx)
    if (active) return active
    const check = this.refreshAccess(ctx).finally(() => this.checkingGrants.delete(ctx))
    this.checkingGrants.set(ctx, check)
    return check
  }
  private async refreshAccess(ctx: Context) {
    const { api, session } = ctx
    if (!api) return session
    const original = session.selected!
    await api.assertSame(session)
    let selected: Project
    try {
      if (session.mode === 'device') {
        const { projects, notices } = await api.list()
        this.live(ctx)
        this.idle()
        ctx.session = {
          ...ctx.session,
          projects,
          notices,
          tabs: availableTabs(projects, ctx.session.tabs),
        }
      }
      selected = await api.project(original.fullName, original.id)
    } catch (error) {
      this.live(ctx)
      if (error instanceof Problem && ['denied', 'missing', 'changed'].includes(error.code))
        throw new Problem('revoked', 'This repository is no longer available to this connection.')
      throw error
    }
    this.live(ctx)
    this.idle()
    if (selected.private !== original.private)
      throw new Problem(
        'revoked',
        'Repository visibility changed. Choose the project again before continuing.',
      )
    ctx.session = {
      ...ctx.session,
      selected,
      projects: ctx.session.projects.map((p) => (p.id === selected.id ? selected : p)),
    }
    return ctx.session
  }
  private detach(input: Scope) {
    this.idle()
    const ctx = this.context(input, true, true)
    if (ctx.blocked !== 'revoked') throw stale()
    const session = {
      ...ctx.session,
      key: randomUUID(),
      selected: undefined,
      tabs: ctx.session.tabs.filter((id) => id !== input.repo),
      projects: ctx.session.projects.filter((p) => p.id !== input.repo),
      notices: ['This repository is no longer available. Choose another project or refresh access.'],
    }
    this.current = { ...ctx, session, blocked: undefined }
    this.ticket = undefined
    return session
  }
  private async select(input: Input<'select'>) {
    this.idle()
    const ctx = this.context(input)
    const version = ++this.generation
    const { session: previous, api, account } = ctx
    const match = previous.projects.find((p) => p.fullName.toLowerCase() === input.name.toLowerCase())
    if (!match && (previous.mode === 'device' || previous.mode === 'demo'))
      throw new Problem(
        'denied',
        'This project is not connected. Check installation access or try another repository.',
      )
    const project = api ? await api.project(input.name, match?.id) : match!
    if (api) await api.assertSame(previous)
    const verifying = this.checkingGrants.get(ctx)
    if (verifying) await verifying
    const recent = [project.id, ...previous.recent.filter((id) => id !== project.id)].slice(0, 12)
    const nextTabs = () =>
      availableTabs(
        ctx.session.projects,
        ctx.session.tabs.filter((id) => !input.closeCurrent || id !== previous.selected?.id),
        project.id,
        ctx.deferred,
      )
    const prepareSwitch = () => {
      this.check(version)
      this.live(ctx)
      const current = ctx.session
      const selected = { ...project }
      if (current.mode === 'device') {
        // A later verification may have started while storage was encrypting.
        if (this.checkingGrants.has(ctx))
          throw new Problem(
            'conflict',
            'Repository permissions are being refreshed. Try opening the project again.',
          )
        const grant = current.projects.find((p) => p.id === project.id)
        if (!grant || grant.fullName !== project.fullName || grant.private !== project.private)
          throw new Problem('denied', 'Project access changed while switching. Refresh your projects.')
        selected.canIssue = grant.canIssue
        selected.canReview = grant.canReview
        selected.triage = project.triage && grant.canIssue && (grant === match || grant.triage)
      }
      const session = {
        ...current,
        key: randomUUID(),
        selected,
        tabs: nextTabs(),
        projects: [selected, ...current.projects.filter((p) => p.id !== selected.id)],
        recent,
      }
      return () => {
        this.tasks.stop()
        this.current = { ...ctx, session }
        this.ticket = undefined
      }
    }
    if (previous.mode === 'public') prepareSwitch()()
    else
      await this.store.index(
        account,
        (i) => {
          const tabs = nextTabs()
          return { ...i, last: project.id, tabs, tabNames: tabNames(ctx, tabs, project), recent }
        },
        prepareSwitch,
      )
    this.check(version)
    return this.current!.session
  }
  private async closeTab(input: Input<'closeTab'>) {
    this.idle()
    const ctx = this.context(input)
    if (input.repo === input.id || !ctx.session.tabs.includes(input.id)) throw stale()
    const version = ++this.generation
    const remaining = () => ctx.session.tabs.filter((id) => id !== input.id)
    const commit = () => {
      this.check(version)
      this.live(ctx)
      return () => {
        ctx.session = { ...ctx.session, tabs: remaining() }
      }
    }
    if (ctx.session.mode === 'public') commit()()
    else
      await this.store.index(
        ctx.account,
        (i) => {
          const tabs = remaining()
          return { ...i, tabs, tabNames: tabNames(ctx, tabs) }
        },
        commit,
      )
    return ctx.session
  }
  private async pin(input: Input<'pin'>) {
    this.idle()
    const ctx = this.context(input, false)
    if (!ctx.session.projects.some((p) => p.id === input.repo)) throw stale()
    const { pinned } = await this.store.index(ctx.account, (index) => ({
      ...index,
      pinned: index.pinned.includes(input.repo)
        ? index.pinned.filter((id) => id !== input.repo)
        : [input.repo, ...index.pinned],
    }))
    this.live(ctx)
    ctx.session = { ...ctx.session, pinned }
    return ctx.session
  }
  private async leave(input: Input<'leave'>) {
    this.idle()
    const ctx = this.context(input, true, true)
    this.tasks.stop()
    if (ctx.blocked && input.mode !== 'keep') throw stale()
    if (input.mode === 'export') {
      const data = await this.store.entries(ctx.account)
      if (
        !(await this.system.exportDrafts(
          JSON.stringify({ account: ctx.session.who.login, drafts: data }, null, 2),
        ))
      )
        return false
      this.live(ctx)
    }
    if (ctx.api && ctx.session.mode !== 'public') {
      await this.store.forget(ctx.account, input.mode !== 'keep')
      this.store.setPreference('resume', 'no')
    }
    if (this.current !== ctx) throw stale()
    this.begin()
    return true
  }
  private async read<T>(input: Scope, fn: (repo: Reader) => Promise<T>) {
    const ctx = this.context(input)
    const { session, api } = ctx
    if (!api) return fn(sample)
    const selected = session.selected!
    const reader = new GithubReader(api.send, selected, session.who)
    const result = await fn(reader)
    if (session.mode === 'cli') await api.assertSame(session)
    this.live(ctx)
    return result
  }
  private async prepare(i: Input<'prepare'>) {
    this.idle()
    const ctx = this.context(i)
    const { session, api } = ctx
    if (!api || session.mode === 'public') throw new Problem('denied', 'This session cannot publish.')
    const work = await this.store.work(ctx.account, targetFor(i, i.action))
    this.live(ctx)
    if (work.pending) throw resultUnknown()
    if (!draftMatches(work.draft, i.action)) throw changed()
    const ticket = randomUUID()
    this.ticket = {
      id: ticket,
      login: session.who.login,
      project: session.selected!,
      session: i.session,
      repo: i.repo,
      action: i.action,
      expires: Date.now() + 300_000,
    }
    return { ticket, action: i.action, login: session.who.login, project: session.selected! }
  }
  private async authorized(
    ctx: Context,
    submission?: { action: Action; project: Project; login: string },
  ): Promise<Publisher> {
    let { api, session } = ctx
    if (!api || !session.selected || session.mode === 'public')
      throw new Problem('denied', 'This session cannot publish.')
    await api.assertSame(session)
    if (submission) {
      if (
        submission.project.private !== session.selected.private ||
        submission.project.fullName !== session.selected.fullName ||
        submission.login !== session.who.login
      )
        throw new Problem(
          'changed',
          'The account or audience changed. Check a new preview before sharing.',
        )
      if (session.mode === 'cli') {
        if (!this.system.bindCliWrite)
          throw new Problem('denied', 'Reconnect with GitHub App to publish.')
        const send = await this.system.bindCliWrite(
          submission.login,
          submission.project,
          submission.action,
        )
        this.live(ctx)
        api = new AccountReader(send, 'cli')
        await api.assertSame(session)
      }
    }
    if (session.mode === 'device') await api.list()
    const project = await api.project(session.selected.fullName, session.selected.id)
    if (project.private !== (submission?.project.private ?? session.selected.private))
      throw new Problem('changed', 'Repository visibility changed. Reopen it before sharing anything.')
    return new Publisher(api.send, { ...session, selected: project })
  }
  private async publish(i: Input<'publish'>) {
    const ctx = this.context(i)
    const ticket = this.ticket
    this.ticket = undefined
    if (
      !ticket ||
      ticket.id !== i.ticket ||
      ticket.session !== i.session ||
      ticket.repo !== i.repo ||
      ticket.expires < Date.now()
    )
      throw new Problem('conflict', 'Preview expired. Check your draft and preview again.')
    const { action } = ticket
    const target = targetFor(i, action)
    const publisher = await this.authorized(ctx, ticket)
    const pending = await publisher.preflight(action)
    await publisher.checkRevision(action)
    await ctx.api!.assertSame(ctx.session)
    this.live(ctx)
    await this.store.work(ctx.account, target, (work) => {
      if (work.pending) throw resultUnknown()
      if (!draftMatches(work.draft, action)) throw changed()
      return { ...work, pending }
    })
    let confirmed: Confirmation
    try {
      this.live(ctx)
      confirmed = await publisher.execute(action)
    } catch (error) {
      if (!(error instanceof Problem) || error.code === 'uncertain') throw resultUnknown()
      await this.store.work(ctx.account, target, ({ draft }) => ({ draft }))
      throw error
    }
    return this.ack(ctx.account, target, confirmed, action)
  }
  private async ack(
    account: Account,
    target: Target,
    confirmed: Confirmation,
    action: Action,
  ): Promise<Receipt> {
    try {
      const { draft } = await this.store.work(account, target, (w) => ({
        draft: acknowledged(w.draft, action),
      }))
      return { ...confirmed, draft, confirmed: true, message: 'Confirmed by GitHub.' }
    } catch {
      throw resultUnknown()
    }
  }
  private async reconcile(input: Input<'reconcile'>): Promise<Receipt> {
    const ctx = this.context(input)
    const work: Work = await this.store.work(ctx.account, input)
    if (!work.pending) throw new Problem('invalid', 'No update to verify.')
    const publisher = await this.authorized(ctx)
    const confirmed = await publisher.reconcile(work.pending)
    if (ctx.session.mode === 'cli') await ctx.api!.assertSame(ctx.session)
    this.live(ctx)
    if (confirmed) return this.ack(ctx.account, input, confirmed, work.pending.action)
    return {
      number: input.number,
      confirmed: false,
      draft: work.draft,
      message: 'No exact match yet. Check GitHub manually before trying again.',
    }
  }
}
