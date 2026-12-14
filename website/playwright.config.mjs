import { defineConfig } from '@playwright/test'

const port = Number(process.env.BUILDER_SITE_PORT || 47291)
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid local preview port')
const baseURL = 'http://127.0.0.1:' + port
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.mjs',
  retries: 0, workers: 2, fullyParallel: true,
  use: { baseURL, browserName: 'chromium' },
  webServer: {
    command: `pnpm preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: baseURL + '/en/', reuseExistingServer: false, timeout: 60_000,
    env: { CF_SEND_TELEMETRY: 'false', CLOUDFLARE_CF_FETCH_ENABLED: 'false' },
  },
})
