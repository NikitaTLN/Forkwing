import { z } from 'zod'
import { Problem, type Commit, type CommitDetail, type PageOf } from '../../shared/model'
import { query, type Request } from '../transport'
import { changed, parse, person } from './types'

const signature = z.object({ name: z.string().nullish(), date: z.string().nullish() }).nullish()
const commit = z.object({
  sha: z.string().regex(/^[a-f0-9]{40,64}$/i),
  author: person.nullish(),
  commit: z.object({ author: signature, committer: signature, message: z.string() }),
})
const detail = commit.extend({
  files: z.array(changed).optional(),
  stats: z.object({ additions: z.int().nonnegative(), deletions: z.int().nonnegative() }).optional(),
})
function summary(entry: z.infer<typeof commit>): Commit {
  return {
    sha: entry.sha,
    author: entry.author ?? { id: 0, login: entry.commit.author?.name?.trim() || 'Unknown author' },
    time: entry.commit.committer?.date || entry.commit.author?.date || '',
    subject: entry.commit.message.split('\n', 1)[0].trim() || 'Untitled commit',
  }
}
export async function listCommits(
  send: Request,
  root: string,
  branch: string,
  page: number,
): Promise<PageOf<Commit>> {
  const size = 60
  try {
    const response = await send(query(root + '/commits', { sha: branch, page, per_page: size }))
    const items = parse(z.array(commit), response).map(summary)
    return { items, next: items.length === size }
  } catch (e) {
    if (e instanceof Problem && e.code === 'conflict')
      return {
        items: [],
        next: false,
        warning: 'The branch is empty or has changed. Refresh to check again.',
      }
    throw e
  }
}
export async function getCommit(send: Request, root: string, sha: string): Promise<CommitDetail> {
  const record = parse(detail, await send(root + '/commits/' + sha))
  if (record.sha.toLowerCase() !== sha.toLowerCase())
    throw new Problem('changed', 'GitHub returned a different commit.')
  const files = record.files ?? []
  return {
    ...summary(record),
    body: record.commit.message.replace(/^[^\n]*/, '').trim(),
    files,
    additions: record.stats?.additions,
    deletions: record.stats?.deletions,
    truncated:
      !record.files ||
      files.length >= 300 ||
      (!!record.stats &&
        (files.reduce((total, row) => total + row.additions, 0) !== record.stats.additions ||
          files.reduce((total, row) => total + row.deletions, 0) !== record.stats.deletions)),
  }
}
