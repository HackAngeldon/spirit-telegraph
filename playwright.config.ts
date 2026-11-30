import { defineConfig, devices } from '@playwright/test';

// End-to-end tests drive the app with the keyboard switch only; no camera is ever needed.
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  // These tests key Morse with real timing; a heavily loaded machine can deliver a key release late
  // enough to turn a dot into a dash. One retry absorbs that without hiding real failures.
  retries: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:5174',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npx vite --port 5174 --strictPort',
    url: 'http://localhost:5174',
    reuseExistingServer: true,
    timeout: 120_000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // On Windows, use the built-in Edge (Chromium) so no browser download is needed.
        // Override with PW_CHANNEL (e.g. "chrome"), or set it to "bundled" for Playwright's own build.
        channel:
          process.env.PW_CHANNEL === 'bundled'
            ? undefined
            : (process.env.PW_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined)),
      },
    },
  ],
});
