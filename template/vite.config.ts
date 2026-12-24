import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { assetHeaders } from './scripts/asset-headers.ts'
import { collectOwnerHomeLocalSources } from './scripts/framework-support-files.ts'
import { resolveSyncedSiteSeo, resolveSyncedSiteTheme } from './src/product-config.ts'
import { detectChineseOnlyCustomHomepage } from './src/studio/document-locale.ts'
import site from './site.config.json' with { type: 'json' }

function loadProductConfig(): Record<string, unknown> {
  const path = new URL('./product.config.json', import.meta.url)
  if (!existsSync(path)) return {}
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'))
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

function isCreatedAtLeast(minMajor: number, minMinor: number): boolean {
  const path = new URL('./starter.json', import.meta.url)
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

const hasFaviconSvg = existsSync(fileURLToPath(new URL('./public/favicon.svg', import.meta.url)))
const createdAtLeastV170 = isCreatedAtLeast(1, 7)
const createdAtLeastV180 = isCreatedAtLeast(1, 8)
const studioNoIndex = createdAtLeastV170

const product = loadProductConfig()
const officialDemo = 'officialDemo' in site && site.officialDemo === true
const testProtection = 'testProtection' in site && site.testProtection === true
const rawSeo = 'seo' in site && site.seo && typeof site.seo === 'object' ? (site.seo as Record<string, unknown>) : {}
const rawTheme = 'theme' in site && site.theme && typeof site.theme === 'object' ? (site.theme as Record<string, unknown>) : {}
const rawLegal = 'legal' in site && site.legal && typeof site.legal === 'object' ? (site.legal as Record<string, unknown>) : {}
const rawBilling = 'billing' in site && site.billing && typeof site.billing === 'object' ? (site.billing as Record<string, unknown>) : {}
const rawCreditUnit = 'creditUnit' in site ? (site as Record<string, unknown>).creditUnit : rawBilling.creditUnit
const rawSupportEmail =
  'supportEmail' in site && typeof site.supportEmail === 'string' && site.supportEmail.trim()
    ? site.supportEmail.trim()
    : typeof rawLegal.supportEmail === 'string' && rawLegal.supportEmail.trim()
      ? rawLegal.supportEmail.trim()
      : ''

// Single-source synchronization: editing product.config.json always updates site SEO
// title/siteName/description and theme defaults without drifting behind site.config.json.
const siteSeo = resolveSyncedSiteSeo(rawSeo, product, officialDemo)
const siteTheme = resolveSyncedSiteTheme(rawTheme, product, officialDemo)
const siteMailBrand =
  !officialDemo && createdAtLeastV170 && typeof siteSeo.siteName === 'string' && siteSeo.siteName.trim()
    ? siteSeo.siteName.trim()
    : null

function watchProductConfigPlugin(): Plugin {
  const productConfigPath = fileURLToPath(new URL('./product.config.json', import.meta.url))
  return {
    name: 'a7s-watch-product-config',
    configureServer(server) {
      server.watcher.add(productConfigPath)
      server.watcher.on('change', file => {
        if (file === productConfigPath) {
          void server.restart()
        }
      })
    },
  }
}
// The protected Worker runs before sample assets and disables live media.
if (officialDemo && !testProtection) {
  throw new Error('Official demos require testProtection: true in site.config.json.')
}

function hasStaticPublishedBlog(): boolean {
  const dir = fileURLToPath(new URL('./src/marketing/content/blog', import.meta.url))
  if (!existsSync(dir)) return false
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || !entry.name.endsWith('.md')) continue
      const fullPath = join(dir, entry.name)
      const isFile = entry.isFile() || (entry.isSymbolicLink() && statSync(fullPath, { throwIfNoEntry: false })?.isFile())
      if (!isFile) continue
      const raw = readFileSync(fullPath, 'utf8').replace(/\r\n?/g, '\n')
      const end = raw.startsWith('---\n') ? raw.indexOf('\n---\n', 4) : -1
      const header = end > 0 ? raw.slice(4, end) : ''
      const isDraft = /^(?:draft\s*:\s*(?:true|1|yes)|status\s*:\s*draft)\s*$/im.test(header)
      if (!isDraft) return true
    }
  } catch {
    return false
  }
  return false
}

