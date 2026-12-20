import { memo, useId, type ReactNode } from 'react'
import { Image as ImageIcon } from 'lucide-react'
import Markdown from 'react-markdown'
import gfm from 'remark-gfm'
import type { Item, CheckSummary, Status } from '../shared/model'
import { statusText } from '../shared/model'
import { examples, paired, type Example } from '../shared/evidence'
import { safeExternal } from '../shared/validation'
import { destination, itemURL, references, repositoryFile } from '../shared/links'
import { call } from './api'
import { External, Loading, Segment, State, Trouble, who } from './ui'
import { useDesk, useRead } from './navigation'

function MarkdownLink({
  url,
  children,
  external,
  hash,
}: {
  url?: string
  children: ReactNode
  external?: boolean
  hash?: string
}) {
  const { project, follow, go, toast } = useDesk()
  const parsed = url && safeExternal(url)
  if (!parsed || external) return <External url={url}>{children}</External>
  const link = destination(parsed.href)
  const path = repositoryFile(parsed, project.fullName, project.defaultBranch)
  if (!link && path === undefined && !hash) return <External url={url}>{children}</External>
  return (
    <a
      className="link internal"
      href={parsed.href}
      title={parsed.href}
      rel="noreferrer noopener"
      onClick={(e) => {
        e.preventDefault()
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
          if (link) {
            follow(link, parsed.href)
            return
          }
          if (path !== undefined) {
            go({ page: 'Files', path })
            return
          }
          if (hash) {
            const headings = e.currentTarget.closest('.prose')?.querySelectorAll('h2,h3,h4,h5,h6')
            let id = hash.slice(1)
            try {
              id = decodeURIComponent(id)
            } catch {
              /* An invalid escape will not match a heading. */
            }
            const target = Array.from(headings ?? []).find(
              (h) =>
                h.textContent
                  ?.trim()
                  .toLowerCase()
                  .replace(/[^\p{L}\p{N}_ -]/gu, '')
                  .replace(/ /g, '-') === id.toLowerCase(),
            )
            if (target instanceof HTMLElement) {
              target.tabIndex = -1
              target.focus({ preventScroll: true })
              target.scrollIntoView({ block: 'start' })
              return
            }
          }
        }
        void call('open', { url: parsed.href }).catch(() => toast('Could not open this link.'))
      }}
    >
      {children}
    </a>
  )
}

