import { DatabaseSync } from 'node:sqlite'
import {
  Problem,
  defaults,
  draftPlaces,
  actionPlace,
  placeKey,
  emptyDraft,
  hasText,
  type Draft,
  type Mode,
  type Preferences,
  type SavedWork,
  type Work,
} from '../shared/model'
import { workKey } from '../shared/validation'
import type { Target } from '../shared/contract'

export type Identity = {
  mode: 'cli' | 'device'
  login: string
  id: number
  token?: string
  expires?: number
}
export type Cipher = {
  encrypt: (plain: string) => Promise<Buffer>
  decrypt: (data: Buffer) => Promise<string>
}
// A selection can couple its in-memory change to the successful SQLite write.
type Guard = () => void | (() => void)
type RecordData = Work & { time: string }
type Index = {
  last?: number
  tabs?: number[]
  tabNames?: Record<number, string>
  pinned: number[]
  recent: number[]
}
export type Account = { mode: Mode; id: number }
export const namespace = (account: Account) =>
  account.mode === 'demo' ? 'sample' : account.mode === 'public' ? 'public' : 'user/' + account.id

// All account data, including the repository list and draft text, stays encrypted.
// Only numeric identifiers and preference names are used as database keys.
export class Store {
  private db: DatabaseSync
  private tail: Promise<unknown> = Promise.resolve()
  constructor(
    path: string,
    private cipher: Cipher,
  ) {
    this.db = new DatabaseSync(path)
    this.db.exec('PRAGMA secure_delete = ON; PRAGMA busy_timeout=2000;')
    const version = this.db.prepare('PRAGMA user_version').get()?.user_version
    if (version === 0)
      this.db.exec(`BEGIN;
      CREATE TABLE prefs (name TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE vault (account TEXT NOT NULL, name TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY(account,name));
      PRAGMA user_version=1;
      COMMIT;`)
    else if (version !== 1)
      throw new Problem('storage', 'This profile needs a newer version of Forkwing.')
  }

  private serial<T>(work: () => Promise<T>): Promise<T> {
    const next = this.tail.then(work).catch((error) => {
      if (error instanceof Problem) throw error
      throw new Problem(
        'storage',
        'Could not save or unlock the local profile. Keep this window open and retry.',
      )
    })
    this.tail = next.catch(() => {})
    return next
  }

  async idle() {
    await this.tail
  }
  close() {
    this.db.close()
  }
  preference(name: string) {
    return this.db.prepare('SELECT value FROM prefs WHERE name = ?').get(name)?.value as
      string | undefined
  }
  setPreference(name: string, value: string) {
    this.db.prepare('INSERT OR REPLACE INTO prefs VALUES (?, ?)').run(name, value)
  }
  preferences(): Preferences {
    const layout = this.preference('layout'),
      theme = this.preference('theme')
    return {
      layout: layout === 'Index' ? 'Index' : defaults.layout,
      theme: theme === 'Dark' || theme === 'Light' ? theme : defaults.theme,
    }
  }
  appearance({ layout, theme }: Preferences) {
    this.setPreference('layout', layout)
    this.setPreference('theme', theme)
    return this.preferences()
  }

  private async get<T>(account: string, name: string) {
    const row = this.db.prepare('SELECT data FROM vault WHERE account=? AND name=?').get(account, name)
    if (!row) return
    return JSON.parse(await this.cipher.decrypt(Buffer.from(row.data as Uint8Array))) as T
  }
  private async put(account: string, name: string, value: unknown, guard?: Guard) {
    const encrypted = await this.cipher.encrypt(JSON.stringify(value))
    const committed = guard?.()
    this.db.prepare('INSERT OR REPLACE INTO vault VALUES (?,?,?)').run(account, name, encrypted)
    committed?.()
  }
  identity() {
    return this.serial(() => this.get<Identity>('connection', 'identity'))
  }
  remember(auth: Identity, guard?: () => void) {
    return this.serial(() => this.put('connection', 'identity', auth, guard))
  }
  forget(account: Account, erase: boolean) {
    return this.serial(async () => {
      this.db.exec('BEGIN')
      try {
        this.db.prepare('DELETE FROM vault WHERE account=?').run('connection')
        if (erase) this.db.prepare('DELETE FROM vault WHERE account=?').run(namespace(account))
        this.db.exec('COMMIT')
      } catch (error) {
        this.db.exec('ROLLBACK')
        throw error
      }
    })
  }
  index(account: Account, next?: (index: Index) => Index, guard?: Guard) {
    return this.serial(async () => {
      const key = namespace(account)
      const current = (await this.get<Index>(key, 'index')) ?? { pinned: [], recent: [] }
      if (!next) return current
      const value = next(current)
      await this.put(key, 'index', value, guard)
      return value
    })
  }
  logo(account: Account, repo: number) {
    return this.serial(async () => (await this.get<string>(namespace(account), 'logo:' + repo)) ?? null)
  }
  setLogo(account: Account, repo: number, image: string | null, guard: Guard) {
    return this.serial(async () => {
      const owner = namespace(account)
      const key = 'logo:' + repo
      if (image) return this.put(owner, key, image, guard)
      guard()
      this.db.prepare('DELETE FROM vault WHERE account=? AND name=?').run(owner, key)
    })
  }
  work(account: Account, target: Target, change?: (current: Work) => Work) {
    return this.serial(async () => {
      const key = namespace(account),
        name = workKey(target.repo, target.kind, target.number)
      const current: Work = (await this.get<RecordData>(key, name)) ?? { draft: emptyDraft() }
      if (!change) return current
      const work = change(current)
      if (!work.pending && !hasText(work.draft) && !work.draft.viewed.length)
        this.db.prepare('DELETE FROM vault WHERE account=? AND name=?').run(key, name)
      else await this.put(key, name, { ...work, time: new Date().toISOString() })
      return work
    })
  }
  async save(account: Account, target: Target, draft: Draft) {
    await this.work(account, target, (current) => ({ ...current, draft }))
  }
  entries(account: Account, repo?: number) {
    return this.serial(async () => {
      const names = this.db
        .prepare('SELECT name FROM vault WHERE account=? AND name LIKE ?')
        .all(namespace(account), repo ? repo + '/%' : '%/%')
      const data: (SavedWork & { repo: number; work: Work })[] = []
      for (const row of names) {
        const name = row.name as string
        const work = await this.get<RecordData>(namespace(account), name)
        if (!work || (!work.pending && !hasText(work.draft))) continue
        const [id, kind, num] = name.split('/')
        data.push({
          repo: Number(id),
          kind: kind as SavedWork['kind'],
          number: Number(num),
          time: work.time,
          places: draftPlaces(kind as SavedWork['kind'], work),
          pendingPlace: work.pending ? placeKey(actionPlace(work.pending.action)) : undefined,
          work,
          title: work.draft.title,
        })
      }
      return data.sort((a, b) => b.time.localeCompare(a.time))
    })
  }
}
