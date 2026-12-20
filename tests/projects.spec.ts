import { test, expect, type Page } from '@playwright/test'
import { button, desktop, profile, title, radio, screenshot } from './desktop'
import { scan } from './accessibility'
import path from 'node:path'

const tabs = (page: Page) => page.getByRole('navigation', { name: 'Repository tabs' })
const tab = (page: Page, name: string) => tabs(page).getByRole('button', { name, exact: true })
const reply = (page: Page) => page.getByLabel('Reply to the discussion')
const shortcut = process.platform === 'darwin' ? 'Meta' : 'Control'

test('keeps the editor, search history and caret independent when opening and closing repository tabs', async () => {
  test.setTimeout(80000)
  const { page, close, size } = await desktop()
  try {
    await button(page, 'Try a sample project').click()
    const search = page.getByRole('searchbox', { name: 'Search issues and PRs' })
    await search.fill('#471')
    await search.press('Enter')
    await page.getByRole('button', { name: /exported pages/ }).click()
    await reply(page).fill('For desktop only · текст')
    await reply(page).evaluate((t: HTMLTextAreaElement) => t.setSelectionRange(4, 11))
    await button(page, 'Open repository in a tab').click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^lumen\/web/ })
      .click()
    await expect(title(page, 'Lumen Web')).toBeVisible({ timeout: 20000 })
    await expect(tab(page, 'lumen/web')).toHaveAttribute('aria-current', 'page')
    await button(page, 'Issues').click()
    await page.getByRole('button', { name: /Long headings overlap/ }).click()
    await expect(reply(page)).toHaveValue('')
    await reply(page).fill('For the website')
    await page.keyboard.press('Control+Shift+Tab')
    await expect(reply(page)).toHaveValue('For desktop only · текст')
    await expect(reply(page)).toBeFocused()
    expect(
      await reply(page).evaluate((t: HTMLTextAreaElement) => [t.selectionStart, t.selectionEnd]),
    ).toEqual([4, 11])
    await button(page, 'Back').click()
    await expect(search).toHaveValue('#471')
    await tab(page, 'lumen/web').click()
    await expect(reply(page)).toHaveValue('For the website')
    await button(page, 'Overview').click()
    await expect(title(page, 'Lumen Web')).toBeVisible()
    await size(1250, 830)
    await expect
      .poll(() =>
        tabs(page)
          .locator('.tab-name')
          .evaluateAll((names) => names.every((n) => n.scrollWidth <= n.clientWidth)),
      )
      .toBe(true)
    await screenshot(page, 'tabs-overview')
    await button(page, 'Appearance').click()
    await radio(page, /Index/).click()
    await radio(page, 'Dark').click()
    await button(page, 'Done').click()
    await expect(tab(page, 'lumen/web')).toHaveAttribute('aria-current', 'page')
    await screenshot(page, 'tabs-index')
    await expect(tab(page, 'lumen/desktop')).toBeInViewport({ ratio: 0.99 })
    await expect(tab(page, 'lumen/web')).toBeInViewport({ ratio: 0.99 })
    await size(390, 640)
    await expect(button(page, 'Open repository in a tab')).toBeInViewport()
    await screenshot(page, 'tabs-compact')
    await page.keyboard.press(shortcut + '+w')
    await expect(tab(page, 'lumen/web')).toHaveCount(0)
    await expect(tab(page, 'lumen/desktop')).toHaveAttribute('aria-current', 'page')
    await expect(search).toHaveValue('#471')
    await page.keyboard.press(shortcut + '+t')
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^lumen\/web/ })
      .click()
    await expect(title(page, 'Lumen Web')).toBeVisible()
    await button(page, 'Close lumen/desktop').click()
    await expect(tab(page, 'lumen/desktop')).toHaveCount(0)
    await expect(tab(page, 'lumen/web')).toBeFocused({ timeout: 2000 })
    await expect(title(page, 'Lumen Web')).toBeVisible()
    await button(page, 'Issues').click()
    await page.getByRole('button', { name: /Long headings overlap/ }).click()
    await expect(reply(page)).toHaveValue('For the website')
  } finally {
    await close()
  }
})

test('returning by mouse never focuses a different repository tab', async () => {
  const { page, close } = await desktop()
  try {
    await button(page, 'Try a sample project').click()
    await button(page, 'Open repository in a tab').click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^lumen\/web/ })
      .click()
    await expect(title(page, 'Lumen Web')).toBeVisible()
    await tab(page, 'lumen/desktop').click()
    await expect(tab(page, 'lumen/desktop')).toHaveAttribute('aria-current', 'page')
    await tab(page, 'lumen/web').click()
    await expect(tab(page, 'lumen/web')).toHaveAttribute('aria-current', 'page')
    await expect(page.getByRole('main')).toBeFocused({ timeout: 2400 })
    await page.keyboard.press('Delete')
    await expect(tab(page, 'lumen/desktop')).toBeVisible()
  } finally {
    await close()
  }
})