export const Prose = memo(function Prose({
  text,
  base,
  external,
}: {
  text: string
  base?: string
  external?: boolean
}) {
  const { project, view } = useDesk()
  function absolute(raw?: string) {
    if (!raw) return
    try {
      if (/[\u0000-\u001f\u007f\\]/.test(raw)) return
      const current =
        view.kind && view.number && (raw.startsWith('#') || raw.startsWith('../'))
          ? itemURL(project.fullName, view.kind, view.number)
          : undefined
      const url = new URL(raw, base || current || 'https://github.com/' + project.fullName + '/')
      return safeExternal(url.href)?.href
    } catch {
      return
    }
  }
  const short = text.length > 120_000
  return (
    <div className="prose">
      <Markdown
        remarkPlugins={[gfm, [references, { repo: project.fullName }]]}
        skipHtml
        components={{
          a: ({ href, children }) => (
            <MarkdownLink
              url={absolute(href)}
              external={external}
              hash={href?.startsWith('#') ? href : undefined}
            >
              {children}
            </MarkdownLink>
          ),
          img: ({ src, alt }) => (
            <External url={absolute(typeof src === 'string' ? src : undefined)}>
              {alt || 'Image attachment'}
            </External>
          ),
          h1: ({ children }) => <h2>{children}</h2>,
          h2: ({ children }) => <h3>{children}</h3>,
          h3: ({ children }) => <h4>{children}</h4>,
          table: ({ children }) => (
            <div className="table-scroll">
              <table>{children}</table>
            </div>
          ),
          input: ({ checked }) => (
            <input
              aria-label={checked ? 'Complete' : 'Incomplete'}
              type="checkbox"
              checked={checked}
              disabled
            />
          ),
        }}
      >
        {text.slice(0, 120_000)}
      </Markdown>
      {short && <p>Preview shortened. Open the original on GitHub for the rest.</p>}
    </div>
  )
})
function Lake() {
  const key = useId()
  return (
    <svg
      viewBox="0 0 540 156"
      preserveAspectRatio="xMidYMid slice"
      role="img"
      aria-label="Pine trees and ridges reflected in a mountain lake at sunset"
    >
      <defs>
        <linearGradient id={key + 'sky'} x2="0" y2="1">
          <stop stopColor="#f9aa82" />
          <stop offset="1" stopColor="#fff1b6" />
        </linearGradient>
        <linearGradient id={key + 'water'} x2=".12" y2="1">
          <stop stopColor="#efcd95" />
          <stop offset=".54" stopColor="#91c5b5" />
          <stop offset="1" stopColor="#408f91" />
        </linearGradient>
        <path
          id={key + 'pine'}
          d="M0 -46 -6 -31 -3 -32 -9 -19 -5 -21 -13 -6 -8 -9 -15 5H15L9 -8 13 -6 5 -21 9 -19 3 -32 6 -31Z"
        />
      </defs>
      <path d="M0 0H540V108H0Z" fill={'url(#' + key + 'sky)'} />
      <circle cx="359" cy="54" r="28" fill="#fff3bf" />
      <path
        d="M0 53 60 59 103 41 185 82 245 55 317 83 389 46 424 55 490 28 540 42V115H0"
        fill="#d58c81"
      />
      <path d="M0 44 112 78 165 73 207 79 246 68 315 91 412 70 481 42 540 52V111H0" fill="#92748a" />
      <path d="M0 64 79 82 162 89 258 96 320 89 457 82 540 57V107H0" fill="#415e74" />
      <path d="M0 100Q240 88 540 99V156H0Z" fill={'url(#' + key + 'water)'} />
      <g stroke="#fff3c1" opacity=".8" strokeLinecap="round" strokeWidth="2">
        <path d="M319 102h65m-112 6h93m-20 8h90m-162 6h134m-186 12h126m-19 6h52M70 111h46m38 20h36m-65-32h77m231 24h52" />
      </g>
      <path fill="#285460" d="M0 76 129 107 0 119ZM540 85 441 104 540 115Z" />
      <g fill="#123d49">
        <path d="M0 92 44 114 99 133 210 156H0ZM540 90 500 126 411 149 337 156H540Z" />
        {[
          [4, 114, 1.15],
          [19, 121, 1],
          [32, 122, 0.78],
          [46, 123, 0.55],
          [58, 126, 0.36],
          [77, 133, 0.48],
          [88, 134, 0.29],
          [108, 143, 0.33],
          [538, 115, 1.1],
          [526, 128, 1],
          [512, 129, 0.64],
          [500, 137, 0.52],
          [485, 137, 0.29],
          [460, 146, 0.37],
          [426, 152, 0.25],
        ].map(([x, y, s]) => (
          <use key={x} href={'#' + key + 'pine'} transform={`translate(${x} ${y}) scale(${s})`} />
        ))}
      </g>
      <path
        fill="none"
        stroke="#794e53"
        strokeWidth="2"
        d="M262 48q4-3 9 2 0-5 5-6m13-10q4-3 9 1 1-4 5-5m-19-7q4-2 7 1 0-3 4-4"
      />
    </svg>
  )
}
function Tabs({ after }: { after: boolean }) {
  return (
    <div className="preview-window">
      <div className="mock-tabs">
        <span />
        <span />
        <span />
        {(after ? ['Packing list', 'Lake trip', 'Budget'] : ['Welcome']).map((tab) => (
          <b key={tab} className={tab === 'Lake trip' || !after ? 'active' : ''}>
            {tab}
          </b>
        ))}
      </div>
      {after ? (
        <Lake />
      ) : (
        <div className="before-note">
          <span />
          <span />
          <span />
        </div>
      )}
      <div className="mock-title">{after ? 'A weekend by the lake' : 'Welcome to Lumen'}</div>
    </div>
  )
}
function Attachment({ image }: { image: Example }) {
  const { scope } = useDesk()
  const { data, error, isFetching, refetch } = useRead('media', { ...scope, url: image.url }, false)
  return (
    <>
      {data ? (
        <div className="media-image">
          <img src={data} alt={image.caption} />
        </div>
      ) : isFetching ? (
        <Loading>Loading attachment…</Loading>
      ) : error ? (
        <Trouble error={error} retry={refetch} />
      ) : (
        <button className="attachment" onClick={() => void refetch()}>
          <ImageIcon />
          Load author image <span>{new URL(image.url).hostname}</span>
        </button>
      )}
      <External url={image.url}>{image.caption}</External>
    </>
  )
}
export function Evidence({ item }: { item: Item }) {
  const { view, set } = useDesk()
  const list = examples(item.body)
  const tabs = item.example === 'tabs'
  const isPair = tabs || paired(list)
  const chosen = view.example ?? (isPair ? 1 : 0)
  const active = Math.min(chosen, isPair ? 1 : Math.max(list.length - 1, 0))
  const options = ['Before', 'After'] as const
  const side = options[active]
  const image = isPair ? list.find((i) => i.label === side) : list[active]
  if (!tabs && !list.length) return null
  return (
    <figure className="evidence">
      {tabs ? <Tabs after={!!active} /> : image && <Attachment image={image} key={image.url} />}
      <figcaption>
        <div className="row">
          <strong>{who(item.user).split(' ')[0]}’s preview</strong>
          {isPair ? (
            <Segment
              label="Author example"
              values={options}
              value={side}
              onChange={(v) => set({ example: v === 'Before' ? 0 : 1 })}
            />
          ) : (
            list.length > 1 && (
              <select
                aria-label="Attachment"
                value={active}
                onChange={(e) => set({ example: Number(e.target.value) })}
              >
                {list.map((_, n) => (
                  <option value={n} key={n}>
                    Image {n + 1}
                  </option>
                ))}
              </select>
            )
          )}
        </div>
        {tabs ? (
          <small>
            {active
              ? 'Three tabs reopen. Lake trip stays selected.'
              : 'Only the welcome note opens. The previous tabs are gone.'}
          </small>
        ) : (
          <small>From the PR description. The image may predate this revision.</small>
        )}
      </figcaption>
    </figure>
  )
}
function summaryColor(data: CheckSummary): Status {
  if (data.results.some((r) => r.status === 'failed')) return 'failed'
  if (data.results.some((r) => r.status === 'pending')) return 'pending'
  if (data.results.some((r) => r.status === 'cancelled')) return 'cancelled'
  if (
    data.unavailable ||
    data.partial ||
    !data.results.length ||
    data.results.some((r) => r.status === 'unknown')
  )
    return 'unknown'
  if (data.results.some((r) => r.status === 'passed')) return 'passed'
  return 'neutral'
}
export function CheckInfo({ head, details = false }: { head: string; details?: boolean }) {
  const { scope } = useDesk()
  const { data, error, isPending, refetch } = useRead('checks', { ...scope, head })
  if (isPending) return <small>Loading checks…</small>
  if (!data || error)
    return details ? (
      <Trouble error={error} retry={refetch} />
    ) : (
      <State value="unknown">Checks unavailable</State>
    )
  const summary = <State value={summaryColor(data)}>{statusText(data)}</State>
  if (!details) return summary
  return (
    <details className="check-list">
      <summary>
        {summary}
        <small>Version {head.slice(0, 7)}</small>
      </summary>
      {data.unavailable && <p>{data.unavailable}</p>}
      {data.partial && <p>Some checks may be missing.</p>}
      {data.results.map((r, i) => (
        <div className="row check" key={i}>
          <span>
            {r.url ? <External url={r.url}>{r.name}</External> : r.name}
            {r.detail && <small> · {r.detail}</small>}
          </span>
          <State value={r.status} />
        </div>
      ))}
    </details>
  )
}
