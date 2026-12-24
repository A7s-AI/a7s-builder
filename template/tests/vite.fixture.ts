import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import tailwindcss from '@tailwindcss/vite'
import { bindings } from 'cf/config'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { resolveSyncedSiteSeo } from '../src/product-config.ts'
import site from '../site.config.json' with { type: 'json' }

function loadProductConfig(): Record<string, unknown> {
  const path = new URL('../product.config.json', import.meta.url)
  if (!existsSync(path)) return {}
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function isCreatedAtLeast(minMajor: number, minMinor: number): boolean {
  const path = new URL('../starter.json', import.meta.url)
  if (!existsSync(path)) return false
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as { createdVersion?: unknown }
    if (typeof parsed?.createdVersion !== 'string') return false
    const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(parsed.createdVersion.trim())
    if (!match) return false
    const major = Number(match[1])
    const minor = Number(match[2])
    const prerelease = match[4]
    if (major !== minMajor) return major > minMajor
    if (minor !== minMinor) return minor > minMinor
    return !prerelease
  } catch {
    return false
  }
}

export default defineConfig(({ command }) => {
  const { STUDIO_TEST_CODE: code, STUDIO_TEST_SESSION: secret, STUDIO_TEST_VERSION_TOKEN: versionToken } = process.env
  if (command !== 'serve' || !code || !secret || !versionToken) {
    throw new Error('Start this isolated fixture through pnpm test:e2e.')
  }
  const officialDemo = 'officialDemo' in site && site.officialDemo === true
  const rawSeo = 'seo' in site && site.seo && typeof site.seo === 'object' ? (site.seo as Record<string, unknown>) : {}
  const siteSeo = resolveSyncedSiteSeo(rawSeo, loadProductConfig(), officialDemo)
  const rawLegal = 'legal' in site && site.legal && typeof site.legal === 'object' ? (site.legal as Record<string, unknown>) : {}
  const rawSupportEmail =
    'supportEmail' in site && typeof site.supportEmail === 'string' && site.supportEmail.trim()
      ? site.supportEmail.trim()
      : typeof rawLegal.supportEmail === 'string' && rawLegal.supportEmail.trim()
        ? rawLegal.supportEmail.trim()
        : ''
  const hasFaviconSvg = existsSync(fileURLToPath(new URL('../public/favicon.svg', import.meta.url)))
  const createdAtLeastV170 = isCreatedAtLeast(1, 7)
  const createdAtLeastV180 = isCreatedAtLeast(1, 8)
  const siteMailBrand =
    !officialDemo && createdAtLeastV170 && typeof siteSeo.siteName === 'string' && siteSeo.siteName.trim()
      ? siteSeo.siteName.trim()
      : null
  return {
    define: {
      __OFFICIAL_DEMO__: officialDemo,
      __OFFICIAL_LAUNCH_LINK__: officialDemo && 'officialLaunchLink' in site && site.officialLaunchLink === true,
      __SITE_LEGAL__: JSON.stringify(officialDemo ? {} : rawLegal),
      __SITE_SUPPORT_EMAIL__: JSON.stringify(officialDemo ? '' : rawSupportEmail),
      __SITE_CREDIT_UNIT__: JSON.stringify(null),
      __SITE_MAIL_BRAND__: JSON.stringify(siteMailBrand),
      __HOME_LOCALE__: JSON.stringify(null),
      __HAS_FAVICON_SVG__: hasFaviconSvg,
      __CREATED_AT_LEAST_V170__: createdAtLeastV170,
      __CREATED_AT_LEAST_V180__: createdAtLeastV180,
      __STUDIO_NOINDEX__: createdAtLeastV170,
    },
    server: {
      // Isolated E2E fixtures never rely on HMR; disable file watching to prevent
      // macOS fseventsd bursts or generated files from restarting the test server mid-run.
      watch: null,
      warmup: {
        clientFiles: ['./src/router.tsx', './src/routes/index.tsx'],
        ssrFiles: ['./src/router.tsx'],
      },
    },
    plugins: [
      tailwindcss(),
      cloudflare({
        persistState: false,
        remoteBindings: false,
        inspectorPort: false,
        viteEnvironment: { name: 'ssr' },
        config(current) {
          const worker = current.worker
          if (!worker || !('name' in worker)) throw new Error('Fixture needs a configured Worker.')
          return {
            worker: {
              name: worker.name,
              entrypoint: worker.entrypoint,
              compatibilityDate: worker.compatibilityDate,
              compatibilityFlags: worker.compatibilityFlags,
              workersDev: false,
              previewUrls: false,
              assets: { ...worker.assets, runWorkerFirst: ['/sample/*'] },
              env: {
                ASSETS: bindings.assets(),
                CF_VERSION_METADATA: bindings.versionMetadata(),
                DEMO_MODE: bindings.text('true'),
                DEMO_ACCESS_CODE: bindings.text(code),
                SESSION_SECRET: bindings.text(secret),
                TEST_PROTECTION: bindings.text('true'),
                OFFICIAL_DEMO: bindings.text(String('officialDemo' in site && site.officialDemo === true)),
                VERSION_READ_TOKEN: bindings.text(versionToken),
                PUBLIC_AGENT_GUIDE: bindings.text('true'),
                A7S_ENABLED: bindings.text('true'),
                A7S_DOMAIN: bindings.text('127.0.0.1'),
                A7S_SITE_KEY: bindings.text('s_browser_fixture'),
                A7S_COOKIELESS: bindings.text('true'),
                BF16_API_KEY: bindings.text('unused-test-binding'),
                EVOLINK_API_KEY: bindings.text('unused-test-binding'),
              },
            },
          }
        },
      }),
      {
        name: 'starter-test-listener',
        configureServer(server) {
          const listener = server.httpServer
          if (!listener) throw new Error('Fixture needs a loopback HTTP listener.')
          listener.once('listening', () => {
            const address = listener.address()
            if (!address || typeof address === 'string') throw new Error('Fixture did not bind a TCP port.')
            process.stdout.write(`Starter E2E listening on ${address.port}\n`)
          })
        },
      },
      tanstackStart(),
      react(),
    ],
  }
})
