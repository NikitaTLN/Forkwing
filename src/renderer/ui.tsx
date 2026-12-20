import {
  useLayoutEffect,
  useId,
  useRef,
  type ReactNode,
  type KeyboardEvent,
  type ButtonHTMLAttributes,
} from 'react'
import {
  ArrowLeft,
  Ban,
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleDashed,
  Clock3,
  ExternalLink,
  HelpCircle,
  MinusCircle,
  RefreshCw,
  SlidersHorizontal,
  X,
  type LucideIcon,
} from 'lucide-react'
import type { Person, Status, Preferences } from '../shared/model'
import { messageOf } from '../shared/model'
import { safeExternal } from '../shared/validation'
import { call } from './api'

export function Wing({ large = false }: { large?: boolean }) {
  const gradient = useId()
  return (
    <svg viewBox="0 0 240 236" aria-hidden="true" className={large ? 'large-wing' : 'wing'}>
      <defs>
        <linearGradient id={gradient} x1="0" x2="0.68" y1="0.1" y2="0.9">
          <stop stopColor="#92ffe0" />
          <stop offset="1" stopColor="#52eeb3" />
        </linearGradient>
      </defs>
      <path d="M8 226 39 96Q48 62 77 54L232 9Q208 58 177 70L82 94Z" fill={'url(#' + gradient + ')'} />
      <path d="M42 86Q51 62 77 54L232 9 92 56Q64 66 42 86Z" fill="#d0ffed" />
      <path d="M8 226 27 148Q34 116 62 103L88 92 54 190Z" fill="#21ae99" />
      <path d="M54 190 8 226 35 191 72 118 160 99 129 135 75 144Z" fill="#158a81" />
      <path d="M72 118 185 96Q160 137 129 142L62 153Z" fill="#4dd8b8" />
    </svg>
  )
}
export function Brand() {
  return (
    <span className="brand">
      <Wing />
      <span>
        Forkwing <small>Preview</small>
      </span>
    </span>
  )
}
export function Artwork() {
  return (
    <div className="artwork" aria-hidden="true">
      <Brand />
      <svg className="trails" viewBox="0 0 400 620" preserveAspectRatio="xMidYMid slice">
        {Array.from({ length: 20 }, (_, i) => (
          <path
            key={i}
            d={`M-10 ${213 + i * 17} C 130 ${200 + i * 23} 148 ${530 + i * 6} 410 ${367 + i * 10}`}
            stroke="#78b8cf"
            opacity={0.1 + i * 0.006}
            fill="none"
            strokeWidth=".65"
          />
        ))}
        <path
          d="M-20 440 C140 430 84 288 268 268Q337 264 422 83"
          fill="none"
          stroke="#61eabe"
          strokeDasharray="3 7"
        />
        <path d="M62 596V481 Q62 455 84 447L134 425 M330 93V194L300 210" fill="none" stroke="#49bca9" />
        {[
          [62, 558],
          [84, 447],
          [330, 93],
          [314, 247],
        ].map(([x, y]) => (
          <circle key={x} cx={x} cy={y} r={5} fill="#0b1325" stroke="#75f4c7" strokeWidth={2} />
        ))}
      </svg>
      <Wing large />
    </div>
  )
}
export { Avatar } from './avatar'
export function who(person: Person) {
  return person.name || person.login
}
export function ago(timestamp: string) {
  const minutes = Math.floor((Date.now() - Date.parse(timestamp)) / 60000)
  if (!Number.isFinite(minutes)) return ''
  if (minutes < 1) return 'just now'
  if (minutes < 60) return minutes + ' min ago'
  if (minutes < 1440) return Math.floor(minutes / 60) + ' h ago'
  if (minutes < 2880) return 'yesterday'
  if (minutes < 10080) return Math.floor(minutes / 1440) + ' days ago'
  return date(timestamp)
}
export function date(timestamp: string) {
  const value = new Date(timestamp)
  return Number.isNaN(value.getTime())
    ? ''
    : value.toLocaleDateString('en', { month: 'short', day: 'numeric', year: 'numeric' })
}
export function Time({ value }: { value: string }) {
  return (
    <time dateTime={value} title={new Date(value).toLocaleString()}>
      {ago(value)}
    </time>
  )
}
export function IconButton({
  icon: Icon,
  label,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string }) {
  return (
    <button
      type="button"
      className={'icon-button ' + className}
      title={label}
      aria-label={label}
      {...props}
    >
      <Icon />
    </button>
  )
}
export function SettingsButton({ open }: { open: () => void }) {
  return <IconButton icon={SlidersHorizontal} label="Appearance" onClick={open} />
}
export function Back({ go, label = 'Back' }: { go: () => void; label?: string }) {
  return (
    <button className="link subtle back" onClick={go}>
      <ArrowLeft />
      {label}
    </button>
  )
}
export function External({
  url,
  children,
  className = '',
}: {
  url?: string
  children?: ReactNode
  className?: string
}) {
  const target = url && safeExternal(url)
  if (!target) return children ? <span>{children}</span> : null
  return (
    <a
      className={'link external ' + className}
      href={target.href}
      title={target.href}
      rel="noreferrer noopener"
      onClick={(e) => {
        e.preventDefault()
        void call('open', { url: target.href }).catch(() => {})
      }}
    >
      {children || 'Open on GitHub'}
      <ExternalLink aria-hidden="true" />
    </a>
  )
}
export function Loading({ children = 'Loading…' }: { children?: ReactNode }) {
  return (
    <div role="status" className="loading">
      <CircleDashed />
      {children}
    </div>
  )
}
export function Trouble({ error, retry }: { error: unknown; retry?: () => unknown }) {
  if (!error) return null
  return (
    <div role="alert" className="notice problem">
      <CircleAlert />
      <span>{messageOf(error)}</span>
      {retry && (
        <button className="link" onClick={() => retry()}>
          <RefreshCw />
          Retry
        </button>
      )}
    </div>
  )
}
export function Hint({ children }: { children: ReactNode }) {
  return (
    <div className="notice">
      <HelpCircle />
      <span>{children}</span>
    </div>
  )
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <div>{children}</div>}
    </div>
  )
}
export function State({ value, children }: { value: Status; children?: ReactNode }) {
  const [Icon, label]: [LucideIcon, string] = (
    {
      passed: [CircleCheck, 'Passed'],
      failed: [CircleAlert, 'Failed'],
      pending: [Clock3, 'Running'],
      cancelled: [Ban, 'Canceled'],
      skipped: [MinusCircle, 'Skipped'],
      neutral: [MinusCircle, 'Neutral'],
      unknown: [HelpCircle, 'Unavailable'],
    } satisfies Record<Status, [LucideIcon, string]>
  )[value]
  return (
    <span className={'state ' + value}>
      <Icon />
      {children || label}
    </span>
  )
}
export function Modal({
  title,
  children,
  close,
  wide = false,
  locked = false,
  heading,
}: {
  title: string
  children: ReactNode
  close: () => void
  wide?: boolean
  locked?: boolean
  heading?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const dialog = ref.current!
    const previous = document.activeElement
    dialog.showModal()
    return () => {
      dialog.close()
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      className={wide ? 'wide' : ''}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) close()
      }}
      onClick={(e) => {
        if (locked || e.target !== ref.current) return
        const box = ref.current.getBoundingClientRect()
        if (
          e.clientX < box.left ||
          e.clientX > box.right ||
          e.clientY < box.top ||
          e.clientY > box.bottom
        )
          close()
      }}
    >
      <div className="dialog-heading">
        <h2 id={id}>{heading || title}</h2>
        <IconButton icon={X} label="Close" disabled={locked} onClick={close} />
      </div>
      {children}
    </dialog>
  )
}

