import type { Anchor, ChangedFile, Inline } from './model'

export type PatchLine = {
  old?: number
  next?: number
  text: string
  type: 'add' | 'remove' | 'same' | 'header'
  hunk: number
}
export function parsePatch(patch: string) {
  let left = 0,
    right = 0,
    hunk = 0
  const lines: PatchLine[] = []
  for (const text of patch.split('\n')) {
    const header = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(text)
    if (header) {
      left = Number(header[1])
      right = Number(header[2])
      hunk++
    }
    const row: PatchLine = { text, type: 'header', hunk }
    if (hunk && text.startsWith('-')) Object.assign(row, { type: 'remove', old: left++ })
    if (hunk && text.startsWith('+')) Object.assign(row, { type: 'add', next: right++ })
    if (hunk && text.startsWith(' ')) Object.assign(row, { type: 'same', old: left++, next: right++ })
    lines.push(row)
  }
  return lines
}
export function validAnchor(files: ChangedFile[], anchor: Anchor) {
  const file = files.find((f) => f.path === anchor.path)
  if (!file?.patch || file.partial) return false
  const start = anchor.start ?? anchor.line
  if (start < 1 || start > anchor.line) return false
  const key = anchor.side === 'RIGHT' ? 'next' : 'old'
  const lines = parsePatch(file.patch)
  const eligible = (row: PatchLine) => anchor.side === 'RIGHT' || row.type === 'remove'
  const from = lines.find((row) => row[key] === start && eligible(row))
  return (
    !!from && lines.some((row) => row.hunk === from.hunk && row[key] === anchor.line && eligible(row))
  )
}
export function lineBody(line: Inline) {
  if (!line.suggestion) return line.body
  const longest = Math.max(2, ...(line.body.match(/`+/g) ?? []).map((b) => b.length))
  const fence = String.fromCharCode(96).repeat(longest + 1)
  return fence + 'suggestion\n' + line.body + '\n' + fence
}
export const fileKey = (file: ChangedFile) => file.path + '@' + file.sha
