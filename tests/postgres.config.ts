import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: { include: ['tests/**/*.integration.ts'], restoreMocks: true, testTimeout: 16000 },
})