function hasCustomHomepage(): boolean {
  const homePath = fileURLToPath(new URL('./src/routes/index.tsx', import.meta.url))
  if (!existsSync(homePath)) return false
  try {
    const raw = readFileSync(homePath, 'utf8')
    const code = raw
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
    const importsStudio =
      /import\s+(?:type\s+)?\{[^}]*\bStudioApp\b[^}]*\}\s+from\s+['"][^'"]*StudioApp(?:\.tsx?)?['"]/.test(code) ||
      /import\s+StudioApp\b[^;]*from\s+['"][^'"]*StudioApp(?:\.tsx?)?['"]/.test(code)
    const mountsStudio = importsStudio && (/\bcomponent\s*:\s*StudioApp\b/.test(code) || /<StudioApp\b/.test(code))
    const importsPlaceholder =
      /import\s+(?:type\s+)?\{[^}]*\bBuildingPlaceholder\b[^}]*\}\s+from\s+['"][^'"]*BuildingPlaceholder(?:\.tsx?)?['"]/.test(code) ||
      /import\s+BuildingPlaceholder\b[^;]*from\s+['"][^'"]*BuildingPlaceholder(?:\.tsx?)?['"]/.test(code)
    const mountsPlaceholder =
      importsPlaceholder && (/\bcomponent\s*:\s*BuildingPlaceholder\b/.test(code) || /<BuildingPlaceholder\b/.test(code))
    return !mountsStudio && !mountsPlaceholder
  } catch {
    return false
  }
}

function detectHomeDefaultLocale(): 'zh' | null {
  const rawLocalePaths =
    rawSeo.localePaths && typeof rawSeo.localePaths === 'object'
      ? (rawSeo.localePaths as Record<string, unknown>)
      : null
  const hasHomeLocalePaths = Boolean(rawLocalePaths && Array.isArray(rawLocalePaths['/']) && rawLocalePaths['/'].length > 0)
  const projectRoot = fileURLToPath(new URL('.', import.meta.url))
  const homePath = fileURLToPath(new URL('./src/routes/index.tsx', import.meta.url))
  const homeSource = existsSync(homePath) ? readFileSync(homePath, 'utf8') : ''
  const customHome = hasCustomHomepage()
  const importedLocalSources =
    customHome && createdAtLeastV180 && !officialDemo && !hasHomeLocalePaths
      ? collectOwnerHomeLocalSources(projectRoot, homePath, homeSource)
      : []
  return detectChineseOnlyCustomHomepage({
    officialDemo,
    createdAtLeastV180,
    hasCustomHomepage: customHome,
    hasHomeLocalePaths,
    homeSource,
    importedLocalSources,
  })
}

const homeDefaultLocale = detectHomeDefaultLocale()

export default defineConfig(({ command, isPreview }) => {
  // Never leak raw owner wish/prompt instructions (`brief`) into production builds.
  const injectedProduct =
    command === 'build'
      ? Object.fromEntries(Object.entries(product).filter(([key]) => key !== 'brief'))
      : product

  return {
  server: { warmup: { clientFiles: ['./src/router.tsx'] } },
  environments: {
    client: {
      build: {
        manifest: true,
      },
    },
  },
  define: {
    __OFFICIAL_DEMO__: officialDemo,
    __OFFICIAL_LAUNCH_LINK__: officialDemo && 'officialLaunchLink' in site && site.officialLaunchLink === true,
    __TEST_PROTECTION__: testProtection,
    __SITE_SEO__: JSON.stringify(siteSeo),
    __SITE_THEME__: JSON.stringify(siteTheme),
    __SITE_LEGAL__: JSON.stringify(officialDemo ? {} : rawLegal),
    __SITE_SUPPORT_EMAIL__: JSON.stringify(officialDemo ? '' : rawSupportEmail),
    __SITE_CREDIT_UNIT__: JSON.stringify(officialDemo ? null : (rawCreditUnit ?? null)),
    __SITE_MAIL_BRAND__: JSON.stringify(siteMailBrand),
    __PRODUCT_CONFIG__: JSON.stringify(injectedProduct),
    __HAS_STATIC_PUBLISHED_BLOG__: hasStaticPublishedBlog(),
    __HOME_IS_CUSTOM__: hasCustomHomepage(),
    __HOME_LOCALE__: JSON.stringify(homeDefaultLocale),
    __HAS_FAVICON_SVG__: hasFaviconSvg,
    __CREATED_AT_LEAST_V170__: createdAtLeastV170,
    __CREATED_AT_LEAST_V180__: createdAtLeastV180,
    __STUDIO_NOINDEX__: studioNoIndex,
  },
  plugins: [
    watchProductConfigPlugin(),
    tailwindcss(),
    cloudflare({
      viteEnvironment: { name: 'ssr' },
      config(config) {
        const worker = config.worker
        if (command !== 'serve' || isPreview || !worker || !('assets' in worker) || worker.assets?.runWorkerFirst !== true) {
          return config
        }
        // Let Vite serve its development modules. Deployed assets are routed
        // through the Worker when test protection is enabled.
        return {
          ...config,
          worker: { ...worker, assets: { ...worker.assets, runWorkerFirst: ['/sample/*'] } },
        }
      },
    }),
    tanstackStart(),
    react(),
    assetHeaders,
  ],
}
})
