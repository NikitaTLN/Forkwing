import { test, expect } from '@playwright/test'
import { desktop, button, title } from './desktop'
import { destination } from '../src/shared/links'
import { direct } from '../src/main/transport'
import { parse, comment } from '../src/main/github/types'

test('opens an exact public GitHub comment directly at launch', async () => {
  test.skip(process.env.FORKWING_LINK_TEST !== '1', 'Opt into anonymous permalink reads')
  test.setTimeout(80000)
  const raw = await direct()(
    '/repos/octocat/Hello-World/issues/comments?per_page=10&sort=created&direction=desc',
  )
  const links = parse(comment.array(), raw)
  const link = links.find(
    (c) =>
      c.html_url &&
      destination(c.html_url)?.repo.toLowerCase() === 'octocat/hello-world' &&
      destination(c.html_url)?.anchor === 'issuecomment-' + c.id,
  )
  expect(link).toBeDefined()
  const { page, close } = await desktop()
  try {
    await button(page, 'Browse a public repository').click()
    await page.getByLabel('Repository or GitHub link').fill(link!.html_url!)
    await button(page, 'Open project').click()
    const active = page.locator('#issuecomment-' + link!.id)
    await expect(active).toBeFocused({ timeout: 30000 })
    await expect(active).toBeInViewport()
    await expect(active.locator('.message-source')).toHaveAttribute(
      'href',
      new RegExp('#issuecomment-' + link!.id + '$'),
    )
    await expect(
      page.getByText('Connect GitHub to publish. Public browsing is read-only.').first(),
    ).toBeVisible()
  } finally {
    await close()
  }
})

test('browse a public GitHub repository without signing in or publishing', async () => {
  test.skip(process.env.FORKWING_PUBLIC_TEST !== '1', 'Opt into anonymous network reads')
  test.setTimeout(120000)
  const { page, close } = await desktop()
  const network: string[] = []
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) network.push(req.url())
  })
  page.setDefaultTimeout(25000)
  try {
    await button(page, 'Browse a public repository').click()
    await page.getByLabel('Repository or GitHub link').fill('https://github.com/octocat/Hello-World')
    await button(page, 'Open project').click()
    await expect(title(page, 'Hello-World')).toBeVisible({ timeout: 25000 })
    await expect(page.getByText('Read-only public access.', { exact: false })).toBeVisible()
    await expect(page.locator('.work-row').first()).toBeVisible({ timeout: 25000 })
    await expect
      .poll(
        () =>
          page
            .locator('.article .avatar img')
            .evaluateAll((images) =>
              images.some(
                (el) =>
                  el instanceof HTMLImageElement &&
                  el.src.startsWith('data:image/') &&
                  el.naturalWidth > 0,
              ),
            ),
        { timeout: 20000 },
      )
      .toBe(true)
    await button(page, 'Files').click()
    await page
      .locator('.file-list button')
      .filter({ hasText: /readme/i })
      .first()
      .click()
    await expect(page.locator('.file-content')).toContainText(/Hello/i, { timeout: 25000 })
    await button(page, 'PRs').click()
    await page.locator('.work-row').first().click()
    await page.getByRole('button', { name: /View code/ }).click()
    await expect(page.locator('.diff-summary')).toContainText(/file/, { timeout: 25000 })
    await button(page, 'Return to review').click()
    await page.getByLabel('Review comment').fill('Local preview only')
    await button(page, 'Preview review').click()
    await expect(page.getByRole('dialog')).toContainText('Public browsing is read-only')
    await expect(button(page, 'Submit review')).toHaveCount(0)
    await button(page, 'Keep editing').click()
    expect(network).toEqual([])
    await page.getByRole('button', { name: /Projects and account/ }).click()
    await button(page, 'Close project').click()
    await expect(title(page, 'Open a project')).toBeVisible()
  } finally {
    await close()
  }
})