export function Segment<T extends string>({
  label,
  values,
  value,
  onChange,
  render,
  disabled,
  className = '',
}: {
  label: string
  values: readonly T[]
  value: T
  onChange: (value: T) => void
  render?: (v: T) => ReactNode
  disabled?: (v: T) => boolean
  className?: string
}) {
  function key(e: KeyboardEvent<HTMLButtonElement>, current: T) {
    const dir = ['ArrowLeft', 'ArrowUp'].includes(e.key)
      ? -1
      : ['ArrowRight', 'ArrowDown'].includes(e.key)
        ? 1
        : 0
    if (!dir) return
    e.preventDefault()
    const active = values.filter((v) => !disabled?.(v))
    const i = (active.indexOf(current) + dir + active.length) % active.length
    const buttons =
      e.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')
    buttons[i]?.focus()
    if (active[i]) onChange(active[i])
  }
  return (
    <div role="radiogroup" aria-label={label} className={'segment ' + className}>
      {values.map((v) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          disabled={disabled?.(v)}
          tabIndex={(disabled?.(value) ? values.find((x) => !disabled(x)) : value) === v ? 0 : -1}
          onClick={() => onChange(v)}
          onKeyDown={(e) => key(e, v)}
        >
          {render ? render(v) : v}
        </button>
      ))}
    </div>
  )
}
export function LayoutChoice({ value, current }: { value: Preferences['layout']; current: boolean }) {
  return (
    <>
      <span className={'mini mini-' + value} aria-hidden="true">
        <span className="mini-nav">
          <i />
          <i />
          <i />
        </span>
        <span className="mini-title" />
        <span className="mini-banner" />
        <span className="mini-row" />
        <span className="mini-row" />
      </span>
      <span className="mini-caption">
        {value}
        {current && <Check />}
      </span>
      <small>
        {value === 'Sheet'
          ? 'Keep requests and examples together.'
          : 'Scan more titles with a compact list.'}
      </small>
    </>
  )
}
export function Next() {
  return <ChevronRight className="chevron" aria-hidden="true" />
}
