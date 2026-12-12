import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3186';

export default defineConfig({
  testDir: './browser',
  testMatch: '**/flow.ts',
  webServer: {
    command: 'vp build && vp preview --host 127.0.0.1 --port 3186 --strictPort',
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
