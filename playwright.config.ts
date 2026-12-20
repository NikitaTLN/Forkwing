import { defineConfig } from '@playwright/test'

// Electron can take ten seconds to persist a new Windows profile.
const wait = process.platform === 'win32' ? 18000 : 8000

export default defineConfig({
  globalSetup: './tests/profiles.ts',
  testDir: 'tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  timeout: 60000,
  use: { actionTimeout: wait },
  expect: { timeout: wait },
  reporter: 'list',
  outputDir: 'test-results',
})
