import { defineConfig } from '@playwright/test'
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  timeout: 60000,
  workers: 1,
  webServer: {
    command: 'npm run dev -- --port 5190 --strictPort --bypass-lock',
    url: 'http://localhost:5190',
    reuseExistingServer: !process.env.CI,
  },
  use: { baseURL: 'http://localhost:5190', launchOptions: { args: ['--enable-unsafe-swiftshader'] } },
})
