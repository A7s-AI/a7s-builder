import { bindings, defineConfig } from 'cf/config'

// The project site has no application bindings. It is never a generated workspace.
export default defineConfig({
  worker: {
    name: 'a7s-builder-preview',
    entrypoint: './worker.mjs',
    compatibilityDate: '2026-12-01',
    workersDev: false,
    previewUrls: false,
    assets: { runWorkerFirst: true, htmlHandling: 'none', notFoundHandling: 'none' },
    env: { ASSETS: bindings.assets() },
  },
})
