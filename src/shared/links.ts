import type { Discussion, Kind, Page, ThreadComment } from './model'

export const repoPattern = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.{1,2}$)[A-Za-z0-9_.-]{1,100}$/

export type Destination = {
  repo: string
  kind: Kind
  number?: number
  anchor?: string
  sha?: string
  page?: Page
  diff?: boolean
}

export function discussionAnchor(comment: Discussion | ThreadComment) {
  if (comment.event === 'activity') return
  const prefix =
    'path' in comment ? 'discussion_r' : comment.event ? 'pullrequestreview-' : 'issuecomment-'
  return prefix + comment.id
}

export function itemURL(repo: string, kind: Kind, number: number, anchor?: string) {
  return (
    'https://github.com/' +
    repo +
    (kind === 'pull' ? '/pull/' : '/issues/') +
    number +
    (anchor ? '#' + anchor : '')
  )
}

function githubAnchor(hash: string) {
  const match = /^(issuecomment-|pullrequestreview-|discussion_r|r)([1-9]\d{0,15})$/i.exec(hash)
  if (!match || !Number.isSafeInteger(Number(match[2]))) return
  const prefix = match[1].toLowerCase()
  return (prefix === 'r' ? 'discussion_r' : prefix) + match[2]
}

// Only route destinations that the workspace can faithfully represent. Unrecognised
// GitHub fragments, filters and revisions keep their original external URL.
export function destination(value: string): Destination | undefined {
  const input = value.trim()
  if (input.length > 4096 || /[\u0000-\u001f\u007f\\]/.test(input)) return
  const short = /^([^/]+\/[^/?#]+)#([1-9]\d{0,8})$/.exec(input)
  if (short && repoPattern.test(short[1]))
    return { repo: short[1], kind: 'issue', number: Number(short[2]) }
  const match =
    /^(?:https:\/\/(?:www\.)?github\.com\/)?([^/]+\/[^/?#]+)(\/[^?#]*)?(\?[^#]*)?(?:#(.*))?$/i.exec(
      input,
    )
  if (!match || !repoPattern.test(match[1])) return
  const [, repo, path = '', query, hash = ''] = match
  // These GitHub sections also have two-part paths but have no repository owner.
  if (
    /^(?:settings|marketplace|orgs|users|apps|topics|collections|features|enterprise|sponsors|login)\//i.test(
      repo,
    )
  )
    return
  const part = path.replace(/\/$/, '')
  const base = { repo, kind: 'issue' as const }
  if (!part && !query && !hash) return base
  if (!query && !hash) {
    const page = sections.get(part.toLowerCase())
    if (page) return { ...base, page }
    const sha = /^\/commit\/([0-9a-f]{40}|[0-9a-f]{64})$/i.exec(part)?.[1]
    if (sha) return { ...base, sha }
  }
  const item = /^\/(issues|pull)\/([1-9]\d{0,8})(\/(?:files|changes|commits\/[0-9a-f]{7,64}))?$/i.exec(
    part,
  )
  if (!item) return
  const pull = item[1].toLowerCase() === 'pull'
  if (!pull && item[3]) return
  const anchor = githubAnchor(hash)
  if (hash && !anchor && !/^(?:issue|pullrequest)-\d+$/.test(hash)) return
  if (item[3]?.includes('/commits/') && !anchor) return
  const dest: Destination = { repo, kind: pull ? 'pull' : 'issue', number: Number(item[2]) }
  if (anchor) dest.anchor = anchor
  else if (item[3]) dest.diff = true
  return dest
}
const sections = new Map<string, Page>([
  ['/issues', 'Issues'],
  ['/pulls', 'PRs'],
  ['/actions', 'Checks'],
  ['/releases', 'Releases'],
])

export function repositoryFile(url: URL, fullName: string, defaultBranch: string) {
  if (url.origin !== 'https://github.com' || url.username || url.password || url.search || url.hash)
    return
  try {
    const path = url.pathname.split('/').slice(1).map(decodeURIComponent)
    if (
      path.slice(0, 2).join('/').toLowerCase() !== fullName.toLowerCase() ||
      !['blob', 'tree'].includes(path[2])
    )
      return
    const location = path.slice(3).join('/')
    if (location === defaultBranch && path[2] === 'tree') return ''
    if (!location.startsWith(defaultBranch + '/')) return
    const name = location.slice(defaultBranch.length + 1)
    if (
      !name ||
      name.length > 4096 ||
      name
        .split('/')
        .some((part) => !part || part === '.' || part === '..' || /[\u0000-\u001f\u007f\\]/.test(part))
    )
      return
    return name
  } catch {
    return
  }
}

type MarkdownNode = { type: string; value?: string; url?: string; children?: MarkdownNode[] }

// Work on Markdown text nodes so an existing link, code sample or image keeps its exact content.
export function references(options: { repo: string }) {
  const pattern =
    /(^|[^\p{L}\p{N}_.\/@#-])((?:[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_.-]{1,100})?#[1-9]\d{0,8}|@[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?)(?![\p{L}\p{N}_\/-])/giu
  function tokens(node: MarkdownNode) {
    const text = node.value || ''
    const parts: MarkdownNode[] = []
    let cursor = 0
    for (const match of text.matchAll(pattern)) {
      const label = match[2],
        start = match.index! + match[1].length
      const [name, number] = label.split('#')
      if (number && !repoPattern.test(name || options.repo)) continue
      const url = number
        ? itemURL(name || options.repo, 'issue', Number(number))
        : 'https://github.com/' + label.slice(1)
      if (cursor < start) parts.push({ type: 'text', value: text.slice(cursor, start) })
      parts.push({ type: 'link', url, children: [{ type: 'text', value: label }] })
      cursor = start + label.length
    }
    if (!cursor) return [node]
    if (cursor < text.length) parts.push({ type: 'text', value: text.slice(cursor) })
    return parts
  }
  function visit(node: MarkdownNode) {
    if (
      !node.children ||
      ['link', 'linkReference', 'image', 'code', 'inlineCode', 'html', 'heading', 'definition'].includes(
        node.type,
      )
    )
      return
    node.children = node.children.flatMap((child) => {
      if (child.type === 'text') return tokens(child)
      visit(child)
      return [child]
    })
  }
  return visit
}
