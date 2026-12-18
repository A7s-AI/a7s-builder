import type { Locale } from './i18n'
import { pageLocales, publicHref } from './locale-paths'
import { buildHeadMeta, normalizeOrigin, type PageMetaInput, shouldNoIndex } from './seo'
import { initialLocale, supportedLanguage } from './studio/locale'

type RouteMatch = { search: Record<string, unknown> }

// Router parses repeated keys as arrays. Match URLSearchParams.get on the server.
export function routeLanguage({ search }: RouteMatch) {
  const code = Array.isArray(search.lang) ? search.lang[0] : search.lang
  return supportedLanguage(typeof code === 'string' ? code : null)
}

export function routeHead(
  input: PageMetaInput & { canonicalPath: string; match?: RouteMatch },
  copy?: (locale: Locale) => { title: string; description: string },
) {
  const path = input.canonicalPath
  const locales = pageLocales(path)
  if (!locales) return buildHeadMeta(input)
  // Head runs before the destination renders. The previous document language
  // can be stale on back/forward, whereas the router already decoded the prefix.
  const locale = input.match ? routeLanguage(input.match) ?? 'en' : initialLocale()
  const head = buildHeadMeta({
    ...input,
    ...(locale === 'en' ? {} : copy?.(locale)),
    canonicalPath: locales.includes(locale) ? publicHref(path, locale) : path,
  })
  const origin = normalizeOrigin(input.siteUrl)
  if (origin && !input.noindex && !shouldNoIndex(input.robots) && locales.includes(locale)) {
    for (const code of locales) {
      head.links.push({ rel: 'alternate', hrefLang: code, href: origin + publicHref(path, code) })
    }
    head.links.push({ rel: 'alternate', hrefLang: 'x-default', href: origin + path })
  }
  return head
}
