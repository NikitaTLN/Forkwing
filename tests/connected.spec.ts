import { test, expect, type ElectronApplication, type Page } from '@playwright/test'
import { build } from 'esbuild'
import { cp, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { button, desktop, profile, title, radio, screenshot } from './desktop'
import { thread } from './harness'
import { scan } from './accessibility'

let entry: string
test.beforeAll(async () => {
  entry = await profile()
  await cp('dist', entry, { recursive: true })
  await writeFile(
    path.join(entry, 'package.json'),
    JSON.stringify({ name: 'forkwing-test', version: '0.0.0', main: 'main.cjs' }),
  )
  await build({
    bundle: true,
    entryPoints: ['src/main/index.ts'],
    platform: 'node',
    target: 'node24',
    external: ['electron'],
    define: { __FORKWING_CLIENT_ID__: '""' },
    outfile: path.join(entry, 'main.cjs'),
    plugins: [
      {
        name: 'offline-transport',
        setup(build) {
          build.onResolve({ filter: /^\.\/service$/ }, (args) => {
            if (args.importer === path.resolve('src/main/index.ts'))
              return { path: path.resolve('tests/fixture-service.ts') }
          })
        },
      },
    ],
  })
})
type Runtime = {
  forkwingTest: {
    agent: {
      starts: number
      runs: number
      approved: boolean
      hold: boolean
      aborted: number
      prompt: string
      confirmations: number
    }
    opened: string[]
    denied: boolean
    offline: boolean
    commentFailure: number
    pagedComment: string
    failOverview: boolean
    holdLogo: boolean
    releaseLogo?: () => void
    limited: boolean
    extra: boolean
    hold: boolean
    resume?: () => void
    large: boolean
    repo: {
      writes: unknown[]
      identity: { id: number }
      project: { default_branch: string; description: string }
      issue: { body: string }
      pull: { head: { sha: string }; title: string }
      threads: unknown[]
    }
  }
}
const command = async (
  app: ElectronApplication,
  action:
    | 'deny'
    | 'offline'
    | 'online'
    | 'switch'
    | 'push'
    | 'writes'
    | 'large'
    | 'limited'
    | 'add'
    | 'revoke',
) =>
  app.evaluate((_, a) => {
    const data = (globalThis as unknown as Runtime).forkwingTest
    if (a === 'deny') data.denied = true
    if (a === 'limited') data.limited = true
    if (a === 'add' || a === 'revoke') data.extra = a === 'add'
    if (a === 'large') data.large = true
    if (a === 'offline' || a === 'online') data.offline = a === 'offline'
    if (a === 'switch') data.repo.identity.id++
    if (a === 'push') data.repo.pull.head.sha = 'e'.repeat(40)
    return data.repo.writes.length
  }, action)

async function connect(page: Page, device = false) {
  await button(page, 'Connect GitHub').click()
  if (device) {
    await radio(page, 'GitHub App').click()
    await page.getByLabel('GitHub App client ID').fill('sample-app')
    await button(page, 'Continue to GitHub').click()
    await expect(page.getByText('TEST-CODE')).toBeVisible()
  } else await button(page, 'Use GitHub CLI').click()
  await expect(title(page, 'Choose a project')).toBeVisible()
  await expect(page.getByText('Test Reviewer · @tester')).toBeVisible()
  await page.getByRole('button', { name: /fixture\/lab .*Test repository/ }).click()
  await expect(title(page, 'lab')).toBeVisible()
}
const report = (page: Page) => page.getByRole('button', { name: /Example issue/ }).first()
const reply = (page: Page) => page.getByLabel('Reply to the discussion')
const dialog = (page: Page) => page.getByRole('dialog')

test('keeps long branch names inside the repository header at every size', async () => {
  const { app, page, close, size } = await desktop(undefined, entry)
  try {
    await app.evaluate(() => {
      const { project } = (globalThis as unknown as Runtime).forkwingTest.repo
      project.default_branch = 'feature/' + 'documentation-'.repeat(12)
      project.description += ' · ' + 'overview'.repeat(20)
    })
    await connect(page)
    for (const layout of ['Sheet', 'Index']) {
      if (layout === 'Index') {
        await button(page, 'Appearance').click()
        await radio(page, /Index/).click()
        await button(page, 'Done').click()
      }
      for (const width of [390, 701, 860, 1080, 1360]) {
        await size(width, 740)
        const bounds = await page
          .locator('.project-heading')
          .evaluate((e) => e.scrollWidth - e.clientWidth)
        expect.soft(bounds, layout + ' ' + width).toBeLessThan(3)
      }
    }
    await page.getByRole('button', { name: /Commit history on feature/ }).click()
    await page.getByRole('button', { name: /Retain the selected/ }).click()
    await expect(page.locator('.commit-file')).toBeVisible()
  } finally {
    await close()
  }
})

test('allows an owner to copy a local response when the GitHub item cannot be reopened', async () => {
  const dir = await profile()
  const first = await desktop(dir, entry)
  try {
    await connect(first.page)
    await report(first.page).click()
    await reply(first.page).fill('Keep this private response')
    await expect(first.page.getByText('Saved locally · Not published')).toBeVisible()
  } finally {
    await first.close()
  }
  const { app, page, close } = await desktop(dir, entry)
  try {
    await expect(title(page, 'lab')).toBeVisible()
    await button(page, 'Local drafts').click()
    await command(app, 'offline')
    await page.getByRole('button', { name: /Discussion reply #1/ }).click()
    const text = page.getByLabel('Local discussion reply')
    await expect(text).toHaveValue('Keep this private response')
    await expect(text).toHaveAttribute('readonly', '')
    await expect(button(page, 'Preview reply')).toHaveCount(0)
    await screenshot(page, 'local-only')
    await command(app, 'online')
    await button(page, 'Retry').first().click()
    await expect(reply(page)).toHaveValue('Keep this private response')
    await command(app, 'limited')
    await button(page, 'Refresh').click()
    await expect(page.getByText(/Showing saved results/)).toBeVisible()
    await expect(reply(page)).toHaveValue('Keep this private response')
    expect(await command(app, 'writes')).toBe(0)
  } finally {
    await close()
  }
})

test('disambiguates identical thread draft excerpts and reopens the intended editor', async () => {
  const { page, app, close } = await desktop(undefined, entry)
  try {
    await app.evaluate((_, entry) => {
      ;(globalThis as unknown as Runtime).forkwingTest.repo.threads = [entry, { ...entry, id: 124 }]
    }, thread)
    await connect(page)
    await button(page, 'Review change').click()
    await page.getByRole('button', { name: /View code/ }).click()
    const start = 'The same introduction. '.repeat(3)
    for (const [i, ending] of ['First answer', 'Second answer'].entries()) {
      await button(page, 'Reply to thread').first().click()
      await page
        .getByLabel('Thread reply', { exact: true })
        .nth(i)
        .fill(start + ending)
    }
    await button(page, 'Local drafts').click()
    await expect(page.getByText('GitHub comment 123')).toBeVisible()
    await page.getByText('GitHub comment 124').click()
    const target = page.getByLabel('Thread reply', { exact: true }).nth(1)
    await expect(target).toBeFocused()
    await expect(target).toHaveValue(start + 'Second answer')
  } finally {
    await close()
  }
})

test('preserves change state, number and check status in compact lists', async () => {
  const { page, size, close } = await desktop(undefined, entry)
  try {
    await connect(page)
    await size(390, 760)
    await button(page, 'PRs').click()
    await radio(page, 'All').click()
    for (const layout of ['Sheet', 'Index']) {
      if (layout === 'Index') {
        await button(page, 'Appearance').click()
        await radio(page, /Index/).click()
        await button(page, 'Done').click()
      }
      for (const [i, status] of ['Draft change', 'Closed', 'Merged'].entries()) {
        const row = page.locator('.work-row').nth(i)
        await expect(row.getByText(status, { exact: true })).toBeVisible()
        await expect(row.getByText('#' + (i + 2), { exact: true })).toBeVisible()
        await expect(row.getByText('1 check passed')).toBeVisible()
      }
      await screenshot(page, 'compact-states-' + layout)
    }
  } finally {
    await close()
  }
})

test('marks only the submitted response when other drafts share a pull request', async () => {
  const { app, page, close } = await desktop(undefined, entry)
  try {
    await connect(page)
    await button(page, 'Review change').click()
    await button(page, 'Reply without reviewing').click()
    await reply(page).fill('Private discussion draft')
    await button(page, 'Leave a review').click()
    await page.getByLabel('Review comment').fill('Unconfirmed review')
    await button(page, 'Preview review').click()
    await button(page, 'Comment on #2').click()
    await expect(title(page, 'Submission unconfirmed')).toBeVisible()
    await button(page, 'Local drafts').click()
    const pending = page.getByRole('button', { name: /Review #2/ })
    await expect(pending).toContainText('Submission unconfirmed')
    await expect(page.getByText('Submission unconfirmed')).toHaveCount(1)
    await screenshot(page, 'drafts-unconfirmed')
    await pending.click()
    await button(page, 'Check GitHub').click()
    await expect(title(page, 'Local drafts')).toBeVisible()
    await expect(pending).toHaveCount(0)
    await page.getByRole('button', { name: /Discussion reply #2/ }).click()
    await expect(reply(page)).toHaveValue('Private discussion draft')
    expect(await command(app, 'writes')).toBe(1)
  } finally {
    await close()
  }
})

test('a configured GitHub App offers a direct browser connection and keeps setup optional', async () => {
  const dir = await profile()
  const first = await desktop(dir, entry)
  try {
    await connect(first.page, true)
    await first.page.getByRole('button', { name: /Projects and account/ }).click()
    await button(first.page, 'Switch account or sign out').click()
    await expect(first.page.getByText(/also removes repository logos/)).toBeVisible()
    await button(first.page, 'Sign out').click()
  } finally {
    await first.close()
  }
  const { page, close } = await desktop(dir, entry)
  try {
    await button(page, 'Connect GitHub').click()
    await expect(radio(page, 'GitHub App')).toBeChecked()
    await expect(page.getByLabel('GitHub App client ID')).toBeHidden()
    await expect(button(page, 'Continue to GitHub')).toBeEnabled()
    await screenshot(page, 'connect-browser')
    const setup = page.locator('summary').filter({ hasText: 'Use your own GitHub App' })
    const client = page.getByLabel('GitHub App client ID')
    await setup.click()
    await client.fill('no')
    await setup.click()
    await button(page, 'Continue to GitHub').click()
    await expect(client).toBeVisible()
    await client.fill('sample-app')
    await button(page, 'Continue to GitHub').click()
    await expect(page.getByText('TEST-CODE')).toBeVisible()
    await button(page, 'Cancel').click()
    await expect(title(page, 'Connect GitHub')).toBeVisible()
  } finally {
    await close()
  }
})

test('shows actual check data in both layouts and keeps hidden markup visible before confirming', async () => {
  const { app, page, size, close } = await desktop(undefined, entry)
  try {
    await connect(page)
    await button(page, 'PRs').click()
    const row = page.getByRole('button', { name: /Example pull request/ })
    await expect(row).toContainText('1 check passed')
    await expect(row).toContainText('Review requested')
    await expect(row).not.toContainText('requested your review')
    await screenshot(page, 'connected-changes')
    await button(page, 'Appearance').click()
    await radio(page, /Index/).click()
    await button(page, 'Done').click()
    await size(390, 640)
    await expect(row.getByText('1 check passed')).toBeInViewport()
    await screenshot(page, 'connected-narrow')
    await row.click()
    await size(1100, 800)
    const source = 'Summary **ready**\n\n<!-- internal notes -->\n\n<script>unsafe()</script>'
    await page.getByLabel('Review comment').fill(source)
    await button(page, 'Preview review').click()
    await expect(dialog(page).getByText(/Markdown preview may hide/)).toBeVisible()
    await expect(dialog(page).locator('pre.source-text')).toHaveText(source)
    await expect(dialog(page).locator('script')).toHaveCount(0)
    await screenshot(page, 'source-preview')
    await button(page, 'Show Markdown preview').click()
    await expect(dialog(page).getByText('ready', { exact: true })).toBeVisible()
    await button(page, 'Show exact source').click()
    expect(await dialog(page).locator('pre.source-text').textContent()).toBe(source)
    await button(page, 'Keep editing').click()
    await page.getByLabel('Review comment').fill('Before\u202eafter\u2060.')
    await button(page, 'Preview review').click()
    await expect(dialog(page).locator('pre.source-text')).toHaveText('Before⟦U+202E⟧after⟦U+2060⟧.')
    await button(page, 'Keep editing').click()
    await expect(page.getByLabel('Review comment')).toHaveValue('Before\u202eafter\u2060.')
    expect(await command(app, 'writes')).toBe(0)
  } finally {
    await close()
  }
})

test('keeps the targeted comment focused when its page fails but the exact lookup succeeds', async () => {
  const { app, page, close } = await desktop(undefined, entry)
  try {
    await app.evaluate(() => {
      ;(globalThis as unknown as Runtime).forkwingTest.pagedComment = 'listed'
    })
    await connect(page)
    const search = page.getByRole('searchbox', { name: 'Search issues and PRs' })
    await search.fill('https://github.com/fixture/lab/issues/1#issuecomment-88')
    await search.press('Enter')
    const message = page.locator('#issuecomment-88')
    await expect(message).toBeFocused()
    await expect(message).toContainText('Visible on page')
    const refresh = async (state: string) => {
      await app.evaluate((_, value) => {
        ;(globalThis as unknown as Runtime).forkwingTest.pagedComment = value
      }, state)
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+r' : 'Control+r')
    }
    await refresh('unavailable')
    await expect(message).toContainText('Earlier feedback 1')
    await expect(message).toBeFocused({ timeout: 2400 })
    await refresh('listed')
    await expect(message).toContainText('Visible on page')
    await expect(message).toBeFocused()
    // The paged copy is newer than the last successful exact lookup.
    await app.evaluate(() => {
      ;(globalThis as unknown as Runtime).forkwingTest.commentFailure = 503
    })
    await refresh('unavailable')
    await expect(
      page.getByText('Showing the last copy of this comment. Refresh to try again.'),
    ).toBeVisible()
    await expect(message).toContainText('Visible on page', { timeout: 2000 })
    await expect(message).toBeFocused()
    await app.evaluate(() => {
      ;(globalThis as unknown as Runtime).forkwingTest.commentFailure = 0
    })
    await refresh('unavailable')
    await expect(message).toContainText('Earlier feedback 2')
    await expect(message).toBeFocused()
    expect(await command(app, 'writes')).toBe(0)
  } finally {
    await close()
  }
})

test('distinguishes an unavailable group from empty work and waits for the stored logo', async () => {
  const { app, page, close } = await desktop(undefined, entry)
  try {
    await app.evaluate(() => {
      const fixture = (globalThis as unknown as Runtime).forkwingTest
      fixture.failOverview = fixture.holdLogo = true
    })
    await connect(page)
    await expect(page.getByText('Open PRs could not be loaded.')).toBeVisible()
    await expect(page.getByText('Issues could not be loaded.')).toBeVisible()
    await expect.soft(page.getByText(/No open PRs|No open issues/)).toHaveCount(0, { timeout: 1500 })
    const logo = button(page, 'Add repository logo')
    await expect(logo).toBeDisabled({ timeout: 1500 })
    await app.evaluate(() => {
      const fixture = (globalThis as unknown as Runtime).forkwingTest
      fixture.failOverview = fixture.holdLogo = false
      fixture.releaseLogo?.()
    })
    await expect(logo).toBeEnabled()
    await logo.click()
    await expect(button(page, 'Save logo')).toBeDisabled()
    await button(page, 'Cancel').click()
    await button(page, 'Refresh').click()
    await expect(button(page, 'Review change')).toBeVisible()
    await expect(page.getByText(/could not be loaded/)).toHaveCount(0)
  } finally {
    await close()
  }
})

test('keeps focus on a linked comment beyond the page while refreshing it', async () => {
  const { app, page, close } = await desktop(undefined, entry)
  try {
    await connect(page)
    const search = page.getByRole('searchbox', { name: 'Search issues and PRs' })
    await search.fill('https://github.com/fixture/lab/issues/1#issuecomment-88')
    await search.press('Enter')
    const message = page.locator('#issuecomment-88')
    await expect(message).toBeFocused()
    await expect(message).toContainText('Earlier feedback 1')
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+r' : 'Control+r')
    await expect(message).toContainText('Earlier feedback 2')
    await expect(message).toBeFocused({ timeout: 2400 })
    const refresh = async (status: number) => {
      await app.evaluate((_, code) => {
        ;(globalThis as unknown as Runtime).forkwingTest.commentFailure = code
      }, status)
      await page.keyboard.press(process.platform === 'darwin' ? 'Meta+r' : 'Control+r')
    }
    await refresh(503)
    await expect(
      page.getByText('Showing the last copy of this comment. Refresh to try again.'),
    ).toBeVisible({ timeout: 3500 })
    await expect(message).toContainText('Earlier feedback 2')
    await expect(message).toBeFocused()
    await refresh(0)
    await expect(message).toContainText('Earlier feedback 3')
    await expect(message).toBeFocused()
    await refresh(404)
    await expect(page.getByText(/Could not find this comment/)).toBeVisible()
    await expect(message).toHaveCount(0)
    expect(await command(app, 'writes')).toBe(0)
  } finally {
    await close()
  }
})

test('finds and copies a deep permalink on a long PR, with separate browser and thread actions', async () => {
  const { app, page, close } = await desktop(undefined, entry)
  try {
    const url = 'https://github.com/fixture/lab/pull/2#issuecomment-1014'
    await command(app, 'large')
    await app.evaluate(
      (_, args) => {
        const { repo } = (globalThis as unknown as Runtime).forkwingTest
        repo.issue.body =
          'Compare [the earlier feedback](' +
          args.url +
          ') with [the line reply](https://github.com/fixture/lab/pull/2/files#r126).'
        repo.threads = [
          args.thread,
          { ...args.thread, id: 126, in_reply_to_id: 123, body: 'Confirmed in the new patch.' },
        ]
      },
      { url, thread },
    )
    const opened = () => app.evaluate(() => (globalThis as unknown as Runtime).forkwingTest.opened)
    await connect(page)
    await report(page).click()
    await page.getByRole('link', { name: 'the earlier feedback' }).click()
    const message = page.locator('#issuecomment-1014')
    await expect(message).toBeFocused()
    await expect(message).toBeInViewport()
    await expect(page.locator('.conversation .message')).toHaveCount(30)
    await expect(message).toContainText('Example feedback 14')
    await expect(reply(page)).toBeVisible()
    await expect(page.getByRole('button', { name: /Show later activity/ })).toBeVisible()
    await screenshot(page, 'deep-comment')
    // Intercept the copy event in the fixture. The user's clipboard stays untouched.
    await page.evaluate(() => {
      document.execCommand = (command) => {
        if (command !== 'copy') return false
        const data = new DataTransfer()
        document.dispatchEvent(new ClipboardEvent('copy', { cancelable: true, clipboardData: data }))
        document.documentElement.dataset.copied = data.getData('text/plain')
        return true
      }
    })
    await message.getByRole('button', { name: /Copy link/ }).click()
    await expect(page.locator('html')).toHaveAttribute('data-copied', url)
    expect(await opened()).toEqual([])
    await message.getByRole('link', { name: /comment on GitHub/ }).click()
    await expect.poll(opened).toEqual([url])
    await button(page, 'Back').click()
    await page.getByRole('link', { name: 'the line reply' }).click()
    await expect(page.locator('#discussion_r126')).toBeFocused()
    await expect(page.locator('.linked-thread .thread .message')).toHaveCount(2)
    await button(page, 'Reply to thread').click()
    await expect(page.getByLabel('Thread reply')).toBeVisible()
    expect(await opened()).toEqual([url])
    expect(await command(app, 'writes')).toBe(0)
  } finally {
    await close()
  }
})

test('previews a normal PR reply without sending the separate review', async () => {
  const { app, page, close } = await desktop(undefined, entry)
  try {
    await connect(page)
    await button(page, 'Review change').click()
    await page.getByLabel('Review comment').fill('Review for later')
    await button(page, 'Reply without reviewing').click()
    await reply(page).fill('Conversation only')
    await button(page, 'Preview reply').click()
    await expect(dialog(page)).toContainText('Conversation only')
    await expect(dialog(page)).not.toContainText('Review for later')
    expect(await command(app, 'writes')).toBe(0)
    await button(page, 'Publish reply').click()
    await expect(page.locator('.message.linked')).toContainText('Conversation only')
    await expect(page.locator('.message.linked')).toBeFocused()
    await expect(reply(page)).toHaveValue('')
    await button(page, 'Leave a review').click()
    await expect(page.getByLabel('Review comment')).toHaveValue('Review for later')
    expect(await command(app, 'writes')).toBe(1)
  } finally {
    await close()
  }
})

test('opens a long discussion and navigates a 520-file change with a 1,800-line patch', async () => {
  const { app, page, close } = await desktop(undefined, entry)
  try {
    await command(app, 'large')
    await connect(page)
    await button(page, 'Review change').click()
    await expect(page.locator('.conversation .message')).toHaveCount(30)
    await page.getByRole('button', { name: /Show earlier activity/ }).click()
    await expect(page.locator('.conversation .message')).toHaveCount(60)
    await page.getByRole('button', { name: /View code/ }).click()
    await expect(page.locator('.diff-summary')).toContainText('520 files')
    await expect(page.locator('.patch-line')).toHaveCount(350)
    await page.getByRole('button', { name: /Show more lines/ }).click()
    await expect(page.locator('.patch-line')).toHaveCount(700)
    await button(page, 'Comment on new line 675').click()
    await page.getByLabel('Line comment 1').fill('Near the end of the second page')
    await page.getByLabel('Filter changed files').fill('update-519')
    await button(page, 'project/files/update-519.ts').click()
    await expect(button(page, 'Next file')).toBeDisabled()
    await button(page, 'Appearance').click()
    await radio(page, /Index/).click()
    await button(page, 'Done').click()
    await expect(page.getByLabel('Line comment 1')).toHaveValue('Near the end of the second page')
    await expect(page.getByLabel('Filter changed files')).toHaveValue('update-519')
    await expect(page.getByText('project/files/update-0.ts · new 675')).toBeVisible()
    expect(await command(app, 'writes')).toBe(0)
  } finally {
    await close()
  }
})

for (const layout of ['Sheet', 'Index']) {
  test(
    layout + ' publishes one confirmed reply, resolves a lost receipt and opens the new issue',
    async () => {
      const { app, page, close } = await desktop(undefined, entry)
      try {
        await connect(page, layout === 'Index')
        if (layout === 'Index') {
          await button(page, 'Appearance').click()
          await radio(page, /Index/).click()
          await radio(page, 'Dark').click()
          await button(page, 'Done').click()
        }
        await report(page).click()
        await expect(page.getByText('Saved locally · Not published')).toHaveCount(0)
        await reply(page).fill('Saved answer')
        await expect(page.getByText('Saved locally · Not published')).toBeVisible()
        await expect(page.getByText(/confirm publication to GitHub/)).toBeVisible()
        await screenshot(page, 'reply-' + layout)
        await button(page, 'Preview reply').click()
        await expect(dialog(page)).toContainText('People with access to this private repository')
        await expect(dialog(page)).toContainText('fixture/lab #1')
        await button(page, 'Keep editing').click()
        expect(await command(app, 'writes')).toBe(0)
        await button(page, 'Preview reply').click()
        await button(page, 'Publish reply').click()
        await expect(page.locator('.conversation')).toContainText('Saved answer')
        await expect(page.locator('#issuecomment-100.linked')).toBeFocused()
        await expect(page.locator('#issuecomment-100.linked')).toBeInViewport()
        await expect(reply(page)).toHaveValue('')
        expect(await command(app, 'writes')).toBe(1)
        await reply(page).fill('Lost response')
        await button(page, 'Preview reply').click()
        await button(page, 'Publish reply').click()
        await expect(title(page, 'Submission unconfirmed')).toBeVisible()
        await expect(page.getByText('Saved locally · Not published')).toHaveCount(0)
        await expect(page.locator('.toast')).toHaveCount(0)
        await expect(reply(page)).toHaveValue('Lost response')
        await expect(button(page, 'Preview reply')).toBeDisabled()
        await screenshot(page, 'unconfirmed-' + layout)
        await button(page, 'Check GitHub').click()
        await expect(reply(page)).toHaveValue('')
        await expect(page.locator('.conversation')).toContainText('Lost response')
        expect(await command(app, 'writes')).toBe(2)
        await button(page, 'Organize').click()
        await radio(page, 'Closed').click()
        await button(page, 'Preview changes').click()
        await button(page, 'Update issue').click()
        await expect(page.getByText('Issue #1 · closed')).toBeVisible()
        await button(page, 'New issue').click()
        await page.getByLabel('Title', { exact: true }).fill('Another report')
        await page.getByLabel('Description', { exact: true }).fill('This should open automatically')
        await button(page, 'Preview issue').click()
        await button(page, 'Create issue').click()
        await expect(title(page, 'Another report')).toBeVisible()
        await expect(page.getByText('Issue #8 · open')).toBeVisible()
        expect(await command(app, 'writes')).toBe(4)
      } finally {
        await close()
      }
    },
  )
}
test('isolates untrusted content, stops stale reviews and publishes the updated decision', async () => {
  const { app, page, close } = await desktop(undefined, entry)
  const network: string[] = []
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) network.push(req.url())
  })
  try {
    await connect(page)
    await button(page, 'Review change').click()
    await expect(title(page, 'Example pull request')).toBeVisible()
    await expect(page.getByRole('button', { name: /Load author image/ })).toBeVisible()
    await expect(page.locator('.prose script,.prose [href^="javascript:"],.prose img')).toHaveCount(0)
    await radio(page, 'Approve').click()
    await page.getByLabel('Review comment').fill('Test feedback')
    await button(page, 'Preview review').click()
    await command(app, 'push')
    await button(page, 'Approve #2').click()
    await expect(button(page, 'Keep text and review the new version')).toBeVisible()
    expect(await command(app, 'writes')).toBe(0)
    await button(page, 'Keep text and review the new version').click()
    await expect(radio(page, 'Comment')).toBeChecked()
    await expect(page.getByLabel('Review comment')).toHaveValue('Test feedback')
    await radio(page, 'Request changes').click()
    await button(page, 'Preview review').click()
    await button(page, 'Request changes on #2').click()
    await expect(title(page, 'lab')).toBeVisible()
    await expect(button(page, 'Review change')).toBeFocused()
    await button(page, 'Review change').click()
    await expect(page.locator('.conversation')).toContainText('requested changes')
    await expect(page.getByLabel('Review comment')).toHaveValue('')
    expect(await command(app, 'writes')).toBe(1)
    expect(network).toEqual([])
  } finally {
    await close()
  }
})
test('keeps new grants when a project switch fails during a refresh', async () => {
  const { app, page, close } = await desktop(undefined, entry)
  try {
    await command(app, 'add')
    await connect(page, true)
    await expect(button(page, 'Review change')).toBeVisible()
    await expect(page.getByText('Example pull request').first()).toBeVisible()
    await app.evaluate(() => {
      const fixture = (globalThis as unknown as Runtime).forkwingTest
      Object.assign(fixture, { hold: true, extra: false })
      fixture.repo.pull.title = 'Fresh pull request title'
    })
    await button(page, 'Refresh').click()
    await expect
      .poll(() => app.evaluate(() => !!(globalThis as unknown as Runtime).forkwingTest.resume))
      .toBe(true)
    await page.getByRole('button', { name: /Choose project/ }).click()
    const old = page.getByRole('button', { name: /fixture\/other .*Test repository/ })
    await old.click()
    await expect(page.getByText(/could not find this item/)).toBeVisible()
    await expect(old).toHaveCount(0)
    await expect(page.getByRole('button', { name: /fixture\/lab .*Test repository/ })).toBeVisible()
    await button(page, 'Close').click()
    await expect(page.getByText('Fresh pull request title').first()).toBeVisible()
  } finally {
    await close()
  }
})
test('keeps an inaccessible link error when an older refresh finishes', async () => {
  const { app, page, close } = await desktop(undefined, entry)
  try {
    await connect(page, true)
    await expect(button(page, 'Review change')).toBeVisible()
    await app.evaluate(() => {
      const fixture = (globalThis as unknown as Runtime).forkwingTest
      fixture.hold = true
      fixture.repo.pull.title = 'Updated after navigation'
    })
    await button(page, 'Refresh').click()
    await expect
      .poll(() => app.evaluate(() => !!(globalThis as unknown as Runtime).forkwingTest.resume))
      .toBe(true)
    const find = page.getByRole('searchbox', { name: 'Search issues and PRs' })
    const missingURL = 'https://github.com/fixture/missing/issues/9#issuecomment-456'
    await find.fill(missingURL)
    await find.press('Enter')
    const error = page.getByText('This project is not connected.', { exact: false })
    await expect(error).toBeVisible()
    await app.evaluate(() => {
      ;(globalThis as unknown as Runtime).forkwingTest.resume?.()
    })
    await expect(page.getByText('Updated after navigation').first()).toBeVisible()
    await expect(error).toBeInViewport()
    const dialog = page.getByRole('dialog', { name: 'Repository unavailable' })
    const opened = () => app.evaluate(() => (globalThis as unknown as Runtime).forkwingTest.opened)
    expect(await opened()).toEqual([])
    await dialog.getByRole('link', { name: 'Open on GitHub' }).click()
    await expect.poll(opened).toEqual([missingURL])
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
    await expect(dialog).toHaveCount(0)
  } finally {
    await close()
  }
})
test('resets the repository filter when device access changes', async () => {
  const { app, page, close } = await desktop(undefined, entry)
  try {
    await command(app, 'add')
    await connect(page, true)
    await button(page, 'For me').click()
    const selector = page.getByRole('combobox', { name: 'Repository', exact: true })
    await selector.selectOption('fixture/other')
    await expect(page.getByText('No matching work')).toBeVisible()
    await command(app, 'revoke')
    await button(page, 'Refresh').click()
    await expect(selector.locator('option')).toHaveCount(2)
    await expect(selector).toHaveValue('')
    await expect(report(page)).toBeVisible()
  } finally {
    await close()
  }
})
test('returns to the same filtered review queue with keyboard focus after a review', async () => {
  const { page, close } = await desktop(undefined, entry)
  try {
    await connect(page)
    await button(page, 'For me').click()
    const reason = page.getByLabel('Reason', { exact: true })
    await reason.selectOption({ label: 'Review requested' })
    const row = page.locator('.work-row').filter({ hasText: 'Example pull request' })
    await row.click()
    await page.getByLabel('Review comment').fill('A review from the queue')
    await button(page, 'Preview review').click()
    await button(page, 'Comment on #2').click()
    await expect(reason).toHaveValue('Review requested')
    await expect(row).toBeFocused()
  } finally {
    await close()
  }
})
test('keeps unsent work across an outage and removes private content after revocation', async () => {
  const { app, page, close } = await desktop(undefined, entry)
  try {
    await connect(page)
    await report(page).click()
    await reply(page).fill('Preserve after revocation')
    await command(app, 'offline')
    await button(page, 'Refresh').click()
    await expect(page.getByText(/Could not reach GitHub/)).toBeVisible()
    await expect(reply(page)).toHaveValue('Preserve after revocation')
    await command(app, 'online')
    await command(app, 'deny')
    await button(page, 'Refresh').click()
    await expect(title(page, 'Choose a project')).toBeVisible()
    await expect(page.getByText(/no longer available/)).toBeVisible()
    await expect(reply(page)).toHaveCount(0)
    await button(page, 'Switch account or sign out').click()
    await expect(dialog(page)).toContainText('1 saved draft')
    await button(page, 'Keep drafts and switch account').click()
    await expect(title(page, 'Connect GitHub')).toBeVisible()
    expect(await command(app, 'writes')).toBe(0)
  } finally {
    await close()
  }
})
test('detects an external account switch and reopens encrypted work only under its owner', async () => {
  const dir = await profile()
  const run = await desktop(dir, entry)
  try {
    await connect(run.page)
    await report(run.page).click()
    await reply(run.page).fill('Private to tester')
    await command(run.app, 'switch')
    await button(run.page, 'Refresh').click()
    await expect(dialog(run.page)).toContainText('Access changed or expired')
    await dialog(run.page).getByRole('button', { name: 'Close', exact: true }).last().click()
    await expect(title(run.page, 'Connect GitHub')).toBeVisible()
    await button(run.page, 'Use GitHub CLI').click()
    await run.page.getByRole('button', { name: /fixture\/lab .*Test repository/ }).click()
    await report(run.page).click()
    await expect(reply(run.page)).toHaveValue('')
    await run.page.getByRole('button', { name: /Projects and account/ }).click()
    await button(run.page, 'Switch account or sign out').click()
    await button(run.page, 'Sign out').click()
  } finally {
    await run.close()
  }
  const next = await desktop(dir, entry)
  try {
    await connect(next.page)
    await report(next.page).click()
    await expect(reply(next.page)).toHaveValue('Private to tester')
    expect(await command(next.app, 'writes')).toBe(0)
  } finally {
    await next.close()
  }
})

const agentStatus = (app: ElectronApplication, update: { approved?: boolean; hold?: boolean } = {}) =>
  app.evaluate((_, a) => {
    const fixture = (globalThis as unknown as Runtime).forkwingTest
    Object.assign(fixture.agent, a)
    return fixture.agent
  }, update)
const ask = (page: Page) => page.getByLabel('What do you want to ask?')
const taskText = (page: Page) => page.getByRole('region', { name: 'Exact task text' })
test('previews the exact Codex task and adds a plain answer to an existing private draft', async () => {
  test.setTimeout(80000)
  const dir = await profile()
  const { app, page, size, close } = await desktop(dir, entry)
  const network: string[] = []
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) network.push(req.url())
  })
  let combined = ''
  try {
    await size(1250, 850)
    await connect(page)
    await report(page).click()
    await reply(page).fill('My private note')
    await expect(page.getByText('Saved locally · Not published')).toBeVisible()
    await screenshot(page, 'agent-issue')
    await button(page, 'Ask a local agent').click()
    await expect(title(page, 'Ask a local agent')).toBeVisible()
    await expect(radio(page, 'Codex')).toBeFocused()
    await screenshot(page, 'agent-client')
    await scan(page, 'Client choice')
    expect(await agentStatus(app)).toMatchObject({ starts: 0, runs: 0 })
    await button(page, 'Check Codex').click()
    await expect(ask(page)).toBeFocused()
    await expect(button(page, 'Preview task')).toBeDisabled()
    await ask(page).fill('Draft one clarifying question.')
    await expect(page.getByLabel('Include the issue description')).not.toBeChecked()
    await button(page, 'Preview task').click()
    await expect(taskText(page)).toBeFocused()
    await expect(taskText(page)).not.toContainText('Description.')
    await expect(taskText(page)).not.toContainText('My private note')
    await button(page, 'Edit task').click()
    await expect(ask(page)).toBeFocused()
    await page.getByLabel('Include the issue description').check()
    await button(page, 'Choose a checkout to attach one file').click()
    await button(page, 'Choose one source file · up to 32 KB').click()
    await expect(dialog(page)).toContainText('layout.ts')
    await screenshot(page, 'agent-task')
    await scan(page, 'Client context')
    await button(page, 'Preview task').click()
    await expect(taskText(page)).toBeFocused()
    for (const text of [
      'fixture/lab',
      'Example issue',
      'Description.',
      'layout.ts',
      'export const margin = 20',
    ])
      await expect(taskText(page)).toContainText(text)
    for (const text of [dir, 'My private note', 'fixture-only'])
      await expect(taskText(page)).not.toContainText(text)
    expect(await agentStatus(app)).toMatchObject({ starts: 1, runs: 0, confirmations: 0 })
    const prompt = await taskText(page).textContent()
    await screenshot(page, 'agent-preview')
    await scan(page, 'Client preview')
    await button(page, 'Send to Codex').click()
    const result = page.getByRole('region', { name: 'Agent answer' })
    await expect(result).toBeFocused()
    await expect(result).toContainText('<script>')
    await expect(result.locator('a,script,img')).toHaveCount(0)
    expect(await agentStatus(app)).toMatchObject({ starts: 1, runs: 1, confirmations: 1, prompt })
    await screenshot(page, 'agent-answer')
    await scan(page, 'Client answer')
    combined = 'My private note\n\n' + (await result.textContent())
    await button(page, 'Append to local draft').click()
    await expect(reply(page)).toBeFocused()
    await expect(reply(page)).toHaveValue(combined)
    await expect(page.getByText('Saved locally · Not published')).toBeVisible()
    expect(await command(app, 'writes')).toBe(0)
    expect(network).toEqual([])
  } finally {
    await close()
  }
  const next = await desktop(dir, entry)
  try {
    await expect(title(next.page, 'lab')).toBeVisible()
    await report(next.page).click()
    await expect(reply(next.page)).toHaveValue(combined)
    expect(await agentStatus(next.app)).toMatchObject({ starts: 0, runs: 0 })
    expect(await command(next.app, 'writes')).toBe(0)
  } finally {
    await next.close()
  }
})
test('releases the task dialog immediately on stop while a GitHub access check is pending', async () => {
  const { app, page, close } = await desktop(undefined, entry)
  try {
    await connect(page, true)
    await report(page).click()
    await button(page, 'Ask a local agent').click()
    await button(page, 'Check Codex').click()
    await ask(page).fill('Explain the report.')
    await button(page, 'Preview task').click()
    await expect(taskText(page)).toBeFocused()
    await app.evaluate(() => {
      ;(globalThis as unknown as Runtime).forkwingTest.hold = true
    })
    await button(page, 'Send to Codex').click()
    await expect
      .poll(() => app.evaluate(() => !!(globalThis as unknown as Runtime).forkwingTest.resume))
      .toBe(true)
    await button(page, 'Stop task').click()
    await expect(dialog(page).getByRole('alert')).toContainText('Stopped.', { timeout: 2000 })
    await button(page, 'Check Codex').click()
    await expect(ask(page)).toBeFocused()
    await app.evaluate(() => {
      const fixture = (globalThis as unknown as Runtime).forkwingTest
      fixture.hold = false
      fixture.resume?.()
    })
    await button(page, 'Preview task').click()
    await expect(taskText(page)).toContainText('Explain the report.')
    expect(await agentStatus(app)).toMatchObject({ starts: 2, runs: 0, confirmations: 1 })
    await page.keyboard.press('Escape')
    await expect(button(page, 'Ask a local agent')).toBeFocused()
  } finally {
    await close()
  }
})
test('keeps Claude Code opt-in, checks credentials, honors cancellation and stops a running task in compact Index', async () => {
  test.setTimeout(70000)
  const { app, page, size, close } = await desktop(undefined, entry)
  try {
    await connect(page, true)
    await button(page, 'Appearance').click()
    await radio(page, /Index/).click()
    await radio(page, 'Dark').click()
    await button(page, 'Done').click()
    await report(page).click()
    await size(390, 760)
    await reply(page).fill('Keep this reply')
    await button(page, 'Ask a local agent').click()
    await radio(page, 'Claude Code').click()
    await expect(button(page, 'Check Claude Code')).toBeDisabled()
    await expect(button(page, 'Choose executable…')).toBeDisabled()
    await screenshot(page, 'agent-claude')
    await scan(page, 'Claude Code terms')
    await page.getByLabel(/My use is covered/).check()
    await button(page, 'Choose executable…').click()
    await expect(ask(page)).toBeFocused()
    await ask(page).fill('authorization: bearer test-value')
    await button(page, 'Preview task').click()
    await expect(dialog(page).getByRole('alert')).toContainText('looks like it contains credentials')
    await expect(dialog(page).getByRole('alert')).toBeFocused()
    expect(await agentStatus(app)).toMatchObject({ runs: 0, confirmations: 0 })
    await ask(page).fill('How would you reproduce this?')
    await button(page, 'Preview task').click()
    await expect(taskText(page)).toBeFocused()
    await screenshot(page, 'agent-compact-preview')
    expect(await dialog(page).evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1)
    await agentStatus(app, { approved: false })
    await button(page, 'Send to Claude Code').click()
    await expect(dialog(page).getByRole('alert')).toContainText('Nothing was sent')
    expect(await agentStatus(app)).toMatchObject({ runs: 0, confirmations: 1 })
    await expect(ask(page)).toHaveValue('How would you reproduce this?')
    await agentStatus(app, { approved: true, hold: true })
    await button(page, 'Preview task').click()
    await button(page, 'Send to Claude Code').click()
    await expect.poll(async () => (await agentStatus(app)).runs).toBe(1)
    await page.keyboard.press('Escape')
    await expect(button(page, 'Stop task')).toBeFocused()
    await screenshot(page, 'agent-running')
    await scan(page, 'Task in progress')
    await button(page, 'Stop task').click()
    await expect(dialog(page).getByRole('alert')).toContainText('Stopped.')
    expect(await agentStatus(app)).toMatchObject({ runs: 1, confirmations: 2, aborted: 1 })
    await expect(button(page, 'Check Claude Code')).toBeVisible()
    await expect(button(page, 'Check Claude Code')).toBeDisabled()
    await page.keyboard.press('Escape')
    await expect(button(page, 'Ask a local agent')).toBeFocused()
    await expect(reply(page)).toHaveValue('Keep this reply')
    expect(await command(app, 'writes')).toBe(0)
  } finally {
    await close()
  }
})
