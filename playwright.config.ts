import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './e2e',
  use: {
    baseURL: process.env.REPOPERCH_BASE_URL,
    channel: process.env.PLAYWRIGHT_CHANNEL || undefined,
  },
  globalSetup: './e2e/server.ts',
})
