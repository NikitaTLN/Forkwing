import { createContext, useContext, type ReactNode, type RefObject } from 'react'
import { useQuery, type UseQueryResult } from '@tanstack/react-query'
import type { Input, Op, Outputs, Scope } from '../shared/contract'
import {
  Problem,
  type Kind,
  type Destination,
  type DraftPlace,
  type Page,
  type Project,
  type Session,
  type Preferences,
  type Reason,
  type Row,
} from '../shared/model'
import { call } from './api'
import { Loading, Trouble, Time } from './ui'

export type View = {
  page: Page
  screen?: 'item' | 'diff' | 'new' | 'queue' | 'search' | 'drafts' | 'history' | 'commit'
  sha?: string
  fromHistory?: boolean
  kind?: Kind
  number?: number
  state?: 'open' | 'closed' | 'all'
  q?: string
  pageNum?: number
  path?: string
  readme?: boolean
  reason?: Reason
  filterRepo?: string
  file?: string
  fileFilter?: string
  since?: string
  run?: number
  example?: number
  anchor?: string
  resolve?: boolean
  earlier?: number
  later?: number
  reply?: boolean
  resume?: DraftPlace
}
export const home: View = { page: 'Overview' }
export const toItem = (item: Pick<Row, 'kind' | 'number'>): View => ({
  page: item.kind === 'pull' ? 'PRs' : 'Issues',
  screen: 'item',
  kind: item.kind,
  number: item.number,
})
export type Desk = {
  session: Session
  project: Project
  scope: Scope
  view: View
  layout: Preferences['layout']
  busy: RefObject<boolean>
  go: (v: View) => void
  set: (v: Partial<View>) => void
  back: () => void
  returnToList: () => void
  showRow: (item: Row) => void
  follow: (link: Destination, url: string) => void
  refreshing: boolean
  refresh: () => void
  toast: (text: string) => void
  connect: () => void
  openProjects: () => void
}
export const Context = createContext<Desk | null>(null)
export function useDesk() {
  const ctx = useContext(Context)
  if (!ctx) throw new Error('No workspace')
  return ctx
}
export function useRead<K extends Op>(key: K, input: Input<K>, enabled = true) {
  return useQuery<Outputs[K]>({ queryKey: [key, input], queryFn: () => call(key, input), enabled })
}
export function hideCached(error: unknown) {
  return (
    error instanceof Problem &&
    ['expired', 'revoked', 'missing', 'denied', 'cancelled'].includes(error.code)
  )
}
export function Resource<T>({
  query,
  children,
  label,
}: {
  query: UseQueryResult<T>
  children: (data: T) => ReactNode
  label?: string
}) {
  if (query.isPending) return <Loading>{label}</Loading>
  const hidden = hideCached(query.error)
  return (
    <>
      {query.isError && (
        <>
          <Trouble error={query.error} retry={query.refetch} />
          {query.data !== undefined && !hidden && (
            <p className="muted">
              Last updated <Time value={new Date(query.dataUpdatedAt).toISOString()} />. Showing saved
              results.
            </p>
          )}
        </>
      )}
      {query.data !== undefined && !hidden && children(query.data)}
    </>
  )
}
export function Pagination({ next }: { next: boolean }) {
  const { view, set } = useDesk()
  const current = view.pageNum ?? 1
  if (current === 1 && !next) return null
  return (
    <div className="pagination">
      <button className="outline" disabled={current === 1} onClick={() => set({ pageNum: current - 1 })}>
        Previous
      </button>
      <span className="muted">Page {current}</span>
      <button className="outline" disabled={!next} onClick={() => set({ pageNum: current + 1 })}>
        Next
      </button>
    </div>
  )
}
