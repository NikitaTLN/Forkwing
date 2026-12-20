import {
  Problem,
  type Project,
  type Row,
  type Person,
  type Item,
  type Run,
  type Release,
  type ChangedFile,
  type CommitDetail,
  type QueueItem,
} from '../shared/model'
import type { Reader } from '../shared/contract'

const alex = { id: 100, login: 'alexm', name: 'Alex Morgan' }
const mina = { id: 101, login: 'mina', name: 'Mina Park' }
const theo = { id: 102, login: 'theo', name: 'Theo Hall' }
const ive = { id: 103, login: 'iris', name: 'Iris Patel' }
export const demoWho = alex
const head = 'b43cf2a2a3d8eee26803adb86ddb6d62b5bf9ac4'
const base = '40867dceb78f08b904e1cd1a089df18fb6db01dc'
const previous = '8e71ec79746439aa389bc72ace624037c60c63f1'
const at = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()
export const demoProjects: Project[] = ['desktop', 'web'].map((name, i) => ({
  id: i + 1,
  fullName: 'lumen/' + name,
  defaultBranch: 'main',
  description: i ? 'A place to share your public notebook.' : 'A quiet home for your notes.',
  private: false,
  archived: false,
  issues: true,
  triage: true,
  canIssue: true,
  canReview: true,
  updated: at(i ? 36 : 6),
}))
function repository(id: number) {
  const project = demoProjects.find((p) => p.id === id)
  if (!project) throw new Problem('missing', 'Choose a sample project first.')
  return project
}
function row(
  repo: number,
  number: number,
  title: string,
  user: Person,
  minutes: number,
  change = false,
  labels: string[] = [],
): Row {
  return {
    repo: repository(repo).fullName,
    number,
    title,
    user,
    updated: at(minutes),
    kind: change ? 'pull' : 'issue',
    head: change ? (repo === 1 && number === 482 ? head : previous) : undefined,
    assignees: change ? [] : [alex.login],
    labels,
    comments: 1,
    requested: change && number === 482 ? [alex.login] : [],
    draft: false,
    state: 'open',
  }
}
const stories: Record<number, Row[]> = {
  1: [
    row(1, 482, 'Keep my tabs after a restart', mina, 6, true),
    row(1, 479, 'Make the sidebar easier to resize', theo, 28, true),
    row(1, 473, 'Export notes as Markdown', ive, 64, true),
    row(1, 471, 'The exported pages are out of order', mina, 154, false, ['bug', 'export']),
    row(1, 458, 'Keep typing when a tab closes', theo, 320, false, ['keyboard']),
    row(1, 446, 'Remember the width of the note list', ive, 530, false, ['enhancement']),
    { ...row(1, 402, 'Bring back the last notebook', mina, 6120, false, ['bug']), state: 'closed' },
  ],
  2: [
    row(2, 482, 'Underline links in published notes', ive, 19, true),
    row(2, 467, 'Use the notebook title in shared links', mina, 89, true),
    row(2, 471, 'Long headings overlap the share menu', theo, 213, false, ['bug']),
    row(2, 410, 'Support keyboard navigation in the archive', mina, 572, false, ['keyboard']),
  ],
}
const bodies: Record<string, string> = {
  '1/482':
    'Close Lumen and open it again. Your tabs come back in the same order, with the note you were reading still selected.',
  '1/479':
    'The resize handle now extends beyond the edge of the sidebar.\n\n### How to try it\n1. Drag the divider to make the sidebar narrower.\n2. Double-click to restore the default width.\n3. Try the same steps on a small window.',
  '1/473':
    'Save the selected notes as individual Markdown files. Each file keeps its title and original creation date.',
  '1/471':
    'I exported a notebook with three pages. The introduction appears last in the exported folder.\n\n**Expected**\n\nKeep the order shown in the notebook.\n\n**Steps**\n\n1. Drag a page above another page.\n2. Choose **Export notebook**.\n3. Open the exported folder.',
  '1/458':
    'After I close the active tab with the keyboard, focus moves to the tab bar. I want to keep typing in the next note.',
  '1/446':
    'I resize the list for long note titles every time I open a notebook. Could Lumen remember that width?',
  '1/402': 'The latest release now opens the last notebook automatically.',
  '2/482':
    'Give links a visible underline so readers can find them without relying on color. Try opening a shared note and using the Tab key.',
  '2/467':
    'Include the public notebook title in the page metadata so the link preview is easier to recognize.',
  '2/471': 'A long notebook name covers the share menu when the browser is narrow.',
  '2/410': 'Let me move between months using the keyboard and return to the last selected page.',
}
function demoItem(repo: number, number: number): Item {
  const item = stories[repo]?.find((r) => r.number === number)
  if (!item)
    throw new Problem('missing', 'This item is not in the sample. Choose a listed issue or change.')
  const tabs = repo === 1 && number === 482
  const body = bodies[repo + '/' + number]
  const conversation = tabs
    ? [
        { id: 1, user: theo, body: 'What if I deleted one of those notes?', time: at(12) },
        {
          id: 2,
          user: mina,
          body: 'We skip it. The first tab opens if the active note is gone.\n\n[See the discussion about tab order](#discussion_r7). Keyboard focus is tracked in #458.',
          time: at(6),
        },
      ]
    : [
        {
          id: 1,
          user: theo,
          body:
            item.kind === 'pull'
              ? 'I tried it with a large notebook. It stayed responsive.'
              : number === 471 && repo === 1
                ? 'I can reproduce this with the sample notebook. The ordering issue also affects #473. I added an example in [the web discussion](https://github.com/lumen/web/issues/471#issuecomment-1).'
                : 'I can reproduce this with the sample notebook as well.',
          time: item.updated,
        },
      ]
  return {
    ...item,
    body,
    created: at(8200),
    locked: false,
    conversation,
    example: tabs ? 'tabs' : undefined,
    pull:
      item.kind === 'pull'
        ? {
            head: item.head!,
            base,
            from: tabs ? 'restore-tabs' : 'change-' + number,
            into: 'main',
            additions: tabs ? 7 : 2,
            deletions: 1,
            changed: tabs ? 3 : 1,
            pending: false,
            lastReview: tabs ? previous : undefined,
            reviews: tabs
              ? [
                  {
                    id: 3,
                    user: alex,
                    body: 'Can we also restore the active tab?',
                    event: 'CHANGES_REQUESTED',
                    time: at(56),
                    revision: previous,
                  },
                ]
              : [],
            threads: tabs
              ? [
                  {
                    id: 7,
                    user: theo,
                    body: 'This keeps the original tab order, too.',
                    time: at(10),
                    path: 'src/session.ts',
                    side: 'RIGHT',
                    line: 3,
                    revision: head,
                  },
                ]
              : [],
          }
        : undefined,
  }
}
const tabsPatch =
  '@@ -1,3 +1,7 @@\n export function openNotebook(state: Session) {\n-  return openFirstNote()\n+  const tabs = state.tabs.filter(exists)\n+  if (!tabs.length) return openFirstNote()\n+  const active = tabs.includes(state.active)\n+    ? state.active : tabs[0]\n+  return openTabs(tabs, active)\n }'
