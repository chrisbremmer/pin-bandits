import { defineConfig } from '@playwright/test'
// Parallel worktrees each serve their own port.
const port = Number(process.env.PB_PORT ?? 5190)
export default defineConfig({
  outputDir: process.env.PB_OUTPUT ?? 'test-results',
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  timeout: 60000,
  workers: 1,
  webServer: {
    command: `npm run dev -- --port ${port} --strictPort --bypass-lock`,
    url: `http://localhost:${port}`,
    reuseExistingServer: !process.env.CI,
  },
  use: {
    baseURL: `http://localhost:${port}`,
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    // Everybody here has met the game before. start.spec.ts covers those who have not.
    storageState: {
      cookies: [],
      origins: [{ origin: `http://localhost:${port}`, localStorage: [{ name: 'pb-intro', value: '1' }] }],
    },
  },
})
