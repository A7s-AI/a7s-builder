import { resolveAdminBootLocale } from '../admin/ui/boot-locale.ts'
import { languageNames, type Locale } from '../i18n/types.ts'

export function supportedLanguage(value: string | null | undefined): Locale | undefined {
  const key = value?.trim().toLowerCase().split('-')[0]
  return key && Object.hasOwn(languageNames, key) ? (key as Locale) : undefined
}

export function matchedAcceptedLanguage(header: string | null | undefined): Locale | undefined {
  let choice: Locale | undefined
  let best = 0
  for (const entry of header?.split(',') ?? []) {
    const [tag, weight] = entry.trim().split(/\s*;\s*q=/i)
    const locale = supportedLanguage(tag)
    const quality = weight === undefined ? 1 : Number(weight)
    if (locale && quality > best && quality <= 1) {
      best = quality
      choice = locale
    }
  }
  return choice
}

export function preferredLanguage(header: string | null | undefined): Locale {
  return matchedAcceptedLanguage(header) ?? 'en'
}

export interface DetectChineseHomeInput {
  readonly officialDemo: boolean
  readonly createdAtLeastV180: boolean
  readonly hasCustomHomepage: boolean
  readonly hasHomeLocalePaths: boolean
  readonly homeSource: string
  readonly importedLocalSources?: readonly string[]
}

function stripJsComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
}

/**
 * Pure build-time classifier for single-language Chinese custom homepages.
 * Only activates for >= v1.8.0 non-demo sites with a custom `/` page, no `/`
 * localePaths, no built-in multi-locale switching hooks, and Chinese text in
 * the homepage source or its locally imported components (never product.config.json alone).
 */
export function detectChineseOnlyCustomHomepage(input: DetectChineseHomeInput): 'zh' | null {
  if (input.officialDemo || !input.createdAtLeastV180 || !input.hasCustomHomepage || input.hasHomeLocalePaths) {
    return null
  }
  const combinedCode = [input.homeSource, ...(input.importedLocalSources ?? [])]
    .map(stripJsComments)
    .join('\n')
  if (/\b(?:useLocale|languageNames|initialLocale|StudioApp)\b/.test(combinedCode)) {
    return null
  }
  return /[\u4e00-\u9fff]/.test(combinedCode) ? 'zh' : null
}

export interface ResolveDocumentLocaleInput {
  readonly url: URL
  readonly acceptLanguage: string | null
  readonly cookieHeader?: string | null
  readonly publicLocaleValue?: Locale
  readonly siteDefaultLocale?: string | null
  readonly runtimeDefaultLocale?: string | null
  readonly homeLocale?: Locale | null
  readonly officialDemo?: boolean
  readonly hasHomeLocalePaths?: boolean
}

/**
 * Pure SSR document `<html lang>` resolver.
 * Priority:
 * 1. `/admin/*` keeps `resolveAdminBootLocale`.
 * 2. Configured `localePaths` prefix (`publicLocaleValue`).
 * 3. Explicit `?lang=` query parameter.
 * 4. For `/` (non-demo, without `/` localePaths): explicit `seo.defaultLocale`
 *    -> build-detected `homeLocale` (v1.8.0+ Chinese-only custom homepage).
 * 5. Browser `Accept-Language` preference (never preempted by `runtimeDefaultLocale`).
 * 6. Fallback to `runtimeDefaultLocale` (when browser sends no matching supported language), then `'en'`.
 */
export function resolveDocumentLocale(input: ResolveDocumentLocaleInput): Locale {
  const { url } = input
  if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) {
    return resolveAdminBootLocale({
      pathname: url.pathname,
      search: url.search,
      cookieHeader: input.cookieHeader ?? null,
      acceptLanguage: input.acceptLanguage,
    })
  }
  const explicit = input.publicLocaleValue ?? supportedLanguage(url.searchParams.get('lang'))
  if (explicit) return explicit

  const normalizedPath = url.pathname.replace(/\/$/, '') || '/'
  const isCustomRootCandidate = normalizedPath === '/' && !input.officialDemo && !input.hasHomeLocalePaths
  if (isCustomRootCandidate) {
    const explicitSiteDefault = supportedLanguage(input.siteDefaultLocale)
    if (explicitSiteDefault) return explicitSiteDefault
    const detectedHome = supportedLanguage(input.homeLocale)
    if (detectedHome) return detectedHome
  }

  const browserPreferred = matchedAcceptedLanguage(input.acceptLanguage)
  if (browserPreferred) return browserPreferred

  if (isCustomRootCandidate) {
    const runtimeDefault = supportedLanguage(input.runtimeDefaultLocale)
    if (runtimeDefault) return runtimeDefault
  }

  return 'en'
}
