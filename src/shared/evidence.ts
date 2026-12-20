import { safeExternal } from './validation'
export type Example = { url: string; caption: string; label?: 'Before' | 'After' }
function labelOf(text: string) {
  const match = /^(before|after)(?:$|[\s:—–-])/i.exec(text.trim())
  return match ? (match[1].toLowerCase() === 'before' ? 'Before' : 'After') : undefined
}
export function examples(body: string): Example[] {
  const items: Example[] = []
  let label: 'Before' | 'After' | undefined
  let code = false
  for (const raw of body.split('\n')) {
    if (/^\s*(?:\x60{3}|~{3})/.test(raw)) {
      code = !code
      continue
    }
    if (code || !raw.trim()) continue
    const line = raw.replace(/^[#*_\s]+|[*_\s]+$/g, '')
    const before = items.length
    for (const found of line.matchAll(
      /!\[([^\]]*)\]\((https:\/\/[^\s)]+)(?:\s+["'][^)]*["'])?\)|<img\b[^>]{0,2048}>/gi,
    )) {
      const url = found[2] || /\bsrc=["']([^"']+)["']/i.exec(found[0])?.[1]
      const caption = found[1] || /\balt=["']([^"']+)["']/i.exec(found[0])?.[1] || ''
      if (!url || !safeExternal(url)) continue
      const explicit = labelOf(caption)
      const context = labelOf(line.slice(0, found.index).replace(/[*_]/g, '')) || label
      items.push({
        url,
        caption: caption || 'Author attachment',
        label: explicit && context && explicit !== context ? undefined : explicit || context,
      })
      label = undefined
      if (items.length === 10) return items
    }
    label = items.length === before && /^(before|after):?$/i.test(line) ? labelOf(line) : undefined
  }
  return items
}
export function paired(list: Example[]) {
  return (
    list.length === 2 &&
    list[0].url !== list[1].url &&
    list.some((i) => i.label === 'Before') &&
    list.some((i) => i.label === 'After')
  )
}
