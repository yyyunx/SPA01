import { defineConfig, devices } from '@playwright/test'

const origin = 'http://127.0.0.1:4175'

export default defineConfig({
  testDir: './tests/pwa',
  outputDir: './.scratch/pwa-results',
  workers: 1,
  use: { ...devices['Desktop Chrome'], baseURL: origin },
  webServer: {
    command: 'node scripts/test-pwa.mjs preview',
    url: origin,
  },
})
