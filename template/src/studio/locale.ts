import { createIsomorphicFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import type { Locale } from '../i18n'
import { readHydratedPublicSiteConfig } from '../kernel/public-config'
import { pageLocales, publicLocale } from '../locale-paths'
import { resolveDocumentLocale, supportedLanguage } from './document-locale'
import { createdAtLeastV180, homeDefaultLocale, officialDemo, siteSeo } from './site'

export { resolveDocumentLocale, supportedLanguage }

// Use the request only on the server. The document records the exact same
// initial choice for hydration, even when navigator.language differs.
export const initialLocale = createIsomorphicFn()
  .server((): Locale => {
    const request = getRequest()
    const url = new URL(request.url)
    const runtimeConfig = readHydratedPublicSiteConfig()
    return resolveDocumentLocale({
      url,
      acceptLanguage: request.headers.get('accept-language'),
      cookieHeader: request.headers.get('cookie'),
      publicLocaleValue: publicLocale(url),
      siteDefaultLocale: createdAtLeastV180 ? siteSeo.defaultLocale : null,
      runtimeDefaultLocale: createdAtLeastV180 ? runtimeConfig.defaultLocale : null,
      homeLocale: homeDefaultLocale,
      officialDemo,
      hasHomeLocalePaths: Boolean(pageLocales('/')?.length),
    })
  })
  .client((): Locale => supportedLanguage(document.documentElement.lang) ?? 'en')
