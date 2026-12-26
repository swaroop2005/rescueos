import { defineConfig } from '@playwright/test'

// The offline suite always starts its own disposable desk. It cannot reuse a
// running desk or redirect the write scenarios to RESCUE_URL.
const rehearsal = process.env.RESCUE_REHEARSAL === '1'
const local = 'http://127.0.0.1:5173'
export default defineConfig({
  testDir: './tests/browser',
  testMatch: /.*\.spec\.ts/,
  timeout: 115000,
  expect: { timeout: 18000 },
  workers: 1,
  retries: 0,
  grepInvert: rehearsal ? /@deployed/ : undefined,
  webServer: rehearsal
    ? {
        command: 'bash scripts/local-db.sh dev',
        url: local,
        reuseExistingServer: false,
        gracefulShutdown: { signal: 'SIGINT', timeout: 10000 },
      }
    : undefined,
  reporter: 'list',
  use: {
    baseURL: rehearsal ? local : (process.env.RESCUE_URL ?? 'http://127.0.0.1:8787'),
    timezoneId: 'Asia/Kolkata',
    locale: 'en-IN',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
    viewport: { width: 1360, height: 860 },
  },
})
