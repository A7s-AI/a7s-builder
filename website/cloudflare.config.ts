import { bindings, defineConfig } from 'cf/config'

const a7sEnabled = process.env.BUILDER_A7S_ENABLED === 'true'
const a7sSiteKey = process.env.A7S_SITE_KEY?.trim() ?? ''
const a7sBindings = a7sEnabled
  ? {
      ...(a7sSiteKey ? { A7S_SITE_KEY: bindings.text(a7sSiteKey) } : { A7S_SITE_KEY: bindings.secret() }),
      A7S_PROXY_TOKEN: bindings.secret(),
      A7S_SECRET_KEY: bindings.secret(),
    }
  : {}

// The project site has no application storage bindings. Optional A7s first-party proxy
// bindings are declared only when BUILDER_A7S_ENABLED=true so default builds stay zero-secret.
export default defineConfig({
  worker: {
    name: 'a7s-builder-preview',
    entrypoint: './worker.mjs',
    compatibilityDate: '2026-12-01',
    compatibilityFlags: ['enable_request_signal'],
    workersDev: false,
    previewUrls: false,
    assets: { runWorkerFirst: true, htmlHandling: 'none', notFoundHandling: 'none' },
    env: {
      ASSETS: bindings.assets(),
      ...a7sBindings,
    },
  },
})
