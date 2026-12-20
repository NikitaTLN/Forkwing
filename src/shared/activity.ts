import type { Commit } from './model'

// Bucket by the local calendar day. A week containing a clock change still has seven days.
const day = 86_400_000
function ordinal(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / day
}
export function activity(commits: Commit[], today = new Date()) {
  const end = ordinal(today)
  const days = Array.from({ length: 28 }, (_, i) => ({
    date: new Date(today.getFullYear(), today.getMonth(), today.getDate() - 27 + i),
    count: 0,
  }))
  let total = 0
  for (const commit of commits) {
    const index = 27 - (end - ordinal(new Date(commit.time)))
    if (days[index]) {
      days[index].count++
      total++
    }
  }
  return { days, total, peak: Math.max(...days.map((d) => d.count)) }
}
