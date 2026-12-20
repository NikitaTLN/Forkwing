import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { call } from './api'
import { type Target } from '../shared/contract'
import { type Draft, type Work } from '../shared/model'

type Snapshot = { value?: Work; saving?: boolean; error?: Error }
class Entry {
  private snapshot: Snapshot = {}
  private listeners = new Set<() => void>()
  private active?: Promise<void>
  private revision = 0
  private saved = 0
  private loading = false
  constructor(readonly target: Target) {}
  get = () => this.snapshot
  subscribe = (notify: () => void) => {
    this.listeners.add(notify)
    return () => {
      this.listeners.delete(notify)
    }
  }
  private set(next: Snapshot) {
    this.snapshot = next
    for (const listener of this.listeners) listener()
  }
  load = async () => {
    if (this.loading || this.active) return
    this.loading = true
    try {
      const value = await call('load', this.target)
      this.set({ value })
    } catch (error) {
      this.set({ ...this.snapshot, error: error as Error })
    } finally {
      this.loading = false
    }
  }
  replace = (value: Work) => {
    this.saved = this.revision
    this.set({ value })
  }
  patch = (edit: Partial<Draft>) => {
    const current = this.snapshot.value
    if (!current) return
    this.revision++
    this.set({ value: { ...current, draft: { ...current.draft, ...edit } }, saving: true })
    void this.persist()
  }
  private persist = () => {
    if (this.active) return this.active
    this.active = this.run().finally(() => {
      this.active = undefined
    })
    return this.active
  }
  private async run() {
    while (this.saved !== this.revision) {
      const id = this.revision
      try {
        await call('save', { ...this.target, draft: this.snapshot.value!.draft })
        this.saved = id
      } catch (error) {
        this.set({ value: this.snapshot.value, error: error as Error })
        return
      }
    }
    this.set({ value: this.snapshot.value })
  }
  flush = async () => {
    if (this.active) await this.active
    if (this.saved !== this.revision) await this.persist()
    if (this.saved !== this.revision) throw this.snapshot.error ?? new Error('Draft has not been saved.')
  }
}
const entries = new Map<string, Entry>()
export function useWork(target: Target) {
  const id = JSON.stringify([target.session, target.repo, target.kind, target.number])
  const entry = useMemo(() => {
    const item = entries.get(id) ?? new Entry(target)
    entries.set(id, item)
    return item
  }, [id])
  const snapshot = useSyncExternalStore(entry.subscribe, entry.get)
  useEffect(() => {
    if (!entry.get().value) void entry.load()
  }, [entry])
  return { ...snapshot, entry }
}
export type Editor = ReturnType<typeof useWork>
export async function flush() {
  await Promise.all([...entries.values()].map((e) => e.flush()))
}
export function forget() {
  entries.clear()
}
