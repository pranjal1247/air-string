import { defineConfig } from '@playwright/test'

const dev = 'http://127.0.0.1:5173'
const preview = 'http://127.0.0.1:4173'
const browser = process.env.AIR_BROWSER || 'chrome'

export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.js',
  workers: 1,
  reporter: 'list',
  timeout: 45000,
  expect: { timeout: 12000 },
  use: {
    ...(browser === 'firefox' ? { browserName: browser } : { channel: browser }),
    viewport: { width: 1280, height: 720 },
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'dev', use: { baseURL: dev } },
    { name: 'preview', use: { baseURL: preview } },
  ],
  webServer: [
    { command: 'vite --host 127.0.0.1 --port 5173 --strictPort', url: dev, reuseExistingServer: true },
    { command: 'vite preview --host 127.0.0.1 --port 4173 --strictPort', url: preview, reuseExistingServer: true },
  ],
})
