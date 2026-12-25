import { defineConfig } from '@playwright/test'

// Only run against an explicit deployment serving synthetic test data.
export default defineConfig({
  testDir: './tests/browser',
  testMatch: /.*\.spec\.ts/,
  timeout: 115000,
  expect: { timeout: 18000 },
  workers: 1,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: process.env.RESCUE_URL ?? 'http://127.0.0.1:8787',
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    viewport: { width: 1360, height: 860 },
  },
})