test('returns from a cross-repository permalink without replacing an open tab or its draft selection', async () => {
  const { page, close } = await desktop()
  try {
    await button(page, 'Try a sample project').click()
    await button(page, 'Open repository in a tab').click()
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^lumen\/web/ })
      .click()
    await button(page, 'Issues').click()
    await page.getByRole('button', { name: /Support keyboard navigation/ }).click()
    await reply(page).fill('Working in the web tab')
    await reply(page).evaluate((t: HTMLTextAreaElement) => t.setSelectionRange(3, 10))
    await tab(page, 'lumen/desktop').click()
    await button(page, 'Issues').click()
    await page.getByRole('button', { name: /exported pages/ }).click()
    await page.getByRole('link', { name: 'the web discussion' }).click()
    await expect(title(page, 'Long headings overlap the share menu')).toBeVisible()
    await expect(page.locator('.message.linked')).toBeFocused()
    await button(page, 'Back').click()
    await expect(title(page, 'The exported pages are out of order')).toBeVisible()
    await tab(page, 'lumen/web').click()
    await expect.soft(reply(page)).toHaveValue('Working in the web tab', { timeout: 2500 })
    await expect(reply(page)).toBeFocused({ timeout: 2500 })
    expect(
      await reply(page).evaluate((t: HTMLTextAreaElement) => [t.selectionStart, t.selectionEnd]),
    ).toEqual([3, 10])
    await button(page, 'Back').click()
    await expect(title(page, 'Issues')).toBeVisible()
    await tab(page, 'lumen/desktop').click()
    await button(page, 'Back').click()
    await expect(title(page, 'Issues')).toBeVisible()
  } finally {
    await close()
  }
})

test('restores a filtered diff, inline editor and caret when switching repository tabs', async () => {
  const { page, close } = await desktop()
  try {
    await button(page, 'Try a sample project').click()
    await button(page, 'Review change').click()
    await page.getByRole('button', { name: /View code/ }).click()
    const filter = page.getByRole('searchbox', { name: 'Filter changed files' })
    await filter.fill('src/session')
    await button(page, 'Comment on new line 4').click()
    const line = page.getByLabel('Line comment 1')
    await line.fill('The edited line')
    await line.evaluate((t: HTMLTextAreaElement) => t.setSelectionRange(4, 10))
    await page.keyboard.press(shortcut + '+t')
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^lumen\/web/ })
      .click()
    await expect(title(page, 'Lumen Web')).toBeVisible()
    await page.keyboard.press('Control+Tab')
    await expect(line).toHaveValue('The edited line')
    await expect.soft(filter).toHaveValue('src/session', { timeout: 2000 })
    await expect(line).toBeFocused({ timeout: 2000 })
    expect(await line.evaluate((t: HTMLTextAreaElement) => [t.selectionStart, t.selectionEnd])).toEqual([
      4, 10,
    ])
    await filter.focus()
    await filter.evaluate((t: HTMLInputElement) => t.setSelectionRange(0, 3))
    await tab(page, 'lumen/web').click()
    await expect(title(page, 'Lumen Web')).toBeVisible()
    await tab(page, 'lumen/desktop').click()
    await expect(filter).toBeFocused()
    expect(await filter.evaluate((t: HTMLInputElement) => [t.selectionStart, t.selectionEnd])).toEqual([
      0, 3,
    ])
  } finally {
    await close()
  }
})

test('applies a local thumbnail to the right tab and project, restores it after restart and removes it', async () => {
  test.setTimeout(80000)
  const dir = await profile()
  const first = await desktop(dir)
  try {
    const { page } = first
    await button(page, 'Try a sample project').click()
    await button(page, 'Add repository logo').click()
    await scan(page, 'Project logo editor')
    const file = page.getByLabel('Logo file')
    await file.setInputFiles({
      name: 'invalid.png',
      mimeType: 'image/png',
      buffer: Buffer.from('<svg></svg>'),
    })
    await expect(page.getByRole('alert')).toContainText('PNG')
    await file.setInputFiles(path.resolve('assets/icon.png'))
    await expect(page.locator('.logo-preview img')).toBeVisible()
    await screenshot(page, 'logo-picker')
    await button(page, 'Save logo').click()
    await expect(page.locator('.project-logo img')).toBeVisible({ timeout: 20000 })
    await expect(tab(page, 'lumen/desktop').locator('img')).toBeVisible()
    await button(page, 'Open repository in a tab').click()
    await expect(page.locator('.project-list img')).toHaveCount(1)
    await page
      .getByRole('dialog')
      .getByRole('button', { name: /^lumen\/web/ })
      .click()
    await expect(title(page, 'Lumen Web')).toBeVisible()
    await expect(page.locator('.project-logo img')).toHaveCount(0)
    await screenshot(page, 'logos')
  } finally {
    await first.close()
  }
  const next = await desktop(dir)
  try {
    const { page } = next
    await button(page, 'Try a sample project').click()
    await expect(title(page, 'Lumen Web')).toBeVisible()
    await expect(tab(page, 'lumen/desktop').locator('img')).toBeVisible()
    await tab(page, 'lumen/desktop').click()
    await button(page, 'Change repository logo').click()
    await expect(button(page, 'Save logo')).toBeDisabled()
    await button(page, 'Remove logo').click()
    await button(page, 'Save logo').click()
    await expect(button(page, 'Add repository logo')).toBeVisible()
    await expect(tab(page, 'lumen/desktop').locator('img')).toHaveCount(0)
  } finally {
    await next.close()
  }
})
