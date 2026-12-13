import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3186';

export default defineConfig({
  testDir: './browser',
  testMatch: '**/flow.ts',
  webServer: {
    env: { PHOTO_SEARCH_PORT: '3261' },
    command:
      'cd .. && pnpm run build && pnpm exec next start --hostname 127.0.0.1 --port 3186',
    url: baseURL,
  },
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.CHROMIUM_PATH },
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    {
      name: 'phone',
      use: {
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      },
    },
  ],
});
