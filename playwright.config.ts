import { defineConfig } from '@playwright/test';

/**
 * Scam Gym browser acceptance harness (ticket 06, independent lane).
 *
 * Runs the REAL app (no network mocking for the primary text flow):
 * - webServer builds via `npm start` on PORT=4173 (see package.json start
 *   script; run `npm run build` first if dist is stale).
 * - BASE_URL (default http://127.0.0.1:4173) points the tests at any
 *   environment — local preview now, the live Cloud Run URL later. The same
 *   spec therefore produces local evidence and, later, Cloud Run evidence;
 *   docs/scam-gym-browser-evidence.md records which was actually run.
 */

const baseURL = process.env.BASE_URL ?? 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: 'e2e-report' }]],
  use: {
    baseURL,
    viewport: { width: 360, height: 800 }, // AC12: 360px-first
    // Hermetic microphone/audio: Chromium synthesizes audio input via its
    // fake device so getUserMedia grants resolve without a real mic and
    // produce deterministic audio. Browser-level only — no app/server
    // mocking anywhere.
    launchOptions: {
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { browserName: 'chromium' },
    },
  ],
  // Only start a local server when targeting the local build; when BASE_URL
  // points elsewhere (e.g. Cloud Run) we must not spawn a server.
  ...(process.env.BASE_URL
    ? {}
    : {
        webServer: {
          command: 'npm run build && PORT=4173 npm start',
          url: 'http://127.0.0.1:4173',
          reuseExistingServer: true,
          timeout: 120_000,
        },
      }),
});
