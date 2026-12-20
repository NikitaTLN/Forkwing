import { test, expect, type Page } from '@playwright/test'
import { desktop, button, title, screenshot, radio } from './desktop'
import { scan } from './accessibility'
const base = 'https://github.com/lumen/desktop'
const jump = async (page: Page, target: string) => {
  const search = page.getByRole('searchbox', { name: 'Search issues and PRs' })
  await search.fill(base + target)
  await search.press('Enter')
}
async function selected(page: Page, id: string) {
  const target = page.locator('.message.linked#' + id)
  await expect(target).toBeFocused()
  await expect(target).toBeInViewport({ ratio: 0.7 })
}
test('follows issue and PR permalink formats, shorthand, relative anchors and line discussions', async () => {
  const { page, close, size } = await desktop()
  try {
    await button(page, 'Try a sample project').click()
    await jump(page, '/pull/482#issuecomment-2')
    await selected(page, 'issuecomment-2')
    await scan(page, 'Selected comment')
    await screenshot(page, 'comment')
    await button(page, 'Leave a review').click()
    await page.locator('#issuecomment-2 .message-time').click()
    await expect(button(page, 'Leave a review')).toHaveAttribute('aria-pressed', 'true', {
      timeout: 2000,
    })
    await page.getByRole('link', { name: /discussion about tab order/ }).click()
    await selected(page, 'discussion_r7')
    await button(page, 'Reply to thread').click()
    await page.getByLabel('Thread reply').fill('Reply inside the selected thread')
    await button(page, 'View file').click()
    await selected(page, 'discussion_r7')
    await expect(page.getByLabel('Thread reply')).toHaveValue('Reply inside the selected thread')
    await button(page, 'Back to change').click()
    await expect(page.getByLabel('Thread reply')).toHaveValue('Reply inside the selected thread')
    await jump(page, '/pull/482#pullrequestreview-3')
    await selected(page, 'pullrequestreview-3')
    await jump(page, '/pull/482/files#r7')
    await selected(page, 'discussion_r7')
    await button(page, 'Appearance').click()
    await radio(page, /Index/).click()
    await radio(page, 'Dark').click()
    await button(page, 'Done').click()
    await size(390, 640)
    await jump(page, '/issues/482#issuecomment-2')
    await selected(page, 'issuecomment-2')
    await screenshot(page, 'comment-index-compact')
    await page.getByRole('link', { name: '#458' }).click()
    await expect(title(page, 'Keep typing when a tab closes')).toBeVisible()
    await jump(page, '/pull/482#issuecomment-98765')
    await expect(page.locator('.link-missing')).toBeInViewport()
    await expect(page.locator('.message.linked')).toHaveCount(0)
  } finally {
    await close()
  }
})

test('crosses repositories at the exact comment and quotes without replacing either draft', async () => {
  const { page, close } = await desktop()
  try {
    await button(page, 'Try a sample project').click()
    await jump(page, '/issues/471#issuecomment-1')
    await selected(page, 'issuecomment-1')
    const reply = page.getByLabel('Reply to the discussion')
    await reply.fill('A partial reply')
    await page.getByRole('link', { name: 'the web discussion' }).click()
    await expect(title(page, 'Long headings overlap the share menu')).toBeVisible()
    await selected(page, 'issuecomment-1')
    await expect(reply).toHaveValue('')
    await button(page, 'Back').click()
    await expect(title(page, 'The exported pages are out of order')).toBeVisible()
    await expect(reply).toHaveValue('A partial reply')
    await button(page, 'Quote reply to Theo Hall').click()
    await expect(reply).toHaveValue(/^A partial reply\n\n> I can reproduce/)
    await page
      .locator('.message .prose')
      .first()
      .evaluate((body) => {
        const start = body.querySelector('p')!.firstChild!
        const range = document.createRange()
        range.setStart(start, 0)
        range.setEnd(start, 15)
        window.getSelection()!.removeAllRanges()
        window.getSelection()!.addRange(range)
      })
    await button(page, 'Quote reply to Theo Hall').click()
    await expect(reply).toHaveValue(/\n> I can reproduce\s*$/)
    await expect(reply).toBeFocused()
    await page.getByRole('link', { name: '#473' }).click()
    await expect(title(page, 'Export notes as Markdown')).toBeVisible()
    const review = page.getByLabel('Review comment')
    await review.fill('Private review')
    await button(page, 'Quote reply to Theo Hall').click()
    await expect(reply).toHaveValue(/^> I tried/)
    await button(page, 'Leave a review').click()
    await expect(review).toHaveValue('Private review')
  } finally {
    await close()
  }
})
