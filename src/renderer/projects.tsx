import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Plus, X } from 'lucide-react'
import type { Project, Session } from '../shared/model'
import { call } from './api'
import { useDesk } from './navigation'
import { IconButton, Modal, Trouble } from './ui'
import './projects.css'

const logoKey = (session: Session, project: Project) => [
  'logo',
  session.mode,
  session.who.id,
  project.id,
]
function useLogo(session: Session, project: Project) {
  return useQuery({
    queryKey: logoKey(session, project),
    queryFn: () => call('logo', { session: session.key, repo: project.id }),
    staleTime: 'static',
  })
}

function Mark({ project, sample, image }: { project: Project; sample: boolean; image?: string | null }) {
  const name = project.fullName.split('/')[1]
  return (
    <span className="repo-mark" data-tint={project.id % 5} aria-hidden="true">
      {image ? (
        <img alt="" src={image} />
      ) : sample ? (
        <svg viewBox="0 0 48 48" focusable="false">
          <rect width="48" height="48" fill={project.id === 1 ? '#174b54' : '#313f68'} />
          <circle cx="31" cy="15" r="7" fill="#ffdb8d" />
          <path
            d="M0 29 15 15 26 25 36 20 48 27V48H0Z"
            fill={project.id === 1 ? '#50b7a5' : '#829ae0'}
          />
          <path d="M0 31 16 26 28 32 48 24V48H0Z" fill={project.id === 1 ? '#146d73' : '#5165a9'} />
          <path d="M0 33h48v15H0Z" fill={project.id === 1 ? '#a1e2cf' : '#b6c7f7'} />
          <path d="M12 37h15m3 4h13" stroke="#f8f6df" strokeWidth="2" strokeLinecap="round" />
        </svg>
      ) : (
        name.charAt(0).toUpperCase()
      )}
    </span>
  )
}

export function ProjectMark({ session, project }: { session: Session; project: Project }) {
  const logo = useLogo(session, project)
  return <Mark project={project} sample={session.mode === 'demo'} image={logo.data} />
}

// Decode a user-selected raster file in the sandbox. Persist only the thumbnail.
async function thumbnail(file: File) {
  const invalid = () => new Error('Choose a PNG, JPEG or WebP image up to 4 MB.')
  if (!file.size || file.size > 4 * 1024 * 1024) throw invalid()
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const starts = (s: string, offset = 0) =>
    s.split('').every((ch, i) => bytes[offset + i] === ch.charCodeAt(0))
  if (!(starts('\x89PNG\r\n\x1a\n') || starts('\xff\xd8\xff') || (starts('RIFF') && starts('WEBP', 8))))
    throw invalid()
  const bitmap = await createImageBitmap(file).catch(() => {
    throw invalid()
  })
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 128
    const ctx = canvas.getContext('2d')
    if (!ctx || !bitmap.width || !bitmap.height) throw invalid()
    const scale = 128 / Math.max(bitmap.width, bitmap.height)
    const w = bitmap.width * scale,
      h = bitmap.height * scale
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(bitmap, (128 - w) / 2, (128 - h) / 2, w, h)
    return canvas.toDataURL('image/png')
  } finally {
    bitmap.close()
  }
}
export function ProjectLogo() {
  const { project, session, scope, toast } = useDesk()
  const logo = useLogo(session, project)
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<unknown>()
  const file = useRef<HTMLInputElement>(null)
  const cache = useQueryClient()
  const action = logo.isError
    ? 'Retry loading repository logo'
    : logo.data
      ? 'Change repository logo'
      : 'Add repository logo'
  async function choose(next: File) {
    setError(undefined)
    setWorking(true)
    try {
      setValue(await thumbnail(next))
    } catch (e) {
      setValue(logo.data ?? null)
      setError(e)
    } finally {
      setWorking(false)
    }
  }
  async function save() {
    setWorking(true)
    setError(undefined)
    try {
      await call('setLogo', { ...scope, image: value })
      cache.setQueryData(logoKey(session, project), value)
      setOpen(false)
      toast(value ? 'Repository logo saved on this device.' : 'Repository logo removed.')
    } catch (e) {
      setError(e)
    } finally {
      setWorking(false)
    }
  }
  return (
    <>
      <button
        className="project-logo"
        aria-label={action}
        title={action}
        disabled={logo.isPending}
        onClick={() => {
          if (logo.isError) {
            void logo.refetch()
            return
          }
          setValue(logo.data ?? null)
          setError(undefined)
          setOpen(true)
        }}
      >
        <Mark project={project} sample={session.mode === 'demo'} image={logo.data} />
        <span className="edit-logo">
          <ImagePlus />
        </span>
      </button>
      {open && (
        <Modal title="Repository logo" locked={working} close={() => setOpen(false)}>
          <div className="logo-preview">
            <Mark project={project} sample={session.mode === 'demo'} image={value} />
            <div className="grow">
              <strong>{project.fullName}</strong>
              <p>Only on this device. The logo on GitHub stays the same.</p>
            </div>
          </div>
          <input
            hidden
            ref={file}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            aria-label="Logo file"
            onChange={(e) => {
              const next = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (next) void choose(next)
            }}
          />
          <div className="line">
            <button className="outline" disabled={working} onClick={() => file.current?.click()}>
              <ImagePlus />
              Choose image…
            </button>
            {value && (
              <button
                className="link"
                disabled={working}
                onClick={() => {
                  setValue(null)
                  setError(undefined)
                }}
              >
                Remove logo
              </button>
            )}
          </div>
          <p className="muted">PNG, JPEG or WebP up to 4 MB</p>
          <Trouble error={error ?? logo.error} />
          <footer>
            <button className="outline" disabled={working} onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={working || logo.isPending || value === (logo.data ?? null)}
              onClick={save}
            >
              Save logo
            </button>
          </footer>
        </Modal>
      )}
    </>
  )
}

