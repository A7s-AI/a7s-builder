import type { Locale } from './i18n'
import { pageLocales, publicHref } from './locale-paths'
import { buildHeadMeta, normalizeOrigin, type PageMetaInput, shouldNoIndex } from './seo'
import { initialLocale } from './studio/locale'

export function publicHead(
  input: PageMetaInput & { canonicalPath: string },
  copy?: (locale: Locale) => { title: string; description: string },
) {
  const path = input.canonicalPath
  const locales = pageLocales(path)
  if (!locales) return buildHeadMeta(input)
  const locale = initialLocale()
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
