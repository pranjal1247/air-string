import { defineConfig } from '@playwright/test'
import local from './playwright.config.js'

export default defineConfig({
  ...local,
  webServer: undefined,
  projects: [{ name: 'pages', use: { baseURL: 'https://pranjal1247.github.io/air-string/' } }],
  timeout: 90000,
  expect: { timeout: 35000 },
})
