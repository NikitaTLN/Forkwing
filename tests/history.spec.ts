import { test, expect } from '@playwright/test'
import { desktop, button, title, screenshot, radio } from './desktop'
import { scan } from './accessibility'

test('opens the actual branch history, reads a patch and returns to the same row', async () => {
  const { page, close, size } = await desktop()
  try {
    await button(page, 'Try a sample project').click()
    const activity = page.getByRole('button', { name: /Commit history on main/ })
    await expect(activity.locator('.activity-plot>span')).toHaveCount(28)
    await activity.click()
    await expect(title(page, 'Commit history')).toBeVisible()
    await scan(page, 'Commit history')
    await screenshot(page, 'commits')
    const row = page.getByRole('button', { name: /Clarify the notebook export/ })
    const sha = (await row.getAttribute('data-return'))!.slice('commit-'.length)
    await row.click()
    await expect(title(page, 'Clarify the notebook export menu')).toBeVisible()
    await expect(page.locator('.commit-patch')).toContainText('Export notebook')
    await scan(page, 'Single commit')
    await expect(page.getByText(/may come from a fork/)).toHaveCount(0)
    await screenshot(page, 'commit')
    await button(page, 'Appearance').click()
    await radio(page, /Index/).click()
    await radio(page, 'Dark').click()
    await button(page, 'Done').click()
    await size(390, 640)
    await expect(page.locator('.commit-patch')).toBeVisible()
    expect(await page.locator('.reader').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThan(3)
    await button(page, 'Back').click()
    await expect(row).toBeFocused()
    await button(page, 'Back').click()
    await expect(activity).toBeFocused()
    const find = page.getByRole('searchbox', { name: 'Search issues and PRs' })
    await find.fill('https://github.com/lumen/desktop/commit/' + sha)
    await find.press('Enter')
    await expect(title(page, 'Clarify the notebook export menu')).toBeVisible()
    await expect(page.getByText(/may come from a fork/)).toBeVisible({ timeout: 2000 })
  } finally {
    await close()
  }
})
