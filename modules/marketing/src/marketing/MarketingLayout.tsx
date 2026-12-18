import { useLocation } from '@tanstack/react-router'
import { useEffect, useState, type ReactNode } from 'react'
import { initAnalytics } from '../analytics'
import { languageNames, type Locale } from '../i18n'
import { publicHref, publicLocale, switchPublicLocale } from '../locale-paths'
import { routeLanguage } from '../route-head'
import { initialLocale, supportedLanguage } from '../studio/locale'
import { siteSeo } from '../studio/site'
import { marketingCopy, type MarketingCopy } from './i18n'
import { Link, marketingLinkProps } from './links'
import './marketing.css'

const commerceModules = import.meta.glob('../commerce/navigation.tsx', { eager: true })
export const hasCommerceModule = Object.keys(commerceModules).length > 0
export const defaultStudioPath = '/studio'

export function normalizeStudioPath(path?: string): string {
  if (!path) return defaultStudioPath
  const trimmed = path.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return defaultStudioPath
  return trimmed
}

// Route components remount on Back. Capture the original client document
// language before any selector edits <html lang>, never across SSR requests.
const documentLocale = typeof document === 'undefined' ? undefined : initialLocale()

export function useMarketingLocale() {
  const route = useLocation()
  const [locale, setLocale] = useState(() => documentLocale ?? initialLocale())

  useEffect(() => {
    const url = new URL(route.publicHref, window.location.origin)
    const requested = publicLocale(url) ?? routeLanguage(route)
    try {
      const preferred = requested ?? supportedLanguage(window.localStorage.getItem('starter.language'))
      setLocale(preferred ?? documentLocale ?? 'en')
    } catch {
      setLocale(documentLocale ?? 'en')
    }
  }, [route])

  useEffect(() => {
    document.documentElement.lang = locale
  }, [locale])

  function chooseLocale(next: Locale) {
    if (switchPublicLocale(next)) return
    setLocale(next)
    const url = new URL(location.href)
    url.searchParams.set('lang', next)
    history.replaceState(history.state, '', url)
    try {
      window.localStorage.setItem('starter.language', next)
    } catch { /* Optional browser preference. */ }
  }

  return { locale, chooseLocale, copy: marketingCopy(locale) }
}

export function MarketingLayout({
  active,
  locale,
  chooseLocale,
  copy,
  studioPath = defaultStudioPath,
  children,
}: {
  active: 'landing' | 'pricing' | 'blog' | 'changelog' | 'waitlist'
  locale: Locale
  chooseLocale: (next: Locale) => void
  copy: MarketingCopy
  studioPath?: string
  children: ReactNode
}) {
  const suffix = `?lang=${locale}`
  const link = marketingLinkProps(locale)
  const brandName = siteSeo.siteName || 'Launch Studio'
  const studioHref = normalizeStudioPath(studioPath) + suffix

  useEffect(() => {
    const controller = new AbortController()
    void initAnalytics({ signal: controller.signal })
    return () => controller.abort()
  }, [])

  return (
    <div className="mkt-page">
      <header className="mkt-header">
        <div className="mkt-container mkt-header-inner">
          <Link className="mkt-brand" to="/landing" {...link}>{brandName}</Link>
          <nav className="mkt-nav" aria-label="Marketing navigation">
            <Link to="/landing" {...link} aria-current={active === 'landing' ? 'page' : undefined}>{copy.nav.landing}</Link>
            <Link to="/pricing" {...link} aria-current={active === 'pricing' ? 'page' : undefined}>{copy.nav.pricing}</Link>
            <Link to="/blog" {...link} aria-current={active === 'blog' ? 'page' : undefined}>{copy.nav.blog}</Link>
            <Link to="/changelog" {...link} aria-current={active === 'changelog' ? 'page' : undefined}>{copy.nav.changelog}</Link>
            <Link to="/waitlist" {...link} aria-current={active === 'waitlist' ? 'page' : undefined}>{copy.nav.waitlist}</Link>
          </nav>
          <div className="mkt-header-actions">
            <select
              aria-label="Language"
              value={locale}
              onChange={event => chooseLocale(event.target.value as Locale)}
            >
              {Object.entries(languageNames).map(([code, label]) => (
                <option key={code} value={code}>{label}</option>
              ))}
            </select>
            {hasCommerceModule && (
              <a className="mkt-btn" href={`/account${suffix}`}>{copy.nav.account}</a>
            )}
            <a className="mkt-btn mkt-btn-primary" href={studioHref}>
              <span>{copy.nav.studio}</span>
            </a>
          </div>
        </div>
      </header>

      <main className="mkt-main">{children}</main>

      <footer className="mkt-footer">
        <div className="mkt-container mkt-footer-inner">
          <span>{copy.footer.tagline}</span>
          <nav className="mkt-nav" aria-label="Legal links">
            <a href={publicHref('/privacy', locale)}>{copy.footer.privacy}</a>
            <a href={publicHref('/terms', locale)}>{copy.footer.terms}</a>
            <a href={publicHref('/refund', locale)}>{copy.footer.refund}</a>
          </nav>
        </div>
      </footer>
    </div>
  )
}
