import { defineConfig } from '@playwright/test'

// Another port lets several checkouts run their tests at the same time.
const PORT = Number(process.env.E2E_PORT ?? 4173)

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  expect: { timeout: 20_000 },
  fullyParallel: true,
  // Every test runs several pages with live video. More would starve them on small CI machines.
  workers: process.env.CI ? 2 : 4,
  retries: process.env.CI ? 1 : 0,
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    // A control that is not there should fail soon, not after the whole test.
    actionTimeout: 20_000,
    permissions: ['camera', 'microphone'],
    launchOptions: {
      args: [
        '--use-fake-ui-for-media-stream',
        '--use-fake-device-for-media-stream',
        '--autoplay-policy=user-gesture-required',
        // Containers often have no multicast DNS, which Chrome uses to hide local addresses.
        '--disable-features=WebRtcHideLocalIpsWithMdns',
      ],
    },
  },
  // The production build, so the tests also cover the Content Security Policy.
  webServer: {
    command: `npm run build && exec npx vite preview --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: false,
    // Vite refuses to start while an older preview is still shutting down.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
})
