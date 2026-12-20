import { z } from 'zod'
import type { Diff } from '../../shared/model'
import { Problem } from '../../shared/model'
import type { Request } from '../transport'
import { collect } from './paging'
import { changed, parse, pull } from './types'

const comparison = z.object({
  status: z.string(),
  behind_by: z.number(),
  merge_base_commit: z.object({ sha: z.string() }),
  files: z.array(changed),
})
export async function loadDiff(
  send: Request,
  root: string,
  number: number,
  head: string,
  since?: string,
): Promise<Diff> {
  const path = root + '/pulls/' + number
  const verify = async () => {
    const pr = parse(pull, await send(path))
    if (pr.head.sha !== head)
      throw new Problem(
        'changed',
        'A new revision is available. Refresh this change before reading the diff.',
      )
    return pr
  }
  const pr = await verify()
  let fallback: string | undefined
  if (since && since !== head) {
    try {
      const range = parse(
        comparison,
        await send(root + '/compare/' + since + '...' + head + '?per_page=1'),
      )
      if (
        range.status === 'ahead' &&
        range.behind_by === 0 &&
        range.merge_base_commit.sha === since &&
        range.files.length < 300 &&
        new Set(range.files.map((f) => f.path)).size === range.files.length &&
        !range.files.some((f) => f.partial)
      ) {
        await verify()
        return { files: range.files, total: range.files.length, head, since }
      }
      fallback = 'The history diverged or the comparison is incomplete. Showing all files.'
    } catch (error) {
      if (error instanceof Problem && ['changed', 'expired', 'offline', 'rate'].includes(error.code))
        throw error
      fallback = 'Could not verify the last reviewed revision. Showing all files.'
    }
  }
  const { list } = await collect(send, path + '/files', changed, { limit: 3000 })
  const current = await verify()
  if (pr.base.sha !== current.base.sha)
    throw new Problem('changed', 'The base branch changed. Refresh and check this diff again.')
  const missing = list.filter((f) => f.partial).length
  const total = current.changed_files
  const warnings: string[] = []
  if (
    list.length !== total ||
    list.length >= 3000 ||
    new Set(list.map((f) => f.path)).size !== list.length
  )
    warnings.push(
      'File coverage may be incomplete. GitHub returned ' + list.length + ' of ' + total + ' files.',
    )
  if (missing)
    warnings.push(missing + (missing === 1 ? ' file has' : ' files have') + ' no complete text patch.')
  return { files: list, total, head, warning: warnings.join(' ') || undefined, fallback }
}
