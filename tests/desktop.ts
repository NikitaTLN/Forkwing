import { _electron as electron, expect, type Page } from '@playwright/test'
import { mkdtemp, mkdir } from 'node:fs/promises'
import path from 'node:path'
export const profile = () => {
  const root = process.env.FORKWING_TEST_ROOT
  if (!root) throw new Error('Start the desktop suite with its isolated test root.')
  return mkdtemp(path.join(root, 'profile-'))
}
export async function desktop(folder?: string, entry = '.') {
  const dir = folder ?? (await profile())
  const executablePath = entry === '.' ? process.env.FORKWING_E2E_BINARY : undefined
  const app = await electron.launch({
    ...(executablePath ? { executablePath } : {}),
    args: [
      ...(executablePath ? [] : [entry]),
      '--user-data-dir=' + dir,
      '--disable-gpu',
      '--disable-background-networking',
    ],
    env: { ...process.env, FORKWING_TEST_PROFILE: dir } as Record<string, string>,
    timeout: 18000,
  })
  const errors: string[] = []
  const page = await app.firstWindow({ timeout: 15000 })
  page.setDefaultTimeout(process.platform === 'win32' ? 18000 : 8000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  await page.waitForLoadState('domcontentloaded')
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const size = async (width: number, height: number) => {
    await app.evaluate(
      ({ BrowserWindow }, [w, h]) => {
        BrowserWindow.getAllWindows()[0].setContentSize(w, h)
      },
      [width, height],
    )
    await expect.poll(() => page.evaluate((w) => Math.abs(innerWidth - w), width)).toBeLessThanOrEqual(2)
  }
  async function close() {
    await app.close()
    expect(errors).toEqual([])
  }
  return { page, app, size, close, errors }
}
export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
export const title = (page: Page, name: string) =>
  page.getByRole('heading', { name, exact: true }).first()
export const radio = (page: Page, name: string | RegExp) =>
  page.getByRole('radio', { name, exact: typeof name === 'string' })
export async function screenshot(page: Page, name: string) {
  if (process.env.FORKWING_SHOTS !== '1') return
  await mkdir('artifacts/screens', { recursive: true })
  await page.screenshot({ path: 'artifacts/screens/' + name + '.png', animations: 'disabled' })
}
