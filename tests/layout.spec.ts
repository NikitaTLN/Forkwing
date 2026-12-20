import { test, expect, type Page } from '@playwright/test'
import { button, desktop, radio, screenshot, title } from './desktop'

async function fits(page: Page, location: string) {
  const issues = await page.evaluate(() => {
    const problems: string[] = []
    for (const node of document.querySelectorAll<HTMLElement>(
      '.workspace,.tools,.reader,.article,.project-heading,.editor,.issue-settings,.item,.dialog-heading,dialog,.launch,.launch-main,.file-patch,.workflow,.group,.filters,.check-list',
    )) {
      if (!node.clientWidth) continue
      if (node.scrollWidth > node.clientWidth + 3)
        problems.push(node.className + ': ' + node.scrollWidth + ' / ' + node.clientWidth)
    }
    for (const node of document.querySelectorAll<HTMLElement>(
      '.tool-actions button,.add-tab,.account,.find input,.article h1,.submit button,.file-patch .patch-title,.navigation button:last-child',
    )) {
      const rect = node.getBoundingClientRect()
      if (rect.left < -2 || rect.right > innerWidth + 2 || rect.width < 14)
        problems.push(
          (node.title || node.className || node.textContent) +
            ' at ' +
            Math.round(rect.left) +
            ' to ' +
            Math.round(rect.right),
        )
    }
    const search = document.querySelector<HTMLInputElement>('.index .find input')
    if (search?.clientWidth && !search.value) {
      const ctx = document.createElement('canvas').getContext('2d')!
      ctx.font = getComputedStyle(search, '::placeholder').font || getComputedStyle(search).font
      if (ctx.measureText(search.placeholder).width > search.clientWidth + 1)
        problems.push('Search placeholder is clipped')
    }
    return { viewport: innerWidth, problems }
  })
  expect.soft(issues.problems, location + ' • ' + issues.viewport).toEqual([])
}
test('follows System changes, overrides them and preserves text and selection through keyboard settings', async () => {
  const { page, close } = await desktop()
  try {
    await expect(title(page, 'Open a project')).toBeVisible()
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
    await expect(page.locator('html')).toHaveAttribute('data-dark', 'true')
    await button(page, 'Try a sample project').click()
    await button(page, 'Review change').click()
    const area = page.getByLabel('Review comment')
    await area.fill('Keyboard feedback')
    await area.evaluate((e: HTMLTextAreaElement) => e.setSelectionRange(3, 10))
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+,' : 'Control+,')
    await expect(page.getByRole('dialog')).toBeVisible()
    await radio(page, /Sheet/).focus()
    await page.keyboard.press('ArrowRight')
    await expect(radio(page, /Index/)).toBeChecked()
    await radio(page, 'System').focus()
    await page.keyboard.press('ArrowRight')
    await expect(radio(page, 'Light')).toBeChecked()
    await page.keyboard.press('Escape')
    await expect(area).toBeFocused()
    await expect(area).toHaveValue('Keyboard feedback')
    expect(await area.evaluate((e: HTMLTextAreaElement) => [e.selectionStart, e.selectionEnd])).toEqual([
      3, 10,
    ])
    await expect(page.locator('html')).toHaveAttribute('data-dark', 'false')
    await page.emulateMedia({ colorScheme: 'light' })
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(page.locator('html')).toHaveAttribute('data-dark', 'false')
    await expect(area).toBeInViewport()
  } finally {
    await close()
  }
})

test('keeps controls and readable content inside compact and wide windows', async () => {
  test.setTimeout(110000)
  const { page, size, close } = await desktop()
  try {
    await size(395, 625)
    await expect(title(page, 'Open a project')).toBeVisible()
    await fits(page, 'First launch')
    await button(page, 'Try a sample project').click()
    for (const layout of ['Sheet', 'Index']) {
      await button(page, 'Appearance').click()
      await radio(page, new RegExp(layout)).click()
      await radio(page, layout === 'Sheet' ? 'Dark' : 'Light').click()
      await fits(page, 'Settings')
      await button(page, 'Done').click()
      await button(page, 'Overview').click()
      await expect(title(page, 'Lumen')).toBeVisible()
      for (const width of [390, 445, 690, 710, 845, 940, 995, 1085, 1121, 1190, 1260, 1360]) {
        await size(width, 730)
        await fits(page, layout + ' overview')
      }
      await screenshot(page, layout === 'Sheet' ? 'sheet-dark' : 'index-light')
      await size(390, 640)
      await button(page, 'PRs').click()
      await page.getByRole('button', { name: /Keep my tabs/ }).click()
      await expect(button(page, 'Preview review')).toBeVisible()
      await fits(page, layout + ' change')
      await page.getByRole('button', { name: /View code/ }).click()
      await expect(button(page, 'Next file')).toBeVisible()
      await fits(page, layout + ' diff')
      await button(page, 'Comment on new line 2').click()
      await page.getByLabel('Line comment 1').fill('Test feedback')
      await fits(page, layout + ' inline review')
      await button(page, 'Issues').click()
      await page.getByRole('button', { name: /exported pages/ }).click()
      await button(page, 'Organize').click()
      await fits(page, layout + ' issue')
      await button(page, 'Checks').click()
      await page.getByRole('button', { name: /Editor snapshots/ }).click()
      await fits(page, layout + ' runs')
      await button(page, 'For me').click()
      await expect(title(page, 'For me')).toBeVisible()
      await fits(page, layout + ' queue')
      await button(page, 'Overview').click()
    }
  } finally {
    await close()
  }
})