const tabFiles: ChangedFile[] = [
  {
    path: 'src/session.ts',
    status: 'modified',
    sha: head,
    additions: 5,
    deletions: 1,
    partial: false,
    patch: tabsPatch,
  },
  {
    path: 'tests/session.ts',
    from: 'tests/start.ts',
    status: 'renamed',
    sha: previous,
    additions: 2,
    deletions: 0,
    partial: false,
    patch: "@@ -0,0 +1,2 @@\n+expect(active).toBe('Lake trip')\n+expect(tabs).toHaveLength(3)",
  },
  { path: 'tests/notebook.png', status: 'added', sha: base, additions: 0, deletions: 0, partial: true },
]
function fileSample(repo: number, number: number): ChangedFile {
  const pair: Record<string, [string, string, string]> = {
    '1/479': ['src/sidebar.css', 'width: 2px;', 'width: 8px;\n+cursor: col-resize;'],
    '1/473': [
      'src/export.ts',
      'return pdf(notes)',
      'const files = notes.map(markdown)\n+return write(files)',
    ],
    '2/482': [
      'src/notes.css',
      'text-decoration: none;',
      'text-decoration: underline;\n+text-underline-offset: 3px;',
    ],
    '2/467': [
      'src/metadata.ts',
      'return title',
      'const site = notebook.title\n+return title + " · " + site',
    ],
  }
  const [path, old, next] = pair[repo + '/' + number]
  return {
    path,
    status: 'modified',
    sha: previous,
    additions: 2,
    deletions: 1,
    partial: false,
    patch: '@@ -1 +1,2 @@\n-' + old + '\n+' + next,
  }
}
const releases = (repo: number): Release[] => [
  {
    id: 10,
    name: repo === 1 ? 'A quieter writing space' : 'Share a notebook',
    tag: repo === 1 ? '2.4.0' : '1.8.0',
    time: at(4320),
    pre: false,
    body:
      repo === 1
        ? 'Focus on one note with **Reading mode**.\n\n- Open the last notebook on launch.\n- Move between notes with the keyboard.\n- Export a notebook as a PDF.'
        : 'Publish a read-only notebook and share a link to a single page.',
  },
  {
    id: 9,
    name: 'Editor preview',
    tag: repo === 1 ? '2.4.0-rc.1' : '1.8.0-rc.1',
    time: at(9700),
    pre: true,
    body: 'An early look at the new editor.',
  },
  {
    id: 8,
    name: 'A better outline',
    tag: repo === 1 ? '2.3.0' : '1.7.0',
    time: at(25000),
    pre: false,
    body: 'Drag to rearrange sections and fold long headings.',
  },
]
const runs: Run[] = [
  'Build and test',
  'Keyboard navigation',
  'Editor snapshots',
  'Export tests',
  'Publish documentation',
].map((name, i) => ({
  name,
  id: i + 1,
  status: (['passed', 'pending', 'failed', 'cancelled', 'unknown'] as const)[i],
  time: at([5, 21, 59, 214, 358][i]),
  head: i === 0 ? head : previous,
  branch: ['restore-tabs', 'resize-sidebar', 'export', 'main', 'docs'][i],
  event: 'push',
}))
const items = <T>(values: T[]) => ({ items: values, next: false })
const files = (repo: number): Record<string, string> => ({
  'README.md':
    repo === 1
      ? '# Lumen\n\nA quiet home for your notes. Keep ideas in notebooks, open several tabs and share a page when it’s ready.\n\n## Getting started\n\n1. Create a notebook.\n2. Add a note with **New note**.\n3. Open a second note in another tab.\n\n## Keyboard shortcuts\n\n| Action | Shortcut |\n| --- | --- |\n| New note | Ctrl + N |\n| Find a note | Ctrl + P |'
      : '# Lumen Web\n\nShare a read-only notebook with a link. Unpublished pages stay private.',
  LICENSE: 'MIT License\n\nCopyright Lumen contributors',
  'src/index.ts': "import { openNotebook } from './session'\n\nopenNotebook(readSession())",
  'src/session.ts': 'export function openNotebook(state: Session) {\n  return openFirstNote()\n}',
  'tests/session.ts': 'expect(openNotebook(state)).toBeDefined()',
})
export function sampleQueue() {
  const list: QueueItem[] = Object.values(stories)
    .flat()
    .filter((i) => i.state === 'open' && (i.requested.length || i.assignees.length))
    .map((i) => ({
      ...i,
      reasons: i.requested.length
        ? ['Review requested']
        : i.number === 471
          ? ['Assigned', 'Mentioned']
          : ['Assigned'],
    }))
  return { items: list, warnings: [] }
}
// A small history of the fictional app's interface copy, with inspectable patches.
function sampleHistory(repo: number): CommitDetail[] {
  const updates: [number, Person, string, string, string][] = [
    [0, mina, 'Clarify the notebook export menu', 'export', 'Export notebook'],
    [1, theo, 'Name the active notebook in search', 'filter', 'Search this notebook'],
    [1, alex, 'Shorten the keyboard guide', 'shortcuts', 'Keyboard shortcuts'],
    [2, ive, 'Explain how to restore a closed tab', 'undo', 'Reopen last tab'],
    [4, mina, 'Improve labels for screen readers', 'page', 'Current page'],
    [4, alex, 'Add a caption to the table of contents', 'contents', 'In this notebook'],
    [4, theo, 'Use the same word for notes everywhere', 'note', 'New note'],
    [4, ive, 'Call out unsaved edits on exit', 'save', 'Save before closing?'],
    [6, alex, 'Update the first notebook', 'start', 'Your first notebook'],
    [7, mina, 'Describe local backups', 'backup', 'Back up on this device'],
    [7, ive, 'Add a hint to the link editor', 'link', 'Paste a link'],
    [9, theo, 'Clarify the welcome screen', 'welcome', 'Welcome to Lumen'],
    [10, alex, 'Update the focus mode label', 'focus', 'Hide distractions'],
    [10, ive, 'Add a name for the reading view', 'read', 'Reading view'],
    [10, mina, 'Describe what happens after a move', 'move', 'Move to notebook'],
    [11, theo, 'Suggest a default filename', 'filename', 'Untitled note'],
    [14, alex, 'Explain the new autosave behavior', 'saved', 'All edits saved'],
    [14, ive, 'Name the sidebar toggle', 'sidebar', 'Show notebooks'],
    [15, mina, 'Label the new note shortcut', 'add', 'Create a note'],
    [17, theo, 'Clarify the offline indicator', 'offline', 'Working offline'],
    [18, alex, 'Show where notes are stored', 'folder', 'Notes folder'],
    [18, ive, 'Improve the empty archive', 'archive', 'No archived notes'],
    [18, mina, 'Use a shorter page title', 'title', 'My notes'],
    [21, theo, 'Add a label to the keyboard menu', 'keys', 'Keyboard'],
    [22, mina, 'Label the reading list', 'later', 'Read later'],
    [22, ive, 'Explain shared notebooks', 'share', 'Share a notebook'],
    [25, alex, 'Add a name for the print view', 'print', 'Print note'],
    [27, theo, 'Simplify the opening message', 'open', 'Open notebook'],
  ]
  return updates
    .filter((_, i) => repo === 1 || i % 2 === 1)
    .map(([day, author, subject, key, text], i) => {
      const time = new Date()
      if (day) {
        time.setDate(time.getDate() - day)
        time.setHours(17 - (i % 4), 0, 0, 0)
      } else time.setMinutes(time.getMinutes() - 36)
      const sha = (repo * 62568257 + i * 19145113).toString(16).padStart(8, '0').repeat(5)
      return {
        sha,
        author,
        subject,
        time: time.toISOString(),
        body: '',
        additions: 1,
        deletions: 1,
        truncated: false,
        files: [
          {
            path: 'locales/en.json',
            sha,
            status: 'modified',
            additions: 1,
            deletions: 1,
            partial: false,
            patch:
              '@@ -' +
              (i + 2) +
              ' +' +
              (i + 2) +
              ' @@\n-  "' +
              key +
              '": "' +
              key +
              '",\n+  "' +
              key +
              '": "' +
              text +
              '",',
          },
        ],
      }
    })
}
const histories = new Map(demoProjects.map((p) => [p.id, sampleHistory(p.id)]))
export const sample: Reader = {
  async linked() {
    return null
  },
  async commits({ repo, page }) {
    return items(
      page === 1
        ? (histories.get(repo) ?? []).map(({ sha, author, subject, time }) => ({
            sha,
            author,
            subject,
            time,
          }))
        : [],
    )
  },
  async commit({ repo, sha }) {
    const record = histories.get(repo)?.find((c) => c.sha === sha)
    if (!record) throw new Problem('missing', 'This commit is not part of the sample.')
    return record
  },
  async overview({ repo }) {
    const open = stories[repo].filter((i) => i.state === 'open')
    return {
      pulls: open.filter((i) => i.kind === 'pull'),
      issues: open.filter((i) => i.kind === 'issue'),
      warnings: [],
    }
  },
  async list({ repo, kind, q, state }) {
    const needle = q.toLowerCase().replace(/^#/, '')
    return items(
      stories[repo].filter(
        (i) =>
          (!kind || i.kind === kind) &&
          (state === 'all' || i.state === state) &&
          (i.title.toLowerCase().includes(needle) || String(i.number) === needle),
      ),
    )
  },
  async item({ repo, number, kind }) {
    const item = demoItem(repo, number)
    if (item.kind !== kind) throw new Problem('missing', 'Choose an item from the sample list.')
    return item
  },
  async checks(input) {
    return {
      results: ['Build', 'Unit tests', 'Keyboard navigation', 'Visual review'].map((name, i) => ({
        name,
        status: input.head === head || i < 3 ? 'passed' : 'pending',
      })),
    }
  },
  async runs() {
    return items(runs)
  },
  async jobs({ run }) {
    return items(
      ['Prepare workspace', 'Run tests', 'Collect results'].map((name, i) => ({
        name,
        status: i === 0 ? 'passed' : (runs[run - 1]?.status ?? 'unknown'),
        detail: i === 1 && run === 3 ? 'One snapshot did not match.' : undefined,
      })),
    )
  },
  async releases({ repo }) {
    return items(releases(repo))
  },
  async latest({ repo }) {
    return releases(repo)[0]
  },
  async contents({ repo, path, readme }) {
    const tree = files(repo)
    const p = readme ? 'README.md' : path
    if (Object.hasOwn(tree, p)) return { path: p, text: tree[p] }
    const prefix = p ? p + '/' : ''
    const entries = [
      ...new Set(
        Object.keys(tree)
          .filter((k) => k.startsWith(prefix))
          .map((k) => k.slice(prefix.length).split('/')[0]),
      ),
    ].map((name) => ({
      name,
      path: prefix + name,
      type: Object.hasOwn(tree, prefix + name) ? ('file' as const) : ('dir' as const),
      size: tree[prefix + name]?.length ?? 0,
    }))
    return {
      path: p,
      entries: entries.sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name)),
    }
  },
  async choices() {
    return {
      labels: ['bug', 'enhancement', 'export', 'keyboard'],
      assignees: [mina.login, alex.login, ive.login, theo.login],
    }
  },
  async diff({ repo, number, head: requested, since }) {
    const change = demoItem(repo, number).pull
    if (!change || change.head !== requested) throw new Problem('changed', 'Refresh this change.')
    const list =
      change.head === head
        ? since === previous
          ? tabFiles.slice(0, 1)
          : tabFiles
        : [fileSample(repo, number)]
    return {
      files: list,
      total: list.length,
      head: requested,
      since: since === change.lastReview ? since : undefined,
      warning: list.some((f) => f.partial)
        ? 'One file has no text patch. Open the original to inspect its contents.'
        : undefined,
    }
  },
  async media() {
    throw new Problem('denied', 'The sample stays offline.')
  },
}
