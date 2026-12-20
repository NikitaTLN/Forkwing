import { test, expect } from '@playwright/test'
import { button, desktop, profile, radio, screenshot, title } from './desktop'
test('launch, cancel connection and restore appearance', async () => {
  const dir = await profile()
  const first = await desktop(dir)
  const { page } = first
  try {
    await expect(title(page, 'Open a project')).toBeVisible()
    await first.size(1080, 660)
    await screenshot(page, 'welcome')
    await button(page, 'Connect GitHub').click()
    await expect(title(page, 'Connect GitHub')).toBeVisible()
    await screenshot(page, 'connect')
    await button(page, 'Back').click()
    await button(page, 'Appearance').click()
    await expect(radio(page, /Sheet/)).toBeChecked()
    await expect(radio(page, 'System')).toBeChecked()
    await radio(page, /Index/).click()
    await radio(page, 'Dark').click()
    await screenshot(page, 'appearance')
    await button(page, 'Done').click()
    await expect(button(page, 'Appearance')).toBeFocused()
  } finally {
    await first.close()
  }
  const second = await desktop(dir)
  try {
    await expect(title(second.page, 'Open a project')).toBeVisible()
    await expect(second.page.locator('html')).toHaveAttribute('data-layout', 'Index')
    await expect(second.page.locator('html')).toHaveAttribute('data-dark', 'true')
    await button(second.page, 'Try a sample project').click()
    await expect(second.page.getByText('lumen/desktop', { exact: true }).first()).toBeVisible()
  } finally {
    await second.close()
  }
})
