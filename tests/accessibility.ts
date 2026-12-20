import { expect, type Page } from '@playwright/test'
import AxeBuilder from '@axe-core/playwright'

export async function scan(page: Page, name: string) {
  const { violations } = await new AxeBuilder({ page })
    .setLegacyMode(true)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  const findings = violations.map((v) => ({
    rule: v.id,
    nodes: v.nodes.slice(0, 5).map((node) => ({ target: node.target, detail: node.failureSummary })),
  }))
  expect.soft(findings, name).toEqual([])
}