export function RepositoryTabs({
  projects,
  select,
  close,
  remember,
}: {
  projects: Project[]
  select: (name: string) => void
  close: (id: number) => void
  remember: () => void
}) {
  const { session, project, openProjects } = useDesk()
  const row = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    row.current
      ?.querySelector('[aria-current="page"]')
      ?.closest('.repo-tab')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [project.id, projects.length])
  function move(e: KeyboardEvent<HTMLButtonElement>, i: number) {
    const count = projects.length
    if (e.key === 'Delete' && count > 1) {
      e.preventDefault()
      close(projects[i].id)
      return
    }
    const at =
      e.key === 'ArrowRight'
        ? (i + 1) % count
        : e.key === 'ArrowLeft'
          ? (i + count - 1) % count
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? count - 1
              : -1
    if (at !== -1) {
      e.preventDefault()
      row.current?.querySelectorAll<HTMLButtonElement>('.tab-target')[at]?.focus()
    }
  }
  return (
    <nav className="repo-tabs" aria-label="Repository tabs" onPointerDownCapture={remember}>
      <div
        className="tab-scroll"
        ref={row}
        onWheel={(e) => {
          const strip = e.currentTarget
          if (strip.scrollWidth > strip.clientWidth && !e.deltaX && !e.ctrlKey)
            strip.scrollLeft += e.deltaY
        }}
      >
        {projects.map((p, i) => {
          const current = p.id === project.id
          const short = p.fullName.split('/')[1]
          const common = projects.some(
            (other) =>
              other.id !== p.id && other.fullName.split('/')[1].toLowerCase() === short.toLowerCase(),
          )
          return (
            <div
              key={p.id}
              className={'repo-tab' + (current ? ' current' : '')}
              onAuxClick={(e) => {
                if (e.button === 1 && projects.length > 1) {
                  e.preventDefault()
                  close(p.id)
                }
              }}
            >
              <button
                type="button"
                className="tab-target"
                data-return={'tab-' + p.id}
                title={p.fullName}
                aria-label={p.fullName}
                aria-current={current ? 'page' : undefined}
                onKeyDown={(e) => move(e, i)}
                onClick={() => select(p.fullName)}
              >
                <ProjectMark session={session} project={p} />
                <span className="tab-name">{common || projects.length === 1 ? p.fullName : short}</span>
              </button>
              {projects.length > 1 && (
                <IconButton
                  className="tab-close"
                  label={'Close ' + p.fullName}
                  icon={X}
                  onClick={() => close(p.id)}
                />
              )}
            </div>
          )
        })}
      </div>
      <IconButton
        className="add-tab"
        icon={Plus}
        label="Open repository in a tab"
        onClick={openProjects}
      />
    </nav>
  )
}
