import { z } from 'zod'
import { Problem } from '../../shared/model'
import { query, type Request } from '../transport'
import { parse } from './types'

export async function collect<T>(
  send: Request,
  path: string,
  schema: z.ZodType<T>,
  options: { key?: string; limit?: number } = {},
) {
  const max = options.limit ?? 1000
  const list: T[] = []
  const pageSize = 100
  for (let page = 1; ; page++) {
    const raw = await send(query(path, { per_page: pageSize, page }))
    const data = options.key ? parse(z.record(z.string(), z.unknown()), raw)[options.key] : raw
    const entries = parse(z.array(schema), data)
    list.push(...entries)
    if (entries.length < pageSize) return { list, partial: false }
    if (list.length >= max) return { list, partial: true }
  }
}

export function optional<T>(promise: Promise<T>, fallback: T, warning: string, warnings: string[]) {
  return promise.catch((e: unknown) => {
    if (e instanceof Problem && ['expired', 'changed', 'offline', 'rate', 'cancelled'].includes(e.code))
      throw e
    warnings.push(warning)
    return fallback
  })
}
export function distinct<T>(list: T[], key: (item: T) => string | number) {
  return [...new Map(list.map((item) => [key(item), item])).values()]
}
