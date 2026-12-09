import { defineConfig, devices } from '@playwright/test'

const crossBrowser = process.env.TRIPSYNC_CROSS_BROWSER === '1'
const port = process.env.TRIPSYNC_TEST_PORT ?? (crossBrowser ? '4174' : '4173')
const baseURL = 'http://127.0.0.1:' + port

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  outputDir: crossBrowser ? '.scratch/cross-browser-results' : 'test-results',
  use: { baseURL },
  projects: crossBrowser
    ? [
        { name: '桌面 Firefox', use: { ...devices['Desktop Firefox'] } },
        { name: '桌面 WebKit', use: { ...devices['Desktop Safari'] } },
        { name: '手機 WebKit', use: { ...devices['iPhone 15'] } },
      ]
    : [
        { name: '桌面 Chromium', use: { ...devices['Desktop Chrome'] } },
        { name: '手機 Chromium', use: { ...devices['Pixel 7'] } },
      ],
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port ' + port + ' --strictPort',
    url: baseURL,
    env: {
      VITE_USE_FIREBASE_EMULATORS: 'true',
      VITE_FIREBASE_EMULATOR_LONG_POLLING: String(crossBrowser),
    },
    reuseExistingServer: false,
  },
})
