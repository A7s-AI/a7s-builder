/**
 * Template-owned framework support files and directory prefixes.
 * `vite.config.ts` uses them to detect a Chinese-only custom homepage, and
 * `scripts/first-draft-check.mjs` uses a shorter folder list to trace legal page wrappers.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

export const FRAMEWORK_SUPPORT_PREFIXES: readonly string[] = [
  'src/kernel/',
  'src/studio/',
  'src/commerce/',
  'src/media/',
  'src/features/',
  'src/admin/',
  'src/components/site/',
  'src/components/ui/',
  'src/components/shell/',
  'src/components/patterns/',
  'src/components/admin/',
  'src/lib/',
  'src/i18n/',
  'src/legal/',
  'src/marketing/',
]

export const FRAMEWORK_SUPPORT_FILES: ReadonlySet<string> = new Set([
  'src/i18n.ts',
  'src/route-head.ts',
  'src/public-head.ts',
  'src/page-titles.ts',
  'src/locale-paths.ts',
  'src/product-config.ts',
  'src/seo.ts',
  'src/theme.ts',
  'src/theme-fonts.ts',
  'src/turnstile.ts',
  'src/starter-meta.ts',
  'src/components/ProductHeroVisual.tsx',
  'src/components/ThemePreviewDock.tsx',
  'src/components/TurnstileWidget.tsx',
])

export function isFrameworkSupportFile(relPath: string): boolean {
  const normalized = relPath.replaceAll('\\', '/').replace(/^\.\//, '')
  return (
    FRAMEWORK_SUPPORT_FILES.has(normalized) ||
    FRAMEWORK_SUPPORT_PREFIXES.some(prefix => normalized.startsWith(prefix))
  )
}

/**
 * Folders the legal page check does not look into. Shorter than the list above on purpose: owners may keep
 * their own legal, marketing or pattern components in those folders, and a placeholder left in one of them
 * must still be reported.
 */
const LEGAL_CHECK_SKIPPED_PREFIXES: readonly string[] = [
  'src/kernel/',
  'src/studio/',
  'src/commerce/',
  'src/media/',
  'src/features/',
  'src/admin/',
  'src/components/site/',
  'src/components/ui/',
  'src/lib/',
]

export function isSkippedByLegalCheck(relPath: string): boolean {
  const normalized = relPath.replaceAll('\\', '/').replace(/^\.\//, '')
  return (
    FRAMEWORK_SUPPORT_FILES.has(normalized) ||
    LEGAL_CHECK_SKIPPED_PREFIXES.some(prefix => normalized.startsWith(prefix))
  )
}

function resolveLocalModuleFile(fromFile: string, specifier: string, srcRoot: string): string | null {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) return null
  const base = resolve(dirname(fromFile), specifier)
  if (!base.startsWith(srcRoot)) return null
  const candidates = [
    base,
    `${base}.tsx`,
    `${base}.ts`,
    `${base}.jsx`,
    `${base}.js`,
    join(base, 'index.tsx'),
    join(base, 'index.ts'),
    join(base, 'index.jsx'),
    join(base, 'index.js'),
  ]
  for (const candidate of candidates) {
    try {
      if (existsSync(candidate) && statSync(candidate).isFile() && /\.(?:tsx?|jsx?)$/.test(candidate)) {
        return candidate
      }
    } catch {
      // Ignore inaccessible candidate
    }
  }
  return null
}

/**
 * Collects source texts of owner-authored local modules imported from the custom homepage.
 * Stops immediately upon reaching any built-in template support file (never reading its text
 * and never traversing through it), so built-in components such as SiteFooter/ui/dialog
 * (which contain localized strings) or SiteHeader (which references `languageNames`) never
 * misclassify an owner's homepage language in either direction.
 */
export function collectOwnerHomeLocalSources(projectRoot: string, homePath: string, homeSource: string): string[] {
  const absRoot = resolve(projectRoot)
  const srcRoot = resolve(absRoot, 'src')
  const visited = new Set<string>([resolve(homePath)])
  const sources: string[] = []
  const queue: Array<{ file: string; source: string; depth: number }> = [
    { file: resolve(homePath), source: homeSource, depth: 0 },
  ]
  const importRe = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"](\.[^'"]+)['"]/g

  while (queue.length > 0 && sources.length < 24) {
    const current = queue.shift()
    if (!current || current.depth >= 4) continue
    for (const match of current.source.matchAll(importRe)) {
      const target = resolveLocalModuleFile(current.file, match[1], srcRoot)
      if (!target || visited.has(target)) continue
      visited.add(target)
      const relPosix = relative(absRoot, target).replaceAll('\\', '/')
      if (isFrameworkSupportFile(relPosix)) continue
      try {
        const text = readFileSync(target, 'utf8')
        sources.push(text)
        queue.push({ file: target, source: text, depth: current.depth + 1 })
      } catch {
        // Ignore unreadable local module
      }
      if (sources.length >= 24) break
    }
  }
  return sources
}
