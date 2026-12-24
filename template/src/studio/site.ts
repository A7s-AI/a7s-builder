import type { Locale } from '../i18n'
import type { PublicLegalConfig } from '../legal/config'
import type { SiteSeoConfig } from '../seo'
import type { SiteThemeConfig } from '../theme'

// Only these public settings cross the build boundary. The rest of the site settings stay on the server.
declare const __OFFICIAL_DEMO__: boolean
export const officialDemo = typeof __OFFICIAL_DEMO__ !== 'undefined' && __OFFICIAL_DEMO__ === true

declare const __OFFICIAL_LAUNCH_LINK__: boolean
export const officialLaunchLink = officialDemo && typeof __OFFICIAL_LAUNCH_LINK__ !== 'undefined' && __OFFICIAL_LAUNCH_LINK__ === true

declare const __TEST_PROTECTION__: boolean
export const testProtection = typeof __TEST_PROTECTION__ !== 'undefined' && __TEST_PROTECTION__ === true

declare const __SITE_SEO__: SiteSeoConfig | undefined
export const siteSeo: SiteSeoConfig = typeof __SITE_SEO__ !== 'undefined' && __SITE_SEO__ ? __SITE_SEO__ : {}

declare const __SITE_THEME__: SiteThemeConfig | undefined
export const siteTheme: SiteThemeConfig =
  typeof __SITE_THEME__ !== 'undefined' && __SITE_THEME__
    ? __SITE_THEME__
    : { preset: officialDemo ? 'editorial-paper' : 'vercel', mode: 'system' }

declare const __SITE_LEGAL__: Partial<PublicLegalConfig> | undefined
export const siteLegal: Partial<PublicLegalConfig> =
  typeof __SITE_LEGAL__ !== 'undefined' && __SITE_LEGAL__ && typeof __SITE_LEGAL__ === 'object' ? __SITE_LEGAL__ : {}

declare const __SITE_SUPPORT_EMAIL__: string | undefined
export const siteSupportEmail: string =
  typeof __SITE_SUPPORT_EMAIL__ !== 'undefined' && typeof __SITE_SUPPORT_EMAIL__ === 'string'
    ? __SITE_SUPPORT_EMAIL__.trim()
    : ''

declare const __SITE_CREDIT_UNIT__: string | Readonly<Partial<Record<string, string>>> | null | undefined
export const siteCreditUnit: string | Readonly<Partial<Record<string, string>>> | null =
  typeof __SITE_CREDIT_UNIT__ !== 'undefined' && __SITE_CREDIT_UNIT__ ? __SITE_CREDIT_UNIT__ : null

declare const __HAS_FAVICON_SVG__: boolean | undefined
export const hasFaviconSvg: boolean =
  typeof __HAS_FAVICON_SVG__ !== 'undefined' ? __HAS_FAVICON_SVG__ === true : false

declare const __CREATED_AT_LEAST_V170__: boolean | undefined
declare const __CREATED_AT_LEAST_V180__: boolean | undefined
declare const __STUDIO_NOINDEX__: boolean | undefined
declare const __HOME_LOCALE__: Locale | null | undefined

export const createdAtLeastV170: boolean =
  typeof __CREATED_AT_LEAST_V170__ !== 'undefined'
    ? __CREATED_AT_LEAST_V170__ === true
    : typeof __STUDIO_NOINDEX__ !== 'undefined'
      ? __STUDIO_NOINDEX__ === true
      : false

export const createdAtLeastV180: boolean =
  typeof __CREATED_AT_LEAST_V180__ !== 'undefined' ? __CREATED_AT_LEAST_V180__ === true : false

export const homeDefaultLocale: Locale | null =
  typeof __HOME_LOCALE__ !== 'undefined' && typeof __HOME_LOCALE__ === 'string' && __HOME_LOCALE__.trim()
    ? (__HOME_LOCALE__.trim() as Locale)
    : null

export const studioNoIndex: boolean =
  typeof __STUDIO_NOINDEX__ !== 'undefined' ? __STUDIO_NOINDEX__ === true : createdAtLeastV170

/**
 * Single source of truth for `/refund` availability across Worker routing,
 * `/refund` route loader, sitemap, legal page nav, and `SiteFooter`:
 * - Always enabled when `commerce` is installed.
 * - Preserved on legacy sites (no `createdVersion` or `< 1.7.0`) so upgrades
 *   never break existing `/refund` routes or customized `src/routes/refund.tsx`.
 * - Disabled (404 + hidden from nav/footer/sitemap) only on newly created
 *   `>= 1.7.0` free sites without `commerce`.
 */
export function isRefundRouteEnabled(hasCommerce: boolean, isV170Plus: boolean = createdAtLeastV170): boolean {
  return hasCommerce || !isV170Plus
}

export const SITE_HEADER_ACCOUNT_LABELS: Record<Locale, string> = {
  en: 'Account',
  zh: '账户',
  ja: 'アカウント',
  ko: '계정',
  de: 'Konto',
  fr: 'Compte',
  es: 'Cuenta',
  pt: 'Conta',
}

/**
 * Resolves the signed-in account button label in `SiteHeader`:
 * - Explicit caller-supplied `accountLabel` always takes precedence.
 * - Sites created on `>= 1.7.0` localize the default label across all 8 locales.
 * - Legacy sites (no `createdVersion` or `< 1.7.0`) preserve the original `'Account'` default.
 */
export function resolveSiteHeaderAccountLabel(
  locale: Locale,
  accountLabel?: string,
  isV170Plus: boolean = createdAtLeastV170,
): string {
  if (accountLabel !== undefined) return accountLabel
  return isV170Plus ? (SITE_HEADER_ACCOUNT_LABELS[locale] ?? SITE_HEADER_ACCOUNT_LABELS.en) : 'Account'
}
