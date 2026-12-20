import { test, expect } from '@playwright/test'
import { once } from 'node:events'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { button, desktop, profile } from './desktop'

test('the first saved Windows draft survives an abrupt app exit', async () => {
  test.skip(process.platform !== 'win32', 'Windows profile initialization')
  const dir = await profile()
  const draft = 'Первая заметка — keep this text 👩‍💻'
  async function open({ page }: Awaited<ReturnType<typeof desktop>>) {
    await button(page, 'Try a sample project').click()
    await button(page, 'Issues').click()
    await page
      .getByRole('button', { name: /exported pages/ })
      .first()
      .click()
    return page.getByLabel('Reply to the discussion')
  }
  const first = await desktop(dir)
  let ended = false
  try {
    await (await open(first)).fill(draft)
    await expect(first.page.getByText('Saved locally · Not published', { exact: true })).toBeVisible({
      timeout: 18000,
    })
    const main = await first.app.evaluate(({ app }) => ({
      profile: app.getPath('userData'),
      pid: process.pid,
    }))
    expect(path.resolve(main.profile)).toBe(path.resolve(dir))
    expect(main.pid).toBeGreaterThan(0)
    expect(main.pid).not.toBe(process.pid)
    // The launcher can have a different PID. Stop only our temporary Electron main process.
    const exit = once(first.app.process(), 'exit')
    process.kill(main.pid, 'SIGKILL')
    await exit
    ended = true
  } finally {
    if (!ended) await first.close()
  }
  const bytes = await readFile(path.join(dir, 'forkwing.sqlite'))
  expect(bytes.includes(Buffer.from(draft))).toBe(false)
  const next = await desktop(dir)
  try {
    await expect(await open(next)).toHaveValue(draft)
  } finally {
    await next.close()
  }
})
