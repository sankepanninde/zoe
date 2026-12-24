import { defineConfig, devices } from '@playwright/test';

const externalUrl = process.env.PLAYWRIGHT_BASE_URL;
const baseURL = externalUrl || 'http://localhost:5173';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  timeout: 60_000,
  use: {
    baseURL,
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: externalUrl
    ? undefined
    : [
        {
          command: 'pnpm --dir ../backend run dev',
          url: 'http://localhost:4000/health',
          reuseExistingServer: true,
          timeout: 60_000,
        },
        {
          command: 'pnpm exec vite --port 5173 --no-open',
          url: 'http://localhost:5173',
          reuseExistingServer: true,
          timeout: 60_000,
        },
      ],
});